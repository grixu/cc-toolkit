// Turns an assembled story page into one that works without JavaScript, for hosts that never run
// <script>, such as a pull request's Artifacts tab. Radio inputs and CSS switch chapters and languages.
// The rules only hide what is not selected, so a host that drops the inputs shows every chapter.
// Kept free of Node imports so the plugin's test runner can load it.

const FONT_LINKS = /<link\b[^>]*fonts\.(?:googleapis|gstatic)\.com[^>]*>\n?/g
const PAGE_SCRIPT = /<script>[\s\S]*?<\/script>\n?/g
const JS_ONLY_CSS = [/^\[data-lang\]:not\(\.on-lang\)\{.*\n/m, /^article\{display:none\}article\.on\{display:block\}\n/m]
const SHORT_SHA_LENGTH = 7

export function toStatic(html) {
  const ui = JSON.parse(html.match(/<script type="application\/json" id="i18n">([\s\S]*?)<\/script>/)[1])
  const languages = Object.keys(ui)
  const labels = labelWriter(ui, languages)
  const mainStart = html.indexOf('<main>') + '<main>'.length
  const mainEnd = html.lastIndexOf('</main>')

  const articles = []
  const main = html.slice(mainStart, mainEnd).replace(/<article\b[\s\S]*?<\/article>/g, (article) => {
    articles.push(article)
    return fillArticle(article, labels, languages)
  })

  const before = staticShell(html.slice(0, mainStart), { articles, languages, labels })
  const after = html
    .slice(mainEnd)
    .replace(PAGE_SCRIPT, '')
    .replace(/<footer class="nav">[\s\S]*?<\/footer>/, () => chapterNav(articles.length, labels))
  return before + main + after
}

// Undoes fillArticle, so a static page unpacks into the chapters it was built from.
export function stripStatic(article) {
  return article
    .replace(/<span data-static[^>]*>[^<]*<\/span>/g, '')
    .replace(/(<aside\b[^>]*?) data-label="[^"]*"/g, '$1')
    .replace(/(<li) data-i="\d+"/g, '$1')
}

function labelWriter(ui, languages) {
  const perLanguage = (textIn) =>
    languages.length === 1
      ? `<span data-static>${textIn(languages[0])}</span>`
      : languages.map((l) => `<span data-static data-lang="${l}">${textIn(l)}</span>`).join('')
  return {
    perLanguage,
    label: (key) => perLanguage((l) => escape(ui[l][key] ?? '')),
    chapterOf: (n, m) => perLanguage((l) => escape(ui[l].chapterOf.replace('{n}', n).replace('{m}', m))),
    plain: (l, key) => escape(ui[l][key]),
  }
}

function fillArticle(article, labels, languages) {
  return article
    .replace(/(<(\w+)\b[^>]*\bdata-ui="(\w+)"[^>]*>)(<\/\2>)/g, (_, open, tag, key, close) => open + labels.label(key) + close)
    .replace(/<aside\b[^>]*>/g, (open) => {
      const kind = /class="[^"]*\bwo\b/.test(open) ? 'watchOut' : 'keyInsight'
      const language = open.match(/data-lang="([^"]+)"/)?.[1] ?? languages[0]
      return open.replace(/>$/, () => ` data-label="${labels.plain(language, kind)}">`)
    })
    .replace(/(<ol class="nt"[^>]*>)([\s\S]*?)(<\/ol>)/g, (_, open, notes, close) => open + numberNotes(open, notes) + close)
    .replace(
      /(<div class="dh">[\s\S]*?<\/b>)([\s\S]*?<\/div>\s*)(<pre class="diff[^>]*>)([\s\S]*?<\/pre>)/g,
      (block, path, restOfHeader, pre, code) => {
        if (/class="diff[^"]*\btree\b/.test(pre)) return block
        return `${path}<span data-static class="r">${lineRange(pre, code)}</span>${restOfHeader}${pre}${code}`
      },
    )
}

function numberNotes(open, notes) {
  let n = Number(open.match(/\bstart="?(\d+)/)?.[1] ?? 1)
  return notes.replace(/<li\b/g, () => `<li data-i="${n++}"`)
}

// The line numbers a block shows, folded into ranges.
function lineRange(pre, code) {
  const uncounted = /class="diff[^"]*\bbase\b/.test(pre) ? 'a' : 'd'
  let n = Number(pre.match(/counter-reset:\s*l\s+(\d+)/)?.[1] ?? 0)
  const ranges = []
  for (const [, attributes] of code.matchAll(/<i\b([^>]*)>/g)) {
    const kind = attributes.match(/\bclass="?([a-z]+)/)?.[1]
    if (kind === 'e') {
      n = Number(attributes.match(/counter-set:\s*l\s+(\d+)/)?.[1] ?? n)
      continue
    }
    if (kind === uncounted) continue
    n++
    const last = ranges.at(-1)
    if (last?.end === n - 1) last.end = n
    else ranges.push({ start: n, end: n })
  }
  return ranges.map(({ start, end }) => (end > start ? `${start}–${end}` : `${start}`)).join(', ')
}

function staticShell(head, { articles, languages, labels }) {
  const sha = head.match(/<meta name="code-story:head" content="([^"]*)">/)?.[1].slice(0, SHORT_SHA_LENGTH)
  const css = JS_ONLY_CSS.reduce((style, rule) => style.replace(rule, ''), head)
    .replace(/\.(rail|nav|langs) button/g, '.$1 label')
    .replace('</style>', () => `${switchCss(articles.length, languages)}</style>`)
  return css
    .replace(FONT_LINKS, '')
    .replace('<div id="app">', () => `${switches(articles.length, languages)}\n<div id="app">`)
    .replace(/(<span class="src">[^<]*)(<\/span>)/, (_, source, close) => `${source} · ${sha}${close}`)
    .replace('<span class="ct" id="ct"></span>\n', '')
    .replace('<div class="langs" id="langs"></div>', () => languageTabs(languages))
    .replace(/<nav class="rail">[\s\S]*?<\/nav>/, () => rail(articles, labels))
}

function switches(chapterCount, languages) {
  const radio = (group, id, checked) => `<input type="radio" class="sw" name="${group}" id="${id}" aria-label="${id}"${checked ? ' checked' : ''}>`
  const chapters = range(chapterCount).map((n) => radio('chapter', `chapter-${n}`, n === 1))
  const tongues = languages.length > 1 ? languages.map((l, k) => radio('language', `language-${l}`, k === 0)) : []
  return [...chapters, ...tongues].join('\n')
}

function switchCss(chapterCount, languages) {
  const active = 'background:var(--acc);color:var(--panel)'
  const chapters = range(chapterCount).map((n) => {
    const on = `#chapter-${n}:checked~#app`
    return (
      `${on} main>article:not(:nth-of-type(${n})),${on} .nav:not([data-step="${n}"]){display:none}\n` +
      `${on} .rail label[for="chapter-${n}"]{color:var(--acc);font-weight:600}\n` +
      `#chapter-${n}:focus-visible~#app .rail label[for="chapter-${n}"]{outline:2px solid var(--acc);outline-offset:2px}`
    )
  })
  const tongues = languages.map((l) => {
    const on = `#language-${l}:checked~#app`
    return (
      `${on} [data-lang]:not([data-lang="${l}"]){display:none!important}\n` +
      `${on} .langs label[for="language-${l}"]{${active}}\n` +
      `#language-${l}:focus-visible~#app .langs label[for="language-${l}"]{outline:2px solid var(--acc);outline-offset:2px}`
    )
  })
  const hiddenInput = '.sw{position:absolute;top:0;left:0;opacity:0;pointer-events:none}'
  return [hiddenInput, ...chapters, ...(languages.length > 1 ? tongues : []), ''].join('\n')
}

function languageTabs(languages) {
  if (languages.length === 1) return ''
  return `<div class="langs">${languages.map((l) => `<label for="language-${l}">${l}</label>`).join('')}</div>`
}

function rail(articles, labels) {
  let lastPart = null
  const entries = articles.map((article, k) => {
    const part = article.match(/^<article\b[^>]*\bdata-part="([^"]*)"/)?.[1]
    const heading = part && part !== lastPart ? `<div class="part">${part}</div>` : ''
    if (part) lastPart = part
    return `${heading}<label for="chapter-${k + 1}">${labels.perLanguage((l) => chapterTitle(article, l))}</label>`
  })
  return `<nav class="rail"><h4>${labels.label('chapters')}</h4>${entries.join('')}</nav>`
}

function chapterTitle(article, language) {
  const titles = [...article.matchAll(/<h2\b([^>]*)>([\s\S]*?)<\/h2>/g)]
  const own = titles.find(([, attributes]) => attributes.includes(`data-lang="${language}"`)) ?? titles[0]
  return (own?.[2] ?? '').replace(/<[^>]*>/g, '')
}

function chapterNav(chapterCount, labels) {
  return range(chapterCount)
    .map((n) => {
      const back = n > 1 ? `<label for="chapter-${n - 1}">${labels.label('back')}</label>` : ''
      const next = n < chapterCount ? `<label class="p" for="chapter-${n + 1}">${labels.label('next')}</label>` : ''
      return `<footer class="nav" data-step="${n}">${back}${next}<span class="h">${labels.chapterOf(n, chapterCount)}</span></footer>`
    })
    .join('\n')
}

function range(count) {
  return Array.from({ length: count }, (_, k) => k + 1)
}

function escape(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

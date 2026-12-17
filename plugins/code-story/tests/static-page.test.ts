import { expect, test } from 'claude-code/testing'
import { parseStory } from '../skills/code-story/scripts/parse-story.mjs'
import { toStatic } from '../skills/code-story/scripts/static-page.mjs'

const LABELS = {
  chapters: 'Chapters', chapterOf: 'Chapter {n} of {m}', back: 'Back', next: 'Next',
  keyInsight: 'Key insight', watchOut: 'Watch out', sources: 'Sources',
}
const POLISH = { ...LABELS, chapters: 'Rozdziały', sources: 'Źródła', watchOut: 'Uwaga' }

const page = ({ ui, chapters }: { ui: Record<string, object>; chapters: string[] }) => `<!doctype html>
<html><head>
<meta name="code-story:head" content="0123456789abcdef0123456789abcdef01234567">
<meta name="code-story:base" content="origin/main">
<meta name="code-story:languages" content="${Object.keys(ui).join(',')}">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fraunces">
<style>
[data-lang]:not(.on-lang){display:none!important}
article{display:none}article.on{display:block}
</style></head><body>
<div id="app">
<header class="top"><h1>Retry</h1><span class="src">web#4</span><div class="langs" id="langs"></div></header>
<nav class="rail"><h4 data-ui="chapters"></h4></nav>
<main>
${chapters.join('\n')}
</main>
<footer class="nav"><button id="prev"></button></footer>
</div>
<script type="application/json" id="i18n">${JSON.stringify(ui)}</script>
<script>
document.title = 'x'
</script>
</body></html>`

const bilingual = {
  ui: { en: LABELS, pl: POLISH },
  chapters: [
    '<article><h2 data-lang="en">Why?</h2><h2 data-lang="pl">Dlaczego?</h2><aside class="wo" data-lang="pl"><p>x</p></aside><h3 data-ui="sources"></h3></article>',
    '<article><h2 data-lang="en">How?</h2><h2 data-lang="pl">Jak?</h2><ol class="nt" start="3" data-lang="en"><li>a</li><li>b</li></ol></article>',
  ],
}

const codeBlock = (pre: string, lines: string) =>
  `<article><h2>Code</h2><div class="dx"><div class="dh"><b>a.ts</b></div><pre class="${pre}" style="counter-reset:l 9"><code>${lines}</code></pre></div></article>`

test('every chapter and language has a switch, and no script or web font is left', () => {
  const html = toStatic(page(bilingual))

  for (const id of ['chapter-1', 'chapter-2', 'language-en', 'language-pl']) {
    expect(html).toContain(`id="${id}"`)
    expect(html).toContain(`<label for="${id}"`)
  }
  expect(html).not.toContain('document.title')
  expect(html).not.toContain('fonts.googleapis.com')
})

test('labels, callouts and note numbers are written into the page in each language', () => {
  const html = toStatic(page(bilingual))

  expect(html).toContain('<span data-static data-lang="en">Sources</span><span data-static data-lang="pl">Źródła</span>')
  expect(html).toContain('<aside class="wo" data-lang="pl" data-label="Uwaga">')
  expect(html).toContain('<li data-i="3">a</li><li data-i="4">b</li>')
})

test('a code block names the lines it shows, skipping removed lines and gaps', () => {
  const lines = '<i class=c>a</i><i class=d>b</i><i class=a>c</i><i class=e style="counter-set:l 20"></i><i class=c>d</i>'

  const html = toStatic(page({ ui: { en: LABELS }, chapters: [codeBlock('diff', lines)] }))

  expect(html).toContain('<span data-static class="r">10–11, 21</span>')
})

test('a block quoting the old file counts removed lines instead of added ones', () => {
  const lines = '<i class=d>a</i><i class=a>b</i><i class=d>c</i>'

  const html = toStatic(page({ ui: { en: LABELS }, chapters: [codeBlock('diff base', lines)] }))

  expect(html).toContain('<span data-static class="r">10–11</span>')
})

test('a static page unpacks into the chapters it was built from', () => {
  const chapters = [...bilingual.chapters, codeBlock('diff', '<i class=a data-n=1>x</i>')]

  const parsed = parseStory(toStatic(page({ ...bilingual, chapters })), { en: {}, pl: {} })

  expect(parsed?.chapters).toEqual(chapters)
})

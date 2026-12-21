import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { checkLinks, gradeReport, withLinkCheck } from '../grade.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const GRADE_CLI = join(HERE, '..', 'grade.mjs')
const fixture = (name) => readFileSync(join(HERE, 'fixtures', name), 'utf8')

const GOOD_SECTIONS = ['## Answer', '## Findings', '## Contradictions', '## Open questions', '## Follow-ups', '## Sources', '## Confidence and method']
const reportWith = ({ answer = 'Plain answer.', sources = '1. A source. https://a.example/x' } = {}) =>
  [
    '## Answer\n\n' + answer,
    '## Findings\n\nA finding [1].',
    '## Contradictions\n\nNone.',
    '## Open questions\n\n- None.',
    '## Follow-ups\n\n- None.',
    '## Sources\n\n' + sources,
    '## Confidence and method\n\nHigh.',
  ].join('\n\n') + '\n'

describe('a complete report', () => {
  for (const name of ['good.md', 'good.html']) {
    test(name + ' has every section, resolved citations and no truncation', () => {
      const report = gradeReport(fixture(name))

      assert.deepEqual(report.sections.missing, [])
      assert.deepEqual(report.citations.unresolved, [])
      assert.deepEqual(report.citations.unusedSources, [])
      assert.equal(report.truncation.truncated, false)
      assert.deepEqual(report.numericConsistency.mismatches, [])
      assert.deepEqual(report.problems, [])
      assert.equal(report.complete, true)
    })
  }

  test('markdown fixture reports its tables, source list and urls', () => {
    const report = gradeReport(fixture('good.md'))

    assert.equal(report.tables, true)
    assert.equal(report.refsSection, true)
    assert.equal(report.urls, 3)
    assert.equal(report.docPages, 1)
    assert.equal(report.officialShare, null)
  })

  test('html fixture decodes entities inside urls and keeps numbered sources', () => {
    const report = gradeReport(fixture('good.html'))

    assert.deepEqual(report.citations.sources, [1, 2])
    assert.ok(report.urlList.includes('https://queue-b.example/pricing?plan=pro&region=eu'))
  })
})

describe('a truncated report', () => {
  test('is flagged for the mid-sentence ending and the missing final sections', () => {
    const report = gradeReport(fixture('truncated.md'))

    assert.equal(report.truncation.truncated, true)
    assert.deepEqual(report.truncation.reasons, ['ends-mid-sentence', 'missing-final-sections'])
    assert.deepEqual(report.truncation.missingFinalSections, ['sources', 'confidence'])
    assert.equal(report.complete, false)
  })

  test('is flagged when a code fence is left open', () => {
    const report = gradeReport(reportWith() + '\n~~~\nstep one\n')

    assert.ok(report.truncation.reasons.includes('unclosed-code-fence'))
  })

  test('is flagged when an html element is left open', () => {
    const html = fixture('good.html').replace('</ol>', '').replace('</body>', '').replace('</html>', '')

    assert.ok(gradeReport(html).truncation.reasons.includes('unclosed-tag'))
  })

  test('is flagged when the report stops right after a heading', () => {
    const report = gradeReport(reportWith() + '\n## Appendix\n')

    assert.ok(report.truncation.reasons.includes('ends-on-heading'))
  })

  test('a final list item without a full stop is not a truncation', () => {
    const report = gradeReport(reportWith().replace('High.', '- High confidence on prices, medium on isolation details'))

    assert.equal(report.truncation.truncated, false)
  })
})

describe('numeric consistency between the answer and the tables', () => {
  test('flags an answer figure that differs from the table row it describes', () => {
    const { mismatches } = gradeReport(fixture('numeric-mismatch.md')).numericConsistency

    assert.deepEqual(
      mismatches.map(({ answer, rows, table }) => ({ answer, rows, table })),
      [{ answer: '$45', rows: ['Queue B'], table: ['$40'] }],
    )
  })

  test('treats a decimal comma and a thousands comma as the same quantity', () => {
    const text = reportWith({ answer: 'The runner costs $0,006 per minute and 10,000 minutes cost $60.' }) + '\n| Option | Rate |\n|---|---|\n| Runner | $0.006/min |\n| Ten thousand minutes | $60 |\n'

    assert.deepEqual(gradeReport(text).numericConsistency.mismatches, [])
  })

  test('compares a sentence that names one column\'s subject with that column only', () => {
    const table = (aksWindow) => '\n| Criterion | Amazon EKS | Azure AKS |\n|---|---|---|\n| Version support window | 14 months | ' + aksWindow + ' |\n'
    const answer = 'For the version support window, AKS supports each version for 12 months.'
    const mismatchesWith = (aksWindow) => gradeReport(reportWith({ answer }) + table(aksWindow)).numericConsistency.mismatches.map(({ answer: stated, table: listed }) => ({ answer: stated, table: listed }))

    assert.deepEqual(mismatchesWith('one year per version'), [])
    assert.deepEqual(mismatchesWith('18 months'), [{ answer: '12 months', table: ['18 months'] }])
  })

  test('ignores answer figures that no table row describes', () => {
    const text = reportWith({ answer: 'Storage grows to 20 GB.' }) + '\n| Option | Size |\n|---|---|\n| Queue A | 5 GB |\n'

    assert.deepEqual(gradeReport(text).numericConsistency.mismatches, [])
  })
})

describe('citations and sources', () => {
  test('lists a citation without a source entry as unresolved and an uncited source as unused', () => {
    const { citations, problems, warnings } = gradeReport(fixture('unresolved-citation.md'))

    assert.deepEqual(citations.unresolved, [4])
    assert.deepEqual(citations.unusedSources, [3])
    assert.deepEqual(problems, ['unresolved-citation:[4]'])
    assert.deepEqual(warnings, ['unused-source:[3]'])
  })

  test('expands comma lists and ranges inside one bracket', () => {
    const answer = 'Supported by several pages [1, 3] and [4-5].'
    const sources = [1, 2, 3, 4, 5].map((n) => n + '. Page ' + n + '. https://p.example/' + n).join('\n')

    const { citations } = gradeReport(reportWith({ answer, sources }))

    assert.deepEqual(citations.cited, [1, 3, 4, 5])
    assert.deepEqual(citations.unusedSources, [2])
  })

  test('does not read markdown links, inline code or array indexes as citations', () => {
    const answer = 'See [1](https://a.example/x) and use `items[2]` here.'

    assert.deepEqual(gradeReport(reportWith({ answer })).citations.unresolved, [])
  })

  test('reports a url listed twice in the sources section', () => {
    const sources = '1. First. https://a.example/x\n2. Second copy. https://a.example/x/#top'

    assert.deepEqual(gradeReport(reportWith({ sources })).duplicateUrls, ['https://a.example/x'])
  })
})

const RENDERED_CITED_SOURCES = [1, 2, 3, 4, 5, 6, 7, 9, 10, 16, 17, 19]

const renderedReportWith = ({ sourceHref = 'https://a.example/x' } = {}) =>
  [
    '<main>',
    ...['answer', 'findings', 'contradictions', 'open-questions', 'follow-ups'].map(
      (id) => '<section id="' + id + '"><h2>' + id + '</h2><p>Text <a class="dr-cite" href="#src-1" data-tier="primary"><span class="dr-cite__n">1</span></a>.</p></section>',
    ),
    '<section id="sources"><h2>Sources</h2><ol class="dr-sources">',
    '<li class="dr-source" id="src-1"><span class="dr-source__n" aria-hidden="true">1</span><div><a class="dr-source__title" href="' + sourceHref + '">Only page</a></div></li>',
    '</ol></section>',
    '<section id="method"><h2>Confidence and method</h2><p>High.</p></section>',
    '</main>',
  ].join('\n')

describe('a report rendered by render.mjs', () => {
  test('resolves every citation chip to its source list item', () => {
    const report = gradeReport(fixture('rendered.html'))

    assert.deepEqual(report.citations.cited, RENDERED_CITED_SOURCES)
    assert.deepEqual(report.citations.sources, RENDERED_CITED_SOURCES)
    assert.deepEqual(report.problems, [])
    assert.equal(report.complete, true)
  })

  test('reports a chip whose source list item is missing as unresolved', () => {
    const withoutSource19 = fixture('rendered.html').replace(/<li class="dr-source" id="src-19">[\s\S]*?<\/li>/, '')

    const { citations, problems } = gradeReport(withoutSource19)

    assert.deepEqual(citations.unresolved, [19])
    assert.deepEqual(problems, ['unresolved-citation:[19]'])
  })

  test('does not read the contents list or other numbered lists as citations', () => {
    const { citations } = gradeReport(fixture('rendered.html'))

    assert.equal(citations.cited.includes(8), false)
  })

  test('does not count the generator footer as a cut-off ending', () => {
    const { truncation, lastLine } = gradeReport(fixture('rendered.html'))

    assert.equal(truncation.truncated, false)
    assert.match(lastLine, /Cost is not measured\.$/)
  })

  test('keeps a source the renderer could not link as a numbered entry', () => {
    const { citations, urls } = gradeReport(renderedReportWith({ sourceHref: '#src-1' }))

    assert.deepEqual(citations.sources, [1])
    assert.deepEqual(citations.unresolved, [])
    assert.equal(urls, 0)
  })
})

describe('section detection', () => {
  test('recognises Polish headings and bold-line headings', () => {
    const text = '## Odpowiedź\n\nTak.\n\n## Ustalenia\n\nTak [1].\n\n## Sprzeczności\n\nBrak.\n\n## Otwarte kwestie\n\n- Brak.\n\n**Follow-upy**\n\n- Brak.\n\n## Źródła\n\n1. Źródło. https://a.example/x\n\n## Pewność i metoda\n\nWysoka.\n'

    assert.deepEqual(gradeReport(text).sections.missing, [])
  })

  test('names every required section that is absent', () => {
    const report = gradeReport('## Answer\n\nOnly this.\n')

    assert.deepEqual(report.sections.missing, ['findings', 'contradictions', 'open-questions', 'follow-ups', 'sources', 'confidence'])
  })
})

describe('links', () => {
  const withServer = async (run) => {
    const server = createServer((request, response) => {
      const routes = {
        '/ok': () => response.writeHead(200),
        '/missing': () => response.writeHead(404),
        '/redirect': () => response.writeHead(301, { location: '/ok' }),
        '/head-refused': () => response.writeHead(request.method === 'HEAD' ? 405 : 200),
      }
      ;(routes[request.url] ?? routes['/missing'])()
      response.end()
    })
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    try {
      await run('http://127.0.0.1:' + server.address().port)
    } finally {
      server.close()
    }
  }

  test('follows redirects, retries with GET and reports every non-2xx url', async () => {
    await withServer(async (origin) => {
      const urls = ['/ok', '/redirect', '/head-refused', '/missing'].map((path) => origin + path)

      const live = await checkLinks(urls, { timeoutMs: 2000 })

      assert.deepEqual(live.map(([, status]) => status), [200, 200, 200, 404])
      const report = withLinkCheck(gradeReport(reportWith({ sources: '1. Gone. ' + urls[3] })), live)
      assert.equal(report.broken, 1)
      assert.ok(report.problems.includes('broken-link:' + urls[3]))
      assert.equal(report.complete, false)
    })
  })

  test('reports status 0 for an unreachable host', async () => {
    const [[, status]] = await checkLinks(['http://127.0.0.1:1/'], { timeoutMs: 1000 })

    assert.equal(status, 0)
  })
})

describe('command line', () => {
  test('prints JSON and takes official domains from the case directory', () => {
    const caseDir = mkdtempSync(join(tmpdir(), 'grade-case-'))
    writeFileSync(join(caseDir, 'case.json'), JSON.stringify({ officialDomains: ['queue-a.example'], docHosts: ['docs.queue-a.example'] }))

    const report = JSON.parse(execFileSync(process.execPath, [GRADE_CLI, join(HERE, 'fixtures', 'good.md'), '--case', caseDir], { encoding: 'utf8' }))

    assert.equal(report.officialShare, 0.67)
    assert.equal(report.docPages, 1)
    assert.equal(report.complete, true)
  })

  test('exits with code 2 and a usage line when the report path is missing', () => {
    assert.throws(() => execFileSync(process.execPath, [GRADE_CLI], { stdio: 'pipe' }), (error) => error.status === 2 && /usage/.test(String(error.stderr)))
  })
})

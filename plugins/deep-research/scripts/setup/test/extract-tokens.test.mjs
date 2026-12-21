import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { extractTokens } from '../extract-tokens.mjs'

const THIS_REPO = fileURLToPath(new URL('../../../../../', import.meta.url))
const CLI = fileURLToPath(new URL('../extract-tokens.mjs', import.meta.url))
const DEFAULT_DARK_ACCENT = 'oklch(0.79 0.095 205)'

function repoWith(files) {
  const root = mkdtempSync(join(tmpdir(), 'dr-setup-'))
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), content)
  }
  return root
}

const FENCE = '```'
const cssBlock = (css) => FENCE + 'css\n' + css + '\n' + FENCE

test('this repo maps primary to accent, panel to surface and its fonts and radii', () => {
  const { overrides, theme, tokenFiles } = extractTokens(THIS_REPO)

  assert.equal(theme, 'light-dark')
  assert.deepEqual(tokenFiles, ['brand/tokens.css'])
  assert.equal(overrides['--dr-accent'], 'light-dark(oklch(0.47 0.09 158), oklch(0.76 0.12 158))')
  assert.equal(overrides['--dr-on-accent'], 'light-dark(oklch(0.99 0.004 150), oklch(0.17 0.012 150))')
  assert.equal(overrides['--dr-surface'], 'light-dark(oklch(0.99 0.004 150), oklch(0.205 0.012 150))')
  assert.equal(overrides['--dr-font-mono'], '"IBM Plex Mono", ui-monospace, "SFMono-Regular", Menlo, monospace')
  assert.equal(overrides['--dr-radius-md'], '8px')
  assert.equal(overrides['--dr-radius-sm'], '4px')
})

test('this repo keeps the clay secondary off the report tokens that carry text', () => {
  const { overrides } = extractTokens(THIS_REPO)
  const clay = 'light-dark(oklch(0.56 0.1 52), oklch(0.72 0.085 52))'

  assert.equal(overrides['--dr-tier-community'], overrides['--dr-warning'])
  assert.ok(!Object.values(overrides).includes(clay))
})

test('this repo yields a self-contained override with no var() left to the repo stylesheet', () => {
  const { css } = extractTokens(THIS_REPO)

  assert.match(css, /^[^]*:root \{\n/)
  assert.doesNotMatch(css, /var\(--(?!dr-)/)
  assert.doesNotMatch(css, /url\(|@import|<\/style/i)
})

test('a repo without DESIGN.md gets the report defaults', () => {
  const root = repoWith({ 'README.md': '# app' })

  const result = extractTokens(root)

  assert.equal(result.design, null)
  assert.deepEqual(result.overrides, {})
  assert.equal(result.css, '')
})

test('DESIGN.md in docs/ finds a token file named relative to docs/', () => {
  const root = repoWith({
    'docs/DESIGN.md': 'Tokens live in `tokens/theme.css`.',
    'docs/tokens/theme.css': ':root { --primary: light-dark(#0a5, #3d8); --background: light-dark(#fff, #111); }',
  })

  const { overrides, tokenFiles } = extractTokens(root)

  assert.deepEqual(tokenFiles, ['docs/tokens/theme.css'])
  assert.equal(overrides['--dr-accent'], 'light-dark(#0a5, #3d8)')
  assert.equal(overrides['--dr-canvas'], 'light-dark(#fff, #111)')
})

test('a light-only repo keeps the report dark half of each colour it overrides', () => {
  const root = repoWith({
    'DESIGN.md': 'See `theme.css`.',
    'theme.css': ':root { --primary: #0066cc; --background: #ffffff; }',
  })

  const { overrides, theme } = extractTokens(root)

  assert.equal(theme, 'light-only')
  assert.equal(overrides['--dr-accent'], 'light-dark(#0066cc, ' + DEFAULT_DARK_ACCENT + ')')
  assert.match(overrides['--dr-canvas'], /^light-dark\(#ffffff, oklch\(/)
})

test('a dark block under prefers-color-scheme becomes the dark half of the colour', () => {
  const root = repoWith({
    'DESIGN.md': 'See `theme.css`.',
    'theme.css': ':root { --primary: #0066cc; }\n@media (prefers-color-scheme: dark) { :root { --primary: #66aaff; } }',
  })

  const { overrides, theme } = extractTokens(root)

  assert.equal(theme, 'light-dark')
  assert.equal(overrides['--dr-accent'], 'light-dark(#0066cc, #66aaff)')
})

test('a size that shares its name with a report colour is not taken for the colour', () => {
  const root = repoWith({
    'DESIGN.md': 'See `theme.css`.',
    'theme.css': ':root { --text-body: 1rem; --text: light-dark(#222, #eee); }',
  })

  const { overrides } = extractTokens(root)

  assert.equal(overrides['--dr-text-body'], 'light-dark(#222, #eee)')
})

test('a token the design marks as never text does not feed a text-bearing report token', () => {
  const root = repoWith({
    'DESIGN.md': 'See `theme.css`. `--secondary` is never text.',
    'theme.css': ':root { --primary: light-dark(#0a5, #3d8); --secondary: light-dark(#a62, #d96); }',
  })

  const { overrides, fallbacks } = extractTokens(root)

  assert.equal(overrides['--dr-tier-community'], undefined)
  assert.ok(fallbacks.some((fallback) => fallback.token === 'tier-community'))
})

test('an accent without a repo tint gets tints derived from it instead of the report teal', () => {
  const root = repoWith({
    'DESIGN.md': 'See `theme.css`.',
    'theme.css': ':root { --primary: light-dark(#0a5, #3d8); }',
  })

  const { overrides, derived } = extractTokens(root)

  assert.match(overrides['--dr-accent-tint'], /^color-mix\(in oklch, var\(--dr-accent\)/)
  assert.deepEqual(derived.map((entry) => entry.token), ['accent-tint', 'accent-line'])
})

test('malformed CSS never throws and keeps the declarations it can read', () => {
  const root = repoWith({
    'DESIGN.md': 'See `broken.css`, `empty.css` and `missing.css`.',
    'broken.css': '/* } unterminated { */ :root { --primary: light-dark(#0a5, #3d8); --muted: calc(1 + ; --a: var(--b); --b: var(--a); --border: oklch(0.8 ' +
      '\n} } { :root { --background: light-dark(#fff, #000); } /* never closed',
    'empty.css': '',
  })

  const result = extractTokens(root)

  assert.equal(result.overrides['--dr-accent'], 'light-dark(#0a5, #3d8)')
  assert.equal(result.overrides['--dr-text-muted'], undefined)
})

test('a var() cycle and a reference to a missing token leave the token on its default', () => {
  const root = repoWith({
    'DESIGN.md': 'See `theme.css`.',
    'theme.css': ':root { --primary: light-dark(#0a5, #3d8); --border: var(--line); --line: var(--border); --muted: var(--nowhere); }',
  })

  const { overrides, fallbacks } = extractTokens(root)

  assert.equal(overrides['--dr-border'], undefined)
  assert.equal(overrides['--dr-text-muted'], undefined)
  assert.ok(fallbacks.some((fallback) => fallback.token === 'border'))
})

test('a token file that could break out of the report style element is skipped with a warning', () => {
  const root = repoWith({
    'DESIGN.md': 'See `theme.css`.',
    'theme.css': ':root { --primary: #0a5; } /* </style><script>x</script> */',
  })

  const { overrides, warnings } = extractTokens(root)

  assert.deepEqual(overrides, {})
  assert.equal(warnings.length, 1)
})

test('a token file outside the repo is not read', () => {
  const outside = repoWith({ 'secret.css': ':root { --primary: #f00; }' })
  const root = repoWith({ 'DESIGN.md': 'See `../' + basename(outside) + '/secret.css`.' })

  const { tokenFiles } = extractTokens(root)

  assert.deepEqual(tokenFiles, [])
})

test('DESIGN.md with a css block and no token file uses the block', () => {
  const root = repoWith({ 'DESIGN.md': 'Tokens\n\n' + cssBlock(':root { --primary: light-dark(#0a5, #3d8); }') })

  const { overrides, tokenFiles } = extractTokens(root)

  assert.deepEqual(tokenFiles, [])
  assert.equal(overrides['--dr-accent'], 'light-dark(#0a5, #3d8)')
})

test('the CLI writes the override file and prints the mapping as JSON', () => {
  const out = join(mkdtempSync(join(tmpdir(), 'dr-setup-out-')), 'override.css')

  const printed = JSON.parse(execFileSync('node', [CLI, '--repo', THIS_REPO, '--out', out, '--json'], { encoding: 'utf8' }))

  assert.equal(printed.design, 'docs/DESIGN.md')
  assert.ok(existsSync(out))
  assert.equal(readFileSync(out, 'utf8'), printed.css)
  assert.match(printed.report, /mapped +--dr-accent <- --primary/)
})

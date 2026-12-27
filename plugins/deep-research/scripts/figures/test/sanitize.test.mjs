import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sanitize } from '../index.mjs'
import { idsIn, referencesIn } from './helpers.mjs'

const svgOf = (inner, attrs = 'viewBox="0 0 100 50"') => '<svg xmlns="http://www.w3.org/2000/svg" ' + attrs + '>' + inner + '</svg>'

test('script, foreignObject, image and animation elements are removed with their content', () => {
  const dirty = svgOf('<script>alert(1)</script><foreignObject><div>x</div></foreignObject><image href="https://evil.test/a.png"/><animate attributeName="href" to="javascript:alert(1)"/><set attributeName="href" to="x"/><rect width="5" height="5"/>')
  const clean = sanitize(dirty)

  assert.doesNotMatch(clean, /script|foreignObject|image|animate|<set|alert|evil/i)
  assert.match(clean, /<rect width="5" height="5"\/>/)
})

test('event handler attributes are removed whatever their case', () => {
  const clean = sanitize(svgOf('<rect onclick="x()" ONLOAD="x()" OnMouseOver="x()" width="5"/>', 'viewBox="0 0 1 1" onload="x()"'))

  assert.doesNotMatch(clean, /on\w+=/i)
  assert.match(clean, /width="5"/)
})

test('an element written in another case is not on the allowlist and is dropped', () => {
  const clean = sanitize(svgOf('<SCRIPT>alert(1)</SCRIPT><Rect width="5"/>'))

  assert.doesNotMatch(clean, /alert|SCRIPT|Rect/)
})

test('external and scripted references are removed, fragment references are kept and namespaced', () => {
  const dirty = svgOf('<defs><path id="p" d="M0 0"/></defs><use href="#p"/><use xlink:href="https://evil.test/x.svg#p"/><use href="http://evil.test/x.svg#p"/><a href="javascript:alert(1)"><rect width="1" height="1"/></a><rect fill="url(https://evil.test/x)" width="1" height="1"/>')
  const clean = sanitize(dirty, { idPrefix: 'fig-a' })

  assert.doesNotMatch(clean, /evil|javascript|<a[ >]/)
  assert.match(clean, /<use href="#fig-a-p"\/>/)
  assert.equal(clean.match(/<use/g).length, 3)
})

test('a javascript: URL hidden with entities or whitespace is still removed', () => {
  const clean = sanitize(svgOf('<use href="jav&#x61;script:alert(1)"/><use href=" &#106;avascript:alert(1)"/><rect style="fill:u&#114;l(http://evil.test/x)" width="1" height="1"/>'))

  assert.doesNotMatch(clean, /javascript|evil|alert|style=/i)
})

test('an inline style that loads a remote resource is dropped, a plain one is kept', () => {
  const clean = sanitize(svgOf('<rect style="fill:url(http://evil.test/a)" width="1" height="1"/><rect style="opacity:0.5" width="2" height="2"/>'))

  assert.doesNotMatch(clean, /evil/)
  assert.match(clean, /style="opacity:0.5"/)
})

test('comments, processing instructions and CDATA wrappers do not reach the output', () => {
  const clean = sanitize('<?xml version="1.0"?><!-- secret --><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><text><![CDATA[a < b]]></text></svg>')

  assert.doesNotMatch(clean, /secret|<\?xml|CDATA/)
  assert.match(clean, /<text>a &lt; b<\/text>/)
})

test('a DOCTYPE, a second root, HTML around the SVG and unbalanced markup are refused with a code', () => {
  const refuse = (input, code) => assert.throws(() => sanitize(input), { code })

  refuse('<!DOCTYPE svg [<!ENTITY x "y">]>' + svgOf(''), 'svg/doctype')
  refuse(svgOf('') + svgOf(''), 'svg/not-single-root')
  refuse('<html><body>' + svgOf('') + '</body></html>', 'svg/not-single-root')
  refuse('<svg xmlns="http://www.w3.org/2000/svg"><g></svg>', 'svg/malformed')
  refuse('<svg viewBox=0 0 1 1></svg>', 'svg/malformed')
  refuse('not an svg', 'svg/not-single-root')
})

test('every id gets the figure prefix and every reference to it follows', () => {
  const dirty = svgOf('<defs><linearGradient id="g"><stop offset="0"/></linearGradient><marker id="arrowhead"><path d="M0 0"/></marker></defs><title id="t">T</title><rect fill="url(#g)" marker-end="url(#arrowhead)" width="1" height="1"/>', 'viewBox="0 0 1 1" id="root" aria-labelledby="t"')
  const clean = sanitize(dirty, { idPrefix: 'fig-pipeline' })
  const ids = idsIn(clean)

  assert.deepEqual(ids, ['fig-pipeline', 'fig-pipeline-g', 'fig-pipeline-arrowhead', 'fig-pipeline-t'])
  for (const reference of referencesIn(clean)) assert.ok(ids.includes(reference), reference)
})

test('two sanitized skill diagrams with the same internal ids do not collide on one page', () => {
  const skillSvg = svgOf('<defs><marker id="arrowhead"><path d="M0 0"/></marker></defs><line x1="0" x2="5" y1="0" y2="0" marker-end="url(#arrowhead)"/>')
  const page = sanitize(skillSvg, { idPrefix: 'fig-one' }) + sanitize(skillSvg, { idPrefix: 'fig-two' })
  const ids = idsIn(page)

  assert.equal(new Set(ids).size, ids.length)
  for (const reference of referencesIn(page)) assert.ok(ids.includes(reference), reference)
})

test('a skill style drops @font-face and scopes every selector under the figure id', () => {
  const css = '@font-face{font-family:X;src:url(data:font/woff2;base64,AAAA)} .node{fill:#fff} .a, svg text{font-size:12px} @media (max-width: 600px){.node{fill:#000}} #n1{stroke:red}'
  const clean = sanitize(svgOf('<style>' + css + '</style><rect class="node" id="n1" width="1" height="1"/>'), { idPrefix: 'fig-flow' })
  const style = /<style>([^<]*)<\/style>/.exec(clean)[1]

  assert.doesNotMatch(style, /font-face|base64/)
  assert.equal(style, '#fig-flow .node{fill:#fff}#fig-flow .a,#fig-flow text{font-size:12px}@media (max-width: 600px){#fig-flow .node{fill:#000}}#fig-flow #fig-flow-n1{stroke:red}')
})

test('a style that cannot be scoped to one figure is refused', () => {
  const refuse = (css) => assert.throws(() => sanitize(svgOf('<style>' + css + '</style>')), { code: 'svg/css-unscopable' })

  refuse(':root{--x:1}')
  refuse('body{margin:0}')
  refuse('html, .a{margin:0}')
  refuse('@import url(https://evil.test/a.css);')
  refuse('@keyframes spin{from{opacity:0}to{opacity:1}}')
})

test('a style rule that loads a remote resource is dropped and the rest is kept', () => {
  const clean = sanitize(svgOf('<style>.a{fill:url(https://evil.test/x)} .b{fill:#000}</style>'), { idPrefix: 'fig-s' })

  assert.doesNotMatch(clean, /evil|\.a/)
  assert.match(clean, /#fig-s \.b\{fill:#000\}/)
})

test('accessible names are added when the skill gave none and kept when it did', () => {
  const accessible = { title: 'The pipeline', description: 'Flow diagram.' }
  const added = sanitize(svgOf('<rect width="1" height="1"/>'), { idPrefix: 'fig-p', accessible })
  const kept = sanitize(svgOf('<title>Own title</title><rect width="1" height="1"/>'), { idPrefix: 'fig-p', accessible })

  assert.match(added, /role="img" aria-labelledby="fig-p--title fig-p--desc"/)
  assert.match(added, /<title id="fig-p--title">The pipeline<\/title>/)
  assert.match(kept, /<title id="fig-p--title">Own title<\/title>/)
  assert.match(kept, /<desc id="fig-p--desc">Flow diagram\.<\/desc>/)
})

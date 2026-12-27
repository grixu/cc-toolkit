import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { pageId } from '../lib/text.mjs'
import { assertPublicHost, isPrivateAddress, savePage } from '../save-page.mjs'
import { tempDir } from './helpers.mjs'

let server
let origin

before(async () => {
  server = createServer((request, response) => {
    if (request.url === '/old') return response.writeHead(301, { location: '/pricing' }).end()
    if (request.url === '/pricing') return response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end('<html><body><h1>Pricing</h1><p>Linux costs <b>$0.006</b> per minute.</p></body></html>')
    if (request.url === '/data.pdf') return response.writeHead(200, { 'content-type': 'application/pdf' }).end('%PDF-1.7 binary')
    response.writeHead(404, { 'content-type': 'text/html' }).end('<p>Not found</p>')
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  origin = 'http://127.0.0.1:' + server.address().port
})

after(() => server.close())

// The test server is on loopback, which save-page refuses by design: these tests reach it past that check.
const local = { assertPublic: async () => {} }
const resolvesTo = (addresses) => (hostname) => assertPublicHost(hostname, { resolve: async () => addresses.map((address) => ({ address })) })
const redirectTo = (location) => async () => new Response(null, { status: 302, headers: { location } })

test('a redirected page is saved under its final URL, with status, text and access date', async () => {
  const outDir = tempDir()

  const saved = await savePage(origin + '/old', outDir, { today: '2026-12-21', ...local })

  assert.equal(saved.final_url, origin + '/pricing')
  assert.equal(saved.requested_url, origin + '/old')
  assert.equal(saved.status, 200)
  assert.equal(saved.page_id, pageId(origin + '/pricing'))
  assert.equal(saved.accessed, '2026-12-21')
  assert.equal(readFileSync(saved.text_file, 'utf8'), 'Pricing\nLinux costs $0.006 per minute.')
  assert.equal(JSON.parse(readFileSync(join(outDir, 'pages', saved.page_id + '.json'), 'utf8')).final_url, origin + '/pricing')
  assert.equal(saved.excerpt_file, join(outDir, 'pages', saved.page_id + '.excerpt.md'))
})

test('a missing page keeps its 404, and a server that does not answer is status 0', async () => {
  const outDir = tempDir()

  const missing = await savePage(origin + '/gone', outDir, local)
  const silent = await savePage('http://127.0.0.1:1/nothing', outDir, local)

  assert.equal(missing.status, 404)
  assert.equal(silent.status, 0)
  assert.equal(silent.chars, 0)
})

test('a binary document is recorded without text', async () => {
  const saved = await savePage(origin + '/data.pdf', tempDir(), local)

  assert.equal(saved.status, 200)
  assert.equal(saved.chars, 0)
})

test('a loopback, private or link-local address is never fetched', async () => {
  const requested = []
  const fetchImpl = async (url) => {
    requested.push(url)
    return new Response('secret', { status: 200 })
  }

  const loopback = await savePage(origin + '/pricing', tempDir(), { fetchImpl })
  const metadata = await savePage('http://169.254.169.254/latest/meta-data/', tempDir(), { fetchImpl })
  const named = await savePage('http://intranet.example/', tempDir(), { fetchImpl, assertPublic: resolvesTo(['10.0.0.7']) })

  assert.deepEqual(requested, [])
  assert.deepEqual([loopback.status, metadata.status, named.status], [0, 0, 0])
  assert.deepEqual([loopback.chars, metadata.chars, named.chars], [0, 0, 0])
  assert.match(metadata.blocked, /not a public address/)
})

test('a public page that redirects to a private address is not followed there', async () => {
  const requested = []
  const fetchImpl = async (url) => {
    requested.push(url)
    return redirectTo('http://169.254.169.254/latest/meta-data/')()
  }

  const saved = await savePage('https://public.example/start', tempDir(), { fetchImpl, assertPublic: resolvesTo(['93.184.216.34']) })

  assert.deepEqual(requested, ['https://public.example/start'])
  assert.equal(saved.status, 0)
  assert.equal(saved.chars, 0)
  assert.match(saved.blocked, /not a public address/)
})

test('private ranges are recognised in IPv4, IPv6 and IPv4-mapped form', () => {
  const privateOnes = ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', '::', 'fe80::1', 'fd00::1', 'fc00::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:a9fe:a9fe', 'not-an-ip']
  const publicOnes = ['93.184.216.34', '172.32.0.1', '8.8.8.8', '2606:4700::1111']

  assert.deepEqual(privateOnes.filter((address) => !isPrivateAddress(address)), [])
  assert.deepEqual(publicOnes.filter(isPrivateAddress), [])
})

#!/usr/bin/env node
// Fetches each URL once and keeps what came back, so the span check reads the page itself, not a model's copy of it.
//
//   node save-page.mjs --out <outDir> <url> [<url>...]
//
// Writes <outDir>/pages/<page_id>.txt (the page as text) and <page_id>.json (final URL after redirects, HTTP status,
// access date). Prints one JSON array. When the fetch is blocked or the page renders in the browser only, the caller
// writes the passage it read to the printed `excerpt_file`; the span check reports such a span as "excerpt".
//
// URLs come from web pages and search results, so a host that resolves to a loopback, private or link-local address
// is never fetched, at the first hop or after a redirect: the page is recorded as status 0 with "blocked".
import { lookup } from 'node:dns/promises'
import { mkdirSync, writeFileSync } from 'node:fs'
import { isIP } from 'node:net'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { htmlToText, pageId } from './lib/text.mjs'

const TIMEOUT_MS = 20000
const MAX_BODY_CHARS = 3_000_000
const MAX_REDIRECTS = 5
const USER_AGENT = 'Mozilla/5.0 (compatible; deep-research/1.0)'
const TEXT_TYPE_RE = /^(text\/|application\/(json|xml|xhtml\+xml|ld\+json|rss\+xml|atom\+xml))/i
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])
const NO_ANSWER = 0
const PRIVATE_IPV4_RANGES = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3],
]

export class BlockedHostError extends Error {}

export async function savePage(url, outDir, { fetchImpl = fetch, today = new Date().toISOString().slice(0, 10), assertPublic = assertPublicHost } = {}) {
  const fetched = await fetchPage(url, fetchImpl, assertPublic)
  const id = pageId(fetched.finalUrl)
  const pagesDir = join(outDir, 'pages')
  const meta = {
    page_id: id,
    requested_url: url,
    final_url: fetched.finalUrl,
    status: fetched.status,
    content_type: fetched.contentType,
    chars: fetched.text.length,
    accessed: today,
    ...(fetched.blocked ? { blocked: fetched.blocked } : {}),
  }

  mkdirSync(pagesDir, { recursive: true })
  writeFileSync(join(pagesDir, id + '.txt'), fetched.text)
  writeFileSync(join(pagesDir, id + '.json'), JSON.stringify(meta, null, 2) + '\n')
  return { ...meta, text_file: join(pagesDir, id + '.txt'), excerpt_file: join(pagesDir, id + '.excerpt.md') }
}

// Resolves the name itself and refuses when any address is not public: a DNS name is the usual way to point a fetch at
// 127.0.0.1 or the cloud metadata address.
export async function assertPublicHost(hostname, { resolve = lookup } = {}) {
  const host = String(hostname).replace(/^\[|\]$/g, '')
  const addresses = isIP(host) ? [host] : (await resolve(host, { all: true })).map((found) => found.address)
  if (addresses.length === 0 || addresses.some(isPrivateAddress)) throw new BlockedHostError('host ' + host + ' is not a public address')
}

export function isPrivateAddress(address) {
  const ip = String(address).toLowerCase().replace(/%.*$/, '')
  if (isIP(ip) === 4) return PRIVATE_IPV4_RANGES.some(([base, bits]) => inRange(ip, base, bits))
  if (isIP(ip) !== 6) return true

  const embedded = embeddedIpv4(ip)
  if (embedded) return isPrivateAddress(embedded)
  const firstGroup = parseInt(ip.split(':')[0] || '0', 16)
  const isUniqueLocal = (firstGroup & 0xfe00) === 0xfc00
  const isLinkLocal = (firstGroup & 0xffc0) === 0xfe80
  const isMulticast = (firstGroup & 0xff00) === 0xff00
  return ip === '::' || ip === '::1' || isUniqueLocal || isLinkLocal || isMulticast
}

// IPv4-mapped (::ffff:a.b.c.d) and NAT64 (64:ff9b::a.b.c.d) addresses reach the IPv4 host they carry.
function embeddedIpv4(ip) {
  const dotted = /^(?:::ffff:|64:ff9b::)(\d+\.\d+\.\d+\.\d+)$/.exec(ip)
  if (dotted) return dotted[1]
  const hex = /^(?:::ffff:|64:ff9b::)([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(ip)
  if (!hex) return null
  const high = parseInt(hex[1], 16)
  const low = parseInt(hex[2], 16)
  return [high >> 8, high & 0xff, low >> 8, low & 0xff].join('.')
}

function inRange(ip, base, bits) {
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0
  return (toInt(ip) & mask) >>> 0 === (toInt(base) & mask) >>> 0
}

function toInt(ip) {
  return ip.split('.').reduce((sum, octet) => (sum << 8) + Number(octet), 0) >>> 0
}

async function fetchPage(url, fetchImpl, assertPublic) {
  let current = url
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const target = new URL(current)
      if (!/^https?:$/.test(target.protocol)) throw new BlockedHostError('scheme ' + target.protocol + ' is not fetched')
      await assertPublic(target.hostname)

      // Redirects are followed here, one hop at a time: "follow" would reach a private address unchecked.
      const response = await fetchImpl(current, { redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS), headers: { 'user-agent': USER_AGENT, accept: 'text/html,*/*;q=0.8' } })
      const location = REDIRECT_STATUSES.has(response.status) ? response.headers.get('location') : null
      if (!location) return readPage(response, current)
      await response.body?.cancel()
      current = new URL(location, current).href
    }
    return unanswered(current)
  } catch (error) {
    // Status 0 is "no answer": a timeout or refused connection says nothing about whether the page exists.
    return { ...unanswered(current), ...(error instanceof BlockedHostError ? { blocked: error.message } : {}) }
  }
}

async function readPage(response, url) {
  const contentType = response.headers.get('content-type') ?? ''
  const isText = !contentType || TEXT_TYPE_RE.test(contentType)
  const body = isText ? (await response.text()).slice(0, MAX_BODY_CHARS) : ''
  if (!isText) await response.body?.cancel()
  return { finalUrl: url, status: response.status, contentType, text: /html|^$/i.test(contentType) ? htmlToText(body) : body }
}

function unanswered(url) {
  return { finalUrl: url, status: NO_ANSWER, contentType: '', text: '' }
}

function parseArgs(argv) {
  const out = argv.indexOf('--out')
  const outDir = out === -1 ? null : argv[out + 1]
  const urls = argv.filter((arg, index) => index !== out && index !== out + 1)
  if (!outDir || urls.length === 0 || urls.some((url) => !/^https?:\/\//.test(url))) throw new Error('usage: node save-page.mjs --out <outDir> <url> [<url>...]')
  return { outDir, urls }
}

async function main() {
  const { outDir, urls } = parseArgs(process.argv.slice(2))
  const saved = []
  // One at a time: several URLs of one host in parallel is what gets a fetch rate-limited.
  for (const url of urls) saved.push(await savePage(url, outDir))
  process.stdout.write(JSON.stringify(saved, null, 2) + '\n')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    process.stderr.write(error.message + '\n')
    process.exit(2)
  })
}

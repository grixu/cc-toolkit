// A dismissal's file: its format, and when it still counts.
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { hash } from './change_diffs.mjs'
import { codeLines, findCopy, siteOf } from './code_lines.mjs'
import { isSecretRule } from './report_findings.mjs'
import { dateOf } from './review_history.mjs'

const REFERENCES = join(dirname(fileURLToPath(import.meta.url)), '..', 'references')
const NEVER_DISMISSED = ['security', 'spec']
const ONLY_WHILE_UNCHANGED = ['correctness', 'regressions', 'coherence', 'assumptions']
const PROJECT_FAMILIES = ['standards', 'hookify']

const ENTRY = /^---\r?\n([^]*?)\r?\n---(?:\r?\n([^]*))?$/
const FIELD = /^(\w+):\s*(.*?)\s*$/
const SITE = /^(\d+):([0-9a-f]+):(\d+)\/(\d+)$/
const REQUIRED = ['family', 'rule', 'path', 'code', 'review_after']

const MAX_ANCHOR_CHARS = 120
const REVIEW_AFTER_DAYS = 180
const DAY_MS = 24 * 60 * 60 * 1000

export function parseEntry(id, content) {
  const [, header, reason = ''] = content.match(ENTRY) ?? []
  if (!header) return unreadable(id)

  const pairs = header.split(/\r?\n/).map((line) => line.match(FIELD)).filter(Boolean)
  const fields = Object.fromEntries(pairs.map(([, name, value]) => [name, unquote(value)]))
  const sites = (fields.code ?? '').split(' ').map(parseSite)
  const isComplete = REQUIRED.every((name) => fields[name]) && sites.every(Boolean) && isCalendarDate(fields.review_after)
  if (!isComplete) return unreadable(id)

  // A checkout on Windows may rewrite the line ends, which is nobody's edit.
  const digest = hash(content.replaceAll('\r\n', '\n'))
  return { ...fields, id, sites, reason: reason.trim(), digest }
}

export function renderEntry({ family, rule, path, lines, reason, by, today }, checkout) {
  const code = codeLines(checkout, path)
  const header = {
    family,
    rule,
    path: JSON.stringify(path),
    anchor: JSON.stringify(firstCitedLine(checkout, path, lines)),
    code: JSON.stringify(lines.map((range) => renderSite(siteOf(code, range))).join(' ')),
    by: JSON.stringify(by),
    date: today,
    review_after: reviewAfter(today),
  }
  const fields = Object.entries(header).map(([name, value]) => `${name}: ${value}`)
  return ['---', ...fields, '---', reason.trim(), ''].join('\n')
}

export function renewEntry(content, today) {
  return content.replace(/^review_after:.*$/m, `review_after: ${reviewAfter(today)}`)
}

function reviewAfter(today) {
  return dateOf(new Date(Date.parse(today) + REVIEW_AFTER_DAYS * DAY_MS).toISOString())
}

// Why a finding of this family and rule cannot be dismissed at all, or null.
export function refusal({ family, rule }) {
  if (NEVER_DISMISSED.includes(family)) return `a ${family} finding cannot be dismissed`
  if (isSecretRule(rule)) return 'a finding about a secret cannot be dismissed, since its entry would copy the line'
  if (!isKnownRule(family, rule)) return `no rule ${family} · ${rule} exists`
  return null
}

// Adds where the entry's code is now, and `stopReason`: why it no longer counts, or null.
export function settle(entry, checkout, today) {
  if (entry.unreadable) return { ...entry, stopReason: 'its file cannot be read as a dismissal' }

  const code = codeLines(checkout, entry.path)
  const found = entry.sites.map((site) => findCopy(site, code))
  const isUnchanged = found.every(Boolean)
  const placed = { ...entry, site: isUnchanged ? 'unchanged' : 'changed', lines: isUnchanged ? found : [] }

  return { ...placed, stopReason: refusal(entry) ?? whyStopped(placed, checkout, today) }
}

function whyStopped({ path, family, site, review_after: until }, checkout, today) {
  if (!existsSync(join(checkout, path))) return 'its file is gone'
  if (until < today) return `its review date ${until} has passed`
  if (site === 'changed' && ONLY_WHILE_UNCHANGED.includes(family)) return 'the code it was about changed'
  return null
}

function isKnownRule(family, rule) {
  if (PROJECT_FAMILIES.includes(family)) return Boolean(rule)
  if (family === 'comments') return readReference('rules/comments.md').includes(`- ${rule} — `)

  const rows = readReference('severity.md').matchAll(/^\| `(\w+)`\s*\| ([\w-]+)\s*\|/gm)
  return [...rows].some(([, knownFamily, knownRule]) => knownFamily === family && knownRule === rule)
}

function readReference(name) {
  return readFileSync(join(REFERENCES, name), 'utf8')
}

function firstCitedLine(checkout, path, [[first, last]]) {
  const cited = readFileSync(join(checkout, path), 'utf8').split('\n').slice(first - 1, last)
  return cited.find((line) => line.trim() !== '').trim().slice(0, MAX_ANCHOR_CHARS)
}

function renderSite({ count, digest, copy, copies }) {
  return `${count}:${digest}:${copy}/${copies}`
}

function parseSite(text) {
  const [, count, digest, copy, copies] = text.match(SITE) ?? []
  return digest && Number(count) > 0 ? { count: Number(count), digest, copy: Number(copy), copies: Number(copies) } : null
}

function isCalendarDate(text) {
  const time = Date.parse(text)
  return !Number.isNaN(time) && dateOf(new Date(time).toISOString()) === text
}

function unquote(value) {
  if (!value.startsWith('"')) return value.replace(/^'(.*)'$/, '$1')
  try {
    return JSON.parse(value)
  } catch {
    return ''
  }
}

function unreadable(id) {
  return { id, unreadable: true }
}

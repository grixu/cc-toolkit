import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

export const tempDir = () => mkdtempSync(join(tmpdir(), 'deep-research-'))

export const writeJson = (path, value) => {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, JSON.stringify(value))
}

export const savedPage = (outDir, id, { status = 200, text = '', excerpt = null, url = 'https://example.com/' + id } = {}) => {
  writeJson(join(outDir, 'pages', id + '.json'), { page_id: id, requested_url: url, final_url: url, status, accessed: '2026-12-21' })
  writeFileSync(join(outDir, 'pages', id + '.txt'), text)
  if (excerpt !== null) writeFileSync(join(outDir, 'pages', id + '.excerpt.md'), excerpt)
}

export const retrieval = (outDir, stem, sources) => writeJson(join(outDir, 'retrieval', stem + '.json'), { sources })

export const source = (pageId, findings, extra = {}) => ({ page_id: pageId, url: 'https://example.com/' + pageId, title: 'Page ' + pageId, trust_tier: 'primary', findings, ...extra })

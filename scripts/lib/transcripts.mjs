// Finds Claude Code sessions in the local stores and reads from a transcript what an eval case needs.
import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'

const dirs = (path) => {
  try {
    return readdirSync(path, { withFileTypes: true }).filter((e) => e.isDirectory() || e.isSymbolicLink()).map((e) => join(path, e.name))
  } catch {
    return []
  }
}

// ccs instances link to one shared store, so paths are resolved before they are counted.
export function stores(home = homedir()) {
  const candidates = [
    join(home, '.claude/projects'),
    ...dirs(join(home, '.ccs/instances')).map((d) => join(d, 'projects')),
    ...dirs(join(home, '.ccs/shared/context-groups')).map((d) => join(d, 'projects')),
  ]
  return [...new Set(candidates.filter((d) => existsSync(d)).map((d) => realpathSync(d)))]
}

export const transcripts = (roots = stores()) =>
  roots.flatMap(dirs).flatMap((d) => readdirSync(d).filter((f) => f.endsWith('.jsonl')).map((f) => join(d, f)))

export const sidecar = (file) => file.replace(/\.jsonl$/, '')

function subagentFiles(file) {
  const dir = join(sidecar(file), 'subagents')
  return existsSync(dir) ? readdirSync(dir, { recursive: true }).filter((f) => f.endsWith('.jsonl')).map((f) => join(dir, f)) : []
}

const parse = (file) =>
  readFileSync(file, 'utf8').split('\n').flatMap((line) => {
    try {
      return line ? [JSON.parse(line)] : []
    } catch {
      return [] // a live session can end in a half-written line
    }
  })

const blocks = (content) => (typeof content === 'string' ? [{ type: 'text', text: content }] : Array.isArray(content) ? content : [])
const resultText = (b) => blocks(b.content).map((x) => x.text ?? '').join('\n')
const MOVES_HEAD = /\bgit(?:\s+(?:-[cC]\s+\S+|--\S+))*\s+(?:checkout|switch|pull|merge|rebase|reset|cherry-pick|am|commit)(?![\w-])[^\n]*/
const LOADED_FROM = /Base directory for this skill: \S*plugins\/cache\/[^/]+\/([^/]+)\/(\d[^/\s]*)/g

export function facts(file) {
  const main = parse(file)
  const all = [...main, ...subagentFiles(file).flatMap(parse)]
  const times = main.map((r) => r.timestamp).filter(Boolean).sort()
  const git = main.map((r) => r.attachment?.context?.gitStatus).find(Boolean)
  const skills = new Map()
  const called = (name, at) => {
    if (name && at && !(skills.get(name) <= at)) skills.set(name, at)
  }
  // The folder a skill was loaded from proves its version; any other cache path may be one the agent only listed.
  const versions = new Map()
  const models = new Set()
  const commits = []
  const headMoves = []
  const prompts = []

  // Records without a timestamp repeat messages that are already in the transcript.
  for (const r of all.filter((x) => x.timestamp)) {
    called(r.attributionSkill, r.timestamp)
    if (r.message?.model && r.message.model !== '<synthetic>') models.add(r.message.model)
    for (const b of blocks(r.message?.content)) {
      if (b.type === 'tool_use') {
        if (b.name === 'Skill') called(b.input?.skill, r.timestamp)
        const move = b.input?.command?.match?.(MOVES_HEAD)?.[0]
        if (move) headMoves.push({ at: r.timestamp, command: move.slice(0, 200) })
      }
      if (b.type === 'tool_result') {
        for (const m of resultText(b).matchAll(/^\[(\S+)(?: \(root-commit\))? ([0-9a-f]{7,40})\] /gm)) commits.push({ at: r.timestamp, branch: m[1], sha: m[2] })
      }
      if (b.type !== 'text' || r.type !== 'user') continue
      for (const m of b.text.matchAll(LOADED_FROM)) versions.set(m[1], (versions.get(m[1]) ?? new Set()).add(m[2]))
      const command = b.text.match(/<command-name>\/?([^<]+)<\/command-name>/)?.[1]
      if (command?.includes(':')) called(command, r.timestamp)
      if (!r.isMeta && !r.isSidechain && (command || !/^\s*</.test(b.text))) {
        const args = b.text.match(/<command-args>([\s\S]*?)<\/command-args>/)?.[1] ?? ''
        prompts.push(command ? `/${command} ${args}`.trim() : b.text)
      }
    }
  }

  const names = new Set([
    ...all.map((r) => r.attributionPlugin).filter(Boolean),
    ...[...skills.keys()].filter((s) => s.includes(':')).map((s) => s.split(':')[0]),
  ])
  const plugins = [...names].sort().flatMap((name) => {
    const used = [...skills.keys()].filter((s) => s.startsWith(`${name}:`)).sort()
    return [...(versions.get(name) ?? [null])].map((version) => ({ name, version, skills: used }))
  })
  const byTime = (a, b) => (a.at < b.at ? -1 : 1)
  return {
    id: basename(file, '.jsonl'),
    transcript: file,
    startedAt: times[0] ?? null,
    endedAt: times.at(-1) ?? null,
    cwd: main.find((r) => r.cwd)?.cwd ?? null,
    branch: git?.match(/Current branch: (.+)/)?.[1] ?? main.find((r) => r.gitBranch)?.gitBranch ?? null,
    headless: main.some((r) => r.entrypoint?.startsWith('sdk')),
    claudeCode: main.find((r) => r.version)?.version ?? null,
    models: [...models],
    startCommit: git?.match(/Recent commits:\n([0-9a-f]{7,40})/)?.[1] ?? null,
    dirtyAtStart: git ? !git.includes('(clean)') : null,
    skills: [...skills].map(([name, at]) => ({ name, at })).sort(byTime),
    plugins,
    commits: commits.sort(byTime),
    headMoves: headMoves.sort(byTime),
    prompts,
  }
}

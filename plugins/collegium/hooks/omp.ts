import type { HarnessAdapter, Palette, ProcessResult, RunEvent, RunSpec } from './harness.ts'

const LOGIN_FIX = '! omp login'
// Tools a session may lack (ast_grep, lsp) make omp exit at launch, so read-only keeps to the three always present.
const READ_ONLY_TOOLS = 'read,grep,glob'
// Without it a model asked to change a file hunts omp's internals for a write path until the run times out.
const READ_ONLY_NOTE = `This run is read-only: your only tools are read, grep and glob, and nothing can change a
file or run a command. Do not look for another way. When the task needs a change or a command,
finish at once with status "blocked" and say what you would have done.`
const EVENTS_TAIL_BYTES = 1_048_576
const FAILED_STOPS = ['error', 'aborted']

async function run($, argv: string[], init: Record<string, unknown> = {}): Promise<ProcessResult | undefined> {
  return $.process.run(argv, { stdin: '', timeoutMs: 60_000, ...init }).catch(() => undefined)
}

export async function detect($) {
  const r = await run($, ['omp', '--version'])
  if (r?.exitCode !== 0) return { installed: false }
  const version = r.stdout.trim().split(/[\s/]+/).pop()
  return version ? { installed: true, version } : { installed: true }
}

export function parseCatalogue(stdout: string): Palette[] {
  const models = JSON.parse(stdout).models
  if (!Array.isArray(models)) throw new Error('no models array')
  const byProvider = new Map<string, Palette>()
  for (const m of models) {
    if (typeof m?.provider !== 'string' || typeof m.id !== 'string') throw new Error('model without provider or id')
    if (m.thinking != null && !(Array.isArray(m.thinking) && m.thinking.every((t) => typeof t === 'string'))) {
      throw new Error(`model ${m.provider}/${m.id} has a malformed thinking list`)
    }
    const palette = byProvider.get(m.provider) ?? { provider: m.provider, models: [] }
    palette.models.push({
      id: typeof m.selector === 'string' ? m.selector : `${m.provider}/${m.id}`,
      hidden: false,
      efforts: m.thinking ?? [],
    })
    byProvider.set(m.provider, palette)
  }
  return [...byProvider.values()]
}

// `omp models --json` lists only providers with configured auth, so it doubles as the login check.
export async function catalogue($): Promise<Palette[]> {
  const r = await run($, ['omp', 'models', '--json'])
  try {
    if (r?.exitCode !== 0) throw new Error(`exit ${r?.exitCode ?? 'n/a'}`)
    return parseCatalogue(r.stdout)
  } catch (err) {
    const { version } = await detect($)
    throw new Error(`cannot read the omp model catalogue (omp ${version ?? 'unknown version'}): ${(err as Error).message}`)
  }
}

export async function prepare($, runId: string): Promise<Record<string, string>> {
  return {}
}

export async function loginStatus($, env: Record<string, string>) {
  const r = await run($, ['omp', 'models', '--json'], { env })
  let loggedIn = false
  try {
    loggedIn = r?.exitCode === 0 && JSON.parse(r.stdout).models?.length > 0
  } catch {
    loggedIn = false
  }
  return { loggedIn, fix: LOGIN_FIX }
}

// omp has no filesystem sandbox: read-only rests on exposing only read tools under always-ask, whose prompts a
// headless run refuses; a write run is yolo, so bash can reach outside the worktree.
function invocation(spec: RunSpec) {
  const argv = ['omp', '-p', '--mode', 'json', '--no-session', '--no-title', '--cwd', spec.dir]
  if (spec.write) argv.push('--approval-mode', 'yolo')
  else argv.push('--approval-mode', 'always-ask', '--tools', READ_ONLY_TOOLS)
  if (spec.model) argv.push('--model', spec.model)
  if (spec.effort) argv.push('--thinking', spec.effort)
  argv.push('--append-system-prompt', spec.schemaPath, '--', spec.write ? spec.prompt : `${READ_ONLY_NOTE}\n\n${spec.prompt}`)
  return { argv, env: { ...spec.env }, cwd: spec.runDir }
}

function textOf(message): string {
  if (!Array.isArray(message?.content)) return ''
  return message.content
    .filter((c) => c?.type === 'text' && typeof c.text === 'string')
    .map((c) => c.text)
    .join('')
}

function commandText(toolName: string, args): string {
  if (typeof args?.command === 'string') return args.command
  const target = args?.path ?? args?.pattern
  return typeof target === 'string' ? `${toolName} ${target}` : toolName
}

function parseEvent(line: string): RunEvent | null {
  let e
  try {
    e = JSON.parse(line)
  } catch {
    return null
  }
  const at = Date.now()
  if (e?.type === 'tool_execution_start') return { kind: 'command', text: commandText(String(e.toolName ?? ''), e.args), at }
  if (e?.type !== 'message_end' || e.message?.role !== 'assistant') return null
  if (FAILED_STOPS.includes(e.message.stopReason)) {
    return { kind: 'failed', text: String(e.message.errorMessage ?? `the turn ended ${e.message.stopReason}`), at }
  }
  const text = textOf(e.message)
  return text ? { kind: 'message', text, at } : null
}

// No output-schema flag exists, so a model may wrap the envelope in prose or a fence; this returns the JSON text.
export function extractJson(text: string): string | null {
  const trimmed = text.trim()
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) return trimmed
  const fences = [...trimmed.matchAll(/```(?:json)?\s*\n([\s\S]*?)\n\s*```/g)]
  const fenced = fences.pop()?.[1]?.trim()
  if (fenced?.startsWith('{')) return fenced
  const start = trimmed.indexOf('{')
  const end = trimmed.lastIndexOf('}')
  return start >= 0 && end > start ? trimmed.slice(start, end + 1) : null
}

// The last assistant `message_end`, not `agent_end`: agent_end repeats the whole conversation on one line, which a
// long run pushes past the tail read.
export function finalText(eventsText: string): string | null {
  let reply = null
  for (const line of eventsText.split('\n')) {
    let e
    try {
      e = JSON.parse(line)
    } catch {
      continue
    }
    if (e?.type === 'message_end' && e.message?.role === 'assistant') reply = e.message
  }
  if (!reply || FAILED_STOPS.includes(reply.stopReason)) return null
  return extractJson(textOf(reply))
}

export async function finalMessage($, runDir: string): Promise<string | null> {
  const path = `${runDir}/events.jsonl`
  const stat = await $.fs.stat(path).catch(() => null)
  if (!stat || stat.size === 0) return null
  const offset = Math.max(0, stat.size - EVENTS_TAIL_BYTES)
  const text = await $.fs.read(path, { offset, length: stat.size - offset }).catch(() => null)
  return typeof text === 'string' ? finalText(text) : null
}

export const omp: HarnessAdapter = {
  id: 'omp',
  spansProviders: true,
  detect,
  catalogue,
  prepare,
  loginStatus,
  invocation,
  parseEvent,
  finalMessage,
}

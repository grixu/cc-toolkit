// Asks GitHub through `gh`, and says in a few words why there is no answer.
import { execFileSync } from 'node:child_process'

const TIMEOUT_MS = 20_000

// `gh` prints the server's answer on failure too, so a reason is built here and never copied from the output.
export function askGh(checkout, args) {
  try {
    const environment = { ...process.env, GH_PROMPT_DISABLED: '1' }
    const stdio = ['ignore', 'pipe', 'pipe']
    return { answer: execFileSync('gh', args, { cwd: checkout, encoding: 'utf8', env: environment, maxBuffer: 1 << 28, stdio, timeout: TIMEOUT_MS }) }
  } catch (error) {
    return { failure: reasonOf(error) }
  }
}

// No `gh`, no login, no network or no such command all mean the same here: ask the next source.
export function ghJson(checkout, args) {
  return parseJson(askGh(checkout, args).answer ?? '')
}

// Null when the text is not JSON. The parser's own error is dropped, because it quotes the text.
export function parseJson(text) {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

function reasonOf({ code, stderr }) {
  if (code === 'ENOENT') return 'gh is not installed'
  if (code === 'ETIMEDOUT') return 'gh did not answer in time'

  const status = String(stderr).match(/\(HTTP (\d{3})\)/)?.[1]
  return status ? `HTTP ${status}` : 'gh failed'
}

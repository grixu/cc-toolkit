// Runs the aws CLI against the Cloudflare R2 bucket. Keys come from the environment only: CI sets them, and locally
// scripts/with-r2-keys.sh exports them.
import { spawnSync } from 'node:child_process'

const R2_VARS = ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET']

export function requireKeys() {
  const missing = R2_VARS.filter((k) => !process.env[k])
  if (missing.length) {
    throw new Error(`missing ${missing.join(', ')}; run through pnpm eval:data or eval:cases, and create the missing key file with: bash scripts/r2-secrets-init.sh`)
  }
}

function aws(args, stderr) {
  requireKeys()
  const env = {
    ...process.env,
    AWS_ACCESS_KEY_ID: process.env.R2_ACCESS_KEY_ID,
    AWS_SECRET_ACCESS_KEY: process.env.R2_SECRET_ACCESS_KEY,
    AWS_DEFAULT_REGION: 'auto',
  }
  const endpoint = `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`
  const res = spawnSync('aws', [...args, '--endpoint-url', endpoint], { env, stdio: ['ignore', 'pipe', stderr], encoding: 'utf8' })
  if (res.error?.code === 'ENOENT') throw new Error('the aws CLI is not installed; install it with: uv tool install awscli')
  if (res.error) throw res.error
  return res
}

export function s3(...args) {
  const quiet = args[0] === 'cp' ? ['--only-show-errors'] : []
  const res = aws(['s3', ...args, ...quiet], 'inherit')
  if (res.status !== 0) throw new Error(`aws s3 ${args[0]} failed`)
  return res.stdout
}

// Single objects with conditional writes, which `aws s3 cp` does not offer.
export const objects = {
  // Returns the ETag, or null when the key does not exist.
  get(key, file) {
    const res = aws(['s3api', 'get-object', '--bucket', process.env.R2_BUCKET, '--key', key, file, '--output', 'json'], 'pipe')
    if (res.status === 0) return JSON.parse(res.stdout).ETag
    if (/NoSuchKey/.test(res.stderr)) return null
    throw new Error(`get ${key}: ${res.stderr.trim()}`)
  },
  exists(key) {
    const res = aws(['s3api', 'head-object', '--bucket', process.env.R2_BUCKET, '--key', key], 'pipe')
    if (res.status === 0) return true
    if (/\(404\)/.test(res.stderr)) return false
    throw new Error(`head ${key}: ${res.stderr.trim()}`)
  },
  delete(key) {
    const res = aws(['s3api', 'delete-object', '--bucket', process.env.R2_BUCKET, '--key', key], 'pipe')
    if (res.status !== 0) throw new Error(`delete ${key}: ${res.stderr.trim()}`)
  },
  // With `expect` (an ETag, or null for "must not exist yet") returns false when someone else wrote the key first.
  put(key, file, { expect } = {}) {
    const condition = expect === undefined ? [] : expect === null ? ['--if-none-match', '*'] : ['--if-match', expect]
    const res = aws(['s3api', 'put-object', '--bucket', process.env.R2_BUCKET, '--key', key, '--body', file, ...condition], 'pipe')
    if (res.status === 0) return true
    if (condition.length && /PreconditionFailed|ConditionalRequestConflict/.test(res.stderr)) return false
    throw new Error(`put ${key}: ${res.stderr.trim()}`)
  },
}

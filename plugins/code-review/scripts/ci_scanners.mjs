// Reads what the secret, workflow and dependency scanners in the project's own CI said about the commit under review.
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { checkedOutBranch, git } from './change_diffs.mjs'
import { askGh, ghJson, parseJson } from './github.mjs'
import { contextArgument, optionalArgument, readJson, writeJson } from './review_context.mjs'
import { plainRule, sarifFindings } from './sarif.mjs'

const SCANNERS = [
  { tool: 'Gitleaks', pattern: /gitleaks/i },
  { tool: 'zizmor', pattern: /zizmor/i },
  { tool: 'OSV-Scanner', pattern: /osv-scanner/i },
]
const WORKFLOWS = '.github/workflows'
const API = 'repos/{owner}/{repo}'
const COMMIT = /^[0-9a-f]{40,64}$/
const MAX_ARTIFACT_BYTES = 20_000_000
const MAX_ARTIFACTS = 5
const CHECKOUT_ON_RUNNER = /^\/(?:github\/workspace|(?:home|Users)\/runner\/work\/[^/]+\/[^/]+)\//

const context = contextArgument()
const report = scan(readJson(join(context, 'scope.json')))
writeJson(join(context, 'ci-scanners.json'), report)
console.log(JSON.stringify(report, null, 1))

function scan(scope) {
  const scanners = scannersInUse(scope.checkout)
  if (scanners.length === 0) return { scanners }

  const review = describeReview(scope)
  return { commit: review.head, scanners: scanners.map((scanner) => ({ tool: scanner.tool, ...resultOf(scanner, review) })) }
}

function scannersInUse(checkout) {
  const workflows = workflowFiles(checkout).map((path) => ({ path, text: withoutComments(readFileSync(join(checkout, path), 'utf8')) }))
  return SCANNERS
    .map((scanner) => ({ ...scanner, workflows: workflows.filter(({ text }) => scanner.pattern.test(text)).map(({ path }) => path) }))
    .filter(({ workflows: naming }) => naming.length > 0)
}

function workflowFiles(checkout) {
  try {
    return readdirSync(join(checkout, WORKFLOWS)).filter((name) => /\.ya?ml$/.test(name)).map((name) => `${WORKFLOWS}/${name}`)
  } catch {
    return []
  }
}

// `# zizmor: ignore[…]` stands in many workflows that do not run zizmor.
function withoutComments(yaml) {
  return yaml.replace(/(^|\s)#.*$/gm, '$1')
}

function describeReview({ checkout, files, skipped = [], stack, diff_args: diffArgs }) {
  const pullRequest = pullRequestOf(checkout, stack)
  const branch = pullRequest.branch === undefined ? stack?.current?.branch ?? checkedOutBranch(checkout) : pullRequest.branch
  return {
    checkout,
    head: git(checkout, ['rev-parse', 'HEAD']).trim(),
    branch,
    refs: [...(pullRequest.number ? [`refs/pull/${pullRequest.number}/merge`, `refs/pull/${pullRequest.number}/head`] : []), ...(branch ? [`refs/heads/${branch}`] : [])],
    isUncommitted: diffArgs?.length === 1 && diffArgs[0] === 'HEAD',
    // A lockfile is skipped by the lenses, and it is where OSV-Scanner finds things.
    changed: new Set([...files, ...skipped].map(({ path }) => path)),
    tracked: new Set(git(checkout, ['ls-files', '-z']).split('\0')),
  }
}

function pullRequestOf(checkout, stack) {
  const named = optionalArgument('pr') ?? stack?.current?.pr
  const found = ghJson(checkout, ['pr', 'view', ...(named ? [String(named)] : []), '--json', 'number,headRefName,isCrossRepository'])
  // A fork's branch may share its name with one of ours.
  return { number: found?.number ?? named, branch: found?.isCrossRepository ? null : found?.headRefName }
}

function resultOf(scanner, review) {
  if (review.isUncommitted) return skipped('the change is not committed, so CI has not seen it')

  const alerts = fromCodeScanning(scanner, review)
  if (alerts.findings) return read('code scanning', alerts.findings, review)

  const runs = runsOfCommit(scanner, review)
  if (runs.missing) return skipped(`${alerts.missing}; ${runs.missing}`)
  if (runs.length === 0) return earlierResult(scanner, review)
  if (runs.some(({ status }) => status !== 'completed')) return skipped('still running on this commit')

  const artifact = fromArtifacts(scanner, runs, review)
  if (artifact.findings) return read('artifact', artifact.findings, review)

  return fromJobs(scanner, runs, `${alerts.missing}; ${artifact.missing}`, review)
}

function skipped(reason) {
  return { state: 'skipped', reason }
}

function read(source, found, review) {
  const places = found.map((finding) => ({ ...finding, path: repositoryPath(finding.path, review.tracked) }))
  const inChange = places.filter(({ path }) => review.changed.has(path))
  const findings = [...new Map(inChange.map((finding) => [JSON.stringify(finding), finding])).values()]
  return { state: 'read', source, findings, elsewhere: places.length - inChange.length }
}

// OSV-Scanner writes the absolute path of the machine it ran on.
function repositoryPath(uri, tracked) {
  const path = decoded(uri ?? '').replace(/^file:\/\//, '')
  if (!path.startsWith('/')) return path.replace(/^\.\//, '')
  if (CHECKOUT_ON_RUNNER.test(path)) return path.replace(CHECKOUT_ON_RUNNER, '')

  const parts = path.split('/')
  return parts.map((_, start) => parts.slice(start).join('/')).find((candidate) => tracked.has(candidate)) ?? null
}

function decoded(uri) {
  try {
    return decodeURIComponent(uri)
  } catch {
    return uri
  }
}

function fromCodeScanning({ pattern }, { checkout, head, refs }) {
  let missing = 'code scanning: no result for this commit'
  for (const ref of refs) {
    const query = `ref=${encodeURIComponent(ref)}&per_page=100`
    const { answer, failure } = askGh(checkout, ['api', `${API}/code-scanning/analyses?${query}`])
    if (failure) {
      missing = `code scanning: ${failure}`
      continue
    }

    const [latest] = listOf(parseJson(answer)).filter(({ tool }) => pattern.test(tool?.name ?? '')).sort(newestFirst)
    if (latest && !latest.error && covers(latest.commit_sha, head, checkout)) return openAlerts(pattern, query, checkout)
  }
  return { missing }
}

function openAlerts(pattern, query, checkout) {
  const fields = '{tool: .tool.name, rule: .rule.id, severity: (.rule.security_severity_level // .rule.severity), '
    + 'path: .most_recent_instance.location.path, line: .most_recent_instance.location.start_line}'
  const { answer, failure } = askGh(checkout, ['api', '--paginate', `${API}/code-scanning/alerts?state=open&${query}`, '--jq', `.[] | ${fields} | tojson`])
  if (failure) return { missing: `code scanning alerts: ${failure}` }

  const alerts = answer.split('\n').filter(Boolean).map(parseJson)
  if (alerts.some((alert) => !alert?.tool || !alert.rule || !alert.path)) return { missing: 'code scanning alerts: unexpected answer' }

  return {
    findings: alerts.filter(({ tool }) => pattern.test(tool)).map(({ rule, severity, path, line }) => ({ rule: plainRule(rule), severity, path, line })),
  }
}

// A pull request's workflow scans the merge of the head into its base.
function covers(commit, head, checkout) {
  if (commit === head) return true
  if (!COMMIT.test(commit ?? '')) return false

  return listOf(ghJson(checkout, ['api', `${API}/git/commits/${commit}`])?.parents).some(({ sha }) => sha === head)
}

function runsOfCommit(scanner, { checkout, head }) {
  const { answer, failure } = askGh(checkout, ['api', `${API}/actions/runs?head_sha=${head}&per_page=100`])
  return failure ? { missing: `workflow runs: ${failure}` } : latestRuns(scanner, answer)
}

// The newest run of each workflow that names the scanner.
function latestRuns({ workflows }, answer) {
  const runs = listOf(parseJson(answer)?.workflow_runs).sort(newestFirst)
  return workflows.map((workflow) => runs.find(({ path }) => path?.split('@')[0] === workflow)).filter(Boolean)
}

function earlierResult(scanner, { checkout, branch, head }) {
  const { answer } = branch ? askGh(checkout, ['api', `${API}/actions/runs?branch=${encodeURIComponent(branch)}&status=completed&per_page=100`]) : {}
  const [last] = latestRuns(scanner, answer ?? '').sort(newestFirst)
  if (!last || last.head_sha === head) return skipped('no run for this commit')

  return { state: 'stale', commit: last.head_sha, conclusion: last.conclusion }
}

function fromArtifacts({ pattern }, runs, { checkout }) {
  const artifacts = runs.flatMap(({ id }) => {
    const listed = listOf(ghJson(checkout, ['api', `${API}/actions/runs/${id}/artifacts?per_page=100`])?.artifacts)
    return listed.filter(({ name, expired }) => !expired && (/sarif/i.test(name) || pattern.test(name))).map((artifact) => ({ ...artifact, run: id }))
  })
  if (artifacts.length > MAX_ARTIFACTS || artifacts.some(({ size_in_bytes: size }) => size > MAX_ARTIFACT_BYTES)) return { missing: 'too many or too large SARIF artifacts' }

  const files = artifacts.map((artifact) => sarifTexts(artifact, checkout))
  // One lost file may be the one with the findings.
  if (files.includes(null)) return { missing: 'a SARIF artifact could not be downloaded' }

  const results = files.flat().map((text) => sarifFindings(text, pattern)).filter(Boolean)
  return results.length > 0 ? { findings: results.flat() } : { missing: 'no readable SARIF artifact' }
}

// An artifact may quote a secret, so it stays outside the context directory and is deleted at once.
function sarifTexts({ run, name }, checkout) {
  const directory = mkdtempSync(join(tmpdir(), 'ci-scanners-'))
  try {
    const { failure } = askGh(checkout, ['run', 'download', String(run), `--name=${name}`, '--dir', directory])
    if (failure) return null

    return readdirSync(directory, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && /\.(?:sarif|json)$/i.test(entry.name))
      .map((entry) => readFileSync(join(entry.parentPath ?? entry.path, entry.name), 'utf8'))
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

function fromJobs({ pattern }, runs, unread, { checkout }) {
  const jobs = runs.flatMap(({ id }) => scannerJobs(pattern, listOf(ghJson(checkout, ['api', `${API}/actions/runs/${id}/jobs?per_page=100`])?.jobs)))
  const conclusion = ['failure', 'success'].find((outcome) => jobs.some((job) => job.conclusion === outcome))
  return conclusion ? { state: 'job', conclusion, reason: unread } : skipped(`${unread}; no finished job of it on this commit`)
}

// The step that ran the scanner, since its job may have failed over something else.
function scannerJobs(pattern, jobs) {
  const steps = jobs.flatMap((job) => listOf(job.steps)).filter(({ name }) => pattern.test(name ?? ''))
  if (steps.length > 0) return steps

  const named = jobs.filter(({ name }) => pattern.test(name ?? ''))
  return named.length > 0 || jobs.length > 1 ? named : jobs
}

function newestFirst(a, b) {
  return String(b.created_at).localeCompare(String(a.created_at))
}

function listOf(value) {
  return Array.isArray(value) ? value : []
}

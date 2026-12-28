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
const MERGE_REF = /^refs\/pull\/\d+\/merge$/
const FINISHED = new Set(['success', 'failure', 'skipped'])
const MAX_ARTIFACT_BYTES = 20_000_000
const MAX_ARTIFACTS = 5
// OSV-Scanner's own container mounts the checkout at `/src`.
const CHECKOUT_ON_RUNNER = /^\/(?:src|github\/workspace|(?:home|Users)\/runner\/work\/[^/]+\/[^/]+)\//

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

function describeReview({ checkout, files, skipped: skippedFiles = [], stack, diff_args: diffArgs }) {
  const pullRequest = pullRequestOf(checkout, stack)
  const localBranch = stack?.current?.branch ?? checkedOutBranch(checkout)
  const branch = pullRequest.branch === undefined ? localBranch : pullRequest.branch
  const pullRequestRefs = pullRequest.number ? [`refs/pull/${pullRequest.number}/merge`, `refs/pull/${pullRequest.number}/head`] : []
  // A lockfile is skipped by the lenses, and it is where OSV-Scanner finds things.
  const changed = new Set([...files, ...skippedFiles].map(({ path }) => path))
  return {
    checkout,
    head: git(checkout, ['rev-parse', 'HEAD']).trim(),
    branch,
    refs: [...pullRequestRefs, ...(branch ? [`refs/heads/${branch}`] : [])],
    changed,
    hasUncommittedEdits: !coversCommitsOnly(diffArgs) && uncommittedPaths(checkout).some((path) => changed.has(path)),
    tracked: new Set(git(checkout, ['ls-files', '-z']).split('\0')),
  }
}

function coversCommitsOnly(diffArgs) {
  return Boolean(diffArgs?.some((argument) => argument.includes('..')))
}

function uncommittedPaths(checkout) {
  const edited = git(checkout, ['diff', '--name-only', '-z', 'HEAD'])
  const untracked = git(checkout, ['ls-files', '--others', '--exclude-standard', '-z'])
  return (edited + untracked).split('\0').filter(Boolean)
}

function pullRequestOf(checkout, stack) {
  const named = optionalArgument('pr') ?? stack?.current?.pr
  const found = ghJson(checkout, ['pr', 'view', ...(named ? [String(named)] : []), '--json', 'number,headRefName,isCrossRepository'])
  // A fork's branch may share its name with one of ours.
  return { number: found?.number ?? named, branch: found?.isCrossRepository ? null : found?.headRefName }
}

function resultOf(scanner, review) {
  if (review.hasUncommittedEdits) return skipped('the change has uncommitted edits, which CI has not seen')

  const runs = runsOfCommit(scanner, review)
  if (runs.some?.(({ status }) => status !== 'completed')) return skipped('still running on this commit')

  const jobs = runs.missing ? runs : jobsOf(scanner, runs, review)
  const alerts = unlessPartial(fromCodeScanning(scanner, review), jobs)
  if (alerts.findings) return resultWithinChange('code scanning', alerts.findings, review)
  if (runs.missing) return skipped(joined(alerts.missing, runs.missing))
  if (runs.length === 0) return earlierResult(scanner, review)

  const artifact = unlessPartial(fromArtifacts(scanner, runs, review), jobs)
  if (artifact.findings) return resultWithinChange('artifact', artifact.findings, review)

  return fromJobs(jobs, joined(alerts.missing, artifact.missing))
}

function skipped(reason) {
  return { state: 'skipped', reason }
}

// A scanner fails its job on a hit, so only a failed job with no hit or no report of its own is suspect.
function mayLackReport(jobs, hitsPerReport) {
  const failed = jobs.filter(({ conclusion }) => conclusion === 'failure').length
  if (failed === 0) return false

  const ran = jobs.filter(({ conclusion }) => conclusion !== 'skipped').length
  return hitsPerReport.length < ran || hitsPerReport.filter((hits) => hits > 0).length < failed
}

function joined(...reasons) {
  return [...new Set(reasons)].join('; ')
}

// Each job of a matrix uploads its own part, and the part that is missing may be the one with the findings.
function unlessPartial(result, jobs) {
  if (result.missing) return result
  if (jobs.missing) return jobs
  if (jobs.some(({ conclusion }) => !FINISHED.has(conclusion))) return { missing: 'a job of it did not finish' }

  return mayLackReport(jobs, result.hitsPerReport) ? { missing: 'a job of it failed, perhaps before its report' } : result
}

function resultWithinChange(source, found, review) {
  const places = found.map((finding) => ({ ...finding, path: repositoryPath(finding.path, review.tracked) }))
  const inChange = places.filter(({ path }) => review.changed.has(path))
  const findings = [...new Map(inChange.map((finding) => [JSON.stringify(finding), finding])).values()]
  return { state: 'read', source, findings, elsewhere: places.length - inChange.length }
}

// OSV-Scanner writes the absolute path of the machine it ran on. Under an unknown folder, the longest tracked end of it wins.
function repositoryPath(uri, tracked) {
  const path = decoded(uri ?? '').replace(/^file:\/\//, '')
  if (!path.startsWith('/')) return path.replace(/^\.\//, '')
  if (CHECKOUT_ON_RUNNER.test(path)) return path.replace(CHECKOUT_ON_RUNNER, '')

  const parts = path.split('/')
  return parts.map((_, start) => parts.slice(start).join('/')).find((candidate) => tracked.has(candidate))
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

    const analyses = latestByCategory(listOf(parseJson(answer)).filter(({ tool }) => pattern.test(tool?.name ?? '')))
    if (analyses.length > 0 && allCover(analyses, ref, head, checkout)) {
      return { ...openAlerts(pattern, query, checkout), hitsPerReport: analyses.map(({ results_count: hits }) => hits) }
    }
  }
  return { missing }
}

// A matrix uploads one analysis for each of its categories.
function latestByCategory(analyses) {
  const newest = new Map()
  for (const analysis of analyses.sort(newestFirst)) {
    if (!newest.has(analysis.category)) newest.set(analysis.category, analysis)
  }
  return [...newest.values()]
}

// The alerts of a ref come from all its analyses, so one that failed or is older makes them no result for this commit.
function allCover(analyses, ref, head, checkout) {
  if (analyses.some(({ error }) => error)) return false

  const [commit, ...others] = new Set(analyses.map(({ commit_sha: sha }) => sha))
  return others.length === 0 && (commit === head || (MERGE_REF.test(ref) && isMergeOf(head, commit, checkout)))
}

// A pull request's workflow scans the merge of the head into its base.
function isMergeOf(head, commit, checkout) {
  if (!COMMIT.test(commit ?? '')) return false

  const [, mergedHead] = listOf(ghJson(checkout, ['api', `${API}/git/commits/${commit}`])?.parents)
  return mergedHead?.sha === head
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

function runsOfCommit(scanner, { checkout, head }) {
  const { answer, failure } = askGh(checkout, ['api', `${API}/actions/runs?head_sha=${head}&per_page=100`])
  return failure ? { missing: `workflow runs: ${failure}` } : latestRuns(scanner, answer)
}

function latestRuns({ workflows }, answer) {
  const runs = listOf(parseJson(answer)?.workflow_runs).sort(newestFirst)
  return workflows.map((workflow) => runs.find(({ path }) => path?.split('@')[0] === workflow)).filter(Boolean)
}

function earlierResult(scanner, { checkout, branch, head }) {
  if (!branch) return skipped('no run for this commit')

  const { answer } = askGh(checkout, ['api', `${API}/actions/runs?branch=${encodeURIComponent(branch)}&status=completed&per_page=100`])
  const [last] = latestRuns(scanner, answer ?? '').sort(newestFirst)
  if (!last || last.head_sha === head) return skipped('no run for this commit')

  return { state: 'stale', commit: last.head_sha, conclusion: last.conclusion }
}

function fromArtifacts({ pattern }, runs, { checkout }) {
  const lists = runs.map(({ id }) => ghJson(checkout, ['api', `${API}/actions/runs/${id}/artifacts?per_page=100`])?.artifacts?.map((artifact) => ({ ...artifact, run: id })))
  if (lists.includes(undefined)) return { missing: 'a list of artifacts could not be read' }

  const artifacts = lists.flat().filter(({ name, expired }) => !expired && (/sarif/i.test(name) || pattern.test(name)))
  if (artifacts.length > MAX_ARTIFACTS || artifacts.some(({ size_in_bytes: size }) => size > MAX_ARTIFACT_BYTES)) return { missing: 'too many or too large SARIF artifacts' }

  const files = artifacts.map((artifact) => sarifTexts(artifact, checkout))
  // One lost file may be the one with the findings.
  if (files.includes(null)) return { missing: 'a SARIF artifact could not be downloaded' }

  const reports = files.flat().map(parseJson)
  if (reports.includes(null)) return { missing: 'a SARIF artifact could not be read' }

  const results = reports.map((report) => sarifFindings(report, pattern)).filter(Boolean)
  if (results.length === 0) return { missing: 'no readable SARIF artifact' }

  return { findings: results.flat(), hitsPerReport: results.map((findings) => findings.length) }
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

function fromJobs(jobs, whyUnread) {
  if (jobs.missing) return skipped(joined(whyUnread, jobs.missing))

  const conclusions = jobs.map(({ conclusion }) => conclusion).filter((conclusion) => conclusion && conclusion !== 'skipped')
  if (conclusions.length === 0) return skipped(`${whyUnread}; no finished job of it on this commit`)

  const conclusion = conclusions.find((outcome) => outcome !== 'success') ?? 'success'
  return { state: 'job', conclusion, reason: whyUnread }
}

function jobsOf({ pattern }, runs, { checkout }) {
  const lists = runs.map(({ id }) => ghJson(checkout, ['api', `${API}/actions/runs/${id}/jobs?per_page=100`])?.jobs)
  return lists.includes(undefined) ? { missing: 'a list of jobs could not be read' } : lists.flatMap((jobs) => scannerJobs(pattern, jobs))
}

// Whole jobs, since the step named after a scanner may be the one that installs it.
function scannerJobs(pattern, jobs) {
  const isOnlyJob = jobs.length === 1
  return isOnlyJob ? jobs : jobs.filter(({ name, steps }) => [name, ...listOf(steps).map((step) => step.name)].some((text) => pattern.test(text ?? '')))
}

function newestFirst(a, b) {
  return String(b.created_at).localeCompare(String(a.created_at))
}

function listOf(value) {
  return Array.isArray(value) ? value : []
}

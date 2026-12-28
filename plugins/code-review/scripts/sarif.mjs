// Reads a scanner's SARIF report and keeps nothing of it that could hold a secret.
const PLAIN_RULE = /^[\w./:@-]{1,120}$/
const SEVERITY_BY_SCORE = [[9, 'critical'], [7, 'high'], [4, 'medium'], [0, 'low']]

// Null when the report is not SARIF or no run in it is this tool's. A message, a snippet or a fingerprint may quote the
// secret a scanner found, so findings are built from named fields only.
export function sarifFindings(report, toolPattern) {
  if (!Array.isArray(report.runs)) return null

  const own = report.runs.filter((run) => toolPattern.test(run?.tool?.driver?.name ?? '') && Array.isArray(run.results))
  return own.length > 0 ? own.flatMap(({ tool, results }) => results.filter(Boolean).map((result) => findingOf(result, rulesOf(tool)))) : null
}

function rulesOf({ driver }) {
  return Array.isArray(driver.rules) ? driver.rules.filter(Boolean) : []
}

export function plainRule(rule) {
  return PLAIN_RULE.test(rule ?? '') ? rule : 'unnamed rule'
}

function findingOf(result, rules) {
  const { artifactLocation, region } = result.locations?.[0]?.physicalLocation ?? {}
  return {
    rule: plainRule(result.ruleId),
    severity: severityOf(result, rules.find(({ id }) => id === result.ruleId)),
    path: artifactLocation?.uri ?? null,
    line: Number.isInteger(region?.startLine) ? region.startLine : null,
  }
}

// Gitleaks grades nothing.
function severityOf({ level, properties }, rule) {
  const score = Number.parseFloat(rule?.properties?.['security-severity'])
  if (score >= 0) return SEVERITY_BY_SCORE.find(([lowest]) => score >= lowest)[1]

  const own = properties?.['zizmor/severity'] ?? level
  return typeof own === 'string' && /^[a-z]+$/i.test(own) ? own.toLowerCase() : null
}

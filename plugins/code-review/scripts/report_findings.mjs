// Reads the open findings back out of a rendered review report.
const FILE_HEADING = /^### `?(.+?)`?$/
const FINDING = /^- `([^`]+)` · (.+?) · (high|medium|nit|KEEP|REMOVE|REWRITE|MOVE|ADD) · (.+?) — (.+)$/
const EARLIER_MARK = / \(from (\d{4}-\d{2}-\d{2})\)$/
// The merge judges anew, each time, what the layers above did to the cited lines.
const LAYER_MARK = / \((?:fixed|rewritten) in \S+\)$/
const WRAPPED_LINE = /\n[ \t]+(?=\S)/g
// A project's own hookify rule may catch secrets under any name.
const SECRET_RULE = /secret|credential|password|token|api[-_ ]?key/i
const LINE_RANGE = /L(\d+)(?:\s*[-–]\s*L?(\d+))?/g

export function parseReport(report, today) {
  const findings = []
  const unparsed = []
  let path = null

  for (const line of report.replace(WRAPPED_LINE, ' ').split('\n')) {
    const heading = line.match(FILE_HEADING)
    if (heading) path = heading[1]
    // The first bold block after the files opens the sections that hold no open finding.
    else if (line.startsWith('**')) path = null
    else if (path && line.startsWith('- ')) {
      const finding = parseFinding(line, path, today)
      if (!finding) unparsed.push(line)
      else if (finding.grade !== 'KEEP') findings.push(finding)
    }
  }
  return { findings, unparsed }
}

function parseFinding(line, path, today) {
  const from = line.match(EARLIER_MARK)?.[1] ?? today
  const bullet = line.replace(EARLIER_MARK, '').replace(LAYER_MARK, '').match(FINDING)
  if (!bullet) return null

  const [, family, rule, grade, location, text] = bullet
  return { path, family, rule, grade, lines: lineRanges(location), text, from }
}

export function isSecretRule(rule) {
  return SECRET_RULE.test(rule)
}

export function lineRanges(location) {
  return [...location.matchAll(LINE_RANGE)].map(([, first, last]) => [Number(first), Number(last ?? first)])
}

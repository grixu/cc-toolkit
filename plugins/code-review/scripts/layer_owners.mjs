// Names the layer of a stack that introduced a cited place, and where that place sits in the layer's own head.
import { git } from './change_diffs.mjs'
import { lineRanges } from './report_findings.mjs'
import { changedPaths, forkPoints, tryGit } from './stack_sources.mjs'

const BLAME_LINE = /^([0-9a-f]{40,64}) (\d+) (\d+)/

// Layers run from the bottom of the stack up, and the last one is the commit under review.
export function assignSites(sites, { checkout, trunkBase, layers }) {
  const owners = commitOwners(layers, trunkBase, checkout)
  const blame = blameReader(checkout)
  const layersThatChange = changeReader(layers, checkout)
  const { head: reviewedHead } = layers.at(-1)

  return sites.map(({ id, path, lines }) => {
    const cited = citedLines(blame(reviewedHead, path), lines).filter(({ commit }) => owners.has(commit))
    if (cited.length === 0) return { id, layers: [], changed_by: layersThatChange(path) }

    const placeIn = ({ branch, pr, head }, index) => {
      const own = cited.filter(({ commit }) => owners.get(commit) === index + 1)
      return own.length > 0 ? [{ number: index + 1, branch, pr, lines: rangesOf(own), lines_at_head: linesAt(blame(head, path), own) }] : []
    }
    return { id, layers: layers.flatMap(placeIn) }
  })
}

// Each commit of the stack with the number of its layer, the lowest one that has it.
function commitOwners(layers, trunkBase, checkout) {
  const owners = new Map()
  const claim = (tip, number) => {
    const commits = tryGit(checkout, ['rev-list', tip, `^${trunkBase}`])?.split('\n') ?? []
    for (const commit of commits) if (!owners.has(commit)) owners.set(commit, number)
  }

  layers.forEach(({ base, head }, index) => {
    // After a layer below was amended, its old commits live only here, under the commit this layer was cut from.
    if (base) {
      layers.slice(0, index).forEach((lower, below) => {
        for (const commit of forkPoints(lower.branch, base, checkout)) claim(commit, below + 1)
      })
      if (index > 0) claim(base, index)
    }
    claim(head, index + 1)
  })
  return owners
}

function blameReader(checkout) {
  const read = new Map()
  return (commit, path) => {
    const key = `${commit}:${path}`
    if (!read.has(key)) read.set(key, blameLines(checkout, commit, path))
    return read.get(key)
  }
}

// Whitespace and moves inside the file are ignored: a layer that only indents a line did not introduce it.
function blameLines(checkout, commit, path) {
  if (tryGit(checkout, ['cat-file', '-e', `${commit}:${path}`]) === null) return []

  const listing = git(checkout, ['blame', '--porcelain', '-w', '-M', commit, '--', path])
  return listing.split('\n').map((line) => line.match(BLAME_LINE)).filter(Boolean)
    .map(([, origin, originLine, line]) => ({ commit: origin, originLine, line: Number(line) }))
}

function citedLines(blamed, lines) {
  const ranges = lineRanges(lines ?? '')
  return blamed.filter(({ line }) => ranges.some(([first, last]) => first <= line && line <= last))
}

// Null when the layer's own head has no such lines at this path: the file was renamed since, or the layer amended.
function linesAt(blamed, cited) {
  const isCited = ({ commit, originLine }) => cited.some((line) => line.commit === commit && line.originLine === originLine)
  return rangesOf(blamed.filter(isCited))
}

function rangesOf(blamed) {
  const ranges = []
  for (const { line } of blamed) {
    if (ranges.at(-1)?.[1] === line - 1) ranges.at(-1)[1] = line
    else ranges.push([line, line])
  }
  return ranges.map(([first, last]) => (first === last ? `L${first}` : `L${first}-${last}`)).join(', ') || null
}

function changeReader(layers, checkout) {
  let changes
  return (path) => {
    changes ??= layers.map(({ branch, base, head }) => ({ branch, paths: base ? changedPaths(checkout, base, head) : [] }))
    return changes.filter(({ paths }) => paths.includes(path)).map(({ branch }) => branch)
  }
}

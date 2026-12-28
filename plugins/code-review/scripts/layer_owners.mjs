// Names the layer of a stack that introduced a cited place, and where that place sits in the layer's own head.
import { lineRanges } from './report_findings.mjs'
import { changedPaths, tryGit } from './stack_sources.mjs'

const BLAME_LINE = /^([0-9a-f]{40,64}) (\d+) (\d+)/

// Layers run from the bottom of the stack up, and the last one is the commit under review.
export function assignSites(sites, { checkout, trunk, layers }) {
  const owners = commitOwners(layers, trunk, checkout)
  const blame = blameReader(checkout)
  return sites.map(({ id, path, lines }) => {
    const cited = citedCommits(blame(layers.at(-1).head, path), lines).filter(({ commit }) => owners.has(commit))
    if (cited.length === 0) return { id, layers: [], changed_by: layersThatChange(path, layers, checkout) }

    const placeIn = ({ branch, pr, head }, index) => {
      const own = cited.filter(({ commit }) => owners.get(commit) === index + 1)
      return own.length > 0 ? [{ number: index + 1, branch, pr, lines: rangesOf(own), lines_at_head: linesAt(blame(head, path), own) }] : []
    }
    return { id, layers: layers.flatMap(placeIn) }
  })
}

// Each commit of the stack with the number of its layer, the lowest one that has it.
function commitOwners(layers, trunk, checkout) {
  const owners = new Map()
  const claim = (tip, number) => {
    const commits = tryGit(checkout, ['rev-list', tip, `^${trunk}`])?.split('\n') ?? []
    for (const commit of commits) if (!owners.has(commit)) owners.set(commit, number)
  }

  layers.forEach(({ base, head }, index) => {
    // After the layer below was amended, its old commits live only here, under the commit this layer was cut from.
    if (base && index > 0) claim(base, index)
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
  const listing = tryGit(checkout, ['blame', '--porcelain', '-w', '-M', commit, '--', path]) ?? ''
  return listing.split('\n').map((line) => line.match(BLAME_LINE)).filter(Boolean)
    .map(([, origin, originLine, line]) => ({ commit: origin, originLine, line: Number(line) }))
}

function citedCommits(blamed, lines) {
  const ranges = lineRanges(lines ?? '')
  return blamed.filter(({ line }) => ranges.some(([first, last]) => first <= line && line <= last))
}

// Null when the layer had the file under another name.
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

function layersThatChange(path, layers, checkout) {
  return layers.filter(({ base, head }) => base && changedPaths(checkout, base, head).includes(path)).map(({ branch }) => branch)
}

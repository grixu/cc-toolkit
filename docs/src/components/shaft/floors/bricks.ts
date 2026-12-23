import * as T from 'three/webgpu'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import {
  attribute, float, hash, mix, mx_noise_float, positionGeometry, positionLocal, smoothstep, step, uniform, varying,
  vec2, vec3,
} from 'three/tsl'
import { type Node, shared } from '../environment/uniforms'
import { type Kit } from './floor'

export const BRICK = 0.4
const COLUMNS = 8
const ROWS = 8
const RISE_AT = 1.3
const RISE_SECONDS = 0.55
const RISE_DEPTH = ROWS * BRICK + 0.6
/** Cracked bricks darken, so that the light in the cracks stands out. */
export const SCORCHED = 0.4

export type Cell = [column: number, row: number]

/** Middle of a brick in the wall's own space, whose origin is the middle of its base. */
export const brickCentre = ([column, row]: Cell) =>
  new T.Vector3((column - (COLUMNS - 1) / 2) * BRICK, (row + 0.5) * BRICK, 0)

const isSame = ([a, b]: Cell, [c, d]: Cell) => a === c && b === d

/** The bricks that stay. The faulty ones are separate meshes, as each of them leaves on its own. */
export function createBrickWall({ clock, palette }: Kit, faulty: Cell[], evenAt: number) {
  const cells: Cell[] = []
  for (let row = 0; row < ROWS; row++) {
    for (let column = 0; column < COLUMNS; column++) {
      if (!faulty.some((cell) => isSame(cell, [column, row]))) cells.push([column, row])
    }
  }

  const geometry = brickGeometry()
  geometry.setAttribute('cell', new T.InstancedBufferAttribute(new Float32Array(cells.flat()), 2))
  const cell: Node = attribute('cell', 'vec2')
  const seed: Node = seedOf(cell)

  const unevenness = seed.sub(0.5).mul(0.16).mul(smoothstep(evenAt, evenAt + 0.3, clock).oneMinus())
  const centre = cell.sub(vec2((COLUMNS - 1) / 2, -0.5)).mul(BRICK)
  const material = new T.MeshStandardNodeMaterial({ roughness: 0.55 })
  material.positionNode = positionLocal.add(vec3(centre.x, centre.y.sub(sunk(clock, cell)), unevenness))
  material.colorNode = palette.tone('--shaft-brick').mul(varying(brickShade(seed)))

  const sweep = clock.sub(evenAt + 0.25).mul(5.5).sub(varying(cell.x.add(cell.y.mul(0.6)).mul(BRICK)))
  material.emissiveNode = shared.accent.mul(smoothstep(0.5, 0, sweep.abs())).mul(shared.glow).mul(0.9)

  const mesh = new T.Mesh(geometry, material)
  mesh.count = cells.length
  mesh.frustumCulled = false
  mesh.castShadow = mesh.receiveShadow = true
  return mesh
}

/** A brick with cracks that start to glow once `found` rises. */
export function createFaultyBrick({ clock, palette }: Kit, cell: Cell) {
  const found = uniform(0)
  const address = vec2(...cell)
  const material = new T.MeshStandardNodeMaterial({ roughness: 0.55 })
  material.positionNode = positionLocal.sub(vec3(0, sunk(clock, address), 0))
  const scorched = mix(float(1), float(SCORCHED), found.min(1))
  material.colorNode = palette.tone('--shaft-brick').mul(brickShade(seedOf(address))).mul(scorched)
  material.emissiveNode = shared.accent
    .mul(cracks(positionGeometry.xy.div(BRICK), address).mul(3).add(0.12))
    .mul(found)
    .mul(shared.glow)

  const mesh = new T.Mesh(brickGeometry(), material)
  mesh.castShadow = mesh.receiveShadow = true
  mesh.frustumCulled = false
  return { mesh, found }
}

/** The face of the wall as a function of a point on it, for whatever shows the wall a second time. */
export function wallFace(point: Node, faulty: Cell[]) {
  const grid: Node = point.div(BRICK).add(vec2(COLUMNS / 2, 0))
  const cell = grid.floor()
  const within: Node = grid.fract().sub(0.5)

  const edge = within.x.abs().max(within.y.abs())
  const joint = smoothstep(0.47, 0.43, edge)
  const inWall = step(0, grid.x).mul(step(grid.x, COLUMNS)).mul(step(0, grid.y)).mul(step(grid.y, ROWS))
  const isFaulty = faulty.reduce<Node>(
    (sum, address) => sum.add(step(cell.sub(vec2(...address)).abs().length(), 0.1)),
    float(0),
  )
  return {
    inWall,
    shade: brickShade(seedOf(cell)).mul(mix(float(0.3), float(1), joint)),
    cracks: cracks(within, cell).mul(isFaulty),
    isFaulty: isFaulty.mul(joint),
  }
}

const brickGeometry = () => new RoundedBoxGeometry(BRICK * 0.97, BRICK * 0.97, BRICK, 2, 0.03)
const seedOf = (cell: Node): Node => hash(cell.x.add(cell.y.mul(COLUMNS)).add(300))
const brickShade = (seed: Node): Node => seed.mul(0.3).add(0.74)

/** The wall rises out of the floor, column by column. */
const sunk = (clock: Node, cell: Node): Node =>
  smoothstep(0, 1, clock.sub(RISE_AT).sub(cell.x.mul(0.07)).div(RISE_SECONDS)).oneMinus().mul(RISE_DEPTH)

function cracks(within: Node, cell: Node): Node {
  const seed = seedOf(cell).mul(50)
  const bend = mx_noise_float(vec3(within.mul(9), seed)).mul(0.09)
  const main = mx_noise_float(vec3(within.add(bend).mul(2.6), seed.add(7))).abs()
  const branches = mx_noise_float(vec3(within.add(bend).mul(5.5), seed.add(19))).abs()
  const fade = smoothstep(0.5, 0.3, within.length())
  return smoothstep(0.075, 0.02, main).add(smoothstep(0.07, 0.02, branches).mul(0.45).mul(fade)).min(1)
}

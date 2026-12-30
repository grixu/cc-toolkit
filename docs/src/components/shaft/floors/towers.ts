import * as T from 'three/webgpu'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import {
  attribute, cos, float, hash, max, mix, normalGeometry, positionGeometry, positionLocal, sin, smoothstep, step,
  transformNormalToView, varying, vec3,
} from 'three/tsl'
import { type Node, shared } from '../environment/uniforms'
import { createRandom } from '../shapes'
import type { Kit } from './floor'

const BLOCK = 0.27
const FLIGHT = 0.62
const TURN = 6.283

interface Tower {
  x: number
  z: number
  width: number
  height: number
  starts: number
}
const LEFT: Tower = { x: 1.2, z: -1.25, width: 4, height: 8, starts: 2.3 }
const MIDDLE: Tower = { x: 2.75, z: -2.1, width: 5, height: 12, starts: 2.75 }
const RIGHT: Tower = { x: 3.75, z: -0.35, width: 3, height: 6, starts: 3.05 }
const TOWERS = [LEFT, MIDDLE, RIGHT]
const BRIDGE_TONE = 3
const BRIDGES_START = 4.15

/** Top corner of the tallest tower, where the last block belongs. */
export const CROWN = new T.Vector3(MIDDLE.x + BLOCK / 2, MIDDLE.height * BLOCK, MIDDLE.z + BLOCK / 2)

interface Block {
  goal: number[]
  /** Where it circles before it is called to its place. */
  swirl: number[]
  starts: number
  seed: number
  tone: number
}

/** Three plans built in parallel, then bridged. Every block flies its own path on the GPU. */
export function createTowers({ clock, palette }: Kit, lockAt: number) {
  const blocks = planBlocks()
  const material = new T.MeshStandardNodeMaterial({ roughness: 0.42, metalness: 0.05 })

  const goal: Node = attribute('goal', 'vec3')
  const info: Node = attribute('info', 'vec3')
  const seed: Node = info.y
  const { risen, flown, sinceArrival, position, turn } = flight(clock, goal, info, lockAt)

  const thump = cos(sinceArrival.mul(30)).mul(max(0, sinceArrival.mul(-7).exp())).mul(step(0, sinceArrival)).mul(0.12)
  const squash = vec3(thump.mul(-0.5).add(1), thump.add(1), thump.mul(-0.5).add(1))
  const size = risen.mul(mix(seed.mul(0.35).add(0.5), float(1), flown))
  material.positionNode = turn(positionGeometry.mul(size).mul(squash)).add(position)
  material.normalNode = transformNormalToView(varying(turn(normalGeometry))).normalize()

  const [left, middle, right, bridge] = ['--shaft-brick', '--shaft-brick-deep', '--shaft-brick-mid', '--shaft-brick']
    .map(palette.tone)
  const tone: Node = varying(info.z)
  const colour = mix(mix(left, middle, step(0.5, tone)), mix(right, bridge, step(2.5, tone)), step(1.5, tone))
  material.colorNode = colour.mul(varying(seed).mul(0.22).add(0.86))

  const arrivalFlash = varying(smoothstep(0.35, 0, sinceArrival.abs()).mul(0.55))
  const { windows, sweep } = windowLight(clock.sub(lockAt), goal, seed)
  const accentLight = arrivalFlash.add(sweep.mul(1.2)).add(varying(flown.oneMinus()).mul(0.35))
  material.emissiveNode = shared.accent
    .mul(accentLight)
    .mul(shared.glow)
    .add(palette.tone('--shaft-lamp').mul(windows).mul(1.7).mul(shared.haze))

  const mesh = new T.Mesh(blockGeometry(blocks), material)
  mesh.count = blocks.length
  mesh.frustumCulled = false
  mesh.castShadow = mesh.receiveShadow = true
  return mesh
}

/** Outlines of the plan, drawn from the ground up before the blocks arrive. */
export function createBlueprint({ clock, palette }: Kit) {
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(TOWERS.flatMap(outline), 3))

  const material = new T.LineBasicNodeMaterial({ transparent: true, depthWrite: false })
  const scan = clock.sub(1.95).mul(3.6)
  const pen = smoothstep(0.35, 0, positionLocal.y.sub(scan).abs())
  material.colorNode = palette.tone('--line-fd3').mul(pen.mul(3).add(1))
  material.opacityNode = step(positionLocal.y, scan).mul(smoothstep(5.3, 4.2, clock)).mul(0.85)

  const lines = new T.LineSegments(geometry, material)
  lines.frustumCulled = false
  return lines
}

function planBlocks() {
  const random = createRandom(41)
  const blocks: Block[] = []

  const add = (x: number, y: number, z: number, starts: number, tone: number) => {
    const angle = random() * TURN
    const radius = 1.5 + random() * 2.2
    const swirl = [Math.cos(angle) * radius + 0.7, 0.5 + random() * 3.4, Math.sin(angle) * radius - 0.4]
    blocks.push({ goal: [x, y, z], swirl, starts, seed: random(), tone })
  }

  TOWERS.forEach((tower, tone) => {
    for (const [column, row, depth] of shell(tower)) {
      if (row > 1 && random() < 0.05) continue
      const middle = (tower.width - 1) / 2
      const starts = tower.starts + (row / tower.height) * 0.75 + random() * 0.18
      add(tower.x + (column - middle) * BLOCK, (row + 0.5) * BLOCK, tower.z + (depth - middle) * BLOCK, starts, tone)
    }
  })

  const bridge = (from: Tower, to: Tower, row: number) => {
    const steps = Math.ceil(Math.hypot(to.x - from.x, to.z - from.z) / BLOCK)
    for (let i = 1; i < steps; i++) {
      const [x, z] = [from.x + ((to.x - from.x) * i) / steps, from.z + ((to.z - from.z) * i) / steps]
      const starts = BRIDGES_START - Math.abs(i / steps - 0.5) * 0.25
      for (const course of [0, 1]) add(x, (row + course + 0.5) * BLOCK, z, starts, BRIDGE_TONE)
    }
  }
  bridge(LEFT, MIDDLE, 5)
  bridge(RIGHT, MIDDLE, 4)
  return blocks
}

/** Cells of a tower that can be seen; its top quarter steps in by one block. */
function* shell({ width, height }: Tower) {
  for (let row = 0; row < height; row++) {
    const inset = row >= height * 0.72 ? 1 : 0
    const inside = (n: number) => n > inset && n < width - 1
    for (let column = inset; column < width; column++) {
      for (let depth = inset; depth < width; depth++) {
        const hidden = inside(column) && inside(depth) && row < height - 1
        if (!hidden) yield [column, row, depth]
      }
    }
  }
}

function blockGeometry(blocks: Block[]) {
  const geometry = new RoundedBoxGeometry(BLOCK * 0.97, BLOCK * 0.97, BLOCK * 0.97, 2, 0.028)
  const instanced = (values: number[][]) => new T.InstancedBufferAttribute(new Float32Array(values.flat()), 3)
  geometry.setAttribute('goal', instanced(blocks.map((block) => block.goal)))
  geometry.setAttribute('swirl', instanced(blocks.map((block) => block.swirl)))
  geometry.setAttribute('info', instanced(blocks.map(({ starts, seed, tone }) => [starts, seed, tone])))
  return geometry
}

function flight(clock: Node, goal: Node, info: Node, lockAt: number) {
  const swirl: Node = attribute('swirl', 'vec3')
  const seed: Node = info.y
  const risen = smoothstep(0, 1, clock.sub(1.85).sub(seed.mul(0.4)).div(0.6))
  const flown = smoothstep(0, 1, clock.sub(info.x).div(FLIGHT))
  const sinceArrival = clock.sub(info.x).sub(FLIGHT)

  const spin = clock.mul(1.5).add(seed.mul(TURN))
  const angle = spin.mul(flown.oneMinus())
  const orbit = vec3(
    swirl.x.mul(cos(angle)).sub(swirl.z.mul(sin(angle))).add(0.5),
    swirl.y.mul(risen).sub(risen.oneMinus().mul(0.7)),
    swirl.x.mul(sin(angle)).add(swirl.z.mul(cos(angle))).mul(0.8).sub(1.5),
  )

  const sinceLock = clock.sub(lockAt)
  const quake = sin(sinceLock.mul(24)).mul(sinceLock.mul(-6).exp()).mul(step(0, sinceLock)).mul(goal.y).mul(0.018)
  const lift = sin(flown.mul(Math.PI)).mul(seed.mul(0.9).add(0.3))
  const position = mix(orbit, goal, flown).add(vec3(quake, lift, 0))

  const [aroundX, aroundY] = [spin.mul(0.9).mul(flown.oneMinus()), spin.mul(1.3).mul(flown.oneMinus())]
  const turn = (v: Node) => {
    const y = v.y.mul(cos(aroundX)).sub(v.z.mul(sin(aroundX)))
    const z = v.y.mul(sin(aroundX)).add(v.z.mul(cos(aroundX)))
    return vec3(v.x.mul(cos(aroundY)).add(z.mul(sin(aroundY))), y, z.mul(cos(aroundY)).sub(v.x.mul(sin(aroundY))))
  }
  return { risen, flown, sinceArrival, position, turn }
}

/** Windows light from the bottom up once the last block locks. */
function windowLight(sinceLock: Node, goal: Node, seed: Node) {
  const front = sinceLock.sub(0.04).sub(varying(goal.y).mul(0.16))
  const isWindow = step(0.42, varying(hash(seed.mul(5000))))
  const pane = (axis: Node) => smoothstep(0.36, 0.32, axis.abs().div(BLOCK))
  const facesViewer = varying(smoothstep(0.7, 0.95, normalGeometry.z))

  const windows = smoothstep(0, 0.25, front)
    .mul(isWindow)
    .mul(pane(positionGeometry.x))
    .mul(pane(positionGeometry.y))
    .mul(facesViewer)
  return { windows, sweep: smoothstep(0.35, 0, front.abs()) }
}

function outline({ x, z, width, height }: Tower) {
  const size = width * BLOCK + 0.06
  const box = new T.BoxGeometry(size, height * BLOCK + 0.06, size)
  const edges = new T.EdgesGeometry(box).translate(x, (height * BLOCK) / 2, z)
  const lines = Array.from(edges.attributes.position.array)

  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [x + (a * size) / 2, z + (b * size) / 2])
  for (let row = 2; row < height; row += 2) {
    corners.forEach(([fromX, fromZ], i) => {
      const [toX, toZ] = corners[(i + 1) % corners.length]
      lines.push(fromX, row * BLOCK, fromZ, toX, row * BLOCK, toZ)
    })
  }
  return lines
}

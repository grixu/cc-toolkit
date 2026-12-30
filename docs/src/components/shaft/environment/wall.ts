import * as T from 'three/webgpu'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import {
  cos, float, floor, fract, hash, instanceIndex, max, mix, mx_noise_float, normalGeometry, positionGeometry, pow, sin,
  smoothstep, step, time, transformNormalToView, varying, vec3, vec4,
} from 'three/tsl'
import { ARRIVAL } from '../figure/performance'
import { type Node, shared } from './uniforms'

const RADIUS = 11
const BLOCK_SIZE = 0.62
const BLOCK_DEPTH = 3
const COLUMNS = 62
const ROWS = 46
const AXIS = new T.Vector3(1.2, 0, -2.5)

/** Columns that carry a light conduit, one per core plugin. */
const CONDUITS = [27, 31, 36, 41, 46]
const SHOCKWAVE_SPEED = 16

/** Thousands of blocks lining the shaft. Rows recycle around the camera, so its depth is free. */
export function createWall() {
  const geometry = new RoundedBoxGeometry(1, 1, 1, 1, 0.045)
  const material = new T.MeshStandardNodeMaterial({ roughness: 0.72, metalness: 0.05 })

  const index = instanceIndex.toFloat()
  const column: Node = index.mod(COLUMNS)
  const row: Node = recycledRow(floor(index.div(COLUMNS)))
  const seed: Node = hash(column.add(row.add(4000).mul(COLUMNS)))
  const lampSeed: Node = hash(column.add(row.add(9000).mul(COLUMNS)))

  const angle = column.add(0.5).div(COLUMNS).sub(0.5).mul((COLUMNS * BLOCK_SIZE) / RADIUS)
  const inward = vec3(sin(angle).negate(), 0, cos(angle))
  const right = vec3(cos(angle), 0, sin(angle))
  const rest = vec3(sin(angle).mul(RADIUS).add(AXIS.x), row.mul(BLOCK_SIZE), cos(angle).mul(-RADIUS).add(AXIS.z))

  const { push, wake, poke, shockwave } = motion(column, row, rest, seed)
  const corner: Node = positionGeometry
    .mul(vec3(BLOCK_SIZE * 0.95, BLOCK_SIZE * 0.95, BLOCK_DEPTH))
    .add(vec3(0, 0, push))
  const turn = (v: Node) => right.mul(v.x).add(vec3(0, v.y, 0)).add(inward.mul(v.z))
  material.positionNode = rest.add(turn(corner))
  material.normalNode = transformNormalToView(varying(turn(normalGeometry))).normalize()

  // WebGPU allows 16 values between the stages, and lighting takes most of them
  const surface: Node = varying(
    vec4(seed, lampSeed, smoothstep(0.6, 0.95, normalGeometry.z), positionGeometry.z),
  )
  const { colour, flow } = conduits(column, rest.y.add(corner.y))
  const energy = shockwave.mul(1.6).add(poke.mul(0.22)).add(wake.abs().mul(0.7))
  const motionData: Node = varying(vec4(energy, flow, positionGeometry.x, 0))
  const conduit: Node = varying(colour)

  const frontFace = surface.z
  const slot = smoothstep(0.1, 0.06, motionData.z.abs()).mul(frontFace)
  const hasConduit = slot.mul(step(0.001, conduit.x.add(conduit.y).add(conduit.z)))
  const pulse = pow(fract(motionData.y), 9)
  const lamp = step(0.982, surface.y).mul(sin(time.mul(1.3).add(surface.x.mul(40))).mul(0.4).add(0.6))

  const depthShade = mix(float(0.35), float(1), smoothstep(0.1, 0.5, surface.w))
  const stone = shared.wall.mul(surface.y.mul(0.35).add(0.8)).mul(depthShade)
  material.colorNode = mix(stone, conduit, hasConduit.mul(0.85))
  material.emissiveNode = shared.accent
    .mul(lamp.mul(1.5).add(motionData.x))
    .add(conduit.mul(slot).mul(pulse.mul(5).add(0.35)))
    .mul(frontFace)
    .mul(shared.glow)

  const mesh = new T.Mesh(geometry, material)
  mesh.count = COLUMNS * ROWS
  mesh.frustumCulled = false
  return mesh
}

/** Point of the wall that a ray from the camera hits. */
export function wallPoint({ origin, direction }: T.Ray) {
  const [x, z] = [origin.x - AXIS.x, origin.z - AXIS.z]
  const a = direction.x ** 2 + direction.z ** 2
  const b = x * direction.x + z * direction.z
  const c = x ** 2 + z ** 2 - (RADIUS - 1) ** 2
  const distance = (-b + Math.sqrt(Math.max(0, b * b - a * c))) / a
  return origin.clone().addScaledVector(direction, distance)
}

function recycledRow(row: Node) {
  const middle: Node = shared.cameraY.sub(shared.wallDrop).div(BLOCK_SIZE)
  return row.add(floor(middle.sub(row).div(ROWS).add(0.5)).mul(ROWS))
}

function motion(column: Node, row: Node, rest: Node, seed: Node) {
  const swell = mx_noise_float(vec3(column.mul(0.13), row.mul(0.13), time.mul(0.1))).mul(1.5)

  const fromRider = rest.y.sub(shared.riderY)
  const wave = sin(column.mul(0.7).add(fromRider.mul(1.4)).sub(time.mul(7)))
  const wake: Node = smoothstep(4.5, 0, fromRider.abs()).mul(shared.speed.abs()).mul(wave).mul(0.5)

  const poke: Node = smoothstep(3, 0, rest.sub(shared.pointer).length()).mul(1.1)

  const sinceLanding: Node = shared.clock.sub(ARRIVAL.land)
  const distance = rest.y.sub(shared.floorY).abs().add(9)
  const front = float(1).sub(distance.sub(sinceLanding.mul(SHOCKWAVE_SPEED)).abs().div(2.2))
  const shockwave: Node = pow(max(0, front), 2).mul(step(0, sinceLanding)).mul(shared.assembled)

  const push = seed.mul(seed).mul(0.85).add(max(swell.mul(1.25), -0.5)).add(wake).add(poke).add(shockwave.mul(0.9))
  return { push, wake, poke, shockwave }
}

/** Colour of the conduit in this column, and how far along its next pulse of light is. */
function conduits(column: Node, y: Node) {
  let colour: Node = vec3(0)
  let flow: Node = float(0)
  CONDUITS.forEach((conduit, index) => {
    const isHere = step(column.sub(conduit).abs(), 0.1)
    const phase = y.mul(0.075).add(time.mul(0.22 + index * 0.03)).add(index * 0.37)
    colour = colour.add(shared.lines[index].mul(isHere))
    flow = flow.add(isHere.mul(phase))
  })
  return { colour, flow }
}

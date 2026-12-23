import * as T from 'three/webgpu'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import {
  attribute, float, hash, max, positionLocal, pow, smoothstep, step, varying, vec3,
} from 'three/tsl'
import { ARRIVAL } from '../figure/performance'
import type { Palette } from '../palette'
import { type Node, shared } from './uniforms'

const RADIUS = 4.4
const PITCH = 0.44
const THICKNESS = 0.5
const DROP = 4
const SHOCKWAVE_SPEED = 6.5
const CENTRE = new T.Vector3(1.35, 0, -0.3)

/** The floor he lands on. Its tiles jump as the shockwave passes and light shows through their gaps. */
export function createTiles(palette: Palette) {
  const group = new T.Group()
  group.position.copy(CENTRE)

  const sinceLanding: Node = shared.clock.sub(ARRIVAL.land)
  const front = sinceLanding.mul(SHOCKWAVE_SPEED)
  const light = createLight(front, sinceLanding)
  group.add(createSlabs(front, sinceLanding, palette.tone('--shaft-tile')), light)
  return { group, light }
}

function createSlabs(front: Node, sinceLanding: Node, colour: Node) {
  const cells = cellsInCircle()
  const geometry = new RoundedBoxGeometry(PITCH * 0.93, THICKNESS, PITCH * 0.93, 1, 0.03)
  geometry.setAttribute('cell', new T.InstancedBufferAttribute(new Float32Array(cells), 2))
  const material = new T.MeshStandardNodeMaterial({ roughness: 0.3, metalness: 0.25 })

  const cell: Node = attribute('cell', 'vec2')
  const distance = cell.length()
  const wave = pow(max(0, float(1).sub(distance.sub(front).abs().div(0.9))), 2)
    .mul(step(0, sinceLanding))
    .mul(smoothstep(6, 1, distance))
  const risen = smoothstep(0, 1, shared.assembled.mul(2.2).sub(distance.mul(0.28)))
  const y = wave.mul(0.42).sub(THICKNESS / 2).sub(risen.oneMinus().mul(DROP))
  material.positionNode = positionLocal.add(vec3(cell.x, y, cell.y))

  const shade = varying(hash(cell.x.mul(31).add(cell.y.mul(57)).add(900)))
  material.colorNode = colour.mul(shade.mul(0.18).add(0.88))
  material.emissiveNode = shared.accent.mul(varying(wave)).mul(shared.glow).mul(1.4)

  const mesh = new T.Mesh(geometry, material)
  mesh.count = cells.length / 2
  mesh.frustumCulled = false
  mesh.receiveShadow = mesh.castShadow = true
  return mesh
}

function cellsInCircle() {
  const cells: number[] = []
  for (let x = -RADIUS; x <= RADIUS; x += PITCH) {
    for (let z = -RADIUS; z <= RADIUS; z += PITCH) if (Math.hypot(x, z) < RADIUS) cells.push(x, z)
  }
  return cells
}

function createLight(front: Node, sinceLanding: Node) {
  const material = new T.MeshStandardNodeMaterial({ color: '#000' })
  const distance: Node = positionLocal.xz.length()
  const flash = smoothstep(0.6, 0, distance.sub(front).abs()).mul(step(0, sinceLanding)).mul(6)
  material.emissiveNode = shared.accent.mul(flash.add(1.5)).mul(shared.glow)

  const disc = new T.Mesh(new T.CircleGeometry(RADIUS - 0.55, 48).rotateX(-Math.PI / 2), material)
  disc.position.y = -0.09
  return disc
}

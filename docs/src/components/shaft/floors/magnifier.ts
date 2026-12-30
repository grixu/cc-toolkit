import * as T from 'three/webgpu'
import { cameraPosition, float, mix, positionLocal, positionWorld, smoothstep, uniform, vec2, vec4 } from 'three/tsl'
import { type Node, shared } from '../environment/uniforms'
import { place, solid, vec } from '../shapes'
import { type Cell, SCORCHED, wallFace } from './bricks'
import type { Kit } from './floor'

export const LENS_RADIUS = 0.6
/** From the middle of the lens to the middle of the grip. */
export const GRIP_DISTANCE = 0.95
const MAGNIFICATION = 1.75

interface Subject {
  wall: T.Object3D
  /** Distance from the wall's origin to its face. */
  front: number
  faulty: Cell[]
  repairedAt: number
}

/** A magnifier whose glass draws the wall behind it again, larger and with its cracks showing. */
export function createMagnifier(kit: Kit, subject: Subject) {
  const { palette } = kit
  const group = new T.Group()
  const steel = palette.material('--shaft-steel', { roughness: 0.25, metalness: 0.7 })
  const rubber = palette.material('--shaft-ink', { roughness: 0.6 })
  const accent = palette.material('--line-code-review', { roughness: 0.4 })

  group.add(solid(new T.TorusGeometry(LENS_RADIUS, 0.06, 20, 72), accent))
  place(solid(new T.CylinderGeometry(0.045, 0.045, 0.22, 20), steel), 0, -LENS_RADIUS - 0.13, 0, group)
  place(solid(new T.CapsuleGeometry(0.075, 0.42, 8, 20), rubber), 0, -GRIP_DISTANCE - 0.05, 0, group)

  const { glass, centre } = createGlass(kit, subject)
  group.add(glass)

  const update = () => {
    group.updateWorldMatrix(true, false)
    centre.value.copy(subject.wall.worldToLocal(group.getWorldPosition(vec())))
  }
  return { group, update }
}

function createGlass({ palette, clock }: Kit, { wall, front, faulty, repairedAt }: Subject) {
  const centre = uniform(vec())
  wall.updateWorldMatrix(true, false)
  const toWall = uniform(wall.matrixWorld.clone().invert())
  const inWall = (point: Node): Node => toWall.mul(vec4(point, 1)).xyz

  // Light through the middle of a lens goes straight on, and the rest bends towards it
  const eye = inWall(cameraPosition)
  const bent = mix(centre, inWall(positionWorld), 1 / MAGNIFICATION)
  const direction = bent.sub(eye)
  const seen: Node = eye.add(direction.mul(float(front).sub(eye.z).div(direction.z)))
  const face = wallFace(seen.xy, faulty)

  const fromCentre = positionLocal.xy.length().div(LENS_RADIUS)
  const rim = smoothstep(0.72, 1, fromCentre)
  const glint = smoothstep(0.05, 0, positionLocal.xy.sub(vec2(-0.12, 0.14)).length().sub(0.3).abs())
    .mul(smoothstep(0.1, 0.3, positionLocal.y.sub(positionLocal.x)))

  const material = new T.MeshStandardNodeMaterial({ roughness: 0.2, transparent: true })
  const repaired = smoothstep(repairedAt, repairedAt + 0.2, clock)
  const cracked = face.isFaulty.mul(repaired.oneMinus())
  const sound = mix(palette.tone('--shaft-brick'), palette.tone('--shaft-plate'), face.isFaulty.mul(repaired))
  const brick = sound.mul(face.shade).mul(mix(float(1), float(SCORCHED), cracked)).mul(rim.mul(0.45).oneMinus())
  material.colorNode = mix(palette.tone('--shaft-steel'), brick, face.inWall)
  material.emissiveNode = shared.accent
    .mul(face.cracks.mul(3).add(0.12).mul(cracked).mul(face.inWall).add(rim.mul(0.2)))
    .mul(shared.glow)
    .add(glint.mul(0.25))
  material.opacityNode = mix(float(0.16).add(rim.mul(0.3)), float(1), face.inWall)

  const glass = new T.Mesh(new T.CircleGeometry(LENS_RADIUS, 64), material)
  glass.receiveShadow = false
  return { glass, centre }
}

import * as T from 'three/webgpu'
import { positionLocal, smoothstep, uniform, uv } from 'three/tsl'
import { type Node, shared } from '../environment/uniforms'
import { ease, lerp, ring } from '../motion'
import { place, roundedBox, solid } from '../shapes'
import type { Kit } from './floor'

const SCALE = 1.3
const LEG = 0.92
const FOLDED = 0.06
const SPREAD = 0.42
const BODY_HEIGHT = 1.12

/** A camera on a tripod, looking along -z. */
export function createPhotoCamera({ palette }: Kit) {
  const group = new T.Group()
  group.scale.setScalar(SCALE)
  const ink = palette.material('--shaft-ink', { roughness: 0.5 })
  const steel = palette.material('--shaft-steel', { roughness: 0.25, metalness: 0.7 })
  const accent = palette.material('--line-pr-proof', { roughness: 0.4 })

  const body = place(new T.Group(), 0, BODY_HEIGHT, 0, group)
  place(roundedBox([0.72, 0.5, 0.36], ink, 0.06), 0, 0, 0, body)
  place(roundedBox([0.74, 0.12, 0.38], accent, 0.03), 0, 0.1, 0, body)
  place(roundedBox([0.3, 0.14, 0.26], ink, 0.04), 0, 0.3, 0, body)
  const shutter = place(solid(new T.CylinderGeometry(0.06, 0.06, 0.08, 24), accent), 0.25, 0.28, 0, body)

  const lens = place(new T.Group(), 0, -0.02, -0.18, body)
  const barrel = (radius: number, length: number, z: number, material: T.Material) =>
    place(solid(new T.CylinderGeometry(radius, radius, length, 40).rotateX(Math.PI / 2), material), 0, 0, z, lens)
  barrel(0.2, 0.16, -0.06, steel)
  barrel(0.17, 0.2, -0.18, ink)
  barrel(0.18, 0.03, -0.27, accent)

  const { mesh: flash, level } = createFlash()
  place(roundedBox([0.34, 0.2, 0.14], steel, 0.03), 0, 0.5, -0.02, body)
  place(flash, 0, 0.5, -0.1, body)
  const burst = place(createBurst(level), 0, 0.5, -0.16, body)
  const back = place(createViewfinder(accent, ink), 0, -0.03, 0.185, body)

  const legs = [0, 1, 2].map((i) => {
    const hinge = place(new T.Group(), 0, BODY_HEIGHT - 0.26, 0, group)
    hinge.rotation.y = (i * Math.PI * 2) / 3 + Math.PI
    const swing = new T.Group()
    hinge.add(swing)
    place(solid(new T.CylinderGeometry(0.035, 0.028, LEG, 16), steel), 0, -LEG / 2, 0, swing)
    place(solid(new T.SphereGeometry(0.05, 16, 12), ink), 0, -LEG, 0, swing)
    return swing
  })

  const update = (t: number, landsAt: number, shots: number[]) => {
    const open = ease(t, landsAt - 0.12, landsAt + 0.12)
    for (const leg of legs) leg.rotation.x = lerp(FOLDED, SPREAD, open)

    const kick = shots.reduce((sum, at) => sum + ring(t - at, 0.1, 22, 9), 0)
    body.position.z = kick * 0.6
    body.rotation.x = kick * 0.7 + ring(t - landsAt, 0.12, 20, 7)
    shutter.position.y = 0.28 - 0.03 * shots.reduce((sum, at) => sum + (Math.abs(t - at) < 0.09 ? 1 : 0), 0)
    level.value = shots.reduce((sum, at) => sum + flare(t - at), 0)
    burst.visible = level.value > 0.02
  }
  return { group, body, back, update }
}

/** Light of one flash: a single blinding frame, then a short glow. */
export const flare = (age: number) => (age < 0 ? 0 : Math.exp(-age * 11))

function createFlash() {
  const level = uniform(0)
  const material = new T.MeshStandardNodeMaterial({ color: '#dfe6e6', roughness: 0.2 })
  material.emissiveNode = shared.accent.mul(0.35).add(1).mul(level.mul(9).add(0.08))
  return { mesh: roundedBox([0.28, 0.14, 0.03], material, 0.01), level }
}

/** The flash points away from the viewer, so its light is drawn as a star that always faces them. */
function createBurst(level: Node) {
  const material = new T.SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: T.AdditiveBlending })
  const point: Node = uv().sub(0.5).mul(2)
  const core = smoothstep(1, 0, point.length()).pow(3)
  const ray = (across: Node, along: Node) => smoothstep(0.035, 0, across.abs()).mul(smoothstep(1, 0, along.abs()).pow(2))
  material.colorNode = shared.accent.mul(0.4).add(0.9)
  material.opacityNode = core.add(ray(point.x, point.y)).add(ray(point.y, point.x)).mul(level).min(1)

  const sprite = new T.Sprite(material)
  sprite.scale.setScalar(3.2)
  return sprite
}

function createViewfinder(accent: T.Material, ink: T.Material) {
  const group = new T.Group()
  place(roundedBox([0.44, 0.28, 0.02], ink, 0.01), 0, 0, 0, group)
  const screen = new T.MeshStandardNodeMaterial({ color: '#000' })
  screen.emissiveNode = shared.accent.mul(smoothstep(0.24, 0.05, positionLocal.xy.length()).mul(0.7).add(0.3)).mul(shared.glow)
  place(roundedBox([0.36, 0.2, 0.02], screen, 0.008), 0, 0, 0.008, group)
  place(roundedBox([0.05, 0.05, 0.03], accent, 0.01), 0.29, 0.02, 0, group)
  return group
}

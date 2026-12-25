import * as T from 'three/webgpu'
import { createBeam } from './environment/effects'
import { FLOOR_HEIGHT } from './floors/floor'
import { HOVER } from './figure/performance'
import { ease, ring, seg } from './motion'
import type { Palette } from './palette'
import { place, roundedBox, vec } from './shapes'
import { headingOf, type RideState, speedOf } from './state'

const RIDING_YAW = 0.95
/** Where the board waits, relative to its stop, while he performs. */
const PARKED = vec(-1.55, 3, -2.7)

export function createBoard(palette: Palette) {
  const group = new T.Group()
  place(roundedBox([1.45, 0.17, 1.75], palette.material('--shaft-board'), 0.05), 0, -0.085, 0, group)

  const glowing = new T.MeshStandardNodeMaterial({ roughness: 0.5, emissiveIntensity: 2.4 })
  glowing.color = glowing.emissive = palette.accent
  const thruster = place(roundedBox([1.2, 0.05, 1.5], glowing, 0.02), 0, -0.19, 0, group)
  thruster.castShadow = false

  const jet = createBeam(0.5, 1.5)
  jet.mesh.rotation.x = Math.PI
  jet.mesh.scale.z = 1.25
  place(jet.mesh, 0, -0.2, 0, group)

  const update = (state: RideState, dip: number) => {
    const { time, clock, lift, aboard } = state
    const speed = speedOf(state)
    const parked = time > 0 ? ease(time, 0.45, 1.5) * (1 - ease(aboard, 0, 0.6)) : 0

    const hover = -lift * FLOOR_HEIGHT + HOVER + Math.sin(clock * 1.4) * 0.04 * (1 - speed)
    const kick = ring(seg(time, 0.4, 1.4), 0.12, 14, 5)
    const bob = Math.sin(clock * 1.1) * 0.08 * parked
    group.position.copy(PARKED).multiplyScalar(parked)
    group.position.y += hover + bob - kick - dip

    const yaw = RIDING_YAW * ease(lift, 0.01, 0.12) * (1 - parked)
    group.rotation.set(
      0.12 * headingOf(state) + 0.35 * parked,
      yaw + (0.5 + Math.sin(clock * 0.5) * 0.15) * parked,
      Math.sin(clock * 1.7) * 0.05 * speed + 0.12 * parked,
    )

    jet.level.value = (palette.dark ? 0.3 : 0.12) + speed * 0.5
    jet.mesh.scale.y = 1 + speed * 0.9
  }

  return { group, update }
}
export type Board = ReturnType<typeof createBoard>

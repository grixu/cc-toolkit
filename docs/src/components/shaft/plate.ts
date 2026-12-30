import * as T from 'three/webgpu'
import type { Floor, Moment, PlateState, Props } from './floors/floor'
import { juggle, ridingOf } from './figure/rider'
import type { Rig } from './figure/rig'
import { ease, smooth, TAU } from './motion'
import type { Palette } from './palette'
import { roundedBox, vec } from './shapes'
import type { RideState } from './state'

/** One plate of the cc-toolkit mark, the prop he always carries. */
export const PLATE = { size: 0.48, depth: 0.13 }
const TILT = { x: 0.5, z: 0.35 }

export const createPlate = (palette: Palette) =>
  roundedBox([PLATE.size, PLATE.size, PLATE.depth], palette.material('--shaft-plate'))

interface Scene {
  state: RideState
  rig: Rig
  board: T.Group
  /** The point he stands on. */
  feet: T.Vector3
  floor: Floor | null
  props: Props | null
  moment: Moment
}

export function createCarriedPlate(palette: Palette) {
  const glow = palette.material('--shaft-plate', { emissiveIntensity: 0.25 })
  glow.emissive = glow.color
  const mesh = roundedBox([PLATE.size, PLATE.size, PLATE.depth], glow)

  const update = (scene: Scene) => {
    const plate = ridingPlate(scene)
    if (scene.floor && scene.state.time > 0) perform(plate, scene)

    mesh.position.copy(plate.position)
    mesh.rotation.copy(plate.rotation)
    mesh.scale.setScalar(Math.max(0.001, plate.scale))
    mesh.visible = plate.scale > 0
  }
  return { mesh, update }
}

/** In the hero he juggles the plate; on the way down it trails behind him. */
function ridingPlate({ state, rig, feet }: Scene): PlateState {
  const { air, orbit } = juggle(state.clock)
  const hand = aboveHand(rig, state.clock)

  const juggled = hand.clone().add(vec(0, 4 * air * (1 - air) * 1.15, 0))
  if (orbit > 0 && orbit < 1) juggled.copy(orbitAround(feet, hand, orbit))

  const spin = state.clock * 0.7
  const rotation = new T.Euler(TILT.x + (air + orbit) * TAU, spin, TILT.z + orbit * Math.PI)
  return { position: juggled.lerp(trail(state, feet), ridingOf(state)), rotation, scale: 1 }
}

function perform(plate: PlateState, { state, board, feet, floor, props, moment }: Scene) {
  const { time, aboard, clock } = state
  const trailing = trail(state, feet)
  if (floor!.plateSpent && time >= floor!.plateSpent) {
    plate.position.copy(trailing)
    plate.scale = ease(aboard, 0.4, 1)
    return
  }

  const perch = board.localToWorld(vec(0, 0.45 + Math.sin(clock * 2) * 0.04, 0))
  plate.position.lerp(perch, ease(time, 0.3, 1.2))
  props?.carry?.(plate, moment)
  plate.position.lerp(trailing, smooth(aboard))
}

const aboveHand = (rig: Rig, clock: number) =>
  rig.palmPoint('R', 0.13, 0.05).add(vec(0, PLATE.size / 2 + 0.07 + Math.sin(clock * 2.2) * 0.025, 0))

function trail({ clock, velocity }: RideState, feet: T.Vector3) {
  const drift = vec(Math.sin(clock * 1.3) * 0.08, velocity * 0.55 + Math.sin(clock * 2) * 0.05, 0)
  return feet.clone().add(vec(-1, 2.35, 0.15)).add(drift)
}

function orbitAround(feet: T.Vector3, hand: T.Vector3, turn: number) {
  const bulge = Math.sin(turn * Math.PI) * 0.35
  const centre = feet.clone().add(vec(0, 1.35 + bulge, 0))
  const arm = hand.clone().sub(centre)
  const [sin, cos] = [Math.sin(-turn * TAU), Math.cos(-turn * TAU)]
  const reach = 1 + bulge
  return centre.add(vec((arm.x * cos - arm.z * sin) * reach, arm.y, (arm.x * sin + arm.z * cos) * reach))
}

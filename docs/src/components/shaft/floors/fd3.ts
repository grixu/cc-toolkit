import * as T from 'three/webgpu'
import { createBeam, createSparks } from '../environment/effects'
import { pose } from '../figure/pose'
import { CHEER, DIP, PRESENT, READY } from '../figure/poses'
import { bell, ease, lerp, ring, seg, smooth, TAU } from '../motion'
import { createPlate, PLATE } from '../plate'
import { vec } from '../shapes'
import type { Floor, Kit, Moment, PlateState } from './floor'
import { createBlueprint, createTowers, CROWN } from './towers'

const GRAB = 4.3
const TOSS = 4.86
const LOCK = 5.36
const END = 7.2

const RAISE = pose({
  hips: [0, 0.03, 0.02], hipsR: [-0.08, 0, 0], spine: [-0.1, 0, 0], chest: [-0.08, 0, 0],
  head: [-0.22, 0.25, 0], handL: [0.78, 1.98, 0.25], handR: [-0.78, 1.98, 0.25], fingL: [0.35, 1, 0.1],
  fingR: [-0.35, 1, 0.1], palmL: [-0.2, 0.3, 1], palmR: [0.2, 0.3, 1], poleL: [1, 0, 0.1], poleR: [-1, 0, 0.1],
  curl: [0, 0], brow: [0.035, 0.035], mouth: [1.2, 1.5], browTilt: 0,
}, READY)

const CUE_L = pose({
  yaw: 0.35, hips: [0.07, -0.1, 0.03], hipsR: [0.1, 0.05, -0.05], spine: [0.05, 0.12, -0.05],
  chest: [0, 0.12, 0], head: [-0.08, 0.25, 0], handL: [0.8, 1.72, 0.42], fingL: [0.75, 0.25, 0.7],
  palmL: [0.2, -1, 0], handR: [-0.55, 1.25, 0.35], fingR: [0.3, 0.6, 0.8], palmR: [0.8, 0, 0.2],
  poleR: [-1, -0.6, -0.4], curl: [0.05, 0.6], mouth: [1.05, 1],
}, READY)

const CUE_R = pose({
  yaw: 0.35, hips: [-0.07, -0.12, 0], hipsR: [0.12, -0.1, 0.05], spine: [0.05, 0.1, 0.06], chest: [0, 0.3, 0],
  head: [-0.1, 0.2, 0], handR: [-0.2, 1.75, 0.62], fingR: [0.5, 0.5, 0.8], palmR: [0.3, -0.9, 0.2],
  poleR: [-0.9, -0.3, 0.1], handL: [0.72, 1.12, 0.3], fingL: [0.5, 0.1, 0.9], palmL: [0, -1, 0],
  curl: [0.4, 0.05], mouth: [1.1, 1.2],
}, READY)

const WIDE = pose({
  yaw: 0.45, hips: [0, -0.02, 0], spine: [-0.08, 0.1, 0], chest: [-0.08, 0.1, 0], head: [-0.15, 0.3, 0],
  handL: [0.88, 1.62, 0.05], handR: [-0.88, 1.62, 0.05], fingL: [1, 0.3, 0.2], fingR: [-1, 0.3, 0.2],
  palmL: [0, 0.2, 1], palmR: [0, 0.2, 1], poleL: [0.3, -1, -0.3], poleR: [-0.3, -1, -0.3], curl: [0, 0],
  mouth: [1.1, 1.3], brow: [0.03, 0.03],
}, READY)

const CLASP = pose({
  yaw: 0.45, hips: [0, -0.16, 0], hipsR: [0.16, 0, 0], spine: [0.12, 0.05, 0], chest: [0.08, 0.05, 0],
  head: [-0.05, 0.3, 0], handL: [0.12, 1.45, 0.58], handR: [-0.12, 1.45, 0.58], fingL: [-0.1, 0.6, 0.8],
  fingR: [0.1, 0.6, 0.8], palmL: [-1, 0, 0], palmR: [1, 0, 0], poleL: [1, -0.5, 0], poleR: [-1, -0.5, 0],
  curl: [0.1, 0.1], browTilt: -0.1,
}, READY)

const WINDUP = pose({
  yaw: 0.35, hips: [-0.08, -0.14, -0.05], hipsR: [0.05, -0.25, 0.05], spine: [-0.05, -0.25, 0],
  chest: [-0.05, -0.25, 0], head: [-0.15, 0.7, 0], handR: [-0.8, 1.35, -0.15], fingR: [-0.7, 0.2, 0.3],
  palmR: [0.1, 1, 0.2], poleR: [-0.4, -1, -0.5], handL: [0.72, 1.5, 0.45], fingL: [0.6, 0.3, 0.8],
  palmL: [0, -1, 0], curl: [0.1, 0.12], browTilt: -0.12,
}, READY)

const THROW = pose({
  yaw: 0.55, hips: [0.08, 0.02, 0.08], hipsR: [0.05, 0.1, -0.04], spine: [0.02, 0.12, 0],
  chest: [-0.05, 0.16, 0], head: [-0.3, 0.15, 0], handR: [-0.45, 2.0, 0.5], fingR: [0.1, 1, 0.5],
  palmR: [0.2, 0.2, 1], poleR: [-1, 0.1, 0.1], handL: [0.75, 1.05, -0.25], fingL: [0.5, -0.8, -0.3],
  palmL: [-0.5, 0, -1], poleL: [0.7, 0, -1], footRR: [0.45, 0, 0], footR: [-0.32, 0.2, -0.02], curl: [0.2, 0],
  mouth: [1.1, 1.2], brow: [0.02, 0.02],
}, READY)

/** He conducts three towers up in parallel, then throws the plate on as the last block. */
export const fd3: Floor = {
  end: END,
  impacts: [[LOCK, 0.04]],
  plateSpent: LOCK,
  shot: (t) => ({ x: 0, y: bell(t, 4.8, 6.1) * 0.22, zoom: 0 }),
  boardDip: (t) => bell(t, 4.15, 4.6) * 0.16,
  script: {
    arrival: 'spin',
    hops: [{ from: 5.5, to: 5.98, height: 0.55 }],
    keys: [
      [1.98, READY, 0.2], [2.4, RAISE, 0.25],
      [2.78, CUE_L, 0.35], [3.14, CUE_R, 0.2], [3.5, CUE_L, 0.38],
      [3.84, WIDE, 0.45], [4.08, CLASP, 0.45], [4.24, CLASP, 0.45],
      [4.62, WINDUP, 0.3], [TOSS, THROW, 0.42], [5.1, THROW, 0.42],
      [5.42, DIP, 0.3], [5.72, CHEER, 0.1], [6, DIP, 0.15],
      [6.45, PRESENT, 0.22], [END, PRESENT, 0.22],
    ],
  },
  build,
}

function build(kit: Kit) {
  const group = new T.Group()
  const beam = createBeam(0.34, 14)
  beam.mesh.position.copy(CROWN)
  const sparks = createSparks({ count: 130, clock: kit.clock, at: LOCK, origin: CROWN.clone().add(vec(0, 0.2, 0)), power: 3 })
  const crown = createPlate(kit.palette)
  group.add(createTowers(kit, LOCK), createBlueprint(kit), beam.mesh, sparks, crown)

  const crownPosition = CROWN.clone().add(vec(0, PLATE.size / 2, 0))

  const update = ({ t }: Moment) => {
    const locked = t >= LOCK
    crown.visible = beam.mesh.visible = locked
    sparks.visible = locked && t < LOCK + 2
    const flare = ease(t, LOCK, LOCK + 0.25) * 0.5 + bell(t, LOCK, LOCK + 0.7) * 0.7
    beam.level.value = flare * (kit.palette.dark ? 1 : 0.5)

    const squash = ring(t - LOCK, 0.3, 24, 8)
    crown.position.copy(crownPosition)
    crown.position.y -= (squash * PLATE.size) / 2
    crown.scale.set(1 + squash * 0.5, 1 - squash, 1 + squash * 0.5)
  }

  const carry = (plate: PlateState, { t, clock, rig }: Moment) => {
    const inHand = rig.palmPoint('R', 0.13, 0.05).add(vec(0, PLATE.size / 2 + 0.07 + Math.sin(clock * 2.2) * 0.025, 0))
    const [reach, hold] = [GRAB - 0.12, GRAB + 0.22]
    plate.position.lerp(inHand, ease(t, reach, hold))
    plate.position.y += bell(t, reach, hold) * 0.5
    if (t < TOSS) return

    const flight = seg(t, TOSS, LOCK)
    plate.position.lerp(crownPosition.clone().add(vec(0, kit.y, 0)), flight)
    plate.position.y += 4 * flight * (1 - flight) * 0.85

    const { x, y, z } = plate.rotation
    plate.rotation.set(lerp(x, TAU, smooth(flight)), lerp(y % TAU, 0, flight), lerp(z, 0, flight))
  }

  return { group, update, carry }
}

import * as T from 'three/webgpu'
import { createSparks } from '../environment/effects'
import { pose } from '../figure/pose'
import { DIP, PRESENT, READY } from '../figure/poses'
import { bell, ease, hop, lerp, ring, seg } from '../motion'
import type { Palette } from '../palette'
import { place, roundedBox, solid, vec } from '../shapes'
import type { Floor, Kit, Moment } from './floor'
import { createLamp } from './lamp'
import { createSpecimen, SPECIMEN_SIZE } from './specimen'

const CATCH = 2.2
const STOMP = 2.85
/** One tap for every free face; the last one finds the fault. */
const TAPS = [3.45, 4.05, 4.65, 5.25]
const FAULT = TAPS[TAPS.length - 1]
const ROLL = { after: 0.16, until: 0.42 }
const END = 7.4

const VISE = vec(2.65, 1.36, -0.45)
const VISE_SCALE = 1.35
/** Middle of the clamped block, on the floor. */
const BLOCK = VISE.clone().setY(VISE.y * VISE_SCALE)
const JAW_GAP = 0.38
/** Under his raised foot, in the vise's space. */
const PEDAL = { x: -0.86, z: 1.2 }
const HANDLE_LENGTH = 0.62
const HAMMER_SCALE = 1.3

const CATCHING = pose({
  spine: [-0.08, 0, 0], head: [-0.4, 0.3, 0], handL: [0.74, 1.9, 0.35], fingL: [0.4, 0.9, 0.2], palmL: [0, 0, 1],
  handR: [-0.75, 1.4, 0.2], fingR: [-0.8, 0.3, 0.4], palmR: [0, -1, 0], curl: [0.2, 0.1], mouth: [1.15, 1.4],
  brow: [0.03, 0.03], browTilt: 0,
}, READY)
const KNEE_UP = pose({
  hips: [-0.06, 0.02, 0], spine: [-0.08, 0, 0.06], head: [0.2, 0.3, 0], footL: [0.3, 0.72, 0.42], footRL: [-0.25, 0, 0],
  knee: [0.5, 0.2], handR: [-0.72, 1.6, 0.1], fingR: [-0.8, 0.5, 0], palmR: [0, -0.6, 0.6], curl: [0.95, 0.2],
  mouth: [1, 1.1], browTilt: -0.14,
}, READY)
const STAMP = pose({
  hips: [0.03, -0.16, 0.05], spine: [0.14, 0, 0], head: [0.1, 0.3, 0], footL: [0.32, 0.2, 0.42], knee: [0.4, 0.3],
  handR: [-0.7, 1.05, -0.1], fingR: [-0.6, -0.6, 0], palmR: [0.4, -0.5, 0], curl: [0.95, 0.6], browTilt: -0.18,
  mouth: [0.9, 0.7],
}, READY)
const LISTEN = pose({
  hips: [0.04, -0.12, 0.02], hipsR: [0.12, 0.08, 0], spine: [0.1, 0.1, -0.05], head: [0.02, 0.35, 0.14],
  footL: [0.3, 0.15, 0.12], footR: [-0.28, 0.15, -0.1], handR: [-0.34, 1.92, 0.12], fingR: [0.1, 0.9, 0.3],
  palmR: [0.5, 0, 0.9], poleR: [-1, 0, -0.1], curl: [0.95, 0.15], browTilt: -0.05, brow: [0.012, -0.006],
  mouth: [0.8, 0.8],
}, READY)
const PASS = pose({ hips: [0.02, -0.06, 0], head: [0.12, 0.25, 0], mouth: [1.15, 1.1], brow: [0.015, 0.015] }, LISTEN)
const STARTLED = pose({
  hips: [-0.08, -0.02, -0.06], spine: [-0.16, -0.05, 0.05], head: [-0.05, 0.4, -0.06], handR: [-0.72, 1.75, 0.25],
  fingR: [-0.3, 1, 0.1], palmR: [0.1, 0, 1], poleR: [-1, -0.2, 0], footL: [0.3, 0.2, 0.15], curl: [0.95, 0],
  mouth: [0.8, 2], brow: [0.045, 0.045], browTilt: 0.05,
}, READY)
const AT_REST = pose({ handL: [0.64, 1.16, 0.36], poleL: [0.9, -0.8, -0.2], head: [-0.02, 0.28, 0.04], curl: [0.95, 0.5] }, PRESENT)

/** He clamps a block in a vise and taps every face until one of them gives itself away. */
export const tester: Floor = {
  end: END,
  impacts: [[STOMP, 0.05], [FAULT, 0.045]],
  shot: (t) => ({ x: 0.4 * ease(t, 2.2, 3.2), y: 0, zoom: bell(t, 4.9, 6) * 0.8 }),
  script: {
    arrival: 'spin',
    walks: [
      { from: 2.05, to: 2.6, x: 1.05, z: 0.85, steps: 2 },
      { from: 5.95, to: 6.65, x: 0.3, z: 0.8, steps: 2 },
    ],
    hops: [{ from: FAULT + 0.06, to: FAULT + 0.42, height: 0.28 }],
    keys: [
      [1.95, CATCHING, 0.35], [CATCH + 0.1, READY, 0.45], [2.62, KNEE_UP, 0.45], [STOMP, STAMP, 0.5],
      [3.02, STAMP, 0.5], [3.25, LISTEN, 0.5],
      ...TAPS.slice(0, -1).flatMap((at): Floor['script']['keys'] => [[at, LISTEN, 0.52], [at + 0.25, PASS, 0.45]]),
      [FAULT, LISTEN, 0.52], [FAULT + 0.2, STARTLED, 0.35], [FAULT + 0.45, DIP, 0.4],
      [6.05, AT_REST, 0.25], [6.7, AT_REST, 0.22], [END, AT_REST, 0.22],
    ],
  },
  build,
}

function build(kit: Kit) {
  const group = new T.Group()
  group.position.y = kit.y
  const vise = createVise(kit)
  const hammer = createHammer(kit.palette)
  const clang = createSparks({ count: 60, clock: kit.clock, at: STOMP, origin: BLOCK.clone().add(vec(0, 0.1, 0.4)), power: 2.6 })
  const reveal = createSparks({ count: 110, clock: kit.clock, at: FAULT, origin: BLOCK.clone().add(vec(0, 0, 0.75)), power: 3 })
  group.add(vise.group, hammer, clang, reveal)

  const grips = ({ t, rig }: Moment) => {
    swing(hammer, t)
    group.updateWorldMatrix(false, true)
    const up = vec(0, 1, 0).transformDirection(hammer.matrixWorld)
    const into = vec(0, 0, -1).transformDirection(hammer.matrixWorld)
    return [rig.gripAt('L', hammer.getWorldPosition(vec()), into, up, ease(t, CATCH - 0.2, CATCH))]
  }

  const update = ({ t }: Moment) => {
    hammer.visible = t > CATCH - 0.65
    clang.visible = t > STOMP && t < STOMP + 1.5
    reveal.visible = t > FAULT && t < FAULT + 1.5
    vise.update(t)
  }
  return { group, grips, update }
}

/** Origin at the grip, handle along x and the striking face towards -z. */
function createHammer(palette: Palette) {
  const hammer = new T.Group()
  hammer.scale.setScalar(HAMMER_SCALE)
  const rubber = palette.material('--shaft-ink', { roughness: 0.6 })
  const steel = palette.material('--shaft-steel', { roughness: 0.25, metalness: 0.7 })
  const accent = palette.material('--line-tester', { roughness: 0.4 })

  const alongX = (geometry: T.BufferGeometry) => geometry.rotateZ(Math.PI / 2)
  const alongZ = (geometry: T.BufferGeometry) => geometry.rotateX(Math.PI / 2)
  place(solid(alongX(new T.CapsuleGeometry(0.055, 0.34, 8, 20)), rubber), 0, 0, 0, hammer)
  place(solid(alongX(new T.CylinderGeometry(0.035, 0.035, 0.5, 16)), steel), 0.4, 0, 0, hammer)
  place(solid(alongZ(new T.CylinderGeometry(0.115, 0.115, 0.3, 32)), accent), HANDLE_LENGTH, 0, 0, hammer)
  place(solid(alongZ(new T.CylinderGeometry(0.135, 0.135, 0.06, 32)), steel), HANDLE_LENGTH, 0, -0.17, hammer)
  place(solid(alongZ(new T.CylinderGeometry(0.135, 0.135, 0.06, 32)), steel), HANDLE_LENGTH, 0, 0.17, hammer)
  return hammer
}

/** Poses the hammer in the floor's space; the hand follows it. */
function swing(hammer: T.Object3D, t: number) {
  const drop = 1 - seg(t, CATCH - 0.65, CATCH)
  const away = ease(t, FAULT + 0.35, 6.1)
  const walked = lerp(lerp(-0.15, 1.05, ease(t, 2.05, 2.6)), 0.3, ease(t, 5.95, 6.65))
  const cocked = tapWindUp(t)

  const ready = vec(walked + 0.72, 1.5, 0.95)
  const strike = vec(BLOCK.x - HANDLE_LENGTH * HAMMER_SCALE - 0.05, BLOCK.y - 0.1, 0.62)
  hammer.position.copy(ready).lerp(strike, ease(t, 3.05, 3.3) * (1 - away))
  hammer.position.add(vec(-0.1 * cocked, 0.22 * cocked + drop * drop * 5, 0.2 * cocked))
  hammer.position.lerp(vec(walked + 0.7, 1.12, 1.02), away)

  hammer.rotation.set(0, lerp(0.16 - cocked * 1.05, -0.35, away), lerp(0.12 + 0.6 * cocked, 1.15, away) + drop * 9, 'YXZ')
}

/** 1 with the hammer drawn back, 0 at the moment it strikes. */
function tapWindUp(t: number) {
  const strikes = TAPS.map((at) => {
    const drawn = ease(t, at - 0.42, at - 0.14) * (1 - seg(t, at - 0.14, at) ** 2)
    return drawn + bell(t, at, at + 0.3) * 0.35
  })
  return Math.max(...strikes)
}

function createVise(kit: Kit) {
  const { palette } = kit
  const group = place(new T.Group(), VISE.x, 0, VISE.z)
  group.scale.setScalar(VISE_SCALE)
  const steel = palette.material('--shaft-steel', { roughness: 0.35, metalness: 0.55 })
  const dark = palette.material('--shaft-ink', { roughness: 0.55 })
  const accent = palette.material('--line-tester', { roughness: 0.4 })

  place(roundedBox([1.5, 0.14, 1.15], dark, 0.04), 0, 0.07, 0, group)
  place(roundedBox([1.05, 0.52, 0.8], steel, 0.06), 0, 0.4, 0, group)
  place(roundedBox([2.3, 0.14, 0.62], dark, 0.04), 0, 0.72, 0, group)

  const jaws = [-1, 1].map((side) => createJaw(side, { steel, dark, accent }, group))
  const pedal = place(roundedBox([0.34, 0.06, 0.4], accent, 0.02), PEDAL.x, 0.1, PEDAL.z, group)
  place(roundedBox([0.42, 0.06, 0.5], dark, 0.02), PEDAL.x, 0.03, PEDAL.z, group)

  const lamps = TAPS.map((_, i) => {
    const lamp = createLamp(kit, i === TAPS.length - 1 ? '--line-tester' : '--primary')
    place(lamp.mesh, (i - (TAPS.length - 1) / 2) * 0.24, 0.42, 0.42, group)
    return lamp
  })

  const specimen = createSpecimen(kit, TAPS)
  group.add(specimen.mesh)

  const update = (t: number) => {
    const clamped = seg(t, STOMP, STOMP + 0.07)
    group.position.y = (ease(t, 1.25, 1.85) - 1) * 3
    pedal.position.y = 0.1 - 0.05 * bell(t, STOMP - 0.05, STOMP + 0.4)
    for (const jaw of jaws) jaw(1 - clamped + ring(t - STOMP - 0.07, 0.12, 40, 12))

    const blow = t - FAULT
    const fall = seg(t, 1.75, 2.25)
    specimen.mesh.visible = fall > 0
    specimen.mesh.position.set(
      ring(blow, 0.05, 46, 5),
      VISE.y + (1 - fall * fall) * 5 + hop(t, 2.25, 2.55, 0.16) + Math.sin(t * 5) * 0.02 * (1 - clamped),
      0,
    )
    specimen.mesh.rotation.x = rolled(t) + (1 - fall) * 2 + ring(blow, 0.05, 40, 6)

    specimen.passed.forEach((passed, i) => {
      passed.value = ease(t, TAPS[i] + 0.02, TAPS[i] + 0.14)
      lamps[i].level.value = passed.value
    })
    specimen.failed.value = ease(t, FAULT, FAULT + 0.12) * (0.85 + ring(blow, 0.9, 9, 2) + Math.sin(t * 3) * 0.08)
    lamps[TAPS.length - 1].level.value = specimen.failed.value
  }
  return { group, update }
}

const rolled = (t: number) =>
  TAPS.slice(0, -1).reduce((angle, at) => angle + ease(t, at + ROLL.after, at + ROLL.until) * (Math.PI / 2), 0)

function createJaw(side: number, { steel, dark, accent }: Record<'steel' | 'dark' | 'accent', T.Material>, parent: T.Group) {
  const jaw = new T.Group()
  parent.add(jaw)
  place(roundedBox([0.24, 1.05, 0.66], steel, 0.05), side * 0.15, 1.28, 0, jaw)
  place(roundedBox([0.07, 0.62, 0.62], dark, 0.02), side * 0.015, VISE.y, 0, jaw)
  place(roundedBox([0.26, 0.09, 0.68], accent, 0.02), side * 0.15, 1.66, 0, jaw)
  const piston = new T.CylinderGeometry(0.1, 0.1, 0.36, 24).rotateZ(Math.PI / 2)
  place(solid(piston, steel), side * 0.42, VISE.y, 0, jaw)

  return (open: number) => {
    jaw.position.x = side * (SPECIMEN_SIZE / 2 + 0.03 + open * JAW_GAP)
  }
}

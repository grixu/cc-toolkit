import * as T from 'three/webgpu'
import { createBeam, createSparks } from '../environment/effects'
import { pose } from '../figure/pose'
import { CHEER, DIP, PRESENT, READY } from '../figure/poses'
import { bell, ease, lerp, ring, seg, smooth, TAU } from '../motion'
import { PLATE } from '../plate'
import type { Palette } from '../palette'
import { place, roundedBox, solid, vec } from '../shapes'
import type { Floor, Kit, Moment, PlateState } from './floor'
import { APPROVE_BUTTON, createGate } from './gate'

const GRAB = 2.2
const CHECKS = [3, 3.25, 3.5]
const APPROVED = 4.75
const OPENS = 4.9
const THROW = 5.45
const LOCK = 6
const END = 7.8

const GATE = vec(2.75, 0, -1)
/** The mark behind the gate: three plates wait for the fourth. */
const MARK_YAW = 0.5
const SLAB = 1.2
const FRONT = vec(3.12, 1.16, -1.7)
const BEHIND = vec(-0.42, 0.09, -0.4)
const CURSOR_SIZE = 0.62

const CARRY = pose({
  hips: [0.02, -0.08, 0.02], hipsR: [0.08, 0, 0], head: [-0.06, 0.2, 0], handR: [-0.62, 1.32, 0.42],
  fingR: [-0.2, 0.05, 1], palmR: [0.05, 1, 0.1], poleR: [-0.8, -1, -0.3], handL: [0.62, 1.1, 0.2], fingL: [0.3, -0.6, 0.6],
  palmL: [-0.8, -0.3, 0], curl: [0.35, 0.1], mouth: [1.1, 1.1], browTilt: 0,
}, READY)
const SHOW = pose({
  hips: [0.05, -0.1, 0.05], hipsR: [0.12, 0.1, 0], spine: [0.06, 0.12, 0], head: [-0.25, 0.25, 0],
  handR: [-0.38, 1.55, 0.62], handL: [0.72, 1.55, 0.35], fingL: [0.7, 0.4, 0.5], palmL: [0, 0.5, 0.8], poleL: [0.8, -0.8, 0],
  curl: [0.05, 0.1],
}, CARRY)
const WAIT = pose({
  hips: [-0.06, -0.02, 0], hipsR: [0, 0, 0.05], spine: [0, 0.05, -0.04], head: [-0.2, 0.32, 0.1],
  footL: [0.3, 0.15, 0.16], footR: [-0.2, 0.15, -0.02], knee: [0.4, 0.2], handL: [0.47, 1.02, 0.12],
  fingL: [-0.7, -0.5, 0.45], palmL: [-0.75, 0.1, -0.5], poleL: [1, 0, -0.35], curl: [0.5, 0.1], mouth: [0.8, 0.7],
  brow: [0.012, -0.01],
}, CARRY)
const TAP = pose({ footRL: [-0.38, 0, 0], head: [-0.16, 0.36, 0.13] }, WAIT)
const THRILLED = pose({
  hips: [0, 0.02, 0.02], spine: [-0.1, 0, 0], head: [-0.18, 0.35, 0], handL: [0.75, 1.85, 0.3], fingL: [0.3, 1, 0.1],
  palmL: [0, 0, 1], poleL: [1, -0.2, 0], curl: [0.02, 0.1], mouth: [1.2, 1.8], brow: [0.04, 0.04],
}, CARRY)
const WIND_UP = pose({
  hips: [-0.08, -0.15, -0.05], hipsR: [0.05, -0.25, 0.05], spine: [-0.05, -0.25, 0], chest: [-0.05, -0.25, 0],
  head: [-0.1, 0.7, 0], handR: [-0.82, 1.35, -0.1], fingR: [-0.7, 0.2, 0.3], palmR: [0.1, 1, 0.2], poleR: [-0.4, -1, -0.5],
  handL: [0.72, 1.5, 0.45], fingL: [0.6, 0.3, 0.8], palmL: [0, -1, 0], curl: [0.1, 0.12], browTilt: -0.14,
}, CARRY)
const LAUNCHED = pose({
  hips: [0.08, 0, 0.08], spine: [0.04, 0.14, 0], chest: [0, 0.18, 0], head: [-0.12, 0.2, 0], handR: [-0.1, 1.75, 0.72],
  fingR: [0.4, 0.6, 0.8], palmR: [0.2, 0.2, 1], poleR: [-1, 0.1, 0.1], handL: [0.75, 1.05, -0.25], fingL: [0.5, -0.8, -0.3],
  palmL: [-0.5, 0, -1], curl: [0.2, 0], mouth: [1.1, 1.3], brow: [0.02, 0.02],
}, CARRY)

/** He brings the plate to a gate, waits for a person to approve it, and it completes the mark behind. */
export const devKit: Floor = {
  end: END,
  impacts: [[LOCK, 0.05]],
  plateSpent: LOCK,
  shot: (t) => ({ x: 0.45 * ease(t, 2.2, 3.4), y: 0.1 * ease(t, 2.2, 3.4), zoom: ease(t, OPENS, LOCK + 0.3) * 0.7 }),
  boardDip: (t) => bell(t, GRAB - 0.15, GRAB + 0.3) * 0.16,
  script: {
    arrival: 'spin',
    walks: [{ from: 2.45, to: 3, x: 0.55, z: 0.8, steps: 2 }, { from: 6.75, to: 7.15, x: 0.25, z: 0.8, steps: 1 }],
    hops: [{ from: LOCK + 0.14, to: LOCK + 0.62, height: 0.55 }],
    keys: [
      [1.95, READY, 0.2], [GRAB + 0.15, CARRY, 0.3], [2.95, CARRY, 0.55], [3.15, SHOW, 0.5], [3.55, SHOW, 0.5],
      [3.8, WAIT, 0.35], [3.92, TAP, 0.35], [4.04, WAIT, 0.35], [4.16, TAP, 0.35], [4.28, WAIT, 0.35], [4.4, TAP, 0.35],
      [4.52, WAIT, 0.35], [APPROVED, WAIT, 0.35], [APPROVED + 0.22, THRILLED, 0.3], [5.22, WIND_UP, 0.3],
      [THROW, LAUNCHED, 0.55], [5.75, LAUNCHED, 0.55], [LOCK + 0.06, DIP, 0.35], [LOCK + 0.36, CHEER, 0.15],
      [LOCK + 0.66, DIP, 0.2], [7.15, PRESENT, 0.22], [END, PRESENT, 0.22],
    ],
  },
  build,
}

function build(kit: Kit) {
  const group = new T.Group()
  group.position.y = kit.y

  const gate = createGate(kit, { checks: CHECKS, approvedAt: APPROVED, opensAt: OPENS })
  gate.group.position.copy(GATE)
  const mark = createMark(kit.palette)
  const cursor = createCursor(kit.palette)
  const beam = createBeam(0.75, 9)
  beam.mesh.position.copy(FRONT).setY(0.05)
  const click = createSparks({
    count: 40, clock: kit.clock, at: APPROVED, origin: GATE.clone().add(APPROVE_BUTTON).add(vec(0, 0, 0.1)), power: 1.6,
  })
  const locked = createSparks({ count: 130, clock: kit.clock, at: LOCK, origin: FRONT.clone().add(vec(0, 0.3, 0.3)), power: 3 })
  group.add(gate.group, mark.group, cursor.group, beam.mesh, click, locked)

  const update = ({ t, clock }: Moment) => {
    gate.group.position.y = (ease(t, 1.45, 2.25) - 1) * 3.4
    gate.update(t, clock)
    mark.update(t)
    cursor.update(t, clock)
    beam.mesh.visible = t > OPENS
    beam.level.value = (ease(t, OPENS, OPENS + 0.6) * 0.22 + bell(t, LOCK, LOCK + 0.8) * 0.6) * (kit.palette.dark ? 1 : 0.5)
    click.visible = t > APPROVED && t < APPROVED + 1.5
    locked.visible = t > LOCK && t < LOCK + 2
  }

  const carry = (plate: PlateState, { t, clock, rig }: Moment) => {
    const inHand = rig.palmPoint('R', 0.13, 0.05).add(vec(0, PLATE.size / 2 + 0.07 + Math.sin(clock * 2.2) * 0.025, 0))
    plate.position.lerp(inHand, ease(t, GRAB - 0.12, GRAB + 0.22))
    plate.position.y += bell(t, GRAB - 0.12, GRAB + 0.22) * 0.5
    if (t < THROW) return

    const flight = seg(t, THROW, LOCK)
    plate.position.lerp(FRONT.clone().add(vec(0, kit.y, 0)), flight)
    plate.position.y += 4 * flight * (1 - flight) * 0.35
    plate.scale = lerp(1, SLAB / PLATE.size, smooth(flight))

    const { x, y, z } = plate.rotation
    plate.rotation.set(lerp(x, TAU, smooth(flight)), lerp(y % TAU, MARK_YAW, flight), lerp(z, 0, flight))
  }
  return { group, update, carry }
}

/** The cc-toolkit mark. Its front plate appears at the moment the flying one arrives. */
function createMark(palette: Palette) {
  const group = new T.Group()
  const size: [number, number, number] = [SLAB, SLAB, (SLAB * PLATE.depth) / PLATE.size]
  const stone = palette.material('--shaft-brick')
  const glowing = palette.material('--shaft-plate', { emissiveIntensity: 0.3 })
  glowing.emissive = glowing.color

  const slabs = [stone, stone, stone].map((material) => roundedBox(size, material, 0.05))
  const front = roundedBox(size, glowing, 0.05)
  group.add(...slabs, front)

  const update = (t: number) => {
    group.visible = t > OPENS - 0.1
    const blow = t - LOCK
    slabs.forEach((slab, i) => {
      const depth = slabs.length - i
      const nudge = ring(blow - depth * 0.05, 0.12, 20, 6)
      slab.position.copy(FRONT).addScaledVector(BEHIND, depth + nudge)
      slab.rotation.y = MARK_YAW
    })
    const squash = ring(blow, 0.16, 24, 8)
    front.visible = blow >= 0
    front.position.copy(FRONT)
    front.rotation.y = MARK_YAW
    front.scale.set(1 + squash, 1 + squash, 1 - squash)
  }
  return { group, update }
}

/** A mouse pointer stands for the person who has the last word. */
function createCursor(palette: Palette) {
  const outline = [[0, 0], [0, -1], [0.24, -0.78], [0.4, -1.14], [0.56, -1.07], [0.4, -0.72], [0.71, -0.7]]
  const shape = new T.Shape(outline.map(([x, y]) => new T.Vector2(x * CURSOR_SIZE, y * CURSOR_SIZE)))
  const geometry = (depth: number, bevel: number) =>
    new T.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 4 })

  const group = new T.Group()
  const paper = solid(geometry(0.05, 0.022), palette.material('--shaft-paper', { roughness: 0.35 }))
  const edge = solid(geometry(0.03, 0.05), palette.material('--shaft-ink'))
  place(edge, 0, 0, -0.02, group)
  place(paper, 0, 0, 0.03, group)

  const target = GATE.clone().add(APPROVE_BUTTON).add(vec(0, 0, 0.14))
  const update = (t: number, clock: number) => {
    const arrives = ease(t, 3.85, 4.5)
    const leaves = ease(t, 5.05, 5.6)
    group.visible = arrives > 0 && leaves < 1
    group.position.copy(target).add(vec(1.6, 2.2, 1.4).multiplyScalar(1 - arrives)).add(vec(0.9, -0.2, 1).multiplyScalar(leaves))
    group.position.y += Math.sin(clock * 3) * 0.03 * (1 - ease(t, 4.4, 4.6))
    group.position.z += 0.2 * ease(t, 4.45, 4.62) - 0.24 * bell(t, APPROVED - 0.13, APPROVED + 0.2)
    group.scale.setScalar(Math.max(0.001, 1 - leaves - 0.12 * bell(t, APPROVED - 0.1, APPROVED + 0.2)))
  }
  return { group, update }
}

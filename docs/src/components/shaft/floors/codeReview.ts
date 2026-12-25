import * as T from 'three/webgpu'
import { createSparks } from '../environment/effects'
import { LANDING } from '../figure/performance'
import { pose } from '../figure/pose'
import { DIP, PRESENT, READY } from '../figure/poses'
import { bell, ease, lerp, ring, seg, smooth } from '../motion'
import { place, roundedBox, vec } from '../shapes'
import { BRICK, brickCentre, type Cell, createBrickWall, createFaultyBrick } from './bricks'
import type { Floor, Kit, Moment } from './floor'
import { createMagnifier, GRIP_DISTANCE } from './magnifier'

const CATCH = 2.3
const REJECT = 5.02
const REPLACE = 5.55
const END = 7.3

const WALL = { x: 2.5, z: -1.1 }
/** Where the camera stands once it has settled; the lens stays on the line from it to the brick. */
const VIEWER = vec(-1, 2.95, 14.1)
const LENS_DEPTH = 0.95

/** Bricks the lens stops at, in order. */
const FINDINGS: { at: number; cell: Cell }[] = [
  { at: 2.95, cell: [2, 5] },
  { at: 3.45, cell: [3, 2] },
  { at: 3.95, cell: [4, 5] },
  { at: 4.45, cell: [6, 3] },
]

const CATCHING = pose({
  hips: [0, 0.02, 0], spine: [-0.1, 0, 0], head: [-0.35, 0.35, 0], handL: [0.72, 1.95, 0.4], fingL: [0.4, 0.9, 0.2],
  palmL: [0, 0, 1], poleL: [1, -0.2, 0.1], handR: [-0.7, 1.35, 0.25], fingR: [-0.8, 0.3, 0.5], palmR: [0, -1, 0],
  curl: [0.2, 0.1], mouth: [1.15, 1.4], brow: [0.03, 0.03], browTilt: 0,
}, READY)
const LOOK = pose({
  hips: [0.03, -0.14, 0.03], hipsR: [0.16, 0.1, 0], spine: [0.14, 0.1, -0.03], chest: [0.06, 0.1, 0],
  head: [0.02, 0.42, 0.06], footL: [0.3, 0.15, 0.14], footR: [-0.28, 0.15, -0.08], handR: [0.06, 1.5, 0.5],
  fingR: [0.35, 0.9, 0.2], palmR: [0.1, 0, -1], poleR: [-0.8, -1, 0.1], curl: [0.95, 0.75], browTilt: -0.14,
  brow: [-0.012, 0.014], mouth: [0.8, 0.8],
}, READY)
const FOUND = pose({
  hips: [0.02, -0.06, 0.02], spine: [0.04, 0.1, 0], head: [-0.05, 0.4, -0.08], handR: [-0.5, 1.75, 0.45],
  fingR: [-0.1, 1, 0.15], palmR: [0.2, 0, 1], poleR: [-1, -0.5, 0], curl: [0.95, 0.55], mouth: [1.15, 1.7],
  brow: [0.035, 0.035], browTilt: 0,
}, LOOK)
const COCKED = pose({
  hips: [-0.05, -0.1, -0.03], spine: [-0.06, -0.2, 0], chest: [-0.05, -0.2, 0], head: [-0.05, 0.6, 0],
  handR: [-0.72, 1.85, 0.1], fingR: [-0.4, 0.9, 0], palmR: [0.3, 0, 1], poleR: [-1, -0.3, -0.2], curl: [0.95, 0.1],
  browTilt: -0.16, brow: [-0.012, -0.012],
}, LOOK)
const SWIPE = pose({
  hips: [0.05, -0.2, 0.06], hipsR: [0.2, 0.15, 0], spine: [0.14, 0.2, 0], chest: [0.05, 0.25, 0], head: [-0.08, 0.2, 0],
  handR: [0.15, 1.05, 0.68], fingR: [0.6, -0.4, 0.7], palmR: [0.5, -0.6, -0.4], poleR: [-0.8, -0.2, 0.2],
  curl: [0.95, 0.05], mouth: [1.1, 1.2], browTilt: -0.12,
}, LOOK)
const SHOULDERED = pose({ handL: [0.62, 1.22, 0.34], poleL: [0.9, -0.8, -0.2], curl: [0.95, 0.5] }, PRESENT)
const NOD = pose({ head: [0.16, 0.1, 0.03], hips: [-0.04, -0.05, 0], mouth: [1.2, 1.4], brow: [0.02, 0.02] }, SHOULDERED)

/** He sweeps a magnifier along a brick wall, sends the cracked bricks out and has them replaced. */
export const codeReview: Floor = {
  end: END,
  impacts: [[REPLACE + 0.3, 0.035]],
  shot: (t) => ({ x: 0.45 * (ease(t, 2.4, 3.4) - ease(t, 5.7, 6.7) * 0.4), y: 0, zoom: 0 }),
  script: {
    arrival: 'flip',
    walks: [
      { from: 2.75, to: 4.35, x: 1.1, z: 0.7, steps: 3 },
      { from: 5.75, to: 6.6, x: 0.05, z: 0.8, steps: 2 },
    ],
    keys: [
      [1.95, READY, 0.3], [CATCH - 0.05, CATCHING, 0.35], [CATCH + 0.12, DIP, 0.4],
      [2.75, LOOK, 0.5], [2.98, LOOK, 0.5], [3.1, FOUND, 0.45], [3.35, LOOK, 0.55], [3.48, LOOK, 0.55],
      [3.6, FOUND, 0.5], [3.85, LOOK, 0.55], [3.98, LOOK, 0.55], [4.1, FOUND, 0.5], [4.35, LOOK, 0.5],
      [4.5, LOOK, 0.5], [4.62, FOUND, 0.4], [4.88, COCKED, 0.35], [REJECT + 0.06, SWIPE, 0.5], [5.35, SWIPE, 0.5],
      [5.75, SHOULDERED, 0.25], [6.55, SHOULDERED, 0.2], [6.8, NOD, 0.2], [END, SHOULDERED, 0.2],
    ],
  },
  build,
}

function build(kit: Kit) {
  const group = new T.Group()
  const wall = place(new T.Group(), WALL.x, 0, WALL.z, group)
  group.position.y = kit.y

  const cells = FINDINGS.map(({ cell }) => cell)
  wall.add(createBrickWall(kit, cells, REPLACE + 0.25))
  const findings = FINDINGS.map(({ at, cell }, i) => createFinding(kit, wall, at, cell, i))

  const magnifier = createMagnifier(kit, { wall, front: BRICK / 2, faulty: cells, repairedAt: REPLACE + 0.2 })
  group.add(magnifier.group)

  const grips = ({ t, rig }: Moment) => {
    aim(magnifier.group, t, group)
    const point = magnifier.group.localToWorld(vec(0, -GRIP_DISTANCE, 0))
    const across = vec(1, 0, 0).transformDirection(magnifier.group.matrixWorld)
    const into = vec(0, 0, -1).transformDirection(magnifier.group.matrixWorld)
    return [rig.gripAt('L', point, into, across, ease(t, CATCH - 0.2, CATCH))]
  }

  const update = ({ t }: Moment) => {
    magnifier.group.visible = t > CATCH - 0.7
    magnifier.update()
    for (const finding of findings) finding(t)
  }
  return { group, grips, update }
}

/** Places the magnifier in the floor's space: it drops in, follows the findings and ends up on his shoulder. */
function aim(magnifier: T.Object3D, t: number, floor: T.Object3D) {
  const position = lensPath(t)
  const drop = 1 - seg(t, CATCH - 0.7, CATCH)
  position.y += drop * drop * 5 - ring(t - CATCH, 0.1, 18, 7)

  const shoulder = ease(t, 5.3, 5.85)
  position.lerp(vec(walkedBack(t) + 1.2, 1.98, 0.62), shoulder)
  magnifier.position.copy(position)

  const lean = lerp(-0.95, -0.3, shoulder) + Math.sin(t * 2.1) * 0.05 * (1 - shoulder)
  magnifier.rotation.set(-0.06, -0.15 - 0.25 * shoulder, lean + drop * 7, 'YXZ')
  floor.updateWorldMatrix(false, true)
}

function lensPath(t: number) {
  const points = FINDINGS.map(({ cell }) => {
    const brick = brickCentre(cell).add(vec(WALL.x, 0, WALL.z + BRICK / 2))
    return VIEWER.clone().lerp(brick, (VIEWER.z - LENS_DEPTH) / (VIEWER.z - brick.z))
  })
  const position = vec(0.95, 2, LENS_DEPTH).lerp(points[0], ease(t, CATCH + 0.15, FINDINGS[0].at))
  FINDINGS.slice(1).forEach(({ at }, i) => position.lerp(points[i + 1], ease(t, FINDINGS[i].at + 0.12, at)))
  return position
}

const walkedBack = (t: number) => lerp(1.1, 0.05, ease(t, 5.75, 6.6))

/** One faulty brick: marked when the lens finds it, thrown out, and replaced by a sound one. */
function createFinding(kit: Kit, wall: T.Group, foundAt: number, cell: Cell, order: number) {
  const centre = brickCentre(cell)
  const leaves = REJECT + order * 0.05
  const arrives = REPLACE + order * 0.06

  const { mesh: faulty, found } = createFaultyBrick(kit, cell)
  const sound = roundedBox([BRICK * 0.97, BRICK * 0.97, BRICK], kit.palette.material('--shaft-plate'))
  const sparks = createSparks({ count: 40, clock: kit.clock, at: leaves, origin: centre.clone().setZ(0.25), power: 2.2 })
  wall.add(faulty, sound, sparks)

  return (t: number) => {
    const flight = Math.max(0, t - leaves)
    found.value = ease(t, foundAt, foundAt + 0.2) * (0.9 + bell(t, foundAt, foundAt + 0.5) * 2)
    faulty.visible = flight < 0.75
    faulty.position.copy(centre)
    faulty.position.x += flight * (0.5 + order * 0.35)
    faulty.position.y += flight * 2.2 - flight * flight * 5.5
    faulty.position.z += smooth(seg(flight, 0, 0.12)) * 0.25 + flight * 1.4
    faulty.rotation.set(flight * 6, flight * (order - 1.5) * 4, 0)
    faulty.scale.setScalar(1 - ease(flight, 0.4, 0.75) * 0.95)

    const slide = seg(t, arrives, arrives + 0.3)
    sound.visible = slide > 0
    sound.position.copy(centre)
    sound.position.z += (1 - slide * slide) * 1.5 + ring(t - arrives - 0.3, 0.06, 30, 9)
    sound.scale.setScalar(Math.min(1, slide * 4))
    sparks.visible = flight > 0 && flight < 1.4
  }
}

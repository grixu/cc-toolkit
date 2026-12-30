import * as T from 'three/webgpu'
import { float, mix, positionGeometry, step, uniform, vec2 } from 'three/tsl'
import { createSparks } from '../environment/effects'
import { type Node, shared } from '../environment/uniforms'
import { pose } from '../figure/pose'
import { DIP, PRESENT, READY } from '../figure/poses'
import { bell, ease, lerp, ring, seg, smooth, TAU } from '../motion'
import { place, roundedBox, vec } from '../shapes'
import { createPhotoCamera, flare } from './camera'
import type { Floor, Kit, Moment } from './floor'
import { PICTURES, screenshot } from './screenshots'

const SETUP = 2.3
const SHOTS = [3.1, 3.7, 4.3, 4.9]
/** He leaps for the last photo and flicks it up to the others. */
const CATCH = 5.55
const FLICK = 6.05
const END = 7.6

const TRIPOD = vec(1.45, 0, 0.35)
const TRIPOD_YAW = -0.95
const SCREEN = vec(3.3, 1.12, -1.3)
const SIZE = { height: 1.75, depth: 0.12 }
const PHOTO = { width: 0.78, height: 0.92, picture: 0.66 }
const PHOTO_FLIGHT = 0.95
const ROW = { y: 2.98, z: -0.5, from: 1.15, step: 0.95 }

const PLANT = pose({
  hips: [0.02, -0.24, 0.05], hipsR: [0.26, 0, 0], spine: [0.16, 0.05, 0], head: [-0.05, 0.3, 0], handL: [0.62, 1.2, 0.6],
  handR: [-0.1, 1.2, 0.72], fingL: [-0.3, 0.2, 0.9], fingR: [0.5, 0.2, 0.8], palmL: [-1, 0, 0], palmR: [1, 0, 0],
  curl: [0.5, 0.5], browTilt: -0.12,
}, READY)
const AIM = pose({
  hips: [0.05, -0.17, 0.04], hipsR: [0.2, 0.05, 0], spine: [0.16, 0.1, 0], chest: [0.05, 0.05, 0],
  head: [0.08, 0.25, 0.08], footL: [0.32, 0.15, 0.16], footR: [-0.28, 0.15, -0.12], handL: [0.62, 1.5, 0.52],
  fingL: [0.3, 0.1, 0.9], palmL: [0, -1, 0.1], poleL: [1, -0.2, -0.2], handR: [-0.2, 1.3, 0.62], fingR: [0.6, 0.3, 0.7],
  palmR: [0.7, 0.2, -0.3], curl: [0.25, 0.4], browTilt: -0.1, mouth: [0.9, 0.8],
}, READY)
const SNAP = pose({
  hips: [0.02, -0.11, 0], head: [-0.12, 0.22, -0.04], handR: [-0.72, 1.62, 0.25], fingR: [-0.5, 0.9, 0.2],
  palmR: [0.2, 0, 1], poleR: [-1, -0.4, 0], curl: [0.25, 0.05], mouth: [1.2, 1.6], brow: [0.03, 0.03], browTilt: 0,
}, AIM)
const REACH = pose({
  hips: [0, 0.04, 0], spine: [-0.16, 0, 0], chest: [-0.08, 0, 0], head: [-0.5, 0.05, 0], handR: [-0.72, 2.2, 0.3],
  fingR: [0.1, 1, 0.1], palmR: [0.3, 0, 1], poleR: [-1, 0, 0.1], handL: [0.75, 1.5, 0], fingL: [0.9, 0.2, 0],
  palmL: [0, -1, 0], footL: [0.26, 0.28, -0.12], footR: [-0.24, 0.22, -0.26], footRL: [0.5, 0, 0], footRR: [0.9, 0, 0],
  curl: [0.1, 0.35], mouth: [1.2, 1.9], brow: [0.04, 0.04], browTilt: 0,
}, READY)
const INSPECT = pose({
  hips: [-0.02, -0.08, 0], head: [0.1, -0.22, -0.08], handR: [-0.62, 1.3, 0.5], fingR: [0.1, 0.95, 0.3],
  palmR: [0.2, 0, -1], poleR: [-1, -0.8, 0], handL: [0.5, 1.0, 0.1], fingL: [-0.6, -0.5, 0.4], palmL: [-0.7, 0.1, -0.5],
  curl: [0.5, 0.45], mouth: [1.15, 1.2], browTilt: 0,
}, READY)
const FLING = pose({
  hips: [0.06, 0.01, 0.05], spine: [0, 0.15, 0], chest: [-0.05, 0.15, 0], head: [-0.32, 0.3, 0],
  handR: [-0.1, 2.05, 0.55], fingR: [0.6, 0.8, 0.3], palmR: [0.4, -0.3, 0.8], poleR: [-1, 0, 0.1],
  handL: [0.72, 1.1, -0.1], curl: [0.3, 0], mouth: [1.15, 1.4], browTilt: 0,
}, READY)

/** He photographs the running app from a tripod, and the pictures line up as proof. */
export const prProof: Floor = {
  end: END,
  impacts: [[SETUP, 0.045]],
  shot: (t) => ({ x: 0.35 * ease(t, 2.2, 3.2), y: 0.28 * ease(t, 4.6, 5.6), zoom: -0.9 * ease(t, 4.6, 5.8) }),
  light: (t) => 1 + 5 * SHOTS.reduce((sum, at) => sum + flare(t - at), 0),
  script: {
    arrival: 'flip',
    walks: [{ from: 2.5, to: 2.95, x: 0.35, z: 0.85, steps: 1 }, { from: 6.3, to: 6.75, x: -0.1, z: 0.85, steps: 1 }],
    hops: [{ from: CATCH - 0.3, to: CATCH + 0.22, height: 0.55 }],
    keys: [
      [1.95, READY, 0.3], [SETUP - 0.1, PLANT, 0.45], [SETUP + 0.1, PLANT, 0.45], [2.95, AIM, 0.6],
      ...SHOTS.flatMap((at): Floor['script']['keys'] => [[at, AIM, 0.62], [at + 0.2, SNAP, 0.5]]),
      [5.2, DIP, 0.25], [CATCH - 0.02, REACH, 0.15], [CATCH + 0.26, INSPECT, 0.2], [FLICK - 0.1, INSPECT, 0.2],
      [FLICK + 0.1, FLING, 0.45], [6.4, FLING, 0.4], [6.85, PRESENT, 0.2], [END, PRESENT, 0.2],
    ],
  },
  build,
}

function build(kit: Kit) {
  const group = new T.Group()
  group.position.y = kit.y

  const camera = createPhotoCamera(kit)
  camera.group.position.copy(TRIPOD)
  camera.group.rotation.y = TRIPOD_YAW
  const app = createApp(kit)
  const photos = SHOTS.map((_, i) => createPhoto(kit, i))
  const thud = createSparks({ count: 40, clock: kit.clock, at: SETUP, origin: TRIPOD.clone().setY(0.05), power: 2 })
  group.add(camera.group, app.mesh, thud, ...photos)

  const update = ({ t, rig }: Moment) => {
    const fall = seg(t, SETUP - 0.6, SETUP)
    camera.group.visible = fall > 0
    camera.group.position.y = (1 - fall * fall) * 5
    camera.group.rotation.y = TRIPOD_YAW + (1 - fall) * 4
    camera.update(t, SETUP, SHOTS)
    app.update(t)
    thud.visible = t > SETUP && t < SETUP + 1.5

    group.updateWorldMatrix(true, true)
    const slot = group.worldToLocal(camera.body.localToWorld(vec(0, 0.3, 0.05)))
    const hand = group.worldToLocal(rig.palmPoint('R', 0.2, 0.04)).add(vec(0, PHOTO.height * 0.35, 0.04))
    photos.forEach((photo, i) => fly(photo, i, t, slot, hand))
  }
  return { group, update }
}

/** The app under proof: each shot moves it on to the next screen. */
function createApp({ palette }: Kit) {
  const picture = uniform(0)
  const material = new T.MeshStandardNodeMaterial({ roughness: 0.35 })
  const point: Node = positionGeometry.xy.div(SIZE.height)
  const { ink, accent } = screenshot(point.mul(1.08), picture)
  const isFront = step(SIZE.depth / 2 - 0.001, positionGeometry.z)

  material.colorNode = mix(palette.tone('--shaft-ink'), palette.tone('--shaft-steel'), ink.mul(isFront).mul(0.6))
  const flash = uniform(0)
  material.emissiveNode = shared.accent.mul(accent.mul(1.1).add(flash.mul(1.4)))
    .add(palette.tone('--shaft-paper').mul(ink).mul(0.4))
    .mul(isFront)
    .mul(shared.glow)

  const mesh = roundedBox([SIZE.height, SIZE.height, SIZE.depth], material, 0.05)
  const update = (t: number) => {
    const rise = ease(t, 1.5, 2.2)
    mesh.position.copy(SCREEN)
    mesh.position.y += (rise - 1) * 3.2
    mesh.rotation.set(0, -0.3 + ring(t - 2.1, 0.1, 9, 4), 0)
    flash.value = SHOTS.reduce((sum, at) => sum + flare(t - at), 0)
    picture.value = Math.min(PICTURES - 1, SHOTS.filter((at) => t > at + 0.3).length)
  }
  return { mesh, update }
}

function createPhoto({ palette }: Kit, index: number) {
  const material = new T.MeshStandardNodeMaterial({ roughness: 0.45 })
  const point: Node = positionGeometry.xy.sub(vec2(0, 0.07)).div(PHOTO.picture)
  const isPicture = step(point.x.abs().max(point.y.abs()), 0.5).mul(step(0, positionGeometry.z))
  const { ink, accent } = screenshot(point, float(index))

  const paper = palette.tone('--shaft-paper')
  const drawing = mix(mix(palette.tone('--shaft-ink'), palette.tone('--shaft-steel'), ink), palette.tone('--line-pr-proof'), accent)
  material.colorNode = mix(paper, drawing, isPicture)
  material.emissiveNode = shared.accent.mul(accent).mul(isPicture).mul(0.9).mul(shared.glow)
  return roundedBox([PHOTO.width, PHOTO.height, 0.035], material, 0.012)
}

/** Out of the camera, over his head and into its place in the row. */
function fly(photo: T.Mesh, index: number, t: number, slot: T.Vector3, hand: T.Vector3) {
  const leaves = SHOTS[index] + 0.08
  const isLast = index === SHOTS.length - 1
  const place = vec(ROW.from + index * ROW.step, ROW.y + Math.sin(t * 1.3 + index) * 0.025, ROW.z)

  photo.visible = t > leaves
  photo.scale.setScalar(lerp(0.35, 1, ease(t, leaves, leaves + 0.35)))
  if (isLast) return flyByHand(photo, t, leaves, slot, hand, place)

  const flight = seg(t, leaves, leaves + PHOTO_FLIGHT)
  photo.position.copy(arc(slot, place, smooth(flight), 1))
  settle(photo, index, t, leaves + PHOTO_FLIGHT, (1 - flight) * TAU)
}

function flyByHand(photo: T.Mesh, t: number, leaves: number, slot: T.Vector3, hand: T.Vector3, place: T.Vector3) {
  const lands = FLICK + 0.55
  if (t < FLICK) {
    const flight = seg(t, leaves, CATCH)
    photo.position.copy(arc(slot, hand, flight, 1.1))
    photo.rotation.set(0, (1 - flight) * TAU, (1 - flight) * 2 - 0.08)
    return
  }
  const flight = seg(t, FLICK, lands)
  photo.position.copy(arc(hand, place, smooth(flight), 0.3))
  settle(photo, SHOTS.length - 1, t, lands, (1 - flight) * TAU)
}

function settle(photo: T.Mesh, index: number, t: number, at: number, spin: number) {
  const pulse = bell(t, at - 0.05, at + 0.35)
  photo.rotation.set(0, -0.12 + spin, (index % 2 ? -0.05 : 0.05) + ring(t - at, 0.2, 14, 5))
  photo.scale.multiplyScalar(1 + pulse * 0.12)
}

const arc = (from: T.Vector3, to: T.Vector3, share: number, height: number) =>
  from.clone().lerp(to, share).add(vec(0, 4 * share * (1 - share) * height, 0))

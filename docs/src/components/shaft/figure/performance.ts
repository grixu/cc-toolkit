import { bell, ease, hop, lerp, seg, smooth, TAU } from '../motion'
import { add, channels, type Pose, STAND, type Vec3 } from './pose'
import { CROUCH, HERO, LAUNCH, LOOKUP, RIDE, TOUCH, TUCK } from './poses'

/** Every floor opens with the same jump off the board, so the wall and the tiles can share its shockwave. */
export const ARRIVAL = { crouch: 0.32, leap: 0.42, land: 1.08, settle: 1.42, lookUp: 1.68 }

/** Height at which the board hovers above a floor. */
export const HOVER = 0.5
/** Where he lands, relative to the middle of the board. */
export const LANDING: Vec3 = [-0.15, 0, 0.75]
const LEAP_HEIGHT = 1.25

/** One moment of a performance. `yaw` overrides the pose's own heading. */
export type Key = [time: number, pose: Pose, yaw?: number]

export interface Walk {
  from: number
  to: number
  x: number
  z: number
  steps: number
}

export interface Script {
  arrival: 'spin' | 'flip'
  keys: Key[]
  walks?: Walk[]
  hops?: { from: number; to: number; height: number }[]
}

interface Frame {
  time: number
  pose: Pose
}

// Motion starts in the hips and reaches the hands and the head last
const LAG: Partial<Record<keyof Pose, number>> = {
  hipsR: 0.01, spine: 0.03, chest: 0.045, handL: 0.05, handR: 0.05, fingL: 0.085, fingR: 0.085,
  palmL: 0.07, palmR: 0.07, curl: 0.1, head: 0.07, brow: 0.02, mouth: 0.03,
}

export function createPerformance({ arrival, keys, walks = [], hops = [] }: Script) {
  const frames = [...arrivalFrames(arrival), ...keys.map((key) => landedFrame(key, arrival))]
  const paths = tracePaths(walks)

  return (t: number): Pose => {
    const pose = sampleAll(frames, t)
    settleTurns(pose, arrival, t)

    pose.at[1] = height(t, hops)
    for (const path of paths) if (t >= path.from) follow(path, pose, t)
    return pose
  }
}

function arrivalFrames(arrival: Script['arrival']): Frame[] {
  const hovering: Vec3 = [0, HOVER, 0]
  const spins = arrival === 'spin'
  const airborne = spins ? { yaw: 1.1 + TAU * 0.55 } : { yaw: 0.6, flip: TAU * 0.6 }

  return [
    { time: 0, pose: { ...RIDE, at: hovering } },
    { time: ARRIVAL.crouch, pose: { ...CROUCH, at: hovering } },
    { time: 0.5, pose: { ...LAUNCH, at: [0, HOVER, 0.12], yaw: spins ? 1.3 : 0.9 } },
    { time: 0.78, pose: { ...TUCK, at: [-0.1, HOVER, 0.45], ...airborne } },
    landedFrame([ARRIVAL.land, TOUCH, 0.1], arrival),
    landedFrame([1.2, HERO, 0.05], arrival),
    landedFrame([ARRIVAL.settle, HERO, 0.05], arrival),
    landedFrame([ARRIVAL.lookUp, LOOKUP, 0.05], arrival),
  ]
}

function landedFrame([time, pose, yaw = pose.yaw]: Key, arrival: Script['arrival']): Frame {
  const turned = arrival === 'spin' ? { yaw: yaw + TAU } : { yaw, flip: TAU }
  return { time, pose: { ...pose, at: LANDING, ...turned } }
}

/** After the landing the full turn is dropped, so returning to the board does not unwind it. */
function settleTurns(pose: Pose, arrival: Script['arrival'], t: number) {
  if (t < ARRIVAL.settle) return
  if (arrival === 'spin') pose.yaw -= TAU
  else pose.flip = 0
}

/** Airborne height follows gravity rather than the spline. */
function height(t: number, hops: NonNullable<Script['hops']>) {
  if (t < ARRIVAL.leap) return HOVER
  if (t < ARRIVAL.land) {
    return HOVER * (1 - seg(t, ARRIVAL.leap, ARRIVAL.land)) + hop(t, ARRIVAL.leap, ARRIVAL.land, LEAP_HEIGHT)
  }
  return hops.reduce((sum, { from, to, height }) => sum + hop(t, from, to, height), 0)
}

interface Path {
  from: number
  to: number
  steps: number
  start: Vec3
  move: Vec3
}

function tracePaths(walks: Walk[]): Path[] {
  let start = LANDING
  return walks.map(({ from, to, x, z, steps }) => {
    const path = { from, to, steps, start, move: [x - start[0], 0, z - start[2]] as Vec3 }
    start = [x, 0, z]
    return path
  })
}

const FOOT_LIFT = 0.15
const HEEL_LIFT = 0.5
const BODY_DIP = 0.035

/** Moves the body along the path and keeps the standing foot planted. */
function follow({ from, to, steps, start, move }: Path, pose: Pose, t: number) {
  // One beat more than there are steps: the trailing foot closes up after the body has stopped
  const beat = seg(t, from, to) * (steps + 1)
  const body = lerp(seg(beat, 0, steps), ease(beat, 0, steps), 0.35)
  pose.at = [start[0] + move[0] * body, pose.at[1], start[2] + move[2] * body]
  if (beat <= 0 || beat >= steps + 1) return

  const [sin, cos] = [Math.sin(pose.yaw), Math.cos(pose.yaw)]
  for (const foot of [0, 1]) {
    const { travelled, air } = footfall(beat, steps, foot)
    const ahead = travelled - body
    const [x, z] = [move[0] * ahead, move[2] * ahead]
    const [position, turn] = foot === 0 ? (['footL', 'footRL'] as const) : (['footR', 'footRR'] as const)
    const [footX, footY, footZ] = pose[position]
    pose[position] = [footX + x * cos - z * sin, footY + air * FOOT_LIFT, footZ + x * sin + z * cos]
    pose[turn] = [pose[turn][0] + air * HEEL_LIFT, pose[turn][1], pose[turn][2]]
  }
  pose.hips = [pose.hips[0], pose.hips[1] - Math.abs(Math.cos(beat * Math.PI)) * BODY_DIP, pose.hips[2]]
}

/** Share of the path a foot has covered, and how far through its swing it is. */
function footfall(beat: number, steps: number, foot: number) {
  const step = Math.floor(beat)
  const landing = (index: number) => (index < 0 ? 0 : Math.min(1, (index + 1.5) / steps))
  if (step % 2 !== foot) return { travelled: landing(step - 1), air: 0 }

  const swing = beat - step
  return { travelled: lerp(landing(step - 2), landing(step), smooth(swing)), air: Math.sin(Math.PI * swing) }
}

function sampleAll(frames: Frame[], t: number): Pose {
  const pose: Record<string, unknown> = {}
  const lagging = seg(t, 1.2, 1.5)
  for (const name of channels) {
    const time = t - (LAG[name] ?? 0) * lagging
    const rest = STAND[name]
    pose[name] = Array.isArray(rest)
      ? rest.map((_, axis) => sample(frames, time, (p) => (p[name] as number[])[axis]))
      : sample(frames, time, (p) => p[name] as number)
  }
  return pose as unknown as Pose
}

/** Monotone cubic: tangents vanish at extremes, so held poses stay held and nothing overshoots into the floor. */
function sample(frames: Frame[], t: number, read: (pose: Pose) => number) {
  let index = 0
  while (index < frames.length - 2 && t >= frames[index + 1].time) index++

  const [from, to] = [frames[index], frames[index + 1]]
  const span = to.time - from.time
  const u = seg(t, from.time, to.time)
  const [u2, u3] = [u * u, u * u * u]

  const slope = (i: number) => {
    if (i <= 0 || i >= frames.length - 1) return 0
    const before = rate(frames[i - 1], frames[i], read)
    const after = rate(frames[i], frames[i + 1], read)
    return before * after <= 0 ? 0 : (2 * before * after) / (before + after)
  }

  return (
    (2 * u3 - 3 * u2 + 1) * read(from.pose) +
    (u3 - 2 * u2 + u) * slope(index) * span +
    (3 * u2 - 2 * u3) * read(to.pose) +
    (u3 - u2) * slope(index + 1) * span
  )
}

const rate = (a: Frame, b: Frame, read: (pose: Pose) => number) => (read(b.pose) - read(a.pose)) / (b.time - a.time)

const BLINK_EVERY = 3.7
const DOUBLE_BLINK_EVERY = 11

/** Breathing, blinking and following the pointer, on top of whatever he is doing. */
export function alive(pose: Pose, clock: number, pointer: { x: number; y: number }, calm: number): Pose {
  const breath = Math.sin(clock * 1.9)
  const sway = Math.sin(clock * 0.8)
  const blink = Math.max(bell(clock % BLINK_EVERY, 0, 0.16), bell(clock % DOUBLE_BLINK_EVERY, 10.5, 10.66))

  return add(pose, {
    hips: [sway * 0.02 * calm, breath * 0.006 * calm, 0],
    chest: [breath * 0.014, 0, -sway * 0.02 * calm],
    handL: [0, breath * 0.012, 0],
    handR: [0, breath * 0.014, 0],
    head: [-pointer.y * 0.16 * calm, pointer.x * 0.38 * calm, sway * 0.02],
    look: [pointer.x * 0.012, pointer.y * 0.01],
    blink,
  })
}

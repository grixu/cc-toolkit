import { FLOOR_HEIGHT } from '../floors/floor'
import { bell, ease, ring, seg, smooth, TAU } from '../motion'
import { vec } from '../shapes'
import { headingOf, type RideState, speedOf } from '../state'
import { alive } from './performance'
import { add, blend, type Pose } from './pose'
import { HOLD, RIDE } from './poses'
import type { Grip, Rig } from './rig'

const HOP_ABOARD = 2.8
const HERO_LOOP = 8

export interface Act {
  perform: (t: number) => Pose
  end: number
}

/** Eight-second loop of the hero: he tosses the plate, then sends it round himself and follows it with his eyes. */
export function juggle(clock: number) {
  const t = clock % HERO_LOOP
  return {
    dip: bell(t, 2.1, 2.55),
    air: seg(t, 2.42, 3.5),
    catch: ring(t - 3.5, 0.12, 13, 6),
    orbit: ease(t, 5.2, 7.2),
  }
}

/** 0 at the hero, 1 once the ride has begun. */
export const ridingOf = ({ lift }: RideState) => ease(lift, 0.004, 0.05)

export function createRider(rig: Rig) {
  /** Poses the figure and returns the point he stands on. */
  const place = (state: RideState, boardHeight: number, act: Act | null, grips: Grip[]) => {
    const onBoard = vec(0, boardHeight, 0)
    const riding = ridePose(state)
    const performing = act !== null && state.time > 0

    const { pose, position } = performing
      ? comeAboard(act.perform(state.time), riding, onBoard, state)
      : { pose: riding, position: onBoard }

    const busy = performing && state.time < act.end - 0.6 ? 0.75 : 0
    const calm = Math.max(0, 1 - speedOf(state) * 0.7 - busy)
    const living = alive(pose, state.clock, state.pointer, calm)
    rig.apply({ ...living, at: [position.x, position.y, position.z] }, grips)
    return position
  }
  return { place }
}

function comeAboard(acting: Pose, riding: Pose, onBoard: ReturnType<typeof vec>, { floor, lift, time, aboard }: RideState) {
  const [x, y, z] = acting.at
  const stillDescending = (floor - lift) * FLOOR_HEIGHT * (1 - ease(time, 0.4, 0.9))
  const position = vec(x, y - floor * FLOOR_HEIGHT + stillDescending, z)

  const weight = smooth(aboard)
  position.lerp(onBoard, weight)
  position.y += HOP_ABOARD * aboard * (1 - aboard)

  const fullTurn = (angle: number) => (angle > Math.PI ? TAU : 0)
  const target = { ...riding, yaw: riding.yaw + fullTurn(acting.yaw), flip: fullTurn(acting.flip) }
  return { pose: blend(acting, target, weight), position }
}

function ridePose(state: RideState): Pose {
  const { clock, intro } = state
  const speed = speedOf(state)
  const heading = headingOf(state)
  const riding = ridingOf(state)
  const hero = 1 - riding
  const { dip, air, catch: caught, orbit } = juggle(clock)

  const windInArm = (phase: number) => Math.sin(clock * 3 + phase) * 0.06 * speed
  const toss = (bell(air, 0, 0.35) * 0.1 - dip * 0.13 - caught) * hero

  return add(blend(greet(HOLD, intro), RIDE, riding), {
    hips: [0, -0.12 * speed - 0.05 * dip * hero, 0],
    hipsR: [0.16 * speed, 0, Math.sin(clock * 2.3) * 0.05 * speed],
    chest: [0, 0, Math.sin(clock * 2.3 + 0.8) * -0.06 * speed],
    handL: [0, 0.36 * heading + windInArm(0), 0],
    handR: [0, 0.3 * heading + windInArm(1.6) + toss, 0],
    head: [0.3 * heading - bell(air, 0.05, 0.95) * 0.24 * hero, Math.sin(orbit * TAU) * 0.45 * hero, 0],
    mouth: [0.15 * speed, 0.5 * speed],
    brow: [0.02 * speed, 0.02 * speed],
  })
}

function greet(pose: Pose, t: number): Pose {
  const weight = ease(t, 0.35, 0.75) * (1 - ease(t, 2.1, 2.6))
  if (!weight) return pose

  const swing = Math.sin((t - 0.6) * 13) * 0.17
  const waving: Pose = {
    ...pose,
    handL: [0.86 + swing * 0.6, 1.95, 0.32], fingL: [0.2 + swing * 2.2, 1, 0.1], palmL: [-0.1, 0, 1],
    poleL: [0.7, -1, -0.2], curl: [0, pose.curl[1]],
    chest: [-0.03, 0.05, 0.07], head: [-0.06, 0.05, -0.1], mouth: [1.2, 1.5], brow: [0.025, 0.025],
  }
  return blend(pose, waving, weight)
}

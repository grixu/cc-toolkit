import { floors } from './floors'
import { ARRIVAL } from './figure/performance'
import type { RideState } from './state'

/** Close enough to a stop to jump off the board. */
const ARRIVED = 0.035
/** Scrolled far enough from a stop to call him back. */
const LEAVING = 0.06
/** The camera has left a floor far enough behind to reset it unseen. */
const OUT_OF_VIEW = 0.65
const CLIMB_SECONDS = 0.6

/** Exponential smoothing that does not depend on the frame rate. */
const approach = (from: number, to: number, rate: number, dt: number) => from + (to - from) * (1 - Math.exp(-dt * rate))

/** Moves the ride by `dt` seconds towards the scroll position `target`, in floors. */
export function advance(state: RideState, target: number, look: { x: number; y: number }, dt: number, paused: boolean) {
  const before = state.lift
  state.lift = approach(state.lift, target, 5, dt)
  state.camera = approach(state.camera, state.lift, 7, dt)
  state.velocity = approach(state.velocity, (state.lift - before) / dt, 9, dt)
  state.pointer.x = approach(state.pointer.x, look.x, 4, dt)
  state.pointer.y = approach(state.pointer.y, look.y, 4, dt)

  if (state.floor && Math.abs(state.camera - state.floor) > OUT_OF_VIEW) leaveFloor(state)
  if (paused) {
    showFinalFrame(state)
    return
  }

  state.clock += dt
  state.intro += dt
  if (state.floor) perform(state, target, dt)
  else if (hasArrived(state, target)) enterFloor(state, dt)
}

function perform(state: RideState, target: number, dt: number) {
  state.time += dt
  const leaving = Math.abs(target - state.floor) > LEAVING
  const canLeave = state.time > ARRIVAL.land || state.aboard > 0
  if (leaving && canLeave) state.aboard = Math.min(1, state.aboard + dt / CLIMB_SECONDS)
  if (!leaving && isAt(state, state.floor)) state.aboard = Math.max(0, state.aboard - dt / CLIMB_SECONDS)
}

function hasArrived(state: RideState, target: number) {
  const nearest = Math.round(state.lift)
  return nearest > 0 && isAt(state, nearest) && Math.abs(target - nearest) <= LEAVING
}

const isAt = (state: RideState, floor: number) => Math.abs(state.lift - floor) < ARRIVED

function enterFloor(state: RideState, time: number) {
  state.floor = Math.round(state.lift)
  state.time = time
  state.aboard = 0
}

function leaveFloor(state: RideState) {
  state.floor = state.time = state.aboard = 0
}

/** While paused, a floor he reaches shows its result instead of a frozen start. */
function showFinalFrame(state: RideState) {
  const nearest = Math.round(state.lift)
  if (state.floor || nearest === 0 || !isAt(state, nearest)) return
  enterFloor(state, floors[nearest - 1].end)
}

export interface RideState {
  /** Position of the camera in floors, 0 at the hero. */
  camera: number
  /** Position of the board in floors; the camera follows it. */
  lift: number
  /** Floors per second, positive on the way down. */
  velocity: number
  /** Floor whose performance is under way, 0 for none. */
  floor: number
  /** Seconds into that performance. */
  time: number
  /** 0 on the floor, 1 back on the board. */
  aboard: number
  /** Seconds the page has been running, for idle motion. */
  clock: number
  /** Seconds since the visit's first greeting. */
  intro: number
  /** -1 to 1 from the middle of the scene. */
  pointer: { x: number; y: number }
}

const FULL_SPEED = 0.9
const GREETED = 9

export const rideAt = (position: number): RideState => ({
  camera: position, lift: position, velocity: 0, floor: 0, time: 0, aboard: 0, clock: 0, intro: GREETED,
  pointer: { x: 0, y: 0 },
})

/** 0 while the board stands still, 1 at full speed. */
export const speedOf = ({ velocity }: RideState) => Math.min(1, Math.abs(velocity) / FULL_SPEED)
export const headingOf = ({ velocity }: RideState) => Math.max(-1, Math.min(1, velocity / FULL_SPEED))

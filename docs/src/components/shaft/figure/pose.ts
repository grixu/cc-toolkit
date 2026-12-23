export type Vec3 = [number, number, number]
type Pair = [left: number, right: number]

/** Height of the chest joint, the origin of the frame the wrists are placed in. */
export const CHEST_HEIGHT = 1.28

export interface Pose {
  at: Vec3
  yaw: number
  /** Forward somersault around the waist, in radians. */
  flip: number
  hips: Vec3
  hipsR: Vec3
  spine: Vec3
  chest: Vec3
  head: Vec3
  /** Wrists live in the chest's frame, so free gestures follow the torso. */
  handL: Vec3
  handR: Vec3
  fingL: Vec3
  fingR: Vec3
  palmL: Vec3
  palmR: Vec3
  poleL: Vec3
  poleR: Vec3
  curl: Pair
  thumb: Pair
  footL: Vec3
  footR: Vec3
  footRL: Vec3
  footRR: Vec3
  knee: Pair
  brow: Pair
  browTilt: number
  blink: number
  mouth: [width: number, height: number]
  look: [x: number, y: number]
}

export const STAND: Pose = {
  at: [0, 0, 0], yaw: 0, flip: 0,
  hips: [0, 0, 0], hipsR: [0, 0, 0], spine: [0, 0, 0], chest: [0, 0, 0], head: [0, 0, 0],
  handL: [0.5, 0.86, 0.14], handR: [-0.5, 0.86, 0.14],
  fingL: [0.05, -1, 0.2], fingR: [-0.05, -1, 0.2],
  palmL: [-1, 0, 0], palmR: [1, 0, 0],
  poleL: [0.7, -0.2, -0.8], poleR: [-0.7, -0.2, -0.8],
  curl: [0.35, 0.35], thumb: [0, 0],
  footL: [0.222, 0.15, -0.005], footR: [-0.222, 0.15, -0.005], footRL: [0, 0, 0], footRR: [0, 0, 0],
  knee: [0.25, 0.25],
  brow: [0, 0], browTilt: 0, blink: 0, mouth: [1, 1], look: [0, 0],
}
export const channels = Object.keys(STAND) as (keyof Pose)[]

export const pose = (changes: Partial<Pose>, from: Pose = STAND): Pose => ({ ...from, ...changes })

export const blend = (a: Pose, b: Pose, weight: number): Pose => {
  if (weight <= 0) return a
  if (weight >= 1) return b
  return combine(a, b, channels, (x, y) => x + (y - x) * weight)
}

export const add = (base: Pose, offset: Partial<Pose>): Pose =>
  combine(base, offset, Object.keys(offset) as (keyof Pose)[], (x, y) => x + y)

function combine(a: Pose, b: Partial<Pose>, names: (keyof Pose)[], merge: (x: number, y: number) => number): Pose {
  const result: Record<string, unknown> = { ...a }
  for (const name of names) {
    const [x, y] = [a[name], b[name]!]
    result[name] = Array.isArray(x) ? x.map((value, i) => merge(value, (y as number[])[i])) : merge(x, y as number)
  }
  return result as unknown as Pose
}

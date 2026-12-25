import { pose } from './pose'

export const HOLD = pose({
  yaw: 0.12, hipsR: [0, 0, 0.03], hips: [-0.02, 0, 0], chest: [0, 0, -0.03], head: [0, -0.08, 0.02],
  handR: [-0.68, 1.3, 0.3], fingR: [-0.5, 0.05, 0.84], palmR: [0.05, 0.92, 0.4], poleR: [-0.75, -1, -0.25],
  handL: [0.45, 0.93, 0.1], fingL: [-0.12, -1, 0.2], palmL: [-1, 0, 0.1], poleL: [1, 0, -0.5],
  curl: [0.5, 0.05],
})

export const RIDE = pose({
  yaw: 0.95, hips: [0, -0.2, 0], hipsR: [0.14, 0, 0], spine: [0.06, 0, 0], head: [-0.05, -0.66, 0],
  footL: [0.3, 0.15, 0.3], footR: [-0.3, 0.15, -0.3], footRL: [0, 0.3, 0], footRR: [0, 0.5, 0],
  knee: [0.4, 0.4], handL: [0.82, 1.42, 0.3], handR: [-0.86, 1.56, -0.08], fingL: [1, 0.1, 0.35],
  fingR: [-1, 0.25, 0], palmL: [0, -1, 0.1], palmR: [0, -1, 0], curl: [0.08, 0.08], brow: [0.015, 0.015],
})

export const CROUCH = pose({
  hips: [0, -0.36, -0.05], hipsR: [0.4, 0, 0], spine: [0.2, 0, 0], head: [-0.35, -0.6, 0],
  handL: [0.62, 1.05, -0.42], handR: [-0.62, 1.05, -0.42], fingL: [0.2, -0.6, -1], fingR: [-0.2, -0.6, -1],
  curl: [0.6, 0.6], brow: [-0.012, -0.012], browTilt: -0.12,
}, RIDE)

export const LAUNCH = pose({
  hips: [0, 0.02, 0], spine: [-0.1, 0, 0], handL: [0.72, 2.0, 0.3], handR: [-0.72, 2.0, 0.3],
  fingL: [0.3, 1, 0.1], fingR: [-0.3, 1, 0.1], palmL: [0, 0, 1], palmR: [0, 0, 1], poleL: [1, 0, 0.2],
  poleR: [-1, 0, 0.2], footRL: [0.6, 0, 0], footRR: [0.7, 0, 0], mouth: [1.15, 1.5], brow: [0.03, 0.03],
  curl: [0.1, 0.1],
})

export const TUCK = pose({
  hipsR: [0.35, 0, 0.1], spine: [0.2, 0, 0], footL: [0.24, 0.5, 0.16], footR: [-0.24, 0.42, -0.12],
  footRL: [0.3, 0, 0], footRR: [0.7, 0, 0], handL: [0.6, 1.25, 0.42], handR: [-0.6, 1.3, 0.38],
  fingL: [-0.6, 0.3, 0.8], fingR: [0.6, 0.3, 0.8], curl: [0.9, 0.9], mouth: [1.15, 1.6], brow: [0.03, 0.03],
})

export const TOUCH = pose({
  hips: [0, -0.04, 0], footL: [0.3, 0.15, 0.12], footR: [-0.3, 0.15, -0.1], handL: [0.82, 1.7, -0.05],
  handR: [-0.7, 1.5, 0.3], fingL: [1, 0.5, 0], fingR: [-0.6, 0.2, 0.8], palmL: [0, -1, 0], palmR: [0, -1, 0],
})

export const HERO = pose({
  hips: [-0.03, -0.43, -0.08], hipsR: [0.5, 0, 0], spine: [0.28, 0.12, 0], chest: [0.12, 0.1, 0],
  head: [0.1, -0.1, 0], footL: [0.36, 0.15, 0.24], footR: [-0.32, 0.17, -0.22], footRR: [0.35, 0, 0],
  knee: [0.55, 0.7], handR: [-0.3, 0.92, 0.5], fingR: [-0.1, -0.9, 0.5], palmR: [0, -0.5, -0.9],
  handL: [0.8, 1.55, -0.42], fingL: [0.8, 0.45, -0.6], palmL: [0.2, -0.6, -0.8], poleL: [0.4, -0.3, -1],
  curl: [0.15, 0.3], browTilt: -0.16, brow: [-0.014, -0.014], mouth: [0.8, 0.8],
})

export const LOOKUP = pose({
  head: [-0.72, -0.05, 0], hips: [-0.03, -0.41, -0.08], mouth: [1.1, 1],
}, HERO)

export const READY = pose({
  yaw: 0.2, hips: [0, -0.18, -0.04], hipsR: [0.22, 0, 0], spine: [0.12, 0, 0], head: [-0.12, 0, 0],
  footL: [0.32, 0.15, 0.08], footR: [-0.32, 0.15, 0], knee: [0.4, 0.4], handL: [0.62, 1.0, 0.42],
  handR: [-0.62, 1.0, 0.42], fingL: [0.4, 0, 1], fingR: [-0.4, 0, 1], palmL: [0, 1, 0], palmR: [0, 1, 0],
  poleL: [1, -0.5, -0.5], poleR: [-1, -0.5, -0.5], curl: [0.25, 0.25], browTilt: -0.1,
})

export const DIP = pose({
  yaw: 0.25, hips: [0, -0.27, -0.05], hipsR: [0.25, 0, 0], spine: [0.12, 0, 0], head: [-0.25, 0.1, 0],
  handL: [0.55, 1.12, 0.3], handR: [-0.55, 1.12, 0.3], fingL: [0, 0.2, 1], fingR: [0, 0.2, 1],
  palmL: [-1, 0, 0], palmR: [1, 0, 0], poleL: [0.7, -0.6, -0.8], poleR: [-0.7, -0.6, -0.8], curl: [1, 1],
}, READY)

export const CHEER = pose({
  yaw: 0.1, hips: [0, 0.03, 0], spine: [-0.12, 0, 0], chest: [-0.08, 0, 0], head: [-0.15, 0, 0.06],
  handR: [-0.68, 2.1, 0.2], fingR: [-0.05, 1, 0.1], palmR: [0.3, 0, 1], poleR: [-1, 0, 0.1],
  handL: [0.55, 1.3, 0.42], fingL: [-0.1, 1, 0.2], palmL: [-0.9, 0, -0.3], poleL: [0.8, -0.8, -0.3],
  footL: [0.26, 0.3, -0.1], footR: [-0.24, 0.24, -0.28], footRL: [0.4, 0, 0], footRR: [0.9, 0, 0], curl: [1, 1],
  mouth: [1.25, 1.9], brow: [0.04, 0.04],
}, READY)

export const PRESENT = pose({
  yaw: 0.22, hips: [-0.05, -0.01, 0], hipsR: [0, 0, 0.05], spine: [0, 0.05, -0.03], chest: [0, 0.05, -0.03],
  head: [-0.02, -0.12, 0.05], footL: [0.28, 0.15, 0.1], footR: [-0.22, 0.15, 0], knee: [0.5, 0.2],
  handL: [0.82, 1.42, 0.22], fingL: [0.85, 0.35, 0.35], palmL: [-0.15, 0.9, 0.4], poleL: [0.4, -1, -0.4],
  handR: [-0.47, 1.02, 0.12], fingR: [0.7, -0.5, 0.45], palmR: [0.75, 0.1, -0.5], poleR: [-1, 0, -0.35],
  curl: [0.05, 0.5], mouth: [1.15, 1.2], brow: [0.01, 0.01],
})

import * as T from 'three/webgpu'
import { uniform } from 'three/tsl'

// three's node types reject most chained arithmetic, so shader nodes stay untyped
export type Node = any

const FAR_AWAY = new T.Vector3(0, 0, -99)
export const CORE_PLUGINS = 5

/** Values the shaft, the tiles and the props read on the GPU, written once per frame. */
export const shared = {
  cameraY: uniform(0),
  /** Lowers the band of wall that is drawn, for screens taller than the scene. */
  wallDrop: uniform(0),
  riderY: uniform(0),
  speed: uniform(0),
  /** Seconds since he left the board, or -1 while he rides. */
  clock: uniform(-1),
  floorY: uniform(0),
  /** 0 before the floor's tiles have risen, 1 once they are in place. */
  assembled: uniform(1),
  pointer: uniform(FAR_AWAY),
  accent: uniform(new T.Color()),
  wall: uniform(new T.Color()),
  lines: Array.from({ length: CORE_PLUGINS }, () => uniform(new T.Color())),
  /** How strongly surfaces light up, lower in the light theme. */
  glow: uniform(1),
  haze: uniform(1),
}

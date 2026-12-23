import type * as T from 'three/webgpu'
import type { Script } from '../figure/performance'
import type { Grip, Rig } from '../figure/rig'
import type { Palette } from '../palette'
import type { Node } from '../environment/uniforms'

export const FLOOR_HEIGHT = 15

export interface Shot {
  x: number
  y: number
  zoom: number
}

export interface Moment {
  /** Seconds since he left the board, 0 before he arrives. */
  t: number
  /** Seconds since the page started, for idle motion. */
  clock: number
  rig: Rig
}

export interface PlateState {
  position: T.Vector3
  rotation: T.Euler
  scale: number
}

export interface Props {
  /** Origin at the middle of the floor. */
  group: T.Group
  /** Called before the figure is posed; positions are in the world. */
  grips?: (moment: Moment) => Grip[]
  /** Must depend on the moment alone: pausing, scrolling back and the stills jump straight to a time. */
  update?: (moment: Moment) => void
  /** Takes the plate over from the board. */
  carry?: (plate: PlateState, moment: Moment) => void
}

export interface Kit {
  palette: Palette
  /** The floor's own time as a uniform, as two floors can be on screen at once. */
  clock: Node
  /** Height of the floor in the world. */
  y: number
}

export interface Floor {
  script: Script
  /** When the final frame is reached. */
  end: number
  /** Blows that shake the camera, besides the landing. */
  impacts?: [time: number, strength: number][]
  shot?: (t: number) => Shot
  /** Multiplies the light around him, for example during a flash. */
  light?: (t: number) => number
  /** How far the board sinks, for example when he snatches the plate off it. */
  boardDip?: (t: number) => number
  /** When the plate becomes part of the floor and leaves the board for good. */
  plateSpent?: number
  build: (kit: Kit) => Props
}

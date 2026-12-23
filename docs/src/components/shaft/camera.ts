import * as T from 'three/webgpu'
import { wallPoint } from './environment/wall'
import { shared } from './environment/uniforms'
import { ARRIVAL, HOVER } from './figure/performance'
import { type Floor, FLOOR_HEIGHT } from './floors/floor'
import { bell, clamp, ease, lerp, ring, smooth } from './motion'
import { vec } from './shapes'
import { type RideState, speedOf } from './state'

const FIELD_OF_VIEW = 24
const DISTANCE = 14.6
/** Narrower frames than this widen the field of view instead of cropping his arms. */
const MIN_ASPECT = 0.9
/** Share of the width the scene moves right to make room for the copy beside it. */
const COPY_SHIFT = 0.15
/** In a narrow frame the camera moves sideways so that he and the props share it. */
const NARROW_PAN = 1.25
const LANDING_SHAKE = 0.09

export interface Frame {
  width: number
  height: number
  /**
   * Height of the band above the copy, one per floor, when the copy lies below the action.
   * The action is framed in the band and the shaft carries on under the text.
   */
  bands?: number[]
}

const STILL = { x: 0, y: 0, zoom: 0 }

export function createCamera() {
  const camera = new T.PerspectiveCamera(FIELD_OF_VIEW, 1, 1, 60)
  const [eye, aim] = [vec(), vec()]
  const ray = new T.Raycaster()
  const pointer = new T.Vector2()
  let frame: Frame = { width: 1, height: 1 }

  const update = (state: RideState, floor: Floor | null) => {
    const { time, pointer: look, clock } = state
    const speed = speedOf(state)
    const onFloor = floor ? 1 - smooth(state.aboard) : 0
    const y = heightOf(state)

    const close = (ease(time, 0.7, 1.3) - ease(time, 1.75, 2.6)) * onFloor
    const settled = ease(time, 2, 4.2) * onFloor
    const shot = floor?.shot?.(time) ?? STILL
    const shake = tremor(time, floor) * onFloor
    const rumble = Math.sin(clock * 31) * 0.012 * speed
    const pan = shot.x * onFloor + (frame.bands ? NARROW_PAN * settled : 0)
    const tilt = shot.y * onFloor

    eye.set(
      0.5 + look.x * 0.55 - settled * 1.5 + close * 0.35 + pan,
      y + 2.6 - look.y * 0.35 - close * 1.25 + settled * 0.35 + shake + rumble,
      DISTANCE - close * 3.4 - settled * 0.5 - shot.zoom * onFloor,
    )
    aim.set(
      settled * 0.1 - close * 0.45 + pan,
      y + 1.45 - close * 0.35 + settled * 0.12 + tilt + bell(time, 0.4, 1.15) * 0.55 + shake * 0.6,
      0,
    )
    camera.position.copy(eye)
    camera.up.set(Math.sin(clock * 1.7) * 0.012 * speed, 1, 0)
    camera.lookAt(aim)
    fitFrame(state.camera, speed)

    pointer.set(look.x, look.y)
    ray.setFromCamera(pointer, camera)
    shared.pointer.value.lerp(wallPoint(ray.ray), 0.18)
  }

  const fitFrame = (position: number, speed: number) => {
    const { width, height, bands } = frame
    const band = bands ? bandAt(bands, position) : height
    const widen = Math.max(1, MIN_ASPECT / (width / band))
    const halfAngle = T.MathUtils.degToRad(FIELD_OF_VIEW / 2 + speed * 2.5)

    camera.aspect = width / band
    camera.fov = 2 * T.MathUtils.radToDeg(Math.atan(Math.tan(halfAngle) * widen))
    camera.setViewOffset(width, band, bands ? 0 : -COPY_SHIFT * width, 0, width, height)
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
  }

  const resize = (next: Frame) => {
    frame = next
    shared.wallDrop.value = next.bands ? wallDrop(next) : 0
  }

  return { camera, update, resize }
}

/** Height the camera and the lights are centred on. */
export const heightOf = ({ camera }: RideState) => HOVER * (1 - clamp(camera)) - camera * FLOOR_HEIGHT

function tremor(t: number, floor: Floor | null) {
  const impacts = floor?.impacts ?? []
  return impacts.reduce(
    (sum, [at, strength]) => sum + ring(t - at, strength, 46, 7),
    ring(t - ARRIVAL.land, LANDING_SHAKE, 46, 6),
  )
}

function bandAt(bands: number[], position: number) {
  const floor = clamp(Math.floor(position), 0, bands.length - 2)
  return lerp(bands[floor], bands[floor + 1], clamp(position - floor))
}

/** The shaft carries on below the band, so the drawn stretch of wall moves down by half of the overhang. */
function wallDrop({ height, bands }: Frame) {
  const visibleInBand = 7
  const overhang = height / Math.min(...bands!) - 1
  return (overhang * visibleInBand) / 2
}

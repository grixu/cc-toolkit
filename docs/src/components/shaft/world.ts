import * as T from 'three/webgpu'
import { uniform } from 'three/tsl'
import { createBoard } from './board'
import { createCamera, type Frame, heightOf } from './camera'
import { createDust, createGates, createSparks } from './environment/effects'
import { createTiles } from './environment/tiles'
import { shared } from './environment/uniforms'
import { createWall } from './environment/wall'
import { ARRIVAL, createPerformance, LANDING } from './figure/performance'
import { type Act, createRider } from './figure/rider'
import type { Rig } from './figure/rig'
import { floors } from './floors'
import { FLOOR_HEIGHT, type Moment, type Props } from './floors/floor'
import { createLights } from './lights'
import { clamp, ease } from './motion'
import type { Palette } from './palette'
import { createCarriedPlate } from './plate'
import { createPipeline, createRenderer, type RendererOptions } from './renderer'
import { place, roundedBox, vec } from './shapes'
import type { RideState } from './state'

const GATES_PER_FLOOR = [0.27, 0.42, 0.57, 0.72]

export async function createWorld(canvas: HTMLCanvasElement, palette: Palette, options: RendererOptions) {
  const { renderer, resize: resizeRenderer, watchFrameRate } = await createRenderer(canvas, options)
  const scene = new T.Scene()
  const { camera, update: aimCamera, resize: resizeCamera } = createCamera()
  const lights = createLights(renderer, scene, palette, options.lite)
  const { render: draw, compile, drawn, bloomStrength } = createPipeline(renderer, scene, camera, options.lite)

  const mark = createHeroMark(palette)
  const landing = createLanding(palette)
  const board = createBoard(palette)
  const plate = createCarriedPlate(palette)
  scene.add(createWall(), createDust(420), createGates(gateHeights()), mark.group, landing.group)
  scene.add(board.group, plate.mesh)

  const stages = floors.map((floor, i) => createStage(floor, i + 1, palette, scene))

  let rig: Rig
  let rider: ReturnType<typeof createRider>

  /** The first `update` needs him. */
  const addFigure = (figure: Rig) => {
    rig = figure
    rider = createRider(rig)
    scene.add(rig.root)
  }

  const update = (state: RideState) => {
    const stage = state.floor ? stages[state.floor - 1] : null
    const moment: Moment = { t: state.time, clock: state.clock, rig }

    palette.tint(state.camera)
    board.update(state, stage?.floor.boardDip?.(state.time) ?? 0)
    const feet = rider.place(state, board.group.position.y, stage?.act ?? null, stage?.props?.grips?.(moment) ?? [])

    for (const each of stages) each.update(state, moment)
    plate.update({ state, rig, board: board.group, feet, floor: stage?.floor ?? null, props: stage?.props ?? null, moment })
    mark.update(state)
    landing.update(state)
    shared.cameraY.value = -state.camera * FLOOR_HEIGHT
    shared.riderY.value = feet.y + 1
    shared.speed.value = clamp(state.velocity, -1.5, 1.5)

    lights.update(heightOf(state), feet, stage?.floor.light?.(state.time) ?? 1)
    aimCamera(state, stage?.floor ?? null)
  }

  const refreshTheme = () => {
    palette.refresh()
    bloomStrength.value = lights.refresh().bloom
  }

  const resize = (frame: Frame) => {
    if (!frame.width || !frame.height) return
    resizeCamera(frame)
    resizeRenderer(frame.width, frame.height)
  }

  const warmUps: (() => () => void)[] = []
  let isLandingReady = false

  /** Builds the props of one floor and compiles their shaders before they come into view. */
  const prepare = async (floor: number) => {
    const stage = stages[floor - 1]
    if (!stage || stage.props) return
    stage.build()

    const groups = isLandingReady ? [stage.props!.group] : [stage.props!.group, landing.group]
    isLandingReady = true
    const restore = showEverything(groups)
    const compiled = compile()
    restore()
    await compiled
    warmUps.push(...shadowWarmUps(groups))
    stage.isReady = true
  }
  const isReady = (floor: number) => stages[floor - 1].isReady

  const render = () => {
    const restore = warmUps.shift()?.()
    draw()
    restore?.()
  }

  /** Shadows and post-processing build their shaders on the first draw, which would freeze a scene already on show. */
  const drawAhead = async () => {
    while (warmUps.length) {
      await nextFrame()
      render()
    }
    // A warm-up shows hidden props, so the frame on show has to be a clean one
    await nextFrame()
    render()
    await drawn()
  }

  refreshTheme()
  return { renderer, addFigure, update, render, resize, refreshTheme, prepare, isReady, compile, drawAhead, watchFrameRate }
}
export type World = Awaited<ReturnType<typeof createWorld>>

/** The renderer skips whatever is hidden or out of frame, also when it only compiles. */
function showEverything(groups: T.Group[]) {
  const before: { object: T.Object3D; visible: boolean; frustumCulled: boolean }[] = []
  for (const group of groups) {
    group.traverse((object) => {
      before.push({ object, visible: object.visible, frustumCulled: object.frustumCulled })
      object.visible = true
      object.frustumCulled = false
    })
  }
  return () => {
    for (const { object, visible, frustumCulled } of before) Object.assign(object, { visible, frustumCulled })
  }
}

/**
 * Compiling leaves shadow maps out, so their shaders would be built while he lands. Each kind of shadow
 * is drawn once ahead of time instead, one per frame. Every step prepares a frame and returns its undo.
 */
function shadowWarmUps(groups: T.Group[]) {
  const casters = shadowCasters(groups)
  const kinds = new Map(casters.map((mesh) => [shadowShaderOf(mesh), mesh]))
  return [...kinds.values()].map((kind) => () => {
    const restore = showEverything(groups)
    for (const mesh of casters) mesh.castShadow = mesh === kind
    return () => {
      for (const mesh of casters) mesh.castShadow = true
      restore()
    }
  })
}

function shadowCasters(groups: T.Group[]) {
  const casters: T.Mesh[] = []
  for (const group of groups) {
    group.traverse((object) => {
      if (object instanceof T.Mesh && object.castShadow) casters.push(object)
    })
  }
  return casters
}

/** Meshes that a shader moves have a shadow shader of their own; the rest share one per set of attributes. */
function shadowShaderOf({ geometry, material }: T.Mesh) {
  return (material as T.NodeMaterial).positionNode ?? Object.keys(geometry.attributes).join()
}

function createStage(floor: (typeof floors)[number], index: number, palette: Palette, scene: T.Scene) {
  const clock = uniform(0)
  const y = -index * FLOOR_HEIGHT
  const act: Act = { perform: createPerformance(floor.script), end: floor.end }
  const stage = {
    floor,
    act,
    props: null as Props | null,
    /** The props' shaders are compiled too. */
    isReady: false,

    build: () => {
      stage.props = floor.build({ palette, clock, y })
      stage.props.group.position.y = y
      stage.props.group.visible = false
      scene.add(stage.props.group)
    },

    update: (state: RideState, moment: Moment) => {
      if (!stage.props) return
      // Props come out after he lands; hidden under the floor they would show from below on the way down
      stage.props.group.visible = state.floor === index
      if (state.floor !== index) return

      clock.value = state.time
      stage.props.update?.(moment)
    },
  }
  return stage
}

/** Three stone plates of the cc-toolkit mark; the green one is in his hand. */
function createHeroMark(palette: Palette) {
  const group = new T.Group()
  const stone = palette.material('--shaft-stone')
  const plates = [0, 1, 2].map(() => roundedBox([2.9, 3.5, 0.34], stone, 0.05))
  group.add(...plates)

  const update = ({ camera, clock }: RideState) => {
    group.visible = camera < 0.6
    plates.forEach((slab, i) => {
      const depth = 2 - i
      const sway = Math.sin(clock * 0.7 + i * 0.9)
      place(slab, 1.5 + depth * 0.8, 2.15 + sway * 0.09, -1.9 - depth * 0.95)
      slab.rotation.set(0, -0.62 + sway * 0.025, sway * 0.012)
    })
  }
  return { group, update }
}

/** One set of tiles and landing sparks serves every floor and moves while neither neighbour is in view. */
function createLanding(palette: Palette) {
  const tiles = createTiles(palette)
  const sparks = createSparks({
    count: 90, clock: shared.clock, at: ARRIVAL.land, origin: vec(LANDING[0], 0.05, LANDING[2]), power: 3.4,
  })
  const group = new T.Group().add(tiles.group, sparks)

  const update = ({ camera, floor, time }: RideState) => {
    const nearest = clamp(Math.round(camera), 1, floors.length)
    const arriving = camera - (nearest - 1)
    group.position.y = -nearest * FLOOR_HEIGHT
    group.visible = camera > 0.35
    shared.floorY.value = group.position.y
    shared.assembled.value = ease(arriving, 0.45, 0.93)
    shared.clock.value = floor === nearest && time > 0 ? time : -1

    tiles.light.visible = arriving > 0.9
    sparks.visible = time > ARRIVAL.land && time < 3
  }
  return { group, update }
}

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve))

const gateHeights = () =>
  floors.flatMap((_, floor) => GATES_PER_FLOOR.map((share) => -(floor + share) * FLOOR_HEIGHT))

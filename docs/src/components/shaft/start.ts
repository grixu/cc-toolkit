import { loadRig } from './figure/rig'
import { floors } from './floors'
import { WIDE } from './media'
import { createPalette } from './palette'
import { trackPointer } from './pointer'
import { advance } from './ride'
import { createScroll } from './scroll'
import { type RideState, rideAt } from './state'
import { createWorld, type World } from './world'

const GREETED_KEY = 'shaft-greeted'
/** The fade from the still to the scene (`.shaft-track[data-live] canvas`), with a margin. */
const FADE_MS = 300
const LONGEST_FRAME = 0.05

export async function start(track: HTMLElement, figureFile: Promise<ArrayBuffer>) {
  const canvas = track.querySelector('canvas')!
  const view = canvas.parentElement!
  const wide = matchMedia(WIDE)
  const scroll = createScroll(track, view)
  const flags = devFlags()

  const world = await createWorld(canvas, createPalette(tokenReader(track)), {
    forceWebGL: flags.has('webgl'),
    lite: matchMedia('(pointer: coarse)').matches || flags.has('lite'),
    onLost: () => {
      track.dataset.still = ''
    },
  })
  fitToCanvas(world, canvas, () => (wide.matches ? undefined : scroll.bands()))
  followTheme(world)

  const state = rideAt(scroll.position())
  if (!sessionStorage.getItem(GREETED_KEY)) state.intro = 0
  sessionStorage.setItem(GREETED_KEY, '1')

  const look = trackPointer(canvas)
  const frame = (dt: number) => {
    advance(state, scroll.position(), look, dt, world.isReady)
    scroll.fadeCopy()
    world.update(state)
    world.render()
  }

  const nearestFloor = Math.max(1, Math.round(state.lift))
  // The set compiles while his file is still on its way
  const set = world.prepare(nearestFloor)
  world.addFigure(await loadRig(await figureFile))
  world.update(state)
  await Promise.all([set, world.compile()])
  world.update(state)
  await world.drawAhead()
  track.dataset.live = ''

  if (import.meta.env.DEV) exposeForStills(world, state)
  if (!flags.has('debug')) runWhileVisible(world, canvas, frame)
  // Compiling the other floors at once would freeze the first frames on show
  await new Promise((resolve) => setTimeout(resolve, FADE_MS))
  await prepareRest(world, scroll.position)
}

/** Prepares the remaining floors one by one, each time the one nearest to the reader. */
async function prepareRest(world: World, position: () => number) {
  let waiting = floors.map((_, i) => i + 1).filter((floor) => !world.isReady(floor))
  while (waiting.length) {
    const reader = position()
    const nearest = waiting.reduce((a, b) => (Math.abs(b - reader) < Math.abs(a - reader) ? b : a))
    await world.prepare(nearest)
    waiting = waiting.filter((floor) => floor !== nearest)
  }
}

function runWhileVisible({ renderer, watchFrameRate }: World, canvas: HTMLCanvasElement, frame: (dt: number) => void) {
  let onScreen = true
  let last = 0

  const loop = (now: number) => {
    const duration = now - last
    last = now
    frame(Math.min(LONGEST_FRAME, duration / 1000) || 1 / 60)
    watchFrameRate(duration)
  }
  const toggle = () => {
    last = performance.now()
    renderer.setAnimationLoop(onScreen && !document.hidden ? loop : null)
  }

  new IntersectionObserver(([entry]) => {
    onScreen = entry.isIntersecting
    toggle()
  }).observe(canvas)
  document.addEventListener('visibilitychange', toggle)
  toggle()
}

function fitToCanvas(world: World, canvas: HTMLCanvasElement, bands: () => number[] | undefined) {
  const fit = () => world.resize({ width: canvas.clientWidth, height: canvas.clientHeight, bands: bands() })
  new ResizeObserver(fit).observe(canvas)
  fit()
}

function followTheme({ refreshTheme }: World) {
  new MutationObserver(refreshTheme).observe(document.documentElement, { attributeFilter: ['data-theme'] })
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', refreshTheme)
}

/** Tokens use oklch and light-dark(), which three.js cannot parse, so the browser resolves them to a pixel. */
function tokenReader(track: HTMLElement) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 1
  const context = canvas.getContext('2d', { willReadFrequently: true })!

  return (name: string) => {
    const probe = document.createElement('i')
    probe.style.color = `var(${name})`
    track.append(probe)
    context.fillStyle = getComputedStyle(probe).color
    probe.remove()

    context.fillRect(0, 0, 1, 1)
    const [red, green, blue] = context.getImageData(0, 0, 1, 1).data
    return `rgb(${red},${green},${blue})`
  }
}

/** `?webgl`, `?lite` and `?debug` force a code path while developing. */
const devFlags = () => new URLSearchParams(import.meta.env.DEV ? location.search : '')

/** Lets the still frames be taken from the console: `__shaft.seek({ camera: 1, floor: 1, time: 7.2 })`. */
function exposeForStills(world: World, state: RideState) {
  const seek = (moment: Partial<RideState>) => {
    world.update({ ...rideAt(moment.camera ?? 0), clock: 0.9, ...moment })
    world.render()
  }
  Object.assign(window, { __shaft: { world, state, seek } })
}

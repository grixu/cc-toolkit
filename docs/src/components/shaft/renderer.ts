import * as T from 'three/webgpu'
import { builtinAOContext, emissive, mrt, normalView, output, pass, screenUV, uniform } from 'three/tsl'
import { ao } from 'three/addons/tsl/display/GTAONode.js'
import { bloom } from 'three/addons/tsl/display/BloomNode.js'

const MAX_PIXEL_RATIO = 1.5
/** Phones have dense screens and small GPUs, so they get a budget of pixels instead of a ratio. */
const LITE_PIXEL_RATIO = 2
const LITE_PIXELS = 1.4e6

const SLOW_FRAME_MS = 22
const FRAMES_PER_CHECK = 90
/** Share of the full resolution, lowered one step at a time on a slow GPU. */
const QUALITIES = [1, 0.8, 0.64, 0.5]
/** Fewer pixels helped if frames now take less than this share of the time they took before. */
const HELPED = 0.9

export interface RendererOptions {
  forceWebGL: boolean
  /** Leaves out ambient occlusion, which draws the whole scene a second time. */
  lite: boolean
  onLost: () => void
}

export async function createRenderer(canvas: HTMLCanvasElement, { forceWebGL, lite, onLost }: RendererOptions) {
  const renderer = new T.WebGPURenderer({ canvas, antialias: true, powerPreference: 'high-performance', forceWebGL })
  await renderer.init()
  const stopRendering = renderer.onDeviceLost
  renderer.onDeviceLost = (info) => {
    stopRendering.call(renderer, info)
    onLost()
  }
  renderer.toneMapping = T.NeutralToneMapping
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap

  let size = { width: 1, height: 1 }
  let quality = QUALITIES[0]

  const applySize = () => {
    const { width, height } = size
    const ratio = lite
      ? Math.min(devicePixelRatio, LITE_PIXEL_RATIO, Math.sqrt(LITE_PIXELS / (width * height)))
      : Math.min(devicePixelRatio, MAX_PIXEL_RATIO)
    renderer.setPixelRatio(ratio * quality)
    renderer.setSize(width, height, false)
  }

  const resize = (width: number, height: number) => {
    size = { width, height }
    applySize()
  }

  const watchFrameRate = createFrameRateWatch(createQualityControl((next) => {
    quality = next
    applySize()
  }))

  return { renderer, resize, watchFrameRate }
}

/**
 * Lowers the quality while frames are slow. When even the lowest one brings no speed, the browser itself caps the
 * frame rate, as iOS does in Low Power Mode, so the full quality comes back for good.
 */
function createQualityControl(setQuality: (quality: number) => void) {
  let step = 0
  let slowAtFirst = 0
  let isSettled = false

  return (frameMs: number) => {
    if (isSettled || frameMs <= SLOW_FRAME_MS) return
    if (step === 0) slowAtFirst = frameMs

    if (step < QUALITIES.length - 1) {
      step += 1
      setQuality(QUALITIES[step])
      return
    }
    isSettled = true
    if (frameMs > slowAtFirst * HELPED) setQuality(QUALITIES[0])
  }
}

/** Reports the median of each whole stretch of frames, so that a single hiccup costs no detail. */
function createFrameRateWatch(onStretch: (frameMs: number) => void) {
  let durations: number[] = []
  return (duration: number) => {
    durations.push(duration)
    if (durations.length < FRAMES_PER_CHECK) return

    const median = durations.sort((a, b) => a - b)[FRAMES_PER_CHECK / 2]
    durations = []
    onStretch(median)
  }
}

export function createPipeline(renderer: T.WebGPURenderer, scene: T.Scene, camera: T.Camera, lite: boolean) {
  const beauty = pass(scene, camera)
  beauty.setMRT(mrt({ output, emissive }))

  const normals = lite ? null : pass(scene, camera, { samples: 0 })
  if (normals) {
    normals.transparent = false
    normals.setMRT(mrt({ output: normalView }))
    const occlusion = ao(normals.getTextureNode('depth'), normals.getTextureNode(), camera)
    occlusion.resolutionScale = 0.5
    occlusion.radius.value = 0.45
    beauty.contextNode = builtinAOContext(occlusion.getTextureNode().sample(screenUV).r)
  }

  const bloomStrength = uniform(0.5)
  const glow = bloom(beauty.getTextureNode('emissive'), 1, 0.55, 0)
  const pipeline = new T.RenderPipeline(renderer)
  pipeline.outputNode = beauty.getTextureNode('output').add(glow.mul(bloomStrength))

  /** Builds the shaders of everything visible, a few milliseconds at a time. Both passes read the scene before it returns. */
  const compile = async () => {
    await Promise.all([normals?.compileAsync(renderer), beauty.compileAsync(renderer)])
  }

  /** Reading a pixel back waits for the GPU, which builds the shaders of a first frame long after `render` returns. */
  const drawn = () => renderer.readRenderTargetPixelsAsync(beauty.renderTarget, 0, 0, 1, 1)

  return { render: () => pipeline.render(), compile, drawn, bloomStrength }
}

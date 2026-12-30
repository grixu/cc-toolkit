import * as T from 'three/webgpu'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import type { Palette } from './palette'
import { vec } from './shapes'

const LIGHTING = {
  dark: { ambient: 0.4, key: 2.5, rimLeft: 4.5, rimRight: 5.5, aura: 10, bloom: 0.55, fogStart: 15 },
  light: { ambient: 0.5, key: 2.3, rimLeft: 1.4, rimRight: 1.4, aura: 4, bloom: 0.16, fogStart: 18 },
}
const FOG_END = 34
const FOCUS = vec(0.6, 1.2, 0)
const AURA_OFFSET = vec(2.1, 0.3, 0.6)

/** The rig travels with the camera, and the number of lights never changes: adding one would recompile every material. */
export function createLights(renderer: T.WebGPURenderer, scene: T.Scene, palette: Palette, lite: boolean) {
  scene.environment = new T.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.05).texture
  scene.background = palette.background
  const fog = new T.Fog(0, LIGHTING.dark.fogStart, FOG_END)
  fog.color = palette.background
  scene.fog = fog

  const rig = new T.Group()
  const key = directional(rig, '--shaft-key-light', vec(-4, 7, 6.5), palette)
  castShadows(key, lite ? 1024 : 2048)
  const rimLeft = directional(rig, '--shaft-rim-light', vec(-4.5, 4.5, -5), palette)
  const rimRight = directional(rig, '--shaft-rim-light', vec(4.5, 4, -5), palette)

  const aura = new T.PointLight('#fff', 1, 14, 1.5)
  aura.color = palette.accent
  scene.add(rig, aura)

  let auraIntensity = 1
  const refresh = () => {
    const lighting = LIGHTING[palette.dark ? 'dark' : 'light']
    scene.environmentIntensity = lighting.ambient
    key.intensity = lighting.key
    rimLeft.intensity = lighting.rimLeft
    rimRight.intensity = lighting.rimRight
    auraIntensity = lighting.aura
    fog.near = lighting.fogStart
    return lighting
  }

  const update = (height: number, feet: T.Vector3, flash: number) => {
    rig.position.y = height
    aura.position.copy(feet).add(AURA_OFFSET)
    aura.intensity = auraIntensity * flash
  }
  return { refresh, update }
}

function directional(rig: T.Group, token: string, position: T.Vector3, palette: Palette) {
  const light = new T.DirectionalLight()
  light.color = palette.colour(token)
  light.position.copy(position)
  light.target.position.copy(FOCUS)
  rig.add(light, light.target)
  return light
}

function castShadows(light: T.DirectionalLight, resolution: number) {
  light.castShadow = true
  light.shadow.mapSize.setScalar(resolution)
  light.shadow.normalBias = 0.03
  light.shadow.bias = -0.0004
  light.shadow.radius = 4
  Object.assign(light.shadow.camera, { left: -5.5, right: 5.5, top: 5.5, bottom: -4.5, near: 1, far: 22 })
}

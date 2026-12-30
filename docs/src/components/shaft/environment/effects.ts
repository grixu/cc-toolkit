import * as T from 'three/webgpu'
import {
  attribute, cos, float, hash, instanceIndex, max, mix, normalGeometry, positionGeometry, pow, sin, smoothstep, step, time,
  uniform, uv, varying, vec3,
} from 'three/tsl'
import { type Node, shared } from './uniforms'

const TURN = 6.283

/** Dust hangs in the shaft and streaks when the board moves. */
export function createDust(count: number) {
  const material = new T.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: T.AdditiveBlending })
  const random = (salt: number): Node => hash(instanceIndex.add(salt * 7919))
  const band = 13

  const fallen = random(1).mul(band).sub(time.mul(random(2).mul(0.12).add(0.03)))
  const y = fallen.sub(shared.cameraY).div(band).fract().sub(0.5).mul(band).add(shared.cameraY)
  const centre = vec3(random(3).sub(0.5).mul(17).add(1), y.add(1.6), random(4).mul(13).sub(8))
  const size = random(5).mul(0.02).add(0.008)
  const streak = size.add(shared.speed.abs().mul(0.5))
  material.positionNode = centre.add(vec3(positionGeometry.x.mul(size), positionGeometry.y.mul(streak), 0))

  material.colorNode = mix(vec3(1), shared.accent, 0.5)
  material.opacityNode = smoothstep(0.5, 0, uv().sub(0.5).length())
    .mul(varying(random(6)).mul(0.6).add(0.2))
    .mul(shared.haze)

  const mesh = new T.Mesh(new T.PlaneGeometry(1, 1), material)
  mesh.count = count
  mesh.frustumCulled = false
  return mesh
}

interface Burst {
  count: number
  clock: Node
  at: number
  origin: T.Vector3
  power: number
}

/** Sparks thrown from `origin` when `clock` reaches `at`. */
export function createSparks({ count, clock, at, origin, power }: Burst) {
  const material = new T.MeshStandardNodeMaterial({ color: '#000' })
  const random = (salt: number): Node => hash(instanceIndex.add(salt * 6271 + Math.round(at * 100)))

  const t: Node = max(0, clock.sub(at))
  const angle = random(1).mul(TURN)
  const speed = random(2).mul(0.7).add(0.3).mul(power)
  const height = random(3).mul(power).mul(1.1).mul(t).sub(t.mul(t).mul(4.5))
  const flight = vec3(
    cos(angle).mul(speed).mul(t),
    max(height, float(0.02).sub(origin.y)),
    sin(angle).mul(speed).mul(t),
  )
  const life = smoothstep(random(4).mul(0.7).add(0.45), 0.1, t).mul(step(0.001, t))
  const size = life.mul(random(5).mul(0.05).add(0.025))
  material.positionNode = positionGeometry.mul(size).add(vec3(origin.x, origin.y, origin.z)).add(flight)
  material.emissiveNode = shared.accent.mul(3.5).mul(shared.glow)

  const mesh = new T.Mesh(new T.BoxGeometry(1, 1, 1), material)
  mesh.count = count
  mesh.frustumCulled = false
  return mesh
}

/** A column of light that fades with height. */
export function createBeam(radius: number, height: number) {
  const material = new T.MeshBasicNodeMaterial({
    transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending,
  })
  const level = uniform(0)
  const facing: Node = varying(normalGeometry.z).abs()
  material.colorNode = shared.accent
  material.opacityNode = pow(facing, 2)
    .mul(smoothstep(0, 0.15, uv().y))
    .mul(pow(uv().y.oneMinus(), 1.6))
    .mul(level)

  const geometry = new T.CylinderGeometry(radius, radius, height, 40, 1, true).translate(0, height / 2, 0)
  const mesh = new T.Mesh(geometry, material)
  mesh.frustumCulled = false
  return { mesh, level }
}

/** Light rings between the floors that flare as he passes through them. */
export function createGates(heights: number[]) {
  const geometry = new T.TorusGeometry(2.5, 0.035, 10, 96).rotateX(Math.PI / 2)
  geometry.setAttribute('level', new T.InstancedBufferAttribute(new Float32Array(heights), 1))
  const material = new T.MeshStandardNodeMaterial()

  const y: Node = attribute('level', 'float')
  const flare = max(0, float(1).sub(y.sub(shared.riderY).abs().div(2.4)))
  material.positionNode = positionGeometry.mul(flare.mul(0.06).add(1)).add(vec3(0, y, 0))
  material.colorNode = shared.accent.mul(mix(float(0.8), float(0.1), shared.haze.sub(0.55).div(0.45)))
  material.emissiveNode = shared.accent.mul(varying(flare).mul(4).add(0.5)).mul(shared.glow)

  const mesh = new T.Mesh(geometry, material)
  mesh.count = heights.length
  mesh.frustumCulled = false
  return mesh
}

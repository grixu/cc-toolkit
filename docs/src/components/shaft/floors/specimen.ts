import * as T from 'three/webgpu'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { float, mix, mx_noise_float, normalGeometry, positionGeometry, smoothstep, step, uniform, vec2, vec3 } from 'three/tsl'
import { type Node, shared } from '../environment/uniforms'
import type { Kit } from './floor'
import { check, rectangle } from './sketch'

export const SPECIMEN_SIZE = 0.95

/** The block under test. Its four free faces come to the front in turn as it rolls between the jaws. */
export function createSpecimen({ palette, clock }: Kit, taps: number[]) {
  const passed = taps.slice(0, -1).map(() => uniform(0))
  const failed = uniform(0)

  const p: Node = positionGeometry.div(SPECIMEN_SIZE)
  const n: Node = normalGeometry
  const faces = [
    { facing: n.z, point: vec2(p.x, p.y) },
    { facing: n.y, point: vec2(p.x, p.z.negate()) },
    { facing: n.z.negate(), point: vec2(p.x, p.y.negate()) },
    { facing: n.y.negate(), point: vec2(p.x, p.z) },
  ]

  let ticks: Node = float(0)
  let ripples: Node = float(0)
  let fault: Node = float(0)
  let grooves: Node = float(0)
  faces.forEach(({ facing, point }, i) => {
    const isFace = step(0.7, facing)
    const frame = rectangle(point, [0, 0], [0.8, 0.8], 0.06).sub(rectangle(point, [0, 0], [0.72, 0.72], 0.04))
    grooves = grooves.add(frame.mul(isFace))

    const age = clock.sub(taps[i])
    const front = point.length().sub(age.mul(1.7)).abs()
    ripples = ripples.add(smoothstep(0.1, 0, front).mul(smoothstep(0.6, 0, age)).mul(step(0, age)).mul(isFace))

    if (i < passed.length) ticks = ticks.add(check(point).mul(isFace).mul(passed[i]))
    else fault = isFace.mul(veins(point).mul(2.4).add(0.12)).mul(failed)
  })

  const material = new T.MeshStandardNodeMaterial({ roughness: 0.4, metalness: 0.1 })
  const body = palette.tone('--shaft-brick').mul(mix(float(1), float(0.45), grooves))
  const green = palette.tone('--primary')
  material.colorNode = mix(mix(body, green, ticks), palette.tone('--shaft-ink'), fault.mul(0.8).min(1))
  material.emissiveNode = shared.accent.mul(ripples.mul(1.6).add(fault)).add(green.mul(ticks).mul(0.7)).mul(shared.glow)

  const mesh = new T.Mesh(new RoundedBoxGeometry(SPECIMEN_SIZE, SPECIMEN_SIZE, SPECIMEN_SIZE, 5, 0.06), material)
  mesh.castShadow = mesh.receiveShadow = true
  return { mesh, passed, failed }
}

function veins(point: Node): Node {
  const bend = mx_noise_float(vec3(point.mul(7), 3)).mul(0.08)
  return smoothstep(0.08, 0.015, mx_noise_float(vec3(point.add(bend).mul(3.2), 11)).abs())
}

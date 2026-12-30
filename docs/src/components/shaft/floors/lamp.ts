import * as T from 'three/webgpu'
import { mix, uniform } from 'three/tsl'
import { type Node, shared } from '../environment/uniforms'
import type { Kit } from './floor'

const DIM = 0.12

/** A signal lamp: `level` 0 is off, 1 is lit in the colour of `token`. */
export function createLamp({ palette }: Kit, token: string, radius = 0.06) {
  const level = uniform(0)
  const colour: Node = palette.tone(token)
  const material = new T.MeshStandardNodeMaterial({ roughness: 0.3 })
  material.colorNode = mix(palette.tone('--shaft-steel'), colour, level.clamp(0, 1))
  material.emissiveNode = colour.mul(level.mul(2.4).add(DIM)).mul(shared.glow)

  const mesh = new T.Mesh(new T.CapsuleGeometry(radius, radius * 1.4, 8, 20).rotateZ(Math.PI / 2), material)
  return { mesh, level }
}

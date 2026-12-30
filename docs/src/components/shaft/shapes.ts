import * as T from 'three/webgpu'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'

export const vec = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z)

const BEVEL_SEGMENTS = 4

export function roundedBox(size: [number, number, number], material: T.Material, bevel = 0.03) {
  return solid(new RoundedBoxGeometry(...size, BEVEL_SEGMENTS, bevel), material)
}

export function solid(geometry: T.BufferGeometry, material: T.Material) {
  const mesh = new T.Mesh(geometry, material)
  mesh.castShadow = mesh.receiveShadow = true
  return mesh
}

export function place<O extends T.Object3D>(object: O, x: number, y: number, z: number, parent?: T.Object3D): O {
  object.position.set(x, y, z)
  parent?.add(object)
  return object
}

/** Deterministic random numbers, so the live scene and the still frames match. */
export function createRandom(seed: number) {
  let state = seed
  return () => (state = (state * 16807) % 2147483647) / 2147483647
}

import { float, smoothstep, vec2 } from 'three/tsl'
import type { Node } from '../environment/uniforms'

type Point = [x: number, y: number]

/** Shapes drawn in a shader: 1 inside, 0 outside, with an edge `SOFT` wide. Coordinates run from -0.5 to 0.5. */
const SOFT = 0.012
const fill = (distance: Node): Node => smoothstep(SOFT, -SOFT, distance)

export function stroke(point: Node, from: Point, to: Point, width: number): Node {
  const direction = vec2(to[0] - from[0], to[1] - from[1])
  const offset: Node = point.sub(vec2(...from))
  const along = offset.dot(direction).div(direction.dot(direction)).clamp(0, 1)
  return fill(offset.sub(direction.mul(along)).length().sub(width / 2))
}

export function rectangle(point: Node, [x, y]: Point, [width, height]: Point, radius = 0.02): Node {
  const outside: Node = point.sub(vec2(x, y)).abs().sub(vec2(width / 2 - radius, height / 2 - radius))
  return fill(outside.max(0).length().add(outside.x.max(outside.y).min(0)).sub(radius))
}

export const disc = (point: Node, [x, y]: Point, radius: number): Node =>
  fill(point.sub(vec2(x, y)).length().sub(radius))

export const check = (point: Node, width = 0.09): Node =>
  stroke(point, [-0.2, 0.01], [-0.05, -0.15], width).max(stroke(point, [-0.05, -0.15], [0.22, 0.17], width))

export const union = (...shapes: Node[]): Node => shapes.reduce((all, shape) => all.max(shape), float(0))

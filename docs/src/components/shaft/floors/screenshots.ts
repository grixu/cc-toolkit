import { float, step, vec2 } from 'three/tsl'
import type { Node } from '../environment/uniforms'
import { disc, rectangle, stroke, union } from './sketch'

/** One picture per kind of proof: a screen, a chart, a terminal and a video. */
export const PICTURES = 4

/** Draws picture `index` as ink and accent masks; `point` runs from -0.5 to 0.5. */
export function screenshot(point: Node, index: Node): { ink: Node; accent: Node } {
  const pictures = [screen(point), chart(point), terminal(point), video(point)]
  const only = (i: number, mask: Node) => mask.mul(step(index.sub(i).abs(), 0.5))
  const bar = rectangle(point, [0, 0.43], [0.92, 0.07])
  return {
    ink: union(bar, ...pictures.map(({ ink }, i) => only(i, ink))),
    accent: pictures.reduce<Node>((all, { accent }, i) => all.max(only(i, accent)), float(0)),
  }
}

const screen = (p: Node) => ({
  ink: union(
    rectangle(p, [-0.33, -0.06], [0.22, 0.72]),
    rectangle(p, [0.13, -0.33], [0.58, 0.07]),
    rectangle(p, [0.06, -0.21], [0.44, 0.07]),
  ),
  accent: rectangle(p, [0.13, 0.12], [0.58, 0.36]),
})

const chart = (p: Node) => ({
  ink: union(
    ...[0.2, 0.34, 0.28].map((height, i) => rectangle(p, [-0.3 + i * 0.2, -0.36 + height / 2], [0.13, height])),
    rectangle(p, [0, -0.41], [0.86, 0.025], 0.01),
  ),
  accent: rectangle(p, [0.3, -0.06], [0.13, 0.6]),
})

const terminal = (p: Node) => ({
  ink: union(...[0.22, 0.08, -0.06, -0.34].map((y, i) => rectangle(p, [-0.08 - (i % 2) * 0.08, y], [0.62 - (i % 2) * 0.16, 0.06]))),
  accent: union(stroke(p, [-0.4, -0.15], [-0.32, -0.2], 0.04), stroke(p, [-0.32, -0.2], [-0.4, -0.25], 0.04), rectangle(p, [0.02, -0.2], [0.5, 0.06])),
})

const video = (p: Node) => ({
  ink: rectangle(p, [0, -0.36], [0.86, 0.05]),
  accent: union(
    disc(p, [0, 0.05], 0.24).sub(triangle(p.sub(vec2(0.02, 0.05)))),
    rectangle(p, [-0.24, -0.36], [0.38, 0.05]),
  ).max(0),
})

const triangle = (p: Node): Node =>
  step(-0.08, p.x).mul(step(p.x.mul(0.6).add(p.y.abs()), 0.08))

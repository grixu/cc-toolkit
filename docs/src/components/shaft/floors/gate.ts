import * as T from 'three/webgpu'
import { mix, positionLocal, smoothstep, step, uniform } from 'three/tsl'
import { type Node, shared } from '../environment/uniforms'
import { bell, ease, ring } from '../motion'
import { place, roundedBox, solid, vec } from '../shapes'
import type { Kit } from './floor'
import { createLamp } from './lamp'

const OPENING = { width: 2.3, height: 2.35 }
const PILLAR = 0.34
const DOOR = { width: OPENING.width / 2, depth: 0.14 }
const BEAM_Y = OPENING.height + 0.2

/** The button on the right pillar, in the gate's space. */
export const APPROVE_BUTTON = vec(OPENING.width / 2 + PILLAR / 2, 1.35, 0.24)

export interface GateTimes {
  /** When each automatic check turns green. */
  checks: number[]
  approvedAt: number
  opensAt: number
}

/** A gate whose checks turn green on their own, and whose last lamp waits for a person. */
export function createGate(kit: Kit, { checks, approvedAt, opensAt }: GateTimes) {
  const { palette } = kit
  const group = new T.Group()
  const steel = palette.material('--shaft-steel', { roughness: 0.35, metalness: 0.5 })
  const ink = palette.material('--shaft-ink', { roughness: 0.5 })

  for (const side of [-1, 1]) {
    const x = side * (OPENING.width / 2 + PILLAR / 2)
    place(roundedBox([PILLAR, OPENING.height + 0.4, 0.42], steel, 0.05), x, (OPENING.height + 0.4) / 2, 0, group)
    place(roundedBox([PILLAR + 0.14, 0.16, 0.56], ink, 0.04), x, 0.08, 0, group)
  }
  place(roundedBox([OPENING.width + PILLAR * 2 + 0.16, 0.4, 0.5], ink, 0.06), 0, BEAM_Y, 0, group)

  const lamps = [...checks, approvedAt].map((_, i) => {
    const isHuman = i === checks.length
    const lamp = createLamp(kit, '--primary', isHuman ? 0.1 : 0.075)
    place(lamp.mesh, -0.72 + i * 0.4 + (isHuman ? 0.12 : 0), BEAM_Y, 0.26, group)
    return lamp
  })
  const doors = [-1, 1].map((side) => createDoor(kit, side, group))
  const button = createButton(kit, group)

  const update = (t: number, clock: number) => {
    checks.forEach((at, i) => {
      lamps[i].level.value = ease(t, at, at + 0.12) + bell(t, at, at + 0.4) * 0.8
    })
    const waiting = t > checks[checks.length - 1] && t < approvedAt ? 0.3 + 0.25 * Math.sin(clock * 6) : 0
    lamps[checks.length].level.value = waiting + ease(t, approvedAt, approvedAt + 0.1) + bell(t, approvedAt, approvedAt + 0.5)
    button.update(t, approvedAt, waiting)

    const open = ease(t, opensAt, opensAt + 0.6)
    for (const door of doors) door(open, t - opensAt - 0.6)
  }
  return { group, update }
}

function createDoor({ palette }: Kit, side: number, parent: T.Group) {
  const seam = uniform(1)
  const material = new T.MeshStandardNodeMaterial({ roughness: 0.4, metalness: 0.2 })
  const point: Node = positionLocal
  const fromSeam: Node = point.x.mul(side).add(DOOR.width / 2)
  const chevrons = step(0.5, point.y.add(fromSeam.mul(0.8)).mul(2.2).fract()).mul(smoothstep(0.62, 0.6, point.y.abs().mul(0.62)))
  const front = step(DOOR.depth / 2 - 0.002, point.z)
  material.colorNode = mix(palette.tone('--shaft-stone'), palette.tone('--shaft-ink'), chevrons.mul(front).mul(0.55))
  material.emissiveNode = shared.accent.mul(smoothstep(0.05, 0.01, fromSeam)).mul(seam).mul(1.8).mul(shared.glow)

  const door = roundedBox([DOOR.width - 0.01, OPENING.height, DOOR.depth], material, 0.02)
  place(door, side * (DOOR.width / 2), OPENING.height / 2, 0, parent)
  return (open: number, sinceOpen: number) => {
    // An open door folds into its pillar, as there is no room beside the gate
    const width = 1 - open * 0.93
    door.scale.x = width
    door.position.x = side * (OPENING.width / 2 - (DOOR.width * width) / 2 + ring(sinceOpen, 0.03, 30, 9))
    seam.value = 1 + bell(open, 0, 1) * 2
  }
}

function createButton(kit: Kit, parent: T.Group) {
  const base = roundedBox([0.27, 0.27, 0.06], kit.palette.material('--shaft-ink'), 0.03)
  place(base, APPROVE_BUTTON.x, APPROVE_BUTTON.y, 0.22, parent)

  const pressed = uniform(0)
  const material = new T.MeshStandardNodeMaterial({ roughness: 0.35 })
  const green: Node = kit.palette.tone('--primary')
  material.colorNode = green
  material.emissiveNode = green.mul(pressed.mul(2).add(0.15)).mul(shared.glow)
  const cap = solid(new T.CylinderGeometry(0.095, 0.105, 0.08, 32).rotateX(Math.PI / 2), material)
  place(cap, APPROVE_BUTTON.x, APPROVE_BUTTON.y, 0.28, parent)

  const update = (t: number, approvedAt: number, waiting: number) => {
    cap.position.z = 0.28 - 0.045 * bell(t, approvedAt - 0.08, approvedAt + 0.25)
    pressed.value = waiting + ease(t, approvedAt, approvedAt + 0.1)
  }
  return { update }
}

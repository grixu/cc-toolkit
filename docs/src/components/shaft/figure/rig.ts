import * as T from 'three/webgpu'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import url from './figure.glb?url'
import { CHEST_HEIGHT, type Pose, type Vec3 } from './pose'

export type Side = 'L' | 'R'
const SIDES = ['L', 'R'] as const
const outward = (side: Side) => (side === 'L' ? 1 : -1)
const vec = (p: readonly number[]) => new T.Vector3(p[0], p[1], p[2])

// Joint positions of the left side in the exported figure
const SHOULDER: Vec3 = [0.36, 1.56, -0.02]
const ELBOW: Vec3 = [0.637, 1.245, -0.02]
const WRIST: Vec3 = [0.86, 0.966, 0.023]
const HIP: Vec3 = [0.175, 0.8, 0]
const KNEE: Vec3 = [0.205, 0.45, 0.012]
const ANKLE: Vec3 = [0.222, 0.15, -0.005]
const FINGERS: Vec3 = [0.62, -0.775, 0.12]
const PALM: Vec3 = [-0.78, -0.62, 0]

const CHEST = vec([0, CHEST_HEIGHT, 0])
const SOMERSAULT_PIVOT = vec([0, 1.05, 0])
const MAX_STRETCH = 0.995
const FULL_CURL = 1.5
/** Middle of a closed fist, measured from the wrist. */
const GRIP = { along: 0.13, off: 0.05 }

/** Pulls a hand to a point in the world, for example onto the handle of a tool. */
export interface Grip {
  side: Side
  position: T.Vector3
  rotation?: T.Quaternion
  weight: number
}

interface Span {
  upper: T.Vector3
  lower: T.Vector3
  upperLength: number
  lowerLength: number
}

interface Limb {
  arm: Span
  leg: Span
  handRest: T.Quaternion
  fingers: T.Vector3
  palm: T.Vector3
  curlAxis: T.Vector3
}

export async function loadRig() {
  const loader = new GLTFLoader()
  loader.setMeshoptDecoder(MeshoptDecoder)
  const gltf = await loader.loadAsync(url)

  const root = new T.Group()
  root.add(gltf.scene)

  const bones: Record<string, T.Object3D> = {}
  gltf.scene.traverse((object) => {
    bones[object.name] = object
    if (object instanceof T.SkinnedMesh) dress(object)
  })

  const limbs: Record<Side, Limb> = { L: measureLimb('L'), R: measureLimb('R') }
  const restNames = ['pelvis', 'browL', 'browR', 'mouth', 'eyeL', 'eyeR']
  const rest = Object.fromEntries(restNames.map((name) => [name, bones[name].position.clone()]))

  const apply = (pose: Pose, grips: Grip[] = []) => {
    placeRoot(root, pose)
    poseTorso(pose)
    root.updateWorldMatrix(true, true)

    const rootRotation = root.getWorldQuaternion(new T.Quaternion())
    const chestRotation = bones.chest.getWorldQuaternion(new T.Quaternion())
    for (const side of SIDES) {
      poseLeg(side, pose, rootRotation)
      poseArm(side, pose, chestRotation, grips)
      poseFace(side, pose)
    }

    bones.mouth.scale.set(pose.mouth[0], pose.mouth[1], 1)
    root.updateWorldMatrix(false, true)
  }

  const poseTorso = (pose: Pose) => {
    bones.pelvis.position.copy(rest.pelvis).add(vec(pose.hips))
    bones.pelvis.rotation.set(...pose.hipsR)
    bones.spine.rotation.set(...pose.spine)
    bones.chest.rotation.set(...pose.chest)
    bones.head.rotation.set(...pose.head)
  }

  const poseLeg = (side: Side, pose: Pose, rootRotation: T.Quaternion) => {
    const [foot, turn, knee] =
      side === 'L' ? [pose.footL, pose.footRL, pose.knee[0]] : [pose.footR, pose.footRR, pose.knee[1]]
    const kneeDirection = vec([knee * outward(side), 0, 1]).applyQuaternion(rootRotation)
    reach(bones['thigh' + side], bones['shin' + side], limbs[side].leg, root.localToWorld(vec(foot)), kneeDirection)

    const euler = new T.Euler(turn[0], turn[1] * outward(side), turn[2], 'YXZ')
    rotateInWorld(bones['foot' + side], rootRotation.clone().multiply(new T.Quaternion().setFromEuler(euler)))
  }

  const poseArm = (side: Side, pose: Pose, chestRotation: T.Quaternion, grips: Grip[]) => {
    const isLeft = side === 'L'
    const hand = bones.chest.localToWorld(vec(isLeft ? pose.handL : pose.handR).sub(CHEST))
    const turn = handRotation(side, vec(isLeft ? pose.palmL : pose.palmR), vec(isLeft ? pose.fingL : pose.fingR))
    const rotation = chestRotation.clone().multiply(turn)
    for (const grip of grips) {
      if (grip.side !== side || grip.weight <= 0) continue
      hand.lerp(grip.position, grip.weight)
      if (grip.rotation) rotation.slerp(grip.rotation, grip.weight)
    }

    const elbowDirection = vec(isLeft ? pose.poleL : pose.poleR).applyQuaternion(chestRotation)
    reach(bones['up' + side], bones['fo' + side], limbs[side].arm, hand, elbowDirection)
    rotateInWorld(bones['hand' + side], rotation)

    const finger = isLeft ? 0 : 1
    bones['fing' + side].quaternion.setFromAxisAngle(limbs[side].curlAxis, pose.curl[finger] * FULL_CURL)
    bones['thumb' + side].quaternion.setFromAxisAngle(limbs[side].palm, pose.thumb[finger] * outward(side))
  }

  const poseFace = (side: Side, pose: Pose) => {
    const brow = bones['brow' + side]
    brow.position.copy(rest['brow' + side])
    brow.position.y += pose.brow[side === 'L' ? 0 : 1]
    brow.rotation.z = pose.browTilt * outward(side)

    const eye = bones['eye' + side]
    eye.scale.y = Math.max(0.06, 1 - pose.blink)
    eye.position.copy(rest['eye' + side])
    eye.position.x += pose.look[0]
    eye.position.y += pose.look[1]
  }

  /** World rotation of a hand whose palm faces `palm` and whose fingers point along `fingers`. */
  const handRotation = (side: Side, palm: T.Vector3, fingers: T.Vector3) =>
    basis(palm, fingers).multiply(limbs[side].handRest)

  /** Point in the world `along` the fingers from the wrist and `off` the palm. */
  const palmPoint = (side: Side, along: number, off: number) => {
    const local = limbs[side].fingers.clone().multiplyScalar(along).addScaledVector(limbs[side].palm, off)
    return bones['hand' + side].localToWorld(local)
  }

  /** Grip that closes a hand on a point in the world; `palm` and `fingers` are world directions. */
  const gripAt = (side: Side, point: T.Vector3, palm: T.Vector3, fingers: T.Vector3, weight: number): Grip => {
    const rotation = handRotation(side, palm, fingers)
    const toPalm = limbs[side].fingers.clone().multiplyScalar(GRIP.along).addScaledVector(limbs[side].palm, GRIP.off)
    return { side, position: point.clone().sub(toPalm.applyQuaternion(rotation)), rotation, weight }
  }

  return { root, bones, apply, palmPoint, gripAt }
}
export type Rig = Awaited<ReturnType<typeof loadRig>>

const scratch = new T.Quaternion()

function measureLimb(side: Side): Limb {
  const mirror = (p: Vec3) => vec([p[0] * outward(side), p[1], p[2]])
  const span = (from: Vec3, joint: Vec3, to: Vec3): Span => {
    const upper = mirror(joint).sub(mirror(from))
    const lower = mirror(to).sub(mirror(joint))
    const [upperLength, lowerLength] = [upper.length(), lower.length()]
    return { upper: upper.normalize(), lower: lower.normalize(), upperLength, lowerLength }
  }
  const fingers = mirror(FINGERS).normalize()
  const palm = mirror(PALM).normalize()

  return {
    arm: span(SHOULDER, ELBOW, WRIST),
    leg: span(HIP, KNEE, ANKLE),
    handRest: basis(palm, fingers).invert(),
    curlAxis: fingers.clone().cross(palm).normalize(),
    fingers,
    palm,
  }
}

function basis(palm: T.Vector3, fingers: T.Vector3) {
  const z = fingers.clone().normalize()
  const y = palm.clone().addScaledVector(z, -palm.dot(z)).normalize()
  return new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(y.clone().cross(z), y, z))
}

function placeRoot(root: T.Group, pose: Pose) {
  root.rotation.set(pose.flip, pose.yaw, 0, 'YXZ')
  root.position.set(...pose.at)
  if (!pose.flip) return

  // He tumbles around his waist, not around the point between his feet
  root.position.add(SOMERSAULT_PIVOT).sub(SOMERSAULT_PIVOT.clone().applyEuler(root.rotation))
}

/** Two-bone IK: bends `upper` and `lower` so that the limb ends at `target`, with the joint towards `pole`. */
function reach(upper: T.Object3D, lower: T.Object3D, span: Span, target: T.Vector3, pole: T.Vector3) {
  const parent = upper.parent!
  parent.updateWorldMatrix(true, false)
  const toParent = parent.getWorldQuaternion(scratch).invert()

  const direction = parent.worldToLocal(target.clone()).sub(upper.position)
  const { upperLength, lowerLength } = span
  const distance = Math.min(direction.length(), (upperLength + lowerLength) * MAX_STRETCH)
  direction.normalize()

  const along = (upperLength ** 2 - lowerLength ** 2 + distance ** 2) / (2 * distance)
  const height = Math.sqrt(Math.max(0, upperLength ** 2 - along ** 2))
  const side = pole.clone().applyQuaternion(toParent)
  side.addScaledVector(direction, -side.dot(direction)).normalize()
  const joint = direction.clone().multiplyScalar(along).addScaledVector(side, height)

  upper.quaternion.setFromUnitVectors(span.upper, joint.clone().normalize())
  const lowerInParent = new T.Quaternion().setFromUnitVectors(
    span.lower,
    direction.multiplyScalar(distance).sub(joint).normalize(),
  )
  lower.quaternion.copy(upper.quaternion).invert().multiply(lowerInParent)
}

function rotateInWorld(bone: T.Object3D, rotation: T.Quaternion) {
  bone.parent!.updateWorldMatrix(true, false)
  bone.quaternion.copy(bone.parent!.getWorldQuaternion(scratch).invert()).multiply(rotation)
}

// Exported cloth colours look washed out under the scene's rim lights
const CLOTH_SHADE: Record<string, number> = { Shirt: 0.55, Trousers: 0.68 }

function dress(mesh: T.SkinnedMesh) {
  mesh.castShadow = mesh.receiveShadow = true
  mesh.frustumCulled = false

  const { name, color } = mesh.material as T.MeshStandardMaterial
  if (name === 'Skin') {
    const sheen = { sheen: 0.25, sheenRoughness: 0.5, sheenColor: '#ffc79a' }
    mesh.material = new T.MeshPhysicalMaterial({ name, color, roughness: 0.52, ...sheen })
  }
  if (name in CLOTH_SHADE) {
    const sheen = { sheen: 0.12, sheenRoughness: 0.5, sheenColor: '#9aa2b4' }
    color.multiplyScalar(CLOTH_SHADE[name])
    mesh.material = new T.MeshPhysicalMaterial({ name, color, roughness: 0.92, specularIntensity: 0.4, ...sheen })
  }
}

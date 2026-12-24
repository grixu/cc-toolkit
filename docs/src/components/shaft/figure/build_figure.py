"""Builds figure.glb.bin, the rigged low-poly figure of the shaft scene.

The shapes come from brand/character/build.py in the grixu-dev repository, so the face, hair, beard
and clothes stay the ones that were accepted there. This script only lowers the arms to a neutral
pose, cuts the triangle count and adds bones.

    blender --background --factory-startup --python-exit-code 1 --python build_figure.py -- <build.py> <raw.glb>
    pnpm dlx @gltf-transform/cli weld <raw.glb> <welded.glb>
    pnpm dlx @gltf-transform/cli meshopt --level high <welded.glb> <figure.glb>
    gzip -n -9 -c <figure.glb> > figure.glb.bin
"""
import sys

import bpy
import numpy as np

SOURCE, OUTPUT = sys.argv[sys.argv.index("--") + 1:]

SHOULDER = np.array((-0.36, 0.02, 1.56))
ELBOW = np.array((-0.637, 0.02, 1.245))
WRIST = np.array((-0.86, -0.023, 0.966))
HAND_FORWARD = (-0.62, -0.12, -0.775)
HAND_NORMAL = (0.78, 0, -0.62)
HAND_SCALE = 1.28

TRIANGLES = {
    "Skin": 9000, "HairCap": 4500, "Lock": 2400, "Beard": 5000, "Brows": 1200, "Smile": 400, "Neck": 1200,
    "Shirt": 17000, "Cuffs": 5000, "Collar": 3000, "Hands": 15000, "Trousers": 9000, "Hems": 2500, "Belt": 1500,
    "Loops": 1200, "Soles": 2000, "Uppers": 4000, "Heels": 1500, "Laces": 1500, "Buckle": 500, "Eye": 500,
    "Glint": 150, "Button": 250,
}
DEFAULT_TRIANGLES = 1500
SMALLEST_WEIGHT = 0.004

RIGID_PARTS = {
    "Skin": "head", "HairCap": "head", "Lock": "head", "Beard": "head", "Smile": "mouth",
    "Belt": "pelvis", "Buckle": "pelvis", "Loops": "pelvis",
}

# The accepted figure bends its arms around a prop; a rig needs them straight, symmetrical and clear of the body
NEUTRAL_POSE = [
    ("RA=[(-.36,.02,1.56),(-.56,.03,1.19),(-.70,-.27,1.29)]", "RA=[(-.36,.02,1.56),(-.637,.02,1.245),(-.86,-.023,.966)]"),
    ("LA=[(.36,.02,1.56),(.615,.08,1.20),(.435,-.09,.90)]", "LA=[(-a[0],a[1],a[2]) for a in RA]"),
    ("HW=RA[2]; HF=(-.50,-.84,.05); HN=(.05,-.40,.92)", f"HW=RA[2]; HF={HAND_FORWARD}; HN={HAND_NORMAL}"),
    ("    return np.minimum(smin(r,h,.045),cap(p,lerp(LA[1],LA[2],.25),LA[2],.082,.074))", "    return smin(r,h,.045)"),
    ("def hands(p):\n", "def hands(p):\n    p=(-np.abs(p[0]),p[1],p[2])\n"),
    ("return smin(h,ell(p,(.335,-.075,.80),(.095,.12,.14)),.10)", "return h"),
]
WIDER_VOLUMES = [
    ("(-1.10,-.72,.80),(.80,.25,1.62)", "(-1.22,-.40,.52),(1.22,.30,1.40)"),
    ("shirt,(-.86,-.42,.86),(.86,", "shirt,(-1.0,-.42,.86),(1.0,"),
    ("cuffs,(-.86,-.45,.86),(.86,", "cuffs,(-1.02,-.45,.80),(1.02,"),
]
END_OF_SHAPES = "_f=np.array(HF)/np.linalg.norm(HF); cc="


def main():
    character = load_character()
    parts = [(part_name(o), o) for o in character["COL"].objects if o.type == "MESH"]
    bpy.context.view_layer.update()

    skinned = [(name, skin(name, simplify(name, part), character)) for name, part in parts]
    rig = create_rig(skinned)
    figure = join([part for _, part in skinned], rig)
    export(figure, rig)


def load_character():
    with open(SOURCE) as file:
        source = file.read()
    source = source[: source.index(END_OF_SHAPES)]
    for before, after in NEUTRAL_POSE + WIDER_VOLUMES:
        assert source.count(before) == 1, f"build.py has changed: {before}"
        source = source.replace(before, after)

    # build.py reads its own flags from the command line
    sys.argv = [SOURCE]
    character = {"__name__": "character"}
    exec(compile(source, SOURCE, "exec"), character)
    return character


def part_name(part):
    return part.name.split(".")[0]


# Geometry


def simplify(name, part):
    mesh = evaluated_mesh(part)
    mesh.transform(part.matrix_world)
    detailed = link(bpy.data.objects.new("detailed", mesh.copy()))
    simple = link(bpy.data.objects.new(f"{name}_simple", mesh))

    wanted, current = TRIANGLES.get(name, DEFAULT_TRIANGLES), triangle_count(mesh)
    if wanted < current:
        simple.modifiers.new("Decimate", "DECIMATE").ratio = wanted / current
    keep_normals(simple, detailed)
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    bpy.context.view_layer.update()

    result = evaluated_mesh(simple)
    simple.modifiers.clear()
    simple.data = result
    bpy.data.objects.remove(detailed)
    return simple


def keep_normals(simple, detailed):
    transfer = simple.modifiers.new("Normals", "DATA_TRANSFER")
    transfer.object = detailed
    transfer.use_loop_data = True
    transfer.data_types_loops = {"CUSTOM_NORMAL"}
    transfer.loop_mapping = "POLYINTERP_NEAREST"


def evaluated_mesh(part):
    return bpy.data.meshes.new_from_object(part.evaluated_get(bpy.context.evaluated_depsgraph_get()))


def link(part):
    bpy.context.scene.collection.objects.link(part)
    return part


def triangle_count(mesh):
    return sum(len(polygon.vertices) - 2 for polygon in mesh.polygons)


def vertices(part):
    points = np.empty(len(part.data.vertices) * 3)
    part.data.vertices.foreach_get("co", points)
    return points.reshape(-1, 3)


# Skinning


def skin(name, part, character):
    points = vertices(part)
    if name == "Neck":
        points = narrow_neck(part, points)

    for bone, weights in weights_of(name, points, character).items():
        group = part.vertex_groups.new(name=bone)
        for i in np.nonzero(weights > SMALLEST_WEIGHT)[0]:
            group.add([int(i)], float(weights[i]), "REPLACE")
    return part


def narrow_neck(part, points):
    """The base of the neck would show through the shirt when the shoulders move."""
    low = step(1.74, 1.62, points[:, 2])
    points[:, 0] *= 1 - 0.38 * low * step(0.08, 0.2, np.abs(points[:, 0]))
    part.data.vertices.foreach_set("co", points.astype(np.float32).ravel())
    part.data.update()
    return points


def weights_of(name, points, character):
    x, _, z = points.T
    everywhere, left = np.ones(len(points)), (x > 0).astype(float)
    side = "L" if x.mean() > 0 else "R"

    if name in RIGID_PARTS:
        return {RIGID_PARTS[name]: everywhere}
    if name in ("Eye", "Glint"):
        return {f"eye{side}": everywhere}
    if name == "Brows":
        return both_sides("brow", left)
    if name in ("Soles", "Uppers", "Heels", "Laces"):
        return both_sides("foot", left)
    if name == "Neck":
        head = step(1.80, 1.98, z)
        return {"chest": 1 - head, "head": head}
    if name in ("Collar", "Button"):
        return torso_weights(z)
    if name in ("Hems", "Trousers"):
        return leg_weights(name, x, z)
    if name == "Shirt":
        return shirt_weights(points, left, character)
    if name == "Cuffs":
        return both_sides("fo", left)
    if name == "Hands":
        return hand_weights(points, left)
    raise ValueError(f"No bones for {name}")


def both_sides(bone, left, weight=1.0):
    return {f"{bone}L": weight * left, f"{bone}R": weight * (1 - left)}


def torso_weights(z):
    chest, pelvis = step(1.12, 1.38, z), 1 - step(0.92, 1.10, z)
    return {"pelvis": pelvis, "spine": np.clip(1 - chest - pelvis, 0, 1), "chest": chest}


def leg_weights(name, x, z):
    left = step(-0.05, 0.05, x)
    leg = 1 - step(0.64, 0.90, z) if name == "Trousers" else np.ones(len(x))
    shin = 1 - step(0.36, 0.54, z)
    return {"pelvis": 1 - leg, **both_sides("thigh", left, leg * (1 - shin)), **both_sides("shin", left, leg * shin)}


def shirt_weights(points, left, character):
    right_side = mirror_to_right(points)
    coordinates = tuple(right_side.T)
    from_arm = character["arm"](coordinates, character["RA"]) - character["torso"](coordinates)
    sleeve = step(0.07, -0.05, from_arm) * step(0.17, 0.33, -right_side[:, 0])

    bisector = unit(unit(ELBOW - SHOULDER) + unit(WRIST - ELBOW))
    forearm = step(-0.08, 0.08, (right_side - ELBOW) @ bisector)
    body = {bone: weight * (1 - sleeve) for bone, weight in torso_weights(points[:, 2]).items()}
    return {**body, **both_sides("up", left, sleeve * (1 - forearm)), **both_sides("fo", left, sleeve * forearm)}


def hand_weights(points, left):
    from_wrist = mirror_to_right(points) - WRIST
    forward, across = hand_axes()
    along, sideways = from_wrist @ forward / HAND_SCALE, from_wrist @ across / HAND_SCALE

    hand = step(-0.06, 0.035, from_wrist @ unit(WRIST - ELBOW))
    thumb = step(-0.004, 0.014, sideways - (0.045 + 0.35 * along)) * step(0.02, 0.05, along)
    fingers = step(0.105, 0.155, along) * (1 - thumb)
    return {
        **both_sides("fo", left, 1 - hand),
        **both_sides("hand", left, hand * np.clip(1 - thumb - fingers, 0, 1)),
        **both_sides("fing", left, hand * fingers),
        **both_sides("thumb", left, hand * thumb),
    }


def mirror_to_right(points):
    mirrored = points.copy()
    mirrored[:, 0] = -np.abs(mirrored[:, 0])
    return mirrored


def hand_axes():
    """Directions of the fingers and of the thumb side."""
    forward = unit(np.array(HAND_FORWARD))
    normal = np.array(HAND_NORMAL, float)
    normal = unit(normal - forward * (normal @ forward))
    return forward, np.cross(forward, normal)


def unit(vector):
    return vector / np.linalg.norm(vector)


def step(start, end, x):
    t = np.clip((x - start) / (end - start), 0, 1)
    return t * t * (3 - 2 * t)


# Rig


def create_rig(skinned):
    armature = bpy.data.armatures.new("Rig")
    rig = link(bpy.data.objects.new("Rig", armature))
    bpy.context.view_layer.objects.active = rig

    bpy.ops.object.mode_set(mode="EDIT")
    for name, head, parent in skeleton(skinned):
        bone = armature.edit_bones.new(name)
        bone.head = tuple(head)
        bone.tail = (head[0], head[1], head[2] + 0.12)
        bone.roll = 0
        if parent:
            bone.parent = armature.edit_bones[parent]
    bpy.ops.object.mode_set(mode="OBJECT")
    return rig


def skeleton(skinned):
    yield "root", (0, 0, 0), None
    yield "pelvis", (0, 0, 0.88), "root"
    yield "spine", (0, 0, 1.05), "pelvis"
    yield "chest", (0, 0, 1.28), "spine"
    yield "head", (0, 0.01, 1.88), "chest"
    yield "mouth", centre(skinned, "Smile"), "head"

    forward, across = hand_axes()
    for side, sign in (("L", 1), ("R", -1)):
        on_side = lambda point: (point[0] * -sign, point[1], point[2])
        yield f"eye{side}", centre(skinned, "Eye", sign), "head"
        yield f"brow{side}", centre(skinned, "Brows", sign), "head"
        yield f"up{side}", on_side(SHOULDER), "chest"
        yield f"fo{side}", on_side(ELBOW), f"up{side}"
        yield f"hand{side}", on_side(WRIST), f"fo{side}"
        yield f"fing{side}", on_side(WRIST + forward * 0.125 * HAND_SCALE), f"hand{side}"
        yield f"thumb{side}", on_side(WRIST + (forward * 0.035 + across * 0.05) * HAND_SCALE), f"hand{side}"
        yield f"thigh{side}", (sign * 0.175, 0, 0.80), "pelvis"
        yield f"shin{side}", (sign * 0.205, -0.012, 0.45), f"thigh{side}"
        yield f"foot{side}", (sign * 0.222, 0.005, 0.15), f"shin{side}"


def centre(skinned, name, sign=0):
    points = np.concatenate([vertices(part) for part_name, part in skinned if part_name == name])
    return points[points[:, 0] * sign >= 0].mean(0)


# Output


def join(parts, rig):
    bpy.ops.object.select_all(action="DESELECT")
    for part in parts:
        part.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()

    figure = bpy.context.object
    figure.name = "Figure"
    figure.parent = rig
    figure.modifiers.new("Armature", "ARMATURE").object = rig
    for layer in list(figure.data.uv_layers):
        figure.data.uv_layers.remove(layer)
    return figure


def export(figure, rig):
    bpy.ops.object.select_all(action="DESELECT")
    figure.select_set(True)
    rig.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=OUTPUT, use_selection=True, export_format="GLB", export_animations=False, export_yup=True,
        export_skins=True, export_texcoords=False, export_all_influences=False,
    )
    print("Triangles:", triangle_count(figure.data))


main()

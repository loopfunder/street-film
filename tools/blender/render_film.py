"""Headless Blender 5.3 Cycles (Metal GPU) film renderer for Orchard Street to the Towers.

Reads accepted Phase 1 shot definitions (shots/index.json -> shots/<id>/shot.json) and
desk/scene-manifest.json, imports the real Blender-modelled glTF parts from:
  - ../orchard-parts/parts/<id>/part.gltf  (Orchard Street scene)
  - ../towers-blender/parts/<id>/part.gltf (Blender City district)
evaluates the exact Catmull-Rom + YXZ camera basis matching tools/desk-check/shot-check.mjs,
renders every frame in Cycles with curated time-of-day lighting presets, renders crisp
typographic title card and end credits roll naming every shot's maker, and joins everything
into release/street-film-v0.mp4 via ffmpeg.

Also supports `--lowres-sample <shot_id> --frames f0,f1 --out <dir>` for Phase 2 reference audits.
"""
import argparse
import json
import math
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector

ROOT = Path(__file__).resolve().parents[2]
MANIFEST_PATH = ROOT / "desk" / "scene-manifest.json"
INDEX_PATH = ROOT / "shots" / "index.json"
STILLS_DIR = ROOT / "shots" / "stills"
RELEASE_DIR = ROOT / "release"

PLOT_SIZE = 30.0
STREET = 12.0
PITCH = PLOT_SIZE + STREET
COLUMNS = 12
ROWS = 10


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def gltf_to_blender(x: float, y: float, z: float):
    # Matches glTF import_scene.gltf orientation: glTF (x, y, z) -> Blender (x, -z, y)
    return (x, -z, y)


def configure_cycles(scene, width, height, samples=14, exposure=0.05):
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "METAL"
    prefs.refresh_devices()
    gpu_found = False
    for dev in prefs.devices:
        if dev.type == "METAL":
            dev.use = True
            gpu_found = True
        else:
            dev.use = False
    scene.cycles.device = "GPU" if gpu_found else "CPU"
    scene.cycles.samples = samples
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.03
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 6
    scene.cycles.diffuse_bounces = 3
    scene.cycles.glossy_bounces = 3

    scene.render.resolution_x = width
    scene.render.resolution_y = height
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "JPEG"
    scene.render.image_settings.quality = 92
    scene.view_settings.view_transform = "AgX"
    try:
        scene.view_settings.look = "AgX - High Contrast"
    except Exception:
        pass
    scene.view_settings.exposure = exposure


# Exact Catmull-Rom + angle unwrapping matching tools/desk-check/shot-check.mjs
def catmull_rom_1d(p0, p1, p2, p3, u):
    u2 = u * u
    u3 = u2 * u
    return 0.5 * (
        2.0 * p1
        + (-p0 + p2) * u
        + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * u2
        + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * u3
    )


def sample_camera_path(keyframes, frame_start, frame_end):
    unwrapped = []
    for i, kf in enumerate(keyframes):
        cur = list(kf["rotation_deg"])
        if i > 0:
            for k in range(3):
                prev = unwrapped[i - 1][k]
                delta = ((cur[k] - prev + 180.0) % 360.0) - 180.0
                cur[k] = prev + delta
        unwrapped.append(cur)

    out = []
    n = len(keyframes)
    for f in range(frame_start, frame_end + 1):
        seg = 0
        while seg < n - 2 and f > keyframes[seg + 1]["frame"]:
            seg += 1
        f1 = keyframes[seg]["frame"]
        f2 = keyframes[seg + 1]["frame"]
        u = 0.0 if f2 == f1 else max(0.0, min(1.0, (f - f1) / (f2 - f1)))
        i0 = max(0, seg - 1)
        i1 = seg
        i2 = seg + 1
        i3 = min(n - 1, seg + 2)
        pos = [
            catmull_rom_1d(
                keyframes[i0]["position"][k],
                keyframes[i1]["position"][k],
                keyframes[i2]["position"][k],
                keyframes[i3]["position"][k],
                u,
            )
            for k in range(3)
        ]
        rot = [
            catmull_rom_1d(unwrapped[i0][k], unwrapped[i1][k], unwrapped[i2][k], unwrapped[i3][k], u)
            for k in range(3)
        ]
        out.append((f, pos, rot))
    return out


def apply_gltf_camera_pose(cam_obj, pos_gltf, rot_deg):
    """Set Blender camera world matrix matching shot-check.mjs exact YXZ camera basis."""
    pitch = math.radians(rot_deg[0])
    yaw = math.radians(rot_deg[1])
    roll = math.radians(rot_deg[2])
    cy, sy = math.cos(yaw), math.sin(yaw)
    cp, sp = math.cos(pitch), math.sin(pitch)
    cr, sr = math.cos(roll), math.sin(roll)

    # glTF camera basis vectors
    r_g = (cy * cr + sy * sp * sr, cp * sr, -sy * cr + cy * sp * sr)
    u_g = (-cy * sr + sy * sp * cr, cp * cr, sy * sr + cy * sp * cr)
    b_g = (sy * cp, -sp, cy * cp)

    # Convert each basis vector from glTF (x, y, z) to Blender (x, -z, y)
    r_b = Vector(gltf_to_blender(*r_g))
    u_b = Vector(gltf_to_blender(*u_g))
    b_b = Vector(gltf_to_blender(*b_g))
    p_b = Vector(gltf_to_blender(*pos_gltf))

    mat = Matrix((
        (r_b.x, u_b.x, b_b.x, p_b.x),
        (r_b.y, u_b.y, b_b.y, p_b.y),
        (r_b.z, u_b.z, b_b.z, p_b.z),
        (0.0, 0.0, 0.0, 1.0),
    ))
    cam_obj.matrix_world = mat


LIGHTING_PRESETS = {
    "dawn": {
        "horizon": (0.96, 0.66, 0.52),
        "mid": (0.78, 0.66, 0.72),
        "zenith": (0.24, 0.34, 0.56),
        "sky_strength": 0.78,
        "sun_energy": 2.6,
        "sun_rot": (76, 10, -58),
        "sun_color": (1.0, 0.76, 0.58),
        "exposure": 0.05,
    },
    "morning": {
        "horizon": (0.94, 0.86, 0.74),
        "mid": (0.74, 0.82, 0.90),
        "zenith": (0.34, 0.54, 0.78),
        "sky_strength": 0.95,
        "sun_energy": 3.9,
        "sun_rot": (60, 12, -46),
        "sun_color": (1.0, 0.93, 0.82),
        "exposure": 0.08,
    },
    "afternoon": {
        "horizon": (0.92, 0.84, 0.72),
        "mid": (0.62, 0.76, 0.88),
        "zenith": (0.24, 0.44, 0.72),
        "sky_strength": 0.96,
        "sun_energy": 4.4,
        "sun_rot": (52, 10, -34),
        "sun_color": (1.0, 0.94, 0.84),
        "exposure": 0.05,
    },
    "golden-hour": {
        "horizon": (0.98, 0.66, 0.36),
        "mid": (0.86, 0.64, 0.52),
        "zenith": (0.22, 0.36, 0.62),
        "sky_strength": 0.78,
        "sun_energy": 4.2,
        "sun_rot": (75, 16, -48),
        "sun_color": (1.0, 0.74, 0.44),
        "exposure": 0.08,
    },
    "dusk": {
        "horizon": (0.74, 0.44, 0.36),
        "mid": (0.28, 0.30, 0.48),
        "zenith": (0.07, 0.11, 0.24),
        "sky_strength": 0.55,
        "sun_energy": 1.15,
        "sun_rot": (81, 14, -52),
        "sun_color": (1.0, 0.58, 0.34),
        "exposure": 0.12,
    },
    "blue-hour": {
        "horizon": (0.28, 0.34, 0.50),
        "mid": (0.11, 0.18, 0.34),
        "zenith": (0.03, 0.06, 0.15),
        "sky_strength": 0.48,
        "sun_energy": 0.45,
        "sun_rot": (83, 12, -45),
        "sun_color": (0.68, 0.78, 1.0),
        "exposure": 0.18,
    },
}


def setup_sky_and_sun(scene, preset_name):
    cfg = LIGHTING_PRESETS[preset_name]
    world = bpy.data.worlds.new(f"FilmSky_{preset_name}")
    scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputWorld")
    bg = nt.nodes.new("ShaderNodeBackground")
    bg.inputs["Strength"].default_value = cfg["sky_strength"]

    geom = nt.nodes.new("ShaderNodeNewGeometry")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    neg = nt.nodes.new("ShaderNodeMath")
    neg.operation = "MULTIPLY"
    neg.inputs[1].default_value = -1.0

    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.0
    ramp.color_ramp.elements[0].color = (*cfg["horizon"], 1.0)
    e1 = ramp.color_ramp.elements.new(0.16)
    e1.color = (*cfg["mid"], 1.0)
    ramp.color_ramp.elements[1].position = 0.58
    ramp.color_ramp.elements[1].color = (*cfg["zenith"], 1.0)

    nt.links.new(geom.outputs["Incoming"], sep.inputs["Vector"])
    nt.links.new(sep.outputs["Z"], neg.inputs[0])
    nt.links.new(neg.outputs["Value"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bg.inputs["Color"])
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])

    ld = bpy.data.lights.new(name="FilmSun", type="SUN")
    ld.energy = cfg["sun_energy"]
    ld.angle = math.radians(2.0)
    ld.color = cfg["sun_color"]
    sun = bpy.data.objects.new("FilmSun", ld)
    sun.rotation_euler = tuple(math.radians(a) for a in cfg["sun_rot"])
    bpy.context.collection.objects.link(sun)
    return cfg["exposure"]


def make_mat(name, color, roughness=0.80, metallic=0.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    return mat


def make_brick_material():
    mat = bpy.data.materials.new("OrchardBrick")
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Roughness"].default_value = 0.86
    tc = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Rotation"].default_value = (math.pi / 2.0, 0.0, 0.0)
    brick = nt.nodes.new("ShaderNodeTexBrick")
    brick.inputs["Color1"].default_value = (0.36, 0.13, 0.08, 1.0)
    brick.inputs["Color2"].default_value = (0.22, 0.08, 0.05, 1.0)
    brick.inputs["Mortar"].default_value = (0.50, 0.46, 0.40, 1.0)
    brick.inputs["Scale"].default_value = 2.4
    brick.inputs["Mortar Size"].default_value = 0.016
    brick.inputs["Brick Width"].default_value = 0.58
    brick.inputs["Row Height"].default_value = 0.20
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 0.65
    noise.inputs["Detail"].default_value = 6.0
    noise.inputs["Roughness"].default_value = 0.65
    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "MULTIPLY"
    mix.inputs["Factor"].default_value = 0.42
    mix.inputs["B"].default_value = (0.55, 0.48, 0.44, 1.0)
    r_ramp = nt.nodes.new("ShaderNodeMapRange")
    r_ramp.inputs["To Min"].default_value = 0.62
    r_ramp.inputs["To Max"].default_value = 0.94
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.52
    bump.inputs["Distance"].default_value = 0.022
    nt.links.new(tc.outputs["Object"], mp.inputs["Vector"])
    nt.links.new(mp.outputs["Vector"], brick.inputs["Vector"])
    nt.links.new(tc.outputs["Object"], noise.inputs["Vector"])
    nt.links.new(noise.outputs["Fac"], mix.inputs["Factor"])
    nt.links.new(brick.outputs["Color"], mix.inputs["A"])
    nt.links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])
    nt.links.new(noise.outputs["Fac"], r_ramp.inputs["Value"])
    nt.links.new(r_ramp.outputs["Result"], bsdf.inputs["Roughness"])
    nt.links.new(brick.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def make_paver_material():
    mat = bpy.data.materials.new("CityPaverStone")
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Roughness"].default_value = 0.82
    tc = nt.nodes.new("ShaderNodeTexCoord")
    brick = nt.nodes.new("ShaderNodeTexBrick")
    brick.inputs["Color1"].default_value = (0.74, 0.70, 0.63, 1.0)
    brick.inputs["Color2"].default_value = (0.68, 0.64, 0.57, 1.0)
    brick.inputs["Mortar"].default_value = (0.52, 0.48, 0.43, 1.0)
    brick.inputs["Scale"].default_value = 0.45
    brick.inputs["Mortar Size"].default_value = 0.015
    nt.links.new(tc.outputs["Object"], brick.inputs["Vector"])
    nt.links.new(brick.outputs["Color"], bsdf.inputs["Base Color"])
    return mat


def add_box_gltf(name, gltf_center, gltf_size, mat):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    sx, sy, sz = gltf_size
    bmesh.ops.scale(bm, vec=(sx, sz, sy), verts=bm.verts)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = Vector(gltf_to_blender(*gltf_center))
    obj.data.materials.append(mat)
    bpy.context.collection.objects.link(obj)
    return obj


def import_gltf_at(gltf_path: Path, offset_gltf=(0.0, 0.0, 0.0)):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(gltf_path))
    added = [o for o in bpy.data.objects if o not in before]
    off_b = Vector(gltf_to_blender(*offset_gltf))
    for obj in added:
        if obj.parent is None:
            obj.location += off_b
    bpy.context.view_layer.update()
    return added


def build_orchard_scene(manifest, placed_parts, preset_name):
    clear_scene()
    scene = bpy.context.scene
    exposure = setup_sky_and_sun(scene, preset_name)

    brick_mat = make_brick_material()
    neighbor_mat = make_mat("NeighborBrick", (0.44, 0.30, 0.24), roughness=0.88)
    stone_mat = make_mat("LimestoneBand", (0.64, 0.59, 0.52), roughness=0.82)
    def make_wet_surface(name, col, r_min, r_max, scale=1.2, bump_s=0.18):
        m = make_mat(name, col, roughness=r_max)
        nt = m.node_tree
        bs = nt.nodes["Principled BSDF"]
        tc = nt.nodes.new("ShaderNodeTexCoord")
        n = nt.nodes.new("ShaderNodeTexNoise")
        n.inputs["Scale"].default_value = scale
        n.inputs["Detail"].default_value = 7.0
        n.inputs["Roughness"].default_value = 0.62
        mr = nt.nodes.new("ShaderNodeMapRange")
        mr.inputs["To Min"].default_value = r_min
        mr.inputs["To Max"].default_value = r_max
        bp = nt.nodes.new("ShaderNodeBump")
        bp.inputs["Strength"].default_value = bump_s
        bp.inputs["Distance"].default_value = 0.01
        nt.links.new(tc.outputs["Object"], n.inputs["Vector"])
        nt.links.new(n.outputs["Fac"], mr.inputs["Value"])
        nt.links.new(mr.outputs["Result"], bs.inputs["Roughness"])
        nt.links.new(n.outputs["Fac"], bp.inputs["Height"])
        nt.links.new(bp.outputs["Normal"], bs.inputs["Normal"])
        return m

    dark_mat = make_mat("WindowGlass", (0.04, 0.06, 0.09), roughness=0.06, metallic=0.28)
    warm_win = make_mat("WarmWindowGlass", (0.14, 0.11, 0.07), roughness=0.08, metallic=0.18)
    warm_win.node_tree.nodes["Principled BSDF"].inputs["Emission Color"].default_value = (1.0, 0.68, 0.32, 1.0)
    warm_win.node_tree.nodes["Principled BSDF"].inputs["Emission Strength"].default_value = 0.85
    cornice_mat = make_mat("PressedZincCornice", (0.13, 0.14, 0.15), roughness=0.38, metallic=0.72)
    sidewalk_mat = make_wet_surface("GraniteSidewalk", (0.38, 0.36, 0.33), 0.24, 0.76, scale=0.85, bump_s=0.22)
    curb_mat = make_wet_surface("SidewalkCurb", (0.32, 0.30, 0.27), 0.35, 0.80, scale=1.4, bump_s=0.28)
    asphalt_mat = make_wet_surface("StreetAsphalt", (0.065, 0.068, 0.075), 0.10, 0.58, scale=0.55, bump_s=0.25)
    shop_mat = make_mat("StorefrontRecess", (0.10, 0.09, 0.07), roughness=0.07, metallic=0.22)
    shop_mat.node_tree.nodes["Principled BSDF"].inputs["Emission Color"].default_value = (1.0, 0.72, 0.38, 1.0)
    shop_mat.node_tree.nodes["Principled BSDF"].inputs["Emission Strength"].default_value = 0.65

    add_box_gltf("OrchardMainFacade", (10.17, 8.425, -7.375), (20.34, 16.71, 14.75), brick_mat)
    add_box_gltf("SouthNeighbor", (-8.0, 7.6, -7.4), (16.0, 15.2, 14.4), neighbor_mat)
    add_box_gltf("NorthDelanceyCorner", (28.5, 9.0, -7.4), (14.0, 18.0, 14.4), neighbor_mat)
    add_box_gltf("StorefrontBeltCourse", (10.17, 3.55, 0.02), (20.42, 0.28, 0.24), stone_mat)
    add_box_gltf("RoofCorniceCap", (10.17, 16.65, 0.12), (20.60, 0.42, 0.52), cornice_mat)
    for sx, sw in ((4.6, 3.0), (8.1, 1.5), (11.27, 3.4), (17.4, 3.1)):
        add_box_gltf(f"ShopOpening_{sx:.1f}", (sx, 1.75, 0.004), (sw, 3.25, 0.03), shop_mat)
    for fl in range(4):
        wy = 5.12 + fl * 3.1
        for col in range(6):
            wx = 1.9 + col * 3.25
            add_box_gltf(f"WinRecess_{fl}_{col}", (wx, wy, 0.004), (1.02, 1.78, 0.03), warm_win if ((fl + col) % 2 == 0) else dark_mat)
    add_box_gltf("SidewalkSlab", (10.0, -0.035, 1.70), (56.0, 0.21, 3.40), sidewalk_mat)
    add_box_gltf("StreetCurb", (10.0, -0.01, 3.46), (56.0, 0.24, 0.16), curb_mat)
    add_box_gltf("StreetAsphalt", (10.0, -0.29, 10.5), (68.0, 0.42, 14.2), asphalt_mat)

    parts_cfg = manifest["scenes"]["orchard-street"]["parts"]
    for pid in placed_parts:
        gltf_path = (ROOT / parts_cfg[pid]["source"]).resolve()
        import_gltf_at(gltf_path)

    return scene, exposure


def build_city_scene(manifest, placed_parts, preset_name):
    clear_scene()
    scene = bpy.context.scene
    exposure = setup_sky_and_sun(scene, preset_name)

    paver_mat = make_paver_material()
    avenue_mat = make_mat("AvenueAsphalt", (0.20, 0.21, 0.24), roughness=0.80 if preset_name in ("dusk", "blue-hour") else 0.88)
    curb_mat = make_mat("GraniteCurb", (0.58, 0.54, 0.48), roughness=0.80)
    open_pad_mat = make_mat("OpenPlotPad", (0.72, 0.68, 0.62), roughness=0.86)
    water_mat = make_mat("HarborWater", (0.08, 0.17, 0.26), roughness=0.22, metallic=0.08)
    tree_mat = make_mat("BoulevardTree", (0.16, 0.30, 0.18), roughness=0.82)
    trunk_mat = make_mat("TreeTrunk", (0.22, 0.16, 0.12), roughness=0.88)

    add_box_gltf("CityDeck", (0.0, -0.60, 0.0), (COLUMNS * PITCH + 24.0, 1.20, ROWS * PITCH + 24.0), avenue_mat)
    add_box_gltf("HarborSea", (0.0, -1.60, 0.0), (2600.0, 0.80, 2600.0), water_mat)

    parts_cfg = manifest["scenes"]["blender-city"]["parts"]
    placed_set = set(placed_parts)

    for n in range(1, 49):
        pid = f"p{n:03d}"
        col = (n - 1) % COLUMNS
        row = (n - 1) // COLUMNS
        cx = (col - (COLUMNS - 1) / 2.0) * PITCH
        cz = (row - (ROWS - 1) / 2.0) * PITCH
        if pid in placed_set:
            add_box_gltf(f"PadCurb_{pid}", (cx, -0.18, cz), (PLOT_SIZE + 0.8, 0.36, PLOT_SIZE + 0.8), curb_mat)
            add_box_gltf(f"PadTop_{pid}", (cx, -0.05, cz), (PLOT_SIZE, 0.10, PLOT_SIZE), paver_mat)
        else:
            add_box_gltf(f"OpenPad_{pid}", (cx, -0.10, cz), (PLOT_SIZE, 0.20, PLOT_SIZE), open_pad_mat)

    # Boulevard trees framing the district avenue
    for k in range(11):
        tx = -250.0 + k * 14.0
        for tz in (-172.4, -163.6):
            add_box_gltf(f"Trunk_{k}_{tz:.1f}", (tx, 1.6, tz), (0.45, 3.2, 0.45), trunk_mat)
            bm = bmesh.new()
            bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1.9)
            m = bpy.data.meshes.new(f"Crown_{k}_{tz:.1f}")
            bm.to_mesh(m)
            bm.free()
            o = bpy.data.objects.new(m.name, m)
            o.location = Vector(gltf_to_blender(tx, 4.3, tz))
            o.scale = (1.0, 1.0, 1.2)
            o.data.materials.append(tree_mat)
            bpy.context.collection.objects.link(o)

    for pid in placed_parts:
        cfg = parts_cfg[pid]
        gltf_path = (ROOT / cfg["source"]).resolve()
        import_gltf_at(gltf_path, offset_gltf=tuple(cfg["plot_center"]))

    # In dusk / blue-hour, lift emissive lantern strength so windows & beacons glow warmly
    if preset_name in ("dusk", "blue-hour"):
        boost = 2.4 if preset_name == "dusk" else 3.4
        for mat in bpy.data.materials:
            if not mat.use_nodes:
                continue
            for node in mat.node_tree.nodes:
                if node.type == "BSDF_PRINCIPLED":
                    es = node.inputs.get("Emission Strength")
                    if es and es.default_value > 0.1:
                        es.default_value *= boost

    return scene, exposure


def render_title_card_png(out_png: Path, title: str, subtitle: str, width=1280, height=720):
    """Render a clean, quiet architectural title card using Blender Cycles (zero external font deps)."""
    clear_scene()
    scene = bpy.context.scene
    configure_cycles(scene, width, height, samples=8, exposure=0.0)
    scene.render.image_settings.file_format = "PNG"

    world = bpy.data.worlds.new("CardWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    bg.inputs["Color"].default_value = (0.045, 0.052, 0.068, 1.0)
    bg.inputs["Strength"].default_value = 1.0

    text_mat = bpy.data.materials.new("CardInk")
    text_mat.use_nodes = True
    bsdf = text_mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (0.94, 0.91, 0.85, 1.0)
    bsdf.inputs["Emission Color"].default_value = (0.94, 0.91, 0.85, 1.0)
    bsdf.inputs["Emission Strength"].default_value = 1.2

    muted_mat = bpy.data.materials.new("CardMuted")
    muted_mat.use_nodes = True
    bsdf2 = muted_mat.node_tree.nodes.get("Principled BSDF")
    bsdf2.inputs["Base Color"].default_value = (0.62, 0.59, 0.54, 1.0)
    bsdf2.inputs["Emission Color"].default_value = (0.62, 0.59, 0.54, 1.0)
    bsdf2.inputs["Emission Strength"].default_value = 1.0

    def add_text(name, body, y_pos, size, mat):
        cu = bpy.data.curves.new(name=name, type="FONT")
        cu.body = body
        cu.size = size
        cu.align_x = "CENTER"
        cu.align_y = "CENTER"
        obj = bpy.data.objects.new(name, cu)
        obj.location = (0.0, y_pos, 0.0)
        obj.data.materials.append(mat)
        bpy.context.collection.objects.link(obj)

    add_text("Title", title, 0.45, 0.68, text_mat)
    add_text("Subtitle", subtitle, -0.45, 0.24, muted_mat)

    cam_data = bpy.data.cameras.new("CardCam")
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = 12.0
    cam = bpy.data.objects.new("CardCam", cam_data)
    cam.location = (0.0, 0.0, 5.0)
    bpy.context.collection.objects.link(cam)
    scene.camera = cam

    scene.render.filepath = str(out_png)
    bpy.ops.render.render(write_still=True)


def render_credits_png(out_png: Path, credits_rows, width=1280, height=720):
    clear_scene()
    scene = bpy.context.scene
    configure_cycles(scene, width, height, samples=8, exposure=0.0)
    scene.render.image_settings.file_format = "PNG"

    world = bpy.data.worlds.new("CreditsWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    bg.inputs["Color"].default_value = (0.045, 0.052, 0.068, 1.0)
    bg.inputs["Strength"].default_value = 1.0

    ink = bpy.data.materials.new("CreditInk")
    ink.use_nodes = True
    bsdf = ink.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (0.94, 0.91, 0.85, 1.0)
    bsdf.inputs["Emission Color"].default_value = (0.94, 0.91, 0.85, 1.0)
    bsdf.inputs["Emission Strength"].default_value = 1.2

    muted = bpy.data.materials.new("CreditMuted")
    muted.use_nodes = True
    bsdf2 = muted.node_tree.nodes.get("Principled BSDF")
    bsdf2.inputs["Base Color"].default_value = (0.68, 0.64, 0.56, 1.0)
    bsdf2.inputs["Emission Color"].default_value = (0.68, 0.64, 0.56, 1.0)
    bsdf2.inputs["Emission Strength"].default_value = 1.0

    def add_text(name, body, x_pos, y_pos, size, mat, align_x="CENTER"):
        cu = bpy.data.curves.new(name=name, type="FONT")
        cu.body = body
        cu.size = size
        cu.align_x = align_x
        cu.align_y = "CENTER"
        obj = bpy.data.objects.new(name, cu)
        obj.location = (x_pos, y_pos, 0.0)
        obj.data.materials.append(mat)
        bpy.context.collection.objects.link(obj)

    add_text("Head", "ORCHARD STREET TO THE TOWERS  ·  CREDITS", 0.0, 2.55, 0.30, muted)
    y = 1.65
    for row in credits_rows:
        left = f"{row['shot_id'].upper()}   {row['title']}"
        right = f"{row['maker']}   ({row['lighting']})"
        add_text(f"L_{row['shot_id']}", left, -4.8, y, 0.25, ink, "LEFT")
        add_text(f"R_{row['shot_id']}", right, 4.8, y, 0.23, muted, "RIGHT")
        y -= 0.55

    add_text("Foot", "Built shot by shot with Blender Cycles  ·  Orchard Street Parts + City of Towers in Blender", 0.0, -2.55, 0.20, muted)

    cam_data = bpy.data.cameras.new("CreditsCam")
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = 12.0
    cam = bpy.data.objects.new("CreditsCam", cam_data)
    cam.location = (0.0, 0.0, 5.0)
    bpy.context.collection.objects.link(cam)
    scene.camera = cam

    scene.render.filepath = str(out_png)
    bpy.ops.render.render(write_still=True)


def render_shot_frames(shot_doc, manifest, out_dir: Path, width=1280, height=720, samples=14, only_frames=None, still_out: Path | None = None):
    scene_name = shot_doc["scene"]
    preset = shot_doc["lighting_preset"]
    if scene_name == "orchard-street":
        scene, exposure = build_orchard_scene(manifest, shot_doc["placed_parts"], preset)
    else:
        scene, exposure = build_city_scene(manifest, shot_doc["placed_parts"], preset)

    configure_cycles(scene, width, height, samples=samples, exposure=exposure)
    cam_data = bpy.data.cameras.new("FilmCam")
    cam_data.lens = float(shot_doc["lens_mm"])
    cam_data.sensor_width = float(manifest.get("sensor_width_mm", 36.0))
    cam_data.clip_end = 3000.0
    cam = bpy.data.objects.new("FilmCam", cam_data)
    bpy.context.collection.objects.link(cam)
    scene.camera = cam

    samples_path = sample_camera_path(shot_doc["camera_keyframes"], shot_doc["frame_start"], shot_doc["frame_end"])
    mid_idx = len(samples_path) // 2
    out_dir.mkdir(parents=True, exist_ok=True)

    rendered = []
    for idx, (frame_num, pos, rot) in enumerate(samples_path):
        if only_frames is not None and frame_num not in only_frames:
            continue
        apply_gltf_camera_pose(cam, pos, rot)
        frame_file = out_dir / f"frame_{frame_num:05d}.jpg"
        scene.render.filepath = str(frame_file)
        bpy.ops.render.render(write_still=True)
        rendered.append(frame_file)
        if still_out is not None and idx == mid_idx:
            still_out.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(frame_file, still_out)
            print(f"RENDERED STILL: {still_out}")
    return rendered


def assemble_film(manifest, index_doc, width=1280, height=720, samples=14):
    ffmpeg_bin = shutil.which("ffmpeg")
    if not ffmpeg_bin:
        raise RuntimeError("ffmpeg is required to assemble release/street-film-v0.mp4")

    STILLS_DIR.mkdir(parents=True, exist_ok=True)
    RELEASE_DIR.mkdir(parents=True, exist_ok=True)

    accepted_shots = [it for it in index_doc["items"] if it["built"]]
    if not accepted_shots:
        raise RuntimeError("No accepted shots found in shots/index.json")

    fps = int(manifest.get("fps", 24))
    with tempfile.TemporaryDirectory(dir=RELEASE_DIR) as tmp:
        tmp_path = Path(tmp)
        segment_clips = []

        # 1. Opening Title Card (3.0 s with gentle fade in/out)
        title_png = tmp_path / "title.png"
        render_title_card_png(
            title_png,
            "Orchard Street to the Towers",
            "A crowd-made short film  ·  v0 seed cut (6 of 24 shots)",
            width=width,
            height=height,
        )
        title_mp4 = tmp_path / "00_title.mp4"
        subprocess.run([
            ffmpeg_bin, "-y", "-loop", "1", "-t", "3.0", "-i", str(title_png),
            "-vf", "fade=t=in:st=0:d=0.6,fade=t=out:st=2.4:d=0.6",
            "-r", str(fps), "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "19",
            str(title_mp4),
        ], check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        segment_clips.append(title_mp4)

        # 2. Render each accepted shot in storyboard order
        for it in accepted_shots:
            shot_id = it["id"]
            shot_doc = json.loads((ROOT / it["shot"]["shotUrl"]).read_text("utf-8"))
            shot_dir = tmp_path / shot_id
            frames = render_shot_frames(
                shot_doc,
                manifest,
                shot_dir,
                width=width,
                height=height,
                samples=samples,
                still_out=STILLS_DIR / f"{shot_id}.jpg",
            )
            # Build sequential symlink/list for ffmpeg
            seq_txt = tmp_path / f"{shot_id}_list.txt"
            lines = []
            for f in frames:
                lines.append(f"file '{f.resolve()}'\nduration {1.0 / fps:.6f}\n")
            lines.append(f"file '{frames[-1].resolve()}'\n")
            seq_txt.write_text("".join(lines), "utf-8")

            clip_mp4 = tmp_path / f"shot_{shot_id}.mp4"
            dur = len(frames) / fps
            vf = f"fade=t=in:st=0:d=0.35,fade=t=out:st={max(0.1, dur - 0.35):.3f}:d=0.35"
            subprocess.run([
                ffmpeg_bin, "-y", "-f", "concat", "-safe", "0", "-i", str(seq_txt),
                "-vf", vf,
                "-r", str(fps), "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "19",
                str(clip_mp4),
            ], check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
            segment_clips.append(clip_mp4)
            print(f"RENDERED SHOT CLIP: {shot_id} ({len(frames)} frames, {dur:.2f}s)")

        # 3. End Credits Roll (5.0 s naming each shot's maker)
        credits_png = tmp_path / "credits.png"
        render_credits_png(credits_png, index_doc["credits"], width=width, height=height)
        credits_mp4 = tmp_path / "99_credits.mp4"
        subprocess.run([
            ffmpeg_bin, "-y", "-loop", "1", "-t", "5.0", "-i", str(credits_png),
            "-vf", "fade=t=in:st=0:d=0.6,fade=t=out:st=4.2:d=0.8",
            "-r", str(fps), "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "19",
            str(credits_mp4),
        ], check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        segment_clips.append(credits_mp4)

        # 4. Join all segments into release/street-film-v0.mp4
        concat_txt = tmp_path / "film_concat.txt"
        concat_txt.write_text("".join(f"file '{c.resolve()}'\n" for c in segment_clips), "utf-8")
        out_mp4 = RELEASE_DIR / "street-film-v0.mp4"
        subprocess.run([
            ffmpeg_bin, "-y", "-f", "concat", "-safe", "0", "-i", str(concat_txt),
            "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "19", "-movflags", "+faststart",
            str(out_mp4),
        ], check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        print(f"ASSEMBLED FILM: {out_mp4}")


def main():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    parser = argparse.ArgumentParser()
    parser.add_argument("--width", type=int, default=1280)
    parser.add_argument("--height", type=int, default=720)
    parser.add_argument("--samples", type=int, default=14)
    parser.add_argument("--lowres-sample", default=None, help="Shot id for Phase 2 low-res reference render")
    parser.add_argument("--frames", default=None, help="Comma-separated frame indices for --lowres-sample")
    parser.add_argument("--out", default=None, help="Output directory for --lowres-sample")
    args = parser.parse_args(argv)

    manifest = json.loads(MANIFEST_PATH.read_text("utf-8"))
    if args.lowres_sample:
        shot_doc = json.loads((ROOT / "shots" / args.lowres_sample / "shot.json").read_text("utf-8"))
        only = {int(x.strip()) for x in args.frames.split(",") if x.strip()} if args.frames else None
        out_dir = Path(args.out or (ROOT / "release" / "phase2-ref"))
        render_shot_frames(shot_doc, manifest, out_dir, width=args.width, height=args.height, samples=args.samples, only_frames=only)
        print(f"RENDERED LOWRES SAMPLE: {out_dir}")
        return

    index_doc = json.loads(INDEX_PATH.read_text("utf-8"))
    assemble_film(manifest, index_doc, width=args.width, height=args.height, samples=args.samples)


if __name__ == "__main__":
    main()

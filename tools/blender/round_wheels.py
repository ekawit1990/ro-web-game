"""
Round wheels for the mounts (2026-12-07). The wheels build_mounts.py cuts out of the Meshy models are decimated to
~1400 triangles each, which leaves the tyres as jagged polygons (and on superbike_fury a piece of the front fairing
came along with the front wheel). This replaces each WheelF / WheelR in the built model with a modelled wheel that is
truly round: a rounded tyre, a rim, spokes (motorbikes) or a dished hub (scooters), and a brake disc on the bikes.
Size, axle and spin radius stay those of the old wheel; the tyre and rim colours are sampled from its baked texture.
Bits of tyre that stayed in the body (under the mudguard) are removed.

    python tools/blender/round_wheels.py                   # every mount in public/models/mounts
    python tools/blender/round_wheels.py moto_street ...   # some of them
    python tools/blender/round_wheels.py --preview DIR     # also side-view renders (before / after)

Works on public/models/mounts/<name>.glb.gz in place; a wheel already done (extras round = 1) is left alone.
"""
import gzip
import math
import os
import shutil
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from ml_blender import REPO, flag, reset, tri_count  # noqa: E402
import bmesh  # noqa: E402
import bpy  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

DIR = os.path.join(REPO, 'public', 'models', 'mounts')
SEG = 64  # around the wheel
BIKES = ('moto_', 'superbike_')
# how far out (x radius) body faces are cleared round a wheel; more where the old tyre outline ran past the fitted circle
CLEAR = {('vespa_beige', 'WheelR'): 1.3}


def material(name, rgb, rough=0.6, metal=0.0):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value = (*rgb, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    m.diffuse_color = (*rgb, 1)
    return m


def revolve(bm, profile, mat_index, seg=SEG):
    """Ring round the X axis: profile = closed loop of (radius, x) points."""
    rings = []
    for k in range(seg):
        a = 2 * math.pi * k / seg
        ca, sa = math.cos(a), math.sin(a)
        rings.append([bm.verts.new((x, rho * ca, rho * sa)) for rho, x in profile])
    n = len(profile)
    for k in range(seg):
        A, B = rings[k], rings[(k + 1) % seg]
        for i in range(n):
            f = bm.faces.new((A[i], A[(i + 1) % n], B[(i + 1) % n], B[i]))
            f.material_index = mat_index
            f.smooth = True


def disc(bm, r, x0, x1, mat_index, seg=SEG, r_in=0.0):
    """Flat cylinder (or washer when r_in > 0) round the X axis from x0 to x1."""
    if r_in > 0:
        prof = [(r_in, x0), (r, x0), (r, x1), (r_in, x1)]
        revolve(bm, prof, mat_index, seg)
        return
    caps = []
    for x in (x0, x1):
        caps.append([bm.verts.new((x, r * math.cos(2 * math.pi * k / seg), r * math.sin(2 * math.pi * k / seg))) for k in range(seg)])
    for k in range(seg):
        f = bm.faces.new((caps[0][k], caps[0][(k + 1) % seg], caps[1][(k + 1) % seg], caps[1][k]))
        f.material_index = mat_index
        f.smooth = True
    for c, rev in ((caps[0], True), (caps[1], False)):
        f = bm.faces.new(list(reversed(c)) if rev else c)
        f.material_index = mat_index


def spoke(bm, a, r0, r1, w0, w1, t, mat_index):
    """Tapered bar from radius r0 to r1 at angle a, w = width (tangential), t = thickness (along X)."""
    ca, sa = math.cos(a), math.sin(a)
    radial, tang = Vector((0, ca, sa)), Vector((0, -sa, ca))
    vs = []
    for r, w in ((r0, w0), (r1, w1)):
        for s in (-1, 1):
            for x in (-t / 2, t / 2):
                vs.append(bm.verts.new(radial * r + tang * (s * w / 2) + Vector((x, 0, 0))))
    # 0..3 inner (s-,x-)(s-,x+)(s+,x-)(s+,x+), 4..7 outer
    for q in ((0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)):
        f = bm.faces.new([vs[i] for i in q])
        f.material_index = mat_index


def tyre_profile(r, t, hw, n=20):
    """Rounded tyre cross-section (superellipse): outer radius r, depth t, half width hw."""
    pts = []
    for i in range(n):
        a = 2 * math.pi * i / n
        c, s = math.cos(a), math.sin(a)
        e = 0.6  # < 1: boxy sidewalls with a round tread
        pts.append((r - t / 2 + t / 2 * math.copysign(abs(c) ** e, c), hw * math.copysign(abs(s) ** e, s)))
    return pts


def sample_colours(o, r):
    """Median baked colour of the tyre (outer ring) and the rim (inner part) of the old wheel."""
    me = o.data
    mats = [m for m in me.materials if m]
    img = None
    for m in mats:
        for nd in m.node_tree.nodes if m.use_nodes else []:
            if nd.type == 'TEX_IMAGE' and nd.image:
                img = nd.image
    if img is None or not me.uv_layers:
        return (0.02, 0.02, 0.022), (0.35, 0.35, 0.37)
    w, h = img.size
    px = np.array(img.pixels[:], np.float32).reshape(h, w, 4)[:, :, :3]
    uv = np.empty(len(me.loops) * 2, np.float32)
    me.uv_layers.active.data.foreach_get('uv', uv)
    uv = uv.reshape(-1, 2)
    tyre, rim = [], []
    for p in me.polygons:
        d = math.hypot(p.center.y, p.center.z)
        u, v = uv[list(p.loop_indices)].mean(0)
        c = px[min(h - 1, max(0, int(v * h))), min(w - 1, max(0, int(u * w)))]
        if d > 0.86 * r:
            tyre.append(c)
        elif 0.3 * r < d < 0.68 * r:
            rim.append(c)
    t = np.median(tyre, 0) if tyre else np.array([0.02, 0.02, 0.022])
    m = np.median(rim, 0) if rim else np.array([0.35, 0.35, 0.37])
    # the texture holds sRGB values; material colours are linear
    lin = lambda c: np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)  # noqa: E731
    t, m = lin(t), lin(m)
    # rubber stays rubber: dark and nearly grey whatever the bake caught
    t = np.full(3, min(0.012, float(t.mean())))
    return tuple(float(x) for x in t), tuple(float(x) for x in m)


def build_wheel(name, old, bike):
    r = float(old['radius'])
    co = np.array([v.co[:] for v in old.data.vertices])
    d = np.hypot(co[:, 1], co[:, 2])
    outer = co[d > 0.8 * r]
    hw = float(np.percentile(np.abs(outer[:, 0]), 95)) if len(outer) else 0.08
    hw = min(max(hw, 0.045), 0.11)
    tyre_rgb, rim_rgb = sample_colours(old, r)
    # very dark rims read as holes in the toon shading: lift them to a dark metal
    if max(rim_rgb) < 0.025:
        rim_rgb = tuple(x * 0.025 / max(max(rim_rgb), 1e-4) if max(rim_rgb) > 1e-4 else 0.025 for x in rim_rgb)
    mats = [material('tyre_rubber', tyre_rgb, 0.9),
            material(f'rim_{name}', rim_rgb, 0.45),
            material('wheel_metal', (0.16, 0.165, 0.17), 0.35)]
    t = r * (0.30 if bike else 0.34)  # tyre depth (sport tyres are low)
    r_rim = r - t * 0.92
    bm = bmesh.new()
    revolve(bm, tyre_profile(r, t, hw), 0)
    disc(bm, r_rim + t * 0.12, -hw * 0.72, hw * 0.72, 1, r_in=r_rim - r * 0.06)  # rim band
    hub_r = r * 0.15
    disc(bm, hub_r, -hw * 0.9, hw * 0.9, 1, seg=24)
    disc(bm, hub_r * 0.45, -hw * 1.05, hw * 1.05, 2, seg=16)  # axle nut
    if bike:
        for k in range(5):  # split five-spoke cast wheel
            for off in (-0.13, 0.13):
                a = 2 * math.pi * k / 5 + off
                spoke(bm, a, hub_r * 0.9, r_rim - r * 0.04, r * 0.07, r * 0.045, hw * 0.4, 1)
        disc(bm, r * 0.52, hw * 0.55, hw * 0.55 + 0.012, 2, r_in=r * 0.36)  # brake disc
        disc(bm, r * 0.52, -hw * 0.55 - 0.012, -hw * 0.55, 2, r_in=r * 0.36)
    else:
        # scooter: pressed-steel dish with five round-ish holes suggested by darker spokes between them
        revolve(bm, [(hub_r, -hw * 0.5), (r_rim - r * 0.05, -hw * 0.35), (r_rim - r * 0.05, hw * 0.35), (hub_r, hw * 0.5)], 1)
        for k in range(5):
            spoke(bm, 2 * math.pi * k / 5, hub_r, r_rim - r * 0.06, r * 0.1, r * 0.08, hw * 1.05, 2)
    me = bpy.data.meshes.new(name + '_round')
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    for m in mats:
        me.materials.append(m)
    new = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(new)
    new.parent = old.parent
    new.matrix_world = old.matrix_world.copy()
    new['radius'] = r
    new['round'] = 1
    return new, r, hw


def clear_tyre_bits(body, wheel_mw, r, hw, out=1.1):
    """Deletes body faces inside the new tyre's space (the top of the old tyre stayed in the body)."""
    inv = wheel_mw.inverted() @ body.matrix_world
    bm = bmesh.new()
    bm.from_mesh(body.data)
    dead = []
    for f in bm.faces:
        c = inv @ f.calc_center_median()
        d = math.hypot(c.y, c.z)
        if abs(c.x) < hw * 1.05 and 0.55 * r < d < out * r:
            dead.append(f)
    bmesh.ops.delete(bm, geom=dead, context='FACES')
    bm.to_mesh(body.data)
    bm.free()
    return len(dead)


def side_render(path):
    sc = bpy.context.scene
    objs = [o for o in sc.objects if o.type == 'MESH']
    ys = [(o.matrix_world @ Vector(c)).y for o in objs for c in o.bound_box]
    cd = bpy.data.cameras.new('c')
    cd.type = 'ORTHO'
    cd.ortho_scale = (max(ys) - min(ys)) * 1.1
    cam = bpy.data.objects.new('c', cd)
    sc.collection.objects.link(cam)
    cam.location = (6, (max(ys) + min(ys)) / 2, 0.45)
    cam.rotation_euler = (math.radians(90), 0, math.radians(90))
    sc.camera = cam
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = 24
    w = sc.world or bpy.data.worlds.new('w')
    sc.world = w
    w.use_nodes = True
    bg = w.node_tree.nodes['Background']
    bg.inputs[0].default_value = (1, 1, 1, 1)
    bg.inputs[1].default_value = 1.0
    sc.view_settings.view_transform = 'Standard'
    sc.render.resolution_x, sc.render.resolution_y = 900, 600
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(cam)


def run(name, preview):
    reset()
    gz = os.path.join(DIR, f'{name}.glb.gz')
    tmp = f'/tmp/round_wheels_{name}.glb'
    with gzip.open(gz) as f, open(tmp, 'wb') as g:
        shutil.copyfileobj(f, g)
    bpy.ops.import_scene.gltf(filepath=tmp)
    sc = bpy.context.scene
    old = {k: sc.objects.get(k) for k in ('WheelF', 'WheelR')}
    if any(o is None or 'radius' not in o for o in old.values()):
        print(f'[wheels] {name}: no WheelF/WheelR, skipped')
        return
    if all(o.get('round') for o in old.values()):
        print(f'[wheels] {name}: already round')
        return
    if preview:
        side_render(os.path.join(preview, f'{name}_before.png'))
    body = sc.objects.get('Body')
    bike = name.startswith(BIKES)
    for key, o in old.items():
        o.name = key + '_old'
        new, r, hw = build_wheel(key, o, bike)
        mw = new.matrix_world.copy()
        bpy.data.objects.remove(o)
        n = clear_tyre_bits(body, mw, r, hw, CLEAR.get((name, key), 1.1)) if body else 0
        print(f'[wheels] {name} {key}: r {r:.3f} half width {hw:.3f}, {n} body faces cleared')
    if preview:
        side_render(os.path.join(preview, f'{name}_after.png'))
    out = tmp
    bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_yup=True, export_image_format='JPEG',
                              export_jpeg_quality=90, export_extras=True, export_cameras=False, export_lights=False,
                              export_animations=False)
    with open(out, 'rb') as f, gzip.open(gz, 'wb', compresslevel=9) as g:
        shutil.copyfileobj(f, g)
    os.remove(out)
    print(f'[wheels] {name}: {tri_count()} triangles, {os.path.getsize(gz) / 1024:.0f} KB')


argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
preview = flag('--preview')
if preview:
    os.makedirs(preview, exist_ok=True)
allm = sorted(f[:-7] for f in os.listdir(DIR) if f.endswith('.glb.gz'))
names = [a for a in argv if a in allm] or allm
for nm in names:
    run(nm, preview)

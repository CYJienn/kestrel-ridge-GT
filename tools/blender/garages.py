"""The back walls of six pit garages, with everything that stands in front of them, modelled and rendered as one picture.

    python garages.py <folder for the single renders> <output.webp>        (needs `pip install bpy pillow`)
"""
import bpy, math, os, random, sys
from mathutils import Vector

TMP, OUT = sys.argv[-2], sys.argv[-1]
W, H, PX = 6.6, 3.6, (768, 420)
TEAM = [(0.45, 0.02, 0.015), (0.02, 0.09, 0.28), (0.62, 0.6, 0.55), (0.03, 0.17, 0.09), (0.6, 0.3, 0.03), (0.03, 0.033, 0.04)]
os.makedirs(TMP, exist_ok=True)


def mat(rgb, rough=0.5, metal=0.0, glow=0.0):
    m = bpy.data.materials.new('m'); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (*rgb, 1); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    if glow: b.inputs['Emission Color'].default_value = (*rgb, 1); b.inputs['Emission Strength'].default_value = glow
    return m


def box(x, y, z, w, d, h, m, bevel=0.012):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(x, y, z + h / 2)); o = bpy.context.object; o.scale = (w, d, h); bpy.ops.object.transform_apply(location=False, scale=True); o.data.materials.append(m)
    if bevel: b = o.modifiers.new('b', 'BEVEL'); b.width = min(bevel, w / 3, d / 3, h / 3); b.segments = 2
    return o


def rod(x, y, z, r, L, m, axis='Z', sides=24):
    bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=L, vertices=sides, location=(x, y, z), rotation={'X': (0, math.pi / 2, 0), 'Y': (math.pi / 2, 0, 0), 'Z': (0, 0, 0)}[axis]); o = bpy.context.object; o.data.materials.append(m); bpy.ops.object.shade_smooth(); return o


def tire(x, y, z, axis, rubber, rim, mark):
    o = rod(x, y, z, 0.345, 0.3, rubber, axis, 48); b = o.modifiers.new('b', 'BEVEL'); b.width = 0.035; b.segments = 4; d = {'X': Vector((1, 0, 0)), 'Y': Vector((0, -1, 0)), 'Z': Vector((0, 0, 1))}[axis]; p = Vector((x, y, z))
    q = p + d * 0.146; rod(*q, 0.235, 0.03, rim, axis, 32); q = p + d * 0.153; rod(*q, 0.06, 0.04, mark, axis, 16); e = Vector((0, 0, 1)) if axis != 'Z' else Vector((1, 0, 0)); s = d.cross(e)
    for k in range(10): a = k / 10 * math.tau; c = p + d * 0.165 + (e * math.cos(a) + s * math.sin(a)) * 0.14; w = rod(*c, 0.018, 0.17, mark, 'Z', 8); w.rotation_euler = (e * math.cos(a) + s * math.sin(a)).to_track_quat('Z', 'Y').to_euler()


def screen(x, z, w, h, r, dark):
    box(x, 1.44, z, w, 0.05, h, dark); n = 42
    for row in range(3):
        c = mat([(0.1, 0.9, 0.5), (0.95, 0.65, 0.1), (0.25, 0.6, 1.0)][(row + r.randrange(3)) % 3], 1, 0, 3.0); v = r.random()
        for k in range(n): v = min(1, max(0, v + r.uniform(-0.17, 0.17))); box(x - w * 0.45 + w * 0.9 * k / n, 1.41, z + h * (0.1 + 0.29 * row) + v * h * 0.2, w * 0.9 / n * 1.1, 0.002, 0.008, c, 0)


def chest(x, w, h, c, r, steel, dark):
    box(x, 1.05, 0.1, w, 0.62, h, c, 0.02); rows = max(3, int(h / 0.15))
    for k in range(rows):
        hh = h / rows; z = 0.1 + k * hh; box(x, 0.735, z + 0.008, w - 0.04, 0.012, hh - 0.016, c, 0.006); box(x, 0.722, z + hh * 0.72, w * 0.8, 0.02, 0.018, steel, 0.004)
    for e in (-1, 1): rod(x + e * w * 0.4, 0.85, 0.05, 0.05, 0.05, dark, 'X', 16)
    box(x, 1.05, 0.1 + h, w + 0.03, 0.66, 0.035, dark, 0.008)
    for k in range(r.randrange(3, 7)): q = x + r.uniform(-w * 0.42, w * 0.42); hh = r.uniform(0.05, 0.26); (rod(q, r.uniform(0.85, 1.2), 0.135 + h + hh / 2, r.uniform(0.025, 0.06), hh, mat((r.random(), r.random() * 0.5, r.random() * 0.4), 0.4)) if r.random() < 0.6 else box(q, r.uniform(0.85, 1.2), 0.135 + h, r.uniform(0.1, 0.28), 0.18, hh * 0.7, mat((r.random() * 0.4,) * 3, 0.5)))


def garage(k):
    bpy.ops.wm.read_factory_settings(use_empty=True); s = bpy.context.scene; r = random.Random(40 + k); s.render.engine = 'CYCLES'; s.cycles.device = 'CPU'; s.cycles.samples = 110; s.cycles.use_denoising = True; s.cycles.denoiser = 'OPENIMAGEDENOISE'; s.cycles.max_bounces = 6; s.render.resolution_x, s.render.resolution_y = PX; s.view_settings.view_transform = 'Standard'; s.view_settings.exposure = 0.55
    w = bpy.data.worlds.new('w'); s.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (0.5, 0.58, 0.7, 1); w.node_tree.nodes['Background'].inputs[1].default_value = 0.3
    c = bpy.data.cameras.new('c'); c.type = 'ORTHO'; c.ortho_scale = W; o = bpy.data.objects.new('c', c); s.collection.objects.link(o); s.camera = o; o.location = (0, -6, H / 2); o.rotation_euler = (math.pi / 2, 0, 0)
    team, white, dark, steel, rubber = mat(TEAM[k], 0.35), mat((0.62, 0.62, 0.6), 0.45), mat((0.018, 0.019, 0.022), 0.45), mat((0.55, 0.56, 0.58), 0.28, 0.9), mat((0.013, 0.013, 0.014), 0.75); accent = mat(TEAM[(k + 2) % 6], 0.4)
    box(0, 1.5, -0.1, W + 1, 0.06, H + 0.4, white, 0); box(0, -1, -0.1, W + 1, 5.2, 0.1, mat((0.13, 0.135, 0.14), 0.22), 0); box(0, -0.4, H, W + 1, 4, 0.06, white, 0)
    for x in range(-3, 4): box(x * 1.1, 1.466, 0, 0.022, 0.012, H, mat((0.3, 0.3, 0.3)), 0)  # wall panels
    box(0, 1.46, 2.62, W + 1, 0.014, 0.44, team, 0); box(0, 1.457, 2.55, W + 1, 0.014, 0.035, accent, 0)
    for e in (-1, 1): box(e * 1.65, 0.1, H - 0.09, 2.5, 0.16, 0.05, mat((1, 0.97, 0.9), 1, 0, 11), 0)
    spots = [('chest', 2.0), ('tires', 1.75), ('bench', 1.9)]; r.shuffle(spots); x = -W / 2 + 0.28
    for kind, width in spots:
        m = x + width / 2
        if kind == 'chest': chest(m - 0.42, 1.05, 1.05, team, r, steel, dark); chest(m + 0.55, 0.72, 1.45, accent, r, steel, dark)
        elif kind == 'tires':
            for a in (-1, 1): box(m + a * 0.8, 1.05, 0, 0.05, 0.6, 2.25, steel, 0.005)
            for row in range(3): box(m, 1.05, 0.06 + row * 0.74, 1.6, 0.06, 0.04, steel, 0.004); [tire(m - 0.4 + q * 0.8, 1.02, 0.47 + row * 0.74, 'Y', rubber, dark, r.choice([accent, steel])) for q in range(2)]
        else:
            box(m, 1.0, 0.82, 1.8, 0.7, 0.05, steel, 0.008); [box(m + a * 0.84, 1.0 + b * 0.28, 0, 0.05, 0.05, 0.82, dark, 0.005) for a in (-1, 1) for b in (-1, 1)]; box(m, 1.05, 0.22, 1.7, 0.55, 0.03, steel, 0.005); screen(m - 0.48, 1.32, 0.78, 0.46, r, dark); screen(m + 0.46, 1.32, 0.78, 0.46, r, dark); box(m - 0.35, 0.85, 0.87, 0.42, 0.28, 0.02, dark, 0.006); box(m - 0.35, 0.99, 0.87, 0.42, 0.015, 0.27, dark, 0.006)
            bpy.ops.mesh.primitive_uv_sphere_add(radius=0.135, location=(m + 0.5, 0.95, 1.0), segments=32, ring_count=16); bpy.context.object.data.materials.append(team); bpy.ops.object.shade_smooth(); box(m + 0.5, 0.83, 0.96, 0.2, 0.05, 0.085, mat((0.01, 0.01, 0.015), 0.05), 0.01)
            for q in range(3): box(m - 0.55 + q * 0.55, 1.05, 0.25, 0.42, 0.42, r.uniform(0.2, 0.42), r.choice([accent, dark, white]), 0.01)
        x += width + 0.18
    rod(W / 2 - 0.25, 1.3, 1.1, 0.075, 0.5, mat((0.6, 0.01, 0.01), 0.3)); rod(W / 2 - 0.25, 1.3, 1.38, 0.03, 0.07, dark); box(0.1, 1.44, 3.18, 0.9, 0.03, 0.24, dark)  # extinguisher, clock
    for q in range(4): rod(0.1 - 0.3 + q * 0.2, 1.42, 3.3, 0.05, 0.01, mat((1, 0.12, 0.05), 1, 0, 2.5), 'Y', 16)
    for q in range(3): bpy.ops.mesh.primitive_torus_add(major_radius=0.17, minor_radius=0.018 + 0.006 * q, location=(-W / 2 + 0.3 + 0.03 * q, 1.4, 2.1), rotation=(math.pi / 2, 0, 0)); bpy.context.object.data.materials.append([accent, rubber, team][q])
    s.render.filepath = f'{TMP}/garage-{k}.png'; bpy.ops.render.render(write_still=True)


if __name__ == '__main__':
    from PIL import Image, ImageFilter
    only = os.environ.get('ONLY'); todo = [int(q) for q in only.split(',')] if only else range(6)
    for k in todo: garage(k)
    if not only:
        sheet = Image.new('RGB', (PX[0] * 3, PX[1] * 2)); [sheet.paste(Image.open(f'{TMP}/garage-{k}.png').convert('RGB').filter(ImageFilter.MedianFilter(3)), ((k % 3) * PX[0], (k // 3) * PX[1])) for k in range(6)]; sheet.save(OUT, quality=86, method=6)

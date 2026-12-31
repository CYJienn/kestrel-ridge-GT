"""The fans in the grandstands: 16 people, each once sitting and once on their feet with their arms up, rendered as one picture.

    python fans.py <folder for the single renders> <output.webp>        (needs `pip install bpy pillow`)
"""
import bpy, math, os, random, sys
from mathutils import Vector

TMP, OUT = sys.argv[-2], sys.argv[-1]
W, H, CW, CH = 0.6, 1.8, 128, 384  # one cell in metres and in pixels
R = random.Random(11)
os.makedirs(TMP, exist_ok=True)


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = 'CYCLES'; s.cycles.device = 'CPU'; s.cycles.samples = 40; s.cycles.use_denoising = False
    s.render.film_transparent = True; s.render.resolution_x, s.render.resolution_y = CW * 2, CH * 2
    s.view_settings.view_transform = 'Standard'; s.render.image_settings.file_format = 'PNG'; s.render.image_settings.color_mode = 'RGBA'
    w = bpy.data.worlds.new('w'); s.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (1, 1, 1, 1); w.node_tree.nodes['Background'].inputs[1].default_value = 0.85
    c = bpy.data.cameras.new('c'); c.type = 'ORTHO'; c.ortho_scale = H; o = bpy.data.objects.new('c', c); s.collection.objects.link(o); s.camera = o
    o.location = (0, -5, H / 2 + 0.55); o.rotation_euler = (math.radians(84), 0, 0)
    l = bpy.data.lights.new('sun', 'SUN'); l.energy = 1.5; l.angle = 0.6; q = bpy.data.objects.new('sun', l); s.collection.objects.link(q); q.rotation_euler = (math.radians(28), math.radians(14), 0)
    return s


def mat(rgb, rough=0.85, noise=0.0):
    m = bpy.data.materials.new('m'); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (*rgb, 1); b.inputs['Roughness'].default_value = rough
    if noise:
        n, k = m.node_tree.nodes.new('ShaderNodeTexNoise'), m.node_tree.nodes.new('ShaderNodeBump'); n.inputs['Scale'].default_value = 14; k.inputs['Strength'].default_value = noise; k.inputs['Distance'].default_value = 0.03
        m.node_tree.links.new(n.outputs[0], k.inputs['Height']); m.node_tree.links.new(k.outputs[0], b.inputs['Normal'])
    return m


def blob(name, parts, material, res=0.012):
    """A soft body out of a chain of balls: [(points, radius at each point)]."""
    mb = bpy.data.metaballs.new(name); mb.resolution = mb.render_resolution = res; mb.threshold = 0.35
    for pts, rad in parts:
        P = [Vector(p) for p in pts]; rad = rad if isinstance(rad, (list, tuple)) else [rad] * len(P)
        for i in range(len(P) - 1):
            n = max(2, int((P[i + 1] - P[i]).length / (min(rad[i], rad[i + 1]) * 0.45)))
            for k in range(n + (i == len(P) - 2)):
                t = k / n; e = mb.elements.new(); e.co = P[i].lerp(P[i + 1], t); e.radius = (rad[i] + (rad[i + 1] - rad[i]) * t) * 1.45; e.stiffness = 3
    o = bpy.data.objects.new(name, mb); mb.materials.append(material); bpy.context.scene.collection.objects.link(o); return o


def ball(at, scale, material, rot=(0, 0, 0), cut=None):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=20, radius=1, location=at, rotation=rot); o = bpy.context.object; o.scale = scale; bpy.ops.object.shade_smooth(); o.data.materials.append(material)
    if cut is not None:
        import bmesh
        b = bmesh.new(); b.from_mesh(o.data); bmesh.ops.delete(b, geom=[v for v in b.verts if cut(v.co)], context='VERTS'); b.to_mesh(o.data); b.free()
    return o


SKIN = [(0.62, 0.38, 0.25), (0.45, 0.25, 0.15), (0.72, 0.48, 0.34), (0.3, 0.16, 0.09), (0.55, 0.33, 0.2)]
SHIRT = [(0.62, 0.03, 0.03), (0.75, 0.74, 0.7), (0.03, 0.09, 0.32), (0.03, 0.03, 0.035), (0.8, 0.42, 0.02), (0.02, 0.24, 0.12), (0.7, 0.12, 0.02), (0.18, 0.36, 0.6), (0.62, 0.6, 0.12), (0.35, 0.05, 0.22), (0.4, 0.4, 0.42), (0.02, 0.32, 0.36), (0.66, 0.02, 0.05), (0.85, 0.84, 0.8), (0.1, 0.1, 0.12), (0.75, 0.3, 0.32)]
HAIR = [(0.012, 0.01, 0.009), (0.03, 0.018, 0.012), (0.09, 0.045, 0.02), (0.02, 0.014, 0.01)]
LOOK = ['short', 'cap', 'long', 'short', 'scarf', 'cap', 'short', 'long', 'cap', 'scarf', 'short', 'long', 'cap', 'short', 'scarf', 'short']


def person(k, up):
    s = reset(); r = random.Random(100 + k); skin, shirt, hair, look = mat(SKIN[k * 3 % 5], 0.6), mat(SHIRT[k], 0.9, 0.5), mat(HAIR[k % 4], 0.45), LOOK[k]
    trousers, big = mat([(0.025, 0.04, 0.09), (0.02, 0.02, 0.022), (0.2, 0.16, 0.1), (0.06, 0.07, 0.09)][k % 4], 0.9, 0.35), (0.88 if up else 0.96) + 0.09 * r.random()
    lean, hip = r.uniform(-0.04, 0.04), (0.82 if up else 0.5) * big; y0 = 0.0 if up else 0.12; chest, neck = hip + 0.36 * big, hip + 0.5 * big; sh = 0.165 * big; head = Vector((lean * 1.5, y0 - 0.03, neck + 0.17 * big))
    blob('torso', [([(0, y0, hip), (lean * 0.5, y0, hip + 0.18 * big), (lean, y0, chest)], [0.13, 0.135, 0.14]), ([(-sh + lean, y0, chest + 0.055), (sh + lean, y0, chest + 0.055)], 0.075), ([(-0.085, y0 - 0.012, hip - 0.015), (0.085, y0 - 0.012, hip - 0.015)], 0.094), ([(-0.085, y0 - 0.012, hip + 0.05), (0.085, y0 - 0.012, hip + 0.05)], 0.086)], shirt)
    if up: blob('legs', [([(e * 0.085, y0, hip), (e * 0.095, y0 - 0.02, hip * 0.52), (e * 0.1, y0, 0.05)], [0.095, 0.068, 0.05]) for e in (-1, 1)], trousers)
    else: blob('legs', [([(e * 0.09, y0, hip - 0.02), (e * 0.11, y0 - 0.42, hip + 0.01), (e * 0.11, y0 - 0.4, 0.05)], [0.095, 0.075, 0.05]) for e in (-1, 1)], trousers)
    blob('neck', [([(lean, y0, neck - 0.03), (lean * 1.3, y0 - 0.02, neck + 0.08)], 0.045)], skin)
    ball(head, (0.082 * big, 0.098 * big, 0.115 * big), skin); ball(head + Vector((0, -0.1 * big, -0.012)), (0.013, 0.018, 0.02), skin)
    dark, white = mat((0.02, 0.012, 0.01), 0.4), mat((0.8, 0.78, 0.74), 0.4)
    if r.random() < 0.3: ball(head + Vector((0, -0.085 * big, 0.022)), (0.07, 0.03, 0.02), mat((0.01, 0.01, 0.012), 0.15))
    else:
        for e in (-1, 1): ball(head + Vector((e * 0.032, -0.09 * big, 0.02)), (0.011, 0.008, 0.008), dark)
    ball(head + Vector((0, -0.092 * big, -0.055)), (0.026, 0.014, 0.018 if up else 0.006), mat((0.12, 0.02, 0.02), 0.5) if up else mat((0.35, 0.12, 0.1), 0.6))
    if look == 'scarf':
        c = mat([(0.5, 0.46, 0.4), (0.05, 0.12, 0.25), (0.45, 0.12, 0.2)][k % 3], 0.9, 0.4); ball(head + Vector((0, 0.022, 0.006)), (0.1, 0.108, 0.13), c, cut=lambda v: v.y < -0.62 and abs(v.x) < 0.74 and -0.72 < v.z < 0.62); blob('veil', [([(lean, y0 - 0.02, neck + 0.07), (lean, y0 - 0.05, chest + 0.03)], [0.085, 0.135])], c)
    else:
        ball(head + Vector((0, 0.016, 0.02)), (0.09, 0.103, 0.115), hair, cut=lambda v: v.z < 0.1 - 0.75 * v.y or v.y < -0.72)
        if look == 'long': blob('hair', [([(e * 0.07 + lean, y0 + 0.04, head.z + 0.03), (e * 0.09 + lean, y0 + 0.03, chest + 0.05)], [0.05, 0.035]) for e in (-1, 1)], hair)
        if look == 'cap':
            c = mat(SHIRT[(k * 5 + 3) % 16], 0.8); ball(head + Vector((0, 0.004, 0.042)), (0.094, 0.108, 0.09), c, cut=lambda v: v.z < 0.05); ball(head + Vector((0, -0.12, 0.05)), (0.07, 0.07, 0.01), c, rot=(0.2, 0, 0))
    # Arms: hands in the lap or a phone when calm; fists, open hands, clapping or a flag when cheering
    for e in (-1, 1):
        a = Vector((e * sh * 1.12 + lean, y0, chest + 0.05)); kind = r.random()
        if up:
            if kind < 0.72: el, ha = a + Vector((e * r.uniform(0.04, 0.1), -0.05, 0.22)), a + Vector((e * r.uniform(-0.05, 0.03), -0.09, r.uniform(0.42, 0.48)))
            else: el, ha = a + Vector((e * 0.02, -0.12, -0.16)), Vector((e * 0.025 + lean, y0 - 0.3, chest + 0.09))
        else: el, ha = a + Vector((e * 0.015, -0.05, -0.25)), (Vector((e * 0.05 + lean, y0 - 0.27, chest - 0.02)) if kind < 0.35 else Vector((e * 0.07 + lean, y0 - 0.3, hip + 0.09)))
        blob(f'sleeve{e}', [([a, a.lerp(el, 0.72)], [0.062, 0.05])], shirt); blob(f'arm{e}', [([a.lerp(el, 0.6), el, ha], [0.04, 0.036, 0.028])], skin); ball(ha + (ha - el).normalized() * 0.035, (0.036, 0.03, 0.045), skin)
        if up and e > 0 and k % 5 == 2:
            bpy.ops.mesh.primitive_plane_add(size=1, location=ha + Vector((-0.07, -0.05, 0.03)), rotation=(math.pi / 2, 0, 0.1)); f = bpy.context.object; f.scale = (0.26, 0.17, 1); f.data.materials.append(mat([(0.7, 0.02, 0.03), (0.02, 0.05, 0.3), (0.8, 0.6, 0.05)][k % 3]))
        if not up and e > 0 and kind < 0.35: bpy.ops.mesh.primitive_cube_add(size=1, location=(lean, y0 - 0.31, chest + 0.02)); f = bpy.context.object; f.scale = (0.075, 0.01, 0.14); f.data.materials.append(mat((0.01, 0.01, 0.012), 0.2))
    s.render.filepath = f'{TMP}/fan-{k:02d}-{int(up)}.png'; bpy.ops.render.render(write_still=True)


if __name__ == '__main__':
    from PIL import Image
    only = os.environ.get('ONLY'); todo = [int(q) for q in only.split(',')] if only else range(16)
    for k in todo:
        for up in (False, True): person(k, up)
    if not only:
        sheet = Image.new('RGBA', (CW * 16, CH * 2))
        for k in range(16):
            for up in (0, 1): sheet.paste(Image.open(f'{TMP}/fan-{k:02d}-{up}.png').resize((CW, CH), Image.LANCZOS), (k * CW, (1 - up) * CH))
        sheet.save(OUT, quality=88, method=6, exact=True)

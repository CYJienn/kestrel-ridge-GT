"""Pictures of twigs with leaves, needles and one palm leaf, for the trees. Modelled leaf by leaf and rendered from above.

    python leaves.py <folder for the single renders> <folder for the pictures>        (needs `pip install bpy pillow`)
"""
import bpy, math, os, random, sys
from mathutils import Vector, Matrix, Euler

TMP, OUT = sys.argv[-2], sys.argv[-1]
os.makedirs(TMP, exist_ok=True)


def reset(w, h, scale):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene; s.render.engine = 'CYCLES'; s.cycles.device = 'CPU'; s.cycles.samples = 48; s.cycles.use_denoising = False
    s.render.film_transparent = True; s.render.resolution_x, s.render.resolution_y = w, h; s.view_settings.view_transform = 'Standard'; s.render.image_settings.color_mode = 'RGBA'
    q = bpy.data.worlds.new('w'); s.world = q; q.use_nodes = True; q.node_tree.nodes['Background'].inputs[0].default_value = (1, 1, 1, 1); q.node_tree.nodes['Background'].inputs[1].default_value = 0.55
    c = bpy.data.cameras.new('c'); c.type = 'ORTHO'; c.ortho_scale = scale; o = bpy.data.objects.new('c', c); s.collection.objects.link(o); s.camera = o; o.location = (0, 0, 6)
    l = bpy.data.lights.new('sun', 'SUN'); l.energy = 2.4; l.angle = 0.3; k = bpy.data.objects.new('sun', l); s.collection.objects.link(k); k.rotation_euler = (math.radians(-32), math.radians(18), 0)
    return s


def leaf_mat(rgb, rough=0.55, through=0.35):
    m = bpy.data.materials.new('leaf'); m.use_nodes = True; t = m.node_tree; b = t.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (*rgb, 1); b.inputs['Roughness'].default_value = rough
    d = t.nodes.new('ShaderNodeBsdfTranslucent'); d.inputs[0].default_value = (min(1, rgb[0] * 1.5), min(1, rgb[1] * 1.6), rgb[2] * 0.6, 1); x = t.nodes.new('ShaderNodeMixShader'); x.inputs[0].default_value = through
    t.links.new(b.outputs[0], x.inputs[1]); t.links.new(d.outputs[0], x.inputs[2]); t.links.new(x.outputs[0], t.nodes['Material Output'].inputs[0]); return m


class Pile:
    """Many small shapes in one mesh, each with its own material."""
    def __init__(self): self.v, self.f, self.m = [], [], []
    def add(self, verts, faces, M, k):
        o = len(self.v); self.v += [M @ Vector(p) for p in verts]; self.f += [[i + o for i in q] for q in faces]; self.m += [k] * len(faces)
    def stick(self, a, b, r0, r1, k, n=6):
        d = (b - a); q = d.to_track_quat('Z', 'Y').to_matrix().to_4x4(); q.translation = a; L = d.length
        self.add([(math.cos(i / n * 6.2832) * r0, math.sin(i / n * 6.2832) * r0, 0) for i in range(n)] + [(math.cos(i / n * 6.2832) * r1, math.sin(i / n * 6.2832) * r1, L) for i in range(n)], [[i, (i + 1) % n, (i + 1) % n + n, i + n] for i in range(n)], q, k)
    def build(self, mats):
        me = bpy.data.meshes.new('pile'); me.from_pydata(self.v, [], self.f); [me.materials.append(m) for m in mats]; me.polygons.foreach_set('material_index', self.m); me.polygons.foreach_set('use_smooth', [True] * len(self.m)); o = bpy.data.objects.new('pile', me); bpy.context.scene.collection.objects.link(o)


def blade(L, W, fold=0.35, droop=0.25, tip=1.0, n=7):
    """One leaf along +Y: pointed, folded a little along its rib, with a drooping tip."""
    v, f = [], []
    for i in range(n + 1):
        t = i / n; w = W * math.sin(math.pi * min(1, t ** 0.8 * 0.98 + 0.02)) ** (0.8 * tip); z = -droop * L * t * t
        v += [(-w, t * L, z + fold * w), (0, t * L, z), (w, t * L, z + fold * w)]
        if i: a = 3 * i; f += [[a - 3, a - 2, a + 1, a], [a - 2, a - 1, a + 2, a + 1]]
    return v, f


def twigs(name, colors, bark, L=0.13, W=0.042, count=58, per=15, seed=3, flowers=False, tip=1.0):
    R = random.Random(seed); reset(512, 512, 2.3); P = Pile(); n = len(colors)
    for b in range(count):
        a, far = (b + R.uniform(-0.35, 0.35)) / count * 6.28319 * 7, 0.42 + 0.56 * R.random() ** 0.6; z = R.uniform(-0.25, 0.3); start = Vector((math.cos(a), math.sin(a), 0)) * 0.05 * R.random(); start.z = z - 0.1; bend = R.uniform(-0.6, 0.6); last = start; pts = []
        for i in range(1, 9): t = i / 8; q = a + bend * t; p = Vector((math.cos(q) * far * t, math.sin(q) * far * t, z + 0.18 * math.sin(t * 2.4) - 0.1 * t)); P.stick(last, p, 0.012 * (1.15 - t), 0.012 * (1.02 - t) + 0.002, n); last = p; pts.append((p, q))
        for k in range(per):
            t = 0.12 + 0.88 * (k + R.random() * 0.6) / per; p, q = pts[min(7, int(t * 8))]; side = 1 if k % 2 else -1; turn = q - math.pi / 2 + side * R.uniform(0.4, 1.25); s = R.uniform(0.72, 1.2) * (1.08 - 0.25 * t)
            M = Matrix.Translation(p + Vector((R.uniform(-0.02, 0.02), R.uniform(-0.02, 0.02), R.uniform(-0.02, 0.03)))) @ Euler((R.uniform(-0.75, 0.45), R.uniform(-0.7, 0.7), turn)).to_matrix().to_4x4() @ Matrix.Scale(s, 4)
            if flowers and R.random() < 0.8:
                for e in range(5): v, f = blade(0.062, 0.03, 0.2, -0.25, 0.55, 5); P.add(v, f, M @ Euler((0.25, 0, e * 1.2566)).to_matrix().to_4x4(), R.randrange(n - 1))
            else: v, f = blade(L, W, tip=tip); P.add(v, f, M, n - 1 if flowers else R.randrange(n))
    P.build([leaf_mat(c) for c in colors] + [leaf_mat(bark, 0.9, 0)]); out(name)


def bough(name):
    """A branch of a conifer, from the stem at the bottom to its tip at the top."""
    R = random.Random(9); reset(512, 512, 2.0); P = Pile(); cols = [(0.022, 0.06, 0.022), (0.035, 0.085, 0.028), (0.055, 0.115, 0.035), (0.085, 0.15, 0.045)]
    def twig(a, b, r):
        d = b - a; L = d.length; P.stick(a, b, r, r * 0.4, 4); n = int(L * 190); u = d.normalized()
        for k in range(n):
            t = (k + R.random()) / n; p = a.lerp(b, t); w = R.uniform(0, 6.28); side = u.cross(Vector((math.cos(w), math.sin(w), 0.35 * math.sin(w * 1.7)))); side = side.normalized() if side.length > 0.1 else Vector((1, 0, 0)); P.stick(p, p + (u * 0.75 + side).normalized() * R.uniform(0.045, 0.075) * (1.1 - 0.35 * t), 0.0042, 0.0012, min(3, int(R.random() * 2.6 + 1.3 * t)), 3)
    stem = [Vector((0.03 * math.sin(i * 0.7), -0.98 + i * 0.196, 0.05 * math.sin(i * 0.5))) for i in range(11)]
    for i in range(10): twig(stem[i], stem[i + 1], 0.02 * (1.05 - i / 10))
    for i in range(34):
        t = i / 34; k = min(9, int(t * 10)); p = stem[k].lerp(stem[k + 1], t * 10 - k); side = 1 if i % 2 else -1; L = (0.86 * (1 - t) ** 0.75 + 0.1) * R.uniform(0.85, 1.08); a = math.radians(R.uniform(38, 56)); mid = p + Vector((side * math.sin(a) * L * 0.55, math.cos(a) * L * 0.55, R.uniform(-0.05, 0.05))); end = mid + Vector((side * math.sin(a * 0.8) * L * 0.45, math.cos(a * 0.8) * L * 0.45, -0.06)); twig(p, mid, 0.008); twig(mid, end, 0.006)
        for q in range(int(L * 7)):
            f = 0.2 + 0.7 * q / max(1, L * 7); b = p.lerp(end, f); s = 1 if q % 2 else -1; g = a * side + s * 0.75; twig(b, b + Vector((math.sin(g), math.cos(g), 0)) * L * 0.3 * (1.1 - f), 0.004)
    P.build([leaf_mat(c, 0.5, 0.15) for c in cols] + [leaf_mat((0.07, 0.045, 0.03), 0.9, 0)]); out(name)


def palm(name):
    """A palm leaf from the stem at the left to the tip at the right."""
    R = random.Random(21); reset(1024, 256, 4.0); P = Pile(); cols = [(0.05, 0.12, 0.022), (0.075, 0.165, 0.03), (0.11, 0.2, 0.045), (0.2, 0.2, 0.07)]
    rib = [Vector((-1.97 + 3.9 * i / 20, 0, 0.05 * math.sin(i / 20 * 3.1))) for i in range(21)]
    for i in range(20): P.stick(rib[i], rib[i + 1], 0.034 * (1.05 - i / 20) + 0.004, 0.034 * (1 - i / 20) + 0.004, 4)
    for i in range(150):
        t = 0.05 + 0.95 * i / 150; k = min(19, int(t * 20)); p = rib[k].lerp(rib[k + 1], t * 20 - k); side = 1 if i % 2 else -1; L = 0.6 * min(1, 0.35 + t * 3) * (1.08 - 0.62 * t) * R.uniform(0.88, 1.08); a = math.radians(58 - 34 * t + R.uniform(-5, 5)); v, f = blade(L, 0.021, 0.7, 0.16, 0.6, 6)
        P.add(v, f, Matrix.Translation(p) @ Euler((R.uniform(-0.12, 0.12), side * R.uniform(-0.1, 0.5), -math.pi / 2 + side * a)).to_matrix().to_4x4(), 3 if R.random() < 0.06 else R.randrange(3))
    P.build([leaf_mat(c, 0.42, 0.3) for c in cols] + [leaf_mat((0.2, 0.17, 0.07), 0.6, 0)]); out(name)


def out(name):
    s = bpy.context.scene; s.render.filepath = f'{TMP}/{name}.png'; bpy.ops.render.render(write_still=True)
    from PIL import Image
    import numpy as np
    im = np.asarray(Image.open(f'{TMP}/{name}.png')).astype(np.float32); a = im[..., 3:] / 255; rgb = im[..., :3] * a  # let the color run out into the empty parts, so no pale edge shows on the leaves
    fill, w = rgb.copy(), a.copy()
    for _ in range(7):
        k = 2 ** _; acc, sw = np.zeros_like(fill), np.zeros_like(w)
        for dx, dy in ((k, 0), (-k, 0), (0, k), (0, -k), (0, 0)): acc += np.roll(fill, (dy, dx), (0, 1)); sw += np.roll(w, (dy, dx), (0, 1))
        fill, w = acc / 5, sw / 5
    col = np.where(a > 0.35, im[..., :3], fill / np.maximum(w, 1e-4)); Image.fromarray(np.concatenate([col.clip(0, 255), a * 255], -1).astype(np.uint8)).save(f'{OUT}/{name}.webp', quality=86, method=6, exact=True)


todo = os.environ.get('ONLY', 'leaf,autumn,blossom,needle,palm').split(',')
if 'leaf' in todo: twigs('leaf', [(0.05, 0.115, 0.018), (0.075, 0.155, 0.025), (0.105, 0.19, 0.035), (0.15, 0.22, 0.05)], (0.07, 0.05, 0.035))
if 'autumn' in todo: twigs('autumn', [(0.42, 0.06, 0.012), (0.55, 0.15, 0.015), (0.62, 0.27, 0.025), (0.3, 0.035, 0.012), (0.5, 0.34, 0.05)], (0.06, 0.045, 0.035), L=0.125, W=0.055, seed=8, tip=0.75)
if 'blossom' in todo: twigs('blossom', [(0.8, 0.36, 0.45), (0.86, 0.5, 0.58), (0.9, 0.66, 0.7), (0.12, 0.2, 0.04)], (0.05, 0.03, 0.025), L=0.07, W=0.022, per=15, seed=13, flowers=True)
if 'needle' in todo: bough('needle')
if 'palm' in todo: palm('palm')

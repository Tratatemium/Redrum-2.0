# Builds the statue room's woodwork, ceiling, fireplace and curtains and writes
# assets-src/models/statue-room/interior.glb. Needs Blender 5. Change the shapes
# here, then run this and `pnpm optimize statue-room/interior.glb`:
#   blender -b --factory-startup --python-exit-code 1 -P statue-room.py
# Everything is in metres and in the game's own coordinates: x, y up, z. The
# walls are at x 0.07 and 8.97, and z 3.11 (with the door) and 12.05.
import bpy, math, os, tempfile
import numpy as np
from mathutils import Vector
OUTPUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../assets-src/models/statue-room/')
bpy.ops.wm.read_factory_settings(use_empty=True)
rng = np.random.default_rng(42)
X0, X1, Z0, Z1, TOP = .07, 8.97, 3.11, 12.05, 2.955
WALL = 3  # where the walls of room.glb end
CEILING, DEEP = 3.41, .085  # the beams hang this deep. src/world/statue-room.ts hangs the chandelier
DOOR = (3.97, 5.10)  # the door frame, with a little room

# --- Textures: they repeat, so the noise has to as well ---
def noise(h, w, size, stretch=1):
    fy, fx = np.fft.fftfreq(h)[:, None] * h, np.fft.fftfreq(w)[None] * w
    keep = np.exp(-((fx * stretch / size) ** 2 + (fy / size) ** 2))
    n = np.fft.ifft2(np.fft.fft2(rng.normal(size=(h, w))) * keep).real
    return (n - n.mean()) / n.std()
def smooth(lo, hi, x):
    t = np.clip((x - lo) / (hi - lo), 0, 1); return t * t * (3 - 2 * t)
def normal_map(height, metres_per_pixel):
    dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) / (2 * metres_per_pixel)
    dy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) / (2 * metres_per_pixel)
    n = np.stack([-dx, -dy, np.ones_like(dx)], -1)
    return n / np.linalg.norm(n, axis=-1, keepdims=True) * .5 + .5
def rings(h, w, across, rise, waves, wobble, knots=()):
    """Growth rings as a sawn plank shows them: arches in the middle, straight grain beside
    them. Returns where each pixel is within its ring, which ring, and how near a knot."""
    v, u = np.mgrid[:h, :w].astype(float); v /= h; u /= w
    depth = rise * (1 + .55 * np.cos(math.tau * u) + .3 * np.sin(math.tau * 2 * u + 1))
    side = 2 * np.abs((v + .5) % 1 - .5)                                         # two boards, mirrored
    phase = across * np.sqrt(side ** 2 + depth ** 2)
    phase += wobble * noise(h, w, 3, 2) + wobble * .22 * noise(h, w, 14, 5) + wobble * .05 * noise(h, w, 60, 12)
    knot = np.zeros((h, w))
    for ku, kv, size in knots:
        du, dv = (u - ku + .5) % 1 - .5, (v - kv + .5) % 1 - .5
        d = np.hypot(du * w / h * .55, dv) / size
        phase += waves * np.exp(-d * d * .35); knot = np.maximum(knot, 1 - smooth(.45, 1.0, d + .1 * noise(h, w, 24)))
    return phase % 1, np.floor(phase).astype(int), knot
def pores(h, w, size, stretch, lo, hi): return smooth(lo, hi, noise(h, w, size, stretch))

WALNUT_TILE, OAK_TILE = (1.6, .8), (2.4, .8)
def walnut_texture():
    """Panelling: dark, polished, with fine open pores."""
    h, w = 1024, 2048
    at, ring, _ = rings(h, w, 38, .2, 0, 1.25)
    late = smooth(.1, .8, at) * (1 - smooth(.8, 1, at))                          # dark at the end of each year
    tone = rng.normal(size=64)[ring % 64]
    fibre, streak, cloud = noise(h, w, 420, 30), noise(h, w, 60, 26), noise(h, w, 4, 3)
    pore = pores(h, w, 380, 22, 1.3, 2.5) * (1 - .55 * late)
    light, dark = np.array([.56, .355, .22]), np.array([.27, .15, .088])
    mix = np.clip(.36 + .22 * late + .07 * tone + .12 * fibre + .13 * streak + .11 * cloud, 0, 1)[..., None]
    color = (light + (dark - light) * mix) * (1 - .5 * pore)[..., None]
    height = fibre * .00001 - pore * .00009 - late * .00002
    rough = .40 + .05 * cloud + .22 * pore + .04 * late                          # varnish, dull in the pores
    return np.clip(color, 0, 1), normal_map(height, WALNUT_TILE[0] / w), np.clip(rough, .2, 1)
def oak_texture():
    """Beams: old, hewn by hand, dry and cracked."""
    h, w = 1024, 2048
    at, ring, knot = rings(h, w, 40, .18, 6, 1.5, ((.19, .30, .055), (.64, .72, .07), (.83, .14, .035)))
    late = smooth(.1, .8, at) * (1 - smooth(.8, 1, at))
    tone = rng.normal(size=64)[ring % 64]
    fibre, streak, cloud = noise(h, w, 380, 28), noise(h, w, 55, 26), noise(h, w, 5, 3)
    pore = pores(h, w, 330, 24, 1.1, 2.3) * (1 - .4 * late)
    # Cracks follow the grain, in some places only
    crack = (1 - smooth(.0, .035, np.abs(noise(h, w, 9, 11) + .06 * noise(h, w, 70, 9)))) * smooth(.45, 1.2, noise(h, w, 5, 3))
    hewn = noise(h, w, 11, .9)                                                   # shallow marks of the adze
    light, dark = np.array([.50, .35, .232]), np.array([.245, .158, .102])
    mix = np.clip(.32 + .24 * late + .07 * tone + .13 * fibre + .14 * streak + .13 * cloud + .55 * knot, 0, 1.15)[..., None]
    color = (light + (dark - light) * mix) * (1 - .42 * pore)[..., None] * (1 - .8 * crack)[..., None]
    height = hewn * .00055 + fibre * .00003 - pore * .00022 - late * .00012 - crack * .0035 + knot * .0008
    return np.clip(color, 0, 1), normal_map(height, OAK_TILE[0] / w), np.clip(.80 + .05 * cloud + .1 * pore, 0, 1)
def stone_texture():
    h, w = 512, 512
    fine, wide = noise(h, w, 120), noise(h, w, 5)
    # Cut blocks with narrow joints
    y, x = np.mgrid[:h, :w] / h
    row = np.floor(y * 4).astype(int); along = (x * 2 + (row % 2) * .5) % 1; col = np.floor(x * 2 + (row % 2) * .5).astype(int) % 2
    edge = np.minimum(np.minimum(along, 1 - along) / 2, np.minimum(y * 4 % 1, 1 - y * 4 % 1) / 4)
    joint = 1 - smooth(.002, .007, edge + fine * .0006)
    tone = rng.normal(size=(4, 2))[row, col]
    color = np.array([.56, .52, .47]) * (1 + .06 * fine + .05 * wide + .06 * tone)[..., None] * (1 - .55 * joint)[..., None]
    return np.clip(color, 0, 1), normal_map(fine * .0003 - joint * .004, 1 / w)
def cloth_texture():
    h, w = 256, 256
    y, x = np.mgrid[:h, :w]
    weave = np.sin(x * math.tau / 4) * .5 + np.sin(y * math.tau / 4) * .5
    color = np.array([.50, .06, .06]) * (1 + .1 * weave + .16 * noise(h, w, 10))[..., None]
    return np.clip(color, 0, 1), normal_map(weave * .0001, .4 / w)

folder = os.environ.get('TEXTURES') or tempfile.mkdtemp()  # set TEXTURES to look at them
def image(name, rgb, is_color):
    h, w, _ = rgb.shape
    im = bpy.data.images.new(name, w, h); im.colorspace_settings.name = 'sRGB' if is_color else 'Non-Color'
    im.pixels.foreach_set(np.dstack([rgb, np.ones((h, w))]).astype(np.float32).ravel()); im.update()
    im.filepath_raw = os.path.join(folder, name + '.png'); im.file_format = 'PNG'; im.save()
    return im
def material(name, textures, roughness, double=False):
    m = bpy.data.materials.new(name); m.use_nodes = True; m.use_backface_culling = not double
    n, l = m.node_tree.nodes, m.node_tree.links
    b = next(x for x in n if x.type == 'BSDF_PRINCIPLED')
    b.inputs['Roughness'].default_value = roughness; b.inputs['Metallic'].default_value = 0
    if textures:
        color, normal = (n.new('ShaderNodeTexImage') for _ in range(2))
        color.image, normal.image = image(name + '-color', textures[0], True), image(name + '-normal', textures[1], False)
        l.new(color.outputs['Color'], b.inputs['Base Color'])
        bump = n.new('ShaderNodeNormalMap'); l.new(normal.outputs['Color'], bump.inputs['Color'])
        l.new(bump.outputs['Normal'], b.inputs['Normal'])
        if len(textures) > 2:  # glTF keeps roughness in green and metalness in blue
            rough = n.new('ShaderNodeTexImage'); split = n.new('ShaderNodeSeparateColor'); g = textures[2]
            rough.image = image(name + '-roughness', np.dstack([np.ones_like(g), g, np.zeros_like(g)]), False)
            l.new(rough.outputs['Color'], split.inputs['Color']); l.new(split.outputs['Green'], b.inputs['Roughness'])
    return m

# --- Geometry, with a shade per corner for soft shadows where things meet ---
def ramp(lo, hi, x): t = min(1, max(0, (x - lo) / (hi - lo))); return t * t * (3 - 2 * t)
def room_shade(p):
    x, y, z = p
    corner = min(max(0, a) for a in (min(x - X0, X1 - x) + min(z - Z0, Z1 - z),))
    return (.5 + .5 * ramp(0, .45, y)) * (.5 + .5 * ramp(0, .7, corner)) * (.6 + .4 * ramp(0, .35, TOP - y + .1))
class Part:
    def __init__(self, name, mat, tile=(1, 1)):
        self.name, self.mat, self.tile = name, mat, tile; self.v, self.f, self.uv, self.c = [], [], [], []
    def face(self, points, uvs, shades):
        i = len(self.v); self.v += [tuple(p) for p in points]; self.f.append(tuple(range(i, i + len(points))))
        self.uv += [(s / self.tile[0], t / self.tile[1]) for s, t in uvs]
        self.c += [(s, s, s) if isinstance(s, (int, float)) else s for s in shades]
    def quad(self, o, a, b, out, shade=room_shade, cell=.6):
        """A rectangle from corner o with sides a and b, facing `out`. The grain follows the longer side."""
        o, a, b = Vector(o), Vector(a), Vector(b)
        if a.cross(b).dot(Vector(out)) < 0: a, b = b, a
        na, nb = max(1, round(a.length / cell)), max(1, round(b.length / cell)); turn = b.length > a.length
        du, dv = rng.random(2) * 3
        for i in range(na):
            for j in range(nb):
                st = [(i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)]
                pts = [o + a * (s / na) + b * (t / nb) for s, t in st]
                uvs = [(a.length * s / na, b.length * t / nb) for s, t in st]
                if turn: uvs = [(t, -s) for s, t in uvs]
                self.face(pts, [(s + du, t + dv) for s, t in uvs], [shade(p) for p in pts])
    def box(self, lo, hi, shade=room_shade, skip='', cell=.6):
        """`skip` lists sides that can't be seen, such as '-x' or '+y-y'."""
        lo, hi = Vector(lo), Vector(hi); size = hi - lo
        for k, name in enumerate('xyz'):
            a, b = Vector(), Vector(); a[(k + 1) % 3] = size[(k + 1) % 3]; b[(k + 2) % 3] = size[(k + 2) % 3]
            for sign in (-1, 1):
                if ('+' if sign > 0 else '-') + name in skip: continue
                o = lo.copy(); out = Vector(); out[k] = sign
                if sign > 0: o[k] = hi[k]
                self.quad(o, a, b, out, shade, cell)
    def build(self, smooth_=False):
        m = bpy.data.meshes.new(self.name); m.from_pydata([(x, -z, y) for x, y, z in self.v], [], self.f)
        uv = m.uv_layers.new(name='UVMap'); uv.data.foreach_set('uv', [x for p in self.uv for x in p])
        col = m.color_attributes.new('Color', 'FLOAT_COLOR', 'CORNER')
        col.data.foreach_set('color', [x for p in self.c for x in (*p, 1)[:4]])  # a shade can have its own opacity
        m.color_attributes.active_color = col; m.materials.append(self.mat); m.update()
        o = bpy.data.objects.new(self.name, m); bpy.context.scene.collection.objects.link(o)
        if smooth_:
            bpy.context.view_layer.objects.active = o; bpy.ops.object.select_all(action='DESELECT'); o.select_set(True)
            bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
            bpy.ops.mesh.remove_doubles(threshold=.0005); bpy.ops.object.mode_set(mode='OBJECT'); bpy.ops.object.shade_smooth()
        return o

def export(name, objects):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objects: o.select_set(True); o.data.calc_loop_triangles(); print(o.name, len(o.data.loop_triangles))
    bpy.ops.export_scene.gltf(filepath=OUTPUT + name, export_format='GLB', use_selection=True, export_yup=True,
                              export_animations=False, export_vertex_color='ACTIVE')

WALNUT = walnut_texture()
WOOD = material('walnut', WALNUT, .45)
OAK = material('oak', oak_texture(), .8)
def calm(color):
    """For the ceiling: a quieter grain, in a brown that is closer to the floor's."""
    mean = color.mean((0, 1)); return np.clip((mean + (color - mean) * .6) * (.82, .95, 1.1), 0, 1)
def wax(textures, dull, shine, seed):
    """Old wax, left in some places and gone in others, where the wood is pale and dry."""
    global rng
    color, normal = textures; h, w, _ = color.shape; before, rng = rng, np.random.default_rng(seed)
    left = smooth(-.2, 1.3, noise(h, w, 8, 2.5) + .4 * noise(h, w, 60, 18))
    dry = smooth(.7, 2, noise(h, w, 9, 3) + .4 * noise(h, w, 80, 16)) * (1 - left); rng = before
    return np.clip(color * (1 - .1 * left + .2 * dry)[..., None], 0, 1), normal, np.clip(dull - shine * left + .12 * dry, 0, 1)
WAXED = material('walnut-waxed', wax((calm(WALNUT[0]), WALNUT[1]), .76, .26, 31), .7)  # nobody has polished it in years
STONE = material('fireplace-stone', stone_texture(), .7)
CLOTH = material('curtain', cloth_texture(), .95, True)
BLACK = material('soot', None, 1)
EMBERS = material('embers', None, 1)
PLANK_TILE = (2.4, .8)
def plank_texture():
    """The floor's kind of wood: brown, dry and never sanded, with bold grain and a few knots."""
    h, w = 1024, 2048
    at, ring, knot = rings(h, w, 21, .3, 5, 1.5, ((.13, .22, .032), (.47, .68, .04), (.72, .36, .026), (.9, .86, .034)))
    late = smooth(.15, .8, at) * (1 - smooth(.86, 1, at)); tone = rng.normal(size=64)[ring % 64]
    fibre, streak, cloud = noise(h, w, 400, 30), noise(h, w, 48, 24), noise(h, w, 4, 2)
    pore = pores(h, w, 340, 26, 1.0, 2.2) * (1 - .4 * late)
    crack = (1 - smooth(0, .03, np.abs(noise(h, w, 8, 12) + .05 * noise(h, w, 60, 9)))) * smooth(.7, 1.4, noise(h, w, 5, 3))
    worn = smooth(.3, 1.8, noise(h, w, 9, 6) + .5 * streak)                       # where it has gone dry and pale
    light, dark, grey = np.array([.47, .36, .265]), np.array([.235, .17, .122]), np.array([.50, .43, .345])
    mix = np.clip(.38 + .36 * late + .09 * tone + .13 * fibre + .15 * streak + .1 * cloud + .7 * knot, 0, 1.2)[..., None]
    color = light + (dark - light) * mix; color = color + (grey - color) * (.34 * worn * (1 - late * .6) * (1 - knot))[..., None]
    color = color * (1 - .42 * pore)[..., None] * (1 - .75 * crack)[..., None]
    height = fibre * .00004 - pore * .0002 + late * .00022 - crack * .002 + knot * .0006
    return np.clip(color, 0, 1), normal_map(height, PLANK_TILE[0] / w)
# The ceiling's random numbers are its own, so that a change there moves nothing else
room_rng, rng = rng, np.random.default_rng(7)
PLANK = material('plank', wax(plank_texture(), .87, .22, 32), .82)
ceiling_rng, rng = rng, room_rng
wood, beams = Part('woodwork', WAXED, WALNUT_TILE), Part('beams', OAK, OAK_TILE)
stone, black, embers = Part('fireplace', STONE), Part('firebox', BLACK), Part('embers', EMBERS)

# --- Panelling, rails and skirting along the walls: like the ceiling, old planks in waxed frames ---
wall_planks, wall_rng = Part('wall-planks', PLANK, PLANK_TILE), np.random.default_rng(5)
FIRE = (6.45, 8.75)  # the chimney breast, on the west wall
HEIGHT = .8
def along(axis, at, inwards):
    """Returns box(part, from, to, y0, y1, depth) for one wall."""
    def put(s0, s1, y0, y1, d0, d1, skip='', tone=1, part=wood, tint=(.84, .84, .84)):
        a, b = sorted((at + inwards * d0, at + inwards * d1))
        back = ('-' if inwards > 0 else '+') + ('z' if axis == 'x' else 'x')
        lo, hi = ((s0, y0, a), (s1, y1, b)) if axis == 'x' else ((a, y0, s0), (b, y1, s1))
        part.box(lo, hi, lambda p: tuple(room_shade(p) * tone * c for c in tint), skip + back)
    return put
RUNS = [('x', Z0, 1, X0, DOOR[0]), ('x', Z0, 1, DOOR[1], X1), ('x', Z1, -1, X0, X1),
        ('z', X0, 1, Z0, FIRE[0]), ('z', X0, 1, FIRE[1], Z1), ('z', X1, -1, Z0, Z1)]
for axis, at, inwards, s0, s1 in RUNS:
    put = along(axis, at, inwards)
    put(s0, s1, 0, .13, 0, .045, '-y'); put(s0, s1, .13, .15, 0, .035, '-y')     # skirting
    put(s0, s1, HEIGHT - .1, HEIGHT, 0, .028, '-y+y')                            # top rail
    put(s0, s1, HEIGHT, HEIGHT + .035, 0, .06); put(s0, s1, HEIGHT - .025, HEIGHT, 0, .042, '+y')
    put(s0, s1, .15, HEIGHT - .1, 0, .01, '-y+y')                                # behind the panels
    count = max(1, round((s1 - s0) / .62)); pitch = (s1 - s0) / count
    for i in range(count + 1):
        s = s0 + i * pitch; put(max(s0, s - .05), min(s1, s + .05), .15, HEIGHT - .1, 0, .028, '-y+y', .9 + .1 * rng.random())
    for i in range(count):
        a, b = s0 + i * pitch + .1, s0 + (i + 1) * pitch - .1
        rng.random(11)  # as many as an earlier panel took, which keeps the furniture as it is
        room_rng, rng = rng, wall_rng
        put(a, b, .195, HEIGHT - .145, .01, .0115, tone=.06)                     # dark, behind the gaps
        ends = np.linspace(a, b, 4) + np.array([0, *rng.uniform(-.012, .012, 2), 0])
        for k in range(3):                                                       # planks, grain upright
            gap = rng.uniform(.0015, .0035, 2) * (k > 0, k < 2); dry = rng.random() ** 3; tone = (.84 + .14 * rng.uniform(-1, 1)) * (1 + .25 * dry)
            put(ends[k] + gap[0], ends[k + 1] - gap[1], .195, HEIGHT - .145, .0115, .0205 + .002 * rng.random(), tone=tone, part=wall_planks, tint=(1 - .1 * dry, 1, 1 + .2 * dry))
        rng = room_rng
    rng.random(18)  # as many as a rail took that was here, which keeps the furniture as it is
    put(s0, s1, CEILING - DEEP - .05, CEILING - .07, 0, .03, '+y'); put(s0, s1, CEILING - DEEP - .022, CEILING - .07, 0, .055, '+y')  # cornice, under the ceiling's edge
# Above the door
put = along('x', Z0, 1); rng.random(10); put(DOOR[0], DOOR[1], CEILING - DEEP - .05, CEILING - .07, 0, .03, '+y'); put(DOOR[0], DOOR[1], CEILING - DEEP - .022, CEILING - .07, 0, .055, '+y')

# --- Ceiling: panels of dark walnut in a grid of oak beams, around the chandelier ---
rng.random(28)  # as many as an earlier ceiling took, which keeps the furniture as it is
room_rng, rng = rng, ceiling_rng
panels = Part('ceiling', WAXED, WALNUT_TILE)
LAMP, PITCH, BEAM, EDGE = (4.524, 7.6), 1.78, .1, .09
BREAST = (X0 + .26, FIRE[0] + .2, FIRE[1] - .2)  # the chimney reaches the ceiling
def smoke(x, z):
    """Darker in the corners, and above the fire after all those years."""
    corner = min(x - X0, X1 - x) + min(z - Z0, Z1 - z)
    fire = math.exp(-((x - X0) / 1.5) ** 2 - ((z - 7.6) / 1.1) ** 2)
    return (.72 + .28 * ramp(0, 2.2, corner)) * (1 - .45 * fire)
def facing(part, pts, uvs, shades, out):
    if (pts[1] - pts[0]).cross(pts[2] - pts[1]).dot(Vector(out)) < 0: pts, uvs, shades = pts[::-1], uvs[::-1], shades[::-1]
    part.face(pts, uvs, shades)
# From the beam's lower edge to the panel: how far in, how far below the top, shade
SIDE = [(0, DEEP, 1), (0, .05, .8)]
MOULD = [(0, .05, .7), (.01, .047, 1), (.018, .036, .85), (.032, .027, .9), (.038, .026, 1), (.038, .012, .6), (.06, .01, .85),
         (.15, .01, 1), (.155, .004, .6), (.2, .014, 1)]
planks = Part('planks', PLANK, PLANK_TILE)
def stain_texture():
    """Four pale marks that water left, in a square: whitish, with an edge where it dried."""
    n = 512; y, x = np.mgrid[:n, :n] / n * 2 - 1; rows = []
    for _ in range(2):
        row = []
        for _ in range(2):
            shape = np.hypot(x * 1.1, y) + .1 * noise(n, n, 2.8) + .012 * noise(n, n, 9)
            older = np.hypot(x - .15, y + .12) + .09 * noise(n, n, 2.5) + .01 * noise(n, n, 9)
            grain = noise(n, n, 150, 22).T; inside = 1 - smooth(.68, .76, shape)
            # Each time it dried, it left a thin line at its edge
            lines = np.exp(-(np.minimum(shape - .7, 0) / .05) ** 2) * inside + .5 * np.exp(-(np.minimum(older - .42, 0) / .05) ** 2) * (1 - smooth(.42, .46, older))
            row.append(np.clip((.2 * inside + .3 * lines) * (1 + .45 * grain), 0, .75) * (1 - smooth(.85, .98, np.maximum(abs(x), abs(y)))))
        rows.append(np.hstack(row))
    alpha = np.vstack(rows); return np.dstack([np.broadcast_to([.64, .57, .46], (*alpha.shape, 3)), alpha])
def stain_material():
    m = material('water-stain', None, .9); n, l = m.node_tree.nodes, m.node_tree.links; rgba = stain_texture(); h, w, _ = rgba.shape
    im = bpy.data.images.new('water-stain', w, h, alpha=True); im.alpha_mode = 'CHANNEL_PACKED'
    im.pixels.foreach_set(rgba.astype(np.float32).ravel()); im.update()
    im.filepath_raw = os.path.join(folder, 'water-stain.png'); im.file_format = 'PNG'; im.save()
    t = n.new('ShaderNodeTexImage'); t.image = im; b = next(x for x in n if x.type == 'BSDF_PRINCIPLED')
    l.new(t.outputs['Color'], b.inputs['Base Color']); l.new(t.outputs['Alpha'], b.inputs['Alpha']); m.surface_render_method = 'BLENDED'
    return m
stains = Part('stains', stain_material())
# Which panels leaked, as column and row from the door's left: which mark, and how strongly
LEAKS = {(0, 1): (0, 1), (1, 3): (1, .8), (3, 1): (2, .7), (4, 4): (3, 1), (2, 4): (0, .6), (4, 2): (1, .6)}
def boards(x0, x1, z0, z1, tone, leak):
    """Planks that have dried out: the gaps between them are uneven, and some have gone grey."""
    up = CEILING - MOULD[-1][1]; count = 8
    panels.quad((x0, CEILING - .002, z0), (x1 - x0, 0, 0), (0, 0, z1 - z0), (0, -1, 0), lambda p: .03, 2)
    widths = 1 + .14 * rng.uniform(-1, 1, count); ends = x0 + (x1 - x0) * np.concatenate([[0], np.cumsum(widths) / widths.sum()])
    gaps = np.zeros((count + 1, 2)); gaps[1:-1] = rng.uniform(.0035, .0085, (count - 1, 1)) + rng.uniform(-.0025, .0025, (count - 1, 2))
    for i in range(count):
        dry = rng.random() ** 3; k = tone * (.72 + .13 * rng.uniform(-1, 1)) * (1 + .3 * dry)
        tint = (k * (1 - .12 * dry), k, k * (1 + .22 * dry)); sag = .005 * rng.random() ** 2; end = rng.integers(2); du, dv = rng.random(2) * 3
        def at(u, t):                                                            # across and along the plank, from 0 to 1
            a, b = (ends[i + q] + (1 - 2 * q) * (gaps[i + q][0] * (1 - t) + gaps[i + q][1] * t) / 2 for q in (0, 1))
            return Vector((a + (b - a) * u, up - sag * (t if end else 1 - t), z0 + (z1 - z0) * t))
        across = [(0, .5), (.07, 1), (.93, 1), (1, .5)]                          # edges are darker and rounded
        for (u0, s0), (u1, s1) in zip(across, across[1:]):
            for t0, t1 in ((0, .5), (.5, 1)):
                pts = [at(u0, t0), at(u1, t0), at(u1, t1), at(u0, t1)]
                facing(planks, pts, [(p.z + du, p.x + dv) for p in pts], [tuple(c * s * smoke(p.x, p.z) for c in tint) for p, s in zip(pts, (s0, s1, s1, s0))], (0, -1, 0))
        for t in (.035, .965):                                                   # cut nails, which are square
            for u in (.22, .78):
                m = at(u + rng.uniform(-.06, .06), t + rng.uniform(-.008, .008)) - Vector((0, .001, 0)); c = .0038
                planks.quad(m - Vector((c, 0, c)), (2 * c, 0, 0), (0, 0, 2 * c), (0, -1, 0), lambda p: (.1, .09, .085), 1)
        if leak:
            # The water ran further along some planks than others
            mark, strength = leak; strength *= rng.uniform(.5, 1); reach, start = rng.uniform(.75, 1), rng.uniform(-.06, .06); pts = [at(0, 0), at(1, 0), at(1, 1), at(0, 1)]
            uv = [((mark % 2 + (p.x - x0) / (x1 - x0)) / 2, (mark // 2 + .5 + start + reach * ((p.z - z0) / (z1 - z0) - .5)) / 2) for p in pts]
            facing(stains, [p - Vector((0, .002, 0)) for p in pts], uv, [(1, 1, 1, strength)] * 4, (0, -1, 0))
def coffer(x0, x1, z0, z1, tone, leak=None):
    for part, profile, strength in ((beams, SIDE, .62), (panels, MOULD, .7 * tone)):
        for side in range(4):
            du, dv = rng.random(2) * 3; way = 0
            for (d0, h0, s0), (d1, h1, s1) in zip(profile, profile[1:]):
                def corners(d, h):
                    ring = [(x0 + d, z0 + d), (x1 - d, z0 + d), (x1 - d, z1 - d), (x0 + d, z1 - d)]
                    return [Vector((x, CEILING - h, z)) for x, z in (ring[side], ring[(side + 1) % 4])]
                (a, b), (c, d) = corners(d0, h0), corners(d1, h1); wide = math.hypot(d1 - d0, h1 - h0)
                run = (b - a).normalized(); at = lambda p, w: ((p - a).dot(run) + du, way + w + dv)
                inwards = Vector(((x0 + x1) / 2, CEILING - 2, (z0 + z1) / 2)) - (a + b) / 2
                facing(part, [a, b, d, c], [at(a, 0), at(b, 0), at(d, wide), at(c, wide)],
                       [strength * s * smoke(p.x, p.z) for p, s in ((a, s0), (b, s0), (d, s1), (c, s1))], inwards)
                way += wide
    d = MOULD[-1][0]; boards(x0 + d, x1 - d, z0 + d, z1 - d, tone, leak)
def round_(part, cx, cz, profile, strength, n):
    """Turned on a lathe and hung from the ceiling: (radius, distance below the top, shade)."""
    for (r0, h0, s0), (r1, h1, s1) in zip(profile, profile[1:]):
        for i in range(n):
            t, u = math.tau * i / n, math.tau * (i + 1) / n
            p = [Vector((cx + r * math.cos(q), CEILING - h, cz + r * math.sin(q))) for r, h, q in ((r0, h0, t), (r0, h0, u), (r1, h1, u), (r1, h1, t))]
            s = [strength * k for k in (s0, s0, s1, s1)]
            if r1 == 0: p, s = p[:3], s[:3]
            middle = sum(p, Vector()) / len(p)
            out = Vector((middle.x - cx, 0, middle.z - cz)).normalized() * (h1 - h0) * (1 if r0 > r1 else -1) + Vector((0, -1, 0)) * abs(r0 - r1)
            if r0 < r1: out = Vector((middle.x - cx, 0, middle.z - cz)).normalized() * (h0 - h1) + Vector((0, -1, 0)) * (r1 - r0)
            facing(part, p, [(q.x, q.z) for q in p], s, out)
def lines(middle, lo, hi): return [lo + EDGE - BEAM / 2] + [middle + PITCH * k for k in (-1.5, -.5, .5, 1.5)] + [hi - EDGE + BEAM / 2]
xs, zs = lines(LAMP[0], X0, X1), lines(LAMP[1], Z0, Z1); B = BEAM / 2
def under(x0, x1, z0, z1): beams.quad((x0, CEILING - DEEP, z0), (x1 - x0, 0, 0), (0, 0, z1 - z0), (0, -1, 0), lambda p: .66 * smoke(p[0], p[2]), .9)
for i, x in enumerate(xs):                                                       # the undersides of the beams
    under(X0 if i == 0 else x - B, X1 if i == 5 else x + B, Z0, Z1)
for j, z in enumerate(zs):
    for i in range(5):
        x0, x1 = xs[i] + B, xs[i + 1] - B; under(x0, x1, Z0 if j == 0 else z - B, Z1 if j == 5 else z + B)
under(BREAST[0], BREAST[0] + EDGE, zs[2] + B, zs[3] - B)                         # along the chimney
for i in range(5):
    for j in range(5):
        x0 = BREAST[0] + EDGE if (i, j) == (0, 2) else xs[i] + B
        coffer(x0, xs[i + 1] - B, zs[j] + B, zs[j + 1] - B, .92 + .08 * rng.random(), LEAKS.get((i, j)))
# The rose that the chandelier hangs from
round_(panels, *LAMP, [(.2, .014, .5), (.2, .022, .9), (.193, .028, 1), (.18, .028, .9), (.174, .022, .6), (.13, .025, .9), (.11, .034, 1), (0, .034, .8)], .72, 40)
rng = room_rng

# --- Wallpaper, in one piece from the panelling to the ceiling ---
# The walls of room.glb are too low, and their picture of wallpaper is blurred. This is its
# design, redrawn: REPEAT is its size in the room, and CELL the size it was traced at.
REPEAT, CELL, STRIP, PAPER_TILE = (.36, .375), (984, 1023), .54, (2.16, 1.125)
# Strokes of (x, y, half width), from the middle of the flower. Those left of it are mirrored
FLOWER = [[(0, -242, 2), (0, -214, 24), (0, -192, 7)], [(-4, -184, 3), (-25, -166, 6), (-20, -142, 6), (-2, -128, 3)],
          [(-20, -82, 3), (-52, -82, 15), (-88, -104, 20), (-106, -140, 18), (-90, -168, 13), (-66, -160, 9), (-64, -140, 5)],
          [(0, -158, 4), (0, -138, 13), (0, -88, 17), (0, -58, 5)], [(0, -54, 7), (0, -12, 36), (0, 34, 15), (0, 64, 3)],
          [(-80, 46, 3), (-92, 18, 15), (-112, -16, 19), (-142, -46, 15), (-174, -48, 16), (-190, -20, 14), (-170, 2, 11), (-150, -10, 6)],
          [(-176, 20, 3), (-156, 48, 14), (-132, 78, 15), (-112, 90, 3)], [(-116, 104, 3), (-88, 116, 14), (-58, 126, 13), (-34, 124, 4)],
          [(0, 80, 3), (0, 132, 33), (0, 176, 2)], [(-134, -68, 3), (-122, -88, 4), (-110, -102, 3)]]
LEAF = lambda x, y, dx, dy, r: [(x, y, 2), (x + dx * .55, y + dy * .55, r), (x + dx, y + dy, 2)]
LATTICE = [[(-492, -511, 4), (0, 0, 4)], [(-492, 511, 4), (0, 0, 4)]] + [LEAF(0, 0, dx, dy, 10) for dx, dy in ((-46, 0), (0, -46), (0, 46))]
for s in (-1, 1):
    for x, y in ((-190, -208), (-310, -306)):
        LATTICE += [LEAF(x, y * -s, -52, 4 * s, 13), LEAF(x, y * -s, 48, -6 * s, 13), [(x, y * -s, 11), (x + 1, y * -s, 11)]]
SPRIGS = [LEAF(x, y, dx, dy, 9) for x, y in ((-145, 0), (0, -145), (0, 145)) for dx, dy in ((-34, 0), (34, 0), (0, -34), (0, 34))]
def strokes(x, y, lines):
    """How far each point is inside the nearest stroke."""
    best, x = np.full(x.shape, -1e3), -np.abs(x)
    for line in lines:
        if len(line) > 2:                                                        # a curve through the points
            p = np.array([line[0], *line, line[-1]], float); t = np.linspace(0, 1, 5)[:-1, None]
            line = [q for a, b, c, d in zip(p, p[1:], p[2:], p[3:]) for q in b + .5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * b - a - 3 * c + d)))] + [line[-1]]
        for (x0, y0, r0), (x1, y1, r1) in zip(line, line[1:]):
            dx, dy = x1 - x0, y1 - y0; t = np.clip(((x - x0) * dx + (y - y0) * dy) / (dx * dx + dy * dy), 0, 1)
            best = np.maximum(best, r0 + (r1 - r0) * smooth(0, 1, t) - np.hypot(x - x0 - t * dx, y - y0 - t * dy))
    return best
def paper_texture():
    """Strips of old printed paper: the ink stands out a little and has rubbed off in places."""
    h, w = 1024, 2048
    v, u = (np.mgrid[:h, :w] + .5) / np.array([h, w])[:, None, None] * np.array(PAPER_TILE[::-1])[:, None, None]
    strip = (u // STRIP).astype(int); edge = u % STRIP                               # from the strip's left edge
    slip = np.array([0, .0016, -.0011, .0008])[strip]                            # never hung quite level
    px, py = u / REPEAT[0] * CELL[0], (HEIGHT + .084 - v - slip) / REPEAT[1] * CELL[1]  # whole flowers above the panelling
    wrapped = lambda dx, dy: ((px - dx + CELL[0] / 2) % CELL[0] - CELL[0] / 2, (py - dy + CELL[1] / 2) % CELL[1] - CELL[1] / 2)
    def drawn(lines, dx, dy, soft=3.5):
        inside = np.maximum(strokes(*wrapped(dx, dy), lines), strokes(*wrapped(dx + CELL[0] / 2, dy + CELL[1] / 2), lines))
        return smooth(-soft, soft, inside), smooth(4, 15, inside)
    (flower, heart), (lattice, _), (sprigs, _) = drawn(FLOWER, 246, 0), drawn(LATTICE, 246, CELL[1] / 2), drawn(SPRIGS, 246, CELL[1] / 2)
    grain, fibre, mottle, cloud = noise(h, w, 420, .5), noise(h, w, 260, .25), noise(h, w, 40, .5), noise(h, w, 5, .5)
    rubbed = smooth(.5, 2.2, noise(h, w, 150, .5) + .8 * noise(h, w, 9, .5)); ink = 1 - .55 * rubbed
    scuff = smooth(2.1, 3.2, noise(h, w, 16, .6) + .6 * noise(h, w, 200, .5))
    ground, gold, faint = np.array([.395, .075, .035]), np.array([.66, .36, .185]), np.array([.53, .175, .105])
    color = np.broadcast_to(ground, (h, w, 3)).copy()
    for mask, tint in ((sprigs * .6, faint), (lattice * .85, faint), (flower, gold), (heart * .3, ground)):
        color += (tint - color) * (mask * ink)[..., None]
    tone = 1 + .028 * grain + .03 * fibre + .03 * mottle + .035 * cloud + np.array([.025, -.03, .01, -.015])[strip]
    color = color * tone[..., None]; color += (np.array([.50, .25, .17]) - color) * (.3 * scuff)[..., None]
    # Where strips meet, one lies over the other, and its edge is dirty and has lifted here and there
    wander = edge + .0006 * noise(h, w, 10); lifted = smooth(.4, 1.6, noise(h, w, 9))
    line = np.exp(-(np.minimum(wander, STRIP - wander) / .0013) ** 2); near = np.exp(-np.minimum(edge, STRIP - edge) / .012)
    color = color * (1 - (.34 + .3 * lifted) * line - .07 * near)[..., None]
    height = .00022 * np.maximum(flower, .6 * lattice) * ink + .00003 * grain + .00004 * fibre + .0004 * noise(h, w, 9)
    height += np.exp(-edge / .012) * (.00035 + .0009 * lifted) * smooth(0, .0015, edge)
    return np.clip(color, 0, 1), normal_map(height, PAPER_TILE[0] / w)
room_rng, rng = rng, np.random.default_rng(12)
FRONT = .003                                                                     # before the old wall
wallpaper = Part('wallpaper', material('wallpaper', paper_texture(), .92), PAPER_TILE)
def faded(length):
    """Uneven fading over a whole wall, which a repeating picture can't show."""
    grid = rng.uniform(-1, 1, (6, int(length / .6) + 3))
    def at(s, y):
        i, j = s / .6, y / .8; a, b = int(i), int(j); p, q = smooth(0, 1, i - a), smooth(0, 1, j - b)
        return (grid[b, a] * (1 - p) + grid[b, a + 1] * p) * (1 - q) + (grid[b + 1, a] * (1 - p) + grid[b + 1, a + 1] * p) * q
    return at
def paper_wall(a, b, out, parts=((0, 1, HEIGHT),)):
    a, b = Vector((a[0], 0, a[1])), Vector((b[0], 0, b[1])); length, high, fade = (b - a).length, CEILING - .07, faded((b - a).length)
    def shade(s, y):
        side, top, rail = min(s, length - s), CEILING - DEEP - y, y - HEIGHT
        k = (.5 + .5 * ramp(-.05, .75, side)) * (.62 + .38 * ramp(0, .5, top)) * (.8 + .2 * ramp(0, .16, rail)) * (.93 + .07 * fade(s, y))
        smoke = 1 - ramp(.05, .7 + .25 * fade(s, 0), top)                         # yellowed by smoke under the ceiling
        return k, k * (1 - .1 * smoke), k * (1 - .25 * smoke)
    for s0, s1, low in parts:
        across, up = np.linspace(s0 * length, s1 * length, max(2, round((s1 - s0) * length / .15) + 1)), np.linspace(low, high, max(2, round((high - low) / .15) + 1))
        for s in zip(across, across[1:]):
            for y in zip(up, up[1:]):
                c = [(s[0], y[0]), (s[1], y[0]), (s[1], y[1]), (s[0], y[1])]
                facing(wallpaper, [a + (b - a) * (p / length) + Vector((0, q, 0)) + Vector(out) * FRONT for p, q in c], c, [shade(*p) for p in c], out)
# Each from left to right, as seen from the room
paper_wall((.074, 12.05), (.074, 3.112), (1, 0, 0)); paper_wall((8.974, 3.112), (8.974, 12.05), (-1, 0, 0)); paper_wall((8.974, 12.05), (.074, 12.05), (0, 0, -1))
door = (4.024 - .074) / 8.9, (5.024 - .074) / 8.9
paper_wall((.074, 3.112), (8.974, 3.112), (0, 0, 1), ((0, door[0], 0), (*door, 2), (door[1], 1, 0)))  # to the floor, which shows beside the door frame
rng = room_rng

# --- Fireplace ---
MID = sum(FIRE) / 2; FACE = X0 + .36; OPEN = (MID - .58, MID + .58); LINTEL = .98
def soot_stain(p):
    s = (1 - ramp(.3, .95, abs(p[2] - MID))) * (1 - ramp(LINTEL, LINTEL + .5, p[1])) * ramp(.5, LINTEL, p[1])
    return room_shade(p) * (1 - .6 * s)
stone.box((X0, 0, FIRE[0]), (FACE, LINTEL, OPEN[0]), soot_stain, '-x-y+y', .2)
stone.box((X0, 0, OPEN[1]), (FACE, LINTEL, FIRE[1]), soot_stain, '-x-y+y', .2)
stone.box((X0, LINTEL, FIRE[0]), (FACE, 1.24, FIRE[1]), soot_stain, '-x+y', .2)
stone.box((X0, 1.3, FIRE[0] + .2), (FACE - .1, CEILING - .07, FIRE[1] - .2), room_shade, '-x-y+y', .4)
for z in (FIRE[0] + .1, FIRE[1] - .38):                                          # pilasters
    stone.box((FACE, 0, z), (FACE + .07, .16, z + .28), room_shade, '-x-y', .3)
    stone.box((FACE, .16, z + .03), (FACE + .045, 1.1, z + .25), room_shade, '-x-y', .3)
    stone.box((FACE, 1.1, z), (FACE + .08, 1.24, z + .28), room_shade, '-x', .3)
stone.box((FACE, 1.04, MID - .2), (FACE + .05, 1.2, MID + .2), soot_stain, '-x', .3)   # a plain plaque
stone.box((X0, 1.24, FIRE[0] - .08), (FACE + .14, 1.3, FIRE[1] + .08), lambda p: 1, '-x', .4)  # mantelpiece
stone.box((FACE - .1, 0, FIRE[0] + .05), (FACE + .5, .05, FIRE[1] - .05), lambda p: .85 * ramp(-.3, .5, p[0] - FACE) + .1, '-y', .25)
# Inside, dark towards the top. The lining stands clear of the stone behind it,
# because surfaces in the same place flicker
GAP = .006
def firebox(p): g = .05 * (1 - ramp(.1, .9, p[1])) + .012; return (g, g * .9, g * .8)
for o, a, b, out in (((X0 + .01, .05, OPEN[0]), (0, 0, 1.16), (0, 1.1, 0), (1, 0, 0)),
                     ((X0, .05, OPEN[0] + GAP), (.36, 0, 0), (0, .93, 0), (0, 0, 1)), ((X0, .05, OPEN[1] - GAP), (.36, 0, 0), (0, .93, 0), (0, 0, -1)),
                     ((X0, .05 + GAP, OPEN[0]), (.36, 0, 0), (0, 0, 1.16), (0, 1, 0)), ((X0, LINTEL - GAP, OPEN[0]), (.36, 0, 0), (0, 0, 1.16), (0, -1, 0))):
    black.quad(o, a, b, out, firebox, .2)
# Iron grate with logs, and the embers below them
iron = lambda p: (.05, .05, .055)
for i in range(9): z = MID - .34 + i * .085; black.box((.13, .17, z - .008), (.40, .186, z + .008), iron)
for x in (.14, .39):
    black.box((x - .01, .155, MID - .38), (x + .01, .17, MID + .38), iron)
    for z in (MID - .34, MID + .34): black.box((x - .01, .05, z - .01), (x + .01, .3 if x > .3 else .17, z + .01), iron)
def log(a, b, r, seed):
    a, b = Vector(a), Vector(b); axis = (b - a).normalized(); side = axis.cross(Vector((0, 1, 0))).normalized(); up = side.cross(axis)
    n, parts = 9, 7
    def at_(i, k):
        q = math.tau * (k % n) / n; rr = r * (1 + .12 * math.sin(3 * q + seed + i) + .08 * math.sin(2 * i + seed))
        return a.lerp(b, i / parts) + (side * math.cos(q) + up * math.sin(q)) * rr
    def face(pts, mid, sh):
        pts = list(pts)
        if (pts[1] - pts[0]).cross(pts[2] - pts[0]).dot(sum(pts, Vector()) / len(pts) - mid) < 0: pts = pts[::-1]
        black.face(pts, [(0, 0)] * len(pts), sh)
    for i in range(parts):
        for k in range(n):
            g = .03 + .035 * (.5 + .5 * math.sin(k * 2.1 + i * 1.3 + seed))
            face([at_(i, k), at_(i, k + 1), at_(i + 1, k + 1), at_(i + 1, k)], a.lerp(b, (i + .5) / parts), [(g, g * .8, g * .65)] * 4)
    for i in (0, parts): face([at_(i, k) for k in range(n)], a.lerp(b, .5), [(.05, .035, .025)] * n)
log((.2, .245, MID - .36), (.22, .25, MID + .3), .055, 1); log((.33, .24, MID - .28), (.31, .245, MID + .37), .05, 4)
log((.19, .33, MID - .2), (.36, .335, MID + .22), .045, 7)
for _ in range(70):
    x, z = .27 + rng.normal() * .055, MID + rng.normal() * .15; s = .012 + rng.random() * .02; h = .055 + .07 * math.exp(-((z - MID) / .2) ** 2)
    g = .25 + .75 * rng.random(); c = (g, g * g * .32, g * g * .05)
    embers.box((x - s, .05, z - s), (x + s, h + rng.random() * .03, z + s), lambda p: c, '-y')

# --- Curtains across two corners, from the floor to a pelmet ---
def curtain(name, corner, sx, sz, size=1.05):
    part = Part(name, CLOTH, (.4, .4)); n, rows = 150, 10
    def at_(i, j):
        t = i / n; a = t * math.pi / 2; y = .015 + (2.5 - .015) * j / rows; low = 1 - j / rows
        # Hangs between the two walls in a shallow bow, with pleats that widen downwards
        fold = math.sin(t * math.tau * 13 + .7 * math.sin(t * 9 + low)) * (.028 + .03 * low) + .02 * math.sin(t * 17 + low * 2)
        r = size * (.80 + .20 * abs(math.cos(2 * a))) + fold - .03
        return Vector((corner[0] + sx * (.01 + r * math.sin(a)), y, corner[1] + sz * (.01 + r * math.cos(a)))), fold, low
    for i in range(n):
        for j in range(rows):
            q = [at_(i, j), at_(i + 1, j), at_(i + 1, j + 1), at_(i, j + 1)]
            uv = [((i + a) / n * 2.2, (j + b) / rows * 2.5) for a, b in ((0, 0), (1, 0), (1, 1), (0, 1))]
            sh = [(.35 + .65 * ramp(-.05, .05, f)) * (.55 + .45 * ramp(0, .5, 1 - l)) for _, f, l in q]
            pts = [p for p, _, _ in q]; mid = Vector((corner[0], pts[0].y, corner[1]))
            if (pts[1] - pts[0]).cross(pts[3] - pts[0]).dot(pts[0] - mid) < 0: pts, uv, sh = pts[::-1], uv[::-1], sh[::-1]
            part.face(pts, uv, sh)
    # A wooden pelmet hides the top
    for i in range(14):
        a, b = (Vector((corner[0] + sx * (size + .07) * (.80 + .20 * abs(math.cos(2 * t))) * math.sin(t), 2.42,
                        corner[1] + sz * (size + .07) * (.80 + .20 * abs(math.cos(2 * t))) * math.cos(t))) for t in (i / 14 * math.pi / 2, (i + 1) / 14 * math.pi / 2))
        out = Vector((sx, 0, sz)); wood.quad(a, b - a, (0, .17, 0), out); inner = Vector((corner[0], 2.59, corner[1]))
        pts = [a + Vector((0, .17, 0)), b + Vector((0, .17, 0)), inner]
        if (pts[1] - pts[0]).cross(pts[2] - pts[0]).y < 0: pts = pts[::-1]
        wood.face(pts, [(p.x, p.z) for p in pts], [.8] * 3)
    return part
curtains = [curtain('curtain-east', (X1, Z0), -1, 1), curtain('curtain-south', (X0, Z1), 1, -1)]

export('interior.glb', [p.build() for p in (wood, wall_planks, beams, panels, planks, stains, wallpaper, stone, black, embers)] + [c.build(True) for c in curtains])

# --- Furniture, in a file of its own ---
PLAIN = material('painted', None, .75)
wood, plain, brass = Part('furniture-wood', WOOD, WALNUT_TILE), Part('furniture-small', PLAIN), Part('furniture-brass', material('brass', None, .4))
def soft(k): return lambda p: k
SPINES = [(.16, .03, .025), (.05, .07, .045), (.035, .045, .08), (.13, .08, .035), (.07, .04, .03), (.10, .095, .08)]
def tint(color, k=1):
    c = tuple(v * k for v in color); return lambda p: c

def bookcase(x0, x1, wall, out, height=2.05, depth=.31):
    """Stands against the wall at z `wall`. `out` is 1 or -1, the way it faces."""
    def put(part, a, b, y0, y1, d0, d1, shade, skip=''):
        z = sorted((wall + out * d0, wall + out * d1)); part.box((a, y0, z[0]), (b, y1, z[1]), shade, skip)
    side = lambda p: .55 + .45 * ramp(0, .5, p[1])
    for a, b in ((x0, x0 + .035), (x1 - .035, x1)): put(wood, a, b, 0, height, .06, depth, side, '-y')
    put(wood, x0, x1, 0, height, .06, .075, soft(.22)); put(wood, x0 - .03, x1 + .03, height, height + .05, .0, depth + .03, soft(1))
    put(wood, x0, x1, 0, .1, .06, depth + .01, side, '-y')
    levels = [.1, .5, .88, 1.24, 1.58, height]
    for n, (y, above) in enumerate(zip(levels, levels[1:])):
        put(wood, x0 + .035, x1 - .035, y, y + .025, .075, depth - .01, soft(.75)); x = x0 + .045
        while x < x1 - .1:
            kind = rng.random()
            if kind < .10: x += .05 + rng.random() * .16; continue              # a gap
            if kind < .15 and x < x1 - .36:                                      # a pile, lying down
                top = y + .025
                for _ in range(int(rng.integers(2, 5))):
                    t = .025 + rng.random() * .025; w = .2 + rng.random() * .05
                    put(plain, x, x + w, top, top + t, .1, depth - .04 - rng.random() * .03, tint(SPINES[rng.integers(6)], .8 + rng.random() * .4)); top += t
                x += .27; continue
            w, h = .018 + rng.random() * .035, min(above - y - .06, .2 + rng.random() * .12)
            front = depth - .045 - rng.random() * .035; c = SPINES[rng.integers(6)]; k = .7 + rng.random() * .6
            put(plain, x, x + w, y + .025, y + .025 + h, .09, front, tint(c, k))
            if rng.random() < .4: put(brass, x, x + w, y + .025 + h * .78, y + .03 + h * .8, front - .01, front + .001, tint((.3, .2, .07)))
            x += w + .002
bookcase(2.15, 3.45, Z1, -1); bookcase(1.35, 2.55, Z0, 1)

def turned(part, cx, cz, profile, shade, n=16):
    """A round shape from a list of (radius, height), with the grain of wood that was cut, not bent."""
    for (r0, y0), (r1, y1) in zip(profile, profile[1:]):
        for i in range(n):
            a, b = math.tau * i / n, math.tau * (i + 1) / n
            p = [Vector((cx + r * math.cos(t), y, cz + r * math.sin(t))) for r, y, t in ((r0, y0, a), (r1, y1, a), (r1, y1, b), (r0, y0, b))]
            if r1 < 1e-6: p = [p[0], p[1], p[3]]
            elif r0 < 1e-6: p = [p[0], p[1], p[2]]
            flat = abs(r1 - r0) > abs(y1 - y0); turn = [t * max(r0, r1) for t in ((a, b, b) if r0 < 1e-6 else (a, a, b, b))]
            part.face(p, [(q.z - cz + .8, q.x - cx + .4) if flat else (q.y + .2, s) for q, s in zip(p, turn)], [shade(q) for q in p])
# A round side table between the chair and the corner, with books and a cup
T = (8.55, 8.42)
turned(wood, *T, [(.17, .0), (.17, .03), (.05, .07), (.03, .12), (.045, .28), (.028, .4), (.05, .54), (.27, .56), (.28, .57), (.28, .59), (.272, .598), (.262, .6), (0, .6)], lambda p: .6 + .4 * ramp(0, .5, p[1]), 56)
plain.box((T[0] - .13, .6, T[1] - .17), (T[0] + .03, .635, T[1] + .05), tint(SPINES[0])); plain.box((T[0] - .11, .635, T[1] - .15), (T[0] + .03, .66, T[1] + .04), tint(SPINES[2]))
turned(plain, T[0] + .05, T[1] + .15, [(.02, .6), (.032, .62), (.038, .67), (.034, .67), (.028, .63), (0, .625)], tint((.42, .39, .33)), 14)

# On the mantelpiece: a clock that has stopped, and two candlesticks
M = 1.3; cz, cx = 6.72, .33
wood.box((cx - .07, M, cz - .17), (cx + .08, M + .04, cz + .17), soft(.9), '-y'); wood.box((cx - .055, M + .04, cz - .13), (cx + .06, M + .29, cz + .13), soft(.8), '-y')
wood.box((cx - .065, M + .29, cz - .15), (cx + .07, M + .32, cz + .15), soft(1), '')
def dial(part, r, x, color, y=M + .17):
    pts = [Vector((x, y + r * math.cos(-math.tau * i / 28), cz + r * math.sin(-math.tau * i / 28))) for i in range(28)]
    if (pts[1] - pts[0]).cross(pts[2] - pts[1]).x < 0: pts = pts[::-1]
    part.face(pts, [(0, 0)] * 28, [color] * 28)
dial(brass, .1, cx + .061, (.35, .24, .09)); dial(plain, .09, cx + .063, (.5, .46, .36))
def hand(angle, length, width, r0=-.012, color=(.01, .01, .01), x=cx + .065):
    d = Vector((0, math.cos(angle), -math.sin(angle))); s = Vector((0, d.z, -d.y)) * width; m = Vector((x, M + .17, cz))
    pts = [m + d * r0 - s, m + d * r0 + s, m + d * length + s * .5, m + d * length - s * .5]
    if (pts[1] - pts[0]).cross(pts[2] - pts[1]).x < 0: pts = pts[::-1]
    plain.face(pts, [(0, 0)] * 4, [color] * 4)
hand(math.tau * (4 + 20 / 60) / 12, .05, .005); hand(math.tau * 20 / 60, .075, .0035)
for i in range(12): hand(math.tau * i / 12, .084, .003, .072)
for z in (8.35, 8.55):
    h = .16 if z < 8.5 else .11
    turned(brass, .36, z, [(.045, M), (.045, M + .012), (.012, M + .03), (.01, M + h - .02), (.026, M + h - .01), (.026, M + h)], tint((.30, .2, .075)), 14)
    turned(plain, .36, z, [(.012, M + h), (.012, M + h + .07), (.007, M + h + .078), (0, M + h + .075)], tint((.46, .42, .33)), 10)

# Loose papers on the desk, and some that have slid to the floor
def paper(x, y, z, turn, k=1):
    c, s = math.cos(turn), math.sin(turn); at = lambda u, v: (x + u * c - v * s, y + .004 * abs(u * 9) ** 2, z + u * s + v * c)
    for u in (-.105, 0):
        plain.quad(at(u, -.148), Vector(at(u + .105, -.148)) - Vector(at(u, -.148)), Vector(at(u, .148)) - Vector(at(u, -.148)), (0, 1, 0), tint((.47, .43, .34), k), 1)
for i in range(7): paper(4.95 + rng.normal() * .1, .814 + i * .002, 11.66 + rng.normal() * .05, rng.normal() * .35, .8 + rng.random() * .25)
for x, z in ((4.25, 11.1), (3.95, 11.55), (6.3, 11.2), (5.85, 10.75), (4.5, 10.5)): paper(x, .006, z, rng.random() * 6, .55 + rng.random() * .25)
export('furniture.glb', [p.build() for p in (wood, plain, brass)])

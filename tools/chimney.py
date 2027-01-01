# Builds the token room's chimney around the hole in its slanted wall and writes
# assets-src/models/token-room/chimney.glb. Needs Blender 5. Change the shape
# here, then run this and `pnpm optimize token-room/chimney.glb`:
#   blender -b --factory-startup --python-exit-code 1 -P chimney.py
# Everything is in metres and in three numbers: u, to the right along the wall
# from the hole's left edge, y, up, and w, out of the wall into the room.
import bpy, math, os, tempfile
import numpy as np
from mathutils import Vector
OUTPUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../assets-src/models/token-room/chimney.glb')
bpy.ops.wm.read_factory_settings(use_empty=True)
rng = np.random.default_rng(237)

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

BRICK, COURSE = .225, .075          # one brick with its mortar
TILE = (BRICK * 8, COURSE * 16)     # what one repeat of the texture covers
def brick_texture():
    h, w = 1024, 1536
    y, x = np.mgrid[:h, :w].astype(float)
    x = x / w * TILE[0] + noise(h, w, 40) * .0012; y = y / h * TILE[1] + noise(h, w, 40) * .0012
    row = np.floor(y / COURSE).astype(int) % 16
    along = x / BRICK + (row % 2) * .5
    col = np.floor(along).astype(int) % 8
    tone, hue, out = rng.normal(size=(16, 8)), rng.random((16, 8)), rng.normal(size=(16, 8))
    edge = np.minimum(np.minimum(along % 1, 1 - along % 1) * BRICK, np.minimum(y / COURSE % 1, 1 - y / COURSE % 1) * COURSE)
    face = smooth(.004, .0095, edge + noise(h, w, 130) * .0009)
    fine, wide = noise(h, w, 260), noise(h, w, 9)
    red, brown = np.array([.37, .215, .16]), np.array([.26, .18, .145])
    brick = red + (brown - red) * hue[row, col][..., None]
    brick = brick * (1 + .13 * tone[row, col] + .07 * fine + .08 * wide)[..., None]
    mortar = np.array([.36, .325, .28]) * (1 + .1 * fine + .1 * wide)[..., None]
    color = mortar + (brick - mortar) * face[..., None]
    pits = smooth(1.3, 2.4, noise(h, w, 90)) * face
    color *= (1 - .45 * pits)[..., None]
    height = face * (.006 + .0012 * out[row, col]) + fine * .00022 - pits * .0025
    return np.clip(color * 1.3, 0, 1), normal_map(height, TILE[0] / w)

WOOD_TILE = (1.6, .4)
def wood_texture():
    h, w = 256, 1024
    grain, broad = noise(h, w, 75, 14), noise(h, w, 9, 5)
    cracks = smooth(1.5, 2.3, noise(h, w, 34, 11))
    color = np.array([.27, .175, .11]) * (1 + .17 * grain + .16 * broad)[..., None] * (1 - .75 * cracks)[..., None]
    return np.clip(color, 0, 1), normal_map(grain * .0004 - cracks * .004, WOOD_TILE[0] / w)

folder = tempfile.mkdtemp()
def image(name, rgb, is_color):
    h, w, _ = rgb.shape
    im = bpy.data.images.new(name, w, h); im.colorspace_settings.name = 'sRGB' if is_color else 'Non-Color'
    im.pixels.foreach_set(np.dstack([rgb, np.ones((h, w))]).astype(np.float32).ravel()); im.update()
    im.filepath_raw = os.path.join(folder, name + '.png'); im.file_format = 'PNG'; im.save()
    return im

def material(name, textures, roughness):
    m = bpy.data.materials.new(name); m.use_nodes = True; m.use_backface_culling = True
    n, l = m.node_tree.nodes, m.node_tree.links
    b = next(x for x in n if x.type == 'BSDF_PRINCIPLED')
    b.inputs['Roughness'].default_value = roughness; b.inputs['Metallic'].default_value = 0
    if textures:
        color, normal = (n.new('ShaderNodeTexImage') for _ in range(2))
        color.image, normal.image = image(name + '-color', textures[0], True), image(name + '-normal', textures[1], False)
        l.new(color.outputs['Color'], b.inputs['Base Color'])
        bump = n.new('ShaderNodeNormalMap'); l.new(normal.outputs['Color'], bump.inputs['Color'])
        l.new(bump.outputs['Normal'], b.inputs['Normal'])
    return m

# --- Geometry: flat pieces with a shade per corner, for soot ---
class Part:
    def __init__(self, name, mat, tile):
        self.name, self.mat, self.tile, self.v, self.f, self.uv, self.c = name, mat, tile, [], [], [], []
    def face(self, points, uvs, shades):
        i = len(self.v); self.v += [tuple(p) for p in points]; self.f.append(tuple(range(i, i + len(points))))
        self.uv += [(s / self.tile[0], t / self.tile[1]) for s, t in uvs]
        self.c += [(s, s, s) if isinstance(s, (int, float)) else s for s in shades]
    def panel(self, o, a, b, shade, uv=(0, 0), turn=False, cell=.14):
        """A rectangle from corner o with sides a and b. It faces a x b."""
        o, a, b = Vector(o), Vector(a), Vector(b)
        na, nb = max(1, round(a.length / cell)), max(1, round(b.length / cell))
        for i in range(na):
            for j in range(nb):
                st = [(i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)]
                pts = [o + a * (s / na) + b * (t / nb) for s, t in st]
                uvs = [(uv[0] + a.length * s / na, uv[1] + b.length * t / nb) for s, t in st]
                if turn: uvs = [(t, -s) for s, t in uvs]
                self.face(pts, uvs, [shade(p) for p in pts])
    def box(self, u, y, w, shade, uv=(0, 0), turn=False, cell=.3):
        (u0, u1), (y0, y1), (w0, w1) = u, y, w; U, Y, W = u1 - u0, y1 - y0, w1 - w0
        for o, a, b in (((u0, y0, w1), (U, 0, 0), (0, Y, 0)), ((u1, y0, w1), (0, 0, -W), (0, Y, 0)),
                        ((u0, y0, w0), (0, 0, W), (0, Y, 0)), ((u0, y1, w1), (U, 0, 0), (0, 0, -W)),
                        ((u0, y0, w0), (U, 0, 0), (0, 0, W))):
            self.panel(o, a, b, shade, uv, turn, cell)
    def build(self):
        m = bpy.data.meshes.new(self.name)
        m.from_pydata([(u, -w, y) for u, y, w in self.v], [], self.f)
        uv = m.uv_layers.new(name='UVMap'); uv.data.foreach_set('uv', [x for p in self.uv for x in p])
        col = m.color_attributes.new('Color', 'FLOAT_COLOR', 'CORNER')
        col.data.foreach_set('color', [x for p in self.c for x in (*p, 1)])
        m.color_attributes.active_color = col; m.materials.append(self.mat); m.update()
        o = bpy.data.objects.new(self.name, m); bpy.context.scene.collection.objects.link(o)
        return o

brick = Part('Chimney_Brick', material('chimney-brick', brick_texture(), .92), TILE)
wood = Part('Chimney_Wood', material('chimney-wood', wood_texture(), .8), WOOD_TILE)
soot = Part('Chimney_Soot', material('chimney-soot', None, 1), (1, 1))

LEFT, RIGHT, TOP = .02, 1.655, 1.375  # the opening
OUT, IN = .12, -.24                   # front and back of the masonry
CEILING = 3.0
def blotch(p): return .5 + .25 * math.sin(p[0] * 5.1 + p[2] * 3.7 + 1) * math.sin(p[1] * 4.3 + 2) + .25 * math.sin(p[0] * 2.3 - p[1] * 3.1 + p[2] * 4.9)
def ramp(lo, hi, x): t = min(1, max(0, (x - lo) / (hi - lo))); return t * t * (3 - 2 * t)

def outside(p):
    # Smoke has stained the bricks above the opening
    u, y, w = p; side = abs(u - .85)
    stain = (1 - ramp(.45, 1.1, side)) * (1 - ramp(TOP, TOP + .75, y)) * ramp(TOP - .5, TOP, y)
    return (1 - .55 * stain) * (.82 + .18 * blotch(p))
def inside(p):
    # Sooty at the bottom, black at the top, where the flue begins
    y = p[1]; s = 1 - .45 * ramp(.1, 1.9, y); return s * (.7 + .3 * blotch(p)) * (1 - ramp(2.0, 2.85, y))

# Outside: the chimney breast, a little narrower above the mantel
MANTEL = 1.70
for u0, u1 in ((-.32, LEFT), (RIGHT, 2.02)):
    brick.panel((u0, 0, OUT), (u1 - u0, 0, 0), (0, TOP, 0), outside, (u0, 0))
brick.panel((-.32, TOP, OUT), (2.34, 0, 0), (0, MANTEL - TOP, 0), outside, (-.32, TOP))
brick.panel((-.2, MANTEL, OUT), (2.1, 0, 0), (0, CEILING - MANTEL, 0), outside, (-.2, MANTEL))
for y0, y1, u0, u1 in ((0, MANTEL, -.32, 2.02), (MANTEL, CEILING, -.2, 1.9)):
    brick.panel((u0, y0, -.02), (0, 0, OUT + .02), (0, y1 - y0, 0), outside, (0, y0))
    brick.panel((u1, y0, OUT), (0, 0, -OUT - .02), (0, y1 - y0, 0), outside, (0, y0))
# The thickness of the wall, seen while ducking through
brick.panel((LEFT, 0, OUT), (0, 0, IN - OUT), (0, TOP, 0), inside, (0, 0))
brick.panel((RIGHT, 0, IN), (0, 0, OUT - IN), (0, TOP, 0), inside, (.1, 0))
brick.panel((LEFT, TOP, IN), (RIGHT - LEFT, 0, 0), (0, 0, OUT - IN), lambda p: .22, (0, 0))
# Bricks on end above the opening, on an iron bar
count = 25; pitch = 1.9 / count
for i in range(count):
    u0 = -.1 + i * pitch; k = int(rng.integers(8)), int(rng.integers(8)) * 2
    brick.box((u0 + .004, u0 + pitch - .004), (TOP, TOP + .215), (OUT - .01, OUT + .014 + rng.random() * .008), outside,
              (-(k[1] + 1) * COURSE + .003, k[0] * BRICK + .005), True)
soot.box((-.08, 1.78), (TOP - .014, TOP + .004), (OUT - .06, OUT + .03), lambda p: (.035, .03, .028))

# Hearth: a brick step in front, and the floor inside
brick.box((-.32, 2.02), (0, .045), (-.02, .55), lambda p: .8 - .35 * (1 - ramp(0, .5, p[2])), (0, .0))

# Inside: over the walls of the corner. These run along the room, not the chimney
C, S = .795, .607
def at(x, z): return (x - 9.32) * C + (z + 9) * S, -(x - 9.32) * S + (z + 9) * C
EAST, NORTH, BEHIND = 11.92, -9.94, -.06
def point(uw, y=0): return (uw[0], y, uw[1])
def wall(a, b, y0=0, y1=CEILING - .02, start=0):
    brick.panel(point(a, y0), (b[0] - a[0], 0, b[1] - a[1]), (0, y1 - y0, 0), inside, (start, y0))
corner = at(EAST, NORTH)
apex_x = 9.32 - (BEHIND - (NORTH + 9) * C) / S
apex = at(apex_x, NORTH)
splay_w = -.47
splay = at(EAST, -9 + (splay_w + (EAST - 9.32) * S) / C)
wall(apex, corner)                                # back
wall(corner, splay)                               # right, with the stone
wall(splay, (RIGHT, IN))                          # slants towards the opening
brick.panel((RIGHT, TOP, IN), (LEFT - RIGHT, 0, 0), (0, CEILING - .02 - TOP, 0), inside, (0, TOP))
wall((LEFT, IN), (-.3, IN)); wall((-.3, IN), (-.3, BEHIND)); wall((-.3, BEHIND), apex)
# The right side closes in course by course, up to the flue on the left
FLUE_X, SHELF, steps = 10.0, 1.95, 13
rise, run = (CEILING - .02 - SHELF) / steps, (EAST - FLUE_X) / steps
def front_z(x): return -9 + (-.1 + (x - 9.32) * S) / C
for i in range(steps):
    x1 = EAST - i * run; x0 = x1 - run; y = SHELF + i * rise
    a, b = at(x0, NORTH), at(x0, front_z(x1)); c = at(x1, NORTH)
    along, deep = (b[0] - a[0], 0, b[1] - a[1]), (c[0] - a[0], 0, c[1] - a[1])
    brick.panel(point(a, y), deep, along, lambda p: inside(p) * .8, (0, i * .15))
    brick.panel(point(a, y), along, (0, rise, 0), inside, (i % 2 * BRICK / 2, i * COURSE))
top = CEILING - .025
soot.face([point(q, top) for q in ((-1.6, 0), (2.6, 0), (2.6, -2.5), (-1.6, -2.5))][::-1], [(0, 0)] * 4, [0] * 4)
# Floor
floor = [(LEFT, 0), (RIGHT, 0), (RIGHT, IN), splay, corner, apex, (-.3, BEHIND), (-.3, IN), (LEFT, IN)]
brick.face([point(q, .045) for q in floor], floor, [.6 + .1 * math.sin(3 * a + b) for a, b in floor])

# What is left of the last fire: ash and charred logs, low enough to step over
fire = (.95, -1.0)
rings, spokes = 5, 20
def ash(r, k):
    t = r / rings; a = math.tau * k / spokes; reach = .52 * (1 + .16 * math.sin(3 * a + 1) + .08 * math.sin(7 * a))
    return (fire[0] + math.cos(a) * reach * t, .044 + .07 * (1 - t * t) * (1 + .15 * math.sin(5 * a + 9 * t)), fire[1] + math.sin(a) * reach * .75 * t)
def ash_shade(r, k): g = .13 + .02 * math.sin(k * 2.4 + r * 1.7) - .1 * r / rings; return (g, g * .96, g * .9)
for r in range(rings):
    for k in range(spokes):
        ids = [(r, k), (r, k + 1), (r + 1, k + 1), (r + 1, k)]
        if r == 0: ids.pop(1)
        soot.face([ash(*q) for q in ids], [(0, 0)] * len(ids), [ash_shade(q[0], q[1] % spokes) for q in ids])
def log(a, b, radius, seed):
    a, b = Vector(a), Vector(b); axis = (b - a).normalized(); side = axis.cross(Vector((0, 1, 0))).normalized(); up = side.cross(axis)
    n, parts = 10, 7
    def at_(i, k):
        t = i / parts; q = math.tau * k / n
        r = radius * (1 + .1 * math.sin(3 * q + seed) + .09 * math.sin(9 * t + seed + 2 * q)) * (.82 if i in (0, parts) else 1)
        return a.lerp(b, t) + (side * math.cos(q) + up * math.sin(q)) * r
    burnt = lambda i, k: .16 + .3 * ramp(.55, 1, abs(i / parts - .45) * 2) * (.6 + .4 * math.sin(k + seed))
    for i in range(parts):
        for k in range(n):
            ids = [(i, k), (i, k + 1), (i + 1, k + 1), (i + 1, k)]
            pts = [at_(p, q % n) for p, q in ids]
            normal = (pts[1] - pts[0]).cross(pts[3] - pts[0]); outward = pts[0] - a.lerp(b, i / parts)
            uvs = [(p / parts * (b - a).length, q / n * .4) for p, q in ids]; sh = [burnt(p, q % n) for p, q in ids]
            if normal.dot(outward) < 0: pts, uvs, sh = pts[::-1], uvs[::-1], sh[::-1]
            wood.face(pts, uvs, sh)
    for i, order in ((0, 1), (parts, -1)):
        pts = [at_(i, k) for k in range(n)]
        if (pts[1] - pts[0]).cross(pts[2] - pts[0]).dot(axis) * (1 if i else -1) < 0: pts = pts[::-1]
        wood.face(pts, [(0, 0)] * n, [.12] * n)
u, w = fire
log((u - .42, .115, w + .10), (u + .36, .125, w - .06), .062, 1)
log((u - .30, .11, w - .20), (u + .42, .105, w + .12), .052, 4)
log((u - .20, .20, w + .20), (u + .16, .225, w - .24), .045, 7)

# An old oak beam as mantelpiece, on two brackets
def beam(u, y, w, uv, wear=.006, chamfer=.018):
    (u0, u1), (y0, y1), (w0, w1) = u, y, w; c = chamfer
    ring = [(y0, w0), (y0, w1 - c), (y0 + c, w1), (y1 - c, w1), (y1, w1 - c), (y1, w0)]
    n = max(2, round((u1 - u0) / .13)); wobble = rng.normal(size=(n + 1, 6, 2)) * wear
    wobble[:, (0, 5), 1] = 0
    def at_(i, k): return (u0 + (u1 - u0) * i / n, ring[k][0] + wobble[i, k, 0], ring[k][1] + wobble[i, k, 1])
    around = np.cumsum([0] + [math.dist(ring[k], ring[k + 1]) for k in range(5)])
    for i in range(n):
        for k in range(5):
            ids = [(i, k), (i + 1, k), (i + 1, k + 1), (i, k + 1)]
            pts = [at_(*q) for q in ids]
            wood.face(pts, [(uv + p[0], uv + around[q[1]]) for p, q in zip(pts, ids)],
                      [.95 if k == 4 else outside((p[0], p[1] - .12, p[2])) * .9 for p in pts])
    for i, order in ((0, -1), (n, 1)):
        ids = range(6)[::order]
        pts = [at_(i, k) for k in ids]
        wood.face(pts, [(p[2], p[1]) for p in pts], [.75] * 6)
beam((-.42, 2.12), (MANTEL, MANTEL + .15), (0, .34), .1)
for u0 in (-.27, 1.83): beam((u0, u0 + .14), (MANTEL - .17, MANTEL + .005), (0, .25), .7, .003, .06)

objects = [p.build() for p in (brick, wood, soot)]
bpy.ops.object.select_all(action='DESELECT')
for o in objects: o.select_set(True); o.data.calc_loop_triangles(); print(o.name, len(o.data.loop_triangles))
bpy.ops.export_scene.gltf(filepath=OUTPUT, export_format='GLB', use_selection=True, export_yup=True,
                          export_animations=False, export_vertex_color='ACTIVE')

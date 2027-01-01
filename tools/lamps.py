# Builds the wall lamp and the chandelier, and smooths the ceiling lamp in
# assets-src/lamp-original. Writes assets-src/models/lamp-wall.glb,
# lamp-chandelier.glb and lamp-ceiling.glb. Needs Blender 5.
# Change the shape here, then run this and
# `pnpm optimize lamp-wall.glb lamp-chandelier.glb lamp-ceiling.glb`:
#   blender -b --factory-startup --python-exit-code 1 -P lamps.py
# The wall lamp is in metres: x, to the right, y, up, and z, out of the wall.
# The chandelier hangs from 0, and its first arm points to x.
# src/world/lamp.ts finds the glass by its material's name.
import bpy, bmesh, math, os
from mathutils import Vector, noise
HERE = os.path.dirname(os.path.abspath(__file__))
MODELS = os.path.join(HERE, '../assets-src/models/')
ORIGINAL = os.path.join(HERE, '../assets-src/lamp-original/lamp-ceiling.glb')

def export(name, objects):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objects: o.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.export_scene.gltf(filepath=MODELS + name, export_format='GLB', use_selection=True, export_apply=True,
                              export_yup=True, export_vertex_color='ACTIVE')
    triangles = 0
    for o in objects:
        m = o.evaluated_get(bpy.context.evaluated_depsgraph_get()).data; m.calc_loop_triangles()
        triangles += len(m.loop_triangles)
    print(name, triangles, 'triangles')

# --- The wall lamp: a bell of fluted glass that hangs from a curved brass arm ---
bpy.ops.wm.read_factory_settings(use_empty=True)
SIZE = 1.25
OUT = .118                          # from the wall to the middle of the glass

def material(name, color, metallic, roughness):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Metallic'].default_value, b.inputs['Roughness'].default_value = metallic, roughness
    return m

class Part:
    def __init__(self, name, mat): self.name, self.mat, self.v, self.f, self.c = name, mat, [], [], []; self.turn = None
    def loft(self, rings, shades, closed=True):
        """Skin between rings of equally many points, from the first to the last."""
        start, n = len(self.v), len(rings[0])
        if self.turn is not None:       # from pointing to z to an angle from x
            c, s = math.cos(self.turn), math.sin(self.turn)
            rings = [[(z * c - x * s, y, z * s + x * c) for x, y, z in ring] for ring in rings]
        for ring, k in zip(rings, shades):
            self.v += [tuple(p) for p in ring]; self.c += [k] * n
        for i in range(len(rings) - 1):
            for j in range(n if closed else n - 1):
                a, b = start + i * n, (j + 1) % n
                self.f.append((a + j, a + b, a + n + b, a + n + j))
    def build(self, tarnish=0, lift=0):
        m = bpy.data.meshes.new(self.name)
        m.from_pydata([(x * SIZE, -z * SIZE, y * SIZE + lift) for x, y, z in self.v], [], self.f)
        bm = bmesh.new(); bm.from_mesh(m)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(m); bm.free()
        col = m.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT')
        for i, (p, k) in enumerate(zip(self.v, self.c)):
            k *= 1 - tarnish * (.5 + .5 * noise.noise(Vector(p) * 55)) ** 1.5
            col.data[i].color = (k, k, k, 1)
        m.color_attributes.active_color = col; m.materials.append(self.mat)
        m.shade_smooth(); m.set_sharp_from_angle(angle=math.radians(48))
        o = bpy.data.objects.new(self.name, m); bpy.context.scene.collection.objects.link(o)
        return o

def angles(n): return [i / n * math.tau for i in range(n)]
def around_y(profile, n=40, out=OUT):
    """Turned on a lathe that stands below the arm: (radius, height) pairs."""
    return [[(r * math.cos(a), y, out + r * math.sin(a)) for a in angles(n)] for r, y in profile]

brass = Part('Lamp_Wall_Brass', material('lamp_brass', (.46, .29, .115), .55, .4))

# The plate: an oval with two steps. Its back is just inside the wall.
W, H = .047, .082
steps = [(0, -.004, .5), (0, .006, .9), (.0025, .0085, 1), (.008, .0085, .6), (.0095, .007, .4), (.012, .007, .5),
         (.0145, .0115, 1), (.019, .014, .95), (.03, .0165, .9), (W, .0175, .8)]
brass.loft([[((W - d) * math.cos(a), (H - d) * math.sin(a), z) for a in angles(56)] for d, z, _ in steps], [k for *_, k in steps])
for side in (-1, 1):                # the screws
    dome = [(.0045, .015), (.0045, .0175), (.003, .0195), (.0002, .0202)]
    brass.loft([[(r * math.cos(a), side * .052 + r * math.sin(a), z) for a in angles(14)] for r, z in dome], [.5, .9, 1, 1])
# The round boss that the arm grows out of
START = -.012
boss = [(.021, .015, .4), (.021, .019, .8), (.0175, .023, 1), (.0135, .025, .6), (.0125, .029, .8), (.0095, .034, 1), (.006, .036, .7)]
brass.loft([[(r * math.cos(a), START + r * math.sin(a), z) for a in angles(28)] for r, z, _ in boss], [k for *_, k in boss])

# The arm: out of the wall, up, over, and down into the cap
def bezier(a, b, c, d, n):
    for i in range(n):
        t = i / n; s = 1 - t
        yield tuple(s**3 * a[k] + 3 * s * s * t * b[k] + 3 * s * t * t * c[k] + t**3 * d[k] for k in (0, 1))
TOP = .062
path = [*bezier((START, .03), (START, .062), (.018, .066), (.05, .06), 16),
        *bezier((.05, .06), (.095, .0515), (.112, OUT), (TOP, OUT), 20), (TOP, OUT)]
def tube(part, path, thickness, sides=14):
    """Along a path of (y, z) points. thickness(0 to 1) is its radius."""
    rings = []
    for i, (y, z) in enumerate(path):
        (y0, z0), (y1, z1) = path[max(0, i - 1)], path[min(len(path) - 1, i + 1)]
        length = math.hypot(y1 - y0, z1 - z0); ty, tz = (y1 - y0) / length, (z1 - z0) / length
        r = thickness(i / (len(path) - 1))
        rings.append([(r * math.cos(a), y + r * math.sin(a) * tz, z - r * math.sin(a) * ty) for a in angles(sides)])
    part.loft(rings, [1] * len(rings))
tube(brass, path, lambda t: .0062 - .0016 * math.sin(t * math.pi))
# The cap that holds the glass
cap = [(.0062, .072, .5), (.0095, .0705, .9), (.0105, .067, 1), (.008, .0635, .5), (.0085, .061, .6), (.016, .056, 1), (.0245, .0475, 1),
       (.029, .038, .9), (.0295, .034, .5), (.0325, .0325, .9), (.0335, .03, 1), (.0325, .0265, .8), (.0285, .0265, .3)]
brass.loft(around_y([(r, y) for r, y, _ in cap]), [k for *_, k in cap])

FLUTES = 14
def bell(t):
    """Radius and height of the glass, from the cap (0) to the rim (1)."""
    r = .0275 + .021 * math.sin(min(1, t / .55) * math.pi / 2) + .017 * max(0, (t - .55) / .45) ** 2
    return r, .03 - .098 * t
def shade(part, out, steps, around):
    rings = []
    for i in range(steps + 1):
        t = i / steps; r, y = bell(t); ring = []
        for a in angles(around):
            wave = math.cos(a * FLUTES); grow = min(1, t * 2.2)
            ring.append(((r + .0016 * wave * grow) * math.cos(a), y - .0026 * wave * max(0, t - .7) / .3, out + (r + .0016 * wave * grow) * math.sin(a)))
        rings.append(ring)
    part.loft(rings, [1] * len(rings))
    # The bulb, seen from below
    bulb = [(.019 * math.sin(a), -.016 - .021 * math.cos(a)) for a in (math.pi * i / 10 for i in range(11))]
    part.loft(around_y([(max(r, .0002), y) for r, y in bulb], 20, out), [1] * len(bulb))
glass = Part('Lamp_Wall_Glass', material('lamp_glass', (1, 1, 1), 0, .3))
shade(glass, OUT, 20, FLUTES * 8)
export('lamp-wall.glb', [brass.build(.12), glass.build()])

# --- The chandelier: six of the wall lamp's glasses around a turned brass stem ---
bpy.ops.wm.read_factory_settings(use_empty=True)
# src/world/lamp.ts has to know these two, in metres: RING * SIZE
ARMS, RING = 6, .34
DROP = .675                         # metres from the ceiling to the top of the glass
CEILING = DROP / SIZE
brass = Part('Lamp_Chandelier_Brass', material('lamp_brass', (.46, .29, .115), .55, .4))
glass = Part('Lamp_Chandelier_Glass', material('lamp_glass', (1, 1, 1), 0, .3))

def turned(profile, n=32):
    brass.loft(around_y([(r, y) for r, y, _ in profile], n, 0), [k for *_, k in profile])
# The rose on the ceiling
turned([(.062, CEILING + .004, .4), (.062, CEILING - .006, .9), (.058, CEILING - .01, 1), (.052, CEILING - .011, .5), (.05, CEILING - .015, .8),
        (.04, CEILING - .025, 1), (.022, CEILING - .033, .9), (.014, CEILING - .036, .5), (.013, CEILING - .042, .9), (.0002, CEILING - .046, 1)])
# The stem: a vase, a ball, the hub that holds the arms, and a drop
turned([(.0002, .176, 1), (.008, .172, 1), (.009, .166, .8), (.006, .161, .5), (.007, .157, .6), (.018, .153, 1), (.019, .149, 1), (.011, .145, .5),
        (.0095, .138, .8), (.011, .125, 1), (.019, .105, 1), (.0265, .085, 1), (.028, .07, 1), (.023, .054, .9), (.0135, .042, .7), (.011, .036, .5),
        (.02, .032, .9), (.0215, .028, 1), (.013, .023, .5), (.014, .017, .6), (.031, .008, 1), (.039, -.006, 1), (.0415, -.02, 1), (.0425, -.024, .6),
        (.0425, -.038, .6), (.041, -.042, 1), (.036, -.058, 1), (.024, -.074, .9), (.013, -.082, .6), (.011, -.086, .5), (.017, -.092, 1),
        (.019, -.1, 1), (.014, -.11, 1), (.007, -.117, .6), (.0085, -.122, 1), (.007, -.129, 1), (.0002, -.137, 1)])

# The chain, whose links are turned a quarter each time
def link(middle, half, width, quarter):
    rings = []
    for a in angles(22):
        y, w = middle + half * math.sin(a), width * math.copysign(abs(math.cos(a)) ** .7, math.cos(a))
        ny, nw = math.sin(a), math.cos(a)
        ring = []
        for b in angles(8):
            along, off = .0034 * math.cos(b), .0034 * math.sin(b)
            p, q = w + nw * along, off
            ring.append((q, y + ny * along, p) if quarter else (p, y + ny * along, q))
        rings.append(ring)
    brass.loft(rings + rings[:1], [.9] * (len(rings) + 1))
top, bottom = CEILING - .04, .168
LINKS = 11
pitch = (top - bottom) / LINKS
for i in range(LINKS):
    link(bottom + pitch * (i + .5), pitch * .5 + .0045, .0115, i % 2)

arm = [*bezier((-.031, .03), (-.11, .08), (-.1, .2), (0, .245), 20), *bezier((0, .245), (.06, .272), (.135, RING), (TOP, RING), 16), (TOP, RING)]
# A scroll that springs from the arm's lowest part and curls back over it
def scroll(y, z, size, turns, n=30):
    for i in range(n + 1):
        t = i / n; a = -math.pi / 2 + t * turns * math.tau; r = size * (1 - .78 * t ** .8)
        yield y + size + r * math.sin(a), z + r * math.cos(a)
curl = list(scroll(-.0815, .145, .037, 1.35))
for i in range(ARMS):
    brass.turn = glass.turn = i / ARMS * math.tau
    tube(brass, arm, lambda t: .0068 - .002 * math.sin(t * math.pi), 10)
    tube(brass, curl, lambda t: .0048 - .0022 * t, 8)
    y, z = curl[-1]
    ball = [(.0068 * math.sin(a), .0068 * math.cos(a)) for a in (math.pi * k / 8 for k in range(9))]
    brass.loft(around_y([(max(r, .0002), y + h) for r, h in ball], 12, z), [1] * 9)
    brass.loft(around_y([(r, y) for r, y, _ in cap], 28, RING), [k for *_, k in cap])
    shade(glass, RING, 12, FLUTES * 6)
export('lamp-chandelier.glb', [brass.build(.12, -DROP), glass.build(0, -DROP)])

# --- The ceiling lamp: the same shape and textures, with rounder curves ---
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=ORIGINAL)
meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
for o in meshes:
    bpy.context.view_layer.objects.active = o
    if o.data.has_custom_normals: bpy.ops.mesh.customdata_custom_splitnormals_clear()
    bm = bmesh.new(); bm.from_mesh(o.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.join_triangles(bm, faces=bm.faces, angle_face_threshold=math.radians(25), angle_shape_threshold=math.radians(40))
    crease = bm.edges.layers.float.get('crease_edge') or bm.edges.layers.float.new('crease_edge')
    for e in bm.edges:
        sharp = len(e.link_faces) != 2 or e.calc_face_angle(0) > math.radians(38)
        e[crease] = 1 if sharp else 0
    bm.to_mesh(o.data); bm.free()
    o.data.shade_smooth(); o.data.set_sharp_from_angle(angle=math.radians(50))
    s = o.modifiers.new('Round', 'SUBSURF'); s.levels = s.render_levels = 1
    print(o.name, [m.name for m in o.data.materials], len(o.data.polygons))
bpy.ops.object.select_all(action='SELECT')
export('lamp-ceiling.glb', meshes)

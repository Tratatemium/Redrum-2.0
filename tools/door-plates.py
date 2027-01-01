# Builds the brass plates on the corridor's doors and writes
# assets-src/models/corridor/door-plates.glb, with one node per plate. Needs
# Blender 5. Change them here, then run this and
# `pnpm optimize corridor/door-plates.glb`:
#   blender -b --factory-startup --python-exit-code 1 -P door-plates.py
# In metres: x, to the right, y, up, and z, out of the door.
import bpy, math, os
from mathutils import Vector, noise
OUTPUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../assets-src/models/corridor/door-plates.glb')
bpy.ops.wm.read_factory_settings(use_empty=True)

def material(name, color, metallic, roughness):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Metallic'].default_value, b.inputs['Roughness'].default_value = metallic, roughness
    return m
BRASS = material('plate_brass', (.74, .5, .215), .45, .36)  # paler than the lamps, to be read in the dark
BLACK = material('plate_black', (.012, .010, .008), 0, .5)
RED = material('plate_red', (.16, .008, .006), 0, .45)

# Letters are strokes: points with a width at each. They are 1 high.
def line(*points, w): return [(x, y, w) for x, y in points]
def curve(a, b, c, d, w0, w1, n=18):
    out = []
    for i in range(n + 1):
        t = i / n; s = 1 - t
        x, y = (s**3 * a[k] + 3 * s * s * t * b[k] + 3 * s * t * t * c[k] + t**3 * d[k] for k in (0, 1))
        out.append((x, y, w0 + (w1 - w0) * t))
    return out
def ring(x, y, rx, ry, thin, thick, n=40):
    return [(x + rx * math.cos(a), y + ry * math.sin(a), thin + (thick - thin) * abs(math.cos(a)))
            for a in (i / n * math.tau for i in range(n + 1))]
def serif(x0, x1, y): return line((x0, y), (x1, y), w=.06)
GLYPHS = {
    '1': (.5, [line((.26, 0), (.26, 1), w=.17), line((.03, .78), (.24, .95), w=.07), serif(.02, .5, .03)]),
    '4': (.7, [line((.47, 0), (.47, 1), w=.16), line((.44, .97), (.04, .31), w=.07), line((0, .3), (.7, .3), w=.08), serif(.28, .66, .03)]),
    '6': (.64, [ring(.32, .31, .23, .275, .07, .16), curve((.09, .31), (.08, .7), (.26, .93), (.57, .965), .16, .06)]),
    '7': (.62, [line((.02, .95), (.61, .95), w=.1), line((.05, 1), (.05, .76), w=.06), curve((.575, .95), (.4, .62), (.27, .42), (.25, 0), .07, .18)]),
    'E': (.66, [line((.17, 0), (.17, 1), w=.16), line((.01, .965), (.62, .965), w=.07), line((.01, .035), (.64, .035), w=.07),
                line((.17, .51), (.46, .51), w=.06), line((.6, 1), (.6, .76), w=.05), line((.62, 0), (.62, .26), w=.05), line((.46, .4), (.46, .62), w=.05)]),
    'X': (.78, [line((.14, 1), (.64, 0), w=.18), line((.64, 1), (.13, 0), w=.07),
                serif(0, .3, .97), serif(.5, .78, .97), serif(0, .28, .03), serif(.48, .78, .03)]),
    'I': (.4, [line((.2, 0), (.2, 1), w=.16), serif(.02, .38, .97), serif(.02, .38, .03)]),
    'T': (.68, [line((.34, 0), (.34, 1), w=.16), line((.01, .96), (.67, .96), w=.08),
                line((.035, 1), (.035, .74), w=.055), line((.645, 1), (.645, .74), w=.055), serif(.17, .51, .03)]),
}
GAP = .12
SIZE = .85

def mesh(name, mat, v, f, tarnish, shades=(), ring=1):
    m = bpy.data.meshes.new(name)
    m.from_pydata([(x * SIZE, -z, y * SIZE) for x, y, z in v], [], f)
    col = m.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT')
    for i, p in enumerate(v):
        k = 1 - tarnish * (.5 + .5 * noise.noise(Vector(p) * 38 + Vector((len(name), 7, 3)))) ** 1.4
        if i // ring < len(shades): k *= shades[i // ring]
        col.data[i].color = (k, k, k, 1)
    m.color_attributes.active_color = col; m.materials.append(mat)
    m.shade_smooth(); m.set_sharp_from_angle(angle=math.radians(24))
    o = bpy.data.objects.new(name, m); bpy.context.scene.collection.objects.link(o)
    return o

def write(text, height, z):
    v, f = [], []
    x = -(sum(GLYPHS[c][0] for c in text) + GAP * (len(text) - 1)) / 2
    for c in text:
        width, strokes = GLYPHS[c]
        for s in strokes:
            start = len(v)
            for i, (px, py, w) in enumerate(s):
                (ax, ay, _), (bx, by, _) = s[max(0, i - 1)], s[min(len(s) - 1, i + 1)]
                if c == '6' and len(s) == 41 and i in (0, 40): ax, ay, bx, by = 0, 0, 0, 1  # where the ring closes
                d = math.hypot(bx - ax, by - ay); nx, ny = -(by - ay) / d * w / 2, (bx - ax) / d * w / 2
                for k in (-1, 1):
                    v.append(((x + px + k * nx) * height, (min(1, max(0, py + k * ny)) - .5) * height, z))
            f += [(start + 2 * i, start + 2 * i + 2, start + 2 * i + 3, start + 2 * i + 1) for i in range(len(s) - 1)]
        x += width + GAP
    return v, f

def plate(name, text, a, b, squareness, height, ink):
    """Half as wide as a, half as high as b. Squareness 2 is an oval."""
    n = 72; v, f = [], []
    def outline(w, h, z):
        p = 2 / squareness
        for i in range(n):
            c, s = math.cos(i / n * math.tau), math.sin(i / n * math.tau)
            v.append((w * math.copysign(abs(c) ** p, c), h * math.copysign(abs(s) ** p, s), z))
    def skin(start, count, m=n):
        for i in range(count - 1):
            for j in range(m):
                k = (j + 1) % m; f.append((start + i * m + j, start + i * m + k, start + (i + 1) * m + k, start + (i + 1) * m + j))
    FACE = .0042
    rim = [(0, -.002), (0, .003), (.0015, .0048), (.0042, .0048), (.0054, .0034), (.0072, .0034), (.0084, FACE)]
    GROOVES = [.3, .7, 1, .95, .4, .3, .8]  # dirt, from src/world/brass.ts, collects where it is low
    for d, z in rim: outline(a - d, b - d, z)
    inner = [.85, .7, .55, .4, .25, .1, .001]
    for s in inner: outline((a - .0084) * s, (b - .0084) * s, FACE)
    skin(0, len(rim) + len(inner))
    for side in (-1, 1):            # the screws
        start = len(v); m = 14; dome = [(.0042, FACE), (.0042, .0054), (.003, .0066), (.0001, .007)]
        for r, z in dome: v.extend((side * (a - .0165) + r * math.cos(t), r * math.sin(t), z) for t in (j / m * math.tau for j in range(m)))
        skin(start, len(dome), m)
    brass = mesh(name + '-brass', BRASS, v, f, .15, [*GROOVES, *[1] * len(inner)], n)
    letters = mesh(name + '-letters', ink, *write(text, height, FACE + .0009), 0)
    top = bpy.data.objects.new(name, None); bpy.context.scene.collection.objects.link(top)
    brass.parent = letters.parent = top

plate('plate-416', '416', .1, .058, 2, .06, BLACK)
plate('plate-417', '417', .1, .058, 2, .06, BLACK)
plate('plate-exit', 'EXIT', .122, .05, 5, .054, RED)
bpy.ops.export_scene.gltf(filepath=OUTPUT, export_format='GLB', export_yup=True, export_vertex_color='ACTIVE')

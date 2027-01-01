# Builds the console table and the framed photos on the corridor's long wall, and
# writes assets-src/models/corridor/furniture.glb. Needs Blender 5. Change the
# shapes here, then run this and `pnpm optimize corridor/furniture.glb`:
#   blender -b --factory-startup --python-exit-code 1 -P corridor-furniture.py
# The model holds the whole arrangement three times, once for each look, in the
# hotel's own metres: x along the wall, y up, and z out of the wall.
# src/world/furniture.ts finds the surfaces by the names of their materials. In the
# wood, the texture coordinates are metres of wood, and red is the shape: edges are
# 1, flat parts .5 and creases 0.
import bpy, bmesh, math, os, random
from mathutils import Matrix, Vector
HERE = os.path.dirname(os.path.abspath(__file__))
OUTPUT = os.path.join(HERE, '../assets-src/models/corridor/furniture.glb')
bpy.ops.wm.read_factory_settings(use_empty=True)
WOOD_LENGTH, WOOD_WIDTH = 3, .17    # as in woodwork.ts
TURN = math.radians

def material(name, color, metallic=0, roughness=.5, double=False):
    m = bpy.data.materials.new(name); m.use_nodes = True; m.use_backface_culling = not double
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Metallic'].default_value, b.inputs['Roughness'].default_value = metallic, roughness
    return m
MATERIALS = {
    'wood': material('wood', (.2, .1, .05)),
    'brass': material('furniture_brass', (.46, .29, .115), .55, .4),
    'photos': material('photos', (1, 1, 1), 0, .35),
    'china': material('china', (1, 1, 1), 0, .3, True),
    'plant': material('plant', (1, 1, 1), 0, .8, True),
    'shadow': material('shadow', (0, 0, 0), 0, 1, True),
}

class Part:
    def __init__(self, look, kind): self.name, self.kind, self.v, self.f, self.uv, self.c = f'{look}-{kind}', kind, [], [], [], []
    def face(self, points, colors, uvs=None, out=None):
        """One polygon. `out` is a direction that it has to face."""
        points = [Vector(p) for p in points]; uvs = uvs or [(0, 0)] * len(points)
        if out is not None:
            n = sum(((points[i] - points[0]).cross(points[i + 1] - points[0]) for i in range(1, len(points) - 1)), Vector())
            if n.dot(Vector(out)) < 0: points, colors, uvs = points[::-1], colors[::-1], uvs[::-1]
        self.f.append(tuple(range(len(self.v), len(self.v) + len(points))))
        self.v += points; self.c += colors; self.uv += uvs
    def grid(self, rows, colors, closed=False, out=None):
        """Skin between rows of equally many points."""
        n = len(rows[0])
        for i in range(len(rows) - 1):
            for j in range(n if closed else n - 1):
                k = (j + 1) % n
                self.face([rows[i][j], rows[i][k], rows[i + 1][k], rows[i + 1][j]],
                          [colors[i][j], colors[i][k], colors[i + 1][k], colors[i + 1][j]], None, out and out(i, j))
    def build(self, parent):
        if not self.f: return
        m = bpy.data.meshes.new(self.name); m.from_pydata([(p.x, -p.z, p.y) for p in self.v], [], self.f)
        uv = m.uv_layers.new(name='UVMap'); col = m.color_attributes.new('Color', 'FLOAT_COLOR', 'CORNER')
        for loop in m.loops:
            uv.data[loop.index].uv = self.uv[loop.vertex_index]
            c = self.c[loop.vertex_index]; col.data[loop.index].color = c if len(c) == 4 else (*c, 1)
        bm = bmesh.new(); bm.from_mesh(m); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=2e-5); bm.to_mesh(m); bm.free()
        m.color_attributes.active_color = m.color_attributes[0]; m.materials.append(MATERIALS[self.kind])
        m.shade_smooth(); m.set_sharp_from_angle(angle=TURN(38))
        o = bpy.data.objects.new(self.name, m); bpy.context.scene.collection.objects.link(o); o.parent = parent

def at(x=0, y=0, z=0, rx=0, ry=0, rz=0):
    return Matrix.Translation((x, y, z)) @ Matrix.Rotation(TURN(ry), 4, 'Y') @ Matrix.Rotation(TURN(rx), 4, 'X') @ Matrix.Rotation(TURN(rz), 4, 'Z')
def grey(k): return (k, k, k)

# --- Wood ---
boards = 0
def board(part, m, lo, hi, along, bevel=.004, taper=1, crease=lambda p: 0):
    """A piece of wood with worn edges. `along` is the axis of its grain. Its bottom is `taper` times as wide."""
    global boards; boards += 1
    lo, hi = Vector(lo), Vector(hi); mid = (lo + hi) / 2; shift = boards * .381
    def put(p):
        k = taper + (1 - taper) * (p.y - lo.y) / (hi.y - lo.y)
        return m @ Vector((mid.x + (p.x - mid.x) * k, p.y, mid.z + (p.z - mid.z) * k))
    def add(points, shapes, out):
        uvs = []
        for p in points:
            side = [k for k in range(3) if k != along]; main = max(side, key=lambda k: 1 - abs(out[k]))
            other = next(k for k in side if k != main)
            across = p[main] + .37 * p[other] + shift
            uvs.append((p[along] / WOOD_LENGTH + shift * 1.7, across / WOOD_WIDTH))
        colors = [grey(min(1, max(0, .5 + .5 * (s - crease(p))))) for p, s in zip(points, shapes)]
        part.face([put(p) for p in points], colors, uvs, m.to_3x3() @ Vector(out))
    for axis in range(3):
        a, b = (axis + 1) % 3, (axis + 2) % 3
        for sign in (-1, 1):
            out = [0, 0, 0]; out[axis] = sign; level = hi[axis] if sign > 0 else lo[axis]
            def p(u, v):
                q = Vector(); q[axis], q[a], q[b] = level, u, v; return q
            def cuts(k):   # the edge, where the wear ends, and the middle
                start, end = lo[k] + bevel, hi[k] - bevel; soft = min(.014, (end - start) * .3)
                return [start, start + soft, end - soft, end]
            us, vs = cuts(a), cuts(b)
            for i in range(3):
                for j in range(3):
                    corner = [(i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)]
                    add([p(us[x], vs[y]) for x, y in corner], [.55 if x in (0, 3) or y in (0, 3) else 0 for x, y in corner], out)
            for other in (-1, 1):   # the bevel to the next axis
                edge = hi[a] if other > 0 else lo[a]; slant = list(out); slant[a] = other
                def q(x, y, z): r = Vector(); r[axis], r[a], r[b] = x, y, z; return r
                v0, v1 = lo[b] + bevel, hi[b] - bevel
                add([q(level, edge - other * bevel, v0), q(level, edge - other * bevel, v1), q(level - sign * bevel, edge, v1), q(level - sign * bevel, edge, v0)], [1] * 4, slant)
    for sx in (-1, 1):
        for sy in (-1, 1):
            for sz in (-1, 1):
                s = (sx, sy, sz); c = [hi[k] if s[k] > 0 else lo[k] for k in range(3)]
                add([Vector([c[k] - (0 if k == axis else s[k] * bevel) for k in range(3)]) for axis in range(3)], [1] * 3, s)

# --- Turned and blown things ---
def lathe(part, m, profile, n, color, lo=lambda a: 0, hi=lambda a: 1, span=(0, 1), rows=None):
    """Around y. The profile is (radius, height); `lo` and `hi` cut it off at each angle, from 0 to 1."""
    steps = rows or len(profile) - 1
    def point(t, a):
        t *= len(profile) - 1; i = min(int(t), len(profile) - 2); f = t - i
        (r0, y0), (r1, y1) = profile[i], profile[i + 1]; r = r0 + (r1 - r0) * f
        return m @ Vector((r * math.cos(a), y0 + (y1 - y0) * f, r * math.sin(a)))
    angles = [(span[0] + (span[1] - span[0]) * j / n) * math.tau for j in range(n + 1)]
    grid, colors = [], []
    for i in range(steps + 1):
        ts = [lo(a) + (hi(a) - lo(a)) * i / steps for a in angles]
        grid.append([point(t, a) for t, a in zip(ts, angles)]); colors.append([color(t) for t in ts])
    part.grid(grid, colors)
def tube(part, m, path, radius, color, sides=6):
    path = [Vector(p) for p in path]; rows = []
    for i, p in enumerate(path):
        d = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
        u = d.cross(Vector((.3, .1, 1))).normalized(); w = d.cross(u); r = radius(i / (len(path) - 1))
        rows.append([m @ (p + u * r * math.cos(a) + w * r * math.sin(a)) for a in (k / sides * math.tau for k in range(sides))])
    part.grid(rows, [[color] * sides for _ in rows], True)
def curve(a, b, c, n=8):
    a, b, c = Vector(a), Vector(b), Vector(c)
    return [a * (1 - t) ** 2 + b * 2 * t * (1 - t) + c * t * t for t in (i / n for i in range(n + 1))]

VASE = [(.0005, .003), (.034, .003), (.036, .0), (.04, .004), (.036, .011), (.04, .02), (.056, .05), (.066, .085), (.066, .115), (.054, .15), (.035, .18),
        (.027, .2), (.027, .215), (.034, .232), (.041, .24), (.0395, .241), (.031, .23), (.024, .213), (.024, .2), (.03, .182)]
def glaze(t, tone=(1, .9, .7)):
    """Old ivory china with a dark red band, dirty in the hollows."""
    s = t * (len(VASE) - 1)
    k = .24 * (.55 if s < 3.5 or 4.3 < s < 5 else 1) * (.7 if 10.5 < s < 12.5 else 1) * (.3 if s > 16 else 1)
    return (k * .55, k * .05, k * .035) if 8.6 < s < 9.4 else tuple(k * c for c in tone)
def grimy(t): return glaze(t, (.62, .5, .33))
def icy(t): return glaze(t, (.9, 1, 1.12))
def jagged(seed, middle, size):
    """A broken edge: a height for each angle, in steep steps."""
    rng = random.Random(seed); points = [middle + size * (rng.random() - .5) for _ in range(13)]
    def height(a):
        s = (a / math.tau % 1) * 13; i = int(s) % 13; f = s - int(s)
        return points[i] + (points[(i + 1) % 13] - points[i]) * f
    return height

def rose(part, m, size, colors, open_, rng):
    """Petals in rings around a bud. `colors` are those of its inside and its rims."""
    inner, rim = colors
    for ring, count in enumerate((3, 4, 5, 6)):
        for k in range(count):
            turn = (k + ring * .37 + .15 * rng.random()) / count * math.tau
            wide = (1.5, 1.15, .95, .8)[ring]; loose = .9 + .2 * rng.random()
            reach = (.13, .28, .44, .62)[ring] * (.6 + .4 * open_); shut = (.8, .45, .12, -.3 * open_)[ring]
            tall = size * (1.1 - .1 * ring) * (.93 + .14 * rng.random())
            rows, cols = [], []
            for i in range(5):
                t = i / 4; row, col = [], []
                for j in range(5):
                    s = j / 2 - 1; a = turn + s * wide * (.55 + .45 * math.sin(min(1, t * 1.3) * math.pi / 2)) * (1 - .35 * t ** 4)
                    r = size * (.05 + reach * loose * math.sin(min(1, t / .55) * math.pi / 2)) * (1 - shut * max(0, t - .55) / .45)
                    y = tall * (t - .14 * s * s * t ** 2 - (.1 * t ** 4 if ring == 3 else 0))
                    r += size * .02 * math.sin(s * 5 + k * 2) * t
                    row.append(m @ Vector((r * math.cos(a), y, r * math.sin(a))))
                    f = t ** 2 * (.55 + .15 * ring); col.append(tuple(inner[q] + (rim[q] - inner[q]) * f for q in range(3)))
                rows.append(row); cols.append(col)
            part.grid(rows, cols)
def leaf(part, m, length, color, droop):
    rows, cols = [], []
    for i in range(6):
        t = i / 5; w = length * .27 * math.sin(math.pi * min(1, t * .93 + .05)) ** .8; y = -droop * length * t * t
        rows.append([m @ Vector((length * t, y + .25 * w, -w)), m @ Vector((length * t, y, 0)), m @ Vector((length * t, y + .25 * w, w))])
        cols.append([color, tuple(c * .6 for c in color), color])
    part.grid(rows, cols)
def toward(p, d, roll=0):
    """From y to a direction."""
    return Matrix.Translation(p) @ Vector((0, 1, 0)).rotation_difference(Vector(d)).to_matrix().to_4x4() @ Matrix.Rotation(roll, 4, 'Y')
def petal(part, m, size, color):
    rows = [[m @ Vector((size * (i / 3 - .5), size * .22 * ((j - 1) ** 2 + (i / 3 - .5) ** 2), size * .42 * (j - 1) * math.sin(math.pi * (.15 + .75 * i / 3)))) for j in range(3)] for i in range(4)]
    part.grid(rows, [[color] * 3 for _ in rows])

FRESH = (((.045, .002, .004), (.2, .009, .012)), (.018, .034, .012), 1)
DEAD = (((.04, .016, .01), (.16, .06, .03)), (.06, .045, .02), .5)
FROZEN = (((.1, .025, .035), (.36, .42, .5)), (.16, .21, .23), .9)
def bouquet(part, m, kind, count=7, seed=3):
    bloom, green, open_ = kind; rng = random.Random(seed); dead = kind is DEAD
    for i in range(count):
        a = (i + .5 * rng.random()) / count * math.tau; out = (.02 if i == 0 else .075 + .03 * rng.random()); tall = (.43 if i == 0 else .33 + .06 * rng.random())
        d = Vector((math.cos(a), 0, math.sin(a) * .8))
        if dead: path = curve(d * .006 + Vector((0, .1, 0)), d * .05 + Vector((0, tall + .04, 0)), d * (.13 + .03 * rng.random()) + Vector((0, tall - .15 + .07 * rng.random(), 0)), 12)
        else: path = curve(d * .006 + Vector((0, .1, 0)), d * .012 + Vector((0, .27, 0)), d * out + Vector((0, tall, 0)))
        tube(part, m, path, lambda t: .0021, green, 5)
        end = (path[-1] - path[-2]).normalized()
        rose(part, m @ toward(path[-1], end, rng.random() * 6), .034 if not dead else .025, bloom, open_, rng)
        for k in range(2):
            p = path[len(path) // 2 + k]; turn = Matrix.Rotation(a + (k - .5) * 2.2, 4, 'Y').inverted()
            leaf(part, m @ Matrix.Translation(p) @ turn, .05 if not dead else .04, green, .5 if not dead else 1.6)

# --- Soft shadows, because lamps cast none here ---
def soft(part, m, w, h, spread, dark):
    """A rectangle around the origin, in x and y, that fades out around itself."""
    xs, ys = [-w / 2 - spread, -w / 2, w / 2, w / 2 + spread], [-h / 2 - spread, -h / 2, h / 2, h / 2 + spread]
    for i in range(3):
        for j in range(3):
            pts = [(i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)]
            if (i, j) in ((0, 2), (2, 0)): pts = pts[1:] + pts[:1]     # splits towards the middle
            elif (i, j) in ((0, 0), (2, 2)): pass
            part.face([m @ Vector((xs[x], ys[y], 0)) for x, y in pts], [(0, 0, 0, dark if x in (1, 2) and y in (1, 2) else 0) for x, y in pts], None, m.to_3x3() @ Vector((0, 0, 1)))

# --- Photos ---
ATLAS = (1536, 1280); PER_METRE = 1500
PHOTOS = {'hotel': (0, 0, 1000, 697), 'twins': (1010, 0, 515, 697), 'lounge': (0, 710, 740, 562), 'corridor': (750, 710, 740, 562)}
# From the outside inwards: how far in, how far off the wall, and the shape
MOULDING = [(0, .0, .2), (0, .013, 1), (.003, .017, .8), (.009, .0185, .2), (.014, .0165, -.6), (.017, .0175, .3), (.023, .0225, .9), (.029, .0215, .7), (.032, .016, -.7)]
SLIP = [(.032, .016), (.034, .0175), (.037, .016), (.0385, .009)]
def frame(parts, m, name, shade=.55):
    """A photo in its frame, whose back is at z = 0 and whose middle is at the origin."""
    global boards
    px, py, pw, ph = PHOTOS[name]; w, h = pw / PER_METRE, ph / PER_METRE; W, H = w / 2 + .036, h / 2 + .036
    for s in range(4):
        boards += 1; shift = boards * .317
        turn = m @ Matrix.Rotation(s * math.pi / 2, 4, 'Z'); half, far = (W, H) if s % 2 == 0 else (H, W)
        def corner(side, inset, z): return turn @ Vector((side * (half - inset), -(far - inset), z))
        run = 0
        for (i0, z0, c0), (i1, z1, c1) in zip(MOULDING, MOULDING[1:]):
            length = math.hypot(i1 - i0, z1 - z0); out = turn.to_3x3() @ Vector((0, -(z1 - z0), i1 - i0 + 1e-6))
            pts = [(-1, i0, z0, run, c0), (1, i0, z0, run, c0), (1, i1, z1, run + length, c1), (-1, i1, z1, run + length, c1)]
            parts['wood'].face([corner(a, i, z) for a, i, z, *_ in pts], [grey(.5 + .5 * c) for *_, c in pts],
                               [(a * (half - i) / WOOD_LENGTH + shift, r / WOOD_WIDTH + shift) for a, i, z, r, _ in pts], out)
            run += length
        for (i0, z0), (i1, z1) in zip(SLIP, SLIP[1:]):
            out = turn.to_3x3() @ Vector((0, -(z1 - z0), i1 - i0))
            parts['brass'].face([corner(-1, i0, z0), corner(1, i0, z0), corner(1, i1, z1), corner(-1, i1, z1)], [grey(.8)] * 4, None, out)
    corners = [(-1, 1, 0, 0), (1, 1, 1, 0), (1, -1, 1, 1), (-1, -1, 0, 1)]
    parts['photos'].face([m @ Vector((x * w / 2, y * h / 2, .0095)) for x, y, *_ in corners], [grey(1)] * 4,
                         [((px + u * pw) / ATLAS[0], 1 - (py + v * ph) / ATLAS[1]) for *_, u, v in corners], m.to_3x3() @ Vector((0, 0, 1)))
    if shade: soft(parts['shadow'], Matrix.Translation((0, -.014, 0)) @ flat(m, .002), W * 2 - .02, H * 2 - .02, .045, shade)
    return W, H
def flat(m, z):
    """The same place, but on the wall."""
    m = m.copy(); m[2][3] = z; return m
def nail(parts, x, y):
    lathe(parts['brass'], at(x, y, .0, 90), [(.0015, 0), (.0015, .012), (.004, .013), (.003, .0155), (.0002, .0165)], 10, lambda t: grey(.7))

# --- The table ---
LONG, DEEP, TALL = 1.02, .3, .8
LEG = .6                            # how high the legs reach below the apron
def table(parts, m, drawer, broken=False):
    wood = parts['wood']; top = TALL - .024
    board(wood, m, (-LONG / 2, top, .004), (LONG / 2, TALL, DEEP), 0, .006)
    board(wood, m, (-LONG / 2 + .014, top - .012, .004), (LONG / 2 - .014, top, DEEP - .014), 0, .004, crease=lambda p: .8)
    X, Z0, Z1 = LONG / 2 - .05, .022, DEEP - .035
    under = lambda p: .9 * max(0, 1 - (top - .012 - p.y) / .025)
    for side in (-1, 1):
        for z in (Z0 + .02, Z1 - .02):
            x = side * (X - .021); snapped = broken and side > 0 and z > .1
            board(wood, m, (x - .021, LEG - .005, z - .021), (x + .021, top - .012, z + .021), 1, .003, crease=under)
            if not snapped: board(wood, m, (x - .019, 0, z - .019), (x + .019, LEG, z + .019), 1, .003, .62, crease=lambda p: .7 * max(0, 1 - p.y / .05))
            else:           # a stump with splinters, the rest is on the floor
                board(wood, m, (x - .019, LEG - .09, z - .019), (x + .019, LEG, z + .019), 1, .003, .94)
                for k in range(5): board(wood, m @ at(x - .012 + .006 * k, LEG - .085, z - .01 + .005 * (k * 2 % 5)), (-.0035, -.025 - .018 * (k * 3 % 4), -.0035), (.0035, 0, .0035), 1, .001, .2, crease=lambda p: -1)
    A0, A1 = top - .012 - .105, top - .012
    board(wood, m, (-X + .04, A0, Z0), (X - .04, A1, Z0 + .016), 0, .002, crease=under)
    for side in (-1, 1): board(wood, m, (side * (X - .021) - .008, A0, Z0 + .04), (side * (X - .021) + .008, A1, Z1 - .04), 2, .002, crease=under)
    HALF = .235                     # of the drawer
    F0, F1 = Z1 - .02, Z1 - .004
    for side in (-1, 1):
        lo, hi = sorted((side * (HALF + .003), side * (X - .04)))
        board(wood, m, (lo, A0, F0), (hi, A1, F1), 0, .002, crease=under)
    board(wood, m, (-HALF - .004, A0, F0), (HALF + .004, A0 + .013, F1), 0, .002)
    board(wood, m, (-HALF - .004, A1 - .01, F0), (HALF + .004, A1, F1), 0, .002, crease=lambda p: .9)
    # The dark inside, seen behind an open drawer
    wood.face([m @ Vector(p) for p in ((-HALF, A0, Z0 + .018), (HALF, A0, Z0 + .018), (HALF, A1, Z0 + .018), (-HALF, A1, Z0 + .018))], [grey(0)] * 4, [(0, 0)] * 4, m.to_3x3() @ Vector((0, 0, 1)))
    if drawer is not None:
        h0, h1, back = A0 + .015, A1 - .012, -.2
        put = m @ drawer @ at(0, 0, F1)
        board(wood, put, (-HALF, h0, -.016), (HALF, h1, .004), 0, .003)
        board(wood, put, (-HALF + .03, h0 + .016, .002), (HALF - .03, h1 - .016, .006), 0, .003)
        for side in (-1, 1): board(wood, put, (side * (HALF - .01) - .005, h0 + .004, back), (side * (HALF - .01) + .005, h1 - .01, -.014), 2, .0015, crease=lambda p: .5)
        board(wood, put, (-HALF + .014, h0 + .004, back), (HALF - .014, h1 - .01, back + .009), 0, .0015, crease=lambda p: .5)
        board(wood, put, (-HALF + .014, h0 + .006, back + .008), (HALF - .014, h0 + .011, -.014), 0, .001, crease=lambda p: .7)
        knob = [(.011, 0), (.011, .002), (.005, .004), (.0045, .012), (.0095, .017), (.0115, .022), (.009, .027), (.0002, .029)]
        for x in (-.12, .12): lathe(parts['brass'], put @ at(x, (h0 + h1) / 2, .005, 90), knob, 16, lambda t: grey(.9))

def icicle(part, p, length, r):
    lathe(part, at(*p), [(r, .004), (r * .8, -length * .3), (r * .45, -length * .7), (.0003, -length)], 7, lambda t: (.3 + .12 * t, .36 + .12 * t, .42 + .12 * t))

TABLE = 4.54                        # opposite room 416
PLACES = {'hotel': (4.54, 1.6), 'twins': (6.6, 1.57), 'lounge': (7.95, 1.57), 'corridor': (2.5, 1.57)}
def hang(parts, name, tilt=0, lean=.0):
    x, y = PLACES[name]; _, _, w, h = PHOTOS[name]; top = h / PER_METRE / 2 + .036
    nail_y = y + top + .006; nail(parts, x, nail_y)
    # It turns around its nail
    m = at(x, nail_y, .004) @ at(rz=tilt) @ at(0, y - nail_y, 0)
    frame(parts, m, name)
def table_shadow(parts, x, dark=.8):
    flat_ = at(x, .007, .155, -90); soft(parts['shadow'], flat_, LONG - .16, DEEP - .14, .16, dark)
    soft(parts['shadow'], at(x, .5, .0025), LONG - .14, .46, .17, dark * .55)
def dust(parts, name):
    """Where a photo used to hang, the wall around it has darkened."""
    x, y = PLACES[name]; _, _, w, h = PHOTOS[name]; W, H = w / PER_METRE / 2 + .036, h / PER_METRE / 2 + .036
    for sx, sy, lx, ly in ((0, 1, W, .004), (0, -1, W, .004), (1, 0, .004, H), (-1, 0, .004, H)):
        soft(parts['shadow'], at(x + sx * W, y + sy * H, .0025), lx * 2, ly * 2, .03, .2)
    nail(parts, x, y + H + .006)

def normal(parts):
    for name in PLACES: hang(parts, name)
    m = at(TABLE); table(parts, m, at()); table_shadow(parts, TABLE)
    v = at(TABLE, TALL, .145); lathe(parts['china'], v, VASE, 40, glaze, rows=(len(VASE) - 1) * 2); bouquet(parts['plant'], v, FRESH)
    soft(parts['shadow'], at(TABLE, TALL + .0015, .145, -90), .05, .05, .04, .7)

def decayed(parts):
    hang(parts, 'hotel', -6.5); hang(parts, 'twins', 0); hang(parts, 'corridor', 3)
    dust(parts, 'lounge'); x = PLACES['lounge'][0] + .07; H = PHOTOS['lounge'][3] / PER_METRE / 2 + .036
    lean = 17; z = .015 + 2 * H * math.sin(TURN(lean))      # it slid down and leans on the wall
    frame(parts, at(x, .008, z) @ at(ry=5) @ at(rx=-lean) @ at(0, H, 0), 'lounge', 0)
    soft(parts['shadow'], at(x, .007, .1, -90, 0), .45, .1, .1, .8); soft(parts['shadow'], at(x, .16, .0025), .42, .26, .1, .6)
    m = at(TABLE); table(parts, m, at(.012, -.006, .105, 2.5, 5)); table_shadow(parts, TABLE)
    v = at(TABLE - .13, TALL, .15, 0, 40); lathe(parts['china'], v, VASE, 40, grimy, rows=(len(VASE) - 1) * 2); bouquet(parts['plant'], v, DEAD)
    soft(parts['shadow'], at(TABLE - .13, TALL + .0015, .15, -90), .05, .05, .05, .8)
    rng = random.Random(8)
    for _ in range(15): petal(parts['plant'], at(TABLE - .13 + rng.gauss(0, .1), TALL + .003, .05 + .22 * rng.random(), 0, rng.random() * 360), .02, (.07, .026, .014))
    for _ in range(9): petal(parts['plant'], at(TABLE - .1 + rng.gauss(0, .2), .012, .25 + .2 * rng.random(), 0, rng.random() * 360), .02, (.07, .026, .014))

def frosted(parts):
    hang(parts, 'hotel', -27); hang(parts, 'twins', 0); hang(parts, 'corridor', 3)
    dust(parts, 'lounge'); x = PLACES['lounge'][0]
    frame(parts, at(x + .16, .012, .34, -90, 24), 'lounge', 0)
    soft(parts['shadow'], at(x + .16, .007, .34, -90, 24), .5, .36, .06, .8)
    # The front leg on the right has snapped, so the table kneels on that corner
    sink = 7.5; m = at(TABLE - LONG / 2 + .05) @ at(rz=-sink) @ at(LONG / 2 - .05)
    table(parts, m, at(-.1, -.012, .08, 5, -7), True); table_shadow(parts, TABLE, .8)
    board(parts['wood'], at(TABLE + .36, .02, .4, 0, 28, 88), (-.018, -.24, -.018), (.018, .24, .018), 1, .003, .66)
    soft(parts['shadow'], at(TABLE + .36, .007, .4, -90, 28), .44, .02, .03, .8)
    # The vase slid to the low end, fell off and broke
    spot = Vector((TABLE + .7, 0, .2)); cut = jagged(4, .45, .13)
    lathe(parts['china'], at(spot.x, .008, spot.z, 0, 30), VASE, 52, icy, hi=cut, rows=18)
    neck = at(spot.x + .2, .052, spot.z + .09, 97, 50); lathe(parts['china'], neck @ at(0, -.17, 0), VASE, 52, icy, lo=jagged(9, .5, .1), rows=18)
    soft(parts['shadow'], at(spot.x, .007, spot.z, -90), .07, .07, .05, .8); soft(parts['shadow'], at(spot.x + .2, .007, spot.z + .09, -90), .09, .07, .05, .7)
    rng = random.Random(5)
    for i in range(9):
        a = rng.random(); size = .035 + .05 * rng.random(); t = .36 + .1 * rng.random(); r = .06 + .13 * rng.random(); b = rng.random() * math.tau
        lay = at(spot.x + .08 + r * math.cos(b), .014, spot.z + .06 + r * math.sin(b) * .8, 0, rng.random() * 360) @ at(rx=-82) @ at(0, 0, -.06)
        low, high = jagged(20 + i, t, .07), jagged(40 + i, t + .09, .08)
        # A shard lies on its back: take it from the side that faces z
        lathe(parts['china'], lay @ at(0, -.1, 0), VASE, 5, icy, lo=low, hi=high, span=(.25 - size, .25 + size), rows=3)
    for i in range(6):
        turn = (-20, 35, 60, 100, 78, 150)[i] + 14 * rng.random(); lay = at(spot.x + .02 + .035 * i, .012 + .004 * i, spot.z + .02 + .06 * rng.random(), 0, turn)
        path = curve((0, 0, 0), (0, .012, .12), (0, .004, .15 + .13 * rng.random())); tube(parts['plant'], lay, path, lambda t: .0024, FROZEN[1], 5)
        rose(parts['plant'], lay @ toward(path[-1] + Vector((0, .012, 0)), (0, .25, 1), rng.random() * 6), .033, FROZEN[0], FROZEN[2], rng)
        leaf(parts['plant'], lay @ at(0, .01, .1, 0, 40 if i % 2 else 200), .045, FROZEN[1], .1)
    for i in range(13):             # straight down, whatever the table does
        p = m @ Vector((-LONG / 2 + .06 + i * .075 + .03 * rng.random(), TALL - .024, DEEP - .006)); icicle(parts['china'], p, .025 + .075 * rng.random() ** 2, .0045)

for look in (normal, decayed, frosted):
    root = bpy.data.objects.new(look.__name__, None); bpy.context.scene.collection.objects.link(root)
    parts = {kind: Part(look.__name__, kind) for kind in MATERIALS}
    look(parts)
    for part in parts.values(): part.build(root)
    print(look.__name__, {k: len(p.f) for k, p in parts.items()})
bpy.ops.export_scene.gltf(filepath=OUTPUT, export_format='GLB', export_yup=True, export_vertex_color='ACTIVE', export_animations=False)

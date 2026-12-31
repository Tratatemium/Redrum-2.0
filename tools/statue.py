# Refines the statue: takes the original pieces from assets-src/statue-original,
# smooths their shape, adds a buckle and a plinth, and gives them one shared
# stone texture. Writes assets-src/models/statue-room/statue-*.glb. Needs Blender 5.
# Change something here, then run this and `pnpm optimize statue-room/statue.glb`:
#   blender -b --factory-startup --python-exit-code 1 -P statue.py
#
# The room is lit almost evenly, so relief hardly shows. That is why shading is
# painted into the colour, and why each piece has light and dark details that
# tell its front (-y here) from its back.
import bpy, bmesh, math, os, tempfile
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree
from mathutils.geometry import barycentric_transform
HERE = os.path.dirname(os.path.abspath(__file__))
SOURCE = os.path.join(HERE, '../assets-src/statue-original')
OUTPUT = os.path.join(HERE, '../assets-src/models/statue-room')
SIZE = 2048
PARTS = ['statue-bottom', 'statue-legs', 'statue-torso', 'statue-head']
NECK = (-.04, .03)        # middle of the neck
CUTS = (.30, 1.10, 1.57)  # heights where one piece ends and the next begins
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

# ---------------------------------------------------------------- shape
def select(*objects):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objects: o.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]

def tag(o, part, kind):
    """Remember per face which piece it belongs to, and what it is: 0 figure, 1 plinth, 2 metal,
    3 buckle, 4 axe, 5 hands, 6 cuffs and collar, 7 soles and laces."""
    for name, value in (('part', part), ('kind', kind)):
        a = o.data.attributes.new(name, 'INT', 'FACE')
        a.data.foreach_set('value', [value] * len(o.data.polygons))

def add_mesh(name, bm, part, kind):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    m = bpy.data.meshes.new(name); bm.to_mesh(m); bm.free()
    m.uv_layers.new(name='old')
    o = bpy.data.objects.new(name, m); scene.collection.objects.link(o)
    tag(o, part, kind); objects.append(o); return o

def sharpen(o, amount=.9, limit=.006, where=None):
    """Crisper folds and hems: push the surface away from a smoothed copy of itself."""
    count = len(o.data.vertices); v = np.empty(count * 3); o.data.vertices.foreach_get('co', v); v = v.reshape(-1, 3)
    e = np.empty(len(o.data.edges) * 2, int); o.data.edges.foreach_get('vertices', e); a, b = e.reshape(-1, 2).T
    links = np.bincount(e, minlength=count)[:, None]; soft = v.copy()
    for _ in range(8):
        total = np.stack([np.bincount(a, soft[b, k], count) + np.bincount(b, soft[a, k], count) for k in range(3)], 1)
        soft = .4 * soft + .6 * total / links
    push = (v - soft) * amount; size = np.linalg.norm(push, axis=1, keepdims=True)
    push *= np.minimum(1, limit / np.maximum(size, 1e-9))
    near_cut = np.min([np.abs(v[:, 2] - c) for c in CUTS], axis=0)
    push *= np.clip((near_cut - .004) / .012, 0, 1)[:, None]      # the pieces still have to meet
    if where: push *= where(*v.T)[:, None]
    o.data.vertices.foreach_set('co', (v + push).ravel())

def ramp(v, lo, hi): return np.clip((v - lo) / (hi - lo), 0, 1)

objects, old_image = [], None
for part, name in enumerate(PARTS):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(SOURCE, name + '.glb'))
    for o in set(bpy.data.objects) - before:
        if o.type != 'MESH' or o.name.startswith('Cylinder'):  # the plinth is rebuilt below
            bpy.data.objects.remove(o); continue
        nodes = o.data.materials[0].node_tree
        old_image = old_image or next(l.from_node.image for l in nodes.links
                                      if l.to_socket.name == 'Base Color')
        o.data.uv_layers[0].name = 'old'
        select(o); bpy.ops.object.transform_apply()
        bm = bmesh.new(); bm.from_mesh(o.data)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
        if name == 'statue-torso':
            # The old axe and hands are one soft lump. Cut them off at the wrists;
            # new ones are carved below
            old_axe = [v for v in bm.verts if
                       v.co.x < -.328 and v.co.y < -.25 or -.203 < v.co.x < -.028 and v.co.y < -.2
                       or v.co.x > .103 and v.co.y < -.16 and v.co.z < 1.17
                       or -.35 < v.co.x < -.18 and v.co.y < -.232
                       or -.06 < v.co.x < .13 and v.co.y < -.125 and v.co.z > 1.135
                       and -.33 * (v.co.x - .078) - .94 * (v.co.y + .142) > 0]
            bmesh.ops.delete(bm, geom=old_axe, context='VERTS')
            fill = bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary], sides=0)['faces']
            fill = bmesh.ops.triangulate(bm, faces=fill, quad_method='BEAUTY', ngon_method='BEAUTY')['faces']
            inner = bmesh.ops.subdivide_edges(bm, edges=list({e for f in fill for e in f.edges if e.calc_length() > .02}),
                                              cuts=2, use_grid_fill=True)['geom_inner']
            inner = [v for v in inner if isinstance(v, bmesh.types.BMVert)]
            for _ in range(15): bmesh.ops.smooth_vert(bm, verts=inner, factor=.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
            # The original has a small tear on the back of one shoulder
            tear = [v for v in bm.verts if (v.co - Vector((.209, .128, 1.522))).length < .034]
            for _ in range(40): bmesh.ops.smooth_vert(bm, verts=tear, factor=.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
        # Keep the rims of the cuts and the edges of the axe while the rest is smoothed
        crease = bm.edges.layers.float.get('crease_edge') or bm.edges.layers.float.new('crease_edge')
        for e in bm.edges:
            if not e.is_manifold: continue
            level = lambda f: any(all(abs(v.co.z - c) < .003 for v in f.verts) for c in CUTS)
            flat = [level(f) for f in e.link_faces]
            angle = e.calc_face_angle(0)
            e[crease] = 1 if flat[0] != flat[1] else .55 if angle > math.radians(62) else 0
        bm.to_mesh(o.data); bm.free()
        s = o.modifiers.new('smooth', 'SUBSURF'); s.levels = 1; s.uv_smooth = 'NONE'
        bpy.ops.object.modifier_apply(modifier='smooth')
        if 'custom_normal' in o.data.attributes: o.data.attributes.remove(o.data.attributes['custom_normal'])
        if name == 'statue-bottom': sharpen(o, 1.4, .007, lambda x, y, z: 1 - np.clip((z - .195) / .015, 0, 1))
        tag(o, part, 0); objects.append(o)
        if name == 'statue-legs': legs = o
        if name == 'statue-bottom': bottom = o
        if name == 'statue-torso': torso = o
        if name == 'statue-head': head = o

# Clothes: the original's are full of dents, so sew new ones with the same fit. Trousers and
# the jacket's body are one smooth surface, sleeves are tubes. A cloth simulation creases each
def neighbours(m):
    e = np.empty(len(m.edges) * 2, int); m.edges.foreach_get('vertices', e); a, b = e.reshape(-1, 2).T
    count = len(m.vertices); links = np.maximum(1, np.bincount(e, minlength=count))[:, None]
    return lambda q: np.stack([np.bincount(a, q[b, k], count) + np.bincount(b, q[a, k], count) for k in range(q.shape[1])], 1) / links
def points(m, what='co'):
    v = np.empty(len(m.vertices) * 3); m.vertices.foreach_get(what, v); return v.reshape(-1, 3)
def apply(o, kind, **settings):
    select(o); m = o.modifiers.new('m', kind)
    for k, value in settings.items(): setattr(m, k, value)
    bpy.ops.object.modifier_apply(modifier='m')
def melt(o, size):
    """Joins overlapping closed shapes into one skin, without the walls inside."""
    apply(o, 'REMESH', mode='VOXEL', voxel_size=size)
    bm = bmesh.new(); bm.from_mesh(o.data); left, outside = set(bm.verts), []
    while left:
        stack = [left.pop()]; found = list(stack)
        while stack:
            for e in stack.pop().link_edges:
                for v in e.verts:
                    if v in left: left.remove(v); stack.append(v); found.append(v)
        outside = max(outside, found, key=len)
    keep = set(outside); bmesh.ops.delete(bm, geom=[v for v in bm.verts if v not in keep], context='VERTS')
    bm.to_mesh(o.data); bm.free()
def hang(o, skin, rest, held, soft, frames=30, bold=.5, stiff=40, calm=2):
    """Lets cloth settle over a body inside it. rest: the shape the cloth was sewn in, held: what can't move."""
    m = o.data; v = points(m); spread = neighbours(m)
    body = o.copy(); body.data = m.copy(); scene.collection.objects.link(body); body.data.vertices.foreach_set('co', skin.ravel())
    body.modifiers.new('c', 'COLLISION'); body.collision.thickness_outer = .002; body.collision.cloth_friction = 8
    o.shape_key_add(name='Basis'); key = o.shape_key_add(name='rest'); key.data.foreach_set('co', rest.ravel()); key.value = 0
    group = o.vertex_groups.new(name='held')
    for i in np.flatnonzero(held > .01): group.add([int(i)], float(held[i]), 'REPLACE')
    sim = o.modifiers.new('cloth', 'CLOTH'); c, touch = sim.settings, sim.collision_settings
    c.quality = 7; c.mass = .25; c.tension_stiffness = c.compression_stiffness = 25; c.shear_stiffness = 8; c.bending_stiffness = stiff
    c.tension_damping = c.compression_damping = 10; c.shear_damping = 5; c.bending_damping = 1; c.air_damping = 3
    c.vertex_group_mass = 'held'; c.pin_stiffness = 1; c.rest_shape_key = key
    touch.distance_min = .002; touch.collision_quality = 3; touch.use_self_collision = False
    sim.point_cache.frame_end = frames
    for i in range(1, frames + 1): scene.frame_set(i)
    w = points(o.evaluated_get(bpy.context.evaluated_depsgraph_get()).data); scene.frame_set(1)
    even = w.copy()
    for _ in range(40): even = even + .6 * (spread(even) - even)
    w = w + bold * (1 - held)[:, None] * soft * (w - even)                       # stone needs bolder folds than cloth
    for _ in range(calm): w = w + .4 * soft * (spread(w) - w)
    o.shape_key_clear(); o.modifiers.clear(); o.vertex_groups.clear()
    m.vertices.foreach_set('co', w.ravel()); m.update(); bpy.data.objects.remove(body)
    return ((w - even) * points(m, 'normal')).sum(1)                             # above 0 on a ridge, below 0 in a hollow
def tube(name, rings):
    """A closed tube through rings of points."""
    bm = bmesh.new(); rows_ = [[bm.verts.new(p) for p in ring] for ring in rings]; count = len(rows_[0])
    for low, high in zip(rows_, rows_[1:]):
        for k in range(count): bm.faces.new((low[k], low[(k + 1) % count], high[(k + 1) % count], high[k]))
    for ring in (rows_[0], rows_[-1]): bm.faces.new(ring)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    m = bpy.data.meshes.new(name); bm.to_mesh(m); bm.free()
    o = bpy.data.objects.new(name, m); scene.collection.objects.link(o); return o
# Arms: base of the shoulder, its tip, elbow and wrist, the way the cuff points, and the sleeve's radius at each
ARMS = (((-.168, .055, 1.566), (-.276, .060, 1.546), (-.316, .078, 1.254), (-.267, -.180, 1.302), (.10, -.96, .26), (.046, .066, .066, .051)),
        ((.070, .058, 1.566), (.178, .062, 1.546), (.228, .076, 1.246), (.164, -.093, 1.190), (-.378, -.883, -.291), (.046, .066, .064, .050)))
ARMHOLES = (-.232, .134)     # x of the shoulder seams
def sleeve(base, shoulder, elbow, wrist, way, radii):
    """A straight tube of cloth, bent round the elbow: that is what creases it."""
    base, shoulder, elbow, wrist = map(np.array, (base, shoulder, elbow, wrist)); way = np.array(way) / np.linalg.norm(way)
    path = np.array([base, shoulder, elbow, wrist - way * .02, wrist + way * .012]); lengths = np.append(0, np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1)))
    count, around = 88, 56; t = np.linspace(0, lengths[-1], count)
    line_ = np.stack([np.interp(t, lengths, path[:, k]) for k in range(3)], 1); ends = line_[[0, -1]].copy()
    padded = np.concatenate((2 * line_[0] - line_[8:0:-1], line_, 2 * line_[-1] - line_[-2:-10:-1]))
    line_ = np.mean([padded[k:k + count] for k in range(17)], axis=0)
    way_ = np.gradient(line_, axis=0); way_ /= np.linalg.norm(way_, axis=1)[:, None]
    side_ = np.cross(elbow - shoulder, wrist - elbow); side_ = side_ / np.linalg.norm(side_)
    side_ = side_ - way_ * (way_ @ side_)[:, None]; side_ /= np.linalg.norm(side_, axis=1)[:, None]; out_ = np.cross(way_, side_)
    r = np.interp(t, (0, lengths[1], lengths[2], lengths[-1]), radii); a = np.arange(around) * math.tau / around
    ring = np.cos(a)[None, :, None] * out_[:, None] + np.sin(a)[None, :, None] * side_[:, None]
    rings = line_[:, None] + r[:, None, None] * ring
    o = tube('sleeve', rings); inner = line_[:, None] + .76 * r[:, None, None] * ring
    long_ = np.linspace(0, 1, count)[:, None] * lengths[-1] * 1.30 + 0 * a
    rest = np.stack([1.09 * r[:, None] * np.cos(a), 1.09 * r[:, None] * np.sin(a), long_], 2)
    held = np.maximum(1 - ramp(t, .10, .15), ramp(t, lengths[-1] - .075, lengths[-1] - .045))[:, None] + 0 * a
    return o, hang(o, inner.reshape(-1, 3), rest.reshape(-1, 3), held.ravel(), 1 - held.ravel()[:, None] * .5, 40, .6, 18, 9)
LEG_PULLS = [(-.055, .905, -.180, .915, .0085, -1), (-.012, .905, .088, .905, .0085, -1), (-.092, .635, -.205, .605, .0085, -1), (.026, .625, .128, .590, .0085, -1),
             (-.225, .425, -.115, .398, .0070, -1), (.165, .420, .060, .395, .0070, -1),
             (-.060, .865, -.175, .835, .0085, 1), (-.004, .865, .095, .835, .0085, 1), (-.090, .670, -.205, .650, .0080, 1), (.020, .670, .130, .645, .0080, 1)]
def mirrored(way): return [((-.098 - a[0], *a[1:]), (-.098 - b[0], *b[1:]), high, {1: 2}.get(piece, piece)) for a, b, high, piece in way]
PULLS = [((-.232, -.045, 1.450), (-.140, -.112, 1.345), .0105, 0), ((-.236, -.050, 1.390), (-.175, -.105, 1.230), .0080, 0),   # chest, from the armpit
         ((-.230, .160, 1.450), (-.105, .190, 1.340), .0100, 0)]                         # back
PULLS += mirrored(PULLS) + [
         ((-.245, -.012, 1.485), (-.340, .015, 1.410), .0080, 1), ((-.250, .128, 1.475), (-.340, .118, 1.395), .0070, 1),
         ((.150, -.008, 1.485), (.240, .016, 1.410), .0080, 2), ((.150, .132, 1.475), (.240, .118, 1.395), .0070, 2),   # upper sleeves
         ((-.366, .000, 1.328), (-.374, .095, 1.268), .0075, 1), ((-.345, -.150, 1.300), (-.362, -.030, 1.262), .0060, 1),
         ((.282, .000, 1.304), (.298, .092, 1.242), .0075, 2), ((.216, -.092, 1.205), (.265, .005, 1.225), .0060, 2)]   # elbows and forearms
for turn, high, size in ((38, .0080, .10), (66, .0070, .12), (120, .0075, .12), (150, .0080, .10), (210, .0080, .10), (240, .0075, .12), (296, .0070, .12), (320, .0080, .10)):   # gathers above the waistband
    x_, y_ = math.sin(math.radians(turn)), -math.cos(math.radians(turn))
    k = ((abs(x_) / .19) ** 2.5 + (abs(y_) / .155) ** 2.5) ** (-1 / 2.5)
    PULLS.append(((-.05 + x_ * k, .036 + y_ * k, 1.150), (-.05 + x_ * k, .036 + y_ * k, 1.155 + size), high, 0))
def drape():
    # The jacket's body is a plain barrel, wider where it meets the shoulders
    tree = BVHTree.FromObject(torso, bpy.context.evaluated_depsgraph_get()); a = np.arange(120) * math.tau / 120; middle_ = np.array((-.050, .036)); rings = []
    ways = np.stack([np.sin(a), -np.cos(a)], 1); top = np.array([(tree.ray_cast(Vector((*middle_, 1.55)), Vector((*w, 0)))[3] or .15) for w in ways])
    for h in np.linspace(1.08, 1.56, 50):
        wide = np.interp(h, (1.08, 1.15, 1.25, 1.42, 1.56), (.184, .190, .193, .190, .190)); front_ = np.interp(h, (1.08, 1.2, 1.35, 1.56), (.150, .154, .146, .112))
        deep = np.where(ways[:, 1] < 0, front_, np.interp(h, (1.08, 1.2, 1.56), (.150, .157, .146)))
        r = (np.abs(ways[:, 0] / wide) ** 2.5 + np.abs(ways[:, 1] / deep) ** 2.5) ** (-1 / 2.5)
        t = np.clip((h - 1.47) / .08, 0, 1); t = t * t * (3 - 2 * t); r = r * (1 - t) + np.maximum(top, .8 * r) * t
        rings.append(np.column_stack((middle_ + ways * r[:, None], np.full(120, h))))
    barrel = tube('barrel', rings); bm = bmesh.new()
    for o, low in ((legs, None), (barrel, None), (head, 1.57)):
        first = len(bm.verts); bm.from_mesh(o.data); bm.verts.ensure_lookup_table()
        for v in bm.verts[first:]:
            if low and abs(v.co.z - low) < .0031: v.co.z = low - .02       # let the pieces overlap
    bpy.data.objects.remove(barrel)
    m = bpy.data.meshes.new('clothes'); bm.to_mesh(m); bm.free()
    o = bpy.data.objects.new('clothes', m); scene.collection.objects.link(o)
    melt(o, .0095)
    m = o.data; v = points(m); spread = neighbours(m)
    soft = (ramp(v[:, 2], .30, .34) * (1 - ramp(v[:, 2], 1.62, 1.66)) * (.35 + .65 * ramp(v[:, 2], 1, 1.1)))[:, None]
    for _ in range(30): v = v + .6 * soft * (spread(v) - v); v = v - .35 * soft * (spread(v) - v)
    reach = np.hypot(v[:, 0] - NECK[0], v[:, 1] - NECK[1])                       # the old collar goes completely
    collar = (ramp(v[:, 2], 1.50, 1.56) * (1 - ramp(v[:, 2], 1.68, 1.72)) * ramp(reach, .085, .11))[:, None]
    for _ in range(90): v = v + .5 * collar * (spread(v) - v)
    high = ramp(v[:, 2], 1.44, 1.50)                                             # the body ends at the armholes
    for side, x_ in zip((-1, 1), ARMHOLES):
        over = np.maximum(side * (v[:, 0] - x_), 0); v[:, 0] -= side * high * over * .9
    away = np.abs(v[:, 0] + .049)                                                # and slopes down towards them
    v[:, 2] = np.where(v[:, 2] > 1.5, np.minimum(v[:, 2], np.interp(away, (.10, .125, .15, .17, .19), (1.75, 1.628, 1.618, 1.610, 1.602))), v[:, 2])
    round_ = np.interp(away, (.09, .13, .16, .19), (.20, .128, .100, .072))        # and is no deeper there than the sleeves
    v[:, 1] += ramp(v[:, 2], 1.36, 1.47) * (1 - ramp(v[:, 2], 1.64, 1.68)) * (np.clip(v[:, 1], .062 - round_, .062 + round_) - v[:, 1])
    for _ in range(20): v = v + .5 * high[:, None] * (1 - ramp(v[:, 2], 1.62, 1.66))[:, None] * (spread(v) - v)
    hem = (ramp(v[:, 2], 1.07, 1.09) * (1 - ramp(v[:, 2], 1.15, 1.18)))[:, None]
    for _ in range(80): v = v + .5 * hem * (spread(v) - v)
    m.vertices.foreach_set('co', v.ravel()); m.update()
    x, y, z = v.T; bump = lambda d, w: np.exp(-(d / w) ** 2)
    # Slack: extra length along the height, most where cloth bunches up
    slack = .28 * (.35 * (1 - ramp(z, 1.0, 1.1)) + bump(z - .40, .09) + .8 * bump(z - .66, .07) + .5 * bump(z - .95, .05) + 1.5 * bump(z - 1.17, .045) + .35 * bump(z - 1.29, .08))
    order = np.argsort(z); levels = np.linspace(.2, 1.95, 1751)
    longer = levels + np.concatenate(([0], np.cumsum(np.interp(levels, z[order], slack[order]))[:-1] * .001))
    jacket = ramp(z, 1.08, 1.13) * (1 - ramp(z, 1.24, 1.40))
    rest = np.stack([x * (1 + .03 + .05 * jacket), y * (1 + .05 + .08 * jacket), np.interp(z, levels, longer)], 1)
    held = np.maximum.reduce([1 - ramp(z, .31, .335), ramp(z, 1.50, 1.58), .9 * bump(z - 1.066, .022), .6 * bump(z - 1.115, .012),
                              .9 * ((x > -.12) & (x < .01) & (y < -.02) & (z > 1.1))])
    pieces = [(o, hang(o, v - points(m, 'normal') * .02, rest, held, soft))] + [sleeve(*arm) for arm in ARMS]
    # Sew the sleeves on: the creases round the armholes stay
    trees = [BVHTree.FromObject(p, bpy.context.evaluated_depsgraph_get()) for p, _ in pieces]; near = []
    for p, fold in pieces:
        kd = KDTree(len(fold))
        for i, q in enumerate(points(p.data)): kd.insert(q, i)
        kd.balance(); near.append((kd, fold))
    select(*(p for p, _ in pieces)); bpy.context.view_layer.objects.active = o; bpy.ops.object.join()
    melt(o, .0052); m = o.data; v = points(m); spread = neighbours(m)
    for _ in range(3): v = v + .5 * (spread(v) - v)
    distance = np.array([[t.find_nearest(p)[3] for t in trees] for p in map(Vector, v)]); which = distance.argmin(1)
    fold = np.array([near[k][1][near[k][0].find(p)[1]] for k, p in zip(which, v)])
    for _ in range(3): fold = fold + .5 * (spread(fold[:, None])[:, 0] - fold)
    # Where a sleeve lies against the body the join is ragged
    joint = distance[:, 0] - distance[:, 1:].min(1); close = distance.min(1) + np.abs(joint)
    ragged = (1 - ramp(close, .008, .022))[:, None]
    for _ in range(25): v = v + .5 * ragged * (spread(v) - v)
    over = (ramp(v[:, 2], 1.40, 1.50) * (1 - ramp(np.minimum(np.abs(v[:, 0] - ARMHOLES[0]), np.abs(v[:, 0] - ARMHOLES[1])), .045, .085)))[:, None]
    for _ in range(70): v = v + .6 * over * (spread(v) - v)                      # shoulders slope down from the collar
    for _ in range(4): joint = joint + .5 * (spread(joint[:, None])[:, 0] - joint)
    # Fill the crease between body and arm, so that chest and back flow into the sleeve
    wide = .022 + .078 * ramp(v[:, 2], 1.34, 1.47); fill = np.maximum(wide - np.abs(joint), 0) ** 2 / (4 * wide) * (distance.min(1) < .03)
    m.vertices.foreach_set('co', v.ravel()); m.update(); n = points(m, 'normal')
    for _ in range(12): n = n + .6 * (spread(n) - n); fill = fill + .5 * (spread(fill[:, None])[:, 0] - fill)
    v = v + n / np.maximum(np.linalg.norm(n, axis=1), .3)[:, None] * fill[:, None]
    flow = (ramp(v[:, 2], 1.36, 1.46) * (1 - ramp(np.abs(joint), .03, .08)))[:, None]
    for _ in range(60): v = v + .6 * flow * (spread(v) - v)
    # A sculptor leaves the small creases out: smooth them away, without making the figure thinner
    plain = (ramp(v[:, 2], .302, .34) * (1 - ramp(v[:, 2], 1.58, 1.64)))[:, None]
    for _ in range(90): v = v + .6 * plain * (spread(v) - v); v = v - .56 * plain * (spread(v) - v)
    fold = fold * .35
    def on_leg(x_, z_, way):
        hit = trees[0].ray_cast(Vector((x_, way, z_)), Vector((0, -way, 0)))[0]; return tuple(hit) if hit else (x_, way * .1, z_)
    legs_ = [(on_leg(a, b, way), on_leg(c, d, way), high, 0) for a, b, c, d, high, way in LEG_PULLS]
    # Pull lines, from where the cloth is caught: they start narrow and fade out.
    # (start, end, height, on which piece)
    m.vertices.foreach_set('co', v.ravel()); m.update(); n = points(m, 'normal'); push = np.zeros(len(v))
    for start, end, high, piece in PULLS + legs_:
        start, end = np.array(start), np.array(end); way = end - start; size = np.linalg.norm(way); way = way / size
        d = v - start; t = d @ way / size; flat = d - way * (d @ way)[:, None]
        over = np.cross(n, way); over /= np.maximum(np.linalg.norm(over, axis=1), 1e-6)[:, None]; q = (flat * over).sum(1)
        q = q + .010 * np.sin(math.pi * t) * (1 if high > .005 else -1)          # slightly curved
        wide = .011 + .013 * np.clip(t, 0, 1); rise = ramp(t, -.05, .22) * (1 - ramp(t, .45, 1.05)); rise = rise * rise * (3 - 2 * rise)
        there = (which == piece) * (np.linalg.norm(flat, axis=1) < .075)
        push += high * rise * there * (bump(q, wide) - .55 * bump(q - 1.9 * wide, wide) - .55 * bump(q + 1.9 * wide, wide))
    for _ in range(2): push = push + .5 * (spread(push[:, None])[:, 0] - push)
    seam = bump(joint, .0035) * (distance.min(1) < .02)
    for _ in range(2): seam = seam + .5 * (spread(seam[:, None])[:, 0] - seam)
    v = v + n * (push - .0012 * seam)[:, None]; fold = fold + .9 * push - .0035 * seam
    arm = m.attributes.new('arm', 'FLOAT', 'POINT'); arm.data.foreach_set('value', (which > 0).astype(float))
    m.vertices.foreach_set('co', v.ravel()); m.update()
    m.attributes.new('fold', 'FLOAT', 'POINT').data.foreach_set('value', .5 + np.clip(fold, -.02, .02) * 20)
    apply(o, 'DECIMATE', ratio=80000 / (2 * len(m.polygons)))
    return o
clothes = drape()
# How light the original is at each point of the clothes, evened out
trees_, pixels = [], np.empty(len(old_image.pixels), np.float32); old_image.pixels.foreach_get(pixels)
wide_px, high_px = old_image.size; pixels = pixels.reshape(high_px, wide_px, 4)[:, :, :3].mean(2) ** 2.2      # to linear light
for o in (legs, torso, head):
    bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.triangulate(bm, faces=bm.faces); bm.faces.ensure_lookup_table()
    trees_.append((BVHTree.FromBMesh(bm), bm, bm.loops.layers.uv['old']))
light = []
for v in clothes.data.vertices:
    tree, bm, layer = trees_[(v.co.z > 1.10) + (v.co.z > 1.57)]; p, _, i, _ = tree.find_nearest(v.co)
    a, b, c = bm.faces[i].loops; uv_ = barycentric_transform(p, a.vert.co, b.vert.co, c.vert.co, *(Vector((*k[layer].uv, 0)) for k in (a, b, c)))
    light.append(pixels[int(uv_.y % 1 * high_px) % high_px, int(uv_.x % 1 * wide_px) % wide_px])
light = np.array(light)[:, None]; spread = neighbours(clothes.data)
for _ in range(12): light = light + .7 * (spread(light) - light)
clothes.data.attributes.new('light', 'FLOAT', 'POINT').data.foreach_set('value', light[:, 0])
clothes.data.attributes.new('new', 'FLOAT', 'POINT').data.foreach_set('value', np.ones(len(light)))
# The texture of the face is cut into triangles that don't line up. Look at it straight from the
# front, keep how the light changes within each, ignore the jumps between them, and add it up again
FACE_WAY = Vector((math.sin(math.radians(12)), -math.cos(math.radians(12)), 0)); FACE_SIDE = Vector((-FACE_WAY.y, FACE_WAY.x, 0))
FACE_LEFT, FACE_LOW, FACE_STEP = -.15, 1.62, .0004
def face_front():
    tree, bm, layer = trees_[2]; wide_, high_ = 700, 700
    island = {}
    for f in bm.faces:           # islands: faces that also touch in the texture
        if f in island: continue
        island[f] = number = len(island); stack = [f]
        while stack:
            for a in stack.pop().loops:
                b = a.link_loop_radial_next
                if b.face in island: continue
                if (a[layer].uv - b.link_loop_next[layer].uv).length < 1e-5 and (a.link_loop_next[layer].uv - b[layer].uv).length < 1e-5:
                    island[b.face] = number; stack.append(b.face)
    ids, value = np.full((high_, wide_), -1), np.zeros((high_, wide_))
    for i in range(high_):
        for k in range(wide_):
            p, _, j, _ = tree.ray_cast(FACE_SIDE * (FACE_LEFT + k * FACE_STEP) + Vector((0, 0, FACE_LOW + i * FACE_STEP)) + FACE_WAY * .5, -FACE_WAY)
            if not p: continue
            face_ = bm.faces[j]; a, b, c = face_.loops; ids[i, k] = island[face_]
            q = barycentric_transform(p, a.vert.co, b.vert.co, c.vert.co, *(Vector((*l_[layer].uv, 0)) for l_ in (a, b, c)))
            value[i, k] = pixels[int(q.y % 1 * high_px) % high_px, int(q.x % 1 * wide_px) % wide_px]
    value = value ** (1 / 2.2); gx, gz = np.diff(value, axis=1), np.diff(value, axis=0)
    gx[ids[:, 1:] != ids[:, :-1]] = 0; gz[ids[1:] != ids[:-1]] = 0
    side_, up = np.meshgrid(FACE_LEFT + np.arange(wide_) * FACE_STEP, FACE_LOW + np.arange(high_) * FACE_STEP)
    for cx, cz, size in ((-.029, 1.692, .0062), (-.034, 1.684, .0052), (-.0494, 1.694, .0045), (-.0626, 1.693, .006), (-.103, 1.822, .010), (-.108, 1.833, .010), (-.110, 1.845, .009)):   # leftovers of torn-off pieces
        hole = np.hypot(side_ - cx, up - cz) < size; gx[hole[:, 1:]] = 0; gz[hole[1:]] = 0
    total = np.zeros_like(value); total[:, :-1] += gx; total[:, 1:] -= gx; total[:-1] += gz; total[1:] -= gz
    mirrored = np.block([[total, total[:, ::-1]], [total[::-1], total[::-1, ::-1]]]); h, w = mirrored.shape
    scale = 2 * np.cos(2 * np.pi * np.arange(h) / h)[:, None] + 2 * np.cos(2 * np.pi * np.arange(w) / w)[None] - 4; scale[0, 0] = 1
    whole = np.fft.fft2(mirrored) / scale; whole[0, 0] = 0; whole = np.fft.ifft2(whole).real[:high_, :wide_]
    seen = ids >= 0; whole += np.median(value[seen]) - np.median(whole[seen])
    # Pull broad areas back to how light they were
    def blur(q, size): f = np.exp(-.5 * (np.arange(-3 * size, 3 * size + 1) / size) ** 2); f /= f.sum(); return np.apply_along_axis(np.convolve, 0, np.apply_along_axis(np.convolve, 1, q, f, 'same'), f, 'same')
    weight = np.maximum(blur(seen * 1., 40), 1e-3)
    whole += .8 * blur((value - whole) * seen, 40) / weight
    fine_ = whole - blur(whole * seen, 9) / np.maximum(blur(seen * 1., 9), 1e-3)
    wide_seen = blur(whole * seen, 9) / np.maximum(blur(seen * 1., 9), 1e-3) - blur(whole * seen, 34) / np.maximum(blur(seen * 1., 34), 1e-3)
    return whole, fine_ * seen, wide_seen * seen, blur(whole, 7)
face_tone, face_fine, face_broad, face_soft = face_front()
def cut(o, low, high, name, part, kind):
    """The part of a closed shape between two heights, closed again."""
    bm = bmesh.new(); bm.from_mesh(o.data)
    for z_, up in ((low, -1), (high, 1)):
        if z_ is None: continue
        edge_ = bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, 0, z_), plane_no=(0, 0, up), clear_outer=True)['geom_cut']
        edge_ = [e for e in edge_ if isinstance(e, bmesh.types.BMEdge)]
        if edge_: bmesh.ops.triangle_fill(bm, edges=edge_, use_beauty=True, use_dissolve=False)
    if not bm.faces: bm.free(); return None
    for v in bm.verts:
        for z_ in (low, high):
            if z_ and abs(v.co.z - z_) < 1e-4: v.co.z = z_
    return add_mesh(name, bm, part, kind)
for o in (legs, torso): objects.remove(o); bpy.data.objects.remove(o)
legs = cut(clothes, .30, 1.10, 'legs', 1, 0); torso = cut(clothes, 1.10, 1.57, 'torso', 2, 0); shoulders = cut(clothes, 1.57, None, 'shoulders', 3, 0)
# The head is still the original one. Below the jaw, what is left of its collars shrinks to a plain neck
v = points(head.data); x, y, z = v.T
jaw = np.interp(y, (-.10, -.05, 0, .04, .10), (1.637, 1.655, 1.684, 1.706, 1.712))
dx, dy = x + .044, y - .035; reach = np.maximum(np.hypot(dx, dy), 1e-6)
most = 1 / np.hypot(dx / reach / .060, dy / reach / np.where(dy < 0, .076, .064))
below = ramp(jaw - z, 0, .010); shrink = 1 - below * (1 - np.minimum(1, most / reach))
aside = np.maximum(np.interp(z, (1.638, 1.659, 1.70), (-.049, -.082, -.112)) - x, x - np.interp(z, (1.644, 1.666, 1.711), (.002, .017, .036)))
beside = ramp(aside, 0, .004) * (1 - ramp(z, 1.711, 1.716))           # wider than the jaw, and below the hair
shrink = np.minimum(shrink, 1 - beside * (1 - np.minimum(1, most / reach))); below = np.maximum(below, beside)
v = np.stack([-.044 + dx * shrink, .035 + dy * shrink, z], 1); spread = neighbours(head.data)
for _ in range(25): v = v + .5 * (below * (z > 1.575))[:, None] * (spread(v) - v)
tear = 1 - ramp(np.linalg.norm((v - np.array((.003, -.11, 1.730))) * (1, .5, .8), axis=1), .010, .020)
for _ in range(8): v = v + .5 * tear[:, None] * (spread(v) - v)          # a crack beside the nose
head.data.vertices.foreach_set('co', v.ravel())
head.data.attributes.new('light', 'FLOAT', 'POINT').data.foreach_set('value', np.full(len(v), .36))
for _ in range(6): below = below + .6 * (spread(below[:, None])[:, 0] - below)
head.data.attributes.new('new', 'FLOAT', 'POINT').data.foreach_set('value', below)
# The new shoulders end inside the collars
bm = bmesh.new(); bm.from_mesh(shoulders.data)
rim = bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, -.10, 1.604), plane_no=(0, -.36, 1), clear_outer=True)['geom_cut']
bmesh.ops.triangle_fill(bm, edges=[e for e in rim if isinstance(e, bmesh.types.BMEdge)], use_beauty=True, use_dissolve=False)
bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(shoulders.data); bm.free()
bpy.data.objects.remove(clothes)

# Belt buckle, placed on the surface of the trousers
def surface(o):
    bm = bmesh.new(); bm.from_mesh(o.data); tree = BVHTree.FromBMesh(bm); bm.free(); return tree
tree = surface(legs)
BUCKLE = (-.055, 1.066)
hit = tree.ray_cast(Vector((BUCKLE[0], -1, BUCKLE[1])), Vector((0, 1, 0)))[0]
bm = bmesh.new()
def box(size, at):
    v = bmesh.ops.create_cube(bm, size=1)['verts']
    bmesh.ops.scale(bm, vec=size, verts=v); bmesh.ops.translate(bm, vec=at, verts=v)
y = hit.y - .009
for dx in (-.029, .029): box((.009, .022, .05), (BUCKLE[0] + dx, y, BUCKLE[1]))
for dz in (-.0205, .0205): box((.05, .022, .009), (BUCKLE[0], y, BUCKLE[1] + dz))
box((.036, .01, .006), (BUCKLE[0] + .01, y - .003, BUCKLE[1]))
bmesh.ops.bevel(bm, geom=bm.edges[:], offset=.0015, segments=1, affect='EDGES')
add_mesh('buckle', bm, 1, 3)

# Axe: a plain woodcutter's axe, cut in facets like the work of a chisel
rng = np.random.default_rng(7)
HEAD_END, BUTT = Vector((-.445, -.343, 1.4655)), Vector((.178, -.186, 1.112))
along = (HEAD_END - BUTT).normalized()             # from the butt to the head
blade = Vector((-.15, -.65, -.75)); blade = (blade - along * blade.dot(along)).normalized()
across = along.cross(blade)
bm = bmesh.new(); SIDES, STEPS = 8, 46; rings = []
length = (HEAD_END - BUTT).length
for i in range(STEPS + 1):
    t = i / STEPS
    swell = 1 + .28 * max(0, 1 - t / .09) ** 2 - .06 * math.sin(math.pi * t)
    if i in (0, STEPS): swell *= .8
    ring = []
    for k in range(SIDES):
        a = math.tau * (k + .5) / SIDES; rough = swell * (1 + rng.uniform(-.015, .015))
        ring.append(bm.verts.new(BUTT + along * (t * length) + blade * (.0205 * rough * math.cos(a))
                                 + across * (.0155 * rough * math.sin(a))))
    rings.append(ring)
for low, high in zip(rings, rings[1:]):
    for k in range(SIDES):
        j = (k + 1) % SIDES; bm.faces.new((low[k], low[j], high[j], high[k]))
bm.faces.new(rings[0]); bm.faces.new(rings[-1])
# Head: rows from the flat back to the cutting edge: distance, lower and upper
# side along the handle, half thickness
rows = [(-.052, -.026, .026, .0165), (-.047, -.031, .031, .0205), (-.02, -.031, .031, .0245), (.016, -.030, .030, .0245),
        (.034, -.031, .029, .0165), (.058, -.039, .034, .0115), (.082, -.052, .043, .0085), (.097, -.060, .049, .0066),
        (.115, -.066, .054, .0012)]
COLUMNS = 14; centre = HEAD_END - along * .041; faces = []
nicks = {3: .0035, 4: .0015, 10: .002}
for sign in (-1, 1):
    grid = []
    for i, (d, low, high, thick) in enumerate(rows):
        line_ = []
        for k in range(COLUMNS + 1):
            q = k / COLUMNS; h = low + (high - low) * q; bow = 1 - (2 * q - 1) ** 2
            reach = d + (.016 * bow * max(0, d / .115) ** 2 if d > 0 else 0)
            if i == len(rows) - 1: reach -= nicks.get(k, 0) + rng.uniform(0, .0005)
            corner = .62 if k in (0, COLUMNS) and i < 7 else 1
            w = thick * corner + (rng.uniform(-.0002, .0002) if i < len(rows) - 1 else 0)
            line_.append(bm.verts.new(centre + blade * reach + along * h + across * (sign * w)))
        grid.append(line_)
    for a, b in zip(grid, grid[1:]):
        for k in range(COLUMNS): bm.faces.new((a[k], a[k + 1], b[k + 1], b[k]))
    faces.append(grid)
one, two = faces
for i in range(len(rows) - 1):
    for k in (0, COLUMNS): bm.faces.new((one[i][k], one[i + 1][k], two[i + 1][k], two[i][k]))
for i in (0, len(rows) - 1):
    for k in range(COLUMNS): bm.faces.new((one[i][k], one[i][k + 1], two[i][k + 1], two[i][k]))
add_mesh('axe', bm, 2, 4)

# Hands: built up from balls along each finger, then melted into one surface
def hand(name, x, wrist, turn, arm):
    """Grip the handle at x. turn: which way the fingers go round it, seen along the handle. arm: from the wrist to the elbow."""
    middle = BUTT + along * ((x - BUTT.x) / along.x)
    palm = Vector(wrist) - middle; palm = (palm - along * palm.dot(along)).normalized()
    round_ = along.cross(palm) * turn
    bm = bmesh.new()
    def at(angle, gap, offset):  # gap: from the surface of the handle
        a = math.radians(angle); way = palm * math.cos(a) + round_ * math.sin(a)
        return middle + along * offset + way * (gap + 1 / math.hypot(way.dot(blade) / .0205, way.dot(across) / .0165))
    def limb(points):  # (position, radius), with balls close enough to touch
        for (p, a), (q, b) in zip(points, points[1:]):
            n_ = max(1, int((q - p).length / .004))
            for i in range(n_ + 1):
                t = i / n_
                bmesh.ops.create_icosphere(bm, subdivisions=2, radius=a + (b - a) * t,
                                           matrix=Matrix.Translation(p.lerp(q, t)))
    def bone(points, soft=2):  # (angle, distance, offset, radius) per joint: straight between joints, a little rounded at them
        joints = [np.array((*at(a, d, w), r)) for a, d, w, r in points]; path = []
        for p, q in zip(joints, joints[1:]):
            n_ = max(2, int(np.linalg.norm((q - p)[:3]) / .003))
            # Slimmer between the joints
            path += [p + (q - p) * i / n_ - np.array((0, 0, 0, .0003 * math.sin(math.pi * i / n_))) for i in range(n_)]
        path = np.array(path + [joints[-1]])
        for _ in range(soft): path[1:-1] = (path[:-2] + path[1:-1] * 2 + path[2:]) / 4
        limb([(Vector(p[:3]), p[3]) for p in path])
    wrist = Vector(wrist); arm = Vector(arm).normalized(); flat = (along - arm * along.dot(arm)).normalized()
    # The hand itself: a broad slab that runs from the forearm over the handle to the knuckles
    for k in np.linspace(-1, 1, 9):
        thick = .0150 - .003 * k * k
        limb([(wrist + arm * .050 + flat * k * .011, .0215), (wrist + flat * k * .012, .0205),
              (wrist.lerp(at(42, .0215, k * .028), .55), .0185), (at(42, .0215, k * .0285), thick),
              (at(66, .0185, k * .0315), thick * .95), (at(86 - 6 * k * k, .0160, k * .0325), thick * .86)])
    # Fingers: knuckle, two joints and tip, close round the handle. The middle finger reaches furthest
    for offset, thick, reach, knuckle in ((.0338, .0115, .97, 84), (.0114, .0120, 1.03, 90), (-.0108, .0115, 1.0, 88), (-.0315, .0101, .93, 81)):
        limb([(at(knuckle - 3, .0190, offset), thick * 1.02), (at(knuckle + 4, .0180, offset), thick)])
        limb([(at(knuckle - 8, .0265, offset), .0060), (at(52, .0300, offset * .84), .0050), (wrist.lerp(at(42, .0305, offset * .7), .55), .0045)])  # tendon
        lean = -.0015 * (offset > 0) + .0015 * (offset < -.02)                   # the fingers close towards each other
        bone([(knuckle, .0180, offset, thick * 1.03), (knuckle + 70 * reach, .0140, offset + lean, thick * .99),
              (knuckle + 121 * reach, .0118, offset + 2 * lean, thick * .92), (knuckle + 155 * reach, .0100, offset + 2 * lean, thick * .80)])
    # Heel of the hand
    limb([(wrist.lerp(at(-20, .018, -.024), .4), .019), (at(-22, .0150, -.026), .0155), (at(-24, .0150, .010), .0170)])
    # Thumb: a thick base, then two short bones that press on the handle beside the tip of the index finger
    limb([(wrist + flat * .010, .0205), (wrist.lerp(at(-14, .020, .026), .6), .0195), (at(-24, .0165, .031), .0165)])
    limb([(at(22, .0210, .030), .0145), (at(-22, .0165, .033), .0150)])
    bone([(-22, .0165, .030, .0165), (-52, .0135, .0365, .0145), (-80, .0120, .0385, .0132), (-101, .0105, .0375, .0106)], 3)
    o = add_mesh(name, bm, 2, 5)
    select(o)
    m = o.modifiers.new('melt', 'REMESH'); m.mode = 'VOXEL'; m.voxel_size = .0019
    bpy.ops.object.modifier_apply(modifier='melt')
    m = o.modifiers.new('soften', 'SMOOTH'); m.factor = .5; m.iterations = 8
    bpy.ops.object.modifier_apply(modifier='soften')
    m = o.modifiers.new('fewer', 'DECIMATE'); m.ratio = min(1, 8000 / (2 * len(o.data.polygons)))
    bpy.ops.object.modifier_apply(modifier='fewer')
    for a in ('part', 'kind'):
        if a in o.data.attributes: o.data.attributes.remove(o.data.attributes[a])
    tag(o, 2, 5)
    if 'old' not in o.data.uv_layers: o.data.uv_layers.new(name='old')
hand('hand-near-blade', -.246, (-.264, -.211, 1.310), 1, (-.10, .96, -.26))
hand('hand-near-butt', .098, (.150, -.126, 1.179), -1, (.378, .883, .291))

# Cuffs: bands with crisp rims over the soft ends of the trousers and sleeves
def outline(tree, centre, axis, at, limit, count=72, even=True):
    """How far the surface is from the axis in each direction, evened out."""
    u = axis.orthogonal().normalized(); v = axis.cross(u); start = centre + axis * at; found = []
    for i in range(count):
        a = math.tau * i / count; way = u * math.cos(a) + v * math.sin(a); far, p = None, start
        while (hit := tree.ray_cast(p, way, limit - (p - start).length))[0]:
            p = hit[0] + way * 1e-4; far = (p - start).length
            if limit - far < 1e-3: break
        found.append(far or np.nan)
    found = np.array(found); found = np.where(np.isnan(found), np.nanmedian(found), found)
    if not even: return found
    found = np.minimum(found, 1.22 * np.median(found))
    wide_ = np.maximum.reduce([np.roll(found, k) for k in (-1, 0, 1)])
    return np.mean([np.roll(wide_, k) for k in range(-3, 4)], axis=0)
def band(name, part, centre, axis, rows, rim=None, kind=6):
    """rows: (position along the axis, distance from it per direction). rim: how deep the opening is."""
    u = axis.orthogonal().normalized(); v = axis.cross(u); count = len(rows[0][1]); rows = list(rows)
    at, r = rows[-1]
    nick = np.zeros(count)
    if rim:
        for k in rng.integers(0, count, 5): nick[k] = rng.uniform(.0015, .0035)
        nick = np.maximum.reduce([nick, .6 * np.roll(nick, 1), .5 * np.roll(nick, -1)]) * min(1, rim / .009)
        rows[-1:] = [(at - .0025, r), (at - nick, r - .0022 - nick * .5), (at - nick, r - .010), (at - rim, r - .013), (at - rim, r * .3)]
    else: rows += [(at, r - .02)]
    first, r = rows[0]; rows = [(first, r - .02)] + rows
    bm = bmesh.new(); rings = []
    for at, r in rows:
        at = np.broadcast_to(at, count)
        rings.append([bm.verts.new(centre + axis * at[i] + (u * math.cos(math.tau * i / count) + v * math.sin(math.tau * i / count))
                                   * (r[i] + rng.uniform(-.0004, .0004))) for i in range(count)])
    for a, b in zip(rings, rings[1:]):
        for i in range(count): k = (i + 1) % count; bm.faces.new((a[i], a[k], b[k], b[i]))
    bm.faces.new(rings[0]); bm.faces.new(rings[-1])
    return add_mesh(name, bm, part, kind)
down, trees = Vector((0, 0, -1)), (surface(bottom), surface(legs))
for side in (0, 1):
    rim_ = [v.co for v in legs.data.vertices if abs(v.co.z - .30) < .002 and (v.co.x > -.023) == side]
    centre = Vector([(min(c[k] for c in rim_) + max(c[k] for c in rim_)) / 2 for k in (0, 1)] + [.30])
    top, middle_, low = (outline(t, centre, down, d, .15) for t, d in ((trees[1], -.066), (trees[1], -.002), (trees[0], .03)))
    low = np.maximum(low, middle_)
    print('CUFF', side, centre[:], top.min(), top.max(), low.min(), low.max())
    # Tuck the old rolled end of the trousers in, so that it doesn't show behind the heel
    for v_ in bottom.data.vertices:
        away = Vector((v_.co.x - centre.x, v_.co.y - centre.y))
        if .18 < v_.co.z < .29 and away.y > 0 and .06 < away.length < .16:
            most = np.interp(v_.co.z, (.18, .232, .29), (.135, np.median(low) - .012, np.median(low) - .004))
            most += .04 * max(0, 1 - away.y / .03)      # nothing changes at the sides
            away *= min(1, most / away.length); v_.co.x, v_.co.y = centre.x + away.x, centre.y + away.y
    u = down.orthogonal().normalized(); v = down.cross(u); turns = np.arange(73) * math.tau / 72
    for v_ in legs.data.vertices:
        d = v_.co - centre
        if v_.co.z < .39 and (v_.co.x > -.023) == side:
            a = math.atan2(d.dot(v), d.dot(u)) % math.tau; size = math.hypot(d.x, d.y); t_ = np.clip((.366 - v_.co.z) / .066, 0, 1)
            most = np.interp(a, turns, np.append(top, top[0])) * (1 - t_) + np.interp(a, turns, np.append(middle_, middle_[0])) * t_ + .001
            if size > most: k = 1 - (1 - most / size) * (1 - ramp(v_.co.z, .370, .39)); v_.co.x, v_.co.y = centre.x + d.x * k, centre.y + d.y * k
    for v_ in bottom.data.vertices:      # the same just below the cut
        d = v_.co - centre
        if v_.co.z > .262 and (v_.co.x > -.023) == side:
            a = math.atan2(d.dot(v), d.dot(u)) % math.tau; size = math.hypot(d.x, d.y); t_ = np.clip((.30 - v_.co.z) / .03, 0, 1)
            most = np.interp(a, turns, np.append(middle_, middle_[0])) * (1 - t_) + np.interp(a, turns, np.append(low, low[0])) * t_ + .001
            if size > most: v_.co.x, v_.co.y = centre.x + d.x * most / size, centre.y + d.y * most / size
    band('cuff-legs', 1, centre, down, [(-.068, top + .0045), (-.0655, top + .0065), (-.0003, middle_ + .0065)])
    band('cuff-base', 0, centre, down, [(.0003, middle_ + .0065), (.03, low + .006), ((.074, .060)[side], low + .006)], .012)
tree = surface(torso); arm = torso.data.attributes['arm']; OPENINGS = []      # the filled ends of the sleeves
for name, centre, axis, start, end, narrow in (
        ('sleeve-near-blade', (-.267, -.180, 1.302), (.10, -.96, .26), -.032, .044, .76),
        ('sleeve-near-butt', (.164, -.093, 1.190), (-.378, -.883, -.291), -.03, .046, .78)):
    centre, axis = Vector(centre), Vector(axis).normalized()
    u = axis.orthogonal().normalized(); v = axis.cross(u); turns = np.arange(72) * math.tau / 72
    for _ in range(4):
        r = outline(tree, centre, axis, start, .11); r = np.minimum(r, 1.15 * np.median(r))
        centre = centre + u * float((r * np.cos(turns)).mean()) + v * float((r * np.sin(turns)).mean())
    r = np.clip(r, .92 * np.median(r), 1.1 * np.median(r))
    r = np.mean([np.roll(r, k) for k in range(-6, 7)], axis=0)
    print('SLEEVE', name, centre[:], r.min(), r.max())
    # Keep the old sleeve end inside the new cuff
    for p in torso.data.vertices:
        d = p.co - centre; t = d.dot(axis); flat_ = d - axis * t; size = flat_.length
        way = np.interp(math.atan2(flat_.dot(v), flat_.dot(u)) % math.tau, np.append(turns, math.tau), np.append(r, r[0]))
        if arm.data[p.index].value > .5 and start - .035 < t < end + .01 and .02 < size < way * 1.4:
            fall = np.clip((t - .006) / .03, 0, 1); most = way * (1 - fall + fall * narrow) - .003
            p.co = p.co - flat_ * (1 - min(1, most / size)) * ramp(t, start - .035, start)
    band(name, 2, centre, axis, [(start, r + .002), (start + .002, r + .0045), (.006, r + .0065), (.028, r * (.35 + .65 * narrow) + .0065), (end, r * narrow + .002)], .0018); OPENINGS.append((centre, axis, end))

# Boots: soles with a heel, and laces. (middle, direction from toe to heel)
BOOTS = (((-.179, .001), (.279, .960)), ((.134, .068), (-.528, .849)))
tree = surface(bottom)
for (cx, cy), (ax, ay) in BOOTS:
    middle_, back_, side_ = Vector((cx, cy, .1605)), Vector((ax, ay, 0)).normalized(), Vector((-ay, ax, 0)).normalized()
    u = down.orthogonal().normalized(); v = down.cross(u); COUNT = 160
    r = np.maximum(outline(tree, middle_, down, .001, .19, COUNT, False), outline(tree, middle_, down, -.010, .19, COUNT, False))
    r = np.mean([np.roll(r, k) for k in range(-3, 4)], axis=0) + .0050
    turns = np.arange(COUNT) * math.tau / COUNT
    length = r * (np.cos(turns) * u.dot(back_) + np.sin(turns) * v.dot(back_))
    arch = np.clip((length - .010) / .008, 0, 1) * (length < .066)      # the gap in front of the heel
    band('sole', 0, middle_, down, [(0, r - .0012), (.0012, r), (.0075, r), (.0095, r - .0012), (.0225 - .007 * arch, r - .0012)], kind=7)
    for l_ in (-.070, -.081, -.092):
        path = []
        for w in np.linspace(-.024, .024, 9):
            hit = tree.ray_cast(middle_ + back_ * (l_ + 2.5 * w * abs(w)) + side_ * w + Vector((0, 0, .09)), down)
            if hit[0]: path.append(hit[0] + hit[1] * .001)
        bm = bmesh.new(); rings = []
        for i, p in enumerate(path):
            way = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized(); e1 = way.orthogonal().normalized(); e2 = way.cross(e1)
            rings.append([bm.verts.new(p + (e1 * math.cos(math.tau * k / 6) + e2 * math.sin(math.tau * k / 6)) * .0036) for k in range(6)])
        for a, b in zip(rings, rings[1:]):
            for k in range(6): j = (k + 1) % 6; bm.faces.new((a[k], a[j], b[j], b[k]))
        bm.faces.new(rings[0]); bm.faces.new(rings[-1]); add_mesh('lace', bm, 0, 7)

# Jacket: straight front edges, a waistband and a collar, and the collar of the shirt.
# Each is a thick strip of cloth: a grid of points on its outside, closed at the back
def strip(name, grid, thick, kind=6, inside=None):
    grid = np.array(grid, float); rows_, columns = grid.shape[:2]
    across_, along_ = np.gradient(grid, axis=0), np.gradient(grid, axis=1)
    n_ = np.cross(across_, along_); n_ /= np.maximum(np.linalg.norm(n_, axis=2, keepdims=True), 1e-9)
    if (n_ * (inside(grid) if inside else grid - np.array((*NECK, 1.4)))).sum() < 0: n_ = -n_
    back_ = grid - n_ * thick
    rim = np.zeros((rows_, columns), bool); rim[[0, -1]] = True; rim[:, [0, -1]] = True
    bm = bmesh.new()
    front_, back_ = ([[bm.verts.new(p) for p in row] for row in g] for g in (np.where(rim[..., None], grid - n_ * .0024, grid), back_))
    for g in (front_, back_):
        for i in range(rows_ - 1):
            for k in range(columns - 1): bm.faces.new((g[i][k], g[i][k + 1], g[i + 1][k + 1], g[i + 1][k]))
    loop = [(0, k) for k in range(columns)] + [(i, columns - 1) for i in range(1, rows_)] \
        + [(rows_ - 1, k) for k in range(columns - 2, -1, -1)] + [(i, 0) for i in range(rows_ - 2, 0, -1)]
    for (i, k), (j, l_) in zip(loop, loop[1:] + loop[:1]): bm.faces.new((front_[i][k], front_[j][l_], back_[j][l_], back_[i][k]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    m = bpy.data.meshes.new(name); bm.to_mesh(m); bm.free(); whole = bpy.data.objects.new(name, m); scene.collection.objects.link(whole)
    for part, low, high in ((2, 1.10, 1.57), (3, 1.57, None)): cut(whole, low, high, name, part, kind)
    bpy.data.objects.remove(whole)
def even(values, reach):
    values = np.asarray(values, float); first, last = values[0], values[-1]      # the ends keep their place
    padded = np.concatenate((2 * first - values[reach:0:-1], values, 2 * last - values[-2:-reach - 2:-1]))
    return np.mean([padded[k:k + len(values)] for k in range(2 * reach + 1)], axis=0)
trees_ = surface(torso), surface(shoulders)
# Front edges: x of the inner and the outer side
FRONTS = ((-.092, -.122), (-.018, .012))
for i, (inner_, outer_) in enumerate(FRONTS):
    heights = np.linspace(1.106, 1.606, 60); columns = []
    for x_ in np.linspace(inner_, outer_, 7):
        found = []
        for h in heights:
            hits = [t.ray_cast(Vector((x_, -.3, h)), Vector((0, 1, 0)))[0] for t in trees_]
            if h > 1.13 and h < 1.33 or not any(hits):     # behind an arm or the axe: start closer
                hits = [t.ray_cast(Vector((x_, -.17, h)), Vector((0, 1, 0)))[0] for t in trees_]
            hits = [p.y for p in hits if p]; found.append(min(hits) if hits else found[-1])
        columns.append(even(found, 7))
    depth_ = np.array(columns); depth_ = .5 * depth_ + .5 * depth_.min(0)        # flatter than the cloth under it
    for o in (torso, shoulders):         # the cloth stays behind the edge
        for v in o.data.vertices:
            aside = max(0, (v.co.x - max(inner_, outer_)), min(inner_, outer_) - v.co.x)
            if aside < .018 and -.21 < v.co.y < 0:
                limit = np.interp(v.co.z, heights, depth_.max(0)) - .001
                if v.co.y < limit: v.co.y += (limit - v.co.y) * (1 - aside / .018)
    strip('front', [[(x_, depth_[k][j] - .0055, h) for j, h in enumerate(heights)] for k, x_ in enumerate(np.linspace(inner_, outer_, 7))],
          .014, inside=lambda g: np.array((0, -1, 0)))
# Waistband
middle_ = Vector((-.05, .03, 0)); angles = np.radians(np.linspace(-1, 361, 181)); found = []
start_, end_ = (math.atan2(FRONTS[1][1] - .012 - middle_.x, .13), math.tau + math.atan2(FRONTS[0][1] + .012 - middle_.x, .13))
angles = np.linspace(start_, end_, 170)
for a in angles:
    way = Vector((math.sin(a), -math.cos(a), 0))
    hits = [trees_[0].ray_cast(middle_ + Vector((0, 0, h)), way) for h in (1.108, 1.118, 1.128, 1.138, 1.148)]
    found.append(np.percentile([k[3] for k in hits if k[0]], 70))
found = even(found, 5); arm = torso.data.attributes['arm']
for v in torso.data.vertices:
    d = v.co - middle_; a = math.atan2(d.x, -d.y); a += math.tau * (a < angles[0])
    if arm.data[v.index].value < .5 and v.co.z < 1.166:
        size = math.hypot(d.x, d.y); most = np.interp(a, angles, found) + .003
        if size > most and size < most + .05:
            k = 1 - (1 - most / size) * (1 - ramp(v.co.z, 1.152, 1.166)); v.co.x, v.co.y = middle_.x + d.x * k, middle_.y + d.y * k
strip('waistband', [[(middle_.x + math.sin(a) * (r_ + out_), middle_.y - math.cos(a) * (r_ + out_), h) for a, r_ in zip(angles, found)]
                    for h, out_ in ((1.1045, .002), (1.108, .0055), (1.120, .0065), (1.136, .0065), (1.149, .0055), (1.153, .002))], .016)
# Collars, from the left front round the back to the right front. Per place along the collar:
# angle, distance from the neck and height of the fold at the top, then angle and distance of the outer edge.
# Angles are clockwise from the front, seen from below
def cloth_at(a, r):
    p = trees_[1].ray_cast(Vector((NECK[0] + r * math.sin(a), NECK[1] - r * math.cos(a), 1.80)), down)[0]
    return p.z if p else 1.56
def collar(name, shape, lift, stand, rows_, drop=None):
    t = np.linspace(0, 1, rows_); at_ = np.linspace(0, 1, len(shape)); shape = np.array(shape, float)
    a1, r1, z1, a2, r2 = (even(np.interp(t, at_, shape[:, k]), 3) for k in range(5)); columns = []
    a1, a2 = np.radians(a1), np.radians(a2)
    falls = even([cloth_at(a, r_) for a, r_ in zip(a2, r2)], 3) + lift if drop is None else z1 - drop
    for q in (-1, -.5, -.15, 0, .1, .2, .3, .4, .5, .6, .7, .8, .9, 1):
        if q < 0: a, r_, z_ = a1, r1 - .0035 * min(1, -q * 4), z1 + stand * q * (.06 + .94 * np.sin(np.pi * t) ** .7)   # stands up along the neck
        else:
            a = a1 + (a2 - a1) * q; r_ = r1 + (r2 - r1) * q + .004 * math.sin(math.pi * min(1, q * 2.5)) * (q < .4)
            z_ = z1 + (falls - z1) * (.35 * q + .65 * q * q) if q else z1
            under = np.array([cloth_at(b, c) for b, c in zip(a, r_)]); under = np.maximum(under, even(under, 3)) + lift
            if q: z_ = np.maximum(z_, under)
        columns.append(np.stack([NECK[0] + r_ * np.sin(a), NECK[1] - r_ * np.cos(a), z_ + 0 * a], 1))
    ends = ramp(np.minimum(t, 1 - t), .02, .12)[None, :, None]      # thinner at the tips, where it folds sharply
    strip(name, columns, .0055 + (.0075 if lift > .01 else .0035) * ends, inside=lambda g: np.array((0, 0, 1.)))
collar('jacket-collar', [(14, .122, 1.606, 46, .176), (45, .108, 1.638, 72, .164), (90, .090, 1.670, 94, .134), (135, .088, 1.690, 138, .130),
                         (180, .088, 1.697, 180, .112), (225, .088, 1.690, 222, .130), (270, .091, 1.670, 266, .137),
                         (315, .114, 1.638, 287, .170), (339, .130, 1.606, 306, .186)], .0105, .04, 100)
collar('shirt-collar', [(-4, .100, 1.612, 14, .136), (40, .088, 1.644, 48, .112), (90, .070, 1.678, 90, .087), (180, .074, 1.706, 180, .087),
                        (270, .074, 1.678, 270, .089), (315, .086, 1.648, 308, .114), (350, .102, 1.612, 332, .142)], .004, .03, 90, .026)

# A carved collar is one piece with the neck: fill the gaps between the layers
turns_ = np.linspace(0, 360, 90, endpoint=False)
at_neck = lambda shape, k: even(np.interp(turns_, shape[0], shape[k]), 4)
shirt_ = ((-10, 0, 40, 90, 180, 270, 315, 350, 370), (.100,) * 2 + (.088, .070, .074, .074, .086, .102, .100), (1.612,) * 2 + (1.644, 1.678, 1.706, 1.678, 1.648, 1.612, 1.612))
jacket_ = ((-21, 14, 45, 90, 135, 180, 225, 270, 315, 339, 374), (.128, .122, .108, .090, .088, .088, .088, .091, .114, .130, .122), (1.606, 1.606, 1.638, 1.670, 1.690, 1.697, 1.690, 1.670, 1.638, 1.606, 1.606))
bm = bmesh.new(); rings = []
open_ = .072 + .06 * ramp(180 - np.abs(turns_ - 180), 22, 55)      # it stays behind the shirt at the throat
sink = .008 * (1 - ramp(180 - np.abs(turns_ - 180), 30, 80))       # and fades in from there
for r_, z_ in ((.045 + 0 * turns_, at_neck(shirt_, 2) - .004), (np.minimum(at_neck(shirt_, 1) - .001, open_), at_neck(shirt_, 2) - .0035 - sink),
               (np.minimum(at_neck(jacket_, 1) + .001, open_ + .004), at_neck(jacket_, 2) - .003 - sink), (np.minimum(at_neck(jacket_, 1) - .006, open_), 1.572 + 0 * turns_)):
    rings.append([bm.verts.new((NECK[0] + a * math.sin(math.radians(t)), NECK[1] - a * math.cos(math.radians(t)), b)) for t, a, b in zip(turns_, r_, z_)])
for low, high in zip(rings, rings[1:]):
    for i in range(90): k = (i + 1) % 90; bm.faces.new((low[i], low[k], high[k], high[i]))
bm.faces.new(rings[0]); bm.faces.new(rings[-1]); add_mesh('collar-fill', bm, 3, 6)

# Plinth: turned mouldings, and a plate that marks the front
profile = [(0, 0), (.4, 0), (.4, .036), (.392, .044), (.372, .05), (.366, .06), (.366, .092),
           (.372, .102), (.39, .108), (.396, .114), (.396, .13), (.387, .139), (0, .139)]
bm = bmesh.new(); SEGMENTS = 72; rings = []
for r, z in profile[1:-1]:
    rings.append([bm.verts.new((r * math.sin(math.tau * i / SEGMENTS), r * math.cos(math.tau * i / SEGMENTS), z))
                  for i in range(SEGMENTS)])
for low, high in zip(rings, rings[1:]):
    for i in range(SEGMENTS):
        k = (i + 1) % SEGMENTS; bm.faces.new((low[i], low[k], high[k], high[i]))
bm.faces.new(rings[0]); bm.faces.new(rings[-1])
add_mesh('plinth', bm, 0, 1)
bm = bmesh.new(); box((.2, .03, .05), (0, -.368, .076))
bmesh.ops.bevel(bm, geom=bm.edges[:], offset=.004, segments=2, affect='EDGES')
add_mesh('plate', bm, 0, 2)

select(*objects); bpy.ops.object.join(); o = bpy.context.object
bpy.ops.object.shade_smooth_by_angle(angle=math.radians(40))
kinds = np.empty(len(o.data.polygons), int); o.data.attributes['kind'].data.foreach_get('value', kinds)
for k in np.flatnonzero(kinds == 4): o.data.polygons[k].use_smooth = False  # keep the facets
o.data.uv_layers.new(name='UVMap'); o.data.uv_layers.active = o.data.uv_layers['UVMap']
o.data.uv_layers['UVMap'].active_render = True

# ---------------------------------------------------------------- texture layout
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=.002)
# Where cloth folds over itself, two layers can land on the same spot. Lay those out again
scene.tool_settings.use_uv_select_sync = True
for turn, limit in enumerate((35, 20, 8)):
    bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.select_overlap()
    bpy.ops.uv.smart_project(angle_limit=math.radians(limit), island_margin=.002)
    bpy.ops.object.mode_set(mode='OBJECT')
    # Move them off the rest until everything is packed. Their size is evened out then
    again = np.empty(len(o.data.polygons), bool); o.data.polygons.foreach_get('select', again)
    print('OVERLAP', again.sum())
    corners = np.empty(len(again), int); o.data.polygons.foreach_get('loop_total', corners)
    uv = np.empty(len(o.data.loops) * 2); o.data.uv_layers['UVMap'].data.foreach_get('uv', uv); uv = uv.reshape(-1, 2)
    uv[np.repeat(again, corners), 0] += 2 * (turn + 1)
    o.data.uv_layers['UVMap'].data.foreach_set('uv', uv.ravel())
    bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT'); scene.tool_settings.use_uv_select_sync = False
bpy.ops.uv.select_all(action='SELECT'); bpy.ops.uv.average_islands_scale()
bpy.ops.object.mode_set(mode='OBJECT')
# The head gets twice the detail, because players look at the face
count = len(o.data.polygons)
part = np.empty(count, int); o.data.attributes['part'].data.foreach_get('value', part)
loops = np.empty(count, int); o.data.polygons.foreach_get('loop_total', loops)
uv = np.empty(len(o.data.loops) * 2); o.data.uv_layers['UVMap'].data.foreach_get('uv', uv); uv = uv.reshape(-1, 2)
uv[np.repeat(part, loops) == 3] *= 1.9
o.data.uv_layers['UVMap'].data.foreach_set('uv', uv.ravel())
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.uv.select_all(action='SELECT')
bpy.ops.uv.pack_islands(rotate=True, scale=True, margin=.0025, shape_method='CONCAVE')
bpy.ops.object.mode_set(mode='OBJECT')

# ---------------------------------------------------------------- hair
# Cut in once the texture is laid out, or every groove would get its own patch of it.
# Locks run from the crown, and their tips break up the edge at the forehead
def strands(x, y, z, count):
    """Rounded locks with sharp grooves between them, 0 to 1. Each has its own width and height."""
    a = np.arctan2(x + .045, y - .03); a = a + .07 * np.sin(38 * z + 2 * a) + .03 * np.sin(95 * z + 5 * a + 1)
    shift, high = np.random.default_rng(count).random((2, count)); shift = .6 * (shift - .5)
    q = (a / math.tau % 1) * count; i = np.floor(q).astype(int)
    i = i - (q < i + shift[i % count]) + (q > i + 1 + shift[(i + 1) % count])
    low = i + shift[i % count]; t = np.clip((q - low) / (i + 1 + shift[(i + 1) % count] - low), 0, 1)
    return (1 - (2 * t - 1) ** 2) * (.6 + .4 * high[i % count])
def from_face(image, across, z):
    i, k = np.clip((z - FACE_LOW) / FACE_STEP, 0, image.shape[0] - 1.01), np.clip((across - FACE_LEFT) / FACE_STEP, 0, image.shape[1] - 1.01)
    a, b = i.astype(int), k.astype(int); i, k = i - a, k - b
    return (image[a, b] * (1 - i) + image[a + 1, b] * i) * (1 - k) + (image[a, b + 1] * (1 - i) + image[a + 1, b + 1] * i) * k
def find_hair():
    m = o.data; v = points(m); x, y, z = v.T; way = points(m, 'normal')
    corner = np.empty(len(m.loops), int); m.loops.foreach_get('vertex_index', corner)
    uv = np.empty(len(m.loops) * 2); m.uv_layers['old'].data.foreach_get('uv', uv); uv = uv.reshape(-1, 2) % 1
    light = pixels[(uv[:, 1] * high_px).astype(int) % high_px, (uv[:, 0] * wide_px).astype(int) % wide_px] ** (1 / 2.2)
    light = np.bincount(corner, light, len(v)) / np.maximum(1, np.bincount(corner, minlength=len(v)))
    across = x * FACE_SIDE.x + y * FACE_SIDE.y; front = ramp(way @ np.array(FACE_WAY), .25, .55)
    # Only the head: collars are as high as the lowest hair
    faces = np.empty((3, len(m.polygons)), int); m.attributes['part'].data.foreach_get('value', faces[0]); m.attributes['kind'].data.foreach_get('value', faces[1])
    m.polygons.foreach_get('loop_total', faces[2]); own = np.repeat((faces[0] == 3) & (faces[1] == 0), faces[2])
    own = np.bincount(corner, own, len(v)) > 0
    lock = .7 * strands(x, y, z, 19) + .3 * strands(x, y, z, 47)
    light = light + (from_face(face_soft, across, z - .012 * (lock - .5)) - light) * front
    in_face = 1 - ramp(np.hypot((across + .040) / .078, (z - 1.745) / .088), .9, 1.02)
    hair = (1 - ramp(light, .44, .55)) * ramp(z, 1.690, 1.705) * (1 - in_face * front)
    thin = ramp(z, 1.862, 1.880) * ramp(y + .035 * lock, -.082, -.050)      # combed back from the forehead
    hair = np.maximum(hair, thin) * own; spread = neighbours(m)
    for _ in range(2): hair = hair + .5 * (spread(hair[:, None])[:, 0] - hair)
    return v, way, hair, lock, spread
for _ in range(3):
    hair = find_hair()[2]; bm = bmesh.new(); bm.from_mesh(o.data); bm.verts.ensure_lookup_table()
    bmesh.ops.triangulate(bm, faces=list({f for k in bm.verts if hair[k.index] > .02 for f in k.link_faces}))
    long_ = [e for e in bm.edges if max(hair[k.index] for k in e.verts) > .02 and e.calc_length() > .0030]
    new = bmesh.ops.subdivide_edges(bm, edges=long_, cuts=1)['geom']
    bmesh.ops.triangulate(bm, faces=[f for f in new if isinstance(f, bmesh.types.BMFace)]); bm.to_mesh(o.data); bm.free()
v, way, hair, lock, spread = find_hair(); x, y, z = v.T
for _ in range(10): way = way + .6 * (spread(way) - way)
way /= np.maximum(np.linalg.norm(way, axis=1, keepdims=True), 1e-6)
deep = hair * ramp(np.hypot(x + .045, y - .03), .004, .035) * (1 - .6 * ramp(y, .05, .09))        # the back has locks already
lift = (.0015 * hair + deep * (.0078 * (strands(x, y, z, 19) - .5) + .0018 * (strands(x, y, z, 47) - .5)))[:, None]
for _ in range(2): lift = lift + .4 * (spread(lift) - lift)
# The tuft at the front is a step up from the bare skin beside it. Seen from below it would stand alone, so even it out
top = (ramp(z, 1.845, 1.870) * ramp(-y, -.02, .02) * hair.clip(.3, 1))[:, None]; lift = lift * (1 - .45 * top); even_ = v.copy()
for _ in range(60): even_ = even_ + .5 * top * (spread(even_) - even_)
v = v + top * (even_ - v)
o.data.vertices.foreach_set('co', (v + way * lift).ravel())
o.data.attributes.new('hair', 'FLOAT', 'POINT').data.foreach_set('value', hair)
o.data.update()

# ---------------------------------------------------------------- baking
scene.render.engine = 'CYCLES'; scene.render.bake.margin = 10
cycles = bpy.context.preferences.addons['cycles'].preferences
try:
    cycles.compute_device_type = 'OPTIX'; cycles.get_devices()
    for d in cycles.devices: d.use = d.type == 'OPTIX'
    if any(d.use for d in cycles.devices): scene.cycles.device = 'GPU'
except TypeError: pass

mat = bpy.data.materials.new('bake'); mat.use_nodes = True
n, l = mat.node_tree.nodes, mat.node_tree.links
bsdf = next(x for x in n if x.type == 'BSDF_PRINCIPLED'); out = next(x for x in n if x.type == 'OUTPUT_MATERIAL')
emit = n.new('ShaderNodeEmission'); target = n.new('ShaderNodeTexImage'); n.active = target
o.data.materials.clear(); o.data.materials.append(mat)
o.data.polygons.foreach_set('material_index', [0] * len(o.data.polygons))
geo = n.new('ShaderNodeNewGeometry')
old_uv = n.new('ShaderNodeUVMap'); old_uv.uv_map = 'old'
old = n.new('ShaderNodeTexImage'); old.image = old_image; l.new(old_uv.outputs[0], old.inputs[0])
ao = n.new('ShaderNodeAmbientOcclusion'); ao.samples = 1; ao.inputs['Distance'].default_value = .16
fine = n.new('ShaderNodeAmbientOcclusion'); fine.samples = 1; fine.inputs['Distance'].default_value = .025
edge = n.new('ShaderNodeAmbientOcclusion'); edge.samples = 1; edge.inside = True; edge.inputs['Distance'].default_value = .012
kind = n.new('ShaderNodeAttribute'); kind.attribute_name = 'kind'
packed = n.new('ShaderNodeCombineColor')
both = n.new('ShaderNodeCombineColor')
for i, name in enumerate(('light', 'new', 'fold')):
    a = n.new('ShaderNodeAttribute'); a.attribute_name = name; l.new(a.outputs['Fac'], both.inputs[i])
for i, x in enumerate((ao, fine, edge)): l.new(x.outputs['AO'], packed.inputs[i])

locks = n.new('ShaderNodeAttribute'); locks.attribute_name = 'hair'

def bake(name, socket, samples=1, data=True):
    image = bpy.data.images.new(name, SIZE, SIZE, float_buffer=True)
    image.colorspace_settings.name = 'Non-Color' if data else 'sRGB'
    target.image = image; n.active = target; scene.cycles.samples = samples
    if socket:
        l.new(socket, emit.inputs['Color']); l.new(emit.outputs[0], out.inputs['Surface'])
    else: l.new(bsdf.outputs[0], out.inputs['Surface'])
    bpy.ops.object.bake(type='EMIT' if socket else 'NORMAL')
    p = np.empty(SIZE * SIZE * 4, np.float32); image.pixels.foreach_get(p); return p.reshape(-1, 4)[:, :3]

position = bake('position', geo.outputs['Position'])
normal = bake('normal', geo.outputs['Normal'])
occlusion = bake('occlusion', packed.outputs[0], 96)
kinds = np.rint(bake('kinds', kind.outputs['Fac'])[:, 0]).astype(int)
tone = bake('tone', old.outputs['Color']).mean(1) ** (1 / 2.2)
clothing = bake('clothing', both.outputs[0])
hair = np.clip(bake('hair', locks.outputs['Fac'])[:, 0], 0, 1)
worn_cloth = (clothing[:, 1] > .5) & (clothing[:, 2] > .02)
throat = np.where(clothing[:, 2] < .02, np.clip(clothing[:, 1], 0, 1), 0); tone = tone + (.36 ** (1 / 2.2) - tone) * throat
fold = np.where(worn_cloth & (clothing[:, 2] > 0), (clothing[:, 2] - .5) / 20, 0)
level = np.clip(clothing[:, 0], 0, 1) ** (1 / 2.2)
for low, high, value in ((0, 1.1, .50), (1.1, 2, .56)):
    here = worn_cloth & (position[:, 2] > low) & (position[:, 2] <= high)
    tone[here] = value + .4 * np.clip(level[here] - np.median(level[here]), -.15, .15)
x, y, z = position.T; nx, ny, nz = normal.T
wide, near, inner = occlusion.T

# ---------------------------------------------------------------- painting
def step(v, lo, hi):
    t = np.clip((v - lo) / (hi - lo), 0, 1); return t * t * (3 - 2 * t)
def noise(scale, octaves=4, seed=0, stretch=(1, 1, 1)):
    """Fractal noise from the 3D position, 0 to 1. It continues from piece to piece."""
    total, weight = np.zeros(len(x), np.float32), 0
    for k in range(octaves):
        table = np.random.default_rng(seed * 31 + k).random((64, 64, 64), np.float32)
        p = position * (np.array(stretch) * scale * 2 ** k) + 17.3 * (k + 1)
        i = np.floor(p).astype(int); f = (p - i).astype(np.float32); f = f * f * (3 - 2 * f)
        value = 0
        for c in range(8):
            d = [(c >> a) & 1 for a in range(3)]
            w = np.prod([f[:, a] if d[a] else 1 - f[:, a] for a in range(3)], axis=0)
            value = value + w * table[tuple((i[:, a] + d[a]) & 63 for a in range(3))]
        total += value * .5 ** k; weight += .5 ** k
    return total / weight
def line(distance, width, soft=.0015): return 1 - step(np.abs(distance), width, width + soft)
def rounded_box(u, v, w, h, r):
    a, b = np.abs(u) - w + r, np.abs(v) - h + r
    return np.hypot(np.maximum(a, 0), np.maximum(b, 0)) + np.minimum(np.maximum(a, b), 0) - r

# The repaired face, and hair
across_, facing = x * FACE_SIDE.x + y * FACE_SIDE.y, nx * FACE_WAY.x + ny * FACE_WAY.y
from_front = lambda image: from_face(image, across_, z)
skull = (kinds == 0) & (z > 1.60) & ~worn_cloth
front_on = step(facing, .25, .55) * skull * (1 - throat)
tone = tone + (from_front(face_tone) - tone) * front_on
features = from_front(face_fine) * front_on; hollows = from_front(face_broad) * front_on
hair = hair * skull
edge_ = front_on * step(z, 1.72, 1.735) * np.maximum(step(z, 1.797, 1.812), step(np.hypot((across_ + .040) / .078, (z - 1.745) / .088), .84, .96))
edge_ = np.maximum(edge_, hair * step(tone, .42, .52))
tone = tone + ((.40 * hair + np.maximum(tone, .60) * (1 - hair)) - tone) * edge_
features = features * (1 - .8 * edge_); hollows = hollows * (1 - edge_)
lock = (.7 * strands(x, y, z, 19) + .3 * strands(x, y, z, 47) - .52) * 1.3 * hair

buckle, axe, hands, cuffs = kinds == 3, kinds == 4, kinds == 5, kinds == 6
soles = kinds == 7
cloth = (kinds == 0) | cuffs
figure, plinth, metal = cloth | buckle | axe | hands | soles, kinds == 1, kinds == 2
tone = np.where(buckle, .6, np.where(axe, .56, np.where(hands, .615, tone)))
from_neck = np.hypot(x - NECK[0], y - NECK[1])
coat = cloth & ((z < 1.57) | cuffs | worn_cloth & (z < 1.70) & (from_neck > .08))
tone = np.where(soles, .5, tone)
for low, high in ((0, 1.1), (1.1, 1.57), (1.57, 1.8)):  # cuffs are as light as the cloth beside them
    level = (z > low) & (z < high)
    tone = np.where(cuffs & level, np.median(tone[(kinds == 0) & level & (z > .4) & (z < 1.60)]), tone)
front, back = step(-ny, .25, .6), step(ny, .25, .6)
height = np.zeros(len(x), np.float32)   # relief, about -1 to 1
paint = np.ones(len(x), np.float32)     # multiplies the colour

# Trousers
on_legs = cloth & (z > .3005) & (z < 1.0995)
gap = -.055 + .03 * (1 - z) / .65
side = np.where(x < gap, 0, 1)
middle, depth = np.zeros(len(x)), np.zeros(len(x))
for s in (0, 1):
    levels = np.linspace(.36, .94, 30); rows = [x[on_legs & (side == s) & (np.abs(z - h) < .012)] for h in levels]
    # A gentle curve, so that the crease hangs straight
    fit = np.polyfit(levels, [(row.min() + row.max()) / 2 for row in rows], 2)
    middle[side == s] = np.polyval(fit, z[side == s])
    # The knees bend, so front to back the middle has to follow the leg closely
    heights = np.linspace(.32, 1.04, 37)
    rows = [y[on_legs & (side == s) & (np.abs(z - h) < .012)] for h in heights]
    centres = [np.percentile(row, (3, 97)).mean() for row in rows]
    centres = np.convolve(np.pad(centres, 3, 'edge'), np.ones(7) / 7, 'valid')
    depth[side == s] = np.interp(z[side == s], heights, centres)
def dress(mask, relief=0., colour=1.):
    global height, paint
    mask = mask * on_legs
    height = height + mask * relief; paint = paint * (1 + mask * (colour - 1))
wobble, erosion = noise(55, 3, 40) - .5, step(noise(20, 4, 41), .28, .62)
def carve(distance, mask, width=.0022, where=None):
    """A chiselled groove: soft shadow, never black, uneven and partly worn away, with rubbed edges."""
    global height, paint
    mask = mask * (on_legs if where is None else where) * (.35 + .65 * erosion)
    d = np.abs(distance + .004 * wobble)
    cut = (1 - step(d, 0, width * 2)) * mask
    lip = line(d - width * 2.4, width * .3, width * 1.3) * mask
    height = height - 1.3 * cut + .3 * lip
    paint = paint * (1 - .40 * cut) * (1 + .13 * lip)
u = x - middle
# Each leg is a little lighter in front than behind. It follows the
# middle of the leg, because the surface itself is too uneven
behind = y - depth
dress(1 - step(behind, -.05, .05), 0, 1.07)
dress(step(behind, -.05, .05), 0, .93)
# Turned-up cuffs
dress(1 - step(z, .362, .366), .3, 1)
# Belt and fly
belt = step(z, 1.044, 1.047) * (1 - step(z, 1.085, 1.088))
dress(belt, .8, .95)
carve(z - 1.0435, 1, .0018); carve(z - 1.0885, 1, .0018)
curve = np.where(z > .985, 0, -(.985 - z) * .6)
carve(x - gap - .001, front * step(z, .955, .96) * (1 - belt))
carve(x - gap - .027 - curve, front * step(z, .97, .98) * (1 - belt))

# Shirt front: a straight carved strip with buttons. The old texture
# has a jagged white line here
shirt = (kinds == 0) & (x > -.092) & (x < -.018) & (y < 0) & (z > 1.1005) & (z < 1.62) & (ny < -.2)
tone = np.where(shirt, .40 + .15 * (np.clip(tone, .2, .5) - .35), tone)
strip = x + .055
for h in (1.14, 1.22, 1.30, 1.38, 1.46, 1.54):
    d = np.hypot(strip, z - h)
    button, rim = (1 - step(d, .0045, .006)) * shirt, line(d - .0068, .0008, .0015) * shirt
    height = height + button * .8 - rim * .8; paint = paint * (1 + .2 * button) * (1 - .28 * rim)

# Shoes: pale worn toes, dark soles and laces
shoes = figure & (z < .2995)
paint = np.where(shoes & ~cuffs, paint * np.where(soles & (z < .1612), .75, 1), paint)
upper = shoes & (kinds == 0)
for i, ((cx, cy), (ax, ay)) in enumerate(BOOTS):
    mine = upper & ((x > -.04) == i)
    along_, side_ = (x - cx) * ax + (y - cy) * ay, (y - cy) * ax - (x - cx) * ay
    carve(along_ + .110 - 6 * side_ ** 2, 1, .0026, mine)                       # toe cap
    carve(along_ - .075 - .5 * (z - .16), 1, .0026, mine)                       # heel
    toe = mine * step(-along_, .112, .138)
    paint = paint * (1 + .10 * toe)
    carve(z - .1675, 1, .002, mine)                                             # seam above the sole
# The cuffs that stay on the base match the front and back of the legs above
paint = np.where(shoes & cuffs, paint * (.99 + .14 * step(-ny, -.6, .6)), paint)

# Stone. The old texture only says how light each area is
grain, cloud, blotch = noise(260, 3, 1), noise(9, 5, 2), noise(3.2, 4, 3)
warp = noise(5, 3, 4)
veins = 1 - step(np.abs(noise(4.5, 5, 6) + .25 * (warp - .5) - .5), .002, .017)
veins = veins * step(noise(2.6, 2, 7), .42, .6)
# Flat chisel cuts over the clothes: each cell is a small plane with its own tilt.
# Those that face up are a little lighter
cell, table = position / .026, np.random.default_rng(60).random((32, 32, 32, 6), np.float32)
nearest, facet, slope = np.full(len(x), 9, np.float32), np.zeros(len(x), np.float32), np.zeros(len(x), np.float32)
base = np.floor(cell - .5).astype(int)
for c in range(8):
    i = base + [(c >> a) & 1 for a in range(3)]
    t = table[tuple((i & 31).T)]; d = (cell - i - .5 - .7 * (t[:, :3] - .5)).astype(np.float32)
    distance = (d * d).sum(1); closer = distance < nearest
    nearest = np.where(closer, distance, nearest); slope = np.where(closer, t[:, 5] - .5, slope)
    facet = np.where(closer, (d * (t[:, 3:] - .5)).sum(1), facet)
cut_ = np.where(coat & ~shirt, 1, 0) * (.4 + .6 * step(noise(7, 3, 61), .35, .65))
height = height + 1.5 * facet * cut_; paint = paint * (1 + (.05 * slope + .09 * facet) * cut_)
# One block of stone: only shadow separates the parts. The face keeps the light and dark that shape it
skin = front_on * (1 - hair)
lit = 1 + .24 * skull * step(facing, -.2, .95) * step(z, 1.63, 1.68)     # the lamp hangs behind the face
lip_ = (1 - step(np.hypot((across_ + .040) / .040, (z - 1.713) / .016), .6, 1.3)) * skin      # stubble would look like a moustache
tone = .60 + skin * .55 * np.clip(tone - np.median(tone[skin > .5]), -.25, .10) * (1 - .6 * lip_) - .055 * shirt - .02 * belt * on_legs
shade = np.where(figure, np.clip(tone, .18, .95), .0)
shade = np.where(figure, .10 + .78 * shade ** 1.35, shade)
shade = np.where(plinth, .46, shade); shade = np.where(metal, .62, shade)
calm = .30        # stains would hide the shape
shade = shade * (1 + .5 * calm * (cloud - .5)) * (1 + .35 * calm * (blotch - .5)) * (1 + .42 * (grain - .5))
shade = shade * (1 + np.where(fold > 0, .30, .34) * np.clip(fold / .010, -1.4, .45))
shade = shade * (1 + .38 * lock) 
shade = np.where(hands, shade * (.50 + .54 * step(near, .45, .95)) * (1 + .10 * step(nz, .1, .9)), shade)
shade = shade * (1 + 1.6 * np.clip(features * 1.9, -.36, .12)) * (1 + 1.0 * np.clip(hollows, -.22, .04) * (1 - .8 * lip_) * (1 - hair)) * lit * np.where(cuffs & (z > 1.575), .96, 1)
height = height + 2.0 * lock + 9 * np.clip(features, -.12, .12)
# The axe and hands are the palest parts below the face: bring them closer to the rest
pale = figure & (z > .31) & (z < 1.5) & (tone > .62)
shade = np.where(pale, shade * (.74 + .5 * (noise(24, 4, 31) - .5)), shade)
face = skull & (hair < .5)
veins = np.where(shirt | skull, 0, veins) * .45
shade = shade + veins * np.where(face, .03, .13)
shade = shade * paint
# The ends of the sleeves are solid stone. The hand shades them so much that they would look like holes
for centre, axis, end in OPENINGS:
    along_ = (x - centre.x) * axis.x + (y - centre.y) * axis.y + (z - centre.z) * axis.z - end
    inside_ = cuffs & (np.abs(along_) < .0045) & (np.hypot(np.hypot(x - centre.x, y - centre.y), z - centre.z) < .10)
    wide, near = np.where(inside_, .55 + .45 * wide, wide), np.where(inside_, .5 + .5 * near, near)
# Painted shading: dark hollows, rubbed bright edges
shade = shade * (.30 + .70 * step(wide, .1, .92)) * (.42 + .58 * step(near, .3, .93))
joint = np.min([np.abs(z - c) for c in CUTS], axis=0)
worn = step(.62 - inner, 0, .25) * step(joint, .008, .016)
shade = shade + worn * np.where(cuffs, .03, .11) * step(noise(40, 3, 8), .3, .6)
# Dust on top, rain streaks and dirt running down
shade = shade * (1 + .16 * step(nz, .5, 1))
shade = np.where(pale, shade * (.45 + .55 * step(near, .55, .97)), shade)
streak = step(noise(24, 3, 9, (1, 1, .09)), .42, .92) * (1 - np.abs(nz))      # rain, from the shoulders down
shade = shade * (1 - .22 * streak * np.where(face, .3, 1))
grime = step((1 - near) + .6 * (blotch - .5), .35, .75)
# A faint, uneven joint at each cut, with a few chips knocked out of it
wander = noise(45, 3, 33)
ankle = z < .35            # a clean cut there
gap_ = 1 - step(joint, .0005, .001 + .006 * np.where(ankle, .15, step(wander, .35, .7)))
chipped = (1 - step(joint, .002, .009)) * step(noise(70, 2, 34), .62, .7) * ~ankle
shade = shade * np.where(figure, (1 - .14 * gap_) * (1 - .1 * chipped), 1)
# The cuts are freshly broken stone: clean, and a little paler than the weathered outside
cap = figure & (np.abs(nz) > .9) & (joint < .002)
broken = noise(55, 4, 32)
outside = np.median(shade[on_legs & ~cap])
fresh = 1.3 * outside * (1 + .5 * (broken - .5) + .25 * (grain - .5)) + .08 * veins
shade = np.where(cap, fresh, shade)
grime = np.where(cap, 0, grime)
shade = np.clip(shade * 1.3, .012, .95)
cool, warm, moss = np.array((.95, .98, 1.0)), np.array((1.0, .93, .82)), np.array((.72, .8, .6))
mix = lambda a, b, t: a + (b - a) * t[:, None]
tint = mix(np.broadcast_to(cool, (len(x), 3)), warm, .30 * step(blotch, .3, .8))
tint = mix(tint, moss, .40 * grime)
tint = np.where(cap[:, None], np.array((.96, .99, 1.0)), tint)
tint = np.where(metal[:, None], np.array((.80, .66, .42)) * (.75 + .5 * cloud[:, None]), tint)
colour = np.clip(shade[:, None] * tint, 0, 1)

# Chisel marks and pits, so that the axe and hands don't look moulded
hewn = np.where(axe | hands | buckle | cuffs, 1, np.where(coat | soles | (z < .2995) & figure, .7, 0))
marks, pits = noise(70, 4, 50) - .5, step(noise(120, 3, 51), .6, .72)
colour = colour * (1 + hewn * (.08 * marks - .04 * pits))[:, None]
chips = step(noise(75, 3, 10), .70, .78)
relief = height * .5 + (grain - .5) * .22 + (cloud - .5) * .25 - chips * np.where(face, 0, .25) - .4 * chipped * figure - veins * .12
relief = np.where(face, relief * .7, relief)
relief = relief + hewn * (.35 * marks - .15 * pits)
relief = np.where(cap, 1.6 * (broken - .5), relief)
rough = np.clip(.62 + .25 * (cloud - .5) + .2 * grime - .18 * worn - .15 * veins, .3, 1)
rough = np.clip(rough + .2 * hewn, 0, 1)
rough = np.where(metal, .42 + .3 * grime, rough)

# ---------------------------------------------------------------- final material
folder = tempfile.mkdtemp()
def save(name, values, data):
    image = bpy.data.images.new(name, SIZE, SIZE)
    image.colorspace_settings.name = 'Non-Color' if data else 'sRGB'
    p = np.ones((SIZE * SIZE, 4), np.float32); p[:, :3] = values
    image.pixels.foreach_set(p.ravel())
    image.filepath_raw = os.path.join(folder, name + '.png'); image.file_format = 'PNG'; image.save()
    return image
relief_image = bpy.data.images.new('relief', SIZE, SIZE, float_buffer=True); relief_image.colorspace_settings.name = 'Non-Color'
p = np.ones((SIZE * SIZE, 4), np.float32); p[:, :3] = relief[:, None]; relief_image.pixels.foreach_set(p.ravel())
new_uv = n.new('ShaderNodeUVMap'); new_uv.uv_map = 'UVMap'
t = n.new('ShaderNodeTexImage'); t.image = relief_image; l.new(new_uv.outputs[0], t.inputs[0])
bump = n.new('ShaderNodeBump'); bump.inputs['Strength'].default_value = .8; bump.inputs['Distance'].default_value = .006
l.new(t.outputs['Color'], bump.inputs['Height']); l.new(bump.outputs[0], bsdf.inputs['Normal'])
bumps = save('statue-normal', bake('bumps', None, 4), True)
colour = save('statue-color', colour, False)
# glTF keeps roughness in green and metalness in blue
rough = save('statue-roughness', np.stack((np.ones(len(x)), rough, np.zeros(len(x))), 1), True)

m = bpy.data.materials.new('Statue'); m.use_nodes = True; m.use_backface_culling = True
n, l = m.node_tree.nodes, m.node_tree.links
b = next(k for k in n if k.type == 'BSDF_PRINCIPLED')
def texture(image):
    t = n.new('ShaderNodeTexImage'); t.image = image; return t.outputs['Color']
l.new(texture(colour), b.inputs['Base Color'])
split = n.new('ShaderNodeSeparateColor'); l.new(texture(rough), split.inputs[0])
l.new(split.outputs['Green'], b.inputs['Roughness']); l.new(split.outputs['Blue'], b.inputs['Metallic'])
bump = n.new('ShaderNodeNormalMap'); l.new(texture(bumps), bump.inputs['Color']); l.new(bump.outputs[0], b.inputs['Normal'])
o.data.materials.clear(); o.data.materials.append(m)
o.data.uv_layers.remove(o.data.uv_layers['old'])

# ---------------------------------------------------------------- one file per piece
for index, name in enumerate(PARTS):
    piece = o.copy(); piece.data = o.data.copy(); piece.name = piece.data.name = name + '-mesh'
    scene.collection.objects.link(piece)
    bm = bmesh.new(); bm.from_mesh(piece.data); layer = bm.faces.layers.int['part']
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f[layer] != index], context='FACES')
    bm.to_mesh(piece.data); bm.free()
    for a in ('part', 'kind'): piece.data.attributes.remove(piece.data.attributes[a])
    select(piece); piece.data.calc_loop_triangles()
    print(name, 'TRIANGLES', len(piece.data.loop_triangles))
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUTPUT, name + '.glb'), export_format='GLB',
                              use_selection=True, export_yup=True, export_animations=False,
                              export_image_format='WEBP', export_image_quality=86)

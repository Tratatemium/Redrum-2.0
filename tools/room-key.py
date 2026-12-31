# Builds the room key, bakes its aged brass into textures and writes
# assets-src/models/room-key.glb. Needs Blender 5 and Windows' Georgia font.
# Change the shape or number here, then run this and `pnpm optimize room-key.glb`:
#   blender -b --factory-startup --python-exit-code 1 -P room-key.py
# Units are centimetres; the export is in metres.
import bpy, math, os, tempfile
import numpy as np
from mathutils import Vector
OUTPUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../assets-src/models/room-key.glb')
TEXTURE_SIZE = 1024
# The game has no reflection map, and without one a pure metal turns black. So
# it is exported as mostly non-metal, with a brighter colour to make up for it.
GAME_METALNESS = .3
GAME_BRIGHTNESS = 1.35
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
R = math.radians
prop = []

def material(name, light, dark, rough, grime=1.0, wear=1.0):
    m = bpy.data.materials.new(name); m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    b = next(x for x in n if x.type == 'BSDF_PRINCIPLED')
    rest = n.new('ShaderNodeAttribute'); rest.attribute_name = 'rest'
    co = rest.outputs['Vector']
    def noise(scale, detail=6, stretch=None, angle=0, offset=0):
        t = n.new('ShaderNodeTexNoise'); t.inputs['Scale'].default_value = scale; t.inputs['Detail'].default_value = detail
        turn = n.new('ShaderNodeMapping'); turn.inputs['Rotation'].default_value[2] = R(angle)
        turn.inputs['Location'].default_value = (offset, offset * .7, offset * .3)
        l.new(co, turn.inputs['Vector']); v = turn.outputs['Vector']
        if stretch:
            s = n.new('ShaderNodeMapping'); s.inputs['Scale'].default_value = stretch; l.new(v, s.inputs['Vector']); v = s.outputs['Vector']
        l.new(v, t.inputs['Vector']); return t.outputs['Fac']
    def ramp(value, lo, hi, a=0.0, z=1.0):
        r = n.new('ShaderNodeMapRange'); r.interpolation_type = 'SMOOTHSTEP'
        for k, x in (('From Min', lo), ('From Max', hi), ('To Min', a), ('To Max', z)): r.inputs[k].default_value = x
        l.new(value, r.inputs['Value']); return r.outputs['Result']
    def math_(op, a, c):
        x = n.new('ShaderNodeMath'); x.operation = op; x.use_clamp = True
        for i, q in enumerate((a, c)):
            if isinstance(q, (int, float)): x.inputs[i].default_value = q
            else: l.new(q, x.inputs[i])
        return x.outputs[0]
    def mix(f, a, c):
        x = n.new('ShaderNodeMix'); x.data_type = 'RGBA'; l.new(f, x.inputs[0])
        for i, q in ((6, a), (7, c)):
            if isinstance(q, tuple): x.inputs[i].default_value = (*q, 1)
            else: l.new(q, x.inputs[i])
        return x.outputs[2]
    # Uneven tarnish
    patches = noise(.7, 3)
    color = mix(ramp(patches, .2, .75), dark, light)
    # Scratches: thin streaks in several directions, broken up by a mask
    scratches = None
    for i, (ang, fine) in enumerate(((24, 75), (-33, 95), (63, 70), (9, 120))):
        streak = ramp(noise(1, 2, (.8, fine, 1), ang, 3.1 * i + 1), .66, .74)
        part = math_('MULTIPLY', streak, ramp(noise(.9, 2, None, 0, 7.3 * i + 2), .52, .68))
        scratches = part if scratches is None else math_('MAXIMUM', scratches, part)
    scratches = math_('MULTIPLY', scratches, .55 * wear)
    # Edges rubbed bright by hands and pockets
    bev = n.new('ShaderNodeBevel'); bev.samples = 6; bev.inputs['Radius'].default_value = .045
    geo = n.new('ShaderNodeNewGeometry')
    dot = n.new('ShaderNodeVectorMath'); dot.operation = 'DOT_PRODUCT'
    l.new(bev.outputs['Normal'], dot.inputs[0]); l.new(geo.outputs['Normal'], dot.inputs[1])
    edge = math_('MULTIPLY', ramp(dot.outputs['Value'], .995, .90), ramp(noise(3.5, 5, None, 0, 11), .42, .6))
    worn = math_('MAXIMUM', scratches, math_('MULTIPLY', edge, .8 * wear))
    color = mix(worn, color, (.66, .43, .17))
    # Grime in recesses, plus loose blotches
    ao = n.new('ShaderNodeAmbientOcclusion'); ao.samples = 8; ao.inputs['Distance'].default_value = .42
    crevice = ramp(ao.outputs['AO'], .97, .55)
    blotch = math_('MULTIPLY', ramp(noise(.9, 3, None, 0, 5), .42, .85), .3)
    dirt = math_('MULTIPLY', math_('MAXIMUM', math_('MULTIPLY', crevice, ramp(noise(5, 8), .25, .5, .55, 1)), blotch), .92 * grime)
    color = mix(dirt, color, (.017, .011, .007))
    # A little green corrosion where dirt collects
    green = math_('MULTIPLY', math_('MULTIPLY', crevice, ramp(noise(3.1, 9, None, 0, 17), .53, .64)), .6 * grime)
    color = mix(green, color, (.045, .085, .06))
    l.new(color, b.inputs['Base Color'])
    l.new(math_('SUBTRACT', 1.0, math_('MULTIPLY', math_('MAXIMUM', dirt, green), .85)), b.inputs['Metallic'])
    r = math_('ADD', ramp(patches, .2, .8, rough + .2, rough), math_('MULTIPLY', dirt, .35))
    l.new(math_('SUBTRACT', r, math_('MULTIPLY', worn, .12)), b.inputs['Roughness'])
    # Relief: pitting, dirt build-up and scratches cut into the metal
    h = math_('ADD', math_('MULTIPLY', noise(16, 6), .25), math_('MULTIPLY', dirt, .15))
    h = math_('SUBTRACT', math_('ADD', h, .4), math_('MULTIPLY', scratches, .35))
    bump = n.new('ShaderNodeBump'); bump.inputs['Strength'].default_value = .35; bump.inputs['Distance'].default_value = .03
    l.new(h, bump.inputs['Height']); l.new(bump.outputs['Normal'], b.inputs['Normal'])
    return m

brass = material('Brass', (.42, .25, .085), (.13, .07, .026), .34)
dark = material('BrassTarnished', (.075, .044, .021), (.04, .024, .013), .55, wear=.6)

def finish(o, mat, parent=None, angle=38):
    o.data.materials.clear(); o.data.materials.append(mat)
    if parent: o.parent = parent
    if o.type == 'CURVE' or o.type == 'FONT':
        bpy.ops.object.select_all(action='DESELECT'); o.select_set(True)
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.convert(target='MESH'); o = bpy.context.view_layer.objects.active
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.shade_smooth_by_angle(angle=R(angle))
    rest = o.data.attributes.new('rest', 'FLOAT_VECTOR', 'POINT')
    rest.data.foreach_set('vector', [c for v in o.data.vertices for c in v.co])
    prop.append(o); return o

def curve(name, loops, mat, parent, extrude=0, bevel=0, dims='2D', z=0, res=0, angle=38):
    c = bpy.data.curves.new(name, 'CURVE'); c.dimensions = dims
    if dims == '2D': c.fill_mode = 'BOTH'
    c.extrude = extrude; c.bevel_depth = bevel; c.bevel_resolution = res
    for pts in loops:
        s = c.splines.new('POLY'); s.points.add(len(pts) - 1); s.use_cyclic_u = True
        for p, q in zip(s.points, pts): p.co = (q[0], q[1], 0, 1)
    o = bpy.data.objects.new(name, c); scene.collection.objects.link(o); o.location.z = z
    return finish(o, mat, parent, angle)

def empty(name, loc, rot):
    o = bpy.data.objects.new(name, None); scene.collection.objects.link(o)
    o.location = loc; o.rotation_euler = [R(a) for a in rot]; return o

def lathe(name, profile, parent, seg=14):
    # profile: (x, radius), revolved around the x axis
    v, f = [], []
    for x, r in profile:
        for i in range(seg):
            a = math.tau * i / seg; v.append((x, r * math.cos(a), r * math.sin(a)))
    for j in range(len(profile) - 1):
        for i in range(seg):
            k = (i + 1) % seg
            f.append((j*seg+i, j*seg+k, (j+1)*seg+k, (j+1)*seg+i))
    f.append(tuple(range(seg))[::-1]); f.append(tuple((len(profile)-1)*seg+i for i in range(seg)))
    m = bpy.data.meshes.new(name); m.from_pydata(v, [], f); m.update()
    import bmesh
    bm = bmesh.new(); bm.from_mesh(m); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(m); bm.free()
    o = bpy.data.objects.new(name, m); scene.collection.objects.link(o)
    return finish(o, brass, parent)

Z = .64
key = empty('Key', (0, 0, Z), (0, 3.2, 0))
tag = empty('Tag', (-2.9, 0, Z), (0, -6.6, 16))

# Grip: a four-lobed loop of brass wire
bow = [((1.27 + .16*math.cos(4*t)) * math.cos(t), (1.27 + .16*math.cos(4*t)) * math.sin(t) * 1.12)
       for t in (math.tau*i/40 for i in range(40))]
curve('Bow', [bow], brass, key, bevel=.18, dims='3D', res=2, angle=60)
# Shaft with turned collars and a pin at the tip
lathe('Shaft', [(1.36,.16),(1.45,.30),(1.6,.36),(1.75,.30),(1.82,.21),(1.95,.21),(2.0,.29),(2.1,.31),
                (2.2,.29),(2.27,.215),(5.75,.205),(5.8,.26),(5.9,.27),(6.0,.26),(6.05,.2),(6.9,.19),(7.0,.13)], key)
# Bit, with cuts for the lock's wards
curve('Bit', [[(4.35,0),(5.6,0),(5.6,-1.5),(5.2,-1.5),(5.2,-1.12),(5.02,-1.12),(5.02,-1.5),(4.72,-1.5),
               (4.72,-.95),(4.56,-.95),(4.56,-1.5),(4.35,-1.5),(4.35,-.72),(4.52,-.72),(4.52,-.52),(4.35,-.52)]],
      brass, key, extrude=.075, bevel=.025)

# Ring through the grip and the tag
bpy.ops.mesh.primitive_torus_add(major_radius=.95, minor_radius=.07, major_segments=48, minor_segments=8,
                                 location=(-1.95, 0, Z), rotation=(R(35), 0, 0))
o = bpy.context.object; o.name = 'Ring'; finish(o, brass, angle=60)

# Tag: tarnished plate, raised rim and numerals
half = [(.5,.32),(.32,.5),(-.75,1.12),(-4.0,1.12),(-4.5,.62)]
def outline(inset=0):
    pts = half + [(x, -y) for x, y in reversed(half)]
    cx = -2.0
    return [(cx + (x-cx)*(1-inset/2.5), y*(1-inset/1.12)) for x, y in pts]
hole = [(.27*math.cos(-math.tau*i/24), .27*math.sin(-math.tau*i/24)) for i in range(24)]
curve('TagPlate', [outline(.06), hole], dark, tag, extrude=.05, bevel=.02)
curve('TagRim', [outline(), outline(.15)[::-1]], brass, tag, extrude=.075, bevel=.025)
eye = [(.36*math.cos(math.tau*i/24), .36*math.sin(math.tau*i/24)) for i in range(24)]
curve('TagEyelet', [eye, hole], brass, tag, extrude=.07, bevel=.02)

def text(body, size, loc, spacing=1.0, curve_steps=2, bevel=0):
    c = bpy.data.curves.new('Text' + body, 'FONT'); c.body = body; c.size = size
    c.font = bpy.data.fonts.load('C:/Windows/Fonts/georgiab.ttf')
    c.align_x = 'CENTER'; c.align_y = 'CENTER'; c.space_character = spacing
    c.extrude = .03; c.bevel_depth = bevel; c.bevel_resolution = 0; c.resolution_u = curve_steps
    o = bpy.data.objects.new('Text' + body, c); scene.collection.objects.link(o); o.location = loc
    finish(o, brass, tag)
text('ROOM', .42, (-2.55, .62, .09), 1.25)
text('418', 1.35, (-2.55, -.2, .09), 1.05, curve_steps=3, bevel=.012)


# Join everything, with the origin under the middle
bpy.ops.object.select_all(action='DESELECT')
for o in prop: o.select_set(True)
bpy.context.view_layer.objects.active = prop[0]
bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
bpy.ops.object.join()
o = bpy.context.object; o.name = o.data.name = 'room-key'
for e in (key, tag): bpy.data.objects.remove(e)
xyz = np.empty(len(o.data.vertices) * 3); o.data.vertices.foreach_get('co', xyz); xyz = xyz.reshape(-1, 3)
low, high = xyz.min(0), xyz.max(0)
xyz -= ((low[0] + high[0]) / 2, (low[1] + high[1]) / 2, low[2])
o.data.vertices.foreach_set('co', xyz.ravel()); o.data.update()

while o.data.uv_layers: o.data.uv_layers.remove(o.data.uv_layers[0])
o.data.uv_layers.new(name='UVMap')
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=R(66), island_margin=.004)
bpy.ops.object.mode_set(mode='OBJECT')

# Bake. Colour, roughness and metalness go through emission, because a metal has
# no diffuse colour to bake.
scene.render.engine = 'CYCLES'; scene.cycles.samples = 32
scene.render.bake.margin = 8
# Use an NVIDIA card if there is one: several times faster
cycles = bpy.context.preferences.addons['cycles'].preferences
try:
    cycles.compute_device_type = 'OPTIX'; cycles.get_devices()
    for d in cycles.devices: d.use = d.type == 'OPTIX'
    if any(d.use for d in cycles.devices): scene.cycles.device = 'GPU'
except TypeError: pass
def bake(name, socket, color):
    image = bpy.data.images.new(name, TEXTURE_SIZE, TEXTURE_SIZE)
    image.colorspace_settings.name = 'sRGB' if color else 'Non-Color'
    for m in o.data.materials:
        n, l = m.node_tree.nodes, m.node_tree.links
        b = next(x for x in n if x.type == 'BSDF_PRINCIPLED')
        target = n.new('ShaderNodeTexImage'); target.image = image; n.active = target
        if socket:
            l.new(b.inputs[socket].links[0].from_socket, b.inputs['Emission Color'])
            b.inputs['Emission Strength'].default_value = 1
    bpy.ops.object.bake(type='EMIT' if socket else 'NORMAL')
    return image
def pixels(image):
    p = np.empty(TEXTURE_SIZE * TEXTURE_SIZE * 4, np.float32); image.pixels.foreach_get(p); return p.reshape(-1, 4)
color = bake('room-key-color', 'Base Color', True)
roughness = bake('room-key-roughness', 'Roughness', False)
metalness = bake('room-key-metalness', 'Metallic', False)
normal = bake('room-key-normal', None, False)
bright = pixels(color); bright[:, :3] = np.minimum(bright[:, :3] * GAME_BRIGHTNESS, 1)
color.pixels.foreach_set(bright.ravel()); color.update()
# glTF keeps roughness in green and metalness in blue
packed = pixels(roughness); packed[:, 0] = 1; packed[:, 2] = pixels(metalness)[:, 0] * GAME_METALNESS; packed[:, 3] = 1
roughness.pixels.foreach_set(packed.ravel()); roughness.update()

m = bpy.data.materials.new('RoomKey'); m.use_nodes = True; m.use_backface_culling = True
n, l = m.node_tree.nodes, m.node_tree.links
b = next(x for x in n if x.type == 'BSDF_PRINCIPLED')
folder = tempfile.mkdtemp()
def texture(image):
    image.filepath_raw = os.path.join(folder, image.name + '.png'); image.file_format = 'PNG'; image.save()
    t = n.new('ShaderNodeTexImage'); t.image = image; return t.outputs['Color']
l.new(texture(color), b.inputs['Base Color'])
split = n.new('ShaderNodeSeparateColor'); l.new(texture(roughness), split.inputs[0])
l.new(split.outputs['Green'], b.inputs['Roughness']); l.new(split.outputs['Blue'], b.inputs['Metallic'])
bump = n.new('ShaderNodeNormalMap'); l.new(texture(normal), bump.inputs['Color']); l.new(bump.outputs['Normal'], b.inputs['Normal'])
o.data.materials.clear(); o.data.materials.append(m)
o.data.polygons.foreach_set('material_index', [0] * len(o.data.polygons))
o.data.attributes.remove(o.data.attributes['rest'])

o.scale = (.01, .01, .01)
bpy.ops.object.transform_apply(scale=True)
o.data.calc_loop_triangles()
print('TRIANGLES', len(o.data.loop_triangles), 'SIZE', [round(v, 4) for v in o.dimensions])
bpy.ops.export_scene.gltf(filepath=OUTPUT, export_format='GLB', use_selection=True, export_yup=True, export_animations=False)

# Drapes a dust sheet over a plain shape with a cloth simulation and writes
# assets-src/models/statue-room/<name>.glb. Needs Blender 5. Name the shape, and
# run `pnpm optimize statue-room/<name>.glb` afterwards:
#   blender -b --factory-startup --python-exit-code 1 -P dust-sheets.py -- sheet-tall
# Each sheet stands on the floor around its own origin and faces +z.
import bpy, os, sys
OUTPUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../assets-src/models/statue-room/')
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

m = bpy.data.materials.new('dust-sheet'); m.use_nodes = True
b = next(x for x in m.node_tree.nodes if x.type == 'BSDF_PRINCIPLED')
b.inputs['Base Color'].default_value = (.40, .375, .33, 1); b.inputs['Roughness'].default_value = .95

# What is underneath, as boxes: middle (x, y, z up) and size. y- is the front.
SHAPES = {
    'sheet-tall': ([((0, 0, .62), (.46, .30, 1.24)), ((0, .0, 1.34), (.40, .22, .22)), ((0, 0, 1.56), (.21, .21, .26))], 3.0),
    'sheet-armchair': ([((0, 0, .22), (.74, .70, .44)), ((0, .29, .52), (.72, .16, 1.0)), ((-.33, -.03, .33), (.13, .66, .62)), ((.33, -.03, .33), (.13, .66, .62))], 2.3),
    'sheet-table': ([((0, 0, .36), (1.25, .6, .72)), ((-.3, .03, .84), (.34, .28, .26)), ((.34, -.02, .78), (.2, .2, .14))], 2.35),
}
def collider(o, friction):
    o.modifiers.new('Collision', 'COLLISION'); o.collision.thickness_outer = .012; o.collision.cloth_friction = friction
for name in sys.argv[sys.argv.index('--') + 1:]:
    boxes, size = SHAPES[name]
    under = []
    for at, dims in boxes:
        bpy.ops.mesh.primitive_cube_add(size=1, location=at); o = bpy.context.object; o.scale = dims
        bpy.ops.object.transform_apply(location=False, scale=True)
        bevel = o.modifiers.new('Bevel', 'BEVEL'); bevel.width = min(dims) * .3; bevel.segments = 4
        collider(o, 25); under.append(o)
    bpy.ops.mesh.primitive_plane_add(size=20); collider(bpy.context.object, 30); under.append(bpy.context.object)
    top = max(at[2] + d[2] / 2 for at, d in boxes)
    bpy.ops.mesh.primitive_grid_add(x_subdivisions=110, y_subdivisions=110, size=size, location=(0, 0, top + .04), rotation=(0, 0, .25))
    sheet = bpy.context.object; sheet.name = name
    bpy.ops.object.transform_apply(rotation=True)
    cloth = sheet.modifiers.new('Cloth', 'CLOTH'); s = cloth.settings
    s.quality = 8; s.mass = .25; s.air_damping = 2; s.tension_stiffness = s.compression_stiffness = 12; s.shear_stiffness = 4; s.bending_stiffness = .12
    cloth.collision_settings.distance_min = .008; cloth.collision_settings.collision_quality = 4
    cloth.collision_settings.use_self_collision = True; cloth.collision_settings.self_distance_min = .006
    cloth.point_cache.frame_end = 110
    for frame in range(1, 111): scene.frame_set(frame)
    graph = bpy.context.evaluated_depsgraph_get()
    mesh = bpy.data.meshes.new_from_object(sheet.evaluated_get(graph)); scene.frame_set(1)
    result = bpy.data.objects.new(name, mesh); mesh.name = name; bpy.data.objects.remove(sheet)
    scene.collection.objects.link(result); mesh.materials.clear(); mesh.materials.append(m)
    for p in mesh.polygons: p.use_smooth = True
    # Darker in the folds and near the floor
    col = mesh.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT'); near = [[] for _ in mesh.vertices]
    for e in mesh.edges: a, c = e.vertices; near[a].append(c); near[c].append(a)
    hollow = [sum(((mesh.vertices[k].co - v.co).dot(v.normal) for k in near[v.index])) / len(near[v.index]) for v in mesh.vertices]
    flip = 1 if mesh.vertices[len(mesh.vertices) // 2].normal.z > 0 else -1
    for _ in range(3): hollow = [(h + sum(hollow[k] for k in near[i])) / (1 + len(near[i])) for i, h in enumerate(hollow)]
    for v, h in zip(mesh.vertices, hollow):
        g = max(.25, min(1, .88 - h * flip * 110)) * (.55 + .45 * min(1, max(0, (v.co.z) / .5)))
        col.data[v.index].color = (g, g, g, 1)
    mesh.color_attributes.active_color = col
    solid = result.modifiers.new('Less', 'DECIMATE'); solid.ratio = .35
    zs = [v.co.z for v in mesh.vertices]; print(name, 'height', min(zs), max(zs), 'width', [max(v.co[k] for v in mesh.vertices) - min(v.co[k] for v in mesh.vertices) for k in (0, 1)])
    for o in under: bpy.data.objects.remove(o)
    bpy.ops.object.select_all(action='DESELECT'); result.select_set(True)
    bpy.ops.export_scene.gltf(filepath=OUTPUT + name + '.glb', export_format='GLB', use_selection=True, export_apply=True, export_yup=True,
                              export_animations=False, export_vertex_color='ACTIVE')

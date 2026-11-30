"""La calle que se enciende — the whole scene, built from code.

   blender -b --factory-startup --python blender/street.py -- --stills [--samples 128] [--res 1920x1080] [--only noche,tienda]
   blender -b --factory-startup --python blender/street.py -- --save   (writes renders/street.blend to inspect in the UI)

Needs: python blender/assets.py (CC0 models/textures), python blender/textures.py (signs/notes).
Street runs along +X. Facades on the north side (y = 2) face -Y; the road is y in [-7, 0].
"""
import json, bpy, math, os, sys, random
from mathutils import Vector, Matrix

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, 'cache')
ROOT = os.path.dirname(HERE)
REPO = os.path.dirname(ROOT)
OUT = os.path.join(ROOT, 'renders')
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
def arg(name, default=None):
    return argv[argv.index(name) + 1] if name in argv else default
random.seed(11)

# ───────────────────────── basics
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = 'CYCLES'
    prefs = bpy.context.preferences.addons['cycles'].preferences
    prefs.compute_device_type = 'OPTIX'
    prefs.get_devices()
    for d in prefs.devices: d.use = d.type == 'OPTIX'
    s.cycles.device = 'GPU'
    s.cycles.use_denoising = True
    s.cycles.denoiser = 'OPTIX'
    s.cycles.max_bounces = 6
    s.view_settings.view_transform = 'AgX'
    s.view_settings.look = 'AgX - Medium High Contrast'
    s.view_settings.exposure = 0.6
    return s

def img(path, non_color=False):
    im = bpy.data.images.load(path, check_existing=True)
    if non_color: im.colorspace_settings.name = 'Non-Color'
    return im

def tex_path(asset, m):
    for ext in ('jpg', 'png'):
        p = os.path.join(CACHE, 'tex', asset, f'{m}.{ext}')
        if os.path.exists(p): return p
    return None

def link(nt, a, b): nt.links.new(a, b)

def pbr(name, asset, tint=None, tint_mix=1.0, scale=1.0, rough=1.0, wet=None, grime=False):
    """Box-projected PBR material from a Poly Haven texture set; optional colour tint (repainted lime wash)
    and optional wet patches (puddles) that drop roughness."""
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; n = nt.nodes; bsdf = n['Principled BSDF']
    tc = n.new('ShaderNodeTexCoord'); mp = n.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (scale, scale, scale)
    link(nt, tc.outputs['Object'], mp.inputs['Vector'])
    def t(m_, nc):
        p = tex_path(asset, m_)
        if not p: return None
        node = n.new('ShaderNodeTexImage'); node.image = img(p, nc); node.projection = 'BOX'; node.projection_blend = 0.25
        link(nt, mp.outputs['Vector'], node.inputs['Vector']); return node
    diff = t('diff', False)
    col = diff.outputs['Color'] if diff else None
    if diff and tint:
        # lime wash: keep only the texture's light/dark variation, then paint it the tint colour
        hs = n.new('ShaderNodeHueSaturation'); hs.inputs['Saturation'].default_value = 0.0
        link(nt, col, hs.inputs['Color'])
        bright = n.new('ShaderNodeBrightContrast'); bright.inputs['Bright'].default_value = 0.18; bright.inputs['Contrast'].default_value = -0.25
        link(nt, hs.outputs['Color'], bright.inputs['Color'])
        mix = n.new('ShaderNodeMix'); mix.data_type = 'RGBA'; mix.blend_type = 'MULTIPLY'; mix.inputs['Factor'].default_value = tint_mix
        link(nt, bright.outputs['Color'], mix.inputs['A']); mix.inputs['B'].default_value = (*tint, 1)
        paint = n.new('ShaderNodeMix'); paint.data_type = 'RGBA'; paint.blend_type = 'MIX'; paint.inputs['Factor'].default_value = 0.3 * tint_mix
        link(nt, mix.outputs['Result'], paint.inputs['A']); paint.inputs['B'].default_value = (tint[0] * 0.75, tint[1] * 0.75, tint[2] * 0.75, 1)
        col = paint.outputs['Result']
    if col and grime:
        geo = n.new('ShaderNodeNewGeometry'); sep = n.new('ShaderNodeSeparateXYZ'); link(nt, geo.outputs['Position'], sep.inputs['Vector'])
        mr = n.new('ShaderNodeMapRange'); mr.inputs['From Min'].default_value = 0.0; mr.inputs['From Max'].default_value = 1.1
        mr.inputs['To Min'].default_value = 0.45; mr.inputs['To Max'].default_value = 1.0; link(nt, sep.outputs['Z'], mr.inputs['Value'])
        dk = n.new('ShaderNodeMix'); dk.data_type = 'RGBA'; dk.blend_type = 'MULTIPLY'; dk.inputs['Factor'].default_value = 1.0
        link(nt, col, dk.inputs['A']); cmb = n.new('ShaderNodeCombineColor')
        for ch in ('Red', 'Green', 'Blue'): link(nt, mr.outputs['Result'], cmb.inputs[ch])
        link(nt, cmb.outputs['Color'], dk.inputs['B']); col = dk.outputs['Result']
        # rain streaks: noise stretched vertically, strongest near the top
        mp2 = n.new('ShaderNodeMapping'); mp2.inputs['Scale'].default_value = (2.5, 2.5, 0.3); link(nt, tc.outputs['Object'], mp2.inputs['Vector'])
        nz = n.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 3.0; nz.inputs['Detail'].default_value = 6; link(nt, mp2.outputs['Vector'], nz.inputs['Vector'])
        rp = n.new('ShaderNodeValToRGB'); rp.color_ramp.elements[0].position = 0.45; rp.color_ramp.elements[0].color = (0.62, 0.6, 0.57, 1)
        rp.color_ramp.elements[1].position = 0.7; rp.color_ramp.elements[1].color = (1, 1, 1, 1); link(nt, nz.outputs['Fac'], rp.inputs['Fac'])
        st = n.new('ShaderNodeMix'); st.data_type = 'RGBA'; st.blend_type = 'MULTIPLY'; st.inputs['Factor'].default_value = 0.4
        link(nt, col, st.inputs['A']); link(nt, rp.outputs['Color'], st.inputs['B']); col = st.outputs['Result']
        # patches where the wall was repainted a slightly different shade
        vor = n.new('ShaderNodeTexVoronoi'); vor.inputs['Scale'].default_value = 0.6; link(nt, tc.outputs['Object'], vor.inputs['Vector'])
        pr = n.new('ShaderNodeValToRGB'); pr.color_ramp.elements[0].color = (0.93, 0.93, 0.92, 1); pr.color_ramp.elements[1].color = (1.05, 1.04, 1.02, 1)
        link(nt, vor.outputs['Distance'], pr.inputs['Fac'])
        pm = n.new('ShaderNodeMix'); pm.data_type = 'RGBA'; pm.blend_type = 'MULTIPLY'; pm.inputs['Factor'].default_value = 1.0
        link(nt, col, pm.inputs['A']); link(nt, pr.outputs['Color'], pm.inputs['B']); col = pm.outputs['Result']
    if col: link(nt, col, bsdf.inputs['Base Color'])
    r = t('rough', True)
    rough_out = None
    if r:
        mr = n.new('ShaderNodeMath'); mr.operation = 'MULTIPLY'; mr.inputs[1].default_value = rough
        link(nt, r.outputs['Color'], mr.inputs[0]); rough_out = mr.outputs['Value']
    if wet is not None and rough_out:
        noise = n.new('ShaderNodeTexNoise'); noise.inputs['Scale'].default_value = wet; noise.inputs['Detail'].default_value = 3
        ramp = n.new('ShaderNodeValToRGB'); ramp.color_ramp.elements[0].position = 0.52; ramp.color_ramp.elements[1].position = 0.56
        link(nt, noise.outputs['Fac'], ramp.inputs['Fac'])
        mix = n.new('ShaderNodeMath'); mix.operation = 'MULTIPLY'
        link(nt, rough_out, mix.inputs[0]); link(nt, ramp.outputs['Color'], mix.inputs[1])
        add = n.new('ShaderNodeMath'); add.operation = 'ADD'; add.inputs[1].default_value = 0.03
        link(nt, mix.outputs['Value'], add.inputs[0]); rough_out = add.outputs['Value']
    if rough_out: link(nt, rough_out, bsdf.inputs['Roughness'])
    nor = t('nor', True)
    if nor:
        nm = n.new('ShaderNodeNormalMap'); link(nt, nor.outputs['Color'], nm.inputs['Color']); link(nt, nm.outputs['Normal'], bsdf.inputs['Normal'])
    return m

def image_mat(name, path, emission=0.0, rough=0.6, alpha=False):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; n = nt.nodes; bsdf = n['Principled BSDF']
    t = n.new('ShaderNodeTexImage'); t.image = img(path)
    link(nt, t.outputs['Color'], bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = rough
    if emission:
        link(nt, t.outputs['Color'], bsdf.inputs['Emission Color']); bsdf.inputs['Emission Strength'].default_value = emission
    if alpha:
        link(nt, t.outputs['Alpha'], bsdf.inputs['Alpha'])
    return m

def flat(name, color, emission=0.0, rough=0.5, metallic=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*color, 1); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metallic
    if emission:
        b.inputs['Emission Color'].default_value = (*color, 1); b.inputs['Emission Strength'].default_value = emission
    return m

def box(name, loc, size, mat=None):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    o = bpy.context.object; o.name = name; o.scale = size
    bpy.ops.object.transform_apply(scale=True)
    if mat: o.data.materials.append(mat)
    return o

def plane(name, loc, size, rot=(math.radians(90), 0, 0), mat=None):
    bpy.ops.mesh.primitive_plane_add(size=1, location=loc, rotation=rot)
    o = bpy.context.object; o.name = name; o.scale = (size[0], size[1], 1)
    bpy.ops.object.transform_apply(scale=True)
    if mat: o.data.materials.append(mat)
    return o

_models = {}
def model(asset, collection=None):
    """Appends a Poly Haven model once and returns a list of its objects (hidden template)."""
    key = (asset, collection)
    if key in _models: return _models[key]
    path = os.path.join(CACHE, 'models', asset, f'{asset}.blend')
    with bpy.data.libraries.load(path, link=False) as (src, dst):
        if collection: dst.collections = [collection]
        else: dst.objects = list(src.objects)
    objs = []
    if collection:
        col = dst.collections[0]; objs = list(col.all_objects)
    else:
        objs = [o for o in dst.objects if o]
    _models[key] = objs
    return objs

def place(asset, loc, rot_z=0.0, scale=1.0, collection=None, only=None):
    """Instance of a model (linked data, cheap) at loc."""
    made = []
    for o in model(asset, collection):
        if only and not any(k in o.name for k in only): continue
        if o.type not in ('MESH', 'EMPTY'): continue
        if 'LOD1' in o.name or 'graffiti' in o.name: continue
        c = o.copy(); bpy.context.scene.collection.objects.link(c); made.append(c)
    # move as a group around the template origin
    for c in made:
        c.location = Vector(loc) + Vector((c.location.x * scale * math.cos(rot_z) - c.location.y * scale * math.sin(rot_z),
                                           c.location.x * scale * math.sin(rot_z) + c.location.y * scale * math.cos(rot_z), c.location.z * scale))
        c.rotation_euler.z += rot_z; c.scale = c.scale * scale
    return made

def look_at(obj, target):
    d = Vector(target) - obj.location
    obj.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()

# ───────────────────────── the street
FRONT = 2.0  # facade plane y
WARM = (1.0, 0.62, 0.30)  # sodium / warm interior

# x0, width, height, depth, wall texture, tint (lime-wash colour), role
LOTS = [
    (0, 6, 3.6, 7, 'peeling_painted_wall', (0.86, 0.47, 0.55), None),
    (6, 9, 4.2, 8, 'painted_plaster_wall', (0.42, 0.67, 0.86), 'tienda'),
    (15, 5, 3.4, 7, 'damaged_plaster', (0.95, 0.78, 0.38), None),
    (20, 8, 6.4, 8, 'clay_plaster', (0.94, 0.91, 0.82), 'oficina'),
    (28, 4, 3.8, 7, 'blue_plaster_weathered', None, None),
    (32, 9, 4.0, 8, 'painted_plaster_wall', (0.84, 0.45, 0.30), 'restaurante'),
    (41, 5, 3.5, 7, 'peeling_painted_wall', (0.55, 0.80, 0.70), None),
    (46, 14, 6.8, 9, 'painted_plaster_wall', (0.96, 0.95, 0.90), 'colegio'),
    (60, 4, 3.6, 7, 'damaged_plaster', (0.90, 0.62, 0.40), None),
    (64, 8, 4.2, 8, 'painted_plaster_wall', (0.80, 0.93, 0.86), 'farmacia'),
    (72, 7, 3.9, 7, 'peeling_painted_wall', (0.98, 0.84, 0.45), None),
    # the street keeps going past the last stop
    (79, 6, 3.5, 7, 'damaged_plaster', (0.6, 0.75, 0.9), None),
    (85, 8, 4.4, 7, 'painted_plaster_wall', (0.9, 0.55, 0.6), None),
    (93, 5, 3.3, 7, 'peeling_painted_wall', (0.75, 0.85, 0.55), None),
    (98, 9, 5.8, 8, 'clay_plaster', (0.95, 0.88, 0.7), None),
    (107, 6, 3.6, 7, 'damaged_plaster', (0.85, 0.6, 0.4), None),
    (113, 7, 4.0, 7, 'painted_plaster_wall', (0.55, 0.7, 0.85), None),
]
NOTES = {
    'tienda': ['note_vendi', 'note_inventario', 'note_listas'], 'oficina': ['note_factura', 'note_contingencia'],
    'restaurante': ['note_pedidos', 'note_promos'], 'colegio': ['note_hijo', 'note_tareas'], 'farmacia': ['note_ganancia', 'note_excel'],
}
STOP_X = {role: x0 + w / 2 for x0, w, h, d, t, c, role in LOTS if role}
# electricity poles stand between the businesses, never in front of one (a pole and its lamp in front of the notes washed them out)
POLES = [3, 17.5, 30, 43.5, 62, 76, 92, 108]

interior_lights = {}  # role -> list of light objects (strength driven by state)
interior_mats = {}
tubes = {}
screen_mats = {}
sign_lights = {}
notes_by_role = {}

def building(x0, w, h, d, texture, tint, role):
    wall = pbr(f'wall_{x0}', texture, tint=tint, scale=0.45, grime=True)
    body = box(f'bld_{x0}', (x0 + w / 2, FRONT + d / 2, h / 2), (w - 0.06, d, h), wall)
    # parapet / cornice ledge
    box(f'ledge_{x0}', (x0 + w / 2, FRONT - 0.08, h - 0.15), (w - 0.06, 0.22, 0.3), wall)
    cutters = []
    gen = os.path.join(CACHE, 'gen')
    if role:
        # wide shop opening (or the school's gate) + interior room behind it
        ow, oh = (min(4.2, w - 2.2), 2.7)
        ox = x0 + w / 2
        cutters.append(box(f'cut_{x0}', (ox, FRONT + 1.0, oh / 2 + 0.18), (ow, 2.4, oh)))
        inside = flat(f'room_{x0}', (0.08, 0.06, 0.05), rough=0.9)
        back = image_mat(f'int_{x0}', os.path.join(gen, 'interior_farmacia.png' if role == 'farmacia' else 'interior_tienda.png' if role in ('tienda',) else 'interior_generic.png'), emission=0.05)
        box(f'room_{x0}', (ox, FRONT + 2.2, 1.6), (ow + 0.2, 0.05, 3.2), back)
        interior_mats[role] = back
        # counter with the system's screen facing the street
        box(f'counter_{x0}', (ox + ow * 0.18, FRONT + 1.05, 0.65), (1.6, 0.6, 0.95), flat(f'counterm_{x0}', (0.35, 0.22, 0.14), rough=0.55))
        scr = plane(f'screen_{role}', (ox + ow * 0.18, FRONT + 0.98, 1.38), (0.62, 0.39), rot=(math.radians(80), 0, 0),
                    mat=image_mat(f'screenm_{role}', os.path.join(gen, f'screen_{role}.png'), emission=0.0, rough=0.2))
        screen_mats[role] = scr.data.materials[0]
        box(f'floor_{x0}', (ox, FRONT + 1.1, 0.19), (ow + 0.2, 2.2, 0.02), inside)
        # interior light: off at night, on when the place is solved
        bpy.ops.object.light_add(type='AREA', location=(ox, FRONT + 1.0, oh + 0.05))
        L = bpy.context.object; L.data.shape = 'RECTANGLE'; L.data.size = ow; L.data.size_y = 1.6; L.data.color = (1.0, 0.78, 0.52); L.data.energy = 0
        L.rotation_euler = (0, 0, 0); interior_lights.setdefault(role, []).append(L)
        # half-open roller shutter on the opening (closed businesses read as asleep)
        sh = place('rollershutter_door', (ox, FRONT - 0.05, oh + 0.2), scale=1.0)
        for s in sh: s.scale.x *= ow / 1.08; s.scale.z *= 0.35; s.location.z = oh - 0.75
        # painted sign above the opening + a small lamp that lights it when solved
        sz = min(oh + 0.88, h - 0.3 - 0.6)  # stays under the cornice ledge, which sticks out further
        sign = plane(f'sign_{role}', (ox, FRONT - 0.23, sz), (min(w - 0.6, 5.6), 1.1), mat=image_mat(f'signm_{role}', os.path.join(gen, f'sign_{role}.png'), rough=0.7))
        bpy.ops.object.light_add(type='SPOT', location=(ox, FRONT - 1.3, sz + 0.9))
        S = bpy.context.object; S.data.energy = 0; S.data.color = (1, 0.8, 0.55); S.data.spot_size = math.radians(80); look_at(S, (ox, FRONT, sz))
        sign_lights[role] = S
        # floating handwritten notes above the place
        for i, nname in enumerate(NOTES[role]):
            nx = ox - 2.6 * (len(NOTES[role]) - 1) / 2 + i * 2.6 + random.uniform(-.2, .2)
            nz = h + 1.5 + (i % 2) * 0.7 + random.uniform(0, .3)
            note = plane(f'note_{nname}', (nx, FRONT - 2.3 - random.uniform(0, .4), nz), (2.5, 1.8),
                         rot=(math.radians(88 + random.uniform(-6, 6)), random.uniform(-.15, .15), random.uniform(-.25, .25)),
                         mat=image_mat(f'notem_{nname}', os.path.join(gen, f'{nname}.png'), emission=0.3, rough=0.9, alpha=True))
            notes_by_role.setdefault(role, []).append(note)
    else:
        # homes: a door and a barred window, dark
        cutters.append(box(f'cutd_{x0}', (x0 + 1.4, FRONT, 1.1), (1.1, 0.8, 2.2)))
        cutters.append(box(f'cutw_{x0}', (x0 + w - 2.0, FRONT, 1.6), (1.4, 0.8, 1.1)))
        box(f'back_{x0}', (x0 + w / 2, FRONT + 0.5, h / 2), (w - 0.2, 0.05, h - 0.2), flat(f'dark_{x0}', (0.02, 0.02, 0.025), rough=1))
        if random.random() < 0.5:  # some homes have a TV glow
            bpy.ops.object.light_add(type='POINT', location=(x0 + w - 2.0, FRONT + 0.6, 1.6))
            P = bpy.context.object; P.data.energy = 25; P.data.color = (0.55, 0.7, 1.0); P.data.shadow_soft_size = 0.3
        if random.random() < 0.6:  # bare bulb over the door
            bpy.ops.object.light_add(type='POINT', location=(x0 + 1.4, FRONT - 0.35, 2.55))
            B = bpy.context.object; B.data.energy = 60; B.data.color = (1.0, 0.7, 0.4); B.data.shadow_soft_size = 0.04
            box(f'bulbh_{x0}', (x0 + 1.4, FRONT - 0.35, 2.55), (0.07, 0.07, 0.1), flat(f'bulbhm_{x0}', (1.0, 0.75, 0.45), emission=80))
    zc = random.choice([(0.25, 0.32, 0.45), (0.45, 0.2, 0.15), (0.2, 0.35, 0.25), (0.55, 0.45, 0.3), (0.3, 0.3, 0.32)])
    box(f'zocalo_{x0}', (x0 + w / 2, FRONT - 0.025, 0.55), (w - 0.06, 0.04, 0.8), pbr(f'zocm_{x0}', 'painted_concrete', tint=zc, tint_mix=0.95, scale=0.8, grime=True))
    if role:
        ox = x0 + w / 2; ow = min(4.2, w - 2.2)
        wood = flat(f'shelf_{x0}', (0.32, 0.2, 0.12), rough=0.6)
        goods = [flat(f'good_{x0}_{k}', c, rough=0.4) for k, c in enumerate([(0.75, 0.08, 0.06), (0.9, 0.7, 0.1), (0.1, 0.3, 0.75), (0.85, 0.4, 0.08), (0.15, 0.55, 0.2), (0.9, 0.9, 0.85), (0.5, 0.15, 0.55)])]
        for side in (-1, 1):  # two wall units left and right inside the room
            sx = ox + side * (ow / 2 - 0.35)
            for lvl in range(5):
                zz = 0.35 + lvl * 0.48
                box(f'shelfb_{x0}_{side}_{lvl}', (sx, FRONT + 1.2, zz), (0.45, 1.9, 0.03), wood)
                yy = FRONT + 0.35
                while yy < FRONT + 2.1:
                    bw, bh = random.uniform(.08, .2), random.uniform(.12, .34)
                    box(f'g_{x0}_{side}_{lvl}_{yy:.2f}', (sx + random.uniform(-.06, .06), yy + bw / 2, zz + bh / 2 + 0.015), (0.22, bw, bh), random.choice(goods))
                    yy += bw + random.uniform(.01, .05)
        tube_col = (0.88, 0.95, 1.0) if role == 'farmacia' else (1.0, 0.92, 0.8)
        for k in range(2):
            t = box(f'tube_{x0}_{k}', (ox - 0.6 + k * 1.2, FRONT + 1.0, 2.82), (0.05, 1.2, 0.05), flat(f'tubem_{x0}_{k}', tube_col, emission=0.0))
            tubes.setdefault(role, []).append(t.data.materials[0])
    if random.random() < 0.35:
        bag = flat('bag', (0.01, 0.01, 0.012), rough=0.15)
        bpy.ops.mesh.primitive_uv_sphere_add(radius=0.3, location=(x0 + random.uniform(.5, w - .5), FRONT - 0.35, 0.4)); b_ = bpy.context.object
        b_.scale = (1, 0.8, 0.75); b_.data.materials.append(bag); b_.modifiers.new('d', 'DISPLACE').strength = 0.08
    tank = flat('tinaco', (0.015, 0.015, 0.018), rough=0.45)
    if random.random() < 0.75:
        tx = x0 + random.uniform(1.2, w - 1.2)
        bpy.ops.mesh.primitive_cylinder_add(radius=0.55, depth=1.15, location=(tx, FRONT + random.uniform(2, d - 2), h + 0.58)); tk = bpy.context.object; tk.data.materials.append(tank)
        bpy.ops.mesh.primitive_cylinder_add(radius=0.3, depth=0.12, location=(tx, tk.location.y, h + 1.2)); bpy.context.object.data.materials.append(tank)
    if random.random() < 0.6:  # the unfinished second floor: rebar out of the columns
        rebar = flat('rebar', (0.18, 0.09, 0.05), rough=0.8, metallic=0.4)
        for cx in (x0 + 0.25, x0 + w - 0.25):
            for k in range(4):
                bpy.ops.mesh.primitive_cylinder_add(radius=0.012, depth=1.1, location=(cx + (k % 2) * 0.12, FRONT + 0.15 + (k // 2) * 0.12, h + 0.55))
                r = bpy.context.object; r.rotation_euler = (random.uniform(-.08, .08), random.uniform(-.08, .08), 0); r.data.materials.append(rebar)
    if not role:
        bars = flat('reja', (0.05, 0.05, 0.05), rough=0.4, metallic=0.8)
        for k in range(7):
            box(f'reja_{x0}_{k}', (x0 + w - 2.6 + k * 0.2, FRONT - 0.06, 1.6), (0.02, 0.02, 1.1), bars)
        for zz in (1.08, 2.12):
            box(f'rejah_{x0}_{zz}', (x0 + w - 2.0, FRONT - 0.06, zz), (1.4, 0.02, 0.02), bars)
        if random.random() < 0.55:
            notice = random.choice(['wall_hielo', 'wall_recargas', 'wall_tortillas'])
            plane(f'notice_{x0}', (x0 + w / 2 + 0.4, FRONT - 0.012, h - 0.9), (min(w - 1.0, 3.0), 0.9), mat=image_mat(f'noticem_{x0}', os.path.join(gen, f'{notice}.png'), rough=0.85))
    for c in cutters:
        mod = body.modifiers.new('cut', 'BOOLEAN'); mod.object = c; mod.operation = 'DIFFERENCE'; c.hide_render = True; c.hide_viewport = True
    # a corrugated sheet awning on some lots
    if role == 'restaurante' or (not role and random.random() < 0.3):
        sg = bpy.data.objects.get(f'sign_{role}') if role else None
        az = min(2.98, sg.location.z - 0.55 - 0.3) if sg else 2.98  # below the sign, never over its lettering
        aw = box(f'awn_{x0}', (x0 + w / 2, FRONT - 0.8, az), (w - 0.8, 1.6, 0.04), pbr(f'awnm_{x0}', 'rusty_corrugated_iron', scale=0.6))
        aw.rotation_euler.x = math.radians(-9)
        nt_ = bpy.data.objects.get(f'notice_{x0}')  # the awning would hide half the painted notice
        if nt_: bpy.data.objects.remove(nt_, do_unlink=True)
    return body

def street():
    plane('ground', (60, 40, -0.02), (900, 900), rot=(0, 0, 0), mat=pbr('groundm', 'asphalt_02', scale=0.1, rough=1.0))
    volc = bpy.data.materials.new('volcan'); volc.use_nodes = True
    vb = volc.node_tree.nodes['Principled BSDF']; vb.inputs['Base Color'].default_value = (0.05, 0.07, 0.1, 1); vb.inputs['Roughness'].default_value = 1
    for (vx, vy, rad, hgt) in ([] if '--volcanes' not in argv else [(140, 520, 260, 210), (330, 470, 240, 190), (-60, 560, 220, 170)]):  # far silhouettes like Agua, Fuego, Acatenango (off until they get haze)
        bpy.ops.mesh.primitive_cone_add(vertices=96, radius1=rad, radius2=rad * 0.06, depth=hgt, location=(vx, vy, hgt / 2 - 5))
        cn = bpy.context.object; cn.data.materials.append(volc)
        disp = cn.modifiers.new('rough', 'DISPLACE'); tx = bpy.data.textures.new('vt', 'CLOUDS'); tx.noise_scale = 40; disp.texture = tx; disp.strength = 10
    road = plane('road', (55, -3.5, 0), (150, 7.2), rot=(0, 0, 0), mat=pbr('asphalt', 'road_damaged', scale=0.25, rough=0.9, wet=0.9))
    walk = pbr('walk', 'concrete_pavement', scale=0.5)
    box('sidewalk_n', (55, 1.0, 0.09), (150, 2.0, 0.18), walk)
    box('curb_n', (55, 0.02, 0.1), (150, 0.15, 0.2), pbr('curb', 'painted_concrete', tint=(0.9, 0.85, 0.2), tint_mix=0.6, scale=1.5))
    box('sidewalk_s', (55, -8.0, 0.09), (150, 2.0, 0.18), walk)
    for x0, w, h, d, t, c, role in LOTS:
        building(x0, w, h, d, t, c, role)
    # south side: a row of low buildings mostly behind the camera, for reflections and bounce
    for i, x0 in enumerate(range(-8, 128, 9)):
        hh = random.uniform(3.2, 5.0)
        box(f'south_{i}', (x0 + 4.5, -13.5, hh / 2), (8.8, 9, hh), pbr(f'southm_{i}', random.choice(['peeling_painted_wall', 'damaged_plaster', 'clay_plaster']),
            tint=random.choice([(0.8, 0.5, 0.5), (0.5, 0.7, 0.8), (0.9, 0.8, 0.5), (0.7, 0.8, 0.6)]), scale=0.45))
    # electricity poles every ~16 m on the north sidewalk, cables sagging between them
    tops = []
    for i, x in enumerate(POLES):
        place('modular_electricity_poles', (x, 0.6, 0.18), rot_z=math.radians(90), collection='preset_01')
        tops.append(Vector((x, 0.6, 8.6)))
        # a sodium street lamp on each pole
        bpy.ops.object.light_add(type='SPOT', location=(x, -0.6, 7.2))
        L = bpy.context.object; L.name = f'lamp_{i}'; L.data.energy = 4500; L.data.color = WARM; L.data.spot_size = math.radians(115); L.data.spot_blend = 0.6
        L.data.shadow_soft_size = 0.25; L.rotation_euler = (0, 0, 0); L['street_lamp'] = True
        bulb = box(f'bulb_{i}', (x, -0.6, 7.25), (0.5, 0.25, 0.1), flat(f'bulbm_{i}', WARM, emission=60))
        box(f'arm_{i}', (x, -0.05, 7.4), (0.08, 1.3, 0.06), flat('armm', (0.2, 0.2, 0.2), rough=0.6, metallic=0.6))
    cable_mat = flat('cable', (0.01, 0.01, 0.01), rough=0.5)
    for a, b in zip(tops, tops[1:]):
        for k, (dy, dz) in enumerate([(-0.4, 0), (0, 0.15), (0.4, 0), (0.15, -0.8), (-0.2, -1.3)]):
            curve(f'cab', a + Vector((0, dy, dz)), b + Vector((0, dy, dz)), sag=0.6 + k * 0.15, mat=cable_mat)
    # a few drop cables to the facades
    for x0, w, h, d, t, c, role in LOTS[::2]:
        p = min(tops, key=lambda t: abs(t.x - (x0 + w / 2)))
        curve('drop', p + Vector((0, 0.3, -1.3)), Vector((x0 + w / 2, FRONT - 0.05, h - 0.4)), sag=0.5, mat=cable_mat)
    # life on the sidewalk
    for x in (8.0, 8.5, 12.6):
        for k in range(random.randint(2, 4)):
            place(random.choice(['plastic_crate_01', 'plastic_crate_02']), (x + random.uniform(-.2, .2), FRONT - 0.5, 0.18 + k * 0.26), rot_z=random.uniform(-.2, .2))
    place('small_lpg_tank', (14.2, FRONT - 0.4, 0.18)); place('small_lpg_tank', (14.7, FRONT - 0.35, 0.18))
    for x in (33.5, 35.0, 38.8):
        place('gallinera_chair', (x, FRONT - 1.2, 0.18), rot_z=random.uniform(2.6, 3.6))
    for x in (64.6, 71.2, 44.0):
        place('potted_plant_01', (x, FRONT - 0.4, 0.18), scale=0.9)
    place('jacaranda_tree', (82, -9.5, 0.1), scale=0.42, only=['LOD0'])

def curve(name, a, b, sag=0.5, mat=None):
    c = bpy.data.curves.new(name, 'CURVE'); c.dimensions = '3D'; c.bevel_depth = 0.012; c.bevel_resolution = 1
    s = c.splines.new('BEZIER'); s.bezier_points.add(1)
    p0, p1 = s.bezier_points
    p0.co = a; p1.co = b
    mid = (a + b) / 2 - Vector((0, 0, sag))
    p0.handle_right = a + (mid - a) * 0.6 + Vector((0, 0, -sag * 0.4)); p0.handle_left = a
    p1.handle_left = b + (mid - b) * 0.6 + Vector((0, 0, -sag * 0.4)); p1.handle_right = b
    o = bpy.data.objects.new(name, c); bpy.context.scene.collection.objects.link(o)
    if mat: c.materials.append(mat)
    return o

GLOW = float(arg('--hexa-light', '40'))  # the orange light the symbol throws around it

def hexagon():
    """DENGO's symbol in 3D, from docs/brand/Logo_simbolo_dengo.svg."""
    before = set(bpy.context.scene.objects)
    bpy.ops.import_curve.svg(filepath=os.path.join(REPO, 'docs', 'brand', 'Logo_simbolo_dengo.svg'))
    parts = [o for o in bpy.context.scene.objects if o not in before and o.type == 'CURVE']
    # brand #17485F / #D87F53. At night both glow a little on their own so the symbol reads against the sky;
    # too much emission washes the orange to peach under AgX (tuned on test frames, --hexa-glow to try others)
    gk = float(arg('--hexa-glow', '0.45'))
    navy = flat('hex_navy', (0.03, 0.17, 0.30), emission=0.16 * gk, rough=0.3, metallic=0.25)
    orange = flat('hex_orange', (0.85, 0.2, 0.04), emission=0.9 * gk, rough=0.3)
    for o in parts:
        o.data.materials.clear(); o.data.materials.append(orange if 'orange' in o.name else navy)
    # measure the imported symbol, centre it and scale it to 2.4 m tall
    bpy.context.view_layer.update()
    pts = [o.matrix_world @ Vector(c) for o in parts for c in o.bound_box]
    mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    centre, height = (mn + mx) / 2, (mx.y - mn.y)
    k = 2.4 / height
    for o in parts:
        o.location -= centre
        o.data.extrude = 0.12 / k; o.data.bevel_depth = 0.015 / k
    bpy.ops.object.empty_add(location=(0, 0, 0)); root = bpy.context.object; root.name = 'DENGO'
    for o in parts:
        o.parent = root
    root.scale = (k, k, k); root.rotation_euler = (math.radians(90), 0, 0)
    bpy.ops.object.light_add(type='POINT', location=(0, 0, 0)); glow = bpy.context.object
    glow.data.energy = GLOW; glow.data.color = (1.0, 0.55, 0.25); glow.data.shadow_soft_size = 1.0; glow.parent = root
    bpy.context.view_layer.update()
    glow.matrix_world = Matrix.Translation((0, -1.6, 0.3))  # in front of the face (the root is scaled to SVG units)
    # a soft key light in front, so the faces of the symbol catch light and show their colour
    bpy.ops.object.light_add(type='AREA', location=(0, 0, 0)); key = bpy.context.object; key.name = 'hexa_key'
    key.data.energy = float(arg('--hexa-key', '0')); key.data.size = 2.5; key.data.color = (1.0, 0.93, 0.85); key.parent = root
    bpy.context.view_layer.update()
    key.matrix_world = Matrix.Translation((0, -3.2, 0.8)) @ Matrix.Rotation(math.radians(90), 4, 'X')
    return root

def atmosphere():
    w = bpy.data.worlds.new('world'); bpy.context.scene.world = w; w.use_nodes = True
    nt = w.node_tree; n = nt.nodes
    env = n.new('ShaderNodeTexEnvironment'); env.image = img(os.path.join(CACHE, 'hdri', 'moonless_golf_8k.hdr'))
    tint = n.new('ShaderNodeMix'); tint.data_type = 'RGBA'; tint.blend_type = 'MULTIPLY'; tint.inputs['Factor'].default_value = 1.0
    link(nt, env.outputs['Color'], tint.inputs['A']); tint.inputs['B'].default_value = (0.35, 0.5, 1.0, 1)
    bg = n['Background']; link(nt, tint.outputs['Result'], bg.inputs['Color']); bg.inputs['Strength'].default_value = 0.8
    # cool moonlight from above for contrast against the warm lamps
    bpy.ops.object.light_add(type='SUN', rotation=(math.radians(40), 0, math.radians(-30))); moon = bpy.context.object
    moon.name = 'moon'; moon.data.energy = 0.3; moon.data.color = (0.55, 0.68, 1.0); moon.data.angle = math.radians(1)
    # haze that catches the lamps' beams
    vol = box('haze', (39, -3, 6), (140, 50, 14))
    vm = bpy.data.materials.new('haze'); vm.use_nodes = True
    vn = vm.node_tree.nodes; vn.remove(vn['Principled BSDF'])
    pv = vn.new('ShaderNodeVolumePrincipled'); pv.inputs['Density'].default_value = 0.0035; pv.inputs['Anisotropy'].default_value = 0.45
    pv.inputs['Color'].default_value = (0.55, 0.62, 0.75, 1)
    link(vm.node_tree, pv.outputs['Volume'], vn['Material Output'].inputs['Volume'])
    vol.data.materials.append(vm)
    return env, bg, vol

def set_state(lit_roles, dawn=0.0):
    """lit_roles: places already solved (interiors, signs on). dawn: 0 night … 1 morning."""
    for role, lights in interior_lights.items():
        for L in lights: L.data.energy = 140 if role in lit_roles else 22  # a dim bulb: someone is still inside
        for L in lights: L.data.color = (0.9, 0.95, 1.0) if role == 'farmacia' else (1.0, 0.8, 0.58)
    for role, m in interior_mats.items():
        m.node_tree.nodes['Principled BSDF'].inputs['Emission Strength'].default_value = 0.55 if role in lit_roles else 0.03
    for role, ms in tubes.items():
        for m in ms: m.node_tree.nodes['Principled BSDF'].inputs['Emission Strength'].default_value = 25 if role in lit_roles else 0
    for role, m in screen_mats.items():
        m.node_tree.nodes['Principled BSDF'].inputs['Emission Strength'].default_value = 3.5 if role in lit_roles else 0.0
    for role, S in sign_lights.items():
        S.data.energy = 220 if role in lit_roles else 0
    for o in bpy.data.objects:
        if o.get('street_lamp'): o.data.energy = 4500 * (1 - dawn)
    w = bpy.context.scene.world.node_tree
    w.nodes['Background'].inputs['Strength'].default_value = 0.8 + dawn * 2.5
    for role, notes in notes_by_role.items():  # solved places' notes are gone (swallowed by the hexagon)
        for nobj in notes: nobj.hide_render = role in lit_roles

def compositor(s):
    """Bloom on the lamps and signs, and a touch of lens dispersion (Blender 5 node-group compositor)."""
    t = bpy.data.node_groups.new('post', 'CompositorNodeTree')
    t.interface.new_socket('Image', in_out='OUTPUT', socket_type='NodeSocketColor')
    rl = t.nodes.new('CompositorNodeRLayers'); out = t.nodes.new('NodeGroupOutput')
    g = t.nodes.new('CompositorNodeGlare')
    g.inputs['Type'].default_value = 'Bloom'; g.inputs['Quality'].default_value = 'High'
    g.inputs['Threshold'].default_value = 1.0; g.inputs['Strength'].default_value = 0.45; g.inputs['Size'].default_value = 0.6
    ld = t.nodes.new('CompositorNodeLensdist')
    for k, v in (('Distortion', -0.008), ('Dispersion', 0.01)):
        if k in ld.inputs: ld.inputs[k].default_value = v
    t.links.new(rl.outputs['Image'], g.inputs['Image']); t.links.new(g.outputs['Image'], ld.inputs['Image']); t.links.new(ld.outputs['Image'], out.inputs['Image'])
    s.compositing_node_group = t
    s.render.use_compositing = True

def camera(loc, target, lens=32):
    cam = bpy.data.objects.get('cam')
    if not cam:
        bpy.ops.object.camera_add(); cam = bpy.context.object; cam.name = 'cam'; bpy.context.scene.camera = cam
    cam.location = loc; look_at(cam, target); cam.data.lens = lens; cam.data.sensor_width = 36
    cam.data.dof.use_dof = True; cam.data.dof.aperture_fstop = 4.0
    cam.data.dof.focus_distance = (Vector(target) - Vector(loc)).length
    return cam

KEEP_PREFIXES = ('sign_', 'screen_', 'notice_')  # real lettering the AI pass must not repaint

def mask_pass(s, cam, path):
    """White where the scene has real lettering (signs, POS screens, wall notices), black elsewhere.
    Quick Workbench render with flat object colours, same camera, no depth of field."""
    eng, comp, dof = s.render.engine, s.render.use_compositing, cam.data.dof.use_dof
    s.render.engine = 'BLENDER_WORKBENCH'; s.render.use_compositing = False; cam.data.dof.use_dof = False
    sh = s.display.shading; sh.light = 'FLAT'; sh.color_type = 'OBJECT'
    view, expo = s.view_settings.view_transform, s.view_settings.exposure
    s.view_settings.view_transform = 'Standard'; s.view_settings.exposure = 0.0
    for o in s.objects:
        o.color = (1, 1, 1, 1) if o.name.startswith(KEEP_PREFIXES) else (0, 0, 0, 1)
    world_col = s.world.color[:]; s.world.color = (0, 0, 0)
    s.render.filepath = path; bpy.ops.render.render(write_still=True); print('MASK', path)
    s.render.engine, s.render.use_compositing, cam.data.dof.use_dof = eng, comp, dof
    s.view_settings.view_transform = view; s.view_settings.exposure = expo; s.world.color = world_col

# ───────────────────────── stills for the look approval
STILLS = {
    'noche': dict(cam=((-8, -6.2, 1.9), (30, 2.5, 4.2)), lit=[], hexa=((26, -3.0, 10.5), 0.0)),
    'tienda': dict(cam=((4.5, -5.8, 1.6), (10.5, 2.0, 2.8)), lit=['tienda'], hexa=((16, -2.0, 7.5), 0.6)),
    'recorrido': dict(cam=((14, -6.5, 2.4), (40, 2.0, 4.0)), lit=['tienda', 'oficina'], hexa=((36.5, -1.6, 7.6), 1.2)),
    'amanecer': dict(cam=((53, -4.2, 1.8), (68, 1.2, 3.4)), lit=['tienda', 'oficina', 'restaurante', 'colegio', 'farmacia'], hexa=((70, -1.5, 9.0), 2.0), dawn=1.0),
}

# ───────────────────────── «Así crece un negocio con DENGO»: La Bendición in five stages, same shot
EVOLUCION = [
    # name, lit, sun elevation (None = night), props shown
    ('1_cuaderno', False, None, set()),
    ('2_caja', True, None, set()),
    ('3_factura', True, 5, {'promo', 'fel', 'sign2'}),
    ('4_pedidos', True, 9, {'promo', 'fel', 'sign2', 'pedidos', 'cajas'}),
    ('5_crece', True, 14, {'promo', 'fel', 'pedidos', 'cajas', 'piso2'}),
]

def evolucion_props():
    """Things La Bendición gains as it grows. Returns {key: [objects]} (all hidden at first)."""
    gen = os.path.join(CACHE, 'gen'); x0, w, h = 6, 9, 4.2; ox = x0 + w / 2
    P = {}
    P['promo'] = [plane('notice_ev_promo', (x0 + 0.75, FRONT - 0.03, 1.55), (0.95, 1.3), mat=image_mat('ev_promo', os.path.join(gen, 'wall_promo.png'), rough=0.8))]
    P['fel'] = [plane('notice_ev_fel', (x0 + w - 0.8, FRONT - 0.03, 1.9), (1.0, 0.62), mat=image_mat('ev_fel', os.path.join(gen, 'wall_fel.png'), rough=0.8))]
    P['pedidos'] = [plane('notice_ev_pedidos', (ox, FRONT - 0.16, 2.3), (1.6, 0.9), mat=image_mat('ev_pedidos', os.path.join(gen, 'wall_pedidos.png'), rough=0.8))]
    P['cajas'] = place('cardboard_box_01', (ox - 1.2, FRONT - 0.45, 0.18)) + place('cardboard_box_01', (ox - 0.75, FRONT - 0.5, 0.18), rot_z=0.4)
    sz = min(2.7 + 0.88, h - 0.3 - 0.6)  # same height as the original sign (see building())
    P['sign2'] = [plane('sign_ev_v2', (ox, FRONT - 0.24, sz), (min(w - 0.6, 6.4), 1.15), mat=image_mat('ev_sign2', os.path.join(gen, 'sign_tienda_v2.png'), rough=0.6))]
    # it grew: a second floor over the shop and the lot next door joined in, one paint job, one long sign
    wall = pbr('ev_wall2', 'painted_plaster_wall', tint=(0.42, 0.67, 0.86), scale=0.45, grime=True)
    up = [box('ev_piso2', (x0 + 7, FRONT + 4, h + 1.6), (13.94, 8, 3.2), wall),
          box('ev_ledge2', (x0 + 7, FRONT - 0.08, h + 3.05), (13.94, 0.22, 0.3), wall),
          box('ev_vecino', (17.5, FRONT + 3.5, h / 2), (4.94, 7, h), wall)]
    glass = flat('ev_win', (0.04, 0.05, 0.06), rough=0.05, metallic=0.3)
    frame = flat('ev_frame', (0.12, 0.12, 0.13), rough=0.4)
    for k, wx in enumerate((x0 + 1.6, x0 + 4.6, x0 + 7.6, x0 + 10.6)):
        up.append(plane(f'ev_win_{k}', (wx, FRONT - 0.02, h + 1.6), (1.5, 1.2), mat=glass))
        up.append(box(f'ev_winf_{k}', (wx, FRONT - 0.04, h + 1.0), (1.6, 0.08, 0.06), frame))
    up.append(plane('sign_ev_grande', (x0 + 7, FRONT - 0.3, sz), (12.6, 1.3), mat=image_mat('ev_sign3', os.path.join(gen, 'sign_tienda_grande.png'), rough=0.6)))
    # the new side opens as a lit display window
    up.append(plane('ev_vitrina', (17.5, FRONT - 0.02, 1.45), (3.2, 1.9), mat=image_mat('ev_vitrinam', os.path.join(gen, 'interior_tienda.png'), emission=0.35, rough=0.15)))
    for (fx, fz, fw, fh) in ((17.5, 2.42, 3.4, 0.08), (17.5, 0.48, 3.4, 0.08), (15.86, 1.45, 0.08, 2.0), (19.14, 1.45, 0.08, 2.0), (17.5, 1.45, 0.06, 2.0)):
        up.append(box(f'ev_vitf_{fx}_{fz}', (fx, FRONT - 0.05, fz), (fw, 0.08, fh), frame))
    P['piso2'] = up
    for objs in P.values():
        for o in objs: o.hide_render = True
    return P

def evolucion(s, hexa):
    P = evolucion_props()
    for o in [hexa] + list(hexa.children_recursive): o.hide_render = True
    for notes in notes_by_role.values():
        for nobj in notes: nobj.hide_render = True
    old_sign = bpy.data.objects['sign_tienda']
    import re
    hidden_by_growth = [o for o in s.objects if re.search(r'_15(_|$|\.)', o.name) or o.name.startswith(('bld_6', 'ledge_6'))]
    was_hidden = {o.name: o.hide_render for o in hidden_by_growth}
    cam = camera((12.5, -8.6, 1.6), (12.5, 2.0, 2.6), lens=22)
    w = s.world.node_tree; night_col = w.nodes['Background'].inputs['Color'].links[0].from_socket
    os.makedirs(os.path.join(OUT, 'evolucion'), exist_ok=True)
    only = arg('--only')
    for name, lit, sun, props in EVOLUCION:
        if only and name not in only.split(','): continue
        for k, objs in P.items():
            for o in objs: o.hide_render = k not in props
        old_sign.hide_render = bool(props & {'sign2', 'piso2'})
        for o in hidden_by_growth: o.hide_render = was_hidden[o.name] or ('piso2' in props and not o.name.startswith('bld_6'))
        set_state(['tienda'] if lit else [], 1.0 if sun is not None else 0.0)
        for notes in notes_by_role.values():  # the notes go live on the web, never in the picture
            for nobj in notes: nobj.hide_render = True
        s.view_settings.exposure = {None: 0.0, 5: 0.0, 9: -0.9, 14: -1.7}.get(sun, 0.0)
        if sun is not None:  # daylight: the sign's lamp is off
            for S in sign_lights.values(): S.data.energy = 0
        if sun is not None:
            sky = w.nodes.get('sky') or w.nodes.new('ShaderNodeTexSky'); sky.name = 'sky'
            sky.sun_elevation = math.radians(sun); sky.sun_rotation = math.radians(200)
            link(w, sky.outputs['Color'], w.nodes['Background'].inputs['Color']); w.nodes['Background'].inputs['Strength'].default_value = 0.12
            bpy.data.objects['haze'].hide_render = True
        else:
            link(w, night_col, w.nodes['Background'].inputs['Color']); bpy.data.objects['haze'].hide_render = False
        s.render.filepath = os.path.join(OUT, 'evolucion', f'{name}.png')
        bpy.ops.render.render(write_still=True); print('EVO', s.render.filepath)
        mask_pass(s, cam, os.path.join(OUT, 'evolucion', f'{name}_mask.png'))

# ───────────────────────── homepage keyframes («La calle que se enciende»)
# One photo per moment of the story; the web crossfades them and moves the camera inside each one
# with its depth map. Hexagon and notes are NOT rendered: the browser draws them live, using keys.json.
ORDER = ['tienda', 'oficina', 'restaurante', 'colegio', 'farmacia']

def stop_cams(role):
    X = STOP_X[role]
    tall = {'colegio': (8, 3.6, 26), 'oficina': (6.5, 3.4, 28)}.get(role, (6, 3.0, 30))
    h = ((X - tall[0], -5.8, 1.7), (X, 2.0, tall[1]), tall[2])
    # phone: closer and a little to the right, so the pole at X-1.5 stays out of the frame
    v = ((X + 2.0, -4.8, 1.5), (X + 0.3, 2.0, 2.7 if role != 'colegio' else 3.3), 22 if role != 'colegio' else 19)
    return h, v

def keyframes():
    keys = [dict(id='intro', lit=[], cam_h=((-8, -6.2, 1.9), (30, 2.5, 4.2), 32), cam_v=((-4, -6.4, 1.7), (14, 2.0, 2.4), 20),
                 hexa=(26, -3.0, 10.5), dawn=0.0)]
    done = []
    for role in ORDER:
        h, v = stop_cams(role); X = STOP_X[role]
        keys.append(dict(id=f'{role}_off', stop=role, lit=list(done), cam_h=h, cam_v=v, hexa=(X + 2.5, -1.8, 7.2), dawn=0.0))
        done.append(role)
        keys.append(dict(id=f'{role}_on', stop=role, lit=list(done), cam_h=h, cam_v=v, hexa=(X + 2.5, -1.8, 7.2), dawn=0.0))
    keys.append(dict(id='amanecer', lit=list(done), cam_h=((53, -4.2, 1.8), (68, 1.2, 3.4), 30), cam_v=((58, -6.0, 1.7), (68, 1.5, 2.5), 20),
                     hexa=(66, -1.0, 6.4), dawn=1.0))
    return keys

def fov_v(lens, w, h):
    """Vertical field of view (radians) for Blender's AUTO sensor fit with a 36 mm sensor."""
    if w >= h: return 2 * math.atan(math.tan(math.atan(18 / lens)) * h / w)
    return 2 * math.atan(18 / lens)

def depth_pass(s, cam, path):
    """Inverse depth (white = near, black = sky) for the 2.5D parallax in the browser."""
    m = bpy.data.materials.get('depth_override')
    if not m:
        m = bpy.data.materials.new('depth_override'); m.use_nodes = True
        nt = m.node_tree; n = nt.nodes; n.remove(n['Principled BSDF'])
        cd = n.new('ShaderNodeCameraData'); dv = n.new('ShaderNodeMath'); dv.operation = 'DIVIDE'; dv.inputs[0].default_value = 4.0
        link(nt, cd.outputs['View Z Depth'], dv.inputs[1])
        cl = n.new('ShaderNodeClamp'); link(nt, dv.outputs['Value'], cl.inputs['Value'])
        em = n.new('ShaderNodeEmission'); link(nt, cl.outputs['Result'], em.inputs['Strength']); em.inputs['Color'].default_value = (1, 1, 1, 1)
        link(nt, em.outputs['Emission'], n['Material Output'].inputs['Surface'])
    vl = s.view_layers[0]; world = s.world; comp = s.render.use_compositing; dof = cam.data.dof.use_dof
    samples = s.cycles.samples; view, expo = s.view_settings.view_transform, s.view_settings.exposure
    haze = bpy.data.objects['haze']; haze_h = haze.hide_render
    vl.material_override = m; s.world = None; s.render.use_compositing = False; cam.data.dof.use_dof = False
    s.cycles.samples = 8; s.view_settings.view_transform = 'Standard'; s.view_settings.exposure = 0.0; haze.hide_render = True
    s.render.filepath = path; bpy.ops.render.render(write_still=True); print('DEPTH', path)
    vl.material_override = None; s.world = world; s.render.use_compositing = comp; cam.data.dof.use_dof = dof
    s.cycles.samples = samples; s.view_settings.view_transform = view; s.view_settings.exposure = expo; haze.hide_render = haze_h

def keys_mode(s, hexa):
    for o in [hexa] + list(hexa.children_recursive): o.hide_render = True
    orients = arg('--orient', 'horizontal,vertical').split(',')
    only = arg('--only')
    w_full, h_full = s.render.resolution_x, s.render.resolution_y
    notes = []
    for role, objs in notes_by_role.items():
        for o in objs:
            # plane() bakes the transform into the mesh, so export the quad itself (world corners + UVs, face loop order)
            me = o.data; uv = me.uv_layers.active.data; face = me.polygons[0]
            corners = [list(o.matrix_world @ me.vertices[me.loops[li].vertex_index].co) for li in face.loop_indices]
            uvs = [list(uv[li].uv) for li in face.loop_indices]
            notes.append(dict(role=role, tex=o.name[len('note_'):], corners=corners, uvs=uvs))
    keys = keyframes()
    w = s.world.node_tree; night_col = w.nodes['Background'].inputs['Color'].links[0].from_socket
    for orient in orients:
        if orient == 'vertical': s.render.resolution_x, s.render.resolution_y = min(w_full, h_full), max(w_full, h_full)
        else: s.render.resolution_x, s.render.resolution_y = max(w_full, h_full), min(w_full, h_full)
        out = os.path.join(OUT, 'keys', orient); os.makedirs(out, exist_ok=True)
        meta = dict(width=s.render.resolution_x, height=s.render.resolution_y, notes=notes, keys=[])
        for k in keys:
            loc, target, lens = k['cam_v' if orient == 'vertical' else 'cam_h']
            meta['keys'].append(dict(id=k['id'], stop=k.get('stop'), lit=k['lit'], camera=dict(position=list(loc), target=list(target), lens=lens,
                                     fov=math.degrees(fov_v(lens, s.render.resolution_x, s.render.resolution_y))), hexa=list(k['hexa'])))
            if only and k['id'] not in only.split(','): continue
            set_state(k['lit'], k['dawn'])
            for objs in notes_by_role.values():
                for o in objs: o.hide_render = True
            if k['dawn']:
                sky = w.nodes.get('sky') or w.nodes.new('ShaderNodeTexSky'); sky.name = 'sky'
                sky.sun_elevation = math.radians(4); sky.sun_rotation = math.radians(70)
                link(w, sky.outputs['Color'], w.nodes['Background'].inputs['Color']); w.nodes['Background'].inputs['Strength'].default_value = 0.12
                bpy.data.objects['haze'].hide_render = True
            else:
                link(w, night_col, w.nodes['Background'].inputs['Color']); bpy.data.objects['haze'].hide_render = False
            cam = camera(loc, target, lens)
            s.render.filepath = os.path.join(out, f"{k['id']}.png")
            bpy.ops.render.render(write_still=True); print('KEY', s.render.filepath)
            mask_pass(s, cam, os.path.join(out, f"{k['id']}_mask.png"))
            depth_pass(s, cam, os.path.join(out, f"{k['id']}_depth.png"))
        with open(os.path.join(out, 'keys.json'), 'w', encoding='utf-8') as f:
            json.dump(meta, f, indent=1, ensure_ascii=False)
        print('KEYS', os.path.join(out, 'keys.json'))

# ───────────────────────── homepage v2: one continuous camera move, played by the scroll
# aerial → front of the whole street → for each place: close in, the hexagon swallows the notes, a floating
# screen with the system comes out, the place lights up, back out to the front → dawn.
def kv(socket, value, frame):
    socket.default_value = value; socket.keyframe_insert('default_value', frame=frame)

def fcurves_of(idblock):
    """F-curves of an animated datablock (Blender 5 layered actions, with the legacy path as fallback)."""
    ad = idblock.animation_data
    if not ad or not ad.action: return []
    act = ad.action
    try:
        return list(act.fcurves)
    except AttributeError:
        out = []
        for layer in act.layers:
            for strip in layer.strips:
                cb = strip.channelbag(ad.action_slot)
                if cb: out += list(cb.fcurves)
        return out

def add_noise(idblock, path, strength, scale, index=None):
    for fc in fcurves_of(idblock):
        if fc.data_path == path and (index is None or fc.array_index == index):
            m = fc.modifiers.new('NOISE'); m.strength = strength; m.scale = scale; m.phase = random.uniform(0, 100)

def center_origin(objs):
    """plane()/box() bake their transform; move the origin back to the middle so they can turn and scale in place."""
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.origin_set(type='ORIGIN_GEOMETRY', center='BOUNDS')
    bpy.ops.object.select_all(action='DESELECT')

def pop(o, frame, full=1.0, length=10):
    """Appears with an overshoot: nothing → 118 % → 95 % → 100 %."""
    base = o.scale.copy() if full == 1.0 else Vector((full, full, full))
    for df, k in ((0, 0.001), (int(length * 0.6), 1.18), (int(length * 0.8), 0.95), (length, 1.0)):
        o.scale = base * k; o.keyframe_insert('scale', frame=frame + df)

def sparks(name, frame, at, count=26, colour=(1.0, 0.62, 0.3)):
    """A burst of little glowing sparks flying out from a point, falling a bit and fading."""
    mat = flat(f'{name}_m', colour, emission=40)
    for k in range(count):
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=0.045, location=at)
        sp = bpy.context.object; sp.name = f'{name}_{k}'; sp.data.materials.append(mat)
        d = Vector((random.uniform(-1, 1), random.uniform(-0.6, 0.6), random.uniform(-0.3, 1))).normalized() * random.uniform(1.4, 3.2)
        sp.scale = (0.001,) * 3; sp.keyframe_insert('scale', frame=frame - 1); sp.keyframe_insert('location', frame=frame)
        sp.scale = (1,) * 3; sp.keyframe_insert('scale', frame=frame)
        sp.location = at + d * 0.6 + Vector((0, 0, 0.25)); sp.keyframe_insert('location', frame=frame + 5)
        sp.location = at + d + Vector((0, 0, -0.9)); sp.keyframe_insert('location', frame=frame + 16)
        sp.scale = (0.001,) * 3; sp.keyframe_insert('scale', frame=frame + 16)

def flicker(fa, setters, on, off):
    """Fluorescent start: on/off a few times, then stays on. setters(value, frame) keyframe the lights."""
    pattern = [off, on * 0.8, off, off, on, on * 0.2, on, on]
    for k, v in enumerate(pattern):
        setters(v, fa + k * 2)

def light_up(role, fa, fb):
    """The place goes from dark to lit: tubes flicker on, then the interior, sign and counter screen."""
    def em(m, a, b, f1, f2):
        sock = m.node_tree.nodes['Principled BSDF'].inputs['Emission Strength']
        kv(sock, a, f1); kv(sock, b, f2)
    def tube_set(v, f):
        for m in tubes.get(role, []): kv(m.node_tree.nodes['Principled BSDF'].inputs['Emission Strength'], v, f)
        for L in interior_lights.get(role, []): L.data.energy = 22 + v * 4.7; L.data.keyframe_insert('energy', frame=f)
    tube_set(0, fa - 1)
    flicker(fa, tube_set, 25.0, 0.0)
    if role in interior_mats: em(interior_mats[role], 0.03, 0.55, fa, fb)
    if role in screen_mats: em(screen_mats[role], 0.0, 3.5, fa + 6, fb)
    S = sign_lights.get(role)
    if S:
        S.data.energy = 0; S.data.keyframe_insert('energy', frame=fa + 4)
        S.data.energy = 260; S.data.keyframe_insert('energy', frame=fb)

def dawn_world(fa, fb):
    w = bpy.context.scene.world; nt = w.node_tree; n = nt.nodes
    night = n['Background']; out = n['World Output']
    sky = n.new('ShaderNodeTexSky'); sky.name = 'sky'; sky.sun_rotation = math.radians(70)
    sky.sun_elevation = math.radians(2); sky.keyframe_insert('sun_elevation', frame=fa)
    day = n.new('ShaderNodeBackground'); day.inputs['Strength'].default_value = 0.12; link(nt, sky.outputs['Color'], day.inputs['Color'])
    mix = n.new('ShaderNodeMixShader'); link(nt, night.outputs['Background'], mix.inputs[1]); link(nt, day.outputs['Background'], mix.inputs[2])
    link(nt, mix.outputs['Shader'], out.inputs['Surface'])
    kv(mix.inputs['Fac'], 0.0, fa); kv(mix.inputs['Fac'], 1.0, fb)
    for o in bpy.data.objects:
        if o.get('street_lamp'):
            o.data.energy = 4500; o.data.keyframe_insert('energy', frame=fa)
            o.data.energy = 0; o.data.keyframe_insert('energy', frame=fb)
    for m in bpy.data.materials:  # the bulbs themselves go dark too
        if m.name.startswith('bulbm_'):
            sock = m.node_tree.nodes['Principled BSDF'].inputs['Emission Strength']; kv(sock, 60, fa); kv(sock, 0, fb)
    haze = bpy.data.materials['haze'].node_tree.nodes['Principled Volume'].inputs['Density']
    kv(haze, 0.0035, fa); kv(haze, 0.0, fb)
    return sky

# chapters of the homepage video; the web reads them from timeline.json for the story clock
F_INTRO, F_STOP, F_DAWN, F_GROW, F_END = 60, 142, 44, 156, 36
F_FRONT = 12  # extra frames standing in front of each place before its notes react (a scroll stop lands there)
FRONT_CAM = ((39, -36, 3.2), (39, 2, 5.2), 22)
SHOP_CAM = ((12.5, -9.6, 1.7), (12.5, 2.0, 3.3), 21)
CLOCK = {'intro': '7:40 p. m.', 'tienda': '8:05 p. m.', 'oficina': '8:40 p. m.', 'restaurante': '9:15 p. m.', 'colegio': '9:50 p. m.',
         'farmacia': '10:30 p. m.', 'amanecer': '6:00 a. m.', 'crece': '7:00 a. m.', 'factura': 'Semanas después', 'pedidos': 'Meses después',
         'piso2': 'Un día'}

def timeline():
    marks = {'intro': 0}
    f = F_INTRO
    for role in ORDER:
        marks[role] = f; f += F_STOP
    marks['amanecer'] = f; f += F_DAWN
    marks['crece'] = f
    marks['factura'] = f + 30; marks['pedidos'] = f + 72; marks['piso2'] = f + 112
    f += F_GROW
    marks['calle'] = f; marks['fin'] = f + F_END
    return marks

PEOPLE_DIR = os.path.join(CACHE, 'people', 'mixamo')  # Mixamo characters (free for commercial renders), not versioned

def person(fname, loc, facing, height, start, walk_to=None, end=None, until=None):
    """Imports a Mixamo FBX, sizes it, makes its clip loop, places it, and keeps it hidden until `start`.
    facing: direction in degrees (0 = walking towards +X). walk_to: where it is by frame `end`."""
    path = os.path.join(PEOPLE_DIR, fname)
    if not os.path.exists(path): print('SIN PERSONA', fname); return None
    before = set(bpy.data.objects)
    bpy.ops.import_scene.fbx(filepath=path)
    new = [o for o in bpy.data.objects if o not in before]
    arm = next(o for o in new if o.type == 'ARMATURE'); meshes = [o for o in new if o.type == 'MESH']
    bpy.context.view_layer.update()
    top = max((o.matrix_world @ v.co).z for o in meshes for v in list(o.data.vertices)[::40])
    arm.scale = arm.scale * (height / top)
    for o in meshes:  # 16 people at 4K textures overflow the laptop's 8 GB VRAM (driver crash): 1K is plenty at this distance
        for m in o.data.materials:
            if m and m.use_nodes:
                for nd in m.node_tree.nodes:
                    im = getattr(nd, 'image', None)
                    if im and max(im.size) > 1024 and not im.get('reducida'):
                        k = 1024 / max(im.size); im.scale(max(1, int(im.size[0] * k)), max(1, int(im.size[1] * k))); im['reducida'] = True
    for o in meshes:  # Mixamo materials come out glossy as plastic; cloth and skin are matte
        for m in o.data.materials:
            if m and m.use_nodes and 'Principled BSDF' in m.node_tree.nodes:
                b = m.node_tree.nodes['Principled BSDF']
                if not b.inputs['Roughness'].is_linked: b.inputs['Roughness'].default_value = 0.72
                b.inputs['Specular IOR Level'].default_value = 0.25
    for fc in fcurves_of(arm):  # the walk/talk clip repeats forever
        if not any(md.type == 'CYCLES' for md in fc.modifiers): fc.modifiers.new('CYCLES')
    ad = arm.animation_data
    if ad and ad.action:  # each person starts at a different point of the cycle
        ad.action_extrapolation = 'HOLD'
    arm.rotation_euler.z = math.radians(facing + 90)  # Mixamo faces -Y; +90° turns it to walk along +X
    arm.location = loc; arm.keyframe_insert('location', frame=start)
    if walk_to is not None:
        arm.location = walk_to; arm.keyframe_insert('location', frame=end)
        for fc in fcurves_of(arm):
            if fc.data_path == 'location':
                for kp in fc.keyframe_points: kp.interpolation = 'LINEAR'
    for o in meshes:  # each one is on screen only from `start` (to `until`)
        o.hide_render = True; o.keyframe_insert('hide_render', frame=0)
        o.hide_render = False; o.keyframe_insert('hide_render', frame=start)
        if until is not None: o.hide_render = True; o.keyframe_insert('hide_render', frame=until)
    return arm

def screen_mat(name, path, strength=0.5):
    """A screen lights itself: pure emission, so street lamps don't wash out the capture."""
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; n = nt.nodes; n.remove(n['Principled BSDF'])
    t = n.new('ShaderNodeTexImage'); t.image = img(path)
    e = n.new('ShaderNodeEmission'); e.inputs['Strength'].default_value = strength
    link(nt, t.outputs['Color'], e.inputs['Color']); link(nt, e.outputs['Emission'], n['Material Output'].inputs['Surface'])
    return m

def shopkeepers():
    """Someone behind every counter, all night long (Mixamo idle/talk clips)."""
    who = {'tienda': ('martha-standing.fbx', 1.58), 'oficina': ('adam-standing.fbx', 1.70), 'restaurante': ('louise-talking.fbx', 1.60),
           'colegio': ('leonard-talking.fbx', 1.68), 'farmacia': ('remy-standing.fbx', 1.66)}
    for x0, w, h, d, t, c, role in LOTS:
        if role not in who: continue
        ox = x0 + w / 2; ow = min(4.2, w - 2.2)
        person(who[role][0], (ox + ow * 0.18, FRONT + 1.6, 0.2), -90, who[role][1], 0)

def street_life(marks):
    """Morning: people walk both sidewalks, someone chats outside La Bendición, a customer at its counter."""
    a = marks['amanecer'] + 18; z = 0.18; fin = marks['fin']
    speed = 1.25 / 24  # metres per frame (24 fps walk clip)
    def walker(f, x0, y, direction, height):
        x1 = x0 + direction * speed * (fin - a)
        person(f, (x0, y, z), 0 if direction > 0 else 180, height, a, (x1, y, z), fin)
    walker('kate-walking.fbx', -2.0, 0.55, 1, 1.60)
    walker('adam-walking.fbx', 27.0, 0.75, -1, 1.69)
    # the far sidewalk is right under the shop camera: its walkers stay down the street, seen in the wide shots
    walker('megan-walking.fbx', 46.0, -8.1, -1, 1.58)
    walker('josh-walking.fbx', 26.0, -7.8, 1, 1.68)
    walker('bryce-walking.fbx', 44.0, 0.6, -1, 1.70)
    walker('louise-walking.fbx', 52.0, -8.2, 1, 1.61)
    walker('remy_walking.fbx', 58.0, 0.7, -1, 1.66)
    walker('martha-walking.fbx', 50.0, -7.9, -1, 1.59)
    # standing still: a customer at the counter (back to us), two neighbours chatting by the shop, two outside the comedor
    person('j-talking.fbx', (11.1, FRONT - 0.55, z), 90, 1.62, a)          # a customer at La Bendición's counter
    person('brian-talking.fbx', (14.6, FRONT - 1.1, z), 10, 1.67, a)       # two neighbours chatting by the shop
    person('adam-standing.fbx', (15.7, FRONT - 1.0, z), 190, 1.70, a)

def night_life(marks):
    """The street is not empty at 8 p. m.: neighbours chat outside, someone waits, and a passer-by crosses every close-up.
    Everyone goes home before dawn (the morning has its own people, see street_life)."""
    z = 0.18; dawn = marks['amanecer']; speed = 1.25 / 24
    # (file, (x, y), facing deg, height); facing 0 = towards +X, -90 = towards the street
    for f, loc, facing, hgt in (
            ('brian-talking.fbx', (4.4, 1.05), 0, 1.67), ('louise-talking.fbx', (5.25, 1.0), 180, 1.60),   # by La Bendicion
            ('remy-standing.fbx', (21.2, 1.1), -70, 1.66),                                                 # waiting at the office door
            ('j-talking.fbx', (36.1, 1.15), 10, 1.62), ('leonard-talking.fbx', (36.95, 1.2), 190, 1.68),    # outside the comedor
            ('martha-standing.fbx', (49.6, 1.05), -100, 1.58),                                             # a mum outside the school
            ('adam-standing.fbx', (68.6, FRONT - 0.55), 90, 1.70)):                                        # a customer at the pharmacy
        person(f, (loc[0], loc[1], z), facing, hgt, 0, until=dawn)
    walkers = ['j-walking.fbx', 'brian-walking.fbx', 'kate-walking.fbx', 'megan-walking.fbx', 'josh-walking.fbx']
    for i, role in enumerate(ORDER):  # one passer-by per stop, crossing the close-up while we stand there
        f0 = marks[role]; X = STOP_X[role]; d = 1 if i % 2 == 0 else -1
        a, b = f0 + 14, f0 + F_STOP - 10; x0 = X - d * 4.5
        person(walkers[i], (x0, 0.3, z), 0 if d > 0 else 180, 1.6 + 0.03 * (i % 3), a, (x0 + d * speed * (b - a), 0.3, z), b, until=b)

def bird_mesh(name, mat):
    """A pigeon in a few primitives (seen small and against the light: the silhouette is what counts)."""
    parts = []
    bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=0.09, location=(0, 0, 0)); b = bpy.context.object; b.scale = (1.5, 0.85, 0.9); parts.append(b)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=6, radius=0.05, location=(0.13, 0, 0.07)); parts.append(bpy.context.object)
    bpy.ops.mesh.primitive_cone_add(vertices=6, radius1=0.05, depth=0.16, location=(-0.17, 0, 0.0), rotation=(0, math.radians(-100), 0)); t = bpy.context.object; t.scale = (1, 1.2, 0.35); parts.append(t)
    for o in parts: o.data.materials.append(mat)
    bpy.ops.object.select_all(action='DESELECT')
    for o in parts: o.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]; bpy.ops.object.join(); o = bpy.context.object; o.name = name
    bpy.ops.object.transform_apply(scale=True)
    return o

def wing(name, mat, side):
    bpy.ops.mesh.primitive_plane_add(size=1, location=(0, 0, 0)); w = bpy.context.object; w.name = name
    w.scale = (0.16, 0.24, 1); bpy.ops.object.transform_apply(scale=True)
    for v in w.data.vertices: v.co.y += 0.12 * side  # hinge at the body
    w.data.materials.append(mat)
    return w

def birds(marks):
    """Pigeons asleep on the low cable over each stop at night (they shuffle a little and fly off at dawn), moths around
    the street lamps, and in the morning a flock crosses the sky over La Bendicion."""
    mat = flat('pichon', (0.07, 0.07, 0.08), rough=0.8)
    # the lowest cable between poles: same Bezier as curve(), evaluated where the birds sit
    tops = [Vector((x, 0.6, 8.6)) for x in POLES]
    dy, dz, sag = -0.2, -1.3, 0.6 + 4 * 0.15
    def on_cable(a, b, t):
        a = a + Vector((0, dy, dz)); b = b + Vector((0, dy, dz)); mid = (a + b) / 2 - Vector((0, 0, sag))
        h1 = a + (mid - a) * 0.6 + Vector((0, 0, -sag * 0.4)); h2 = b + (mid - b) * 0.6 + Vector((0, 0, -sag * 0.4))
        u = 1 - t
        return a * u ** 3 + h1 * 3 * u * u * t + h2 * 3 * u * t * t + b * t ** 3
    dawn = marks['amanecer'] + F_DAWN // 2
    for role in ORDER:
        X = STOP_X[role]; k = min(range(len(tops) - 1), key=lambda i: abs((tops[i].x + tops[i + 1].x) / 2 - X))
        for j in range(random.randint(3, 5)):
            for _ in range(50):  # never over the notes (a bird on the text hides it)
                t = random.uniform(0.08, 0.92); p = on_cable(tops[k], tops[k + 1], t)
                if abs(p.x - X) > 4.6: break
            bd = bird_mesh(f'pichon_{role}_{j}', mat); bd.location = p + Vector((0, 0, 0.1))
            bd.rotation_euler = (0, 0, math.radians(random.choice([90, -90]) + random.uniform(-25, 25)))
            bd.keyframe_insert('rotation_euler', frame=0); add_noise(bd, 'rotation_euler', 0.25, 18, index=2)
            bd.keyframe_insert('location', frame=dawn - 2)
            bd.location = p + Vector((random.uniform(8, 14), random.uniform(-3, 3), random.uniform(4, 7))); bd.keyframe_insert('location', frame=dawn + 22)
            bd.hide_render = False; bd.keyframe_insert('hide_render', frame=dawn + 21); bd.hide_render = True; bd.keyframe_insert('hide_render', frame=dawn + 22)
    moth = flat('palomilla', (1.0, 0.85, 0.6), emission=25)
    for i, x in enumerate(POLES):
        for j in range(6):
            bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=0.025, location=(x + random.uniform(-.5, .5), -0.6 + random.uniform(-.5, .5), 6.8 + random.uniform(-.4, .3)))
            m = bpy.context.object; m.name = f'palomilla_{i}_{j}'; m.data.materials.append(moth)
            m.keyframe_insert('location', frame=0); add_noise(m, 'location', 0.45, 6)
            m.hide_render = False; m.keyframe_insert('hide_render', frame=0)
            m.hide_render = True; m.keyframe_insert('hide_render', frame=marks['amanecer'] + 20)
    # the morning flock: wings flap (a cycle), the group flies across the sky behind the shop
    g = marks['crece']
    for fl, (fa, fb, p0, p1) in enumerate(((g + 28, g + 100, Vector((-6, 9, 7.5)), Vector((34, 6, 10.5))),
                                           (marks['calle'] - 6, marks['fin'], Vector((48, 10, 9)), Vector((8, 4, 12))))):
        head = (p1 - p0).normalized()
        for j in range(9):
            off = Vector((-j * random.uniform(0.6, 1.1), random.uniform(-1.5, 1.5) + (j % 2) * 0.7, random.uniform(-0.5, 0.6)))
            bd = bird_mesh(f'vuelo_{fl}_{j}', mat)
            bd.rotation_euler = (0, 0, math.atan2(head.y, head.x))
            for side in (1, -1):
                w = wing(f'ala_{fl}_{j}_{side}', mat, side); w.parent = bd
                for kf, ang in ((0, 35), (3, -30), (6, 35)):
                    w.rotation_euler = (math.radians(ang * side), 0, 0); w.keyframe_insert('rotation_euler', frame=kf + j)
                for fc in fcurves_of(w): fc.modifiers.new('CYCLES')
            bd.location = p0 + off; bd.keyframe_insert('location', frame=fa)
            bd.location = p1 + off * 1.3 + Vector((0, 0, random.uniform(-.5, .5))); bd.keyframe_insert('location', frame=fb)
            for fc in fcurves_of(bd):
                if fc.data_path == 'location':
                    for kp in fc.keyframe_points: kp.interpolation = 'LINEAR'
            for f, hid in ((0, True), (fa, False), (fb, True)):
                for o in (bd, *bd.children): o.hide_render = hid; o.keyframe_insert('hide_render', frame=f)

def DAY_LIGHT(f1, f2, f3):
    # (frame, sun elevation °, exposure): tuned on Cycles test frames
    return ((f1, 4, float(arg('--ex1', '0.3'))), (f2, 10, float(arg('--ex2', '-0.4'))), (f3, 16, float(arg('--ex3', '-1.0'))))

def anim_mode(s, hexa):
    marks = timeline()
    s.frame_start, s.frame_end = 0, marks['fin']
    # phones get their own shots: no room for the whole street side by side, so the «front» becomes a look down
    # the street from the sidewalk, and close-ups come nearer so each place fills the width
    global FRONT_CAM, SHOP_CAM
    V = arg('--orient', 'horizontal') == 'vertical'
    if V:
        FRONT_CAM = ((-6, -6.6, 2.2), (40, 1, 4.2), 20)
        SHOP_CAM = ((12.5, -7.5, 1.6), (12.5, 2.0, 4.0), 17)
    CL = 18 if V else 30
    for o in s.objects:  # the opposite sidewalk's buildings would hide the wide front view (phones look down the street instead)
        if o.name.startswith('south_') and not V: o.hide_render = True
    gen = os.path.join(CACHE, 'gen')
    set_state([], 0.0)

    all_notes = [n for ns in notes_by_role.values() for n in ns]
    for n in all_notes: n.hide_render = False
    center_origin(all_notes)
    if V:  # phones look up at the notes from the sidewalk: tilt each one to face that camera instead of the sky
        for role, ns in notes_by_role.items():
            cam_pt = Vector((STOP_X[role] + 0.4, FRONT - 9.0, 1.7))
            h = next(l for l in LOTS if l[6] == role)[2]
            for n in ns:  # narrow frame: notes a bit closer together, and over tall buildings lower (clear of the symbol)
                n.location.x = STOP_X[role] + (n.location.x - STOP_X[role]) * (0.85 if len(ns) > 2 else 1.0)
                n.location.z -= max(0.0, h - 4.2) * 0.45
                d = cam_pt - n.location; n.rotation_euler.x = math.atan2(-d.z, -d.y)
    for n in all_notes:
        n.keyframe_insert('location', frame=0); n.keyframe_insert('scale', frame=0); n.keyframe_insert('rotation_euler', frame=0)

    # camera aimed at an animated empty (Track To): every move is position + target + lens
    cam = camera(*FRONT_CAM)
    bpy.ops.object.empty_add(location=FRONT_CAM[1]); aim = bpy.context.object; aim.name = 'aim'
    cam.constraints.clear(); tt = cam.constraints.new('TRACK_TO'); tt.target = aim; tt.track_axis = 'TRACK_NEGATIVE_Z'; tt.up_axis = 'UP_Y'
    cam.data.dof.focus_object = aim; cam.data.dof.aperture_fstop = 5.6
    def shot(frame, loc, target, lens):
        cam.location = loc; cam.keyframe_insert('location', frame=frame)
        aim.location = target; aim.keyframe_insert('location', frame=frame)
        cam.data.lens = lens; cam.data.keyframe_insert('lens', frame=frame)
    def punch(frame, lens):  # a small push-in on the beat of a transformation
        for df, k in ((0, 1.0), (6, 1.1), (16, 1.03)):
            cam.data.lens = lens * k; cam.data.keyframe_insert('lens', frame=frame + df)

    sky_spot = Vector((39, -2.0, 15.0))
    base = hexa.scale.copy()
    def hexa_at(frame, loc, spin=0.0):
        hexa.location = loc; hexa.keyframe_insert('location', frame=frame)
        hexa.rotation_euler = (math.radians(90), 0, spin); hexa.keyframe_insert('rotation_euler', frame=frame)
    def squash(frame):  # swallows: grows, squeezes, settles
        for df, k in ((0, 1.0), (6, 1.28), (11, 0.86), (16, 1.06), (20, 1.0)):
            hexa.scale = base * k; hexa.keyframe_insert('scale', frame=frame + df)
    glow = next(c for c in hexa.children if c.type == 'LIGHT' and c.data.type == 'POINT')
    def flash(frame, peak=1600):
        g = glow.data
        for df, e in ((0, GLOW), (6, peak), (16, GLOW)):
            g.energy = e; g.keyframe_insert('energy', frame=frame + df)

    # 1. aerial: high and oblique over the dark neighbourhood, descending to the front of the street
    shot(0, *(((30, -26, 30), (36, 2, 1), 20) if V else ((16, -44, 30), (39, 2, 2), 24)))
    shot(F_INTRO - 12, FRONT_CAM[0], FRONT_CAM[1], FRONT_CAM[2])
    hexa_at(0, sky_spot); hexa_at(F_INTRO, sky_spot)

    spin_total = 0.0
    W_, H_ = s.render.resolution_x, s.render.resolution_y
    def in_view(loc, tgt, lens, sx, sy, depth):
        """World point seen at screen position (sx, sy) in -1..1 (right, up) and `depth` metres from the camera."""
        f = (Vector(tgt) - Vector(loc)).normalized(); r = f.cross(Vector((0, 0, 1))).normalized(); u = r.cross(f)
        th = math.tan(fov_v(lens, W_, H_) / 2); tw = th * W_ / H_
        return Vector(loc) + f * depth + r * (sx * tw * depth) + u * (sy * th * depth)
    # the symbol is big in the wide shots (it has to stand out over the whole street) and normal size up close
    WIDE = float(arg('--hexa-wide', '1.7'))
    hexa.scale = base * WIDE; hexa.keyframe_insert('scale', frame=0)
    for i, role in enumerate(ORDER):
        f0 = marks[role]; X = STOP_X[role]
        T = lambda o: f0 + o + (F_FRONT if o > 22 else 0)  # the old beats, pushed back by the time in front of the place
        h = next(l for l in LOTS if l[6] == role)[2]
        tall = h + 3.6; dist = (tall / 2) / math.tan(math.radians(18.6)) * 1.12
        close_loc = (X - 1.0, FRONT - dist, 2.6); close_tgt = (X + 0.6, FRONT, tall / 2 + float(arg('--close-up', '0.9')))
        if V: close_loc = (X + 0.4, FRONT - 9.0, 1.7); close_tgt = (X + 0.4, FRONT, tall / 2)
        # the camera stays in front of the place the whole time (Denis: no tilting up to the notes and the symbol)
        shot(f0, FRONT_CAM[0], FRONT_CAM[1], FRONT_CAM[2])
        shot(f0 + 22, close_loc, close_tgt, CL)
        shot(T(64), close_loc, close_tgt, CL)
        # where the symbol waits: always fully in frame, beside the notes (phones: above them), never cut by an edge
        above = in_view(close_loc, close_tgt, CL, *((0.42, 0.7, 9.0) if V else (0.64, float(arg('--hexa-sy', '0.3')), 12.5)))
        hexa_at(f0 + 18, hexa.location.copy(), spin_total)
        hexa.scale = base * WIDE; hexa.keyframe_insert('scale', frame=f0 + 18)
        hexa_at(T(36), above, spin_total)
        hexa.scale = base; hexa.keyframe_insert('scale', frame=T(36))
        notes = notes_by_role[role]
        # the notes get nervous when the symbol arrives…
        for n in notes:
            r0 = n.rotation_euler.copy()
            n.keyframe_insert('rotation_euler', frame=T(23))
            for k, f in enumerate(range(T(24), T(36), 2)):
                n.rotation_euler = (r0.x + (0.12 if k % 2 else -0.12), r0.y, r0.z + (0.08 if k % 2 else -0.08))
                n.keyframe_insert('rotation_euler', frame=f)
            n.rotation_euler = r0; n.keyframe_insert('rotation_euler', frame=T(36))
        # …then fly into the hexagon in an arc, spinning, one after another
        for k, n in enumerate(notes):
            start = T(36) + k * 4
            p0 = n.location.copy(); r0 = n.rotation_euler.copy()
            n.keyframe_insert('location', frame=start); n.keyframe_insert('scale', frame=start)
            n.location = (p0 + above) / 2 + Vector((0, -0.8, 1.4)); n.rotation_euler = (r0.x, r0.y + math.pi, r0.z)
            n.keyframe_insert('location', frame=start + 6); n.keyframe_insert('rotation_euler', frame=start + 6)
            n.location = above; n.scale = (0.001, 0.001, 0.001); n.rotation_euler = (r0.x, r0.y + math.tau, r0.z)
            n.keyframe_insert('location', frame=start + 12); n.keyframe_insert('scale', frame=start + 12); n.keyframe_insert('rotation_euler', frame=start + 12)
        # it swallows them, spins, flashes and throws sparks; the place lights up
        squash(T(40))
        spin_total += math.tau * 2
        hexa_at(T(62), above, spin_total)
        flash(T(52))
        sparks(f'spark_{role}', T(56), above.copy())
        light_up(role, T(54), T(70))
        # a floating screen with the system pops out of the hexagon and settles in front of the place
        scr = plane(f'float_{role}', (0, 0, 0), (3.2, 2.0), rot=(0, 0, 0), mat=screen_mat(f'floatm_{role}', os.path.join(gen, f'screen_{role}.png'),
                                                                                       strength=float(arg('--screen', '1.05'))))
        scr.rotation_euler = (math.radians(90), 0, math.radians(-12))
        scr.location = above; scr.keyframe_insert('location', frame=T(58))
        rest = Vector((X + 2.8, FRONT - 2.6, 2.7))
        scr.location = rest; scr.keyframe_insert('location', frame=T(68))
        scr.scale = (1, 1, 1); pop(scr, T(58), length=14)
        # then the camera goes to the screen until it fills the frame, holds, and backs out to the front
        normal = Vector((math.sin(math.radians(-12)), -math.cos(math.radians(-12)), 0))
        scr_loc = tuple(rest + normal * (5.6 if V else 4.4)); scr_lens = 26 if V else 35
        shot(T(80), scr_loc, tuple(rest), scr_lens)
        shot(T(100), scr_loc, tuple(rest), scr_lens)
        hexa_at(T(74), above, spin_total)
        hexa.scale = base; hexa.keyframe_insert('scale', frame=T(100))
        nxt = Vector((STOP_X[ORDER[i + 1]] - 4, -2.0, 11.0)) if i + 1 < len(ORDER) else sky_spot
        hexa_at(f0 + F_STOP, nxt, spin_total)
        hexa.scale = base * WIDE; hexa.keyframe_insert('scale', frame=f0 + F_STOP)

    # 2. dawn over the whole street
    fd = marks['amanecer']
    shot(fd, FRONT_CAM[0], FRONT_CAM[1], FRONT_CAM[2])
    shot(fd + F_DAWN - 4, *(((-4, -6.6, 3.0), (40, 1, 4.6), 20) if V else ((39, -34, 6.0), (39, 2, 5.0), 22)))
    sky = dawn_world(fd + 4, fd + F_DAWN)

    # 3. the day: back to La Bendición, and it grows in front of us
    g = marks['crece']
    shot(g + 26, SHOP_CAM[0], SHOP_CAM[1], SHOP_CAM[2])
    hexa.scale = base * WIDE; hexa.keyframe_insert('scale', frame=g)
    hexa.scale = base; hexa.keyframe_insert('scale', frame=g + 24)
    s.view_settings.exposure = 0.6; s.view_settings.keyframe_insert('exposure', frame=fd)
    for f, el, ex in DAY_LIGHT(fd + F_DAWN, g + 60, marks['fin']):
        sky.sun_elevation = math.radians(el); sky.keyframe_insert('sun_elevation', frame=f)
        s.view_settings.exposure = ex; s.view_settings.keyframe_insert('exposure', frame=f)
    for S in sign_lights.values():  # daylight: sign lamps off
        S.data.keyframe_insert('energy', frame=fd + F_DAWN); S.data.energy = 0; S.data.keyframe_insert('energy', frame=g + 20)
    for role in ORDER:  # the floating screens did their job: they fold away before the shop grows
        scr = bpy.data.objects[f'float_{role}']
        scr.scale = (1, 1, 1); scr.keyframe_insert('scale', frame=g + 4)
        scr.scale = (0.001,) * 3; scr.keyframe_insert('scale', frame=g + 14)
    shop_hexa = in_view(SHOP_CAM[0], SHOP_CAM[1], SHOP_CAM[2], *((0.45, 0.55, 8.0) if V else (0.6, 0.45, 9.0)))  # whole, in frame
    hexa_at(g + 24, shop_hexa, spin_total)
    P = evolucion_props()
    for objs in P.values():
        for o in objs: o.hide_render = False
    old_sign = bpy.data.objects['sign_tienda']
    center_origin([old_sign, *P['sign2'], *P['promo'], *P['fel'], *P['pedidos']])
    def hidden_until(objs, frame):
        for o in objs:
            o.scale = (0.001,) * 3; o.keyframe_insert('scale', frame=0); o.keyframe_insert('scale', frame=frame - 1)
            o.scale = (1, 1, 1)
    # «weeks later»: posters pop up, the sign flips over and shows the new one
    fa = marks['factura']
    spin_total += math.tau; hexa_at(fa, shop_hexa, spin_total); flash(fa - 2, 1200); squash(fa - 4)
    sparks('spark_factura', fa, shop_hexa.copy())
    for k, o in enumerate(P['promo'] + P['fel']):
        hidden_until([o], fa + k * 4); pop(o, fa + k * 4, length=10)
    r = old_sign.rotation_euler.copy()
    old_sign.keyframe_insert('rotation_euler', frame=fa + 4)
    old_sign.rotation_euler = (r.x + math.pi / 2, r.y, r.z); old_sign.keyframe_insert('rotation_euler', frame=fa + 10)
    old_sign.scale = (1, 1, 1); old_sign.keyframe_insert('scale', frame=fa + 10)
    old_sign.scale = (0.001,) * 3; old_sign.keyframe_insert('scale', frame=fa + 11)
    for o in P['sign2']:
        hidden_until([o], fa + 10)
        r2 = o.rotation_euler.copy(); o.rotation_euler = (r2.x - math.pi / 2, r2.y, r2.z)
        o.scale = (1, 1, 1); o.keyframe_insert('scale', frame=fa + 10); o.keyframe_insert('rotation_euler', frame=fa + 10)
        o.rotation_euler = (r2.x + 0.12, r2.y, r2.z); o.keyframe_insert('rotation_euler', frame=fa + 16)
        o.rotation_euler = r2; o.keyframe_insert('rotation_euler', frame=fa + 20)
    punch(fa - 2, SHOP_CAM[2])
    # «months later»: the orders banner unrolls from its top edge, boxes pile up ready to go
    fp = marks['pedidos']
    spin_total += math.tau; hexa_at(fp, shop_hexa, spin_total); flash(fp - 2, 1200); squash(fp - 4)
    sparks('spark_pedidos', fp, shop_hexa.copy())
    for o in P['pedidos']:
        top = o.location.z + 0.45
        hidden_until([o], fp)
        o.scale = (1, 1, 0.02); o.location.z = top; o.keyframe_insert('scale', frame=fp); o.keyframe_insert('location', frame=fp)
        o.scale = (1, 1, 1); o.location.z = top - 0.45; o.keyframe_insert('scale', frame=fp + 10); o.keyframe_insert('location', frame=fp + 10)
    for k, o in enumerate(P['cajas']):
        hidden_until([o], fp + 8 + k * 3); pop(o, fp + 8 + k * 3, length=8)
    # «one day»: a second floor drops onto the shop and bounces into place
    f2 = marks['piso2']
    spin_total += math.tau * 2; hexa_at(f2, shop_hexa + Vector((0, 0, 0.7)), spin_total); flash(f2 + 10, 2000); squash(f2 + 8)
    piso = [o for o in P['piso2'] if not o.name.startswith(('ev_vecino', 'ev_vitrina', 'ev_vitf', 'sign_ev_grande'))]
    for o in P['piso2']:
        if o not in piso: o.hide_render = True
    bpy.ops.object.empty_add(location=(0, 0, 0)); rise = bpy.context.object; rise.name = 'piso2_drop'
    for o in piso: o.parent = rise
    rise.location = (0, 0, 300); rise.keyframe_insert('location', frame=0); rise.keyframe_insert('location', frame=f2 - 1)  # far out of sight
    rise.location = (0, 0, 14); rise.keyframe_insert('location', frame=f2)
    for df, z in ((10, -0.25), (14, 0.18), (18, -0.05), (22, 0.0)):
        rise.location = (0, 0, z); rise.keyframe_insert('location', frame=f2 + df)
    sparks('spark_piso2', f2 + 10, Vector((8.0, FRONT - 0.4, 4.3)), count=34, colour=(0.95, 0.9, 0.8))
    sparks('spark_piso2b', f2 + 10, Vector((17.0, FRONT - 0.4, 4.3)), count=34, colour=(0.95, 0.9, 0.8))
    for df, k in ((10, 0.0), (11, 0.5), (14, -0.3), (17, 0.0)):  # the camera feels the landing
        cam.location = (SHOP_CAM[0][0], SHOP_CAM[0][1], SHOP_CAM[0][2] + k * 0.25); cam.keyframe_insert('location', frame=f2 + df)
    # 4. pull back: the street in daylight, every place lit and working
    shot(marks['calle'], SHOP_CAM[0], SHOP_CAM[1], SHOP_CAM[2])
    shot(marks['fin'], *(((4, -6.8, 2.6), (40, 1, 4.8), 20) if V else ((34, -30, 5.5), (36, 2, 4.6), 22)))
    hexa_at(marks['fin'], sky_spot + Vector((-4, 0, 1)), spin_total + math.tau)
    hexa.scale = base; hexa.keyframe_insert('scale', frame=marks['calle'])
    hexa.scale = base * WIDE; hexa.keyframe_insert('scale', frame=marks['fin'])

    if '--sin-gente' not in argv: shopkeepers()
    if '--sin-calle' not in argv: street_life(marks)
    if '--sin-gente' not in argv and '--sin-noche' not in argv: night_life(marks)
    if '--sin-pajaros' not in argv: birds(marks)

    # life everywhere: notes sway, the hexagon floats, the camera breathes like a hand-held shot
    for n in all_notes:
        add_noise(n, 'rotation_euler', 0.05, 22)
        add_noise(n, 'location', 0.05, 30, index=2)
    add_noise(hexa, 'location', 0.12, 26, index=2)
    add_noise(cam, 'location', 0.035, 40)

    meta = dict(frames=marks['fin'] + 1, marks=marks, clock=CLOCK)
    os.makedirs(os.path.join(OUT, 'anim'), exist_ok=True)
    with open(os.path.join(OUT, 'anim', 'timeline.json'), 'w', encoding='utf-8') as f:
        json.dump(meta, f, indent=1, ensure_ascii=False)
    print('TIMELINE', meta['frames'], 'cuadros')
    return cam

def render_anim(s, preview):
    out = os.path.join(OUT, 'anim', 'preview' if preview else arg('--orient', 'horizontal'))
    os.makedirs(out, exist_ok=True)
    if preview or arg('--engine') == 'eevee':  # final: EEVEE at high quality (~20 s/frame vs minutes in Cycles)
        s.render.engine = 'BLENDER_EEVEE'
        s.eevee.taa_render_samples = int(arg('--taa', '16'))
        if not preview:  # final: full-resolution ray tracing, fine volumes and shadows
            for attr, val in (('use_shadows', True), ('use_volumetric_shadows', True), ('volumetric_tile_size', '4'),
                              ('volumetric_samples', 96), ('shadow_resolution_scale', 1.0), ('use_fast_gi', False)):
                try: setattr(s.eevee, attr, val)
                except Exception as e: print('EEVEE', attr, e)
            try: s.eevee.ray_tracing_options.resolution_scale = '1'
            except Exception as e: print('EEVEE rt', e)
        try: s.eevee.use_raytracing = True
        except Exception as e: print('EEVEE', e)
    s.frame_step = int(arg('--step', '1'))
    # resumable: frames already on disk are skipped; --from/--to render one block per Blender run (memory stays low)
    s.render.use_overwrite = False; s.render.use_placeholder = True
    if arg('--from'): s.frame_start = int(arg('--from'))
    if arg('--to'): s.frame_end = min(s.frame_end, int(arg('--to')))
    s.render.image_settings.file_format = 'JPEG'; s.render.image_settings.quality = 80 if preview else 95
    s.render.filepath = os.path.join(out, 'f')
    frames = arg('--frames')
    if frames:  # a few test frames only
        for f in map(int, frames.split(',')):
            s.frame_set(f); s.render.filepath = os.path.join(out, f't{f:04d}'); bpy.ops.render.render(write_still=True)
    else:
        bpy.ops.render.render(animation=True)
    print('ANIM', out)

def main():
    s = reset()
    w_res, h_res = map(int, arg('--res', '1920x1080').split('x'))
    s.render.resolution_x, s.render.resolution_y = w_res, h_res
    s.cycles.samples = int(arg('--samples', '128'))
    street(); hexa = hexagon(); atmosphere()
    try: compositor(s)
    except Exception as e: print('COMPOSITOR', e)
    os.makedirs(OUT, exist_ok=True)
    if '--save' in argv:
        set_state([]); bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, 'street.blend')); return
    if '--anim' in argv:
        anim_mode(s, hexa)
        if '--blend' in argv: bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, 'anim', 'street_anim.blend'))
        if '--render' in argv: render_anim(s, '--preview' in argv)
        return
    if '--keys' in argv:
        keys_mode(s, hexa); return
    if '--evolucion' in argv:
        evolucion(s, hexa); return
    only = arg('--only')
    for name, st in STILLS.items():
        if only and name not in only.split(','): continue
        set_state(st['lit'], st.get('dawn', 0.0))
        cam = camera(*st['cam'])
        hexa.location = st['hexa'][0]
        d = cam.location - hexa.location  # turn the symbol to face the camera, plus the state's extra spin
        hexa.rotation_euler = (math.radians(90), 0, math.atan2(d.x, -d.y) + st['hexa'][1] * 0.25)
        hexa.scale = (hexa.scale.x,) * 3
        if st.get('dawn'):
            # morning sky instead of the night HDRI
            w = s.world.node_tree; sky = w.nodes.get('sky') or w.nodes.new('ShaderNodeTexSky'); sky.name = 'sky'
            sky.sun_elevation = math.radians(4); sky.sun_rotation = math.radians(70)
            link(w, sky.outputs['Color'], w.nodes['Background'].inputs['Color']); w.nodes['Background'].inputs['Strength'].default_value = 0.12
            bpy.data.objects['haze'].hide_render = True; s.view_settings.exposure = 0.0
        if '--plate' in argv:
            # background plate for the AI photo pass: no hexagon, no notes (both go live on the web)
            for o in [hexa] + list(hexa.children_recursive): o.hide_render = True
            for notes in notes_by_role.values():
                for nobj in notes: nobj.hide_render = True
            s.render.filepath = os.path.join(OUT, 'plates', f'{name}.png')
            bpy.ops.render.render(write_still=True); print('PLATE', s.render.filepath)
            mask_pass(s, cam, os.path.join(OUT, 'plates', f'{name}_mask.png'))
            for o in [hexa] + list(hexa.children_recursive): o.hide_render = False
            continue
        s.render.filepath = os.path.join(OUT, 'stills', f'{name}.png')
        bpy.ops.render.render(write_still=True)
        print('STILL', s.render.filepath)

main()

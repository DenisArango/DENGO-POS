"""Download the CC0 assets the street needs from Poly Haven into blender/cache/ (not versioned).
   python blender/assets.py            # everything below, 2k
Poly Haven assets are CC0: no attribution required (we credit them anyway in blender/README.md)."""
import json, os, sys, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, 'cache')
UA = {'User-Agent': 'dengo-site-build/1.0'}
RES = '2k'

TEXTURES = [
    'painted_plaster_wall', 'blue_plaster_weathered', 'peeling_painted_wall', 'damaged_plaster', 'clay_plaster',
    'painted_metal_shutter', 'rusty_metal_shutter', 'corrugated_iron_02', 'rusty_corrugated_iron',
    'asphalt_02', 'road_damaged', 'concrete_pavement', 'clay_roof_tiles', 'white_stucco', 'painted_concrete',
]
MODELS = [
    'street_lamp_01', 'street_lamp_02', 'modular_electricity_poles', 'modular_electric_cables',
    'rollershutter_door', 'rollershutter_window_01', 'plastic_crate_01', 'plastic_crate_02',
    'small_lpg_tank', 'planter_pot_clay', 'potted_plant_01', 'jacaranda_tree', 'gallinera_chair', 'cardboard_box_01',
]
HDRIS = ['moonless_golf', 'kloppenheim_02']


def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=120) as r:
        return r.read()


def save(url, path):
    if os.path.exists(path) and os.path.getsize(path) > 0:
        return
    os.makedirs(os.path.dirname(path), exist_ok=True)
    data = get(url)
    with open(path, 'wb') as f:
        f.write(data)
    print(f'  {os.path.relpath(path, CACHE)}  {len(data) // 1024} KB')


def files(asset_id):
    return json.loads(get(f'https://api.polyhaven.com/files/{asset_id}'))


def texture(asset_id):
    fs = files(asset_id)
    maps = {'diff': 'Diffuse', 'nor': 'nor_gl', 'rough': 'Rough', 'disp': 'Displacement', 'arm': 'arm'}
    for short, key in maps.items():
        entry = fs.get(key, {}).get(RES, {})
        f = entry.get('jpg') or entry.get('png')
        if f:
            ext = 'jpg' if 'jpg' in entry else 'png'
            save(f['url'], os.path.join(CACHE, 'tex', asset_id, f'{short}.{ext}'))


def model(asset_id):
    fs = files(asset_id)
    blend = fs['blend'][RES]['blend']
    base = os.path.join(CACHE, 'models', asset_id)
    save(blend['url'], os.path.join(base, f'{asset_id}.blend'))
    for rel, inc in blend.get('include', {}).items():  # its textures, at the paths the .blend expects
        save(inc['url'], os.path.join(base, rel))


def hdri(asset_id, res='8k'):
    # the night sky is seen directly behind the street: at 2k its trees came out blurry, so 8k
    fs = files(asset_id)
    save(fs['hdri'][res]['hdr']['url'], os.path.join(CACHE, 'hdri', f'{asset_id}_{res}.hdr'))


if __name__ == '__main__':
    only = set(sys.argv[1:])
    for a in TEXTURES:
        if not only or a in only: print('tex', a); texture(a)
    for a in MODELS:
        if not only or a in only: print('model', a); model(a)
    for a in HDRIS:
        if not only or a in only: print('hdri', a); hdri(a)
    print('listo')

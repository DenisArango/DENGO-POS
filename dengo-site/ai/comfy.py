"""Photo pass over Blender renders with a local ComfyUI (SDXL Juggernaut XL v9 + ControlNet union).
The render keeps the layout (canny lines + img2img), the model adds photographic texture and light.
   python ai/comfy.py renders/stills/noche.png --prompt "..." [--denoise 0.5] [--cn 0.65] [--seed 1] [--out renders/foto]
Models (licences): Juggernaut XL v9 (CreativeML OpenRAIL-M), xinsir controlnet-union-sdxl promax (Apache-2.0),
sdxl-vae-fp16-fix (MIT). ComfyUI runs at http://127.0.0.1:8188 (C:\\denis\\ai\\ComfyUI_windows_portable)."""
import argparse, json, os, shutil, time, urllib.request, uuid

HOST = 'http://127.0.0.1:8188'
COMFY_INPUT = r'C:\denis\ai\ComfyUI_windows_portable\ComfyUI\input'

BASE_POS = ('photograph, real photo of a narrow street in a small town in Guatemala, Central America, '
            'one-storey concrete block houses painted with lime wash, hand-painted shop signs, '
            'utility poles with tangled cables, wet asphalt, 35mm lens, natural film grain, highly detailed, realistic textures')
BASE_NEG = ('cartoon, 3d render, cgi, video game, illustration, painting, plastic, smooth walls, blurry, deformed, '
            'text, letters, words, signage lettering, posters, text artifacts, watermark, logo, people faces, oversaturated')


def post(path, data):
    req = urllib.request.Request(HOST + path, data=json.dumps(data).encode(), headers={'Content-Type': 'application/json'})
    with urllib.request.urlopen(req) as r:
        return json.loads(r.read())


def get(path):
    with urllib.request.urlopen(HOST + path) as r:
        return r.read()


def graph(img_name, pos, neg, denoise, cn, seed, w, h, steps):
    return {
        '1': {'class_type': 'CheckpointLoaderSimple', 'inputs': {'ckpt_name': 'juggernaut_xl_v9.safetensors'}},
        '2': {'class_type': 'VAELoader', 'inputs': {'vae_name': 'sdxl_vae_fp16fix.safetensors'}},
        '3': {'class_type': 'LoadImage', 'inputs': {'image': img_name}},
        '4': {'class_type': 'ImageScale', 'inputs': {'image': ['3', 0], 'upscale_method': 'lanczos', 'width': w, 'height': h, 'crop': 'center'}},
        '5': {'class_type': 'Canny', 'inputs': {'image': ['4', 0], 'low_threshold': 0.15, 'high_threshold': 0.35}},
        '6': {'class_type': 'ControlNetLoader', 'inputs': {'control_net_name': 'cn_union_promax.safetensors'}},
        '7': {'class_type': 'SetUnionControlNetType', 'inputs': {'control_net': ['6', 0], 'type': 'canny/lineart/anime_lineart/mlsd'}},
        '8': {'class_type': 'CLIPTextEncode', 'inputs': {'clip': ['1', 1], 'text': pos}},
        '9': {'class_type': 'CLIPTextEncode', 'inputs': {'clip': ['1', 1], 'text': neg}},
        '10': {'class_type': 'ControlNetApplyAdvanced', 'inputs': {'positive': ['8', 0], 'negative': ['9', 0], 'control_net': ['7', 0],
                                                                    'image': ['5', 0], 'strength': cn, 'start_percent': 0.0, 'end_percent': 0.85, 'vae': ['2', 0]}},
        '11': {'class_type': 'VAEEncode', 'inputs': {'pixels': ['4', 0], 'vae': ['2', 0]}},
        '12': {'class_type': 'KSampler', 'inputs': {'model': ['1', 0], 'positive': ['10', 0], 'negative': ['10', 1], 'latent_image': ['11', 0],
                                                    'seed': seed, 'steps': steps, 'cfg': 5.0, 'sampler_name': 'dpmpp_2m_sde', 'scheduler': 'karras', 'denoise': denoise}},
        '13': {'class_type': 'VAEDecode', 'inputs': {'samples': ['12', 0], 'vae': ['2', 0]}},
        '14': {'class_type': 'SaveImage', 'inputs': {'images': ['13', 0], 'filename_prefix': 'dengo'}},
    }


def run(src, prompt, neg, denoise, cn, seed, out, w=1344, h=768, steps=30):
    name = f'{uuid.uuid4().hex[:8]}_{os.path.basename(src)}'
    shutil.copy(src, os.path.join(COMFY_INPUT, name))
    pid = post('/prompt', {'prompt': graph(name, prompt, neg, denoise, cn, seed, w, h, steps)})['prompt_id']
    while True:
        hist = json.loads(get(f'/history/{pid}'))
        if pid in hist and hist[pid].get('outputs'):
            break
        if pid in hist and hist[pid].get('status', {}).get('status_str') == 'error':
            raise SystemExit(json.dumps(hist[pid]['status'], indent=1)[:2000])
        time.sleep(1)
    im = hist[pid]['outputs']['14']['images'][0]
    data = get(f"/view?filename={im['filename']}&subfolder={im['subfolder']}&type=output")
    os.makedirs(out, exist_ok=True)
    stem = os.path.splitext(os.path.basename(src))[0]
    dst = os.path.join(out, f'{stem}_s{seed}_d{denoise}_c{cn}.png')
    open(dst, 'wb').write(data)
    # provenance next to the image
    json.dump({'source': src, 'model': 'juggernaut_xl_v9', 'controlnet': 'xinsir union promax (canny)', 'prompt': prompt, 'negative': neg,
               'denoise': denoise, 'controlnet_strength': cn, 'seed': seed, 'size': [w, h], 'steps': steps},
              open(dst[:-4] + '.json', 'w'), indent=1, ensure_ascii=False)
    print('FOTO', dst)
    return dst


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('src', nargs='+')
    ap.add_argument('--prompt', default='')
    ap.add_argument('--denoise', type=float, default=0.5)
    ap.add_argument('--cn', type=float, default=0.65)
    ap.add_argument('--seed', type=int, default=1)
    ap.add_argument('--out', default='renders/foto')
    ap.add_argument('--w', type=int, default=1344)
    ap.add_argument('--h', type=int, default=768)
    a = ap.parse_args()
    for s in a.src:
        run(s, BASE_POS + (', ' + a.prompt if a.prompt else ''), BASE_NEG, a.denoise, a.cn, a.seed, a.out, a.w, a.h)

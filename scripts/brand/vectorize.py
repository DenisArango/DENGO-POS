"""Vectorize the DENGO logos: one traced layer per brand color, background removed.
   python vectorize.py <src_dir> <out_dir>"""
import os, re, sys, tempfile
import numpy as np
from PIL import Image, ImageFilter
import json

SRC, OUT = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)
UP = 4  # trace at 4x so curves and straight edges come out smooth

# per file: background anchor, then (layer name, anchor color) in paint order (bottom first)
JOBS = {
    'Logo_horizontal_fondo_blanco_dengo': ((252, 252, 252), [('navy', (24, 72, 90)), ('orange', (216, 126, 76))]),
    'Logo_horizontal_fondo_oscuro_dengo': ((28, 28, 30), [('white', (250, 250, 250)), ('orange', (208, 122, 62))]),
    'Logo_horizontal_monocromatico_dengo': ((252, 252, 252), [('black', (0, 0, 0))]),
    'Logo_isotipo_icono_app_dengo': ((252, 252, 252), [('navy', (26, 74, 96)), ('cream', (242, 240, 222)), ('orange', (210, 124, 66))]),
    # symbol alone: a crop of the white-background logo (see scripts/brand/README or docs/brand/README.md)
    'Logo_simbolo_dengo': ((252, 252, 252), [('navy', (24, 72, 90)), ('orange', (216, 126, 76))]),
}

def classify(im, anchors):
    a = np.array(anchors, dtype=float)
    d = ((im[:, :, None, :] - a[None, None, :, :]) ** 2).sum(-1)
    return d.argmin(-1), np.sqrt(d.min(-1))

def mode_clean(lbl, n):
    # majority filter on the label map: removes JPEG speckle at color edges
    img = Image.fromarray(lbl.astype(np.uint8))
    return np.asarray(img.filter(ImageFilter.ModeFilter(3)))

def dilate(mask, r):
    if r <= 0: return mask.astype(bool)
    img = Image.fromarray((mask * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(2 * r + 1))
    return np.asarray(img) > 127

def coverage(im, others, color):
    # how much of each pixel is `color` (0..1), unmixed against whichever neighbour color
    # explains the pixel best: an edge pixel is a blend of two colors, not always over the bg
    c = np.array(color, float)
    best_a, best_r = None, None
    for o in others:
        u = np.array(o, float); v = c - u
        a = np.clip(((im - u) * v).sum(-1) / (v * v).sum(), 0, 1)
        r = ((im - (u + a[..., None] * v)) ** 2).sum(-1)
        if best_a is None: best_a, best_r = a, r
        else:
            pick = r < best_r
            best_a = np.where(pick, a, best_a); best_r = np.where(pick, r, best_r)
    return best_a

def write_cov(cov, path):
    # bicubic upscale of the coverage keeps diagonals straight and corners crisp; 0.5 = the edge
    big = Image.fromarray((cov * 255).astype(np.float32), mode='F').resize((cov.shape[1] * UP, cov.shape[0] * UP), Image.BICUBIC)
    a = np.asarray(big)
    Image.fromarray(np.where(a >= 127.5, 0, 255).astype(np.uint8)).save(path)  # black = shape

def hexc(c): return '#%02X%02X%02X' % tuple(int(round(v)) for v in c)

for name, (bg, layers) in JOBS.items():
    src = os.path.join(SRC, name + '.jpg')
    if not os.path.exists(src):
        continue
    im = np.asarray(Image.open(src).convert('RGB')).astype(float)
    anchors = [bg] + [c for _, c in layers]
    lbl, dist = classify(im, anchors)
    lbl = mode_clean(lbl, len(anchors))
    names = ['bg'] + [n for n, _ in layers]
    masks = {n: lbl == i for i, n in enumerate(names)}

    # true colors: median of confidently-classified pixels
    colors = {}
    for i, n in enumerate(names):
        sel = (lbl == i) & (dist < 40)
        colors[n] = np.median(im[sel], axis=0) if sel.sum() > 50 else np.array(anchors[i])

    # orange is a gradient: fit color ~ x,y and draw it along its strongest direction
    grad = None
    if 'orange' in masks:
        ys, xs = np.nonzero(masks['orange'] & (dist < 50))
        cols = im[ys, xs]
        A = np.c_[xs, ys, np.ones_like(xs)]
        coef, *_ = np.linalg.lstsq(A, cols, rcond=None)  # 3x3: rows x,y,1
        g = coef[:2].T  # per channel gradient (dx, dy)
        dirv = g[0] / (np.linalg.norm(g[0]) + 1e-9)  # follow the red channel
        proj = xs * dirv[0] + ys * dirv[1]
        p0, p1 = np.percentile(proj, 1), np.percentile(proj, 99)
        def at(p):
            # color at the point on the line through the centroid with projection p
            cx, cy = xs.mean(), ys.mean()
            t = p - (cx * dirv[0] + cy * dirv[1])
            x, y = cx + t * dirv[0], cy + t * dirv[1]
            return np.clip(np.array([x, y, 1.0]) @ coef, 0, 255), (x, y)
        c0, pt0 = at(p0); c1, pt1 = at(p1)
        grad = (c0, pt0, c1, pt1)

    # no hairlines: a lower layer runs slightly under the layers painted above it
    order = [n for n, _ in layers]
    if name == 'Logo_isotipo_icono_app_dengo':
        masks['navy'] = masks['navy'] | masks['cream'] | masks['orange']  # the app tile is solid behind the symbol
    for i, n in enumerate(order[:-1]):
        above = np.zeros_like(masks[n])
        for m in order[i + 1:]: above |= masks[m]
        masks[n] = masks[n] | (above & dilate(masks[n], 3))

    # crop to the drawing (+2% margin)
    ink = np.zeros_like(masks['bg'])
    for n in order: ink |= masks[n]
    ys, xs = np.nonzero(ink)
    pad = int(0.02 * max(im.shape[:2]))
    x0, y0 = max(xs.min() - pad, 0), max(ys.min() - pad, 0)
    x1, y1 = min(xs.max() + pad + 1, im.shape[1]), min(ys.max() + pad + 1, im.shape[0])

    meta = {'name': name, 'W': (x1 - x0) * UP, 'H': (y1 - y0) * UP, 'w': int(x1 - x0), 'h': int(y1 - y0), 'layers': []}
    icon = name == 'Logo_isotipo_icono_app_dengo'
    for i, n in enumerate(order):
        # neighbours that can blend with this color; a near-identical one (cream vs the white bg) would fake edges
        others = [colors[m] for m in names if m != n and np.linalg.norm(colors[m] - colors[n]) > 60]
        near = dilate(lbl == names.index(n), 2)
        cov = coverage(im, others, colors[n]) * near
        if icon and n == 'navy':
            cov = np.maximum(cov, masks['navy'] & ~dilate(lbl == 0, 1))  # solid tile under the symbol
        # under the layers painted above it, this one is solid (no hairline at shared edges)
        if i < len(order) - 1:
            cov = np.maximum(cov, (masks[n] & ~(lbl == names.index(n))).astype(float))
        p = os.path.join(OUT, f'{name}.{n}.png')
        write_cov(cov[y0:y1, x0:x1], p)
        layer = {'name': n, 'mask': p, 'fill': hexc(colors[n])}
        if n == 'orange' and grad:
            c0, (gx0, gy0), c1, (gx1, gy1) = grad
            layer['gradient'] = {'x1': (gx0 - x0) * UP, 'y1': (gy0 - y0) * UP, 'x2': (gx1 - x0) * UP, 'y2': (gy1 - y0) * UP, 'c1': hexc(c0), 'c2': hexc(c1)}
        meta['layers'].append(layer)
        print(f'  {name} · {n}: {layer["fill"]}' + (f'  degradado {layer["gradient"]["c1"]}→{layer["gradient"]["c2"]}' if 'gradient' in layer else ''))
    json.dump(meta, open(os.path.join(OUT, name + '.json'), 'w'), indent=1, default=float)

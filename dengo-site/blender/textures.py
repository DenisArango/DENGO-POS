"""Generated textures for the street (no real brands, invented business names):
painted shop signs, handwritten problem notes, lit window interiors.
   python blender/textures.py   ->  blender/cache/gen/*.png"""
import os, random
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
FONTS = os.path.join(HERE, 'cache', 'fonts')
OUT = os.path.join(HERE, 'cache', 'gen')
os.makedirs(OUT, exist_ok=True)
rng = np.random.default_rng(7)
random.seed(7)

def font(name, size):
    return ImageFont.truetype(os.path.join(FONTS, name), size)

def grunge(img, amount=0.18, scale=6):
    """Hand-painted wear: low-frequency blotches + fine grain."""
    w, h = img.size
    small = rng.random((h // scale + 1, w // scale + 1))
    blot = Image.fromarray((small * 255).astype(np.uint8)).resize((w, h), Image.BICUBIC).filter(ImageFilter.GaussianBlur(scale))
    grain = Image.fromarray((rng.random((h, w)) * 255).astype(np.uint8))
    a = np.asarray(img).astype(float)
    b = (np.asarray(blot).astype(float) / 255 - .5) * 2
    g = (np.asarray(grain).astype(float) / 255 - .5)
    a[..., :3] *= (1 - amount * b[..., None] * .6 - amount * g[..., None] * .4)
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))

def text_center(d, box, txt, f, fill, shadow=None, stroke=0, stroke_fill=None):
    l, t, r, b = d.textbbox((0, 0), txt, font=f, stroke_width=stroke)
    x = box[0] + (box[2] - box[0] - (r - l)) / 2 - l
    y = box[1] + (box[3] - box[1] - (b - t)) / 2 - t
    if shadow:
        d.text((x + shadow[0], y + shadow[1]), txt, font=f, fill=shadow[2], stroke_width=stroke, stroke_fill=shadow[2])
    d.text((x, y), txt, font=f, fill=fill, stroke_width=stroke, stroke_fill=stroke_fill)

# ── painted signs: (file, background, lines [(text, font, size, colour)], shadow colour)
SIGNS = {
    'sign_tienda': ('#F2C230', [('TIENDA Y ABARROTES', 'anton.ttf', 120, '#B3261E'), ('La Bendición', 'pacifico.ttf', 150, '#1E4A8F')], '#5a1310'),
    'sign_oficina': ('#E9E4D8', [('CONTABILIDAD', 'anton.ttf', 150, '#18485F'), ('Servicios López · Trámites SAT', 'alfaslab.ttf', 70, '#7A2E1E')], '#0d2633'),
    'sign_restaurante': ('#B3261E', [('COMEDOR', 'anton.ttf', 140, '#FFF3D6'), ('Doña Tere', 'pacifico.ttf', 160, '#F2C230')], '#3d0b08'),
    'sign_colegio': ('#1F5E3A', [('COLEGIO MIXTO', 'anton.ttf', 120, '#FFFFFF'), ('Nuevo Amanecer', 'alfaslab.ttf', 120, '#F2C230')], '#0b2416'),
    'sign_farmacia': ('#FFFFFF', [('FARMACIA', 'anton.ttf', 160, '#1E7A3A'), ('Santa Rosa', 'pacifico.ttf', 130, '#1E4A8F')], '#0f3d1c'),
}

for name, (bg, lines, sh) in SIGNS.items():
    W, H = 2048, 640
    img = Image.new('RGB', (W, H), bg)
    d = ImageDraw.Draw(img)
    d.rectangle((14, 14, W - 15, H - 15), outline=sh, width=10)
    hs = [H * .44, H * .56] if len(lines) == 2 else [H]
    y = 40
    for (txt, fn, size, col), h in zip(lines, hs):
        f = font(fn, size)
        while d.textlength(txt, font=f) > W - 160:
            size -= 6; f = font(fn, size)
        text_center(d, (60, y, W - 60, y + h - 50), txt, f, col, shadow=(7, 8, sh))
        y += h - 40
    if name == 'sign_farmacia':
        for cx in (150, W - 150):  # green crosses
            d.rectangle((cx - 28, H / 2 - 90, cx + 28, H / 2 + 90), fill='#1E7A3A'); d.rectangle((cx - 90, H / 2 - 28, cx + 90, H / 2 + 28), fill='#1E7A3A')
    grunge(img).save(os.path.join(OUT, name + '.png'))

# ── small hand-painted wall notices (generic words only)
for name, txt, bg, col in [('wall_hielo', 'HAY HIELO', '#FFFFFF', '#1E4A8F'), ('wall_recargas', 'RECARGAS', '#F2C230', '#B3261E'), ('wall_tortillas', 'HAY TORTILLAS', '#E9E4D8', '#7A2E1E')]:
    img = Image.new('RGB', (1024, 320), bg); d = ImageDraw.Draw(img)
    text_center(d, (20, 20, 1004, 300), txt, font('alfaslab.ttf', 120), col, shadow=(5, 5, '#333333'))
    grunge(img, .25).save(os.path.join(OUT, name + '.png'))

# ── handwritten notes (the problems), paper with a torn feel
NOTES = {
    'note_vendi': 'No sé cuánto\nvendí hoy', 'note_inventario': 'Mi inventario\nnunca cuadra', 'note_listas': 'Las listas escolares\nme llegan en fotos',
    'note_factura': 'Facturo a mano', 'note_contingencia': 'Se me vencen las\nfacturas', 'note_pedidos': 'Pierdo pedidos\npor WhatsApp',
    'note_promos': 'Nadie se entera de\nmis promociones', 'note_hijo': '¿Cómo va mi hijo?', 'note_tareas': 'Las tareas se\npierden', 'note_ganancia': '¿Qué me deja\nganancia?', 'note_excel': 'Mis reportes son\nun Excel eterno',
}
for name, txt in NOTES.items():
    W, H = 900, 640
    paper = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(paper)
    d.rectangle((0, 0, W, H), fill=(252, 247, 228, 255))
    for yy in range(120, H, 70):  # ruled lines
        d.line((30, yy, W - 30, yy), fill=(160, 190, 215, 255), width=3)
    d.line((90, 0, 90, H), fill=(220, 120, 120, 255), width=3)
    f = font('caveat.ttf', 118)
    d.multiline_text((120, 70), txt, font=f, fill=(28, 46, 110, 255), spacing=8)
    a = np.asarray(paper).copy()
    # torn / uneven edges in alpha
    edge = rng.normal(0, 5, size=W).cumsum(); edge = (edge - edge.min()) / (np.ptp(edge) + 1e-6) * 14
    for x in range(W):
        a[: int(edge[x]), x, 3] = 0
    img = grunge(Image.fromarray(a), .12)
    img.save(os.path.join(OUT, name + '.png'))

# ── lit interiors seen through windows: shelves full of colourful goods (no labels)
def interior(name, shelves, warm=(255, 214, 150)):
    W, H = 1024, 768
    img = Image.new('RGB', (W, H), warm)
    d = ImageDraw.Draw(img)
    for i in range(shelves):
        y = 120 + i * (H - 160) // shelves
        d.rectangle((0, y + 70, W, y + 84), fill=(110, 80, 50))
        x = 10
        while x < W - 30:
            w = random.randint(26, 70); h = random.randint(40, 78)
            c = random.choice([(200, 40, 40), (240, 190, 40), (40, 110, 200), (230, 120, 40), (60, 160, 80), (240, 240, 230), (150, 60, 150)])
            d.rectangle((x, y + 70 - h, x + w, y + 70), fill=c)
            x += w + random.randint(2, 8)
    g = Image.new('L', (W, H), 0); gd = ImageDraw.Draw(g)
    gd.ellipse((-W * .2, -H * .4, W * 1.2, H * 1.2), fill=255)
    vign = g.filter(ImageFilter.GaussianBlur(120))
    img = Image.composite(img, Image.new('RGB', (W, H), (60, 40, 25)), vign)
    img.filter(ImageFilter.GaussianBlur(1.4)).save(os.path.join(OUT, name + '.png'))

interior('interior_tienda', 5)

# ── a POS screen (synthetic demo look, replaced by real demo screenshots for the site)
def screen(name, title, rows, total, accent):
    W, H = 1280, 800
    img = Image.new('RGB', (W, H), (238, 243, 247)); d = ImageDraw.Draw(img)
    d.rectangle((0, 0, W, 90), fill=(24, 72, 95)); d.text((40, 22), title, font=font('anton.ttf', 48), fill=(255, 255, 255))
    for i, (a, b) in enumerate(rows):
        y = 130 + i * 78
        d.rounded_rectangle((40, y, W - 420, y + 64), 12, fill=(255, 255, 255))
        d.text((64, y + 12), a, font=font('alfaslab.ttf', 34), fill=(30, 40, 50)); d.text((W - 620, y + 12), b, font=font('alfaslab.ttf', 34), fill=(30, 40, 50))
    d.rounded_rectangle((W - 380, 130, W - 40, H - 40), 18, fill=accent)
    d.text((W - 350, 160), 'TOTAL', font=font('anton.ttf', 44), fill=(255, 255, 255)); d.text((W - 350, 230), total, font=font('anton.ttf', 76), fill=(255, 255, 255))
    img.save(os.path.join(OUT, name + '.png'))

screen('screen_tienda', 'DENGO · Caja', [('Cuaderno', 'Q 12.00'), ('Lapiceros (3)', 'Q 9.00'), ('Agua pura', 'Q 5.00'), ('Pan dulce (6)', 'Q 6.00')], 'Q 32.00', (216, 127, 83))
screen('screen_oficina', 'DENGO · Factura FEL', [('Factura certificada', '✓'), ('NIT cliente', 'CF'), ('Serie', 'A'), ('Estado', 'Certificada')], 'Q 32.00', (24, 72, 95))
screen('screen_restaurante', 'DENGO · Pedidos', [('Mesa 4', 'Listo'), ('Para llevar', 'Preparando'), ('Mesa 2', 'Nuevo'), ('Domicilio', 'En camino')], '4 pedidos', (178, 38, 30))
screen('screen_colegio', 'DENGO · Colegio', [('Matemática', '88'), ('Lenguaje', '92'), ('Ciencias', '85'), ('Tareas pendientes', '1')], 'Va bien', (31, 94, 58))
screen('screen_farmacia', 'DENGO · Analista IA', [('¿Qué me deja más?', ''), ('Medicamentos', '41 %'), ('Higiene', '27 %'), ('Bebidas', '18 %')], 'Respuesta', (30, 122, 58))
interior('interior_farmacia', 6, (240, 250, 255))
interior('interior_generic', 3, (255, 200, 140))
# ── evolution of La Bendición («Así crece un negocio con DENGO»): posters and the renewed sign
def poster(name, bg, lines, qr=False, size=(1024, 1400)):
    W, H = size
    img = Image.new('RGB', (W, H), bg); d = ImageDraw.Draw(img)
    d.rectangle((18, 18, W - 19, H - 19), outline='#222222', width=8)
    y = 70
    for txt, fn, sz, col in lines:
        f = font(fn, sz)
        while d.textlength(txt, font=f) > W - 140:
            sz -= 4; f = font(fn, sz)
        text_center(d, (60, y, W - 60, y + sz * 1.25), txt, f, col, shadow=(4, 5, '#00000055'))
        y += int(sz * 1.35)
    if qr:  # a coupon code drawn as a QR-like block (illustrative, not scannable)
        q = 21; cell = 26; ox = (W - q * cell) // 2; oy = y + 30
        d.rectangle((ox - 26, oy - 26, ox + q * cell + 26, oy + q * cell + 26), fill='white')
        grid = rng.random((q, q)) > 0.52
        for (fx, fy) in ((0, 0), (q - 7, 0), (0, q - 7)):
            grid[fy:fy + 7, fx:fx + 7] = False
            for k in range(7):
                for j in range(7):
                    if k in (0, 6) or j in (0, 6) or (2 <= k <= 4 and 2 <= j <= 4): grid[fy + k, fx + j] = True
        for yy in range(q):
            for xx in range(q):
                if grid[yy, xx]: d.rectangle((ox + xx * cell, oy + yy * cell, ox + xx * cell + cell - 1, oy + yy * cell + cell - 1), fill='#111111')
    return grunge(img, .08)

poster('wall_promo', '#FFF3D6', [('PROMO', 'anton.ttf', 220, '#B3261E'), ('DE LA SEMANA', 'anton.ttf', 120, '#1E4A8F'),
       ('Escaneá tu cupón', 'pacifico.ttf', 96, '#7A2E1E')], qr=True).save(os.path.join(OUT, 'wall_promo.png'))
poster('wall_fel', '#FFFFFF', [('FACTURA', 'anton.ttf', 150, '#18485F'), ('ELECTRÓNICA', 'anton.ttf', 150, '#18485F'),
       ('Pedí la tuya · FEL', 'alfaslab.ttf', 90, '#1E7A3A')], size=(1024, 640)).save(os.path.join(OUT, 'wall_fel.png'))
poster('wall_pedidos', '#1E4A8F', [('PEDÍ EN LÍNEA', 'anton.ttf', 170, '#F2C230'), ('y pasá a traer', 'pacifico.ttf', 120, '#FFFFFF'),
       ('o te lo llevamos', 'alfaslab.ttf', 90, '#FFF3D6')], size=(1400, 800)).save(os.path.join(OUT, 'wall_pedidos.png'))
# renewed sign: same name, fresh paint, wider (no wear)
W, H = 3072, 640
img = Image.new('RGB', (W, H), '#F2C230'); d = ImageDraw.Draw(img)
d.rectangle((14, 14, W - 15, H - 15), outline='#1E4A8F', width=16)
text_center(d, (80, 40, W - 80, 250), 'TIENDA Y ABARROTES', font('anton.ttf', 150), '#B3261E', shadow=(7, 8, '#5a1310'))
text_center(d, (80, 240, W - 80, 600), 'La Bendición', font('pacifico.ttf', 210), '#1E4A8F', shadow=(7, 8, '#5a1310'))
img.save(os.path.join(OUT, 'sign_tienda_v2.png'))
# the long sign once the shop took the lot next door (12.6 x 1.3 m)
W, H = 4096, 422
img = Image.new('RGB', (W, H), '#F2C230'); d = ImageDraw.Draw(img)
d.rectangle((12, 12, W - 13, H - 13), outline='#1E4A8F', width=14)
text_center(d, (60, 30, 1300, H - 30), 'TIENDA Y', font('anton.ttf', 170), '#B3261E', shadow=(6, 7, '#5a1310'))
text_center(d, (1200, 0, 2900, H - 20), 'La Bendición', font('pacifico.ttf', 230), '#1E4A8F', shadow=(6, 7, '#5a1310'))
text_center(d, (2800, 30, W - 60, H - 30), 'ABARROTES', font('anton.ttf', 170), '#B3261E', shadow=(6, 7, '#5a1310'))
img.save(os.path.join(OUT, 'sign_tienda_grande.png'))
print('texturas generadas en', OUT)

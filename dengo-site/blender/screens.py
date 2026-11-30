"""Floating screens of the street video = real captures of the DENGO POS with the DEMO database (never client data).
Captures live in renders/pos/ (taken with Playwright against the local demo, see blender/README.md); this crops them
to the 16:10 screens and writes blender/cache/gen/screen_<role>.png. The school is honest: it's still in development.
   python blender/screens.py"""
import os
from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageEnhance

HERE = os.path.dirname(os.path.abspath(__file__))
POS = os.path.join(HERE, '..', 'renders', 'pos')
POS2X = os.path.join(HERE, '..', 'renders', 'pos2x')  # same screens at 2x (deviceScaleFactor 2), sharper when the camera fills the frame
OUT = os.path.join(HERE, 'cache', 'gen')
W, H = 1600, 1000  # 16:10 at 1x; the screens are written at SCALE x that
SCALE = 2

CROPS = {  # role: (capture, box) — zoomed on what matters (big text survives the render); every box has the screen's own shape
    'tienda': ('venta-2-carrito.png', (320, 230, 1580, 870)),        # the cart and its total
    'oficina': ('_reports_sales_cmw18iz0s000cnnfzg3bn576m.png', (440, 330, 1400, 816)),  # certified invoice + items
    'restaurante': ('_website.png', (278, 80, 1560, 730)),
    'farmacia': ('ia-1.png', (340, 190, 1290, 672)),                # the AI's chart
}

TITULO = {  # big band on top of each screen: what the visitor is looking at
    'tienda': ('Punto de venta', 'cobra y cuadra la caja'),
    'oficina': ('Factura electrónica FEL', 'certificada desde la caja'),
    'restaurante': ('Página web', 'promociones y cupones que se canjean en caja'),
    'farmacia': ('Analista con IA', 'qué te deja ganancia, en español'),
    'colegio': ('Gestión de colegios', 'en desarrollo'),
}
BAND = 190
AREA = (W - 24, H - BAND - 12)  # where the capture goes, under the title band

def fit(img, k=SCALE):
    """Never stretch a capture: trim it to the area's shape (from the bottom / both sides), then scale."""
    ar = AREA[0] / AREA[1]; w, h = img.size
    if w / h > ar: cw = round(h * ar); img = img.crop(((w - cw) // 2, 0, (w - cw) // 2 + cw, h))
    else: img = img.crop((0, 0, w, round(w / ar)))
    return img.resize((AREA[0] * k, AREA[1] * k), Image.LANCZOS)

def F(size, bold=False):
    return ImageFont.truetype(r'C:\Windows\Fonts\segoeuib.ttf' if bold else r'C:\Windows\Fonts\segoeui.ttf', size)

def frame(img, role, k=SCALE):
    """Device bezel + a big title band (DENGO navy, orange accent) so the screen explains itself from afar.
    Drawn straight at k x (layout in 1x units), so a 2x capture keeps its sharpness."""
    out = Image.new('RGB', (W * k, H * k), (16, 24, 30)); d = ImageDraw.Draw(out)
    d.rectangle((12 * k, 12 * k, (W - 12) * k, BAND * k), fill=(24, 72, 95)); d.rectangle((12 * k, (BAND - 10) * k, (W - 12) * k, BAND * k), fill=(216, 127, 83))
    t, sub = TITULO[role]
    d.text((52 * k, 30 * k), t, font=F(78 * k, True), fill=(255, 255, 255))
    d.text((52 * k + d.textlength(t, font=F(78 * k, True)) + 28 * k, 58 * k), '· ' + sub, font=F(46 * k), fill=(244, 241, 224))
    out.paste(punch(fit(img, k)), (12 * k, BAND * k))
    return out

def punch(img):
    """The video's AgX view flattens a light UI to grey: darken the mid-tones (text, lines) and add colour so the
    capture still reads crisp after tone mapping; pure white stays white."""
    img = img.filter(ImageFilter.MinFilter(3))  # thicker strokes: thin grey text vanished under the bloom
    lut = [round(255 * (v / 255) ** float(os.environ.get('SCREEN_GAMMA', '1.6'))) for v in range(256)]
    img = img.point(lut * 3)
    img = ImageEnhance.Color(img).enhance(float(os.environ.get('SCREEN_COLOR', '1.35')))
    return img.filter(ImageFilter.UnsharpMask(radius=2, percent=60, threshold=2))

def capture(fname, box):
    """The 2x capture when there is one (box in 1x pixels), else the 1x one (and from the old name of the web screen)."""
    for folder, k in ((POS2X, 2), (POS, 1)):
        for name in (fname, 'web.png' if fname == '_website.png' else fname):
            p = os.path.join(folder, name)
            if os.path.exists(p): return Image.open(p).convert('RGB').crop(tuple(v * k for v in box))
    raise FileNotFoundError(fname)

for role, (fname, box) in CROPS.items():
    frame(capture(fname, box), role).save(os.path.join(OUT, f'screen_{role}.png'))
    print('pantalla', role)

# the school: no fake screen for a system that isn't finished — a clear «in development» card in the system's style
img = Image.new('RGB', AREA, (248, 250, 252)); d = ImageDraw.Draw(img); AW, AH = AREA
d.rounded_rectangle((40, 30, AW - 40, AH - 30), 28, fill=(255, 255, 255), outline=(226, 232, 240), width=3)
d.rounded_rectangle((90, 70, 160, 140), 16, fill=(31, 94, 58))
d.line([(106, 107), (121, 123), (146, 88)], fill=(255, 255, 255), width=9, joint='curve')
d.text((190, 62), 'Gestión de colegios', font=F(60, True), fill=(15, 23, 42))
d.rounded_rectangle((760, 78, 1040, 128), 25, fill=(254, 243, 199))
d.text((786, 81), 'En desarrollo', font=F(34, True), fill=(146, 64, 14))
items = ['Notas', 'Tareas', 'Clases', 'Chatbot de WhatsApp para papás']
for i, t in enumerate(items):
    y = 180 + i * 116
    d.rounded_rectangle((100, y, AW - 100, y + 92), 16, fill=(241, 245, 249))
    d.ellipse((130, y + 28, 166, y + 64), fill=(31, 94, 58))
    d.text((196, y + 16), t, font=F(48), fill=(30, 41, 59))
d.text((100, AH - 110), '¿Tienes un colegio? Sé de los primeros en usarlo.', font=F(42, True), fill=(31, 94, 58))
frame(img, 'colegio').save(os.path.join(OUT, 'screen_colegio.png'))
print('pantalla colegio (en desarrollo)')

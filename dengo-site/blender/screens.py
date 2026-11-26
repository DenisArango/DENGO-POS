"""Floating screens of the street video = real captures of the DENGO POS with the DEMO database (never client data).
Captures live in renders/pos/ (taken with Playwright against the local demo, see blender/README.md); this crops them
to the 16:10 screens and writes blender/cache/gen/screen_<role>.png. The school is honest: it's still in development.
   python blender/screens.py"""
import os
from PIL import Image, ImageDraw, ImageFont, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
POS = os.path.join(HERE, '..', 'renders', 'pos')
OUT = os.path.join(HERE, 'cache', 'gen')
W, H = 1600, 1000  # 16:10

CROPS = {  # role: (capture, box) — main area only, no sidebar
    'tienda': ('venta-2-carrito.png', (256, 64, 1600, 904)),
    'oficina': ('_reports_sales_cmw18iz0s000cnnfzg3bn576m.png', (448, 72, 1408, 672)),
    'restaurante': ('web.png', (256, 64, 1600, 904)),
    'farmacia': ('ia-1.png', (256, 64, 1600, 904)),
}

TITULO = {  # big band on top of each screen: what the visitor is looking at
    'tienda': ('Punto de venta', 'cobra y cuadra la caja'),
    'oficina': ('Factura electrónica FEL', 'certificada desde la caja'),
    'restaurante': ('Página web', 'promociones y cupones que se canjean en caja'),
    'farmacia': ('Analista con IA', 'qué te deja ganancia, en español'),
    'colegio': ('Gestión de colegios', 'en desarrollo'),
}
BAND = 190

def F(size, bold=False):
    return ImageFont.truetype(r'C:\Windows\Fonts\segoeuib.ttf' if bold else r'C:\Windows\Fonts\segoeui.ttf', size)

def frame(img, role):
    """Device bezel + a big title band (DENGO navy, orange accent) so the screen explains itself from afar."""
    out = Image.new('RGB', (W, H), (16, 24, 30)); d = ImageDraw.Draw(out)
    d.rectangle((12, 12, W - 12, BAND), fill=(24, 72, 95)); d.rectangle((12, BAND - 10, W - 12, BAND), fill=(216, 127, 83))
    t, sub = TITULO[role]
    d.text((52, 30), t, font=F(78, True), fill=(255, 255, 255))
    d.text((52 + d.textlength(t, font=F(78, True)) + 28, 58), '· ' + sub, font=F(46), fill=(244, 241, 224))
    out.paste(img.resize((W - 24, H - BAND - 12), Image.LANCZOS), (12, BAND))
    return out

for role, (fname, box) in CROPS.items():
    frame(Image.open(os.path.join(POS, fname)).convert('RGB').crop(box), role).save(os.path.join(OUT, f'screen_{role}.png'))
    print('pantalla', role)

# the school: no fake screen for a system that isn't finished — a clear «in development» card in the system's style
img = Image.new('RGB', (W - 24, H - 24), (248, 250, 252)); d = ImageDraw.Draw(img)
d.rounded_rectangle((60, 60, W - 84, H - 84), 28, fill=(255, 255, 255), outline=(226, 232, 240), width=3)
d.rounded_rectangle((110, 110, 190, 190), 18, fill=(31, 94, 58))
d.line([(128, 152), (145, 170), (174, 130)], fill=(255, 255, 255), width=10, joint='curve')
d.text((220, 108), 'Gestión de colegios', font=F(64, True), fill=(15, 23, 42))
d.rounded_rectangle((222, 196, 520, 246), 25, fill=(254, 243, 199))
d.text((246, 199), 'En desarrollo', font=F(34, True), fill=(146, 64, 14))
items = ['Notas', 'Tareas', 'Clases', 'Chatbot de WhatsApp para papás']
for i, t in enumerate(items):
    y = 320 + i * 110
    d.rounded_rectangle((120, y, W - 144, y + 86), 16, fill=(241, 245, 249))
    d.ellipse((150, y + 25, 186, y + 61), fill=(31, 94, 58))
    d.text((216, y + 14), t, font=F(46), fill=(30, 41, 59))
d.text((120, H - 200), '¿Tienes un colegio? Sé de los primeros en usarlo.', font=F(40, True), fill=(31, 94, 58))
frame(img, 'colegio').save(os.path.join(OUT, 'screen_colegio.png'))
print('pantalla colegio (en desarrollo)')

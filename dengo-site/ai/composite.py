"""Put the real lettering back: AI photo pass + Blender plate pixels where the mask is white.
   python ai/composite.py <foto.png> <plate.png> <mask.png> <out.png> [saturation]"""
import sys
from PIL import Image, ImageEnhance, ImageFilter


def composite(foto, plate, mask, out, sat=1.0):
    p = Image.open(plate).convert('RGB')
    if float(sat) != 1.0:  # low sun washes the painted signs out; give the paint back
        p = ImageEnhance.Brightness(ImageEnhance.Color(p).enhance(float(sat))).enhance(0.9)
    f = Image.open(foto).convert('RGB').resize(p.size, Image.LANCZOS)
    m = Image.open(mask).convert('L').resize(p.size).point(lambda v: 255 if v > 24 else 0).filter(ImageFilter.MaxFilter(3)).filter(ImageFilter.GaussianBlur(1.5))
    # a touch of the photo's grain over the lettering so it sits in the same picture
    keep = Image.blend(p, f, 0.12)
    Image.composite(keep, f, m).save(out)
    print('COMPUESTO', out)


if __name__ == '__main__':
    composite(*sys.argv[1:6])

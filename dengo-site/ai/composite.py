"""Put the real lettering back: AI photo pass + Blender plate pixels where the mask is white.
   python ai/composite.py <foto.png> <plate.png> <mask.png> <out.png>"""
import sys
from PIL import Image, ImageFilter


def composite(foto, plate, mask, out):
    p = Image.open(plate).convert('RGB')
    f = Image.open(foto).convert('RGB').resize(p.size, Image.LANCZOS)
    m = Image.open(mask).convert('L').resize(p.size).filter(ImageFilter.MaxFilter(3)).filter(ImageFilter.GaussianBlur(1.5))
    # a touch of the photo's grain over the lettering so it sits in the same picture
    keep = Image.blend(p, f, 0.12)
    Image.composite(keep, f, m).save(out)
    print('COMPUESTO', out)


if __name__ == '__main__':
    composite(*sys.argv[1:5])

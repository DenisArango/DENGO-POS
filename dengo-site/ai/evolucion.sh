#!/usr/bin/env bash
# «Así crece un negocio con DENGO»: five stages of La Bendición -> photo pass -> real lettering back.
#   bash ai/evolucion.sh [samples] [seed]
set -e
cd "$(dirname "$0")/.."
SAMPLES=${1:-128}; SEED=${2:-1}
BLENDER="/c/Program Files/Blender Foundation/Blender 5.3/blender.exe"
"$BLENDER" -b --factory-startup --python blender/street.py -- --evolucion --samples "$SAMPLES" --res 1920x1080 > renders.log 2>&1
grep -E "EVO|Error|Traceback" renders.log
SHOP="a small family grocery shop in Guatemala, painted concrete facade, roller shutter, plastic crates on the sidewalk"
declare -A P=(
  [1_cuaderno]="night, the shop barely lit, quiet street, deep blue sky, $SHOP"
  [2_caja]="night, the shop open and brightly lit inside, shelves full of groceries, $SHOP"
  [3_factura]="sunrise, warm golden light, the shop opening for the day, freshly painted sign, $SHOP"
  [4_pedidos]="early morning sun, busy morning, the shop open, cardboard boxes ready for delivery, $SHOP"
  [5_crece]="morning sun, a prosperous two-storey family store, freshly painted, display window, $SHOP"
)
for n in 1_cuaderno 2_caja 3_factura 4_pedidos 5_crece; do
  python ai/comfy.py "renders/evolucion/$n.png" --prompt "${P[$n]}" --denoise 0.45 --cn 0.8 --seed "$SEED" --out renders/evolucion/foto
  python ai/composite.py "renders/evolucion/foto/${n}_s${SEED}_d0.45_c0.8.png" "renders/evolucion/$n.png" "renders/evolucion/${n}_mask.png" "renders/evolucion/foto/${n}_final.png" "$([ "${n:0:1}" -ge 3 ] && echo 1.6 || echo 1.0)"
done
python - <<'PY'
from PIL import Image
n = ['1_cuaderno', '2_caja', '3_factura', '4_pedidos', '5_crece']
c = Image.new('RGB', (1440, 540), (40, 40, 40))
for i, f in enumerate(n):
    c.paste(Image.open(f'renders/evolucion/foto/{f}_final.png').resize((480, 270)), ((i % 3) * 480, (i // 3) * 270))
c.save('renders/evolucion/foto/_hoja.png'); print('HOJA renders/evolucion/foto/_hoja.png')
PY

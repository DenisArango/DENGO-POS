#!/usr/bin/env bash
# Full photo pipeline for the look stills: Blender plates + masks -> ComfyUI photo pass -> real lettering back.
# Needs ComfyUI running on 127.0.0.1:8188 (C:/denis/ai/ComfyUI_windows_portable/run_nvidia_gpu.bat).
#   bash ai/fotos.sh [samples] [seed]
set -e
cd "$(dirname "$0")/.."
SAMPLES=${1:-128}; SEED=${2:-1}; MODE=${3:-calle}
if [ "$MODE" = evolucion ]; then exec bash ai/evolucion.sh "$SAMPLES" "$SEED"; fi
BLENDER="/c/Program Files/Blender Foundation/Blender 5.3/blender.exe"
"$BLENDER" -b --factory-startup --python blender/street.py -- --stills --plate --samples "$SAMPLES" --res 1920x1080 > renders.log 2>&1
grep -E "PLATE|Error|Traceback" renders.log
declare -A P=(
  [noche]="night, warm sodium street lights, deep blue sky, light mist"
  [tienda]="night, a small corner shop with its shutter open and warm light inside, shelves full of groceries, crates of soda bottles on the sidewalk"
  [recorrido]="night, warm sodium street lights, a few shops lit from inside, deep blue sky"
  [amanecer]="early morning golden sunrise light, soft warm haze, clear sky"
)
for n in noche tienda recorrido amanecer; do
  python ai/comfy.py "renders/plates/$n.png" --prompt "${P[$n]}" --denoise 0.45 --cn 0.8 --seed "$SEED"
  python ai/composite.py "renders/foto/${n}_s${SEED}_d0.45_c0.8.png" "renders/plates/$n.png" "renders/plates/${n}_mask.png" "renders/foto/${n}_final.png"
done
python - <<'EOF'
from PIL import Image
ims = [Image.open(f'renders/foto/{f}_final.png').resize((960, 540)) for f in ['noche', 'tienda', 'recorrido', 'amanecer']]
c = Image.new('RGB', (1920, 1080))
for i, im in enumerate(ims): c.paste(im, ((i % 2) * 960, (i // 2) * 540))
c.save('renders/foto/_hoja.png'); print('HOJA renders/foto/_hoja.png')
EOF

#!/usr/bin/env bash
# Homepage keyframes: Blender (photo plate + lettering mask + depth + keys.json) -> ComfyUI photo pass -> lettering back.
#   bash ai/keys.sh [samples] [seed] [orientations]       e.g. bash ai/keys.sh 128 3 horizontal,vertical
# Needs ComfyUI on 127.0.0.1:8188. Then: node scripts/encode.mjs
set -e
cd "$(dirname "$0")/.."
SAMPLES=${1:-128}; SEED=${2:-3}; ORIENTS=${3:-horizontal,vertical}
BLENDER="/c/Program Files/Blender Foundation/Blender 5.3/blender.exe"
if [ -z "$SKIP_BLENDER" ]; then
  "$BLENDER" -b --factory-startup --python blender/street.py -- --keys --orient "$ORIENTS" --samples "$SAMPLES" --res 1920x1080 > renders.log 2>&1
  grep -E "KEYS|Error|Traceback" renders.log
fi
NIGHT="night, warm sodium street lights, deep blue sky, light mist"
declare -A PLACE=(
  [tienda]="a small family grocery shop"
  [oficina]="a small accounting office"
  [restaurante]="a small family restaurant, comedor"
  [colegio]="a small private school building"
  [farmacia]="a small neighbourhood pharmacy"
)
prompt() {
  case "$1" in
    intro) echo "$NIGHT, all shops closed and dark" ;;
    amanecer) echo "early morning golden sunrise light, soft warm haze, clear sky, every shop open" ;;
    *_off) echo "$NIGHT, ${PLACE[${1%_off}]} closed and dark" ;;
    *_on) echo "$NIGHT, ${PLACE[${1%_on}]} open and brightly lit from inside, its sign lit" ;;
  esac
}
for o in ${ORIENTS//,/ }; do
  if [ "$o" = vertical ]; then W=768; H=1344; else W=1344; H=768; fi
  dir="renders/keys/$o"
  ids=$(python -c "import json;print(' '.join(k['id'] for k in json.load(open('$dir/keys.json'))['keys']))")
  for id in $ids; do
    python ai/comfy.py "$dir/$id.png" --prompt "$(prompt "$id")" --denoise 0.45 --cn 0.8 --seed "$SEED" --w $W --h $H --out "$dir/foto"
    sat=1.0; [ "$id" = amanecer ] && sat=1.3
    python ai/composite.py "$dir/foto/${id}_s${SEED}_d0.45_c0.8.png" "$dir/$id.png" "$dir/${id}_mask.png" "$dir/foto/$id.png" $sat
  done
done
echo LISTO

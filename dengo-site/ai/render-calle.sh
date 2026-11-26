#!/usr/bin/env bash
# Final street video, resumable, in blocks of frames (one Blender run per block keeps RAM/VRAM low).
#   bash ai/render-calle.sh [horizontal|vertical ...]
set -e
cd "$(dirname "$0")/.."
B="/c/Program Files/Blender Foundation/Blender 5.3/blender.exe"
END=$(python -c "import json;print(json.load(open('renders/anim/timeline.json'))['marks']['fin'])")
for o in ${@:-horizontal vertical}; do
  if [ "$o" = vertical ]; then RES=1080x1920; else RES=1920x1080; fi
  mkdir -p "renders/anim/$o"; find "renders/anim/$o" -name "*.jpg" -size 0 -delete  # placeholders left by a crash
  for start in $(seq 0 240 "$END"); do
    "$B" -b --factory-startup --python blender/street.py -- --anim --render --engine eevee --taa 64 --step 2 \
      --orient "$o" --res "$RES" --from "$start" --to $((start + 239)) > "renders/anim-$o.log" 2>&1 || echo "bloque $start falló, se puede reanudar"
    echo "$o: $(ls renders/anim/$o | grep -c jpg) cuadros"
  done
done

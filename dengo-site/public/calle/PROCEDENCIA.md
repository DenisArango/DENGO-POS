# Procedencia de las imágenes de la calle y de la evolución

Todas las imágenes de `public/calle/` y `public/evolucion/` son generadas por código, sin fotos de stock ni lugares reales:

1. **Escena 3D** — `blender/street.py` (Blender 5.3, Cycles). Modelos, texturas y cielos **CC0** de Poly Haven (`blender/assets.py`); rótulos, avisos, notas y pantallas generados en `blender/textures.py` (negocios inventados, fuentes OFL: Anton, Pacifico, Alfa Slab One, Caveat).
2. **Pasada fotográfica** — ComfyUI local con **Juggernaut XL v9** (CreativeML OpenRAIL-M) y **ControlNet union** de xinsir (Apache-2.0) en modo canny, sobre el render (`ai/comfy.py`). Cada foto guarda su JSON con modelo, prompt, semilla y parámetros junto al PNG en `renders/…/foto/`.
3. **Letras reales** — los rótulos, avisos y pantallas se reponen desde el render con la máscara de Blender (`ai/composite.py`), porque la IA inventa letras.
4. **Web** — `scripts/encode.mjs` (sharp): AVIF + WebP por orientación y nivel, mapas de profundidad para el parallax.

Rehacer todo: `bash ai/keys.sh 128 3` (calle), `bash ai/evolucion.sh 128 1` (evolución), `node scripts/encode.mjs`.

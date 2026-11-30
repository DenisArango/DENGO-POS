# Página de DENGO — Fase 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Publicar dengogt.com con la portada «La calle que se enciende» (render realista + 3D en vivo, versión PC y celular), Punto de venta con «el cuaderno que se vacía», las demás soluciones con escenas ligeras, Nosotros y Cotizar (Telegram + WhatsApp).

**Architecture:** `dengo-site/` es un proyecto Astro (adaptador Node, páginas pre-generadas + una ruta `/api/cotizar`). Las escenas realistas se arman y renderizan con scripts de Python para Blender 5.3 (`dengo-site/blender/`) y se codifican a secuencias AVIF/WebP por nivel; en el navegador, un reproductor de secuencias avanza los cuadros con el scroll (GSAP ScrollTrigger) y una capa Three.js dibuja encima lo vivo, alineada con la cámara exportada por cuadro.

**Tech Stack:** Astro 7 + @astrojs/node, Three.js, GSAP (ScrollTrigger), Lenis, zod, vitest, Playwright (Chrome instalado), Blender 5.3 (Cycles/OptiX en la RTX 4070), sharp para codificar, modelos/texturas CC0 (Poly Haven, ambientCG) + texturas IA solo si la prueba de look lo pide.

**Spec:** `docs/superpowers/specs/2026-11-26-dengo-site-design.md`

## Global Constraints

- Nunca inventar: clientes, testimonios, cifras, premios, tamaño del equipo ni nombres del equipo; no decir cuántos somos.
- Clientes: solo «Variedades Dayana», nombre + logo, sin capturas ni testimonios.
- Contacto: `arangosierrad@gmail.com`; WhatsApp `50255683004` (mostrar «5568 3004»). Solo «cotiza», sin precios.
- Restaurantes y Gestión de colegios se muestran «en desarrollo — ¿quieres ser de los primeros?». Colegios: solo notas, tareas, clases, chatbot de WhatsApp para papás. Restaurantes: sin lista de funciones.
- Pantallas mostradas = capturas del POS con la **base demo**, nunca datos reales.
- Sin marcas reales en las escenas (letreros inventados).
- Logos de DENGO: los de `docs/brand/` (azul `#18485F`, naranja `#D58E47`→`#D87F53`, crema `#F4F1E0`).
- Niveles: alto (PC, secuencia 1920 px, 3D completo), medio (celular/PC modesta, ~960 px, cámara vertical en celular), mínimo (ahorro de datos o reducir movimiento: imágenes fijas por parada, sin 3D).
- Presupuestos: primera vista útil < 2.5 s en 4G (nivel medio); secuencia ≤ 12 MB (alto) y ≤ 4 MB (medio).
- Solo español. Un solo estilo visual, aplicado completo. Accesible (AA, teclado, `prefers-reduced-motion`).
- Commits cortos, solo a nombre de Denis, sin mencionar a Claude.
- Pasos con varias líneas en el servidor = script del repo que Denis corre con una línea.

## Review Focus

- Envío de cotización cuando Telegram no responde → la solicitud igual queda guardada y el visitante ve «recibido» (test en Task 2).
- Scroll más rápido que la descarga de cuadros → se muestra el cuadro cargado más cercano, nunca un lienzo en blanco (test en Task 4).
- Celular que gira de vertical a horizontal a mitad del recorrido → cambia de secuencia y conserva el punto de la historia (test en Task 4).
- JavaScript desactivado o la escena falla → el texto de cada parada y los enlaces a soluciones siguen visibles (test en Task 7).
- Formulario lleno por un bot (campo trampa o envío en < 3 s) o 6+ envíos por minuto desde una IP → rechazado sin avisar a Telegram (test en Task 2).

---

### Task 1: Proyecto `dengo-site` y contenido verificado

**Files:**
- Create: `dengo-site/package.json`, `astro.config.mjs`, `tsconfig.json`, `vitest.config.ts`, `src/layouts/Base.astro`, `src/content/site.ts`, `src/lib/whatsapp.ts`, `src/content/site.test.ts`
- Copy: `docs/brand/*.svg` → `dengo-site/public/brand/`; logo de Variedades Dayana → `dengo-site/public/clientes/variedades-dayana.svg|png`

**Interfaces:**
- Produces: `SITE` (copy constante: `quienesSomos`, `mision`, `vision`, `contacto {email, whatsapp, whatsappLabel}`, `clientes: {nombre, logo}[]`), `SOLUCIONES: Solucion[]` con `{slug, nombre, estado: 'disponible'|'en-desarrollo', lugar: 'tienda'|'oficina'|'restaurante'|'colegio'|'farmacia'|null, problemas: string[], resumen, funciones: string[]}` (7 soluciones en el orden del spec), `PARADAS` (las 5 de la tabla del spec: `{lugar, problemas, enciende, enlaces: slug[]}`), `whatsappUrl(mensaje?: string): string`.

- [ ] Test `site.test.ts`: (a) ningún texto de `SITE`/`SOLUCIONES`/`PARADAS` coincide con `/\b(somos|equipo de)\s+\d+|\b(tres|3)\s+personas/i`; (b) `clientes` es exactamente `[{nombre:'Variedades Dayana', …}]`; (c) soluciones `restaurantes` y `colegios` tienen `estado:'en-desarrollo'`, `restaurantes.funciones` vacío y `colegios.funciones` = `['Notas','Tareas','Clases','Chatbot de WhatsApp para papás']`; (d) `whatsappUrl('Hola')` = `https://wa.me/50255683004?text=Hola`; (e) cada `PARADAS[].enlaces` existe en `SOLUCIONES`.
- [ ] Correr `npx vitest run` → falla (módulos no existen).
- [ ] Implementar con el copy exacto del spec (Quiénes somos sin cantidad de personas; misión; visión; tabla de paradas).
- [ ] `npx vitest run` pasa; `npx astro build` compila con una página vacía en `Base.astro`.
- [ ] Commit «dengo-site: proyecto y contenido».

### Task 2: Cotizar — `/api/cotizar` con Telegram

**Files:** Create `src/pages/api/cotizar.ts`, `src/lib/quotes.ts`, `src/lib/quotes.test.ts`

**Interfaces:**
- Produces: `handleQuote(input: unknown, ctx: {ip: string, now: number, store: (q: Quote) => Promise<void>, notify: (text: string) => Promise<void>}): Promise<{status: 200|400|429, body: {ok: boolean, error?: string}}>`; `Quote = {nombre, negocio, contacto, solucion, mensaje, ip, at}`; store por defecto = una línea JSON en `QUOTES_FILE` (env; por defecto `~/dengo/site/cotizaciones.jsonl`); notify por defecto = Telegram con `TELEGRAM_TOKEN`/`TELEGRAM_CHAT_ID` (env del proceso).
- Campos del formulario: `nombre` (2-120), `negocio` (opcional, ≤120), `contacto` (teléfono o correo, 5-150), `solucion` (slug de `SOLUCIONES` o `otro`), `mensaje` (≤2000), `empresa_web` (trampa, debe venir vacío), `t0` (ms de cuando se abrió el formulario).
- [ ] Tests: datos válidos → 200, `store` y `notify` llamados una vez, el texto de Telegram incluye nombre, contacto y solución; `notify` que lanza error → igual 200 y `store` llamado; trampa llena → 200 sin `store` ni `notify` (silencioso); `now - t0 < 3000` → igual que trampa; 6º envío de la misma IP en 60 s → 429; `contacto` vacío → 400 con mensaje en español.
- [ ] Correr → falla. Implementar (zod; límite en memoria por IP). Correr → pasa.
- [ ] Commit «dengo-site: cotizaciones a Telegram».

### Task 3: Niveles por equipo

**Files:** Create `src/lib/tier.ts`, `src/lib/tier.test.ts`

**Interfaces:** Produces `chooseTier(s: {gpuTier: 0|1|2|3, saveData: boolean, reducedMotion: boolean, width: number, portrait: boolean}): {tier: 'alto'|'medio'|'minimo', orientation: 'horizontal'|'vertical'}` y `readSignals(): Promise<…>` (navegador; GPU por `detect-gpu`).
- [ ] Tests: `reducedMotion` o `saveData` → `minimo`; `gpuTier>=2 && width>=1024 && !portrait` → `alto/horizontal`; `portrait` → `medio/vertical` aunque la GPU sea alta; `gpuTier<=1` → `medio`.
- [ ] Falla → implementar → pasa. Commit «dengo-site: niveles por equipo».

### Task 4: Reproductor de secuencias

**Files:** Create `src/lib/sequence.ts`, `src/lib/sequence.test.ts`, `src/components/SequenceCanvas.ts`

**Interfaces:**
- Consumes: `chooseTier` (Task 3).
- Produces: manifiesto `public/seq/<escena>/<orientacion>-<nivel>/manifest.json` = `{frames: number, width: number, height: number, pattern: 'f%04d.avif', fallback: 'f%04d.webp', stops: {lugar: string, frame: number}[], camera: 'camera.json'}`; `frameForProgress(p: number, frames: number): number`; `loadOrder(frames: number, chunk: number): number[]` (primero el cuadro 0, los de cada parada y uno de cada 8; luego rellena); `nearestLoaded(i: number, loaded: Set<number>): number`; `progressForStop(stops, lugar): number`.
- [ ] Tests: `frameForProgress(0,240)=0`, `(1,240)=239`, `(0.5,240)=120`; `loadOrder(240,8)` empieza en `[0, …paradas…]`, contiene cada cuadro exactamente una vez; `nearestLoaded(57, {0,48,64})=64` y `(50,{0,48,64})=48`; cambiar de manifiesto horizontal a vertical conserva el progreso (`progressForStop` con las mismas paradas devuelve el mismo valor relativo).
- [ ] Falla → implementar (canvas 2D, `createImageBitmap`, carga por tramos, AVIF con respaldo WebP) → pasa.
- [ ] Commit «dengo-site: reproductor de secuencias».

### Task 5: Dirección visual — APROBACIÓN DE DENIS

**Files:** `dengo-site/PRODUCT.md`, `dengo-site/.impeccable/…` (surface brief con direction contract)

- [ ] Correr la skill **impeccable** (new-work, modo Persuade) sobre `dengo-site`: referencias reales de Awwwards / Godly / Codrops, concept-seed, decisión de mundo visual (tipografía con personalidad, colores desde la marca, ritmo) y comps de la portada y de Punto de venta.
- [ ] **Parar y mostrar a Denis** las direcciones/comps; no seguir sin su elección.
- [ ] Commit «dengo-site: dirección visual».

### Task 6: Calle en Blender — PRUEBAS DE LOOK, APROBACIÓN DE DENIS

**Files:** Create `dengo-site/blender/assets.py` (descarga de CC0 por la API de Poly Haven / ambientCG a `blender/cache/`, fuera de git), `blender/street.py` (arma la calle: 5 lugares de la tabla, aceras, cables, faroles, letreros inventados, hexágono desde `docs/brand` extruido, luz de noche→amanecer por cuadro), `blender/cameras.py` (cámara horizontal 16:9 y vertical 9:16 con las mismas 5 paradas), `blender/render_stills.py`, `blender/README.md`.

**Interfaces:** Produces `blender/street.blend` generado (no versionado) y `renders/stills/*.png`.

- [ ] `blender -b --python blender/street.py -- --stills` renderiza 4 imágenes: noche general, tienda de cerca, recorrido a mitad, amanecer (horizontal).
- [ ] Si las fachadas no se ven guatemaltecas: generar texturas con IA (fachadas de colores, letreros inventados) y repetir.
- [ ] **Parar y mostrar las 4 imágenes a Denis**; ajustar hasta su aprobación.
- [ ] Commit «dengo-site: escena de la calle».

### Task 7: Portada «La calle que se enciende»

**Files:** Create `blender/render_sequence.py` (cuadros + `camera.json` por orientación), `scripts/encode.mjs` (sharp → AVIF/WebP por nivel + manifest), `src/pages/index.astro`, `src/components/Street.astro`, `src/components/street-overlay.ts` (Three.js: hexágono, notas que caen, brillo de pantallas, hotspots), `e2e/home.spec.ts`

**Interfaces:** Consumes `PARADAS`, `SequenceCanvas`, `chooseTier`, manifiestos.
- [ ] Renderizar secuencias horizontal y vertical; codificar; verificar pesos ≤ 12 MB (alto) y ≤ 4 MB (medio).
- [ ] Antes del primer scroll la escena se mueve sola (el «video al entrar»): hexágono girando, notas meciéndose, una luz que parpadea, en bucle hasta que el visitante baja.
- [ ] e2e (Playwright, Chrome): con JS desactivado, la página muestra las 5 paradas como texto y 5 enlaces a soluciones; con JS, al hacer scroll hasta la tienda el canvas muestra un cuadro ≠ 0 y aparece su frase; viewport 390×844 carga el manifiesto `vertical-medio`; `prefers-reduced-motion` carga imágenes fijas sin WebGL.
- [ ] Falla → implementar → pasa. Capturas desktop/mobile revisadas.
- [ ] Commit «dengo-site: portada».

### Task 8: Punto de venta con «el cuaderno que se vacía»

**Files:** Create `src/pages/soluciones/punto-de-venta.astro`, `src/components/Cuaderno.ts` (Three.js en vivo: hoja a cuadros con escritura a mano generada en canvas → la tinta se levanta en partículas → llena las pantallas del POS), `scripts/capturas-pos.mjs` (Playwright sobre el stack demo local: caja, inventario, reportes → `public/capturas/`), `e2e/pos.spec.ts`

- [ ] e2e: la página carga, el texto de la solución y el botón de cotizar existen sin JS; con scroll, la escena avanza (progreso > 0); en nivel mínimo se ven las capturas sin WebGL.
- [ ] Falla → implementar → pasa. Commit «dengo-site: punto de venta».

### Task 9: Demás soluciones, Nosotros, Cotizar y lo común

**Files:** Create `src/pages/soluciones/[slug].astro` (las otras 6 con escena ligera: 3D en vivo simple o una imagen renderizada), `src/pages/nosotros.astro`, `src/pages/cotizar.astro` (formulario de Task 2), `src/components/WhatsAppButton.astro`, `src/components/Clientes.astro`, `src/pages/sitemap.xml.ts`, OG por página, `e2e/pages.spec.ts`

- [ ] e2e: las 7 soluciones responden 200; Restaurantes y Colegios muestran «en desarrollo» y Restaurantes no lista funciones; el botón de WhatsApp existe en todas las páginas con su mensaje prellenado; enviar el formulario de cotizar con datos válidos muestra «recibido» (contra `notify` falso por env `QUOTES_DRY=1`).
- [ ] Falla → implementar → pasa. Commit «dengo-site: soluciones, nosotros y cotizar».

### Task 10: Publicar en dengogt.com

**Files:** Create `dengo-site/scripts/publicar.sh` (en el servidor: build, pm2 `dengo-site` en `127.0.0.1:4500` con env `TELEGRAM_*` leído de `~/dengo/monitor.env` y `QUOTES_FILE`, bloque Caddy `dengogt.com, www.dengogt.com` con respaldo/validación/recarga igual que `caddy-panel.sh`), `dengo-site/README.md`

- [ ] Verificar local `npm run build && node dist/server/entry.mjs` + e2e completos verdes.
- [ ] Revisión final del sitio (código + diseño) antes de publicar.
- [ ] **Pedir a Denis** crear en Cloudflare los registros A `@` y `www` → `2.29.42.85` (nube gris) y correr `bash ~/dengo/app/dengo-site/scripts/publicar.sh`.
- [ ] Commit «dengo-site: publicación».

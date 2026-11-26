# Página web de DENGO (dengogt.com) — diseño

Fecha: 2026-11-26 · Carpeta: `dengo-site/` en este repo (se separará a su propio repo más adelante, con historial, junto con `dengo-admin/`).

## Intención

La página de la empresa DENGO, el estudio de software de Denis. Tiene que **impresionar al entrar** (video, 3D, animaciones ligadas al scroll, «de esas que valen miles de dólares») y **mostrar lo que DENGO puede construir** para que la gente pida una cotización. No debe parecer una agencia de software más ni centrarse solo en el POS: DENGO resuelve problemas de negocios con software, y el POS es una solución entre varias, presentes y futuras.

## Público y éxito

- Llegan **dos tipos de visitante** (decisión de Denis): dueños de negocio que buscan una solución concreta (POS, facturación, página, pedidos) y empresas que quieren un sistema a la medida.
- Éxito: el visitante entiende en segundos qué hace DENGO, se reconoce en algún problema, explora la solución que le toca y **pide una cotización** (formulario o WhatsApp).

## Metas

- Portada **«La calle que se enciende»** (elegida por Denis; mezcla de «la máquina de problemas» y «Guatemala que funciona»), **realista en PC** y **ligera en celular**.
- Página de **Punto de venta** que abre con **«el cuaderno que se vacía»**: un cuaderno de ventas a mano que se convierte en el sistema (Denis lo asignó a esta página, no a la portada).
- Páginas de las demás soluciones, cada una con su escena corta.
- Nosotros, con quiénes somos, misión y visión.
- Cotizar: formulario + WhatsApp.

## No-metas

- Más secciones (proyectos, blog, precios) — «quizás en un futuro» (Denis).
- Casos de clientes, capturas de sus sistemas, testimonios o cifras.
- Idiomas además del español.
- CMS para editar textos: los textos viven en el código.

## Anti-metas (lo que la haría fracasar aunque funcione)

- **Inventar**: clientes, testimonios, cifras, años, premios, tamaño del equipo, funciones que DENGO no tiene. Denis pidió explícitamente **no mencionar cuántos son** y **no poner nombres** del equipo.
- Mostrar datos reales de clientes. Las pantallas que aparecen usan **datos de demostración** (base demo).
- Marcas reales en la escena (letreros de Pepsi, Tigo, etc.): todo letrero es inventado o genérico.
- Que en un celular promedio tarde en abrir o se trabe: la experiencia se adapta al equipo.
- Mezclar varios estilos visuales a la vez (regla de diseño de Denis: un estilo, aplicado completo).

## Contenido decidido

**Quiénes somos** (propuesta aceptada, ajustada a no mencionar cuántos son):

> **DENGO** es un estudio guatemalteco de software. Nacimos a inicios de 2026 con un problema real y cada proyecto empieza igual: sentarnos a entender cómo trabaja un negocio y qué le está costando tiempo o dinero. Después construimos la herramienta exacta para eso: un punto de venta, un sistema de facturación, una plataforma de pedidos, una página web o algo que todavía no existe.

- **Misión:** que cualquier negocio guatemalteco, del tamaño que sea, tenga tecnología a la medida que antes solo tenían las grandes cadenas, y que la entienda desde el primer día.
- **Visión:** ser la casa de software de los comercios de Guatemala: la que está detrás de miles de ventas diarias sin que nadie lo note, porque todo simplemente funciona.
- **Lo que se quiere dar a entender:** no vendemos un programa; construimos el tuyo y lo hacemos funcionar en tu mostrador.

**Datos de contacto:** correo `arangosierrad@gmail.com` (hasta que exista uno de DENGO), WhatsApp **5568 3004** (`https://wa.me/50255683004`). Solo «cotiza», sin precios.

**Clientes:** franja «Confían en nosotros» solo con **Variedades Dayana** (nombre y logo; el logo sale de `dengo-web/src/sites/dayana` o de su sitio). Sin capturas ni testimonios.

**Logos de DENGO:** los oficiales de `docs/brand/` (SVG sin fondo). Colores medidos: azul `#18485F`, naranja en degradado `#D58E47`→`#D87F53`, crema `#F4F1E0`.

## Estructura (aprobada, «no agregues más secciones»)

```
dengogt.com
├─ Inicio ........ La calle que se enciende → cotizar
├─ Soluciones
│   ├─ Punto de venta ...... abre con el cuaderno que se vacía
│   ├─ Facturación FEL
│   ├─ Páginas web con promociones y cupones
│   ├─ Portales de pedidos (como el de maestros)
│   ├─ Restaurantes ........ EN DESARROLLO
│   ├─ Gestión de colegios . EN DESARROLLO (notas, tareas, clases, chatbot de WhatsApp para papás)
│   └─ Sistemas a la medida e IA  («¿no está tu problema? lo construimos»)
│   + al final de Soluciones: «Así crece un negocio con DENGO» (aprobado por Denis, 26-nov)
├─ Nosotros
└─ Cotizar
   + franja «Confían en nosotros» (Variedades Dayana)
   + botón de WhatsApp presente en todo el sitio
```

## La portada: «La calle que se enciende»

**Paradas de la calle (decidido con Denis, 26-nov):** cada lugar muestra problemas que DENGO resuelve y enlaza a su solución.

| Lugar | Notas (problemas) | Se enciende con | Enlaza a |
|---|---|---|---|
| Tienda | «no sé cuánto vendí hoy», «mi inventario nunca cuadra», «las listas escolares me llegan en fotos por WhatsApp» | la caja del POS | Punto de venta (el portal de pedidos se presenta dentro de esta parada) |
| Oficina | «facturo a mano», «se me vencen las facturas en contingencia» | la factura certificada | Facturación FEL |
| Restaurante | «pierdo pedidos por WhatsApp», «nadie se entera de mis promociones» | pedidos ordenados + su página de promociones | Restaurantes (en desarrollo) y Páginas web |
| Colegio | «no sé cómo va mi hijo», «las tareas se pierden en cuadernos» | notas y tareas + el chat de WhatsApp de los papás | Gestión de colegios (en desarrollo) |
| Farmacia | «no sé qué productos me dejan ganancia», «mis reportes son un Excel eterno» | el analista de IA respondiendo | Sistemas a la medida e IA |

Las soluciones **en desarrollo** se presentan como tales («en desarrollo — ¿quieres ser de los primeros?»), solo con las funciones que Denis confirmó: Gestión de colegios = notas, tareas, clases y chatbot de WhatsApp para que los papás sepan cómo van sus hijos. Restaurantes: funciones pendientes de que Denis las confirme; hasta entonces, su página describe el problema y ofrece conversarlo, sin listar funciones.

Guion (el scroll avanza la historia):

1. **Noche.** Una calle guatemalteca realista (fachadas de colores, aceras, cables, luz de farol) con los cinco lugares de la tabla, a oscuras. Sobre cada uno flotan **notas de papel escritas a mano** con sus problemas. En el cielo gira el **hexágono de DENGO**.
2. **El recorrido.** El hexágono baja y avanza por la calle como una máquina; en cada edificio **absorbe sus notas** y el lugar **se enciende**: luces cálidas y, en su ventana, la pantalla del sistema que lo resuelve. Una frase corta por parada.
3. **Amanece.** La calle queda encendida, la cámara se eleva y se ve una ciudad entera esperando; aparece la franja de clientes como un edificio ya encendido; cierre: «¿Cuál es tu problema? Cotiza con nosotros».
4. **Navegación:** cada edificio encendido es un enlace a su solución (la tienda → Punto de venta).

Al entrar, antes del scroll, la escena se mueve sola unos segundos (el hexágono girando, notas meciéndose, una luz parpadeando): es el «video al entrar».

## Portada v2 — «como un video» (decidido con Denis, 26-nov, tras ver la v1)

La v1 (fotos clave con parallax) se sintió estática. Denis eligió **video de Blender controlado por el scroll** (secuencia de cuadros, sin pasada IA porque parpadea; se acepta el look de render 3D a cambio de fluidez). Guion de cámara continuo:

1. **Llegada desde el aire:** la cámara empieza arriba mirando el barrio desde lo alto y baja suavemente hasta quedar **de frente a la calle**.
2. **Vista frontal:** se ven todos los lugares lado a lado, cada uno con **sus notas flotando arriba** (la acera de enfrente no estorba).
3. **Por cada lugar:** la cámara **se acerca** (notas aún arriba) → el **hexágono llega, recoge las notas** (vuelan hacia él) → gira y suelta una **pantalla flotante con el sistema** frente al lugar (captura del sistema con datos demo) → **el lugar se enciende** (luces, rótulo, interior) → la cámara **se aleja** a la vista frontal y pasa al siguiente.
4. **Amanece** con toda la calle encendida.

**Reloj de la historia:** sobre el video, un reloj marca la hora de cada momento («7:40 p. m. — …» hasta «6:00 a. m. — Amanece»), para que el visitante sepa dónde va.

**Parte de abajo:** se rehace con el estilo **«Nomenclatura»** (la 2.ª opción de la decisión visual): fondo crema con plano de cuadrícula de la ciudad, placas esmaltadas azul marino con remaches, tipografía Barlow Semi Condensed + Hanken Grotesk. Es un **recorrido por las soluciones** como direcciones; al terminar la calle (amanecer) la página pasa del barrio de noche al plano de día. Se quitan las tarjetas de colores.

Antes del render completo se le muestra a Denis una **vista previa en video a baja calidad** para aprobar movimiento y tiempos.

## Cómo se ve realista en PC y ligera en celular (decidido con Denis)

- **La calle se renderiza antes, no en el navegador.** Escena en **Blender 5.3** (instalado en la PC de Denis, render con la RTX 4070 vía OptiX), con modelos y texturas **CC0** (Poly Haven, ambientCG; licencia libre, sin atribución obligatoria). El recorrido se exporta **cuadro por cuadro** y el scroll avanza la secuencia de imágenes (técnica de las páginas de producto de Apple).
- **Encima, 3D en vivo** con Three.js: el hexágono, las notas que caen, el brillo de las pantallas y el hover, alineados con la cámara del render (la cámara de Blender se exporta por cuadro).
- **Niveles por equipo**, elegidos al cargar (potencia de GPU, tamaño de pantalla, ahorro de datos, «reducir movimiento»):
  - **Alto (PC):** secuencia 1920 px, 3D completo, brillo y partículas.
  - **Medio (celular / PC modesta):** secuencia ~960 px, menos cuadros, menos partículas.
  - **Mínimo (ahorro de datos o reducir movimiento):** imágenes fijas por parada con transiciones suaves, sin 3D.
- **Presupuestos de carga:** la primera vista útil en < 2.5 s en 4G con el nivel medio; la secuencia se descarga por tramos mientras se baja. Objetivo de peso de la secuencia: ≤ 12 MB en alto y ≤ 4 MB en medio (AVIF con respaldo WebP).
- **Primero pruebas de look (decidido con Denis):** antes de renderizar la secuencia completa se le muestran 3-4 imágenes de prueba de la calle para que apruebe el aspecto. Si los modelos CC0 no alcanzan una calle guatemalteca creíble, se completan con **texturas generadas por IA** (fachadas de colores, letreros inventados, sin marcas reales).
- **Celular con su propia cámara vertical (decidido con Denis):** el recorrido se renderiza dos veces: una horizontal (PC) y otra encuadrada para pantalla vertical (celular), con la misma historia y las mismas paradas; la cámara de cada pasada se exporta para alinear el 3D en vivo.
- **Todo se genera en código:** la escena de Blender se arma con **scripts de Python versionados** en el repo (para poder re-renderizar), las notas usan una tipografía manuscrita de licencia libre, las pantallas del sistema salen de capturas del **POS con la base demo**. Sin compras ni assets de pago.

## «Así crece un negocio con DENGO» (aprobado por Denis, 26-nov)

Bloque que va **después de las soluciones** (al final de la página Soluciones y como cierre del recorrido en Inicio, antes de «Cotiza»). Muestra **la misma tienda de la calle** en etapas, amarrada al scroll: la fachada se transforma en el mismo encuadre.

1. **El cuaderno:** la tienda de noche, notas de problemas, ventas en cuaderno.
2. **La caja:** entra el POS; la tienda se enciende, el inventario cuadra.
3. **Factura y promociones:** FEL y su página con cupones; el rótulo se renueva.
4. **Pedidos en línea:** el portal de pedidos; más movimiento en la acera.
5. **Crece:** la tienda se amplía (segundo nivel o local de al lado) y se ve como negocio establecido.

Reglas: es una **ilustración del camino posible**, no un caso real; nada de cifras inventadas («vendió 40 % más» está prohibido). La tienda es la ficticia «La Bendición»; Variedades Dayana solo aparece en la franja de clientes. Cada etapa enlaza a la solución que la hace posible. Se produce con la escena de Blender (variantes de la tienda) más la pasada fotográfica de IA.

## Pasada fotográfica con IA local (decidido con Denis, 26-nov)

Para que la calle se vea como foto y no como videojuego, cada render de Blender pasa por **ComfyUI local** (en `C:/denis/ai`, gratis y sin límite, en la RTX 4070): modelo **Juggernaut XL v9** (CreativeML OpenRAIL-M, uso comercial permitido) con **ControlNet union** de xinsir (Apache-2.0) en modo canny, que conserva la composición. Blender saca además una **máscara** de rótulos, pantallas, avisos e interiores; esas zonas se reponen desde el render para que las letras sean las reales (la IA inventa letras). El hexágono y las notas **no** pasan por la IA: van en vivo en el navegador. Scripts: `dengo-site/ai/comfy.py` y `ai/composite.py`; cada imagen guarda su JSON de procedencia (modelo, prompt, semilla).

Riesgo conocido: aplicada cuadro por cuadro, la IA puede parpadear. Si al probar la secuencia parpadea, el recorrido usa **fotos clave por parada** (pasada IA) con transiciones de cámara 2.5D entre ellas, en lugar de cada cuadro.

## Fases (decidido con Denis)

- **Fase 1:** Inicio (la calle completa, PC y celular) + Punto de venta (el cuaderno) a calidad completa; Nosotros y Cotizar completos; las demás soluciones con escenas ligeras (3D en vivo o una imagen renderizada). Se publica al terminar esta fase.
- **Fase 2+:** se mejoran las escenas de las demás soluciones, una por una.

## Páginas de soluciones

Cada una: una escena corta (render o 3D en vivo, mismo sistema de niveles), qué problema resuelve, cómo se ve (capturas demo), qué incluye (solo funciones que existen hoy en DENGO) y botón de cotizar.

- **Punto de venta:** abre con **el cuaderno que se vacía**: un cuaderno a cuadros de ventas a mano; al bajar, la tinta se levanta y llena el sistema (caja, inventario, reportes). Es el «vaso que se vacía» que pidió Denis.
- **Facturación FEL:** la factura que se certifica (Digifact), contingencia, PDF propio.
- **Páginas web:** promociones, cupones QR, «Ingresar» al sistema (como la página de Dayana, sin mostrarla como caso).
- **Portales de pedidos:** pedidos de listas escolares de maestros.
- **Restaurantes (en desarrollo):** el problema de pedidos y promociones; «¿quieres ser de los primeros?»; funciones cuando Denis las confirme.
- **Gestión de colegios (en desarrollo):** notas, tareas, clases y chatbot de WhatsApp para papás; «¿quieres ser de los primeros?».
- **Sistemas a la medida e IA:** analista de datos con IA, paneles a la medida; «¿no está tu problema? lo construimos».

## Cotizar

- Formulario: nombre, negocio, teléfono o correo, tipo de solución (lista de soluciones + «otro»), mensaje.
- Al enviar: la solicitud **se guarda en el servidor** (archivo por línea, fuera de la carpeta pública) y **llega al instante por Telegram** con el bot del monitor (`TELEGRAM_TOKEN`/`TELEGRAM_CHAT_ID` de `~/dengo/monitor.env`). Cuando exista el correo de DENGO, también por correo (no ahora).
- Antispam sin servicios externos: campo trampa, tiempo mínimo de llenado y límite por IP.
- Botón de WhatsApp (5568 3004) fijo en todo el sitio y en la página de cotizar, con mensaje prellenado según la página.

## Enfoques considerados

1. **Escena pre-renderizada + 3D en vivo encima (elegido con Denis).** Realismo de cine en cualquier equipo; el peso se controla con niveles. Contra: la secuencia pesa y la interacción se limita a lo que va en vivo encima.
2. **Todo 3D en tiempo real en el navegador.** Más interactivo, pero una calle realista no corre bien en celulares ni en muchas PC; descartado.
3. **Todo en código, estilo maqueta.** Ligero, pero no realista; descartado por Denis («quiero que sea realista en PC»).

Técnico (decisión mía, sin alternativa razonable): **Astro** como `dengo-web` (páginas estáticas rápidas), **Three.js** para el 3D en vivo, **GSAP ScrollTrigger** (+ scroll suave) para coordinar con el scroll. Una sola ruta de servidor para `/api/cotizar`. Descartados: Next.js (más pesado sin aportar), Webflow y similares (no permiten esta escena).

## Publicación

- Corre en el mismo servidor, como proceso pm2 `dengo-site` (Astro con adaptador Node: páginas pre-generadas + la ruta de cotizar), detrás de Caddy en `dengogt.com` y `www.dengogt.com` (registros A en Cloudflare con nube gris → `2.29.42.85`). Las secuencias de imágenes se sirven como archivos estáticos con caché larga.
- El bloque de Caddy y el arranque se hacen con un script del repo (lección del despliegue del panel: no pegar bloques largos).

## Calidad

- Accesible: navegación con teclado, textos alternativos, contraste AA, `prefers-reduced-motion` respetado (nivel mínimo).
- SEO básico: títulos y descripciones por página, Open Graph con imagen, sitemap; la historia del scroll también existe como texto real en la página (no solo dentro de imágenes).
- Estilo único (regla de Denis). El mundo visual (tipografía, colores exactos, ritmo) se decide en la fase de diseño con la skill impeccable, con referencias reales de Awwwards / Godly / Codrops, y se muestra a Denis en imágenes antes de construir.

## Queda a criterio del constructor

Mundo visual concreto (sujeto a la ronda de diseño con Denis), tipografías, nombres de archivos y componentes, número exacto de cuadros, herramientas de compresión, librería de scroll suave, copy final de cada página (sin inventar hechos), elección de modelos CC0 concretos.

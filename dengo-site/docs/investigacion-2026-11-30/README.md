# Investigación 30-nov-2026: repensar la portada de dengogt.com

## Qué falló (medido el 30-nov en dengogt.com)
- 8 MB descargados en los primeros 6 s y 12 MB después de 6 movimientos de rueda; 250 archivos. `public/calle` pesa 194 MB.
- Después de 6 movimientos de rueda el visitante solo ha visto los 3 problemas de la tienda. Para ver las 7 soluciones tiene que recorrer unos 1000 cuadros.
- NN/g (Scrolljacking 101): la animación atada al scroll desorienta, y lo peor es cuando hay que leer texto mientras el scroll avanza a otro ritmo. Es todavía peor en celular y molesta a quien llega a hacer algo (cotizar).

## Lo que sirve de cada referencia (capturas en esta carpeta)
| Referencia | Qué tomar |
|---|---|
| Square (3) | «¿Qué tipo de negocio tienes?» con fotos grandes de cada tipo: el visitante se elige en 1 clic |
| Mailchimp (4) | Preguntar el sector y qué quiere lograr con casillas, y armar la respuesta con eso |
| Clerk (5) | Pestañas en la portada con el producto real funcionando, sin video |
| PostHog (1) | Personalidad fuerte y mucha información sin parecer plantilla |
| Fudo / Loyverse (3) | Qué es + 3 puntos + botón: lo mínimo que un dueño necesita leer |
| Linear / Resend (1-2) | Pantallas reales del producto como imagen principal |
| Ableton Learning Synths (6) | Aprender tocando: un clic y algo cambia al instante |
| Basement (2) | ANTI-referencia: pantalla negra mientras carga |

## Idea repensada: «La calle que se enciende», como selector y no como película
Ver la nota de memoria `project_dengo_site_portada_v3.md` y la respuesta del 30-nov. Los cuadros de la imagen 7 ya existen y se reutilizan sin volver a renderizar.

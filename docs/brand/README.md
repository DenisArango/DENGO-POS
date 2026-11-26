# Marca DENGO

Logos oficiales en vector (SVG), sin fondo, vectorizados desde los originales de `originales/` (26-nov-2026). Los de `anterior/` son los de antes y **no** son los correctos: se guardan solo por si algo viejo los enlaza.

| Archivo | Uso |
|---|---|
| `Logo_horizontal_fondo_blanco_dengo.svg` | Sobre fondos claros (azul + naranja) |
| `Logo_horizontal_fondo_oscuro_dengo.svg` | Sobre fondos oscuros (blanco + naranja): en un fondo claro no se ve |
| `Logo_horizontal_monocromatico_dengo.svg` | Una sola tinta (negro): sellos, facturas, impresión en blanco y negro. Para otra tinta, cambia `fill="#000000"` |
| `Logo_isotipo_icono_app_dengo.svg` | Ícono de app / favicon: el cuadro azul redondeado es parte del ícono |

Todos escalan a cualquier tamaño. Traen `width`/`height` del original en píxeles; en una página se cambian con CSS (`width: 160px; height: auto`).

## Colores medidos en los originales

| Color | Valor |
|---|---|
| Azul DENGO (logo claro) | `#18485F` |
| Azul DENGO (ícono) | `#1A4D63` |
| Naranja (degradado del símbolo) | `#D58E47` → `#D87F53` (claro) · `#CF8741` → `#D3794E` (oscuro) · `#D38A44` → `#D47B51` (ícono) |
| Crema (ícono) | `#F4F1E0` |

El naranja del símbolo es un degradado suave, de más amarillo abajo a más rojizo arriba; los SVG lo traen con `linearGradient`. La interfaz del POS usa hoy `#1E4D68` y `#E07A5F`, cercanos pero no idénticos a los del logo.

## Volver a vectorizar

Si cambian los originales: `scripts/brand/vectorize.py` separa cada color (con el antialiasing del original para que los bordes queden rectos y las esquinas en ángulo) y `scripts/brand/assemble.js` los traza con potrace y arma el SVG.

```bash
python scripts/brand/vectorize.py <carpeta-con-los-jpg> <salida>
PW_DIR=<carpeta con node_modules/potrace> node scripts/brand/assemble.js <salida>
```

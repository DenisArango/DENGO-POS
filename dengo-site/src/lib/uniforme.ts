/** Uniform colours for the Nidu page: the visitor picks a pair and the sample app paints itself with it.
 *  Like Nidu's own buildSchoolTheme, text on the school colour is chosen for WCAG AA contrast. */
export interface Uniforme { id: string; nombre: string; principal: string; secundario: string }

export const UNIFORMES: Uniforme[] = [
  { id: 'marino', nombre: 'Azul marino y oro', principal: '#1d3a8a', secundario: '#f2b705' },
  { id: 'vino', nombre: 'Vino y gris', principal: '#7a1f2b', secundario: '#c9c3bd' },
  { id: 'verde', nombre: 'Verde y amarillo', principal: '#1e6b3a', secundario: '#f4c430' },
  { id: 'celeste', nombre: 'Celeste y azul', principal: '#1f6aa8', secundario: '#0f2c5c' },
  { id: 'rojo', nombre: 'Rojo y negro', principal: '#b3261e', secundario: '#1f1f1f' },
  { id: 'morado', nombre: 'Morado y blanco', principal: '#5b2a86', secundario: '#ece6f4' },
]

const canal = (c: number) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }

export function luminancia(hex: string): number {
  const h = hex.replace('#', '')
  const n = parseInt(h.length === 3 ? h.split('').map((x) => x + x).join('') : h, 16)
  return 0.2126 * canal((n >> 16) & 255) + 0.7152 * canal((n >> 8) & 255) + 0.0722 * canal(n & 255)
}

export function contraste(a: string, b: string): number {
  const [x, y] = [luminancia(a), luminancia(b)].sort((m, n) => n - m)
  return (x + 0.05) / (y + 0.05)
}

export const TINTA = '#141a2e'
/** White or ink, whichever reads better on the colour. */
export function textoSobre(fondo: string): string {
  return contraste(fondo, '#ffffff') >= contraste(fondo, TINTA) ? '#ffffff' : TINTA
}

/** The WhatsApp message to ask for Nidu, with the colours the visitor tried. */
export function mensajeNidu(u?: Uniforme): string {
  const base = 'Hola DENGO, quiero Nidu en mi colegio. Quisiera una demostración y estar entre los primeros.'
  return u ? `${base} Los colores de nuestro uniforme son ${u.nombre.toLowerCase()}.` : base
}

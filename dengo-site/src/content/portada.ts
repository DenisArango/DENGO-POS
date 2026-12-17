// Portada «La calle que se enciende»: cada local de la calle es un tipo de negocio.
// Los textos salen de site.ts (nada inventado); aquí solo se decide qué se muestra en cada local.
import { PARADAS, SOLUCIONES, type Lugar } from './site'

export interface Local {
  lugar: Lugar
  rotulo: string // lo que dice el rótulo pintado en la fachada
  etiqueta: string // nombre corto bajo la fachada
  ancho: number // proporción de la fachada en la cuadra
  nombre: string
  problemas: string[]
  frase: string
  soluciones: { slug: string; nombre: string; resumen: string; estado: string }[]
  captura: { src: string; chica: string; alt: string } | null
  verMas: string
}

const CAPTURA: Partial<Record<Lugar, Local['captura']>> = {
  tienda: { src: '/capturas/venta.webp', chica: '/capturas/venta-560.webp', alt: 'Pantalla de venta del punto de venta DENGO con cinco productos en el carrito y el total en quetzales' },
  oficina: { src: '/capturas/fel.webp', chica: '/capturas/fel-560.webp', alt: 'Factura electrónica certificada ante la SAT, con su número de autorización' },
  restaurante: { src: '/capturas/web.webp', chica: '/capturas/web-560.webp', alt: 'Panel de la página web: cupones obtenidos, canjeados en tienda y ventas con cupón' },
  farmacia: { src: '/capturas/ia.webp', chica: '/capturas/ia-560.webp', alt: 'Analista con IA respondiendo con una gráfica del margen de ganancia por categoría' },
}

const FACHADA: Record<Lugar, { rotulo: string; etiqueta: string; ancho: number }> = {
  tienda: { rotulo: 'TIENDA', etiqueta: 'Tienda', ancho: 1 },
  oficina: { rotulo: 'OFICINA', etiqueta: 'Oficina', ancho: 0.86 },
  restaurante: { rotulo: 'COMEDOR', etiqueta: 'Comedor', ancho: 1.04 },
  colegio: { rotulo: 'COLEGIO', etiqueta: 'Colegio', ancho: 1.22 },
  farmacia: { rotulo: 'FARMACIA', etiqueta: 'Farmacia', ancho: 0.98 },
}

// solutions that have their own page today
export const PAGINAS: Record<string, string> = {
  'punto-de-venta': '/soluciones/punto-de-venta',
  'facturacion-fel': '/soluciones/facturacion-fel',
  restaurantes: '/soluciones/restaurantes',
  colegios: '/soluciones/colegios',
}

export const LOCALES: Local[] = PARADAS.map((p) => {
  const soluciones = p.enlaces.map((slug) => {
    const s = SOLUCIONES.find((x) => x.slug === slug)!
    return { slug, nombre: s.nombre, resumen: s.resumen, estado: s.estado }
  })
  return {
    lugar: p.lugar,
    ...FACHADA[p.lugar],
    nombre: p.nombre,
    problemas: p.problemas,
    frase: p.frase,
    soluciones,
    captura: CAPTURA[p.lugar] ?? null,
    // a solution with its own page links there; the rest open their row in the list
    verMas: PAGINAS[soluciones[0].slug] ?? `#sol-${soluciones[0].slug}`,
  }
})

// the product screenshot shown for each solution in the list (only real screens; none for what is still being built)
export const CAPTURA_SOLUCION: Record<string, string> = {
  'punto-de-venta': '/capturas/venta',
  'facturacion-fel': '/capturas/fel',
  'paginas-web': '/capturas/web',
  'a-la-medida': '/capturas/ia',
  restaurantes: '/capturas/mise/cocina',
}

// what the quote composer suggests for each kind of business
export const NEGOCIOS: { id: string; nombre: string; solucion: string; problemas: string[] }[] = [
  ...PARADAS.map((p) => ({
    id: p.lugar,
    nombre: { tienda: 'una tienda', oficina: 'una oficina', restaurante: 'un restaurante', colegio: 'un colegio', farmacia: 'una farmacia' }[p.lugar],
    solucion: p.enlaces[0],
    problemas: p.problemas,
  })),
  { id: 'otro', nombre: 'otro negocio', solucion: 'otro', problemas: [] },
]

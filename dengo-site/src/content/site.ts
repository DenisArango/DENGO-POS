// Todo el texto del sitio vive aquí. Regla: nada inventado — ni clientes, ni cifras,
// ni cuántos somos, ni funciones que DENGO no tenga hoy (ver docs/superpowers/specs/2026-11-26-dengo-site-design.md).

export type Lugar = 'tienda' | 'oficina' | 'restaurante' | 'colegio' | 'farmacia'

export interface Solucion {
  slug: string
  nombre: string
  estado: 'disponible' | 'en-desarrollo'
  lugar: Lugar | null
  problemas: string[]
  resumen: string
  funciones: string[]
}

export interface Parada {
  lugar: Lugar
  nombre: string
  problemas: string[]
  enciende: string
  frase: string
  enlaces: string[]
}

export const SITE = {
  nombre: 'DENGO',
  lema: 'Software a la medida de tu negocio',
  quienesSomos:
    'DENGO es un estudio guatemalteco de software. Nacimos a inicios de 2026 con un problema real y cada proyecto empieza igual: sentarnos a entender cómo trabaja un negocio y qué le está costando tiempo o dinero. Después construimos la herramienta exacta para eso: un punto de venta, un sistema de facturación, una plataforma de pedidos, una página web o algo que todavía no existe.',
  mision:
    'Que cualquier negocio guatemalteco, del tamaño que sea, tenga tecnología a la medida que antes solo tenían las grandes cadenas, y que la entienda desde el primer día.',
  vision:
    'Ser la casa de software de los comercios de Guatemala: la que está detrás de miles de ventas diarias sin que nadie lo note, porque todo simplemente funciona.',
  promesa: 'No te vendemos un programa: construimos el tuyo y lo hacemos funcionar en tu mostrador.',
  contacto: {
    email: 'arangosierrad@gmail.com',
    whatsapp: '50255683004',
    whatsappLabel: '5568 3004',
  },
  clientes: [{ nombre: 'Variedades Dayana', logo: '/clientes/variedades-dayana.svg' }],
} as const

export const SOLUCIONES: Solucion[] = [
  {
    slug: 'punto-de-venta', nombre: 'Punto de venta', estado: 'disponible', lugar: 'tienda',
    problemas: ['No sé cuánto vendí hoy', 'Mi inventario nunca cuadra'],
    resumen: 'Ventas, caja, inventario y reportes en un solo lugar, para una tienda o para varias sucursales.',
    funciones: ['Ventas y cierre de caja', 'Inventario por sucursal', 'Varias sucursales', 'Sigue vendiendo sin internet', 'Reportes', 'Cotizaciones', 'Crédito a clientes'],
  },
  {
    slug: 'facturacion-fel', nombre: 'Facturación FEL', estado: 'disponible', lugar: 'oficina',
    problemas: ['Facturo a mano', 'Se me vencen las facturas en contingencia'],
    resumen: 'Factura electrónica certificada ante la SAT desde el mismo punto de venta.',
    funciones: ['Factura electrónica certificada con Digifact', 'Contingencia según las reglas de la SAT', 'PDF de la factura con tu marca', 'Facturar desde el punto de venta'],
  },
  {
    slug: 'paginas-web', nombre: 'Páginas web', estado: 'disponible', lugar: 'restaurante',
    problemas: ['Nadie se entera de mis promociones'],
    resumen: 'Tu página con tu marca, tus promociones al día y cupones que se canjean en caja.',
    funciones: ['Página con tu marca', 'Promociones y ofertas', 'Cupones con código QR', 'Botón «Ingresar» a tu sistema'],
  },
  {
    slug: 'portales-de-pedidos', nombre: 'Portales de pedidos', estado: 'disponible', lugar: 'tienda',
    problemas: ['Las listas escolares me llegan en fotos por WhatsApp'],
    resumen: 'Un portal con tu marca donde tus clientes arman sus pedidos y tú los recibes en orden.',
    funciones: ['Portal con tu marca para tus clientes', 'Pedidos de listas escolares de maestros', 'Seguimiento de cada pedido'],
  },
  {
    slug: 'restaurantes', nombre: 'Restaurantes', estado: 'disponible', lugar: 'restaurante',
    problemas: ['Las comandas se pierden entre la sala y la cocina', 'Las cuentas de las mesas no me cuadran'],
    resumen: 'Mise, nuestro sistema para restaurantes: el mesero pide desde su celular, la cocina lo ve en pantalla, la caja cobra y factura, y el servicio sigue aunque se vaya el internet.',
    funciones: ['Pedidos desde el celular del mesero', 'Cocina en pantalla con tiempos y comanda impresa', 'Cuentas divididas, propina y corte de caja', 'Sigue funcionando sin internet', 'Recetas y costo de cada platillo', 'Reportes y asistente con IA', 'Factura electrónica FEL', 'Usuarios ilimitados'],
  },
  {
    slug: 'colegios', nombre: 'Gestión de colegios', estado: 'en-desarrollo', lugar: 'colegio',
    problemas: ['No sé cómo va mi hijo', 'Las tareas se pierden en cuadernos'],
    resumen: 'Nidu, nuestra plataforma para colegios: lista, tareas, notas, permisos y estado de cuenta, con el nombre, el logo y los colores de tu colegio. Próximamente: ¿quieres ser de los primeros?',
    funciones: ['Asistencia desde el celular, aun sin señal', 'Tareas con entrega en foto', 'Notas por unidad y boleta', 'Familias informadas en su celular', 'Asistente de WhatsApp para papás (más adelante)'],
  },
  {
    slug: 'a-la-medida', nombre: 'Sistemas a la medida e IA', estado: 'disponible', lugar: 'farmacia',
    problemas: ['No sé qué productos me dejan ganancia', 'Mis reportes son un Excel eterno'],
    resumen: '¿No está tu problema? Lo construimos: sistemas a la medida y un analista con IA que responde sobre tus datos.',
    funciones: ['Analista de datos con IA', 'Paneles y sistemas a la medida'],
  },
]

export const PARADAS: Parada[] = [
  {
    lugar: 'tienda', nombre: 'La tienda',
    problemas: ['No sé cuánto vendí hoy', 'Mi inventario nunca cuadra', 'Las listas escolares me llegan en fotos por WhatsApp'],
    enciende: 'la caja del punto de venta',
    frase: 'Cada venta cuenta, y ahora sabes cuánto.',
    enlaces: ['punto-de-venta', 'portales-de-pedidos'],
  },
  {
    lugar: 'oficina', nombre: 'La oficina',
    problemas: ['Facturo a mano', 'Se me vencen las facturas en contingencia'],
    enciende: 'la factura certificada',
    frase: 'La factura sale certificada antes de que el cliente guarde la billetera.',
    enlaces: ['facturacion-fel'],
  },
  {
    lugar: 'restaurante', nombre: 'El restaurante',
    problemas: ['Las comandas se pierden entre la sala y la cocina', 'Nadie se entera de mis promociones'],
    enciende: 'los pedidos en orden y su página de promociones',
    frase: 'Ninguna comanda se pierde entre la sala y la cocina.',
    enlaces: ['restaurantes', 'paginas-web'],
  },
  {
    lugar: 'colegio', nombre: 'El colegio',
    problemas: ['No sé cómo va mi hijo', 'Las tareas se pierden en cuadernos'],
    enciende: 'las notas, las tareas y el chat de los papás',
    frase: 'Los papás saben cómo van sus hijos, sin esperar la reunión.',
    enlaces: ['colegios'],
  },
  {
    lugar: 'farmacia', nombre: 'La farmacia',
    problemas: ['No sé qué productos me dejan ganancia', 'Mis reportes son un Excel eterno'],
    enciende: 'el analista con IA respondiendo',
    frase: 'Preguntas en español; tus datos responden.',
    enlaces: ['a-la-medida'],
  },
]

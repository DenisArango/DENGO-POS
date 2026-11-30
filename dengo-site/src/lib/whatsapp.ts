import { SITE } from '../content/site'

/** wa.me link to DENGO's WhatsApp, with an optional pre-filled message. */
export function whatsappUrl(mensaje?: string): string {
  const base = `https://wa.me/${SITE.contacto.whatsapp}`
  return mensaje ? `${base}?text=${encodeURIComponent(mensaje)}` : base
}

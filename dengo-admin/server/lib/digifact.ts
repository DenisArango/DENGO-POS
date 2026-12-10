// Checks a Digifact user from the panel: log in as GT.<NIT 12 digits>.<user> and
// look the NIT up in the SAT (free). Nothing is certified.
// Same endpoints as dengo-backend/src/lib/fel/providers/digifact.ts.

const URLS = {
  test: 'https://testnucgt.digifact.com/api',
  production: 'https://nucgt.digifact.com/gt.com.apinuc/api',
} as const

/** "AP1,AP2,AP_CASADA,NOM1,NOM2" (the RTU) → "AP1 AP2, NOM1 NOM2", as the backend's sat-rules.ts. */
export function satPersonName(name: string): string {
  const parts = name.split(',')
  if (parts.length !== 5) return name
  const join = (xs: string[]) => xs.map(s => s.trim()).filter(Boolean).join(' ')
  const surnames = join(parts.slice(0, 3)), names = join(parts.slice(3))
  return surnames && names ? `${surnames}, ${names}` : surnames || names
}

export async function checkDigifact(env: 'test' | 'production', nit: string, user: string, password: string): Promise<{ ok: true; name: string | null } | { ok: false; error: string }> {
  const base = URLS[env]
  const taxId = nit.padStart(12, '0')
  const call = async (path: string, init: RequestInit) => {
    const r = await fetch(`${base}${path}`, { ...init, signal: AbortSignal.timeout(20_000) })
    const text = await r.text()
    let json: any = null
    try { json = JSON.parse(text) } catch { /* not JSON */ }
    return { status: r.status, json, text }
  }
  try {
    const login = await call('/login/get_token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ Username: `GT.${taxId}.${user}`, Password: password }),
    })
    const token = login.json?.Token ?? login.json?.token
    if (!token) {
      const why = login.json?.response ?? login.json?.message ?? login.text.slice(0, 200)
      return { ok: false, error: `Digifact ${env === 'test' ? 'pruebas' : 'producción'} rechazó el usuario: ${why}` }
    }
    const q = new URLSearchParams({ COUNTRY: 'GT', TAXID: taxId, DATA1: 'SHARED_GETINFONITcom', DATA2: `NIT|${nit}`, USERNAME: user })
    const look = await call(`/Shared?${q}`, { headers: { Authorization: token, Accept: 'application/json' } })
    const first = Array.isArray(look.json?.RESPONSE) ? look.json.RESPONSE[0] : null
    return { ok: true, name: first?.NOMBRE ? satPersonName(String(first.NOMBRE)) : null }
  } catch (e: any) {
    return { ok: false, error: `No se pudo conectar con Digifact: ${e?.name === 'TimeoutError' ? 'no respondió en 20 s' : e?.message ?? e}` }
  }
}

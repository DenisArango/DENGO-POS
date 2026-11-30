export type Tier = 'alto' | 'medio' | 'minimo'
export type Orientation = 'horizontal' | 'vertical'

export interface Signals {
  gpuTier: 0 | 1 | 2 | 3
  saveData: boolean
  reducedMotion: boolean
  width: number
  portrait: boolean
}

/** Which version of the scenes this device gets (see the spec: alto / medio / mínimo). */
export function chooseTier(s: Signals): { tier: Tier; orientation: Orientation } {
  const orientation: Orientation = s.portrait ? 'vertical' : 'horizontal'
  if (s.reducedMotion || s.saveData) return { tier: 'minimo', orientation }
  if (!s.portrait && s.gpuTier >= 2 && s.width >= 1024) return { tier: 'alto', orientation }
  return { tier: 'medio', orientation }
}

/** Reads the signals in the browser. GPU benchmark data comes from detect-gpu (falls back to «modest»). */
export async function readSignals(): Promise<Signals> {
  const nav = navigator as Navigator & { connection?: { saveData?: boolean } }
  let gpuTier: Signals['gpuTier'] = 1
  try {
    const { getGPUTier } = await import('detect-gpu')
    gpuTier = (await getGPUTier()).tier as Signals['gpuTier']
  } catch { /* offline benchmarks or blocked WebGL: stay modest */ }
  return {
    gpuTier,
    saveData: !!nav.connection?.saveData,
    reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
    width: innerWidth,
    portrait: innerHeight > innerWidth,
  }
}

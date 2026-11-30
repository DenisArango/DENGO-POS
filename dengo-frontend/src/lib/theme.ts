import { useSyncExternalStore } from 'react'

// Brand colour for the POS (Configuración → Apariencia).
//
// Tailwind's `primary` reads --primary-* CSS variables (index.css holds the
// brand-blue defaults). Choosing another colour derives a full 50–950 scale
// from it and writes the variables on <html>; the default removes them again.
// The choice is kept on this device (localStorage), applied before first paint
// from main.tsx.

export const DEFAULT_PRIMARY = '#2563EB'
const STORAGE_KEY = 'dengo-primary-color'
const SHADES = ['50', '100', '200', '300', '400', '500', '600', '700', '800', '900', '950'] as const

// The chosen colour is the 600 (buttons, active states); lighter shades mix
// toward white, darker toward black.
const LIGHTEN: Record<string, number> = { '50': 0.94, '100': 0.87, '200': 0.74, '300': 0.56, '400': 0.34, '500': 0.15 }
const DARKEN: Record<string, number> = { '700': 0.18, '800': 0.34, '900': 0.48, '950': 0.64 }

function hexToRgb(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return null
  const n = parseInt(m[1]!, 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

const mix = (c: [number, number, number], to: number, amount: number) =>
  c.map(v => Math.round(v + (to - v) * amount)).join(' ')

// Dark theme: the pale shades (selected rows, soft badges) become a tint of the
// colour over the dark card, as in tailwind.theme.js.
const DARK_CARD: [number, number, number] = [22, 30, 42]
const TINT: Record<string, number> = { '50': 0.12, '100': 0.18, '200': 0.28, '300': 0.42 }
const over = (c: number[], base: number[], amount: number) =>
  c.map((v, i) => Math.round(v * amount + base[i]! * (1 - amount))).join(' ')

export function applyPrimaryColor(hex?: string | null) {
  const root = document.documentElement
  const rgb = hex ? hexToRgb(hex) : null
  if (!rgb || hex!.toUpperCase() === DEFAULT_PRIMARY) {
    SHADES.forEach(s => root.style.removeProperty(`--primary-${s}`))
    Object.keys(TINT).forEach(s => root.style.removeProperty(`--primary-dk-${s}`))
    return
  }
  const scale: Record<string, string> = {}
  for (const s of SHADES) {
    scale[s] = s === '600' ? rgb.join(' ')
      : LIGHTEN[s] !== undefined ? mix(rgb, 255, LIGHTEN[s]!)
      : mix(rgb, 0, DARKEN[s]!)
    root.style.setProperty(`--primary-${s}`, scale[s]!)
  }
  const base = scale['500']!.split(' ').map(Number)
  for (const [s, amount] of Object.entries(TINT)) root.style.setProperty(`--primary-dk-${s}`, over(base, DARK_CARD, amount))
}

export function getSavedPrimaryColor(): string {
  try { return localStorage.getItem(STORAGE_KEY) || DEFAULT_PRIMARY } catch { return DEFAULT_PRIMARY }
}

export function savePrimaryColor(hex: string) {
  try {
    if (hex.toUpperCase() === DEFAULT_PRIMARY) localStorage.removeItem(STORAGE_KEY)
    else localStorage.setItem(STORAGE_KEY, hex)
  } catch { /* storage blocked: the colour still applies for this session */ }
  applyPrimaryColor(hex)
}

// ── Light / dark theme (Configuración → Apariencia), also kept on this device.
export type ThemeMode = 'light' | 'dark' | 'auto'
const THEME_KEY = 'dengo-theme'
const darkQuery = typeof window !== 'undefined' ? window.matchMedia('(prefers-color-scheme: dark)') : null

export function getSavedTheme(): ThemeMode {
  try {
    const v = localStorage.getItem(THEME_KEY)
    return v === 'dark' || v === 'auto' ? v : 'light'
  } catch { return 'light' }
}

let current: ThemeMode = 'light'
const listeners = new Set<() => void>()
function paint() {
  const dark = current === 'dark' || (current === 'auto' && !!darkQuery?.matches)
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  listeners.forEach(fn => fn())
}

// For components that draw their own colours (the toasts): the theme on screen now.
export function useResolvedTheme(): 'light' | 'dark' {
  return useSyncExternalStore(
    fn => { listeners.add(fn); return () => { listeners.delete(fn) } },
    () => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'),
  )
}
darkQuery?.addEventListener('change', () => { if (current === 'auto') paint() })

export function applyTheme(mode: ThemeMode) {
  current = mode
  paint()
}

export function saveTheme(mode: ThemeMode) {
  try {
    if (mode === 'light') localStorage.removeItem(THEME_KEY)
    else localStorage.setItem(THEME_KEY, mode)
  } catch { /* storage blocked: applies for this session only */ }
  applyTheme(mode)
}

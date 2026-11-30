// Light and dark themes without touching the ~4,000 colour classes in src/.
//
// Every colour class reads a CSS variable. The light values are Tailwind's own,
// so the light theme looks exactly as before; `html[data-theme='dark']` swaps them
// (lib/theme.ts sets the attribute).
//
// A shade can't be one colour for both a solid button and a word of text on a
// dark card (#2563EB is a fine button with white text but unreadable as text),
// so there are two sets of variables:
//   --c-*  backgrounds, borders, rings, gradients, fills: solid shades (400+)
//          keep their colour, the pale ones (50–300) become a tint of the colour
//          over the dark card
//   --t-*  text: dark shades (500+) turn light, pale ones (50–400) stay as they
//          are because they already sit on dark or coloured backgrounds
import tw from 'tailwindcss/colors'

export const SHADES = ['50', '100', '200', '300', '400', '500', '600', '700', '800', '900', '950']
const PALE = ['50', '100', '200', '300']

// colours in use in src/ (`secondary` is violet under another name)
const CHROMA = ['red', 'orange', 'amber', 'yellow', 'lime', 'green', 'emerald', 'teal', 'cyan', 'sky', 'blue', 'indigo', 'violet', 'purple', 'fuchsia', 'pink', 'rose']
const ALIAS = { secondary: 'violet', slate: 'gray', zinc: 'gray', neutral: 'gray', stone: 'gray' }

// dark surfaces
export const DARK = { fondo: '#0E141D', tarjeta: '#161E2A' }

// the neutral scale, picked by hand: as a surface/border, and as text
const GRAY_DARK_SURFACE = {
  50: '#1A2330', 100: '#212B39', 200: '#2A3545', 300: '#374355', 400: '#4A5668', 500: '#6B7889',
  600: '#4F5B6D', 700: '#3E4A5C', 800: '#334052', 900: '#2A3646',
  950: '#020406', // overlays behind modals (bg-gray-950/40) darken the screen
}
const GRAY_DARK_TEXT = {
  300: '#5F6B7C', 400: '#8A96A6', 500: '#A9B3C0', 600: '#C2CAD5', 700: '#D9DFE7', 800: '#E9EDF2', 900: '#F5F7FA', 950: '#FFFFFF',
}

const rgb = (hex) => {
  const n = parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
export const triplet = (hex) => rgb(hex).join(' ')
// `amount` of colour a over colour b
export const mix = (a, b, amount) => {
  const x = rgb(a), y = rgb(b)
  return x.map((v, i) => Math.round(v * amount + y[i] * (1 - amount))).join(' ')
}
export const TINT = { 50: 0.12, 100: 0.18, 200: 0.28, 300: 0.42 }
// text in the dark theme uses the shade this much lighter
export const TEXT_UP = { 500: '400', 600: '400', 700: '300', 800: '200', 900: '100', 950: '50' }

const scale = (prefix, name) =>
  Object.fromEntries(SHADES.map((s) => [s, `rgb(var(--${prefix}-${name}-${s}) / <alpha-value>)`]))

const names = [...CHROMA, 'gray', 'primary']
const surfaceColors = Object.fromEntries(names.map((n) => [n, scale('c', n)]))
const textColors = Object.fromEntries(names.map((n) => [n, scale('t', n)]))
for (const [alias, to] of Object.entries(ALIAS)) {
  surfaceColors[alias] = surfaceColors[to]
  textColors[alias] = textColors[to]
}
const surface = 'rgb(var(--surface) / <alpha-value>)'

export const themeColors = {
  colors: { ...surfaceColors, white: '#fff', black: '#000', transparent: 'transparent', current: 'currentColor', inherit: 'inherit' },
  textColor: (theme) => ({ ...theme('colors'), ...textColors, white: '#fff' }),
  // `white` as a surface is the card colour; as text it stays white
  backgroundColor: (theme) => ({ ...theme('colors'), white: surface }),
  borderColor: (theme) => ({ ...theme('colors'), DEFAULT: 'rgb(var(--c-gray-200) / <alpha-value>)', white: surface }),
  gradientColorStops: (theme) => ({ ...theme('colors'), white: surface }),
  ringOffsetColor: (theme) => ({ ...theme('colors'), white: surface }),
}

// CSS variables for both themes, emitted into the base layer
export function themeVariables() {
  const light = { '--surface': '255 255 255', '--sombra': '15 23 42' }
  const dark = { '--surface': triplet(DARK.tarjeta), '--sombra': '0 0 0', 'color-scheme': 'dark' }

  for (const n of [...CHROMA, 'gray']) {
    for (const s of SHADES) {
      const hex = tw[n][s]
      light[`--c-${n}-${s}`] = light[`--t-${n}-${s}`] = triplet(hex)
      if (n === 'gray') {
        dark[`--c-${n}-${s}`] = triplet(GRAY_DARK_SURFACE[s])
        if (GRAY_DARK_TEXT[s]) dark[`--t-${n}-${s}`] = triplet(GRAY_DARK_TEXT[s])
      } else {
        if (PALE.includes(s)) dark[`--c-${n}-${s}`] = mix(tw[n][500], DARK.tarjeta, TINT[s])
        if (TEXT_UP[s]) dark[`--t-${n}-${s}`] = triplet(tw[n][TEXT_UP[s]])
      }
    }
  }
  // primary follows the brand colour chosen in Apariencia (--primary-*, written
  // by lib/theme.ts together with its dark tints --primary-dk-*)
  for (const s of SHADES) {
    light[`--c-primary-${s}`] = light[`--t-primary-${s}`] = `var(--primary-${s})`
    if (PALE.includes(s)) dark[`--c-primary-${s}`] = `var(--primary-dk-${s})`
    if (TEXT_UP[s]) dark[`--t-primary-${s}`] = `var(--primary-${TEXT_UP[s]})`
  }
  // brand blue defaults (lib/theme.ts overrides them inline for another colour)
  const brand = {}
  for (const s of SHADES) brand[`--primary-${s}`] = triplet(tw.blue[s])
  for (const s of PALE) brand[`--primary-dk-${s}`] = mix(tw.blue[500], DARK.tarjeta, TINT[s])

  return {
    // `.tema-claro` puts a block back in the light theme (receipts, print previews)
    ':root': { ...brand, ...light },
    '.tema-claro': light,
    "@media screen": { "html[data-theme='dark']": dark, "html[data-theme='dark'] .tema-claro": { ...light, 'color-scheme': 'light' } },
  }
}

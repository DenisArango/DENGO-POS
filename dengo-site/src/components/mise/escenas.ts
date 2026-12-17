// The service day, driven by scroll. Every scene is readable without JavaScript: the markup shows the final
// state and every step as text. With motion allowed (and a wide enough screen for the pinned ones) the scene
// becomes «viva»: a tall track, a sticky frame, and the step on screen written to data-paso.
import type { gsap as GSAP } from 'gsap'
import type { ScrollTrigger as ST } from 'gsap/ScrollTrigger'

export function escenasFijas(gsap: typeof GSAP, ScrollTrigger: typeof ST) {
  const mm = gsap.matchMedia()
  mm.add('(min-width: 900px) and (prefers-reduced-motion: no-preference)', () => {
    const vivas: HTMLElement[] = []
    document.querySelectorAll<HTMLElement>('[data-escena]').forEach((sec) => {
      const pasos = Number(sec.dataset.pasos ?? 3)
      sec.classList.add('viva'); vivas.push(sec)
      sec.dataset.paso = '0'
      const pista = sec.querySelector<HTMLElement>('.pista')!
      const beats = sec.querySelectorAll<HTMLElement>('[data-beat]')
      const marcar = (n: number) => {
        if (sec.dataset.paso === String(n)) return
        sec.dataset.paso = String(n)
        for (let k = 1; k < pasos; k++) sec.classList.toggle(`ya-${k}`, n >= k)
        beats.forEach((b, i) => b.classList.toggle('activo', i === n))
      }
      marcar(0); beats[0]?.classList.add('activo')
      ScrollTrigger.create({
        trigger: pista, start: 'top top', end: 'bottom bottom',
        onUpdate: (st) => {
          sec.style.setProperty('--p', st.progress.toFixed(4))
          marcar(Math.min(pasos - 1, Math.floor(st.progress * pasos * 0.999)))
        },
      })
    })
    ScrollTrigger.refresh()
    return () => vivas.forEach((s) => { s.classList.remove('viva', 'ya-1', 'ya-2', 'ya-3', 'ya-4'); s.removeAttribute('data-paso'); s.style.removeProperty('--p') })
  })
}

/** Things that happen once, when they come into view: the recipe adds itself up, the invoice prints, the assistant answers. */
export function alVer() {
  const animar = !matchMedia('(prefers-reduced-motion: reduce)').matches
  const io = new IntersectionObserver((es) => {
    for (const e of es) {
      if (!e.isIntersecting) continue
      io.unobserve(e.target)
      const el = e.target as HTMLElement
      el.classList.add('visto')
      if (animar) el.querySelectorAll<HTMLElement>('[data-cuenta-a]').forEach(contar)
    }
  }, { rootMargin: '0px 0px -25% 0px' })
  document.querySelectorAll<HTMLElement>('[data-al-ver]').forEach((el) => {
    if (animar) el.classList.add('espera')
    io.observe(el)
  })
}

// counts a figure up from zero; the final text is already in the markup (no JS = final value)
function contar(el: HTMLElement) {
  const fin = Number(el.dataset.cuentaA)
  const decimales = Number(el.dataset.decimales ?? 2)
  const antes = el.dataset.antes ?? 'Q', despues = el.dataset.despues ?? ''
  const retraso = Number(el.dataset.retraso ?? 0)
  const dur = Number(el.dataset.duracion ?? 1400)
  const formato = (n: number) => `${antes}${n.toLocaleString('en-US', { minimumFractionDigits: decimales, maximumFractionDigits: decimales })}${despues}`
  el.textContent = formato(0)
  const inicio = performance.now() + retraso
  const paso = (ahora: number) => {
    const t = Math.min(1, Math.max(0, (ahora - inicio) / dur))
    el.textContent = formato(fin * (1 - Math.pow(1 - t, 4)))
    if (t < 1) requestAnimationFrame(paso)
  }
  requestAnimationFrame(paso)
}

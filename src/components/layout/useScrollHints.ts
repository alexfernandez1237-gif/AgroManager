import { useEffect } from 'react'

/** Lo que se puede deslizar de costado (tablas anchas, filas de botones). */
const SEL = '.overflow-x-auto'
const fits = (el: HTMLElement) => el.scrollLeft + el.clientWidth >= el.scrollWidth - 4

function mark(el: HTMLElement) {
  if (el.getAttribute('role') === 'tablist') return // las pestañas tienen su propio aviso
  const more = !fits(el)
  if (more !== el.hasAttribute('data-more')) el.toggleAttribute('data-more', more)
  // Si se desliza y no tiene nada enfocable adentro, que se pueda mover con el teclado.
  const scrolls = el.scrollWidth > el.clientWidth + 4
  const needsTab = scrolls && !el.querySelector('a[href], button, input, select, textarea, [tabindex]')
  if (needsTab && !el.hasAttribute('tabindex')) { el.tabIndex = 0; el.dataset.kbScroll = '' }
  else if (!needsTab && el.dataset.kbScroll !== undefined) { el.removeAttribute('tabindex'); delete el.dataset.kbScroll }
}

/**
 * Marca con data-more las zonas que tienen más contenido a la derecha (el CSS las esfuma en ese borde),
 * para que en el celular se note que se pueden deslizar. Se revisa al cargar, al cambiar la página o su
 * contenido, al cambiar el tamaño y al deslizar.
 */
export function useScrollHints() {
  useEffect(() => {
    let t = 0
    const scan = () => { window.clearTimeout(t); t = window.setTimeout(() => document.querySelectorAll<HTMLElement>(SEL).forEach(mark), 120) }
    const onScroll = (e: Event) => { const el = e.target; if (el instanceof HTMLElement && el.matches(SEL)) mark(el) }
    scan()
    const mo = new MutationObserver(scan)
    mo.observe(document.body, { childList: true, subtree: true })
    window.addEventListener('resize', scan)
    document.addEventListener('scroll', onScroll, true)
    return () => { window.clearTimeout(t); mo.disconnect(); window.removeEventListener('resize', scan); document.removeEventListener('scroll', onScroll, true) }
  }, [])
}

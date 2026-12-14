import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { shortenMoney } from '@/lib/format'

/**
 * Muestra un valor de indicador. Si es un importe en pesos que no entra en el ancho disponible
 * ("$ 51.939.200" en una tarjeta angosta del celular), lo muestra compacto ("$ 51,9 M") en lugar de cortarlo.
 */
export function FitValue({ value }: { value: ReactNode }) {
  const text = typeof value === 'string' ? value : undefined
  const short = text ? shortenMoney(text) : undefined
  const box = useRef<HTMLSpanElement>(null)
  const full = useRef<HTMLSpanElement>(null)
  const [compact, setCompact] = useState(false)

  useLayoutEffect(() => {
    const el = box.current, m = full.current
    if (!short || !el || !m) { setCompact(false); return }
    const check = () => setCompact(m.offsetWidth > el.clientWidth + 0.5)
    check()
    const ro = new ResizeObserver(check)
    ro.observe(el)
    return () => ro.disconnect()
  }, [short, text])

  if (!short) return <>{value}</>
  return (
    <span ref={box} className="relative block truncate" title={compact ? text : undefined}>
      {compact ? <><span aria-hidden>{short}</span><span className="sr-only">{text}</span></> : text}
      <span ref={full} aria-hidden className="absolute left-0 top-0 invisible whitespace-nowrap pointer-events-none">{text}</span>
    </span>
  )
}

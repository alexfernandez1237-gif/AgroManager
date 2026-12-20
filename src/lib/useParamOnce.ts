import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useStore } from '@/data/store'

/**
 * Lee un parámetro de la dirección (p. ej. `?pagar=id` que pone la Agenda o una notificación)
 * una sola vez al entrar, y lo saca de la dirección para que volver atrás o recargar no lo repita.
 */
export function useParamOnce(name: string): string | null {
  const [params, setParams] = useSearchParams()
  const { canWrite } = useStore()
  // Quien solo consulta (el dueño, el contador) no registra pagos: el enlace lo lleva a la pantalla, sin abrir el pago.
  const [value] = useState(() => (name === 'pagar' && !canWrite ? null : params.get(name)))
  useEffect(() => {
    if (!params.has(name)) return
    const next = new URLSearchParams(params)
    next.delete(name)
    setParams(next, { replace: true })
  }, [params, setParams, name])
  return value
}

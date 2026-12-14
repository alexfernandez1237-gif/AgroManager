import { useEffect } from 'react'
import { useToast } from '@/components/ui'

const CHECK_EVERY = 30 * 60 * 1000

/**
 * Avisa cuando se publicó una versión nueva mientras la app estaba abierta.
 * Revisa al volver a la pestaña y cada 30 minutos; cuando el service worker nuevo toma el control,
 * ofrece recargar (no recarga solo para no perder lo que se esté cargando en un formulario).
 */
export function UpdateWatcher() {
  const toast = useToast()
  useEffect(() => {
    if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
    const sw = navigator.serviceWorker
    const hadController = !!sw.controller
    let shown = false
    const check = () => { sw.getRegistration().then((r) => r?.update()).catch(() => {}) }
    const onVisible = () => { if (document.visibilityState === 'visible') check() }
    const onChange = () => {
      // La primera instalación también cambia el controlador: ahí no hay nada nuevo que avisar.
      if (!hadController || shown) return
      shown = true
      toast({ tone: 'info', title: 'Hay una versión nueva de AgroManager', description: 'Actualizá para ver las mejoras. Tus datos están guardados.', action: { label: 'Actualizar', run: () => location.reload() }, sticky: true })
    }
    sw.addEventListener('controllerchange', onChange)
    document.addEventListener('visibilitychange', onVisible)
    const timer = setInterval(check, CHECK_EVERY)
    return () => { sw.removeEventListener('controllerchange', onChange); document.removeEventListener('visibilitychange', onVisible); clearInterval(timer) }
  }, [toast])
  return null
}

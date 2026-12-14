import { Component, type ErrorInfo, type ReactNode } from 'react'
import { RefreshCw, TriangleAlert } from 'lucide-react'
import { Button, buttonClass } from '@/components/ui'

/** Error al descargar una parte de la app: casi siempre porque se publicó una versión nueva mientras estaba abierta. */
export const isChunkError = (e: unknown) =>
  e instanceof Error && /dynamically imported module|Importing a module script failed|Failed to fetch|ChunkLoadError|error loading dynamically/i.test(e.message)

/** Título y explicación cuando no se pudo descargar una parte de la app. */
export function chunkMessage() {
  return navigator.onLine
    ? { title: 'Hay una versión nueva de AgroManager', text: 'Recargá la página para usarla. Tus datos están guardados.' }
    : { title: 'Sin conexión', text: 'Esta parte de la app todavía no quedó guardada en el dispositivo. Conectate y recargá; tus datos están a salvo.' }
}

interface State { error: Error | null }

/**
 * Si una pantalla falla, muestra qué pasó y cómo seguir en lugar de dejar la app en blanco.
 * El resto (menú, datos guardados) sigue funcionando. Se reinicia al cambiar de pantalla (`key` en el padre).
 */
export class ErrorBoundary extends Component<{ children: ReactNode; fallback?: (error: Error, reset: () => void) => ReactNode }, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Error en la pantalla:', error, info.componentStack)
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children
    if (this.props.fallback) return this.props.fallback(error, () => this.setState({ error: null }))
    const chunk = isChunkError(error)
    const cm = chunkMessage()
    return (
      <div role="alert" className="max-w-md mx-auto text-center py-20 px-4 animate-fade-in">
        <div className="size-14 mx-auto rounded-full bg-warning-soft text-warning grid place-items-center mb-4">
          <TriangleAlert className="size-6" />
        </div>
        <h1 className="text-[22px] font-semibold text-ink">{chunk ? cm.title : 'Esta pantalla no se pudo mostrar'}</h1>
        <p className="text-[14px] text-muted mt-2">
          {chunk
            ? cm.text
            : 'Tus datos están guardados y el resto de la app funciona. Probá de nuevo; si vuelve a pasar, avisá con el texto de abajo.'}
        </p>
        <div className="flex items-center justify-center gap-2 mt-6">
          {chunk ? (
            <Button variant="primary" icon={<RefreshCw className="size-4" />} onClick={() => location.reload()}>Recargar</Button>
          ) : (
            <>
              <a href={import.meta.env.BASE_URL} className={buttonClass()}>Ir al inicio</a>
              <Button variant="primary" icon={<RefreshCw className="size-4" />} onClick={() => this.setState({ error: null })}>Probar de nuevo</Button>
            </>
          )}
        </div>
        {!chunk && <p className="mt-6 text-[12px] text-faint break-words font-mono">{error.message}</p>}
      </div>
    )
  }
}

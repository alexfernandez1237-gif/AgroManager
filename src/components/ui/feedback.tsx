import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react'
import { Modal } from './overlay'
import { Button } from './button'
import { cn } from '@/lib/utils'

type ToastTone = 'success' | 'error' | 'info' | 'warning'
interface Toast { id: number; tone: ToastTone; title: string; description?: string; action?: { label: string; run: () => void }; /** No se cierra solo. */ sticky?: boolean }

interface ConfirmOpts { title: string; description?: ReactNode; confirmLabel?: string; danger?: boolean; /** Solo informa: un único botón. */ notice?: boolean }

const ToastCtx = createContext<{ toast: (t: Omit<Toast, 'id'>) => void } | null>(null)
const ConfirmCtx = createContext<((o: ConfirmOpts) => Promise<boolean>) | null>(null)

export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const seq = useRef(0)
  const toast = useCallback((t: Omit<Toast, 'id'>) => {
    const id = ++seq.current
    // El mismo aviso repetido (p. ej. tocar dos veces "Siguiente" con datos faltantes) reemplaza al anterior.
    setToasts((xs) => [...xs.filter((x) => x.title !== t.title || x.tone !== t.tone).slice(-3), { ...t, id }])
    if (!t.sticky) setTimeout(() => setToasts((xs) => xs.filter((x) => x.id !== id)), t.action ? 8000 : t.tone === 'error' ? 6000 : 4000)
  }, [])

  const [confirmState, setConfirmState] = useState<(ConfirmOpts & { resolve: (v: boolean) => void }) | null>(null)
  const confirm = useCallback((o: ConfirmOpts) => new Promise<boolean>((resolve) => setConfirmState({ ...o, resolve })), [])
  const close = (v: boolean) => {
    confirmState?.resolve(v)
    setConfirmState(null)
  }

  const icons = {
    success: <CheckCircle2 className="size-4.5 text-positive animate-check" />,
    error: <XCircle className="size-4.5 text-negative" />,
    info: <Info className="size-4.5 text-info" />,
    warning: <AlertTriangle className="size-4.5 text-warning" />,
  }

  return (
    <ToastCtx.Provider value={{ toast }}>
      <ConfirmCtx.Provider value={confirm}>
        {children}
        {createPortal(
          // Arriba, debajo de la barra: abajo tapaban los botones de los formularios y la barra del celular.
          <div className="fixed z-[60] top-[calc(76px+env(safe-area-inset-top))] right-4 left-4 sm:left-auto flex flex-col gap-2 sm:w-[360px] pointer-events-none" aria-live="polite">
            {toasts.map((t) => (
              <div key={t.id} className="pointer-events-auto flex items-start gap-3 rounded-2xl border border-line bg-surface shadow-pop px-4 py-3 animate-fade-in">
                <div className="mt-px">{icons[t.tone]}</div>
                <div className="flex-1 min-w-0">
                  <div className="text-[13.5px] font-medium text-ink">{t.title}</div>
                  {t.description && <div className="text-[12.5px] text-muted mt-0.5">{t.description}</div>}
                </div>
                {t.action && (
                  <button onClick={() => { t.action!.run(); setToasts((xs) => xs.filter((x) => x.id !== t.id)) }} className="text-[12.5px] font-semibold text-brand-700 hover:underline cursor-pointer self-center">
                    {t.action.label}
                  </button>
                )}
                <button aria-label="Cerrar" onClick={() => setToasts((xs) => xs.filter((x) => x.id !== t.id))} className="text-faint hover:text-ink cursor-pointer">
                  <X className="size-4" />
                </button>
              </div>
            ))}
          </div>,
          document.body,
        )}
        <Modal
          open={!!confirmState}
          onClose={() => close(false)}
          size="sm"
          title={confirmState?.title}
          icon={confirmState?.danger ? <AlertTriangle className="size-4.5 text-negative" /> : <Info className="size-4.5" />}
          footer={
            <>
              {!confirmState?.notice && <Button onClick={() => close(false)}>Cancelar</Button>}
              <Button variant={confirmState?.danger ? 'danger' : 'primary'} onClick={() => close(true)} autoFocus>
                {confirmState?.confirmLabel ?? 'Confirmar'}
              </Button>
            </>
          }
        >
          <div className={cn('text-[13.5px] text-ink-2 leading-relaxed')}>{confirmState?.description}</div>
        </Modal>
      </ConfirmCtx.Provider>
    </ToastCtx.Provider>
  )
}

export function useToast() {
  const v = useContext(ToastCtx)
  if (!v) throw new Error('useToast fuera de provider')
  return v.toast
}
export function useConfirm() {
  const v = useContext(ConfirmCtx)
  if (!v) throw new Error('useConfirm fuera de provider')
  return v
}

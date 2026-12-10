import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { PeriodKey } from '@/data/selectors'
import type { HerdMoveKind, ID, MovementType } from '@/data/types'
import type { PriceGroupKey } from '@/lib/prices'
import { useStore } from '@/data/store'

export type Overlay =
  | { kind: 'movement'; id?: ID; type?: MovementType | 'transferencia' }
  | { kind: 'purchase'; id?: ID; supplierId?: ID }
  | { kind: 'sale'; id?: ID; clientId?: ID }
  | { kind: 'payment'; mode: 'pago' | 'cobro'; partyId?: ID; linkId?: ID; crewJobId?: ID; settlementId?: ID; onAccount?: boolean }
  | { kind: 'consignment'; id: ID }
  | { kind: 'client'; id?: ID }
  | { kind: 'supplier'; id?: ID }
  | { kind: 'view-movement'; id: ID }
  | { kind: 'view-purchase'; id: ID }
  | { kind: 'view-sale'; id: ID }
  | { kind: 'view-client'; id: ID }
  | { kind: 'view-supplier'; id: ID }
  | { kind: 'invoice'; saleId?: ID; creditFor?: ID }
  | { kind: 'view-invoice'; id: ID }
  | { kind: 'harvest'; lotId?: ID }
  | { kind: 'crewJob' }
  | { kind: 'packRun'; id?: ID }
  | { kind: 'view-packRun'; id: ID }
  | { kind: 'load'; id?: ID; saleIds?: ID[] }
  | { kind: 'view-load'; id: ID }
  | { kind: 'herd'; id?: ID; move?: HerdMoveKind }
  | { kind: 'price'; group?: PriceGroupKey }
  | { kind: 'doc'; doc: 'remito' | 'recibo' | 'estado-cliente' | 'estado-proveedor' | 'trazabilidad' | 'partida' | 'carga'; id: ID }

interface UIState {
  period: PeriodKey
  setPeriod: (p: PeriodKey) => void
  collapsed: boolean
  setCollapsed: (v: boolean) => void
  mobileNav: boolean
  setMobileNav: (v: boolean) => void
  overlays: Overlay[]
  open: (o: Overlay) => void
  close: () => void
  closeAll: () => void
  searchOpen: boolean
  setSearchOpen: (v: boolean) => void
  /** Vista simple (para el dueño): por defecto para usuarios de solo lectura; se puede cambiar en cada dispositivo. */
  simple: boolean
  setSimple: (v: boolean) => void
}

const Ctx = createContext<UIState | null>(null)

function usePersisted<T>(key: string, initial: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key)
      return raw ? (JSON.parse(raw) as T) : initial
    } catch {
      return initial
    }
  })
  const set = (x: T) => {
    setV(x)
    try { localStorage.setItem(key, JSON.stringify(x)) } catch { /* noop */ }
  }
  return [v, set]
}

export function UIProvider({ children }: { children: ReactNode }) {
  const [period, setPeriod] = usePersisted<PeriodKey>('agromanager:period', '30d')
  const [collapsed, setCollapsed] = usePersisted<boolean>('agromanager:sidebar-collapsed', false)
  const [mobileNav, setMobileNav] = useState(false)
  const [overlays, setOverlays] = useState<Overlay[]>([])
  const [searchOpen, setSearchOpen] = useState(false)
  const { canWrite } = useStore()
  const [view, setView] = usePersisted<'simple' | 'completa' | null>('agromanager:vista', null)
  const simple = view ? view === 'simple' : !canWrite
  const setSimple = useCallback((v: boolean) => setView(v ? 'simple' : 'completa'), [setView])

  const open = useCallback((o: Overlay) => setOverlays((xs) => [...xs, o]), [])
  const close = useCallback(() => setOverlays((xs) => xs.slice(0, -1)), [])
  const closeAll = useCallback(() => setOverlays([]), [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setSearchOpen(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const value = useMemo(
    () => ({ period, setPeriod, collapsed, setCollapsed, mobileNav, setMobileNav, overlays, open, close, closeAll, searchOpen, setSearchOpen, simple, setSimple }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [period, collapsed, mobileNav, overlays, open, close, closeAll, searchOpen, simple],
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useUI() {
  const v = useContext(Ctx)
  if (!v) throw new Error('useUI fuera de provider')
  return v
}

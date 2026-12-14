import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { ArrowRight, CornerDownLeft, Search } from 'lucide-react'
import { useUI, type Overlay } from './ui-state'
import { navFor } from './nav'
import { useStore } from '@/data/store'
import { productLabel, purchaseTotal, saleTotal } from '@/data/selectors'
import { date, money } from '@/lib/format'
import { formatMoney } from '@/lib/currency'
import { cn, matches } from '@/lib/utils'

interface Hit { id: string; group: string; title: string; sub: string; right?: string; action: () => void }

export function GlobalSearch() {
  const { searchOpen, setSearchOpen, open } = useUI()
  const { db, idx } = useStore()
  const navigate = useNavigate()
  const [q, setQ] = useState('')
  const [sel, setSel] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (searchOpen) {
      setQ('')
      setSel(0)
    }
  }, [searchOpen])

  const hits = useMemo<Hit[]>(() => {
    const go = (o: Overlay) => () => { setSearchOpen(false); open(o) }
    const out: Hit[] = []
    const pages = navFor(db.settings.businessRoles).flatMap((x) => x.items).filter((n) => matches(q, n.label)).slice(0, q ? 4 : 6)
    for (const n of pages) out.push({ id: `nav-${n.to}`, group: 'Ir a', title: n.label, sub: 'Módulo', action: () => { setSearchOpen(false); navigate(n.to) } })
    if (!q.trim()) {
      out.push({ id: 'qa-sale', group: 'Acciones', title: 'Nueva venta', sub: 'Registrar venta de mercadería', action: go({ kind: 'sale' }) })
      out.push({ id: 'qa-pur', group: 'Acciones', title: 'Nueva compra', sub: 'Registrar compra a proveedor', action: go({ kind: 'purchase' }) })
      out.push({ id: 'qa-mov', group: 'Acciones', title: 'Nuevo movimiento', sub: 'Ingreso o egreso de dinero', action: go({ kind: 'movement' }) })
      return out
    }
    for (const c of db.clients.filter((c) => matches(q, c.name, c.cuit, c.city, c.type)).slice(0, 5)) out.push({ id: c.id, group: 'Clientes', title: c.name, sub: `${c.type} · ${c.city}`, action: go({ kind: 'view-client', id: c.id }) })
    for (const s of db.suppliers.filter((c) => matches(q, c.name, c.cuit, c.city, c.type)).slice(0, 5)) out.push({ id: s.id, group: 'Proveedores', title: s.name, sub: `${s.type} · ${s.city}`, action: go({ kind: 'view-supplier', id: s.id }) })
    for (const s of db.sales.filter((s) => matches(q, s.number, idx.byId.client.get(s.clientId)?.name, productLabel(idx.byId.product.get(s.productId)))).slice(-6).reverse())
      out.push({ id: s.id, group: 'Ventas', title: `${s.number} · ${idx.byId.client.get(s.clientId)?.name}`, sub: `${date(s.date)} · ${productLabel(idx.byId.product.get(s.productId))}`, right: money(saleTotal(s)), action: go({ kind: 'view-sale', id: s.id }) })
    for (const p of db.purchases.filter((p) => matches(q, p.number, idx.byId.supplier.get(p.supplierId)?.name, productLabel(idx.byId.product.get(p.productId)))).slice(-6).reverse())
      out.push({ id: p.id, group: 'Compras', title: `${p.number} · ${idx.byId.supplier.get(p.supplierId)?.name}`, sub: `${date(p.date)} · ${productLabel(idx.byId.product.get(p.productId))}`, right: money(purchaseTotal(p)), action: go({ kind: 'view-purchase', id: p.id }) })
    for (const m of db.movements.filter((m) => matches(q, m.number, m.description, m.receipt)).slice(-6).reverse())
      out.push({ id: m.id, group: 'Movimientos', title: m.description, sub: `${m.number} · ${date(m.date)}`, right: `${m.type === 'ingreso' ? '+' : '−'} ${formatMoney(m.amount, m.currency)}`, action: go({ kind: 'view-movement', id: m.id }) })
    return out
  }, [q, db, idx, navigate, open, setSearchOpen])

  useEffect(() => setSel(0), [q])

  if (!searchOpen) return null
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(hits.length - 1, s + 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(0, s - 1)) }
    else if (e.key === 'Enter') { hits[sel]?.action() }
    else if (e.key === 'Escape') setSearchOpen(false)
  }
  let lastGroup = ''
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-start justify-center p-3 sm:pt-[12vh]">
      <div className="absolute inset-0 bg-[#161a2e]/35 backdrop-blur-[3px] animate-fade-in" onClick={() => setSearchOpen(false)} />
      <div role="dialog" aria-modal="true" aria-label="Buscar" className="relative w-full max-w-xl bg-surface rounded-2xl shadow-modal border border-line animate-pop-in overflow-hidden" onKeyDown={onKey}>
        <div className="flex items-center gap-3 px-4 h-13 border-b border-line">
          <Search aria-hidden className="size-4.5 text-muted" />
          <input ref={inputRef} autoFocus value={q} aria-label="Buscar en AgroManager" role="combobox" aria-expanded={hits.length > 0} aria-controls="busqueda-resultados" aria-autocomplete="list" aria-activedescendant={hits[sel] ? `busqueda-${sel}` : undefined} onChange={(e) => setQ(e.target.value)} placeholder="Buscar en AgroManager…" className="flex-1 h-12 bg-transparent outline-none text-[14.5px] placeholder:text-faint" />
          <kbd aria-hidden className="text-[11px] text-muted border border-line rounded-md px-1.5 py-0.5">Esc</kbd>
        </div>
        <div id="busqueda-resultados" role="listbox" aria-label="Resultados" className="max-h-[60vh] overflow-y-auto scrollbar-thin py-2">
          {hits.length === 0 && <div role="status" className="px-4 py-10 text-center text-[13px] text-muted">Sin resultados para “{q}”.</div>}
          {hits.map((h, i) => {
            const header = h.group !== lastGroup
            lastGroup = h.group
            return (
              <div key={h.id + i} role="presentation">
                {header && <div role="presentation" className="px-4 pt-2.5 pb-1 text-[12.5px] font-medium text-muted">{h.group}</div>}
                <button
                  id={`busqueda-${i}`}
                  role="option"
                  aria-selected={sel === i}
                  tabIndex={-1}
                  onMouseEnter={() => setSel(i)}
                  onClick={h.action}
                  className={cn('w-[calc(100%-16px)] mx-2 flex items-center gap-3 rounded-xl px-2.5 py-2 text-left cursor-pointer', sel === i ? 'bg-brand-50' : '')}
                >
                  <div className="flex-1 min-w-0">
                    <div className="text-[13.5px] text-ink truncate">{h.title}</div>
                    <div className="text-[12px] text-muted truncate">{h.sub}</div>
                  </div>
                  {h.right && <span className="text-[12.5px] tabular text-ink-2">{h.right}</span>}
                  {sel === i ? <CornerDownLeft aria-hidden className="size-3.5 text-muted" /> : <ArrowRight aria-hidden className="size-3.5 text-transparent" />}
                </button>
              </div>
            )
          })}
        </div>
      </div>
    </div>,
    document.body,
  )
}

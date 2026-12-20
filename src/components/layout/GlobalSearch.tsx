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
import { herdBalance, herdTotal } from '@/lib/herd'
import { contractorBalance } from '@/lib/fieldwork'
import { cn, matches } from '@/lib/utils'

interface Hit { id: string; group: string; title: string; sub: string; right?: string; action: () => void }

export function GlobalSearch() {
  const { searchOpen, setSearchOpen, open } = useUI()
  const { db, idx, can } = useStore()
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
      // Sólo las acciones que el usuario puede hacer (el encargado no vende; el dueño sólo consulta).
      if (can('sales')) out.push({ id: 'qa-sale', group: 'Acciones', title: 'Nueva venta', sub: 'Registrar venta de mercadería', action: go({ kind: 'sale' }) })
      if (can('purchases')) out.push({ id: 'qa-pur', group: 'Acciones', title: 'Nueva compra', sub: 'Registrar compra a proveedor', action: go({ kind: 'purchase' }) })
      if (can('movements')) out.push({ id: 'qa-mov', group: 'Acciones', title: 'Nuevo movimiento', sub: 'Ingreso o egreso de dinero', action: go({ kind: 'movement' }) })
      return out
    }
    for (const c of db.clients.filter((c) => matches(q, c.name, c.cuit, c.city, c.type)).slice(0, 5)) out.push({ id: c.id, group: 'Clientes', title: c.name, sub: `${c.type} · ${c.city}`, action: go({ kind: 'view-client', id: c.id }) })
    for (const s of db.suppliers.filter((c) => matches(q, c.name, c.cuit, c.city, c.type)).slice(0, 5)) out.push({ id: s.id, group: 'Proveedores', title: s.name, sub: `${s.type} · ${s.city}`, action: go({ kind: 'view-supplier', id: s.id }) })
    for (const s of db.sales.filter((s) => matches(q, s.number, idx.byId.client.get(s.clientId)?.name, productLabel(idx.byId.product.get(s.productId)))).slice(-6).reverse())
      out.push({ id: s.id, group: 'Ventas', title: `${s.number} · ${idx.byId.client.get(s.clientId)?.name}`, sub: `${date(s.date)} · ${productLabel(idx.byId.product.get(s.productId))}`, right: money(saleTotal(s)), action: go({ kind: 'view-sale', id: s.id }) })
    for (const p of db.purchases.filter((p) => matches(q, p.number, idx.byId.supplier.get(p.supplierId)?.name, productLabel(idx.byId.product.get(p.productId)))).slice(-6).reverse())
      out.push({ id: p.id, group: 'Compras', title: `${p.number} · ${idx.byId.supplier.get(p.supplierId)?.name}`, sub: `${date(p.date)} · ${productLabel(idx.byId.product.get(p.productId))}`, right: money(purchaseTotal(p)), action: go({ kind: 'view-purchase', id: p.id }) })
    const to = (path: string) => () => { setSearchOpen(false); navigate(path) }
    const pat = (x?: string) => (x ?? '').replace(/\s+/g, '')
    for (const l of db.loads.filter((l) => matches(q, l.number, l.truck, pat(l.truck), l.trailer, pat(l.trailer), l.driver, l.destination, l.carrier, idx.byId.supplier.get(l.carrierId ?? '')?.name)).slice(-5).reverse())
      out.push({ id: l.id, group: 'Cargas', title: `${l.number} · ${l.destination}`, sub: `${date(l.date)} · ${l.truck}${l.driver ? ` · ${l.driver}` : ''}`, right: `${Math.round(l.kg).toLocaleString('es-AR')} kg`, action: go({ kind: 'view-load', id: l.id }) })
    const chqParty = (c: (typeof db.cheques)[number]) => (c.partyId ? idx.byId.client.get(c.partyId)?.name ?? idx.byId.supplier.get(c.partyId)?.name : undefined) ?? c.drawer
    for (const c of db.cheques.filter((c) => matches(q, c.number, c.drawer, chqParty(c), c.bank)).slice(-5).reverse())
      out.push({ id: c.id, group: 'Cheques', title: `${c.kind} N° ${c.number} · ${c.direction === 'emitido' ? 'a ' : ''}${chqParty(c)}`, sub: `${c.bank} · vence ${date(c.dueDate)} · ${c.status}`, right: formatMoney(c.amount, c.currency), action: to(`/cheques?id=${c.id}`) })
    for (const r of db.packRuns.filter((r) => matches(q, r.number)).slice(-4).reverse())
      out.push({ id: r.id, group: 'Empaque', title: `Partida ${r.number}`, sub: `${date(r.date)} · ${productLabel(idx.byId.product.get(r.productId))}`, action: go({ kind: 'view-packRun', id: r.id }) })
    for (const i of db.invoices.filter((i) => matches(q, `${String(i.ptoVta).padStart(5, '0')}-${String(i.numero).padStart(8, '0')}`, String(i.numero), i.cae, idx.byId.client.get(i.clientId)?.name)).slice(-4).reverse())
      out.push({ id: i.id, group: 'Facturas', title: `${String(i.ptoVta).padStart(5, '0')}-${String(i.numero).padStart(8, '0')} · ${idx.byId.client.get(i.clientId)?.name ?? ''}`, sub: date(i.fecha), right: money(i.total), action: go({ kind: 'view-invoice', id: i.id }) })
    for (const l of db.lots.filter((l) => matches(q, l.name, `${idx.byId.field.get(l.fieldId)?.name} ${l.name}`, idx.byId.field.get(l.fieldId)?.name)).slice(0, 4))
      out.push({ id: l.id, group: 'Lotes', title: `${idx.byId.field.get(l.fieldId)?.name ?? ''} · ${l.name}`, sub: `${productLabel(idx.byId.product.get(l.productId))} · ${l.hectares} ha · ${idx.byId.campaign.get(l.campaignId)?.name ?? ''}`, action: to('/produccion/campos') })
    const herdParty = (id?: string) => (id ? idx.byId.client.get(id)?.name ?? idx.byId.supplier.get(id)?.name : undefined)
    for (const h of db.herdMoves.filter((h) => (h.kind === 'Venta' || h.kind === 'Compra') && matches(q, h.number, herdParty(h.partyId), h.category, h.dte)).slice(-4).reverse())
      out.push({ id: h.id, group: 'Hacienda', title: `${h.kind} ${h.number}${herdParty(h.partyId) ? ` · ${herdParty(h.partyId)}` : ''}`, sub: `${date(h.date)} · ${h.heads} ${h.category.toLowerCase()}`, right: formatMoney(herdTotal(h), h.currency ?? 'ARS'), action: to(herdBalance(db, h) > 0.5 ? `/produccion/ganaderia?pagar=${h.id}` : '/produccion/ganaderia') })
    for (const pr of db.products.filter((p) => matches(q, p.name, p.variety, productLabel(p))).slice(0, 4))
      out.push({ id: pr.id, group: 'Productos', title: productLabel(pr), sub: 'Stock y movimientos', action: to(`/stock?producto=${pr.id}`) })
    for (const lo of db.locations.filter((l) => matches(q, l.name, l.kind, l.format)).slice(0, 4))
      out.push({ id: lo.id, group: 'Depósitos', title: lo.name, sub: [lo.kind, lo.format].filter(Boolean).join(' · '), action: to(`/stock?ubicacion=${lo.id}`) })
    for (const i of db.inputs.filter((i) => matches(q, i.name, i.kind)).slice(0, 4))
      out.push({ id: i.id, group: 'Insumos', title: i.name, sub: i.kind, action: to('/produccion/insumos') })
    const lotName = (id: string) => { const l = idx.byId.lot.get(id); return l ? `${idx.byId.field.get(l.fieldId)?.name ?? ''} · ${l.name}` : '' }
    for (const t of [...db.fieldTasks].sort((a, b) => a.date.localeCompare(b.date)).filter((t) => matches(q, t.kind, t.notes, lotName(t.lotId), t.contractorId && idx.byId.supplier.get(t.contractorId)?.name)).slice(-4).reverse()) {
      const due = contractorBalance(db, t).balance
      out.push({ id: t.id, group: 'Labores', title: `${t.kind} · ${lotName(t.lotId)}`, sub: `${date(t.date)} · ${t.hectares} ha${t.mode === 'contratista' && t.contractorId ? ` · ${idx.byId.supplier.get(t.contractorId)?.name ?? 'contratista'}` : ''}`, right: due > 0.5 ? 'A pagar' : undefined, action: to(due > 0.5 ? `/produccion/labores?pagar=${t.id}` : '/produccion/labores') })
    }
    for (const l of db.leases.filter((l) => matches(q, l.number, l.partyName)).slice(-3).reverse())
      out.push({ id: l.id, group: 'Arrendamientos', title: `${l.number} · ${l.partyName}`, sub: `${l.direction === 'tomado' ? 'Tomado' : 'Cedido'} · ${idx.byId.campaign.get(l.campaignId)?.name ?? ''}`, action: to(`/produccion/arrendamientos?campana=${l.campaignId}`) })
    for (const e of db.employees.filter((e) => matches(q, e.name, e.cuil, e.position)).slice(0, 4))
      out.push({ id: e.id, group: 'Personal', title: e.name, sub: [e.position, e.active ? '' : 'inactivo'].filter(Boolean).join(' · '), action: to('/produccion/cuadrillas') })
    for (const m of db.movements.filter((m) => matches(q, m.number, m.description, m.receipt)).slice(-6).reverse())
      out.push({ id: m.id, group: 'Movimientos', title: m.description, sub: `${m.number} · ${date(m.date)}`, right: `${m.type === 'ingreso' ? '+' : '−'} ${formatMoney(m.amount, m.currency)}`, action: go({ kind: 'view-movement', id: m.id }) })
    return out
  }, [q, db, idx, can, navigate, open, setSearchOpen])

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
      <div className="absolute inset-0 bg-[#14231a]/35 backdrop-blur-[3px] animate-fade-in" onClick={() => setSearchOpen(false)} />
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

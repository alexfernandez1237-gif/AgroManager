/**
 * Exportaciones a Excel y PDF: resultado por campaña, cuenta corriente, stock, ventas y trazabilidad de una carga.
 * Cada función arma un documento con una o más tablas; el mismo documento se baja como planilla (una hoja por
 * tabla) o se imprime como PDF (solo las columnas marcadas para el papel).
 */
import type { Cheque, DB, ID, Load, Movement, Purchase, Sale } from '@/data/types'
import { LOAD_DOCS } from '@/data/types'
import { arsOf, buildIndex, type Due, latestRate, mvARS, payStatus, pendingConsignment, productLabel, purchaseBalance, purchaseTotal, saleAmount, saleBalance, saleTotal, stockLevels } from '@/data/selectors'
import { presentBy, PRESENT_DAYS } from '@/lib/cheques'
import { COST_GROUPS, groupResults, lotResults, adminShare, usdConverter, type GroupResult, type LotResult } from '@/lib/analysis'
import { partyLedger } from '@/lib/commercial'
import { partyExtraDues } from '@/lib/dues'
import { inputRows } from '@/lib/fieldwork'
import { herdTotals } from '@/lib/herd'
import { docLabel, freightDue, isExportLoad, missingDocs, payerLabel, requiredDocs } from '@/lib/logistics'
import { lineLabel, packUnitLabel, traceSale } from '@/lib/packing'
import { date, diffDays, plural } from '@/lib/format'
import { formatMoney } from '@/lib/currency'
import { salesVsReference, sortMarkets } from '@/lib/prices'
import { unitInfo } from '@/lib/units'
import type { XCell, XSheet, XType } from '@/lib/xlsx'

export interface ExportCol { label: string; type?: XType; width?: number; /** false: solo en la planilla, no en el PDF. */ pdf?: false }
export interface ExportSheet { name: string; title: string; info?: [string, string][]; columns: ExportCol[]; rows: XCell[][]; total?: XCell[]; note?: string }
export interface ExportDoc { title: string; subtitle?: string; fileName: string; date: string; sheets: ExportSheet[] }

/** Nombre de archivo sin acentos ni espacios. */
export const slug = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')

/** Las tablas del documento como hojas de Excel, con el encabezado de la empresa arriba. */
export function toXSheets(db: DB, doc: ExportDoc): XSheet[] {
  return doc.sheets.map((s) => ({
    name: s.name,
    head: [`${db.settings.companyName} — ${doc.title}`, [s.title !== doc.title ? s.title : '', doc.subtitle].filter(Boolean).join(' · '), ...(s.info ?? []).map(([k, v]) => `${k}: ${v}`), `Generado el ${date(doc.date)}`].filter(Boolean),
    columns: s.columns, rows: s.rows, total: s.total, note: s.note,
  }))
}

const r0 = (n: number | undefined) => (n === undefined || !isFinite(n) ? null : Math.round(n))
const r2 = (n: number | undefined) => (n === undefined || !isFinite(n) ? null : Math.round(n * 100) / 100)
const sum = <T>(xs: T[], f: (x: T) => number | undefined) => xs.reduce((s, x) => s + (f(x) ?? 0), 0)

// ───────────────────────── Resultado por campaña ─────────────────────────
const PRICE_SOURCE = { ventas: 'Lo vendido', mercado: 'Mercado (12 meses)', promedio: 'Promedio de ventas' } as const

export function campaignResultDoc(db: DB, today: string, campaignId: ID): ExportDoc {
  const camp = db.campaigns.find((c) => c.id === campaignId)
  const name = camp?.name ?? 'Campaña'
  const rows = lotResults(db, today, campaignId)
  const tot = groupResults(rows, () => ({ key: 'total', label: 'Total' }))[0] as GroupResult | undefined
  const allPriced = rows.every((r) => r.revenue)
  const lotCols: ExportCol[] = [
    { label: 'Campo' }, { label: 'Lote' }, { label: 'Cultivo' }, { label: 'Sup. (ha)', type: 'dec' },
    { label: 'Directos $', type: 'int', pdf: false }, { label: 'Arrendamiento $', type: 'int', pdf: false }, { label: 'Canon $', type: 'int', pdf: false }, { label: 'Indirectos $', type: 'int', pdf: false },
    { label: 'Costo total $', type: 'int' }, { label: 'Costo/ha $', type: 'int' }, { label: 'Costo/ha US$', type: 'int', pdf: false },
    { label: 'Kg', type: 'int', pdf: false }, { label: 'Rinde kg/ha', type: 'int' }, { label: 'Kilos', pdf: false },
    { label: 'Costo $/kg', type: 'dec' }, { label: 'Precio $/kg', type: 'dec' }, { label: 'Precio según', pdf: false },
    { label: 'Ingreso $', type: 'int', pdf: false }, { label: 'Margen $', type: 'int' }, { label: 'Margen/ha $', type: 'int' }, { label: 'Margen US$', type: 'int', pdf: false },
    { label: 'Equilibrio kg/ha', type: 'int' },
  ]
  const lotRow = (r: LotResult): XCell[] => [
    r.field, r.lot.name, r.product, r2(r.ha),
    r0(r.groups.Directos.ars), r0(r.groups.Arrendamiento.ars), r0(r.groups['Canon de riego'].ars), r0(r.groups.Indirectos.ars),
    r0(r.cost.ars), r0(r.costHa.ars), r0(r.costHa.usd),
    r0(r.kg), r0(r.yieldHa), r.estimated ? 'Esperado' : 'Cosechado',
    r2(r.costKg.ars), r2(r.price?.ars), r.price ? PRICE_SOURCE[r.price.source] : 'Sin precio',
    r0(r.revenue?.ars), r0(r.margin?.ars), r0(r.marginHa?.ars), r0(r.margin?.usd),
    r0(r.breakevenYield),
  ]
  const crops = groupResults(rows, (r) => ({ key: r.lot.productId, label: r.product }))
  const cats = new Map<string, number>()
  for (const r of rows) for (const [k, v] of r.byCategory) cats.set(k, (cats.get(k) ?? 0) + v)
  const ha = tot?.ha ?? 0
  const cost = tot?.cost.ars ?? 0
  return {
    title: `Resultado de la ${name}`, subtitle: camp?.status === 'En curso' ? 'Campaña en curso: costos cargados hasta hoy' : undefined,
    fileName: `resultado_${slug(name)}_${today}`, date: today,
    sheets: [
      {
        name: 'Lotes', title: 'Por lote',
        info: [['Campaña', name], ['Superficie', `${ha.toLocaleString('es-AR')} ha en ${plural(rows.length, 'lote', 'lotes')}`], ['Administración cargada a los lotes', `${Math.round(adminShare(db) * 100)} %`]],
        columns: lotCols, rows: rows.map(lotRow),
        total: tot ? ['Total', '', '', r2(tot.ha), r0(tot.groups.Directos.ars), r0(tot.groups.Arrendamiento.ars), r0(tot.groups['Canon de riego'].ars), r0(tot.groups.Indirectos.ars), r0(tot.cost.ars), r0(tot.costHa.ars), r0(tot.costHa.usd), r0(tot.kg), r0(tot.ha ? tot.kg / tot.ha : 0), '', r2(tot.costKg.ars), allPriced && tot.revenue && tot.kg ? r2(tot.revenue.ars / tot.kg) : null, '', r0(tot.revenue?.ars), r0(tot.margin?.ars), r0(tot.marginHa?.ars), r0(tot.margin?.usd), null] : undefined,
        note: 'Los lotes sin cosechar van con el rinde esperado. El precio es el de lo vendido de esa cosecha (neto de gastos de venta) o, si no se vendió, el promedio del mercado de los últimos 12 meses. Los dólares salen del tipo de cambio de la fecha de cada gasto.',
      },
      {
        name: 'Cultivos', title: 'Por cultivo',
        columns: [{ label: 'Cultivo' }, { label: 'Lotes', type: 'int' }, { label: 'Sup. (ha)', type: 'dec' }, { label: 'Costo total $', type: 'int' }, { label: 'Costo/ha $', type: 'int' }, { label: 'Costo/ha US$', type: 'int', pdf: false }, { label: 'Kg', type: 'int', pdf: false }, { label: 'Rinde kg/ha', type: 'int' }, { label: 'Costo $/kg', type: 'dec' }, { label: 'Ingreso $', type: 'int', pdf: false }, { label: 'Margen $', type: 'int' }, { label: 'Margen/ha $', type: 'int' }, { label: 'Margen US$', type: 'int' }],
        rows: crops.map((g) => [g.label, g.lots.length, r2(g.ha), r0(g.cost.ars), r0(g.costHa.ars), r0(g.costHa.usd), r0(g.kg), r0(g.ha ? g.kg / g.ha : 0), r2(g.costKg.ars), r0(g.revenue?.ars), r0(g.margin?.ars), r0(g.marginHa?.ars), r0(g.margin?.usd)]),
      },
      {
        name: 'Rubros', title: 'De qué está hecho el costo',
        columns: [{ label: 'Rubro' }, { label: 'Tipo' }, { label: 'Total $', type: 'int' }, { label: 'Por ha $', type: 'int' }, { label: '% del costo', type: 'pct' }],
        rows: [
          ...COST_GROUPS.map((g): XCell[] => [g, 'Grupo', r0(tot?.groups[g].ars ?? 0), r0(ha ? (tot?.groups[g].ars ?? 0) / ha : 0), cost ? (tot?.groups[g].ars ?? 0) / cost : null]),
          ...[...cats].sort((a, b) => b[1] - a[1]).map(([k, v]): XCell[] => [k, 'Rubro', r0(v), r0(ha ? v / ha : 0), cost ? v / cost : null]),
        ],
      },
    ],
  }
}

// ───────────────────────── Cuenta corriente ─────────────────────────
export function ledgerDoc(db: DB, partyId: ID, kind: 'client' | 'supplier', today: string): ExportDoc {
  const isC = kind === 'client'
  const party = (isC ? db.clients : db.suppliers).find((p) => p.id === partyId)
  const { lines, balance, onAccount } = partyLedger(db, partyId, kind)
  const idx = buildIndex(db)
  const pend = isC
    ? db.sales.filter((s) => s.clientId === partyId && saleBalance(s, idx) > 0.5).sort((a, b) => a.dueDate.localeCompare(b.dueDate)).map((s): XCell[] => [s.date, `Venta ${s.number}`, s.dueDate, saleTotal(s), saleTotal(s) - saleBalance(s, idx), saleBalance(s, idx), s.dueDate < today && !pendingConsignment(s) ? diffDays(today, s.dueDate) : null])
    : db.purchases.filter((p) => p.supplierId === partyId && purchaseBalance(p, idx) > 0.5).sort((a, b) => a.dueDate.localeCompare(b.dueDate)).map((p): XCell[] => [p.date, `Compra ${p.number}`, p.dueDate, purchaseTotal(p), purchaseTotal(p) - purchaseBalance(p, idx), purchaseBalance(p, idx), p.dueDate < today ? diffDays(today, p.dueDate) : null])
  // Hacienda, fletes, insumos y labores: también son saldo con esta persona.
  for (const d of partyExtraDues(db, idx, today, isC).filter((x) => x.partyId === partyId)) {
    pend.push([null, `${(d.what ?? '').replace(/:$/, '')} ${d.number}`.trim(), d.dueDate, null, null, d.balance, d.overdue ? diffDays(today, d.dueDate) : null])
  }
  const who = party?.name ?? (isC ? 'Cliente' : 'Proveedor')
  const info: [string, string][] = [[isC ? 'Cliente' : 'Proveedor', who], ['CUIT', party?.cuit || '—'], [isC ? 'Saldo a cobrar' : 'Saldo a pagar', formatMoney(balance, 'ARS')]]
  if (onAccount) info.push([isC ? 'Cobrado a cuenta sin imputar' : 'Anticipos sin imputar', formatMoney(onAccount, 'ARS')])
  return {
    title: `Cuenta corriente de ${who}`, fileName: `cuenta_corriente_${slug(who)}_${today}`, date: today,
    sheets: [
      {
        name: 'Movimientos', title: 'Movimientos', info,
        columns: [{ label: 'Fecha', type: 'date' }, { label: 'Concepto' }, { label: 'Detalle' }, { label: isC ? 'Debe (ventas) $' : 'Debe (pagos) $', type: 'int' }, { label: isC ? 'Haber (cobros) $' : 'Haber (compras) $', type: 'int' }, { label: 'Saldo $', type: 'int' }],
        rows: lines.map((l) => [l.date, l.concept, l.detail ?? '', l.debit || null, l.credit || null, l.balance]),
        total: ['', 'Totales', '', sum(lines, (l) => l.debit), sum(lines, (l) => l.credit), balance],
        note: 'Importes en pesos. Las operaciones en dólares van al tipo de cambio de cada una.',
      },
      {
        name: 'Pendientes', title: isC ? 'Operaciones con saldo a cobrar' : 'Operaciones con saldo a pagar',
        columns: [{ label: 'Fecha', type: 'date' }, { label: 'Comprobante' }, { label: 'Vence', type: 'date' }, { label: 'Total $', type: 'int' }, { label: isC ? 'Cobrado $' : 'Pagado $', type: 'int' }, { label: 'Saldo $', type: 'int' }, { label: 'Días vencido', type: 'int' }],
        rows: pend,
        total: pend.length ? ['', 'Total', '', sum(pend, (r) => r[3] as number), sum(pend, (r) => r[4] as number), sum(pend, (r) => r[5] as number), null] : undefined,
      },
    ],
  }
}

// ───────────────────────── Stock ─────────────────────────
export function stockDoc(db: DB, today: string): ExportDoc {
  const levels = stockLevels(db, { asOf: today })
  const u = db.settings.units
  const rows: XCell[][] = []
  const byProduct = new Map<ID, number>()
  const locs = [...db.locations].sort((a, b) => a.name.localeCompare(b.name))
  for (const l of locs) {
    for (const p of db.products) {
      const kg = levels.get(`${p.id}|${l.id}`) ?? 0
      if (Math.abs(kg) < 0.5) continue
      byProduct.set(p.id, (byProduct.get(p.id) ?? 0) + kg)
      rows.push([l.name, l.kind, productLabel(p), Math.round(kg), r2(kg / u.bolsa25Kg), r2(kg / u.bolsa20Kg), r2(kg / u.bigBagKg)])
    }
  }
  const total = sum(rows, (r) => r[3] as number)
  const sheets: ExportSheet[] = [
    {
      name: 'Por ubicación', title: 'Stock por ubicación',
      info: [['Al', date(today)], ['Total', `${total.toLocaleString('es-AR')} kg`]],
      columns: [{ label: 'Ubicación' }, { label: 'Tipo' }, { label: 'Producto' }, { label: 'Kg', type: 'int' }, { label: `Bolsas de 25 kg`, type: 'dec' }, { label: `Bolsas de 20 kg`, type: 'dec' }, { label: `Big bags (${u.bigBagKg} kg)`, type: 'dec' }],
      rows, total: ['Total', '', '', total, r2(total / u.bolsa25Kg), r2(total / u.bolsa20Kg), r2(total / u.bigBagKg)],
      note: `Las bolsas y big bags son equivalentes según el peso configurado (bolsa de 25 = ${u.bolsa25Kg} kg, de 20 = ${u.bolsa20Kg} kg).`,
    },
    {
      name: 'Por producto', title: 'Stock por producto',
      columns: [{ label: 'Producto' }, { label: 'Kg', type: 'int' }, { label: 'Toneladas', type: 'dec' }, { label: 'Bolsas de 25 kg', type: 'dec' }, { label: 'Mínimo (kg)', type: 'int' }, { label: 'Estado' }],
      rows: db.products.map((p) => { const kg = byProduct.get(p.id) ?? 0; return [productLabel(p), Math.round(kg), r2(kg / 1000), r2(kg / u.bolsa25Kg), p.minStockKg || null, p.minStockKg && kg < p.minStockKg ? 'Bajo el mínimo' : 'OK'] }),
    },
  ]
  if (db.inputs.length) {
    const ir = inputRows(db)
    sheets.push({
      name: 'Insumos', title: 'Insumos',
      columns: [{ label: 'Insumo' }, { label: 'Tipo' }, { label: 'Unidad' }, { label: 'Stock', type: 'dec' }, { label: 'Mínimo', type: 'dec' }, { label: 'Costo promedio $', type: 'dec' }, { label: 'Valor $', type: 'int' }, { label: 'Estado' }],
      rows: db.inputs.map((i) => { const r = ir.find((x) => x.id === i.id)!; return [i.name, i.kind, i.unit, r2(r.stock), i.minStock || null, r2(r.avgCost), r0(r.value), r.low ? 'Bajo el mínimo' : 'OK'] }),
      total: ['Total', '', '', null, null, null, r0(sum(ir, (r) => r.value)), ''],
    })
  }
  const herd = herdTotals(db, today)
  if (herd.total) {
    const fields = new Map(db.fields.map((f) => [f.id, f.name]))
    sheets.push({
      name: 'Hacienda', title: 'Hacienda',
      columns: [{ label: 'Campo' }, { label: 'Categoría' }, { label: 'Cabezas', type: 'int' }],
      rows: [...herd.grid].flatMap(([f, cats]) => [...cats].map(([c, n]): XCell[] => [fields.get(f) ?? f, c, n])),
      total: ['Total', '', herd.total],
    })
  }
  return { title: 'Stock', subtitle: `Al ${date(today)}`, fileName: `stock_${today}`, date: today, sheets }
}

// ───────────────────────── Ventas ─────────────────────────
export function salesDoc(db: DB, today: string, sales: Sale[], label = 'Ventas'): ExportDoc {
  const idx = buildIndex(db)
  const usdOf = usdConverter(db)
  const loads = new Map<ID, string>()
  for (const l of db.loads) if (l.status !== 'Anulada') for (const s of l.saleIds) loads.set(s, l.number)
  const list = [...sales].sort((a, b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number))
  const rows = list.map((s): XCell[] => {
    const total = s.status === 'Anulada' ? 0 : saleTotal(s)
    const bal = saleBalance(s, idx)
    const st = s.status === 'Anulada' ? 'Anulada' : payStatus(total, total - bal, s.dueDate, today)
    const rate = s.currency === 'USD' ? s.fxRate || 0 : 1
    return [
      s.date, s.number, s.saleType ?? 'Cuenta corriente', idx.byId.client.get(s.clientId)?.name ?? '', productLabel(idx.byId.product.get(s.productId)), idx.byId.location.get(s.locationId)?.name ?? '',
      Math.round(s.kg), s.unit !== 'kg' && s.unitKg ? r2(s.kg / s.unitKg) : null, s.unit, s.currency, r2(s.pricePerKg), s.currency === 'USD' ? s.fxRate ?? null : null,
      total, r2(s.currency === 'USD' ? saleAmount(s) : usdOf(total, s.date)), r0(s.expenses * rate), total - bal, bal,
      s.status === 'Anulada' ? 'Anulada' : `${s.status} · ${st === 'Pagado' ? 'cobrada' : st.toLowerCase()}`, s.dueDate, loads.get(s.id) ?? '',
    ]
  })
  const valid = list.filter((s) => s.status !== 'Anulada')
  return {
    title: label, fileName: `${slug(label)}_${today}`, date: today,
    sheets: [{
      name: 'Ventas', title: label,
      info: [['Ventas', `${valid.length}${list.length > valid.length ? ` (y ${plural(list.length - valid.length, 'anulada', 'anuladas')})` : ''}`], ['Kilos', sum(valid, (s) => s.kg).toLocaleString('es-AR')]],
      columns: [
        { label: 'Fecha', type: 'date' }, { label: 'Número' }, { label: 'Tipo' }, { label: 'Cliente' }, { label: 'Producto' }, { label: 'Depósito', pdf: false },
        { label: 'Kg', type: 'int' }, { label: 'Cantidad', type: 'dec', pdf: false }, { label: 'Unidad', pdf: false }, { label: 'Moneda', pdf: false }, { label: 'Precio por kg', type: 'dec', pdf: false }, { label: 'Tipo de cambio', type: 'dec', pdf: false },
        { label: 'Total $', type: 'int' }, { label: 'Total US$', type: 'dec', pdf: false }, { label: 'Gastos $', type: 'int', pdf: false }, { label: 'Cobrado $', type: 'int' }, { label: 'Saldo $', type: 'int' },
        { label: 'Estado' }, { label: 'Vence', type: 'date', pdf: false }, { label: 'Carga', pdf: false },
      ],
      rows,
      total: ['Total', '', '', '', '', '', sum(rows, (r) => (r[17] === 'Anulada' ? 0 : (r[6] as number))), null, '', '', null, null, sum(rows, (r) => r[12] as number), r2(sum(rows, (r) => (r[17] === 'Anulada' ? 0 : (r[13] as number)))), sum(rows, (r) => r[14] as number), sum(rows, (r) => r[15] as number), sum(rows, (r) => r[16] as number), '', '', ''],
      note: 'Total en pesos: las ventas en dólares van al tipo de cambio de la operación. Las anuladas no suman.',
    }],
  }
}

// ───────────────────────── Compras ─────────────────────────
export function purchasesDoc(db: DB, today: string, purchases: Purchase[], label = 'Compras'): ExportDoc {
  const idx = buildIndex(db)
  const list = [...purchases].sort((a, b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number))
  const rows = list.map((p): XCell[] => {
    const total = Math.round(purchaseTotal(p))
    const bal = Math.round(purchaseBalance(p, idx))
    const st = payStatus(total, total - bal, p.dueDate, today)
    return [
      p.date, p.number, idx.byId.supplier.get(p.supplierId)?.name ?? '', productLabel(idx.byId.product.get(p.productId)), idx.byId.location.get(p.locationId)?.name ?? '',
      p.condition ?? '', p.origin?.renspa ?? '', Math.round(p.kg), r2(p.pricePerKg), r0(p.freight), r0(p.extraCosts), total, total - bal, bal,
      st === 'Pagado' ? 'Pagada' : st, p.dueDate,
    ]
  })
  return {
    title: label, fileName: `${slug(label)}_${today}`, date: today,
    sheets: [{
      name: 'Compras', title: label,
      info: [['Compras', String(list.length)], ['Kilos', sum(list, (p) => p.kg).toLocaleString('es-AR')]],
      columns: [
        { label: 'Fecha', type: 'date' }, { label: 'Número' }, { label: 'Proveedor' }, { label: 'Producto' }, { label: 'Depósito', pdf: false },
        { label: 'Condición', pdf: false }, { label: 'RENSPA', pdf: false }, { label: 'Kg', type: 'int' }, { label: 'Precio por kg', type: 'dec', pdf: false },
        { label: 'Flete $', type: 'int', pdf: false }, { label: 'Gastos $', type: 'int', pdf: false }, { label: 'Total $', type: 'int' }, { label: 'Pagado $', type: 'int' }, { label: 'Saldo $', type: 'int' },
        { label: 'Estado' }, { label: 'Vence', type: 'date', pdf: false },
      ],
      rows,
      total: ['Total', '', '', '', '', '', '', sum(rows, (r) => r[7] as number), null, sum(rows, (r) => r[9] as number), sum(rows, (r) => r[10] as number), sum(rows, (r) => r[11] as number), sum(rows, (r) => r[12] as number), sum(rows, (r) => r[13] as number), '', ''],
      note: 'Importes en pesos. El total incluye flete y gastos.',
    }],
  }
}

// ───────────────────────── Clientes y proveedores ─────────────────────────
export interface PartyRow { name: string; cuit?: string; type?: string; city?: string; phone?: string; email?: string; ops: number; kgs: number; total: number; balance: number; overdue: number; last: string }
export function partiesDoc(kind: 'client' | 'supplier', today: string, list: PartyRow[], label = kind === 'client' ? 'Clientes' : 'Proveedores'): ExportDoc {
  const c = kind === 'client'
  const sorted = [...list].sort((a, b) => b.balance - a.balance || a.name.localeCompare(b.name))
  const rows = sorted.map((r): XCell[] => [r.name, r.cuit ?? '', r.type ?? '', r.city ?? '', r.phone ?? '', r.email ?? '', r.ops, Math.round(r.kgs), Math.round(r.total), Math.round(r.balance), Math.round(r.overdue), r.last || ''])
  return {
    title: label, fileName: `${slug(label)}_${today}`, date: today,
    sheets: [{
      name: label.slice(0, 31), title: label,
      info: [[label, String(list.length)], [c ? 'Saldo a cobrar' : 'Saldo a pagar', `$\u00a0${Math.round(sum(list, (r) => r.balance)).toLocaleString('es-AR')}`]],
      columns: [
        { label: 'Nombre' }, { label: 'CUIT' }, { label: 'Tipo', pdf: false }, { label: 'Localidad' }, { label: 'Teléfono', pdf: false }, { label: 'Email', pdf: false },
        { label: 'Operaciones', type: 'int', pdf: false }, { label: 'Kg', type: 'int', pdf: false }, { label: c ? 'Vendido $' : 'Comprado $', type: 'int' },
        { label: 'Saldo $', type: 'int' }, { label: 'Vencido $', type: 'int' }, { label: 'Última operación', type: 'date', pdf: false },
      ],
      rows,
      total: ['Total', '', '', '', '', '', sum(rows, (r) => r[6] as number), sum(rows, (r) => r[7] as number), sum(rows, (r) => r[8] as number), sum(rows, (r) => r[9] as number), sum(rows, (r) => r[10] as number), ''],
      note: `Importes en pesos. ${c ? 'Vendido: ventas no anuladas.' : 'Comprado: compras y otros pagos al proveedor.'}`,
    }],
  }
}

// ───────────────────────── Precios de mercado ─────────────────────────
/** Precios cargados de un producto (desde una fecha) y las ventas del período contra la referencia del día. */
export function pricesDoc(db: DB, today: string, productId: ID, from?: string): ExportDoc {
  const product = productLabel(db.products.find((p) => p.id === productId))
  const list = db.marketPrices.filter((p) => p.productId === productId && (!from || p.date >= from) && p.date <= today)
  const order = sortMarkets(list.map((p) => p.market))
  list.sort((a, b) => b.date.localeCompare(a.date) || order.indexOf(a.market) - order.indexOf(b.market) || (a.caliber ?? '').localeCompare(b.caliber ?? ''))
  const rows = list.map((p): XCell[] => [p.date, p.market, p.caliber ?? '', unitInfo(p.unit).singular, p.currency === 'USD' ? 'US$' : '$', r2(p.price), p.min !== undefined ? r2(p.min) : null, p.max !== undefined ? r2(p.max) : null, p.unitKg > 0 ? r2(p.price / p.unitKg) : null, p.source ?? ''])
  const start = from ?? list.at(-1)?.date ?? today
  const vs = salesVsReference(db, start, today, productId)
  const sales = vs.rows.filter((r) => r.ref).map(({ sale, ref }): XCell[] => [
    sale.date, sale.number, db.clients.find((c) => c.id === sale.clientId)?.name ?? '', Math.round(sale.kg), r2(sale.pricePerKg), r2(ref!.perKg), ref!.market, Math.round(ref!.diff * 1000) / 1000, Math.round(ref!.amountARS),
  ])
  return {
    title: `Precios de ${product}`, subtitle: from ? `Desde el ${date(from)}` : undefined, fileName: `precios_${slug(product)}_${today}`, date: today,
    sheets: [
      {
        name: 'Precios', title: `Precios de mercado · ${product}`,
        info: [['Precios cargados', String(list.length)], ['Mercados', order.join(', ')]],
        columns: [
          { label: 'Fecha', type: 'date' }, { label: 'Mercado' }, { label: 'Calibre' }, { label: 'Unidad' }, { label: 'Moneda' },
          { label: 'Precio', type: 'dec' }, { label: 'Mínimo', type: 'dec' }, { label: 'Máximo', type: 'dec' }, { label: 'Por kg', type: 'dec', pdf: false }, { label: 'Fuente', pdf: false },
        ],
        rows,
        note: 'Precio por unidad publicada, en la moneda en que se cargó.',
      },
      {
        name: 'Ventas vs referencia', title: 'Tus ventas contra la referencia del día',
        info: vs.diff !== undefined ? [['Diferencia promedio', `${(vs.diff * 100).toLocaleString('es-AR', { maximumFractionDigits: 1 })} %`], ['Ventas sin referencia', String(vs.without)]] : [['Ventas sin referencia', String(vs.without)]],
        columns: [
          { label: 'Fecha', type: 'date' }, { label: 'Venta' }, { label: 'Cliente' }, { label: 'Kg', type: 'int' }, { label: 'Precio por kg', type: 'dec' },
          { label: 'Referencia por kg', type: 'dec' }, { label: 'Mercado', pdf: false }, { label: 'Diferencia', type: 'pct' }, { label: 'Diferencia $', type: 'int' },
        ],
        rows: sales,
        total: ['Total', '', '', sum(sales, (r) => r[3] as number), null, null, '', vs.diff ?? null, sum(sales, (r) => r[8] as number)],
        note: 'Precios por kg en la moneda de cada venta. Diferencia $: en pesos, sobre los kilos vendidos.',
      },
    ],
  }
}

// ───────────────────────── Vencimientos ─────────────────────────
const DUE_KIND: Record<Due['kind'], string> = { cobro: 'Cobro', pago: 'Pago', jornal: 'Jornales', liquidacion: 'Liquidación', arrendamiento: 'Arrendamiento', canon: 'Canon de riego' }
/** Saldos pendientes por vencimiento: una hoja para lo que hay que cobrar y otra para lo que hay que pagar. */
export function duesDoc(today: string, dues: Due[], label = 'Vencimientos'): ExportDoc {
  const sheet = (name: string, list: Due[], who: string): ExportSheet => {
    const sorted = [...list].sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.number.localeCompare(b.number))
    const rows = sorted.map((d): XCell[] => {
      const days = diffDays(d.dueDate, today)
      return [d.dueDate, d.what?.replace(/:$/, '') ?? DUE_KIND[d.kind], d.number, d.party, Math.round(d.balance), days < 0 ? `Vencido hace ${-days} ${-days === 1 ? 'día' : 'días'}` : days === 0 ? 'Vence hoy' : `En ${days} ${days === 1 ? 'día' : 'días'}`]
    })
    const overdue = sum(list.filter((d) => d.overdue), (d) => d.balance)
    return {
      name, title: name,
      info: [['Vencimientos', String(list.length)], ['Vencido', `$\u00a0${Math.round(overdue).toLocaleString('es-AR')}`]],
      columns: [{ label: 'Vence', type: 'date' }, { label: 'Tipo' }, { label: 'Comprobante' }, { label: who }, { label: 'Saldo $', type: 'int' }, { label: 'Estado' }],
      rows,
      total: ['Total', '', '', '', sum(rows, (r) => r[4] as number), ''],
    }
  }
  const sheets = [sheet('A cobrar', dues.filter((d) => d.kind === 'cobro'), 'Cliente'), sheet('A pagar', dues.filter((d) => d.kind !== 'cobro'), 'A quién')].filter((sh) => sh.rows.length)
  return { title: label, subtitle: `Saldos pendientes al ${date(today)}`, fileName: `${slug(label)}_${today}`, date: today, sheets: sheets.length ? sheets : [sheet('Vencimientos', [], 'Cliente o proveedor')] }
}

// ───────────────────────── Movimientos de dinero ─────────────────────────
export function movementsDoc(db: DB, today: string, movements: Movement[], label = 'Movimientos'): ExportDoc {
  const idx = buildIndex(db)
  const list = [...movements].sort((a, b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number))
  const party = (m: Movement) => (m.partyId ? idx.byId.client.get(m.partyId)?.name ?? idx.byId.supplier.get(m.partyId)?.name ?? '' : '')
  const rows = list.map((m): XCell[] => {
    const sign = m.type === 'ingreso' ? 1 : -1
    return [
      m.date, m.number, m.transferId ? 'Transferencia' : m.type === 'ingreso' ? 'Ingreso' : 'Egreso', idx.byId.account.get(m.accountId)?.name ?? '',
      db.categories.find((c) => c.id === m.categoryId)?.name ?? '', m.activity, m.description, party(m), m.method, m.receipt,
      m.currency, r2(sign * m.amount), r0(sign * mvARS(m)),
    ]
  })
  const ars = (t: Movement['type']) => Math.round(sum(list.filter((m) => m.type === t && !m.transferId), mvARS))
  return {
    title: label, fileName: `${slug(label)}_${today}`, date: today,
    sheets: [{
      name: 'Movimientos', title: label,
      info: [['Movimientos', String(list.length)], ['Ingresos', formatMoney(ars('ingreso'), 'ARS')], ['Egresos', formatMoney(ars('egreso'), 'ARS')]],
      columns: [
        { label: 'Fecha', type: 'date' }, { label: 'Número', pdf: false }, { label: 'Tipo' }, { label: 'Cuenta' }, { label: 'Categoría' }, { label: 'Actividad', pdf: false },
        { label: 'Descripción' }, { label: 'Cliente o proveedor', pdf: false }, { label: 'Medio', pdf: false }, { label: 'Comprobante', pdf: false },
        { label: 'Moneda', pdf: false }, { label: 'Importe', type: 'dec', pdf: false }, { label: 'Importe $', type: 'int' },
      ],
      rows,
      total: ['Neto', '', '', '', '', '', '', '', '', '', '', null, sum(rows, (r) => r[12] as number)],
      note: 'Egresos en negativo. Importe $: en pesos, los movimientos en dólares al tipo de cambio del día. Las transferencias entre cuentas propias se compensan.',
    }],
  }
}

// ───────────────────────── Cheques ─────────────────────────
export function chequesDoc(db: DB, today: string, cheques: Cheque[], label = 'Cheques'): ExportDoc {
  const idx = buildIndex(db)
  const rate = latestRate(db, today)
  const list = [...cheques].sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.number.localeCompare(b.number))
  const party = (c: Cheque) => (c.partyId ? idx.byId.client.get(c.partyId)?.name ?? idx.byId.supplier.get(c.partyId)?.name ?? '' : '')
  // Hasta cuándo se puede depositar: sólo para los recibidos que siguen en la cartera.
  const until = (c: Cheque) => (c.direction === 'recibido' && c.status === 'En cartera' ? presentBy(c) : '')
  const rows = list.map((c): XCell[] => [
    c.dueDate, until(c), c.number, c.direction === 'recibido' ? 'Recibido' : 'Emitido', c.kind, c.bank, c.drawer, party(c), c.issueDate, c.currency, r2(c.amount), c.status,
  ])
  const usd = list.some((c) => c.currency !== 'ARS')
  const total = list.reduce((s, c) => s + arsOf(c.amount, c.currency, rate), 0)
  return {
    title: label, fileName: `${slug(label)}_${today}`, date: today,
    sheets: [{
      name: 'Cheques', title: label,
      info: [['Cheques', String(list.length)]],
      columns: [
        { label: 'Fecha de pago', type: 'date' }, { label: 'Depositar hasta', type: 'date' }, { label: 'Número' }, { label: 'Dirección' }, { label: 'Tipo', pdf: false }, { label: 'Banco' }, { label: 'Librador', pdf: false },
        { label: 'Cliente o proveedor' }, { label: 'Emisión', type: 'date', pdf: false }, { label: 'Moneda', pdf: false }, { label: 'Importe', type: 'dec' }, { label: 'Estado' },
      ],
      rows,
      total: [usd ? 'Total en pesos' : 'Total', '', '', '', '', '', '', '', '', '', r2(total), ''],
      note: `Ordenados por fecha de pago. Un cheque se puede depositar hasta ${PRESENT_DAYS} días después de su fecha de pago.${usd ? ' Los cheques en dólares se suman en pesos a la cotización del día.' : ''}`,
    }],
  }
}

// ───────────────────────── Cargas ─────────────────────────
export function loadsDoc(db: DB, today: string, loads: Load[], label = 'Cargas'): ExportDoc {
  const idx = buildIndex(db)
  const list = [...loads].sort((a, b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number))
  const rows = list.map((l): XCell[] => [
    l.date, l.number, l.status, l.origin, l.destination, (l.carrierId ? idx.byId.supplier.get(l.carrierId)?.name : l.carrier) ?? '', l.driver, l.truck, l.trailer ?? '',
    Math.round(l.kg), l.saleIds.map((id) => db.sales.find((x) => x.id === id)?.number ?? '').filter(Boolean).join(', '),
    l.freight.currency, r2(l.freight.amount), payerLabel(l.freight.payer), r0(freightDue(db, l)),
    l.status === 'Anulada' ? '' : missingDocs(db, l).map(docLabel).join(', '),
  ])
  const valid = list.filter((l) => l.status !== 'Anulada')
  return {
    title: label, fileName: `${slug(label)}_${today}`, date: today,
    sheets: [{
      name: 'Cargas', title: label,
      info: [['Cargas', String(valid.length)], ['Kilos', sum(valid, (l) => l.kg).toLocaleString('es-AR')]],
      columns: [
        { label: 'Fecha', type: 'date' }, { label: 'Número' }, { label: 'Estado' }, { label: 'Origen', pdf: false }, { label: 'Destino' }, { label: 'Transportista' }, { label: 'Chofer', pdf: false },
        { label: 'Camión' }, { label: 'Acoplado', pdf: false }, { label: 'Kg', type: 'int' }, { label: 'Ventas', pdf: false },
        { label: 'Moneda flete', pdf: false }, { label: 'Flete', type: 'dec' }, { label: 'Paga', pdf: false }, { label: 'Flete a pagar', type: 'int', pdf: false }, { label: 'Papeles que faltan' },
      ],
      rows,
      total: ['Total', '', '', '', '', '', '', '', '', sum(valid, (l) => Math.round(l.kg)), '', '', null, '', sum(rows, (r) => (r[14] as number) ?? 0), ''],
      note: 'Las cargas anuladas no suman kilos.',
    }],
  }
}

// ───────────────────────── Trazabilidad de una carga ─────────────────────────
export function loadTraceDoc(db: DB, loadId: ID, today: string): ExportDoc | null {
  const l = db.loads.find((x) => x.id === loadId)
  if (!l) return null
  const idx = buildIndex(db)
  const carrier = l.carrierId ? idx.byId.supplier.get(l.carrierId) : undefined
  const sales = l.saleIds.map((id) => db.sales.find((s) => s.id === id)).filter((s): s is Sale => !!s)
  const req = requiredDocs(db, l)
  const exp = isExportLoad(db, l)
  const trace: XCell[][] = []
  for (const s of sales) {
    const t = traceSale(db, s)
    if (!t.length) { trace.push([s.number, 'Sin partida de empaque', null, '', '', Math.round(s.kg), `Depósito ${idx.byId.location.get(s.locationId)?.name ?? ''}`, '', '', '', '', '', '']); continue }
    for (const x of t) {
      const o = x.origin
      trace.push([s.number, x.run.number, x.run.date, lineLabel(x.line), `${x.line.units.toLocaleString('es-AR')} ${packUnitLabel(x.line.unit, x.line.units)}`, Math.round(x.kg),
        o.kind === 'lot' ? 'Lote propio' : o.kind === 'purchase' ? `Compra ${o.purchase?.number ?? ''}` : 'Otro productor', o.producer, o.renspa ?? '', o.place ?? '', o.lot ? `${o.field?.name ?? ''} · ${o.lot.name}` : '', o.campaign ?? '',
        o.harvest ? (o.harvest.from === o.harvest.to ? date(o.harvest.from) : `${date(o.harvest.from)} al ${date(o.harvest.to)}`) : o.purchase ? `Comprada el ${date(o.purchase.date)}` : ''])
    }
  }
  const fr = l.freight
  return {
    title: `Trazabilidad de la carga ${l.number}`, subtitle: `${date(l.date)} · ${l.origin} → ${l.destination}`,
    fileName: `trazabilidad_carga_${slug(l.number)}_${today}`, date: today,
    sheets: [
      {
        name: 'Carga', title: 'Carga',
        columns: [{ label: 'Dato' }, { label: 'Valor' }],
        rows: ([
          ['Número', l.number], ['Fecha', date(l.date)], ['Estado', l.status],
          ['Despachada', l.dispatchedAt ? date(l.dispatchedAt) : '—'], ['Entregada', l.deliveredAt ? date(l.deliveredAt) : '—'],
          ['Transportista', carrier?.name ?? l.carrier ?? '—'], ['CUIT transportista', carrier?.cuit || '—'], ['Chofer', l.driver || '—'], ['DNI chofer', l.driverDni || '—'],
          ['Camión', l.truck || '—'], ['Acoplado', l.trailer || '—'], ['Origen', l.origin], ['Destino', l.destination],
          ['Kilos', `${l.kg.toLocaleString('es-AR')} kg`], ['Bultos', l.units ? l.units.toLocaleString('es-AR') : '—'],
          ['Flete', fr.amount ? `${formatMoney(fr.amount, fr.currency)} · ${payerLabel(fr.payer).toLowerCase()}` : payerLabel(fr.payer)],
          ['Exportación', exp ? 'Sí' : 'No'],
        ] as [string, string][]),
      },
      {
        name: 'Papeles', title: 'Documentación',
        columns: [{ label: 'Documento' }, { label: 'Número' }, { label: 'Fecha', type: 'date' }, { label: 'Estado' }],
        rows: LOAD_DOCS.filter((d) => req.includes(d.key) || l.docs[d.key]).map((d) => { const x = l.docs[d.key]; return [d.label, x?.number || '', x?.date ?? null, x?.number?.trim() ? 'OK' : 'Falta'] }),
      },
      {
        name: 'Ventas', title: 'Mercadería y ventas',
        columns: [{ label: 'Venta' }, { label: 'Fecha', type: 'date' }, { label: 'Cliente' }, { label: 'Producto' }, { label: 'Kg', type: 'int' }, { label: 'Tipo' }, { label: 'Destino' }],
        rows: sales.map((s) => [s.number, s.date, idx.byId.client.get(s.clientId)?.name ?? '', productLabel(idx.byId.product.get(s.productId)), Math.round(s.kg), s.saleType ?? 'Cuenta corriente', s.destination ?? '']),
        total: sales.length ? ['Total', null, '', '', Math.round(sum(sales, (s) => s.kg)), '', ''] : undefined,
      },
      {
        name: 'Trazabilidad', title: 'De dónde salió cada kilo',
        columns: [{ label: 'Venta' }, { label: 'Partida' }, { label: 'Empacada', type: 'date' }, { label: 'Calibre' }, { label: 'Envases', pdf: false }, { label: 'Kg', type: 'int' }, { label: 'Origen' }, { label: 'Productor' }, { label: 'RENSPA' }, { label: 'Lugar', pdf: false }, { label: 'Lote' }, { label: 'Campaña', pdf: false }, { label: 'Cosecha / compra' }],
        rows: trace,
        note: trace.some((r) => r[1] === 'Sin partida de empaque') ? 'Las ventas sin partida de empaque no se pueden seguir hasta el lote: asignales la partida desde la venta.' : undefined,
      },
    ],
  }
}

/**
 * Ejemplos de los módulos nuevos para la DEMOSTRACIÓN (todo ficticio).
 * Se aplica después de generar la demo y migrarla a la versión actual.
 * Cada fase agrega su propio bloque, sin alterar el stock ni los saldos ya generados
 * salvo donde se indica.
 */
import type { CanonInstallment, Cheque, DB, Lease, Sale, UnitKey } from './types.ts'
import { rateOn } from '../lib/currency.ts'
import { addDays } from '../lib/format.ts'

/** Número pseudoaleatorio estable a partir de un texto (para que la demo sea siempre igual). */
export function hash01(s: string) {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return ((h >>> 0) % 10_000) / 10_000
}

export function enrichDemo(db: DB, today: string): DB {
  fase1(db, today)
  fase2(db, today)
  fixNegativeBalances(db)
  return db
}

/** Fase 1: caja en dólares, exportaciones en USD, cargas en bolsas y big bags, cheques y e-cheq. */
function fase1(db: DB, today: string) {
  const fx = (date: string) => rateOn(db.fxRates, date)?.rate ?? db.fxRates[0]?.rate ?? 1
  db.accounts.push({ id: 'a-usd', name: 'Caja dólares', kind: 'Caja', openingBalance: 12_000, currency: 'USD' })

  // Unidad con la que se carga cada operación según el tipo de cliente (los kg no cambian).
  const u = db.settings.units
  const unitKg = (unit: UnitKey) => (unit === 'bolsa20' ? u.bolsa20Kg : unit === 'bolsa25' ? u.bolsa25Kg : unit === 'bigbag' ? u.bigBagKg : 1)
  const saleUnit = (s: Sale): UnitKey => {
    const t = db.clients.find((c) => c.id === s.clientId)?.type ?? ''
    if (/Industria/.test(t)) return 'bigbag'
    if (/Exportador/.test(t)) return 'bolsa25'
    if (/Minorista|Mayorista|Cadena/.test(t)) return 'bolsa20'
    return 'kg'
  }
  for (const s of db.sales) { s.unit = saleUnit(s); s.unitKg = unitKg(s.unit) }
  for (const p of db.purchases) if (/Productor/.test(db.suppliers.find((x) => x.id === p.supplierId)?.type ?? '')) { p.unit = 'bigbag'; p.unitKg = u.bigBagKg }

  // Ventas al exportador: en dólares, con el tipo de cambio del día. Los cobros (en pesos) guardan el del día del cobro.
  for (const s of db.sales.filter((x) => x.clientId === 'cl-atl')) {
    const rate = fx(s.date)
    const originalARS = Math.round(s.kg * s.pricePerKg)
    s.currency = 'USD'
    s.fxRate = rate
    s.pricePerKg = Math.round((s.pricePerKg / rate) * 10_000) / 10_000
    // Cada cobro (en pesos) cancela la misma cantidad de dólares que antes, al tipo de cambio del día del cobro.
    const totalUSD = s.kg * s.pricePerKg
    const links = db.movements.filter((x) => x.link?.kind === 'sale' && x.link.id === s.id && x.type === 'ingreso')
    const paidARS = links.reduce((t, m) => t + m.amount, 0)
    const fullyPaid = paidARS >= originalARS - 1
    for (const m of links) {
      const usdShare = fullyPaid ? (m.amount / paidARS) * totalUSD : m.amount / rate
      m.fxRate = fx(m.date)
      m.amount = Math.round(usdShare * m.fxRate)
    }
  }

  // Algunos pagos a productores se hicieron con e-cheq propios.
  for (const m of db.movements) if (m.type === 'egreso' && m.link?.kind === 'purchase' && hash01(m.id + 'e') < 0.25) m.method = 'Echeq'

  // Cheques y e-cheq: los cobros con e-cheq de la demo pasan a la cartera.
  const cheques: Cheque[] = []
  const banks = ['Banco Nación', 'Banco Provincia', 'Banco Galicia', 'Banco Credicoop', 'Banco Patagonia']
  for (const m of db.movements) {
    if (m.method !== 'Echeq' && m.method !== 'Cheque') continue
    const r = hash01(m.id)
    const due = addDays(m.date, 30 + Math.round(r * 45))
    const party = m.partyId ? db.clients.find((c) => c.id === m.partyId) ?? db.suppliers.find((c) => c.id === m.partyId) : undefined
    const received = m.type === 'ingreso'
    const pending = due > today
    if (received && pending) m.accountId = 'a-cartera' // todavía no se depositó: queda en la cartera
    const status = received ? (pending ? 'En cartera' : 'Acreditado') : pending ? 'Emitido' : 'Debitado'
    cheques.push({
      id: `ch-${m.id}`, direction: received ? 'recibido' : 'emitido', kind: m.method, number: String(10_000_000 + Math.round(r * 89_999_999)),
      bank: banks[Math.floor(r * banks.length)], drawer: received ? party?.name ?? '' : db.settings.companyName, partyId: m.partyId,
      amount: m.amount, currency: m.currency, issueDate: m.date, dueDate: due, status, movementId: m.id,
      history: [{ date: m.date, status: received ? 'En cartera' : 'Emitido', note: m.description, movementId: m.id }, ...(pending ? [] : [{ date: due, status, note: received ? 'Depositado y acreditado' : 'Debitado de la cuenta' } as const])],
      notes: '',
    })
  }
  db.cheques = cheques
}

/** Si un cambio de la demo deja alguna cuenta en negativo en algún momento, sube su saldo inicial. */
function fixNegativeBalances(db: DB) {
  for (const acc of db.accounts) {
    let bal = acc.openingBalance
    let min = bal
    for (const m of db.movements.filter((x) => x.accountId === acc.id).sort((a, b) => a.date.localeCompare(b.date))) {
      bal += m.type === 'ingreso' ? m.amount : -m.amount
      min = Math.min(min, bal)
    }
    if (min < 0) acc.openingBalance = Math.ceil((acc.openingBalance - min + (acc.currency === 'USD' ? 1_000 : 1_000_000)) / 100_000) * 100_000
  }
}

/** Fase 2: RENSPA, suelos, arrendamiento de San Javier (con sus pagos), derechos y canon de riego, turnos. */
function fase2(db: DB, today: string) {
  const info: Record<string, { renspa: string; irrigable: number; soil: string }> = {
    'f-esp': { renspa: '06.876.0.00412/00', irrigable: 110, soil: 'Franco arenoso' },
    'f-tri': { renspa: '06.876.0.00987/00', irrigable: 80, soil: 'Franco' },
    'f-sjv': { renspa: '06.876.0.01533/00', irrigable: 55, soil: 'Arenoso franco' },
  }
  for (const f of db.fields) { const x = info[f.id]; if (x) { f.renspa = x.renspa; f.irrigableHa = x.irrigable } }
  for (const p of db.plots) if (!p.soilType) p.soilType = info[p.fieldId]?.soil ?? ''

  // Arrendamiento de San Javier: los pagos trimestrales que ya estaban en la demo quedan vinculados al contrato.
  const sjvPlots = db.plots.filter((p) => p.fieldId === 'f-sjv').map((p) => p.id)
  const pays = db.movements.filter((m) => m.categoryId === 'c-arr').sort((a, b) => a.date.localeCompare(b.date))
  const current = db.campaigns.find((c) => c.status === 'En curso') ?? db.campaigns.at(-1)!
  if (pays.length && sjvPlots.length) {
    const last = pays.at(-1)!
    const future = [1, 2].map((q) => { const d = new Date(last.date + 'T00:00:00'); d.setMonth(d.getMonth() + 3 * q); return d.toISOString().slice(0, 10) })
    const lease: Lease = {
      id: 'ar-sjv', number: 'ARR-001', direction: 'tomado', partyName: 'Sucesión Iriarte (propietaria, demo)', plotIds: sjvPlots, campaignId: current.id,
      startDate: pays[0].date, endDate: addDays(future[1], 89), priceType: 'fijo', currency: 'ARS',
      installments: [...pays.map((m, i) => ({ id: `cu-sjv-${i}`, dueDate: m.date, amount: m.amount, note: 'Trimestre' })), ...future.map((d, i) => ({ id: `cu-sjv-f${i}`, dueDate: d, amount: Math.round(last.amount * 1.06), note: 'Trimestre' }))],
      notes: 'Arrendamiento trimestral, pago por adelantado. Actualización por índice acordado.',
    }
    db.leases.push(lease)
    for (const m of pays) { m.link = { kind: 'lease', id: lease.id }; m.description = 'Arrendamiento San Javier — trimestre' }
    for (const t of db.tenancies) if (sjvPlots.includes(t.plotId)) { t.kind = 'arrendado'; t.leaseId = lease.id }
  }

  // Derechos de riego y canon trimestral por establecimiento (las cuotas vencidas se pagaron, salvo la última).
  const START = db.fxRates[0]?.date ?? addDays(today, -450)
  for (const f of db.fields) {
    const ha = f.irrigableHa ?? f.hectares
    const w = { id: `ri-${f.id}`, fieldId: f.id, consortium: 'Consorcio de riego del valle (demo)', rightHa: ha, notes: 'Riego gravitacional por canal secundario.' }
    db.waterRights.push(w)
    for (let d = new Date(START + 'T00:00:00'), i = 0; d.toISOString().slice(0, 10) <= addDays(today, 90); d.setMonth(d.getMonth() + 3), i++) {
      const due = d.toISOString().slice(0, 10)
      const amount = Math.round(ha * 38_000 * Math.pow(1.025, i) / 1000) * 1000
      const c: CanonInstallment = { id: `cn-${f.id}-${i}`, waterRightId: w.id, period: `Trimestre ${i + 1}`, dueDate: due, amount, currency: 'ARS' }
      db.canonInstallments.push(c)
      const isLastPast = due <= today && addDays(due, 90) > today
      if (due <= today && !isLastPast) {
        db.movements.push({
          id: `m-cn-${f.id}-${i}`, number: '', type: 'egreso', date: addDays(due, -2), amount, currency: 'ARS', categoryId: 'c-rie', activity: 'Producción propia',
          accountId: 'a-gal', method: 'Transferencia', description: `Canon de riego ${f.name} — ${c.period}`, receipt: `Recibo consorcio ${1000 + i}`, notes: '',
          link: { kind: 'canon', id: c.id }, createdAt: `${due}T10:00:00.000Z`,
        })
      }
    }
  }
  // Turnos de riego cada 8 días en los lotes sembrados de la campaña en curso.
  for (const l of db.lots.filter((x) => x.campaignId === current.id && x.sowingDate && x.plotId)) {
    for (let d = addDays(l.sowingDate, 6), i = 0; d <= today; d = addDays(d, 8), i++) {
      db.irrigationTurns.push({ id: `tr-${l.id}-${i}`, plotId: l.plotId!, date: d, hours: Math.round(l.hectares * 0.9 + hash01(l.id + i) * 4), notes: '' })
    }
  }
  // Numeración de los movimientos nuevos
  const nums = db.movements.map((m) => Number(m.number.replace(/\D/g, '')) || 0)
  let n = Math.max(0, ...nums)
  for (const m of db.movements.filter((x) => !x.number).sort((a, b) => a.date.localeCompare(b.date))) m.number = `M-${String(++n).padStart(5, '0')}`
}

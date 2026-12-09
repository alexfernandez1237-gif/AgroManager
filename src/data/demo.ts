/**
 * Ejemplos de los módulos nuevos para la DEMOSTRACIÓN (todo ficticio).
 * Se aplica después de generar la demo y migrarla a la versión actual.
 * Cada fase agrega su propio bloque, sin alterar el stock ni los saldos ya generados
 * salvo donde se indica.
 */
import type { Cheque, DB, Sale, UnitKey } from './types.ts'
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
  fixNegativeBalances(db)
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

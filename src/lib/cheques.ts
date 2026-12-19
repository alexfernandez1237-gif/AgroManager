/**
 * Operaciones de la cartera de cheques (funciones puras sobre una copia de los datos).
 *
 * - Recibidos: entran a la cuenta "Cartera de cheques" (tipo Valores) al cobrar. Al
 *   depositarlos se registra una transferencia de la cartera al banco. Si se rechazan,
 *   se registra un contraasiento que vuelve a dejar la deuda del cliente.
 * - Emitidos: el pago se registra al emitirlos; acá sólo se sigue su débito.
 */
import type { Cheque, DB, ID, Movement } from '@/data/types'
import { accountBalance, arsOf, latestRate, nextNo, type Alert } from '@/data/selectors'
import { addDays, date as fmtDate, diffDays, money, plural } from '@/lib/format'
import { uid } from '@/lib/utils'

export class ChequeError extends Error {}

export const daysToDue = (c: Cheque, today: string) => diffDays(c.dueDate, today)

/**
 * Plazo para presentar un cheque al cobro: 30 días corridos desde la fecha de pago (Ley de Cheques).
 * Pasado ese plazo el banco lo puede rechazar y hay que reclamarle al librador.
 */
export const PRESENT_DAYS = 30
export const presentBy = (c: Cheque) => addDays(c.dueDate, PRESENT_DAYS)
const what = (c: Cheque) => (c.kind === 'Echeq' ? 'e-cheq' : 'cheque')

/** Resumen para tarjetas y alertas. Los montos van en pesos (los cheques en dólares, con `rate`). */
export function chequeSummary(cheques: Cheque[], today: string, rate = 0) {
  const inWallet = cheques.filter((c) => c.direction === 'recibido' && c.status === 'En cartera')
  const issued = cheques.filter((c) => c.direction === 'emitido' && c.status === 'Emitido')
  const sum = (xs: Cheque[]) => xs.reduce((s, c) => s + (c.currency === 'ARS' ? c.amount : arsOf(c.amount, c.currency, rate)), 0)
  return {
    inWallet, issued,
    walletTotal: sum(inWallet),
    issuedTotal: sum(issued),
    toDeposit: inWallet.filter((c) => daysToDue(c, today) <= 0),
    dueSoonIn: inWallet.filter((c) => { const d = daysToDue(c, today); return d > 0 && d <= 7 }),
    dueSoonOut: issued.filter((c) => daysToDue(c, today) <= 7),
    rejected: cheques.filter((c) => c.status === 'Rechazado'),
    /** Recibidos que ya se pueden depositar y a los que les quedan 7 días o menos de plazo (o ya se pasaron). */
    closing: inWallet.filter((c) => daysToDue(c, today) <= 0 && diffDays(presentBy(c), today) <= 7),
  }
}

/** Un recordatorio de cheque en una fecha: cuándo se puede depositar, hasta cuándo y cuándo se debita uno propio. */
export interface ChequeEvent {
  id: string
  chequeId: ID
  date: string
  type: 'depositar' | 'plazo' | 'debito'
  /** En pesos. */
  amount: number
  title: string
  detail: string
}

/**
 * Fechas de los cheques pendientes: recibidos en cartera (desde cuándo se depositan y hasta cuándo)
 * y propios sin debitar (cuándo se debitan). Los de fechas ya pasadas quedan en el día que pasó.
 */
export function chequeEvents(db: DB, today: string): ChequeEvent[] {
  const rate = latestRate(db, today)
  const party = (c: Cheque) => (c.partyId ? db.clients.find((x) => x.id === c.partyId)?.name ?? db.suppliers.find((x) => x.id === c.partyId)?.name : undefined) ?? c.drawer
  const out: ChequeEvent[] = []
  for (const c of db.cheques ?? []) {
    const amount = arsOf(c.amount, c.currency, rate)
    if (c.direction === 'recibido' && c.status === 'En cartera') {
      out.push({ id: `dep-${c.id}`, chequeId: c.id, date: c.dueDate, type: 'depositar', amount, title: `Depositar ${what(c)} N° ${c.number}`, detail: `De ${party(c)} · ${c.bank || 'banco sin indicar'}` })
      out.push({ id: `pla-${c.id}`, chequeId: c.id, date: presentBy(c), type: 'plazo', amount, title: `Último día para depositar el ${what(c)} N° ${c.number}`, detail: `De ${party(c)} · vence el plazo de ${PRESENT_DAYS} días` })
    }
    if (c.direction === 'emitido' && c.status === 'Emitido') out.push({ id: `deb-${c.id}`, chequeId: c.id, date: c.dueDate, type: 'debito', amount, title: `Se debita el ${what(c)} N° ${c.number}`, detail: `A ${party(c)} · ${c.bank || 'banco sin indicar'}` })
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || b.amount - a.amount)
}

/**
 * ¿Alcanza la plata en el banco para los cheques propios que se debitan en los próximos `days` días?
 * El pago se descuenta de la cuenta al emitir el cheque, así que el saldo real del banco es el de la
 * app más los cheques que todavía no se debitaron. Falta plata si, una vez debitados los que vencen
 * en el período, ese saldo real queda negativo.
 */
export function chequeFunds(db: DB, today: string, days = 7) {
  const horizon = addDays(today, days)
  const issued = (db.cheques ?? []).filter((c) => c.direction === 'emitido' && c.status === 'Emitido')
  const byAccount = new Map<ID, Cheque[]>()
  for (const c of issued) {
    const acc = db.movements.find((m) => m.id === c.movementId)?.accountId
    if (acc) byAccount.set(acc, [...(byAccount.get(acc) ?? []), c])
  }
  return [...byAccount.entries()].map(([accountId, cs]) => {
    const acc = db.accounts.find((a) => a.id === accountId)
    const soon = cs.filter((c) => c.dueDate <= horizon)
    const later = cs.filter((c) => c.dueDate > horizon).reduce((s, c) => s + c.amount, 0)
    const book = accountBalance(db, accountId, today)
    const need = soon.reduce((s, c) => s + c.amount, 0)
    // Saldo real hoy = libros + todos los cheques sin debitar; después de debitar los próximos queda libros + los posteriores.
    const after = book + later
    return { accountId, name: acc?.name ?? 'Cuenta', currency: acc?.currency ?? 'ARS', cheques: soon, need, bank: book + later + need, short: Math.max(0, -after) }
  }).filter((x) => x.cheques.length)
}

/** Avisos de cheques: para depositar, plazo por vencer, cheques propios que se debitan, falta de fondos y rechazados. */
export function chequeAlerts(db: DB, today: string): Alert[] {
  const rate = latestRate(db, today)
  const out: Alert[] = []
  const party = (c: Cheque) => (c.partyId ? db.suppliers.find((x) => x.id === c.partyId)?.name ?? db.clients.find((x) => x.id === c.partyId)?.name : undefined) ?? c.drawer
  for (const c of db.cheques ?? []) {
    const days = daysToDue(c, today)
    const amount = arsOf(c.amount, c.currency, rate)
    const to = `/cheques?id=${c.id}`
    if (c.direction === 'recibido' && c.status === 'En cartera' && days <= 0) {
      const left = diffDays(presentBy(c), today)
      if (left < 0) out.push({ id: `chq-${c.id}`, severity: 'critical', kind: 'cheque', title: `Se pasó el plazo del ${what(c)} N° ${c.number}`, detail: `${c.drawer} · el plazo para depositar venció el ${fmtDate(presentBy(c))}: el banco lo puede rechazar`, amount, to })
      else if (left <= 7) out.push({ id: `chq-${c.id}`, severity: 'critical', kind: 'cheque', title: `Depositar ya el ${what(c)} N° ${c.number}`, detail: `${c.drawer} · ${left === 0 ? 'hoy es el último día' : `quedan ${plural(left, 'día', 'días')}`} para depositarlo`, amount, to })
      else out.push({ id: `chq-${c.id}`, severity: 'warning', kind: 'cheque', title: `Depositar ${what(c)} N° ${c.number}`, detail: `${c.drawer} · ${days === 0 ? 'se puede depositar desde hoy' : `se puede depositar desde hace ${plural(-days, 'día', 'días')}`} · hasta el ${fmtDate(presentBy(c))}`, amount, to })
    }
    if (c.direction === 'emitido' && c.status === 'Emitido' && days <= 7) out.push({ id: `chq-${c.id}`, severity: days < 0 ? 'critical' : 'warning', kind: 'cheque', title: days < 0 ? `¿Se debitó el ${what(c)} N° ${c.number}?` : `Fondos para ${what(c)} N° ${c.number}`, detail: `A ${party(c)} · ${days < 0 ? `la fecha de pago fue hace ${plural(-days, 'día', 'días')}: marcalo como debitado` : `se debita ${days === 0 ? 'hoy' : `en ${plural(days, 'día', 'días')}`}`}`, amount, to })
    if (c.status === 'Rechazado' && diffDays(today, c.history.at(-1)?.date ?? c.dueDate) <= 30) out.push({ id: `chq-${c.id}`, severity: 'critical', kind: 'cheque', title: `Cheque rechazado N° ${c.number}`, detail: `${c.drawer} · reclamar el pago`, amount, to })
  }
  for (const f of chequeFunds(db, today)) {
    if (f.short > 0.5) out.push({ id: `chq-funds-${f.accountId}`, severity: 'critical', kind: 'cheque', title: `Faltan fondos en ${f.name}`, detail: `${plural(f.cheques.length, 'cheque se debita', 'cheques se debitan')} en 7 días por ${money(arsOf(f.need, f.currency, rate))}: depositá antes`, amount: arsOf(f.short, f.currency, rate), to: '/cheques?tab=emitido' })
  }
  return out
}

/** Deposita un cheque de la cartera en una cuenta bancaria: transferencia cartera → banco. */
export function depositCheque(d: DB, chequeId: string, bankAccountId: string, date: string): void {
  const c = d.cheques.find((x) => x.id === chequeId)
  if (!c) throw new ChequeError('No se encontró el cheque.')
  if (c.direction !== 'recibido' || c.status !== 'En cartera') throw new ChequeError('Sólo se pueden depositar cheques que estén en la cartera.')
  if (date < c.dueDate) throw new ChequeError(`Todavía no se puede depositar: la fecha de pago es el ${c.dueDate.split('-').reverse().join('/')}.`)
  const origin = d.movements.find((m) => m.id === c.movementId)
  const from = origin?.accountId ?? (d.accounts.find((a) => a.kind === 'Valores' && a.currency === c.currency) ?? d.accounts.find((a) => a.kind === 'Valores'))?.id
  const bank = d.accounts.find((a) => a.id === bankAccountId)
  if (!from || !bank) throw new ChequeError('Elegí la cuenta donde se deposita.')
  if (bank.currency !== c.currency) throw new ChequeError('La cuenta tiene que estar en la misma moneda que el cheque.')
  const tid = uid('tr-')
  // En dólares se guarda el tipo de cambio del cobro: sin él el movimiento valdría $ 0 en los totales en pesos.
  const base = { date, amount: c.amount, currency: c.currency, fxRate: c.currency === 'USD' ? origin?.fxRate : undefined, categoryId: '', activity: 'Administración' as const, method: c.kind, receipt: `${c.kind} N° ${c.number}`, notes: '', transferId: tid, createdAt: new Date().toISOString() }
  const desc = `Depósito ${c.kind === 'Echeq' ? 'e-cheq' : 'cheque'} N° ${c.number} (${c.drawer})`
  const out: Movement = { ...base, id: uid('m-'), number: nextNo(d.movements, 'M-', 5), type: 'egreso', accountId: from, description: desc }
  d.movements.push(out)
  d.movements.push({ ...base, id: uid('m-'), number: nextNo(d.movements, 'M-', 5), type: 'ingreso', accountId: bank.id, description: desc })
  c.status = 'Acreditado'
  c.history.push({ date, status: 'Acreditado', note: `Depositado en ${bank.name}`, movementId: out.id })
}

/**
 * Cheque recibido rechazado: sale de la cuenta donde está (cartera o banco) y, si
 * cobraba una venta, la deuda del cliente vuelve a quedar pendiente.
 */
export function rejectCheque(d: DB, chequeId: string, date: string, reason: string): void {
  const c = d.cheques.find((x) => x.id === chequeId)
  if (!c) throw new ChequeError('No se encontró el cheque.')
  if (c.direction !== 'recibido' || !['En cartera', 'Acreditado', 'Depositado'].includes(c.status)) throw new ChequeError('Este cheque no se puede marcar como rechazado.')
  const origin = d.movements.find((m) => m.id === c.movementId)
  // ¿Dónde está la plata ahora? Si se depositó, en el banco del depósito.
  const deposit = [...c.history].reverse().find((h) => h.status === 'Acreditado' && h.movementId)
  const depositIn = deposit ? d.movements.find((m) => m.transferId && m.transferId === d.movements.find((x) => x.id === deposit.movementId)?.transferId && m.type === 'ingreso') : undefined
  const accountId = depositIn?.accountId ?? origin?.accountId ?? d.accounts.find((a) => a.kind === 'Valores')!.id
  let cat = d.categories.find((x) => x.type === 'egreso' && /rechazad/i.test(x.name))
  if (!cat) { cat = { id: uid('c-'), name: 'Cheques rechazados', type: 'egreso' }; d.categories.push(cat) }
  const id = uid('m-')
  d.movements.push({
    id, number: nextNo(d.movements, 'M-', 5), type: 'egreso', date, amount: c.amount, currency: c.currency, fxRate: origin?.fxRate,
    categoryId: cat.id, activity: origin?.activity ?? 'Administración', accountId, method: c.kind, receipt: `${c.kind} N° ${c.number}`,
    description: `Cheque rechazado N° ${c.number} (${c.drawer})`, notes: reason, partyId: c.partyId,
    // Contraasiento: si el cheque cobraba una venta, vuelve a dejar el saldo pendiente.
    ...(origin?.link?.kind === 'sale' ? { link: origin.link, reversal: true } : {}),
    createdAt: new Date().toISOString(),
  })
  // Si era un cobro a cuenta todavía sin imputar, deja de ser saldo a favor del cliente.
  if (origin?.link?.kind === 'onAccount') { origin.link = undefined; origin.description = `${origin.description} (cheque rechazado)` }
  c.status = 'Rechazado'
  c.history.push({ date, status: 'Rechazado', note: reason || 'Rechazado por el banco', movementId: id })
}

/** Cheque propio debitado de la cuenta (el importe ya se descontó al emitirlo). */
export function markDebited(d: DB, chequeId: string, date: string): void {
  const c = d.cheques.find((x) => x.id === chequeId)
  if (!c || c.direction !== 'emitido' || c.status !== 'Emitido') throw new ChequeError('Este cheque no está pendiente de débito.')
  c.status = 'Debitado'
  c.history.push({ date, status: 'Debitado', note: 'Debitado de la cuenta' })
}

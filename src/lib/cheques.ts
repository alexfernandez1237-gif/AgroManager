/**
 * Operaciones de la cartera de cheques (funciones puras sobre una copia de los datos).
 *
 * - Recibidos: entran a la cuenta "Cartera de cheques" (tipo Valores) al cobrar. Al
 *   depositarlos se registra una transferencia de la cartera al banco. Si se rechazan,
 *   se registra un contraasiento que vuelve a dejar la deuda del cliente.
 * - Emitidos: el pago se registra al emitirlos; acá sólo se sigue su débito.
 */
import type { Cheque, DB, Movement } from '@/data/types'
import { nextNo } from '@/data/selectors'
import { diffDays } from '@/lib/format'
import { uid } from '@/lib/utils'

export class ChequeError extends Error {}

export const daysToDue = (c: Cheque, today: string) => diffDays(c.dueDate, today)

/** Resumen para tarjetas y alertas. */
export function chequeSummary(cheques: Cheque[], today: string) {
  const inWallet = cheques.filter((c) => c.direction === 'recibido' && c.status === 'En cartera')
  const issued = cheques.filter((c) => c.direction === 'emitido' && c.status === 'Emitido')
  const sum = (xs: Cheque[]) => xs.reduce((s, c) => s + (c.currency === 'ARS' ? c.amount : 0), 0)
  return {
    inWallet, issued,
    walletTotal: sum(inWallet),
    issuedTotal: sum(issued),
    toDeposit: inWallet.filter((c) => daysToDue(c, today) <= 0),
    dueSoonIn: inWallet.filter((c) => { const d = daysToDue(c, today); return d > 0 && d <= 7 }),
    dueSoonOut: issued.filter((c) => daysToDue(c, today) <= 7),
    rejected: cheques.filter((c) => c.status === 'Rechazado'),
  }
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

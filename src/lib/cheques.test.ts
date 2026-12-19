/** Recordatorios de cheques: plazo para depositar, débitos de cheques propios y fondos en el banco. */
import { describe, expect, it } from 'vitest'
import { createSeed } from '../data/seed'
import type { Cheque, DB } from '../data/types'
import { chequeAlerts, chequeEvents, chequeFunds, presentBy } from './cheques'
import { buildSchedule } from './notify'
import { buildReport, reportText } from './report'
import { ownerSummary } from './simple'

const TODAY = '2026-12-09'
const demo = createSeed(TODAY)
function base(): DB {
  const d = structuredClone(demo)
  d.cheques = []
  return d
}
const chq = (x: Partial<Cheque>): Cheque => ({
  id: 'ch1', direction: 'recibido', kind: 'Cheque', number: '123', bank: 'Nación', drawer: 'Cliente SA', amount: 1_000_000, currency: 'ARS',
  issueDate: '2026-11-01', dueDate: '2026-12-01', status: 'En cartera', history: [], notes: '', ...x,
})

describe('recordatorios de cheques', () => {
  it('el plazo para depositar es de 30 días desde la fecha de pago', () => {
    expect(presentBy(chq({ dueDate: '2026-12-01' }))).toBe('2026-12-31')
  })

  it('un cheque en cartera se vuelve urgente cuando le quedan 7 días de plazo y avisa si ya pasó', () => {
    const d = base()
    d.cheques = [chq({ id: 'a', dueDate: '2026-12-05' }), chq({ id: 'b', dueDate: '2026-11-12' }), chq({ id: 'c', dueDate: '2026-11-01' })]
    const a = chequeAlerts(d, TODAY)
    expect(a.find((x) => x.id === 'chq-a')).toMatchObject({ severity: 'warning' })
    expect(a.find((x) => x.id === 'chq-b')).toMatchObject({ severity: 'critical', title: 'Depositar ya el cheque N° 123' })
    expect(a.find((x) => x.id === 'chq-b')!.detail).toContain('quedan 3 días')
    expect(a.find((x) => x.id === 'chq-c')!.title).toMatch(/^Se pasó el plazo/)
  })

  it('avisa al celular el día antes de poder depositar, de que venza el plazo y de un débito', () => {
    const d = base()
    d.cheques = [chq({ id: 'r', dueDate: '2026-12-12' }), chq({ id: 'p', dueDate: '2026-11-12' }), chq({ id: 'e', direction: 'emitido', status: 'Emitido', dueDate: '2026-12-15' })]
    const s = buildSchedule(d, TODAY, [], []).filter((x) => x.group === 'cheques')
    expect(s.find((x) => x.id.startsWith('c:dep-r'))).toMatchObject({ on: '2026-12-11', urgent: false })
    expect(s.find((x) => x.id.startsWith('c:pla-p'))).toMatchObject({ on: '2026-12-11', urgent: true })
    expect(s.find((x) => x.id.startsWith('c:deb-e'))).toMatchObject({ on: '2026-12-14', urgent: true, title: 'Mañana se debita el cheque N° 123' })
  })

  it('detecta que falta plata en el banco para los cheques propios de la semana', () => {
    const d = base()
    const bank = d.accounts.find((a) => a.kind === 'Banco')!
    const bal = d.movements.filter((m) => m.accountId === bank.id).reduce((s, m) => s + (m.type === 'ingreso' ? m.amount : -m.amount), bank.openingBalance)
    // Un pago con cheque que deja la cuenta (en los libros) 2 millones abajo de cero.
    d.movements.push({ id: 'mx', number: 'M-X', type: 'egreso', date: TODAY, amount: bal + 2_000_000, currency: 'ARS', categoryId: '', activity: 'Administración', accountId: bank.id, method: 'Cheque', description: 'Pago', receipt: '', notes: '', createdAt: '' } as DB['movements'][number])
    d.cheques = [chq({ id: 'e', direction: 'emitido', status: 'Emitido', dueDate: '2026-12-12', amount: bal + 2_000_000, movementId: 'mx' })]
    const f = chequeFunds(d, TODAY).find((x) => x.accountId === bank.id)!
    expect(Math.round(f.short)).toBe(2_000_000)
    expect(chequeAlerts(d, TODAY).find((x) => x.id === `chq-funds-${bank.id}`)).toMatchObject({ severity: 'critical', amount: 2_000_000 })
    // Si el cheque se debita recién en un mes, esta semana no falta nada.
    d.cheques[0].dueDate = '2027-01-15'
    expect(chequeFunds(d, TODAY).filter((x) => x.short > 0)).toEqual([])
  })

  it('las fechas de los cheques salen ordenadas y sólo de los pendientes', () => {
    const d = base()
    d.cheques = [chq({ id: 'x', status: 'Acreditado' }), chq({ id: 'y', dueDate: '2026-12-20' }), chq({ id: 'z', direction: 'emitido', status: 'Emitido', dueDate: '2026-12-10' })]
    expect(chequeEvents(d, TODAY).map((e) => e.id)).toEqual(['deb-z', 'dep-y', 'pla-y'])
  })
  it('el reporte por WhatsApp y la vista simple cuentan los cheques de la semana', () => {
    const d = base()
    d.cheques = [chq({ id: 'r', dueDate: '2026-12-12' }), chq({ id: 'p', dueDate: '2026-11-12', amount: 500_000 }), chq({ id: 'e', direction: 'emitido', status: 'Emitido', dueDate: '2026-12-15', amount: 2_000_000 })]
    const r = buildReport(d, 'semana', 0, TODAY)
    expect(r.cheques).toMatchObject({ deposit: { count: 2, amount: 1_500_000 }, debit: { count: 1, amount: 2_000_000 }, closing: 1 })
    expect(reportText(r, 'Demo')).toContain('🧾 Cheques esta semana: para depositar 2')
    expect(ownerSummary(d, 'semana', 0, TODAY).alerts.join(' ')).toContain('se le termina el plazo')
  })
})

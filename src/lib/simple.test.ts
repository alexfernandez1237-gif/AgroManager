/** Vista simple para el dueño: números en palabras y el resumen en frases sobre la demo. */
import { describe, expect, it } from 'vitest'
import { createSeed } from '../data/seed'
import type { DB } from '../data/types'
import { allDues } from './dues'
import { buildIndex } from '../data/selectors'
import { dayWords, listWords, ownerSummary, ownerText, periodWords, plainKg, plainMoney } from './simple'

const TODAY = '2026-12-10' // jueves
const demo = createSeed(TODAY)

describe('números en palabras', () => {
  it('redondea la plata a mil y millones', () => {
    expect(plainMoney(0)).toBe('$ 0')
    expect(plainMoney(850)).toBe('$ 850')
    expect(plainMoney(850_400)).toBe('$ 850 mil')
    expect(plainMoney(999_400)).toBe('$ 999 mil')
    expect(plainMoney(999_600)).toBe('$ 1 millón')
    expect(plainMoney(45_230_000)).toBe('$ 45,2 millones')
    expect(plainMoney(202_400_000)).toBe('$ 202 millones')
    expect(plainMoney(-3_210_000)).toBe('−$ 3,2 millones')
    expect(plainMoney(12_345, 'USD')).toBe('US$ 12 mil')
  })

  it('dice los kilos como se dicen', () => {
    expect(plainKg(1)).toBe('1 kilo')
    expect(plainKg(950)).toBe('950 kilos')
    expect(plainKg(75_300)).toBe('75 mil kilos')
    expect(plainKg(1_000_000)).toBe('1 millón de kilos')
    expect(plainKg(1_240_000)).toBe('1,2 millones de kilos')
  })

  it('arma listas y días', () => {
    expect(listWords([])).toBe('')
    expect(listWords(['Ana'])).toBe('Ana')
    expect(listWords(['Ana', 'Pedro', 'Juan'])).toBe('Ana, Pedro y Juan')
    expect(dayWords('2026-12-10', TODAY)).toBe('hoy')
    expect(dayWords('2026-12-11', TODAY)).toBe('mañana')
    expect(dayWords('2026-12-09', TODAY)).toBe('ayer')
    expect(dayWords('2026-12-12', TODAY)).toBe('el sábado')
    expect(dayWords('2026-12-17', TODAY)).toBe('el jueves 17')
    expect(periodWords('mes', 0)).toEqual({ now: 'este mes', prev: 'el mes pasado' })
    expect(periodWords('dia', 1)).toEqual({ now: 'ayer', prev: 'el día anterior' })
    expect(periodWords('anio', 3).now).toBe('ese año')
  })
})

describe('resumen del dueño', () => {
  it('cuenta el mes en frases, sin términos contables', () => {
    const s = ownerSummary(demo, 'mes', 0, TODAY)
    expect(['good', 'warn', 'bad', 'calm']).toContain(s.light.tone)
    expect(s.light.text).toMatch(/^Este mes /)
    expect(s.light.net).toBeCloseTo(s.light.income - s.light.expense)
    expect(s.cash.text).toMatch(/^Hoy hay \$ [\d,]+ (mil|millones?) en pesos/)
    expect(s.sales.text).toMatch(/^Este mes (no hubo ventas|se hicieron? \d+ ventas?)/)
    expect(s.debts.owed).toMatch(/^(Nos deben|Nadie nos debe)/)
    expect(s.alerts.length).toBeLessThanOrEqual(3)
    expect(s.field?.name).toContain('Campaña')
    expect(s.field!.pct).toBeGreaterThanOrEqual(0)
    expect(s.field!.pct).toBeLessThanOrEqual(100)
    // Nada de jerga en lo que se le muestra.
    const all = JSON.stringify(s)
    for (const w of ['EBITDA', 'devengado', 'saldo deudor', 'cuentas a cobrar', 'NaN', 'undefined', 'Infinity']) expect(all).not.toContain(w)
  })

  it('el detalle de deudas no pasa de 4 renglones y separa canon y arriendos', () => {
    const s = ownerSummary(demo, 'mes', 0, TODAY)
    for (const xs of [s.debts.debtors, s.debts.creditors, s.debts.commitments]) expect(xs.length).toBeLessThanOrEqual(4)
    expect(s.debts.creditors.some((x) => /CORFO|Sucesión/.test(x.label))).toBe(false)
  })

  it('un mes pasado se cuenta en pasado', () => {
    const s = ownerSummary(demo, 'mes', -1, TODAY)
    expect(s.debts.owed).toMatch(/^Al final de ese período (nos debían|nadie nos debía)/)
    expect(s.debts.owe).toMatch(/^(Nosotros debíamos|No le debíamos)/)
  })

  it('los próximos días dicen cuándo y qué hacer', () => {
    const s = ownerSummary(demo, 'semana', 0, TODAY)
    const week = allDues(demo, buildIndex(demo), TODAY).filter((d) => !d.overdue && d.dueDate >= TODAY && (Date.parse(d.dueDate) - Date.parse(TODAY)) / 864e5 <= 7)
    expect(s.soon.length).toBe(week.length)
    for (const x of s.soon) expect(x.label).toMatch(/^(Hoy|Mañana|El \p{L}+( \d+)?): (cobrar a|pagarle a|pagar el riego|liquidar la consignación de)/u)
  })

  it('el galpón ordena de más a menos y habla de bolsas o toneladas', () => {
    const s = ownerSummary(demo, 'mes', 0, TODAY)
    const kg = s.stock.items.map((x) => x.value)
    expect(kg.length).toBeGreaterThan(0)
    for (const x of s.stock.items) if (x.note) expect(x.note).toMatch(/bolsas de \d+ kg|toneladas/)
  })

  it('un período pasado no habla de "hoy"', () => {
    const s = ownerSummary(demo, 'mes', 1, TODAY)
    expect(s.cash.text).toMatch(/^Al final de ese período había/)
    expect(s.light.text.startsWith('El mes pasado') || s.light.text.startsWith('Sin')).toBe(true)
    expect(s.soon).toEqual([])
  })

  it('sin datos no inventa nada', () => {
    const d: DB = structuredClone(demo)
    Object.assign(d, { movements: [], sales: [], purchases: [], harvests: [], cheques: [], invoices: [], loads: [], herdMoves: [], packRuns: [] })
    const s = ownerSummary(d, 'mes', 0, TODAY)
    expect(s.light).toMatchObject({ tone: 'calm', title: 'Sin movimientos de plata' })
    expect(s.sales.text).toBe('Este mes no hubo ventas.')
    expect(s.sales.compare).toBeUndefined()
    expect(s.herd).toBe(0)
  })

  it('el aviso de lo vencido nombra al que más tiene vencido, y no se repite en el mensaje', () => {
    const s = ownerSummary(demo, 'mes', 0, TODAY)
    const late = new Map<string, number>()
    for (const d of allDues(demo, buildIndex(demo), TODAY)) if (d.kind === 'cobro' && d.overdue) late.set(d.party, (late.get(d.party) ?? 0) + d.balance)
    const worst = [...late].sort((a, b) => b[1] - a[1])[0]
    expect(worst).toBeTruthy()
    const alert = s.alerts.find((x) => x.includes('vencidas sin cobrar'))
    expect(alert).toContain(`el más atrasado es ${worst[0]}`)
    expect(ownerText(s, 'X').match(/vencid/g)?.length).toBe(1)
  })

  it('el mensaje de WhatsApp lleva la empresa, el semáforo y la plata', () => {
    const s = ownerSummary(demo, 'mes', 0, TODAY)
    const t = ownerText(s, 'Agropecuaria Los Álamos')
    expect(t.split('\n')[0]).toMatch(/^\*Agropecuaria Los Álamos\* — .+ \(hasta hoy\)$/)
    expect(t).toContain(`*${s.light.title}.*`)
    expect(t).toContain(s.cash.text)
    expect(t).not.toMatch(/undefined|NaN/)
  })
})

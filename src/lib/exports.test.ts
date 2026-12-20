/** Fase 11: planillas de Excel y documentos de exportación (resultado por campaña, cuenta corriente, stock, ventas y trazabilidad). */
import { presentBy } from './cheques'
import { describe, expect, it } from 'vitest'
import { createSeed } from '../data/seed'
import { buildIndex, mvARS, purchaseBalance, purchaseTotal, saleBalance, saleTotal, stockByProduct, stockLevels } from '../data/selectors'
import { partyLedger } from './commercial'
import { buildXlsx, crc32, excelDate, sheetNames, sheetXml } from './xlsx'
import { campaignResultDoc, chequesDoc, duesDoc, ledgerDoc, loadsDoc, loadTraceDoc, movementsDoc, partiesDoc, pricesDoc, purchasesDoc, salesDoc, slug, stockDoc, toXSheets } from './exports'

const TODAY = '2026-12-10'
const demo = createSeed(TODAY)

/** Lee un ZIP sin comprimir: nombre → contenido, verificando el CRC de cada archivo. */
function unzip(buf: Uint8Array) {
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
  const end = buf.length - 22
  expect(v.getUint32(end, true)).toBe(0x06054b50)
  const count = v.getUint16(end + 10, true)
  let p = v.getUint32(end + 16, true)
  const out = new Map<string, string>()
  const dec = new TextDecoder()
  for (let i = 0; i < count; i++) {
    expect(v.getUint32(p, true)).toBe(0x02014b50)
    const crc = v.getUint32(p + 16, true), size = v.getUint32(p + 20, true), nameLen = v.getUint16(p + 28, true), off = v.getUint32(p + 42, true)
    const name = dec.decode(buf.subarray(p + 46, p + 46 + nameLen))
    expect(v.getUint32(off, true)).toBe(0x04034b50)
    const start = off + 30 + v.getUint16(off + 26, true) + v.getUint16(off + 28, true)
    const data = buf.subarray(start, start + size)
    expect(crc32(data)).toBe(crc)
    out.set(name, dec.decode(data))
    p += 46 + nameLen + v.getUint16(p + 30, true) + v.getUint16(p + 32, true)
  }
  return out
}

describe('planillas de Excel', () => {
  it('CRC-32 y fechas de Excel', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926)
    expect(excelDate('2026-12-10')).toBe(46366)
    expect(excelDate('1900-03-01')).toBe(61)
  })

  it('nombres de hoja válidos y sin repetir', () => {
    expect(sheetNames(['Ventas', 'ventas', 'A/B: [x]', 'Un nombre larguísimo que pasa los treinta y un caracteres'])).toEqual(['Ventas', 'ventas (2)', 'A B   x', 'Un nombre larguísimo que pasa l'])
  })

  it('arma un .xlsx con una hoja por tabla, números, fechas, textos escapados y totales', () => {
    const files = unzip(buildXlsx([
      { name: 'Ventas', head: ['Empresa — Ventas'], columns: [{ label: 'Fecha', type: 'date' }, { label: 'Cliente' }, { label: 'Kg', type: 'int' }, { label: 'Precio', type: 'dec' }, { label: 'Margen', type: 'pct' }], rows: [['2026-12-10', 'Díaz & Hijos <SRL>', 1234, 412.5, 0.25], [null, '', undefined, NaN, null]], total: ['Total', '', 1234, null, null] },
      { name: 'Otra', columns: [{ label: 'A' }], rows: [] },
    ]))
    expect([...files.keys()]).toEqual(['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml'])
    expect(files.get('xl/workbook.xml')).toContain('<sheet name="Ventas" sheetId="1" r:id="rId1"/>')
    const s = files.get('xl/worksheets/sheet1.xml')!
    expect(s).toContain('Díaz &amp; Hijos &lt;SRL&gt;')
    expect(s).toContain('<c r="A4" s="5"><v>46366</v></c>')
    expect(s).toContain('<c r="C4" s="2"><v>1234</v></c>')
    expect(s).toContain('<c r="D4" s="3"><v>412.5</v></c>')
    expect(s).toContain('<c r="E4" s="4"><v>0.25</v></c>')
    expect(s).toContain('<c r="C6" s="7"><v>1234</v></c>') // total en negrita
    expect(s).toContain('<pane ySplit="3" topLeftCell="A4"') // encabezado fijo
    expect(s).not.toContain('NaN')
  })

  it('columnas más allá de la Z', () => {
    const xml = sheetXml({ name: 'x', columns: Array.from({ length: 28 }, (_, i) => ({ label: `c${i}` })), rows: [] })
    expect(xml).toContain('r="Z1"'); expect(xml).toContain('r="AA1"'); expect(xml).toContain('r="AB1"')
  })
})

describe('documentos de exportación', () => {
  it('resultado por campaña: los totales cierran con los lotes', () => {
    const camp = demo.campaigns.find((c) => c.status === 'En curso')!
    const doc = campaignResultDoc(demo, TODAY, camp.id)
    const lots = doc.sheets[0]
    expect(lots.rows.length).toBe(demo.lots.filter((l) => l.campaignId === camp.id).length)
    const col = (label: string) => lots.columns.findIndex((c) => c.label === label)
    const s = (label: string) => lots.rows.reduce((t, r) => t + ((r[col(label)] as number) ?? 0), 0)
    for (const label of ['Costo total $', 'Directos $', 'Margen $']) expect(Math.abs(s(label) - (lots.total![col(label)] as number))).toBeLessThanOrEqual(lots.rows.length)
    const parts = ['Directos $', 'Arrendamiento $', 'Canon $', 'Indirectos $'].reduce((t, l) => t + (lots.total![col(l)] as number), 0)
    expect(Math.abs(parts - (lots.total![col('Costo total $')] as number))).toBeLessThanOrEqual(4)
    expect(lots.total![col('Costo/ha $')]).toBe(Math.round((lots.total![col('Costo total $')] as number) / (lots.total![col('Sup. (ha)')] as number)))
    // Rubros: los grupos suman el 100 %.
    const groups = doc.sheets[2].rows.filter((r) => r[1] === 'Grupo')
    expect(groups.reduce((t, r) => t + (r[4] as number), 0)).toBeCloseTo(1, 6)
    expect(doc.fileName).toBe(`resultado_${slug(camp.name)}_${TODAY}`)
    // Se convierte a planilla con el encabezado de la empresa.
    const xs = toXSheets(demo, doc)
    expect(xs[0].head![0]).toBe(`${demo.settings.companyName} — Resultado de la ${camp.name}`)
    expect(() => buildXlsx(xs)).not.toThrow()
  })

  it('cuenta corriente: el saldo final es el de la cuenta y los pendientes suman el saldo', () => {
    const idx = buildIndex(demo)
    const c = demo.clients.find((x) => demo.sales.some((s) => s.clientId === x.id && saleBalance(s, idx) > 0))!
    const doc = ledgerDoc(demo, c.id, 'client', TODAY)
    const l = partyLedger(demo, c.id, 'client')
    expect(doc.sheets[0].rows.at(-1)![5]).toBe(l.balance)
    expect(doc.sheets[0].total![5]).toBe(l.balance)
    const pend = doc.sheets[1].total![5] as number
    const expected = demo.sales.filter((s) => s.clientId === c.id).reduce((t, s) => t + saleBalance(s, idx), 0)
    expect(Math.abs(pend - expected)).toBeLessThan(1)
  })

  it('stock: por ubicación cierra con el total por producto', () => {
    const doc = stockDoc(demo, TODAY)
    const byProd = stockByProduct(stockLevels(demo, { asOf: TODAY }))
    const total = [...byProd.values()].reduce((a, b) => a + b, 0)
    expect(Math.abs((doc.sheets[0].total![3] as number) - total)).toBeLessThan(doc.sheets[0].rows.length)
    const bolsas = doc.sheets[0].rows[0][4] as number
    expect(bolsas).toBeCloseTo((doc.sheets[0].rows[0][3] as number) / demo.settings.units.bolsa25Kg, 1)
    expect(doc.sheets.map((s) => s.name)).toEqual(['Por ubicación', 'Por producto', 'Insumos', 'Hacienda'])
  })

  it('ventas: el total en pesos no cuenta las anuladas', () => {
    const list = demo.sales.slice(-40)
    const doc = salesDoc(demo, TODAY, list, 'Ventas de prueba')
    const expected = list.filter((s) => s.status !== 'Anulada').reduce((t, s) => t + saleTotal(s), 0)
    expect(doc.sheets[0].total![12]).toBe(expected)
    expect(doc.sheets[0].rows.length).toBe(40)
    // Ordenadas por fecha.
    const dates = doc.sheets[0].rows.map((r) => r[0] as string)
    expect([...dates].sort()).toEqual(dates)
  })

  it('trazabilidad de una carga: los kilos de las partidas cubren las ventas empacadas', () => {
    const load = demo.loads.find((l) => l.status !== 'Anulada' && l.saleIds.some((id) => demo.sales.find((s) => s.id === id)?.packLines?.length))!
    expect(load).toBeTruthy()
    const doc = loadTraceDoc(demo, load.id, TODAY)!
    expect(doc.sheets.map((s) => s.name)).toEqual(['Carga', 'Papeles', 'Ventas', 'Trazabilidad'])
    const packed = load.saleIds.map((id) => demo.sales.find((s) => s.id === id)!).filter((s) => s.packLines?.length)
    for (const s of packed) {
      const kg = doc.sheets[3].rows.filter((r) => r[0] === s.number).reduce((t, r) => t + (r[5] as number), 0)
      expect(Math.abs(kg - s.packLines!.reduce((t, a) => t + a.kg, 0))).toBeLessThanOrEqual(s.packLines!.length)
    }
    expect(doc.sheets[3].rows.every((r) => r[7])).toBe(true) // siempre hay productor u origen
    expect(loadTraceDoc(demo, 'no-existe', TODAY)).toBeNull()
  })
})

describe('compras, movimientos y cheques', () => {
  const idx = buildIndex(demo)
  it('compras: una fila por compra y totales que cierran', () => {
    const doc = purchasesDoc(demo, TODAY, demo.purchases)
    const sh = doc.sheets[0]
    expect(sh.rows.length).toBe(demo.purchases.length)
    const col = (l: string) => sh.columns.findIndex((c) => c.label === l)
    expect(sh.total![col('Total $')]).toBe(Math.round(demo.purchases.reduce((t, p) => t + purchaseTotal(p), 0)))
    expect(sh.total![col('Saldo $')]).toBe(Math.round(demo.purchases.reduce((t, p) => t + purchaseBalance(p, idx), 0)))
    expect(doc.fileName).toMatch(/^compras_2026-12-10$/)
  })
  it('movimientos: egresos en negativo y el neto en pesos cierra', () => {
    const list = demo.movements.slice(0, 40)
    const sh = movementsDoc(demo, TODAY, list, 'Movimientos').sheets[0]
    expect(sh.rows.length).toBe(40)
    const net = list.reduce((t, m) => t + (m.type === 'ingreso' ? 1 : -1) * mvARS(m), 0)
    const col = sh.columns.findIndex((c) => c.label === 'Importe $')
    expect(Math.abs((sh.total![col] as number) - Math.round(net))).toBeLessThanOrEqual(1)
    const eg = list.findIndex((m) => m.type === 'egreso')
    expect(sh.rows[eg >= 0 ? sh.rows.findIndex((r) => r[2] === 'Egreso') : 0][col] as number).toBeLessThan(0)
  })
  it('cheques: recibidos y emitidos con su estado', () => {
    const sh = chequesDoc(demo, TODAY, demo.cheques).sheets[0]
    expect(sh.rows.length).toBe(demo.cheques.length)
    const dir = sh.columns.findIndex((c) => c.label === 'Dirección')
    expect(new Set(sh.rows.map((r) => r[dir]))).toEqual(new Set(demo.cheques.map((c) => (c.direction === 'recibido' ? 'Recibido' : 'Emitido'))))
    // Los que siguen en cartera dicen hasta cuándo se pueden depositar (30 días después de la fecha de pago).
    const until = sh.columns.findIndex((c) => c.label === 'Depositar hasta')
    const wallet = demo.cheques.find((c) => c.direction === 'recibido' && c.status === 'En cartera')!
    expect(sh.rows.find((r) => r[2] === wallet.number)![until]).toBe(presentBy(wallet))
  })
})

describe('cargas', () => {
  it('una fila por carga; las anuladas no suman kilos', () => {
    const sh = loadsDoc(demo, TODAY, demo.loads).sheets[0]
    expect(sh.rows.length).toBe(demo.loads.length)
    const kgCol = sh.columns.findIndex((c) => c.label === 'Kg')
    expect(sh.total![kgCol]).toBe(demo.loads.filter((l) => l.status !== 'Anulada').reduce((t, l) => t + Math.round(l.kg), 0))
  })
})

describe('clientes y proveedores', () => {
  it('ordena por saldo y suma los totales', () => {
    const doc = partiesDoc('client', '2026-12-10', [
      { name: 'B', ops: 1, kgs: 1000, total: 500, balance: 100, overdue: 0, last: '2026-12-01' },
      { name: 'A', ops: 2, kgs: 2000, total: 900, balance: 400, overdue: 400, last: '' },
    ])
    const sh = doc.sheets[0]
    expect(sh.rows.map((r) => r[0])).toEqual(['A', 'B'])
    expect(sh.total?.slice(6, 11)).toEqual([3, 3000, 1400, 500, 400])
    expect(doc.fileName).toBe('clientes_2026-12-10')
    expect(sh.rows[0].length).toBe(sh.columns.length)
  })
})

describe('precios de mercado', () => {
  it('lista los precios del producto y las ventas contra la referencia', () => {
    const db = createSeed('2026-12-10')
    const pid = db.marketPrices[0].productId
    const doc = pricesDoc(db, '2026-12-10', pid, '2026-06-01')
    const [prices, sales] = doc.sheets
    expect(prices.rows.length).toBe(db.marketPrices.filter((p) => p.productId === pid && p.date >= '2026-06-01' && p.date <= '2026-12-10').length)
    expect(prices.rows.every((r) => (r[0] as string) >= '2026-06-01')).toBe(true)
    expect(String(prices.rows[0][0]) >= String(prices.rows.at(-1)![0])).toBe(true)
    for (const sh of [prices, sales]) for (const r of sh.rows) expect(r.length).toBe(sh.columns.length)
    expect(sales.total?.length).toBe(sales.columns.length)
  })
})

describe('vencimientos', () => {
  it('separa cobros y pagos y marca los vencidos', () => {
    const doc = duesDoc('2026-12-10', [
      { id: '1', kind: 'cobro', refId: 's1', number: 'V-1', party: 'A', dueDate: '2026-12-05', balance: 100, overdue: true },
      { id: '2', kind: 'pago', refId: 'p1', number: 'C-1', party: 'B', dueDate: '2026-12-11', balance: 50, overdue: false },
      { id: '3', kind: 'jornal', refId: 'j1', number: 'J-1', party: 'Cuadrilla', dueDate: '2026-12-10', balance: 20, overdue: false },
    ])
    expect(doc.sheets.map((s) => s.name)).toEqual(['A cobrar', 'A pagar'])
    expect(doc.sheets[0].rows[0][5]).toBe('Vencido hace 5 días')
    expect(doc.sheets[1].rows.map((r) => r[5])).toEqual(['Vence hoy', 'En 1 día'])
    expect(doc.sheets[1].total?.[4]).toBe(70)
  })
})

describe('cuenta corriente con labores y consignaciones', () => {
  it('el contratista tiene sus labores en pendientes y suman el saldo', () => {
    const db = createSeed('2026-12-20')
    const doc = ledgerDoc(db, 'pr-ctr', 'supplier', '2026-12-20')
    const pend = doc.sheets[1]
    expect(pend.rows.length).toBeGreaterThan(0)
    expect(pend.rows.some((r) => String(r[1]).startsWith('Labor'))).toBe(true)
    expect(pend.total?.[5]).toBeCloseTo(4_125_000, 0)
  })
  it('una consignación a liquidar no tiene días de atraso', () => {
    const db = createSeed('2026-12-20')
    const pend = ledgerDoc(db, 'cl-ave', 'client', '2026-12-20').sheets[1]
    const v267 = pend.rows.find((r) => String(r[1]).includes('V-0267'))
    expect(v267?.[6]).toBeNull()
  })
})

/**
 * Ejemplos de los módulos nuevos para la DEMOSTRACIÓN (todo ficticio).
 * Se aplica después de generar la demo y migrarla a la versión actual.
 * Cada fase agrega su propio bloque, sin alterar el stock ni los saldos ya generados
 * salvo donde se indica.
 */
import type { CanonInstallment, Cheque, CrewJob, DB, Employee, FieldTask, InputMove, Lease, Lot, Movement, Sale, Settlement, UnitKey } from './types.ts'
import { rateOn } from '../lib/currency.ts'
import { addDays } from '../lib/format.ts'
import { allocate, openLines, savePackRun, suggestLines, type PackLineInput } from '../lib/packing.ts'
import { deliverLoad, dispatchLoad, saveLoad, suggestRemito, type LoadInput } from '../lib/logistics.ts'
import { herdTotal, saveHerdMove, type HerdInput } from '../lib/herd.ts'

/** Número pseudoaleatorio estable a partir de un texto (para que la demo sea siempre igual). */
export function hash01(s: string) {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return ((h >>> 0) % 10_000) / 10_000
}

export function enrichDemo(db: DB, today: string): DB {
  fase1(db, today)
  fase2(db, today)
  fase3(db, today)
  fase4(db, today)
  fase5(db, today)
  fase6(db, today)
  fase7(db, today)
  fase8(db, today)
  fase9(db, today)
  numberMovements(db)
  fixNegativeBalances(db)
  fase12(db, today)
  return db
}

/** Fase 12: el dueño como usuario de consulta (mira resúmenes; carga Alex) y algo de actividad reciente de cada uno. */
function fase12(db: DB, today: string) {
  db.users.push({ id: 'u-5', name: 'Cristian Blanco (dueño)', email: 'cristian@tiziano-demo.com.ar', role: 'Solo lectura', active: true, lastAccess: today })
  const by = (id: string) => db.users.find((u) => u.id === id)!
  // Sólo días anteriores: la hora de hoy depende de cuándo se abra la demo.
  const recent = <T extends { date: string }>(xs: T[]) => xs.filter((x) => x.date < today).sort((a, b) => b.date.localeCompare(a.date))
  const log: DB['changeLog'] = []
  const add = (date: string, time: string, userId: string, coll: string, kind: 'added' | 'changed', ref: string | undefined, summary: string, id?: string) =>
    log.push({ id: `log-demo-${log.length + 1}`, at: new Date(`${date}T${time}:00-03:00`).toISOString(), userId, userName: by(userId).name, summary, items: [{ coll, id, added: kind === 'added' ? 1 : 0, changed: kind === 'changed' ? 1 : 0, removed: 0, ref }] })
  for (const [i, s] of recent(db.sales).slice(0, 4).entries()) add(s.date, ['17:40', '12:15', '10:05', '16:30'][i], 'u-2', 'sales', 'added', s.number, `Venta ${s.number} nueva y movimiento nuevo`, s.id)
  for (const [i, h] of recent(db.harvests).slice(0, 3).entries()) add(h.date, ['18:20', '19:05', '18:45'][i], 'u-3', 'harvests', 'added', undefined, 'Cosecha nueva', h.id)
  for (const [i, m] of recent(db.movements.filter((x) => x.type === 'egreso' && !x.link)).slice(0, 3).entries()) add(m.date, ['09:10', '11:30', '15:50'][i], 'u-2', 'movements', 'added', m.number, `Movimiento ${m.number} nuevo`, m.id)
  for (const l of recent(db.loads).slice(0, 2)) add(l.date, '07:30', 'u-3', 'loads', 'changed', l.number, `Carga ${l.number} modificada`, l.id)
  const price = recent(db.marketPrices)[0]
  if (price) add(price.date, '08:15', 'u-1', 'marketPrices', 'added', undefined, '3 precios de mercado nuevos')
  db.changeLog = log.sort((a, b) => a.at.localeCompare(b.at))
}

/** Numera los movimientos agregados por las fases de la demo. */
function numberMovements(db: DB) {
  const nums = db.movements.map((m) => Number(m.number.replace(/\D/g, '')) || 0)
  let n = Math.max(0, ...nums)
  for (const m of db.movements.filter((x) => !x.number).sort((a, b) => a.date.localeCompare(b.date))) m.number = `M-${String(++n).padStart(5, '0')}`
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
    // Un contrato por campaña: los pagos van a la campaña que cubren (los que vencen después del cierre
    // de la anterior son adelantos de la siguiente). Así el costo de cada campaña no suma el de otra.
    const camps = [...db.campaigns].sort((a, b) => a.startDate.localeCompare(b.startDate))
    const campOf = (day: string) => camps.find((c, i) => day > (camps[i - 1]?.endDate ?? '0000') && day <= (c.endDate ?? '9999')) ?? current
    const last = pays.at(-1)!
    const future = [1, 2].map((q) => { const d = new Date(last.date + 'T00:00:00'); d.setMonth(d.getMonth() + 3 * q); return d.toISOString().slice(0, 10) })
    const groups = camps.map((c) => ({ c, ms: pays.filter((m) => campOf(m.date).id === c.id) })).filter((g) => g.ms.length || g.c.id === current.id)
    groups.forEach(({ c, ms }, k) => {
      const isCur = c.id === current.id
      const extra = isCur ? future.map((d, i) => ({ id: `cu-sjv-f${i}`, dueDate: d, amount: Math.round(last.amount * 1.06), note: 'Trimestre' })) : []
      const inst = [...ms.map((m, i) => ({ id: `cu-sjv-${k}-${i}`, dueDate: m.date, amount: m.amount, note: 'Trimestre' })), ...extra]
      if (!inst.length) return
      const lease: Lease = {
        id: isCur ? 'ar-sjv' : `ar-sjv-${k}`, number: `ARR-${String(k + 1).padStart(3, '0')}`, direction: 'tomado', partyName: 'Sucesión Iriarte (propietaria, demo)', plotIds: sjvPlots, campaignId: c.id,
        startDate: inst[0].dueDate, endDate: addDays(inst.at(-1)!.dueDate, 89), priceType: 'fijo', currency: 'ARS', installments: inst,
        notes: 'Arrendamiento trimestral, pago por adelantado. Actualización por índice acordado.',
      }
      db.leases.push(lease)
      for (const m of ms) { m.link = { kind: 'lease', id: lease.id }; m.description = 'Arrendamiento San Javier — trimestre' }
      if (isCur) for (const t of db.tenancies) if (sjvPlots.includes(t.plotId)) { t.kind = 'arrendado'; t.leaseId = lease.id }
    })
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
      const c: CanonInstallment = { id: `cn-${f.id}-${i}`, waterRightId: w.id, period: `${Math.floor(d.getMonth() / 3) + 1}º trimestre ${d.getFullYear()}`, dueDate: due, amount, currency: 'ARS' }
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
}

/**
 * Fase 3: cultivos de la zona, siembra completa, insumos con stock, labores, cosecha y stock en campo.
 * Las compras de insumos de la campaña en curso que estaban imputadas directo al lote pasan a ser
 * compras al stock + consumo en una labor, por el mismo importe: el costo de cada lote no cambia.
 */
function fase3(db: DB, today: string) {
  const current = db.campaigns.find((c) => c.status === 'En curso') ?? db.campaigns.at(-1)!
  const min = (a: string, b: string) => (a < b ? a : b)
  const units = db.settings.units

  // Cultivos nuevos
  db.products.push(
    { id: 'p-tri', name: 'Trigo', variety: 'Pan', minStockKg: 0, own: true, line: 'Otros', crop: 'Cereal', ivaRate: 10.5 },
    { id: 'p-gis', name: 'Girasol', variety: 'Semilla bajo contrato', minStockKg: 0, own: true, line: 'Otros', crop: 'Oleaginosa', ivaRate: 10.5 },
  )
  db.suppliers.push({ id: 'pr-ctr', name: 'Servicios Agrícolas Ascasubi (demo)', cuit: '30-71555444-2', city: 'Hilario Ascasubi', phone: '2914 55-0101', email: '', type: 'Contratista', notes: 'Preparación de suelo, siembra y cosecha de granos.', createdAt: `${addDays(today, -400)}T10:00:00.000Z` })
  if (!db.categories.some((c) => /labores contratadas/i.test(c.name))) db.categories.push({ id: 'c-lab', name: 'Labores contratadas', type: 'egreso' })
  const labCat = db.categories.find((c) => /labores contratadas/i.test(c.name))!.id

  // Siembra completa en los lotes de cebolla y zapallo
  for (const l of db.lots) {
    const h = hash01(l.id + 'siembra')
    if (l.productId === 'p-val' || l.productId === 'p-mor') {
      Object.assign(l, { cycle: l.productId === 'p-val' ? 'Tardía' : 'Intermedia', bed: 'Tablón', rowsPerBed: 4, seedKgHa: 4, plantsHa: Math.round((600 + h * 120)) * 1000, seedLot: `${l.productId === 'p-val' ? 'VS14' : 'MOR'}-${(l.sowingDate || today).slice(0, 4)}-0${1 + Math.floor(h * 8)}` })
    } else if (l.productId === 'p-zap') Object.assign(l, { bed: 'Surco', rowsPerBed: 1, seedKgHa: 3, plantsHa: 5000 })
  }

  // Lotes nuevos en El Triunfo: trigo (secano) y girasol semilla bajo contrato (regable)
  const newLot = (id: string, name: string, ha: number, productId: string, sowing: string, status: Lot['status'], yieldKgHa: number, irrigable: boolean, extra: Partial<Lot>) => {
    const plotId = `pl-${id}`
    db.plots.push({ id: plotId, fieldId: 'f-tri', name, hectares: ha, soilType: 'Franco', irrigable, notes: '' })
    db.tenancies.push({ id: `tn-${id}`, plotId, campaignId: current.id, kind: 'propio' })
    const lot: Lot = { id, fieldId: 'f-tri', campaignId: current.id, plotId, name, hectares: ha, productId, sowingDate: sowing, status, expectedYieldKgHa: yieldKgHa, irrigation: irrigable ? 'Gravitacional' : 'Secano', ...extra }
    db.lots.push(lot)
    return lot
  }
  const trigo = newLot('lt-12', 'Lote 3', 25, 'p-tri', addDays(today, -180), 'En cosecha', 4000, false, { bed: 'Plano', seedKgHa: 120, plantsHa: 2_500_000, seedLot: 'Fiscalizada 2026 — partida 118' })
  const girasol = newLot('lt-13', 'Lote 4', 20, 'p-gis', addDays(today, -32), 'Sembrado', 1800, true, {
    bed: 'Surco', rowsPerBed: 1, plantsHa: 55_000, seedLot: 'Líneas provistas por el semillero',
    contract: 'Multiplicación de semilla híbrida para un semillero (demo). Se entrega todo lo cosechado; precio: 1,6 × girasol pizarra Bahía Blanca. El semillero provee la semilla y la asistencia técnica.',
  })
  for (let d = addDays(girasol.sowingDate, 6), i = 0; d <= today; d = addDays(d, 8), i++) db.irrigationTurns.push({ id: `tr-${girasol.id}-${i}`, plotId: girasol.plotId!, date: d, hours: 16 + Math.round(hash01(girasol.id + i) * 4), notes: '' })

  // Catálogo de insumos
  db.inputs.push(
    { id: 'in-sval', name: 'Semilla cebolla Valenciana sintética 14', kind: 'Semilla', unit: 'kg', minStock: 0, notes: '' },
    { id: 'in-smor', name: 'Semilla cebolla Morada', kind: 'Semilla', unit: 'kg', minStock: 0, notes: '' },
    { id: 'in-szap', name: 'Semilla zapallo Anco', kind: 'Semilla', unit: 'kg', minStock: 0, notes: '' },
    { id: 'in-stri', name: 'Semilla de trigo fiscalizada', kind: 'Semilla', unit: 'kg', minStock: 0, notes: '' },
    { id: 'in-dap', name: 'Fosfato diamónico 18-46-0', kind: 'Fertilizante', unit: 'kg', minStock: 2000, notes: '' },
    { id: 'in-urea', name: 'Urea granulada 46-0-0', kind: 'Fertilizante', unit: 'kg', minStock: 3000, notes: '' },
    { id: 'in-oxi', name: 'Herbicida post-emergente (oxifluorfen + ioxinil)', kind: 'Herbicida', unit: 'l', minStock: 20, notes: 'Banda verde. Respetar carencia.' },
    { id: 'in-man', name: 'Mancozeb 80 % (fungicida)', kind: 'Fungicida', unit: 'kg', minStock: 50, notes: '' },
    { id: 'in-gas', name: 'Gasoil', kind: 'Combustible', unit: 'l', minStock: 1000, notes: 'Tanque de 5.000 l en La Esperanza.' },
  )
  const moves: InputMove[] = db.inputMoves
  const tasks: FieldTask[] = db.fieldTasks
  const task = (t: Omit<FieldTask, 'currency' | 'costPerHa' | 'mode' | 'notes'> & Partial<FieldTask>) => { const x: FieldTask = { mode: 'propio', costPerHa: 0, currency: 'ARS', notes: '', ...t }; tasks.push(x); return x }
  const consume = (t: FieldTask, inputId: string, qty: number) => moves.push({ id: `ic-${t.id}-${inputId}`, inputId, date: t.date, qty: -Math.round(qty * 10) / 10, currency: 'ARS', taskId: t.id, lotId: t.lotId, notes: '' })
  const buy = (id: string, inputId: string, date: string, qty: number, unitCost: number, supplierId: string, pay?: { categoryId: string; description: string }) => {
    moves.push({ id, inputId, date, qty, unitCost, currency: 'ARS', supplierId, notes: 'Compra' })
    if (pay) db.movements.push({ id: `m-${id}`, number: '', type: 'egreso', date, amount: Math.round(qty * unitCost), currency: 'ARS', categoryId: pay.categoryId, activity: 'Producción propia', accountId: 'a-gal', method: 'Transferencia', description: pay.description, receipt: `FC A ${4000 + Math.floor(hash01(id) * 900)}`, notes: '', partyId: supplierId, link: { kind: 'input', id }, createdAt: `${date}T11:00:00.000Z` } as Movement)
  }

  // Compras de la campaña en curso imputadas al lote → compra al stock + consumo en la labor
  const lotById = new Map(db.lots.map((l) => [l.id, l]))
  const rules: { re: RegExp; input: (l: Lot) => string; dose: number; kind: FieldTask['kind']; note: string }[] = [
    { re: /semilla de cebolla/i, input: (l) => (l.productId === 'p-mor' ? 'in-smor' : 'in-sval'), dose: 4, kind: 'Siembra', note: 'Siembra en tablones de 4 líneas' },
    { re: /semilla de zapallo/i, input: () => 'in-szap', dose: 3, kind: 'Siembra', note: 'Siembra en surcos' },
    { re: /fosfato/i, input: () => 'in-dap', dose: 300, kind: 'Fertilización', note: 'Fertilización de base' },
    { re: /urea/i, input: () => 'in-urea', dose: 250, kind: 'Fertilización', note: 'Refertilización' },
    { re: /herbicida/i, input: () => 'in-oxi', dose: 6, kind: 'Pulverización', note: 'Herbicida post-emergente' },
    { re: /fungicida/i, input: () => 'in-man', dose: 2.5, kind: 'Pulverización', note: 'Fungicida preventivo' },
  ]
  const conv = db.movements
    .filter((m) => m.lotId && m.type === 'egreso' && lotById.get(m.lotId)?.campaignId === current.id)
    .map((m) => ({ m, lot: lotById.get(m.lotId!)!, rule: rules.find((r) => r.re.test(m.description)) }))
    .filter((x): x is { m: Movement; lot: Lot; rule: (typeof rules)[number] } => !!x.rule)
  // Un precio por insumo (así el costo promedio es exactamente ese precio)
  const price = new Map<string, number>()
  for (const x of conv) {
    const id = x.rule.input(x.lot)
    if (price.has(id)) continue
    const same = conv.filter((y) => y.rule.input(y.lot) === id)
    price.set(id, Math.round(same.reduce((s, y) => s + y.m.amount, 0) / same.reduce((s, y) => s + y.lot.hectares * y.rule.dose, 0)))
  }
  for (const { m, lot, rule } of conv) {
    const inputId = rule.input(lot)
    const p = price.get(inputId)!
    const qty = Math.round((m.amount / p) * 10) / 10
    m.amount = Math.round(qty * p) // la factura coincide con lo que entra al stock
    const entryId = `im-${m.id}`
    moves.push({ id: entryId, inputId, date: m.date, qty, unitCost: p, currency: 'ARS', supplierId: m.partyId, notes: 'Compra' })
    delete m.lotId
    m.link = { kind: 'input', id: entryId }
    const date = min(rule.kind === 'Siembra' && lot.sowingDate >= m.date ? lot.sowingDate : addDays(m.date, 1), today)
    const t = task({ id: `ft-${m.id}`, lotId: lot.id, date, kind: rule.kind, hectares: lot.hectares, notes: rule.note })
    moves.push({ id: `ic-${m.id}`, inputId, date, qty: -qty, currency: 'ARS', taskId: t.id, lotId: lot.id, notes: '' })
    if (rule.kind === 'Siembra') consume(t, 'in-gas', lot.hectares * 12)
  }

  // Compras de insumos que quedan en stock (con su pago)
  const ureaP = price.get('in-urea') ?? 1100
  const dapP = price.get('in-dap') ?? 1300
  buy('im-gas-1', 'in-gas', addDays(today, -200), 4000, 1250, 'pr-ene', { categoryId: 'c-com', description: 'Gasoil 4.000 l — tanque La Esperanza' })
  buy('im-gas-2', 'in-gas', addDays(today, -25), 3000, 1350, 'pr-ene', { categoryId: 'c-com', description: 'Gasoil 3.000 l — tanque La Esperanza' })
  buy('im-stri', 'in-stri', addDays(today, -186), 3000, 620, 'pr-sem', { categoryId: 'c-sem', description: 'Semilla de trigo fiscalizada 3.000 kg' })
  buy('im-urea-x', 'in-urea', addDays(today, -130), 5000, ureaP, 'pr-agq', { categoryId: 'c-fer', description: 'Urea granulada 5.000 kg' })
  buy('im-dap-x', 'in-dap', addDays(today, -36), 3000, dapP, 'pr-agq', { categoryId: 'c-fer', description: 'Fosfato diamónico 3.000 kg' })
  buy('im-man-x', 'in-man', addDays(today, -12), 120, 14_500, 'pr-agq', { categoryId: 'c-agq', description: 'Mancozeb 80 % 120 kg' })
  buy('im-oxi-x', 'in-oxi', addDays(today, -40), 60, price.get('in-oxi') ?? 52_000, 'pr-agq', { categoryId: 'c-agq', description: 'Herbicida post-emergente 60 l' })

  // Labores de contratista (preparación de suelo, siembra y cosecha de granos) y propias
  const payTask = (t: FieldTask, days: number) => {
    const date = min(addDays(t.date, days), today)
    db.movements.push({ id: `m-${t.id}`, number: '', type: 'egreso', date, amount: Math.round(t.hectares * t.costPerHa), currency: 'ARS', categoryId: labCat, activity: 'Producción propia', accountId: 'a-gal', method: 'Transferencia', description: `${t.kind} — ${db.fields.find((f) => f.id === lotById.get(t.lotId)?.fieldId)?.name ?? ''} ${lotById.get(t.lotId)?.name ?? ''} (contratista)`, receipt: `FC B ${700 + Math.floor(hash01(t.id) * 200)}`, notes: '', partyId: 'pr-ctr', link: { kind: 'task', id: t.id }, createdAt: `${date}T12:00:00.000Z` } as Movement)
  }
  for (const l of db.lots.filter((x) => x.campaignId === current.id && x.sowingDate && (x.productId === 'p-val' || x.productId === 'p-mor'))) {
    const t = task({ id: `ft-prep-${l.id}`, lotId: l.id, date: addDays(l.sowingDate, -20), kind: 'Preparación de suelo', mode: 'contratista', contractorId: 'pr-ctr', hectares: l.hectares, costPerHa: 185_000, notes: 'Cincel, rastra y armado de tablones' })
    payTask(t, 12)
  }
  const tSiembraTrigo = task({ id: 'ft-trigo-siembra', lotId: trigo.id, date: trigo.sowingDate, kind: 'Siembra', mode: 'contratista', contractorId: 'pr-ctr', hectares: 25, costPerHa: 95_000, notes: 'Siembra directa a 17,5 cm' })
  consume(tSiembraTrigo, 'in-stri', 25 * 120)
  payTask(tSiembraTrigo, 15)
  const tUreaTrigo = task({ id: 'ft-trigo-urea', lotId: trigo.id, date: addDays(today, -120), kind: 'Fertilización', hectares: 25, notes: 'Urea al macollaje' })
  consume(tUreaTrigo, 'in-urea', 25 * 100)
  consume(tUreaTrigo, 'in-gas', 25 * 4)
  task({ id: 'ft-trigo-cosecha', lotId: trigo.id, date: addDays(today, -5), kind: 'Cosecha', mode: 'contratista', contractorId: 'pr-ctr', hectares: 25, costPerHa: 165_000, notes: 'Cosechadora con tolva; se embolsa en big bags en el campo' })
  const tPrepGir = task({ id: 'ft-gir-prep', lotId: girasol.id, date: addDays(girasol.sowingDate, -15), kind: 'Preparación de suelo', mode: 'contratista', contractorId: 'pr-ctr', hectares: 20, costPerHa: 185_000, notes: 'Rastra y surcado' })
  payTask(tPrepGir, 10)
  const tSiembraGir = task({ id: 'ft-gir-siembra', lotId: girasol.id, date: girasol.sowingDate, kind: 'Siembra', hectares: 20, notes: 'Surcos a 70 cm; hembras y machos según el semillero' })
  consume(tSiembraGir, 'in-dap', 20 * 100)
  consume(tSiembraGir, 'in-gas', 20 * 10)
  const tFung = task({ id: 'ft-fung-lt6', lotId: 'lt-6', date: addDays(today, -6), kind: 'Pulverización', hectares: lotById.get('lt-6')?.hectares ?? 11, notes: 'Fungicida preventivo por humedad' })
  consume(tFung, 'in-man', (lotById.get('lt-6')?.hectares ?? 11) * 2.5)
  consume(tFung, 'in-gas', 30)

  // Cosechas: forma, unidad y calidad; las manuales con cuadrilla
  for (const h of db.harvests) {
    const r = hash01(h.id + 'cosecha')
    const manual = h.productId === 'p-mor' || (h.productId === 'p-val' && r < 0.5)
    h.method = manual ? 'Manual' : 'Mecánica'
    h.unit = manual ? 'bolsa25' : 'bigbag'
    h.unitKg = manual ? units.bolsa25Kg : units.bigBagKg
    h.quality = r < 0.75 ? 'Primera' : 'Mezcla'
    if (manual) h.crewId = r < 0.25 ? 'cr-tol' : 'cr-ben'
  }

  // Trigo cosechado en big bags que quedan en el campo; una parte ya se trasladó al acopio
  db.locations.push({ id: 'l-cam-tri', name: 'Big bags en campo — El Triunfo', kind: 'Campo', fieldId: 'f-tri', format: 'Big bags' })
  db.harvests.push(
    { id: 'h-tri-1', date: addDays(today, -5), lotId: trigo.id, productId: 'p-tri', locationId: 'l-cam-tri', kg: 38_000, notes: '', method: 'Mecánica', unit: 'bigbag', unitKg: units.bigBagKg, quality: 'Primera' },
    { id: 'h-tri-2', date: addDays(today, -2), lotId: trigo.id, productId: 'p-tri', locationId: 'l-cam-tri', kg: 26_500, notes: 'Humedad 14,5 %', method: 'Mecánica', unit: 'bigbag', unitKg: units.bigBagKg, quality: 'Segunda' },
  )
  db.adjustments.push(
    { id: 'aj-tri-tf-1', date: addDays(today, -1), productId: 'p-tri', locationId: 'l-cam-tri', kg: -30_000, reason: 'Traslado a Galpón Central de acopio', kind: 'traslado', transferId: 'tf-tri-1' },
    { id: 'aj-tri-tf-2', date: addDays(today, -1), productId: 'p-tri', locationId: 'l-aco', kg: 30_000, reason: 'Traslado desde Big bags en campo — El Triunfo', kind: 'traslado', transferId: 'tf-tri-1' },
    { id: 'aj-tri-merma', date: addDays(today, -1), productId: 'p-tri', locationId: 'l-cam-tri', kg: -400, reason: 'Merma por big bags rotos', kind: 'merma' },
  )
}

/**
 * Fase 4: personal permanente (encargado y tractorista mensuales, regador por jornal) con sus
 * liquidaciones y anticipos, cuadrilla de cosecha a destajo por bolsa, un anticipo sin descontar
 * y una liquidación de la cuadrilla del galpón pendiente de pago.
 * Los sueldos que la demo pagaba en un solo movimiento se reparten en liquidaciones (mismo total).
 */
function fase4(db: DB, today: string) {
  const min = (a: string, b: string) => (a < b ? a : b)
  const r100 = (n: number, step = 1000) => Math.round(n / step) * step
  const lastDayOf = (ym: string) => { const [y, m] = ym.split('-').map(Number); return `${ym}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}` }
  const prevYm = (iso: string) => { const d = new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 2, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` }
  const campaignOn = (iso: string) => db.campaigns.find((c) => c.startDate <= iso && iso <= c.endDate)
  const onionLots = (cid?: string) => db.lots.filter((l) => l.campaignId === cid && (l.productId === 'p-val' || l.productId === 'p-mor'))
  const pays = db.movements.filter((m) => m.categoryId === 'c-sue' && /personal permanente/.test(m.description)).sort((a, b) => a.date.localeCompare(b.date))
  if (!pays.length) return
  const last = pays.at(-1)!.amount
  const employees: Employee[] = [
    { id: 'em-enc', name: 'Ramón Gutiérrez', cuil: '20-23456781-4', phone: '02928 15-41-1100', position: 'Encargado', pay: 'mensual', salary: r100(last * 0.4), startDate: '2018-03-01', active: true, notes: 'Encargado general de La Esperanza.' },
    { id: 'em-tra', name: 'Héctor Paz', cuil: '20-28765432-9', phone: '02928 15-41-2200', position: 'Tractorista', pay: 'mensual', salary: r100(last * 0.33), startDate: '2021-08-02', active: true, notes: '' },
    { id: 'em-reg', name: 'Luis Ojeda', cuil: '20-35111222-6', phone: '02928 15-41-3300', position: 'Regador', pay: 'jornal', salary: r100((last * 0.27) / 22, 500), startDate: '2023-10-01', active: true, notes: 'Cobra por día trabajado; se liquida a fin de mes.' },
  ]
  db.employees.push(...employees)
  let sNo = 0
  const settle = (x: Omit<Settlement, 'number' | 'notes' | 'deductions' | 'extras'> & { notes?: string }) => {
    const st: Settlement = { extras: 0, deductions: 0, notes: '', ...x, number: `L-${String(++sNo).padStart(4, '0')}` }
    db.settlements.push(st)
    return st
  }
  const payOf = (st: Settlement, date: string, amount: number, who: string, account = 'a-nac', method: Movement['method'] = 'Transferencia', crew = false) =>
    db.movements.push({ id: `m-${st.id}`, number: '', type: 'egreso', date, amount, currency: 'ARS', categoryId: crew ? 'c-cua' : 'c-sue', activity: crew ? 'Cuadrillas' : st.lotId || st.campaignId ? 'Producción propia' : 'Administración', accountId: account, method, description: `Liquidación ${st.number} — ${who}`, receipt: '', notes: 'Incluye cargas sociales.', link: { kind: 'settlement', id: st.id }, createdAt: `${date}T10:00:00.000Z` } as Movement)
  const advance = (id: string, targetId: string, who: string, date: string, amount: number, notes = '', account = 'a-caja', crew = false) => {
    db.movements.push({ id, number: '', type: 'egreso', date, amount, currency: 'ARS', categoryId: crew ? 'c-cua' : 'c-sue', activity: crew ? 'Cuadrillas' : 'Administración', accountId: account, method: account === 'a-caja' ? 'Efectivo' : 'Transferencia', description: `Anticipo a ${who}`, receipt: '', notes, link: { kind: 'advance', id: targetId }, createdAt: `${date}T09:00:00.000Z` } as Movement)
    return id
  }

  for (const m of pays) {
    const ym = prevYm(m.date)
    const from = `${ym}-01`, to = lastDayOf(ym)
    const cp = campaignOn(`${ym}-15`)
    // Encargado: a veces pide un adelanto a mitad de mes.
    const enc = Math.round(m.amount * 0.4)
    const adv = hash01(m.id + 'adv') < 0.5 && `${ym}-20` < today ? [advance(`adv-${m.id}`, 'em-enc', 'Ramón Gutiérrez', `${ym}-20`, r100(enc * 0.15, 10_000), 'Adelanto de quincena')] : []
    const advAmt = adv.length ? r100(enc * 0.15, 10_000) : 0
    payOf(settle({ id: `st-enc-${ym}`, date: m.date, from, to, employeeId: 'em-enc', jobs: [], salary: enc, advanceIds: adv }), m.date, enc - advAmt, 'Ramón Gutiérrez')
    // Tractorista: su sueldo se prorratea entre los lotes de la campaña.
    const tra = Math.round(m.amount * 0.33)
    payOf(settle({ id: `st-tra-${ym}`, date: m.date, from, to, employeeId: 'em-tra', jobs: [], salary: tra, advanceIds: [], campaignId: cp?.id }), m.date, tra, 'Héctor Paz')
    // Regador: días trabajados del mes, imputados a un lote de cebolla de la campaña.
    const lots = onionLots(cp?.id)
    const rate = r100((m.amount * 0.27) / 22, 500)
    const job: CrewJob = { id: `cj-reg-${ym}`, date: to, crewId: '', employeeId: 'em-reg', lotId: lots.length ? lots[Number(ym.slice(5)) % lots.length].id : '', task: 'Riego — turnos del mes', workers: 1, days: 22, rate, basis: 'jornal', notes: '' }
    db.crewJobs.push(job)
    payOf(settle({ id: `st-reg-${ym}`, date: m.date, from, to, employeeId: 'em-reg', jobs: [{ jobId: job.id, amount: 22 * rate }], salary: 0, advanceIds: [] }), m.date, 22 * rate, 'Luis Ojeda')
  }
  db.movements = db.movements.filter((m) => !pays.includes(m))

  // Días del regador en el mes en curso: todavía sin liquidar.
  const day = Number(today.slice(8))
  if (day >= 3) {
    const cp = campaignOn(today)
    const lots = onionLots(cp?.id)
    db.crewJobs.push({ id: 'cj-reg-cur', date: today, crewId: '', employeeId: 'em-reg', lotId: lots[0]?.id ?? '', task: 'Riego — turnos del mes', workers: 1, days: Math.max(1, Math.round((day * 5) / 7)), rate: employees[2].salary, basis: 'jornal', notes: '' })
  }

  // Cuadrilla Benítez cobra la cosecha por bolsa: los trabajos de cosecha pasan a destajo (mismo total).
  const ben = db.crews.find((c) => c.id === 'cr-ben')
  if (ben) {
    ben.basis = 'bolsa'
    ben.unitRate = 700
    for (const j of db.crewJobs.filter((x) => x.crewId === 'cr-ben' && /Cosecha/.test(x.task))) {
      const total = j.workers * j.days * j.rate
      const qty = Math.max(1, Math.round(total / 700))
      const paid = db.movements.filter((m) => m.link?.kind === 'crewJob' && m.link.id === j.id)
      j.basis = 'bolsa'; j.qty = qty; j.rate = 700; j.days = 1
      if (paid.length === 1) paid[0].amount = qty * 700
      paid.forEach((m) => { m.notes = `${qty.toLocaleString('es-AR')} bolsas × $ 700` })
    }
  }
  // Anticipo a la cuadrilla de carpida, todavía sin descontar.
  if (db.crews.some((c) => c.id === 'cr-tol')) advance('adv-tol', 'cr-tol', 'Cuadrilla Los Toldos', addDays(today, -6), 350_000, 'Adelanto de la semana', 'a-caja', true)
  // Cuadrilla del galpón: anticipo + liquidación de sus trabajos pendientes, sin pagar todavía.
  const paidJobs = new Set(db.movements.filter((m) => m.link?.kind === 'crewJob').map((m) => m.link!.id))
  const gal = db.crews.find((c) => c.id === 'cr-gal')
  if (gal && !db.crewJobs.some((j) => j.crewId === 'cr-gal' && !paidJobs.has(j.id))) {
    db.crewJobs.push({ id: 'cj-gal-demo', date: addDays(today, -3), crewId: 'cr-gal', lotId: '', task: 'Embolsado y clasificación en galpón', workers: 7, days: 3, rate: gal.dailyRate, notes: '' })
  }
  const galJobs = db.crewJobs.filter((j) => j.crewId === 'cr-gal' && !paidJobs.has(j.id))
  if (galJobs.length) {
    const total = galJobs.reduce((s, j) => s + Math.round(j.workers * j.days * j.rate), 0)
    const first = galJobs.reduce((m, j) => (j.date < m ? j.date : m), today)
    const advId = advance('adv-gal', 'cr-gal', 'Cuadrilla Galpón', min(addDays(first, 1), today), r100(total * 0.3, 10_000), 'Adelanto a cuenta', 'a-caja', true)
    settle({ id: 'st-gal', date: today, from: first, to: today, crewId: 'cr-gal', jobs: galJobs.map((j) => ({ jobId: j.id, amount: Math.round(j.workers * j.days * j.rate) })), salary: 0, advanceIds: [advId] })
  }
  db.settlements.sort((a, b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number))
}

/**
 * Fase 5: comercial. El puesto del Mercado Central vende en consignación (con liquidación, comisión y gastos),
 * un comprador de Brasil, compras a productores con condición y RENSPA, anticipos y un cobro a cuenta.
 */
function fase5(db: DB, today: string) {
  const collectedOf = (id: string) => db.movements.filter((m) => m.link?.kind === 'sale' && m.link.id === id && m.type === 'ingreso').reduce((t, m) => t + m.amount, 0)
  const setType = (id: string, type: string, notes?: string) => { const c = db.clients.find((x) => x.id === id); if (c) { c.type = type; if (notes) c.notes = notes } }
  setType('cl-ave', 'Mercado concentrador', 'Puesto en el Mercado Central de Buenos Aires. Vende en consignación: 10 % de comisión más flete y descarga.')
  setType('cl-tre', 'Supermercado')
  setType('cl-ald', 'Verdulería / minorista')
  setType('cl-atl', 'Exportador')

  // Consignaciones: las ya cobradas se liquidan por lo que se cobró (el neto); las dos últimas sin cobrar quedan a liquidar.
  const ave = db.sales.filter((s) => s.clientId === 'cl-ave' && s.status !== 'Anulada' && s.currency !== 'USD').sort((a, b) => a.date.localeCompare(b.date))
  const pendingIds = new Set(ave.filter((s) => collectedOf(s.id) === 0).slice(-2).map((s) => s.id))
  let n = 4100
  for (const s of ave) {
    s.saleType = 'Consignación'
    if (pendingIds.has(s.id)) { s.consignment = { commissionPct: 10, charges: 0 }; s.dueDate = addDays(s.date, 10); continue }
    const total = Math.round(s.kg * s.pricePerKg)
    const kgSold = hash01(s.id + 'mz') < 0.4 ? Math.round(s.kg * (0.97 + hash01(s.id + 'k') * 0.02)) : s.kg
    // Precio obtenido tal que el neto (bruto − 10 % − gastos) sea el total original; los gastos absorben el redondeo.
    const target = Math.round((s.kg * (6 + hash01(s.id + 'g') * 4)) / 100) * 100
    s.pricePerKg = Math.round(((total + target) / (kgSold * 0.9)) * 100) / 100
    const charges = Math.round(kgSold * s.pricePerKg * 0.9 - total)
    const settled = addDays(s.date, 6 + Math.floor(hash01(s.id + 'd') * 6))
    s.consignment = { commissionPct: 10, charges, settledDate: settled < today ? settled : today, number: `LP 0003-${String(++n).padStart(8, '0')}`, kgSold }
  }

  // Comprador de Brasil: la última exportación que no está facturada pasa a él, con destino.
  db.clients.push({ id: 'cl-bra', name: 'Hortifruti Paulista Ltda. (demo)', cuit: '', city: 'São Paulo, Brasil', phone: '+55 11 3643-0000', email: '', type: 'Comprador del exterior', notes: 'Compra cebolla calibre 3 y 4 por camión completo, en dólares. Recibe en el CEAGESP.', createdAt: `${addDays(today, -200)}T10:00:00.000Z` })
  const exports = db.sales.filter((s) => s.currency === 'USD' && s.clientId === 'cl-atl').sort((a, b) => a.date.localeCompare(b.date))
  for (const s of exports) { s.saleType = 'Exportación'; s.destination = hash01(s.id + 'dst') < 0.5 ? 'Brasil — São Paulo (CEAGESP)' : 'Brasil — Porto Alegre (CEASA)' }
  const toBra = [...exports].reverse().find((s) => !db.invoices.some((i) => i.saleId === s.id))
  if (toBra) {
    toBra.clientId = 'cl-bra'
    toBra.destination = 'Brasil — São Paulo (CEAGESP)'
    for (const m of db.movements) if (m.link?.id === toBra.id && m.partyId) m.partyId = 'cl-bra'
  }

  // Compras a productores: cómo se compra, condiciones de pago y origen (RENSPA).
  const origin: Record<string, { condition: 'A granel en el campo' | 'Embolsada en el campo' | 'Puesta en galpón'; renspa: string; place: string }> = {
    'pr-fer': { condition: 'A granel en el campo', renspa: '06.876.0.01234/00', place: 'Chacra Los Álamos — Mayor Buratovich' },
    'pr-sbl': { condition: 'Embolsada en el campo', renspa: '06.876.0.04521/00', place: 'Establecimiento San Blas — Hilario Ascasubi' },
    'pr-cuy': { condition: 'Puesta en galpón', renspa: '70.084.0.00877/00', place: 'Finca Pocito — San Juan' },
    'pr-pap': { condition: 'Puesta en galpón', renspa: '06.077.0.00310/00', place: 'Balcarce' },
  }
  for (const p of db.purchases) {
    const o = origin[p.supplierId]
    if (!o) continue
    p.condition = o.condition
    p.origin = { renspa: o.renspa, place: o.place }
    const days = Math.round((Date.parse(p.dueDate) - Date.parse(p.date)) / 86_400_000)
    p.terms = days <= 0 ? 'Contado' : days <= 35 ? 'A 30 días' : 'Cheque a 60 días'
  }

  const at = (d: string) => `${d}T12:00:00.000Z`
  const mv = (x: Partial<Movement> & Pick<Movement, 'id' | 'type' | 'date' | 'amount' | 'description' | 'link' | 'partyId'>): Movement =>
    ({ number: '', currency: 'ARS', categoryId: x.type === 'ingreso' ? 'c-vcb' : 'c-mer', activity: 'Reventa de cebolla', accountId: 'a-nac', method: 'Transferencia', receipt: '', notes: '', createdAt: at(x.date), ...x }) as Movement
  // Anticipo a Ferraro ya imputado a su última compra con saldo, y otro dado hace 20 días, todavía a cuenta.
  const fer = db.purchases.filter((p) => p.supplierId === 'pr-fer').sort((a, b) => b.date.localeCompare(a.date))
  const paidOf = (id: string) => db.movements.filter((m) => m.link?.kind === 'purchase' && m.link.id === id).reduce((t, m) => t + m.amount, 0)
  const target = fer.find((p) => Math.round(p.kg * p.pricePerKg + p.freight + p.extraCosts) - paidOf(p.id) > 3_000_000 && p.currency !== 'USD')
  if (target) {
    target.terms = '50 % de anticipo y saldo a 30 días'
    const amount = Math.floor(Math.min(target.kg * target.pricePerKg * 0.5, Math.round(target.kg * target.pricePerKg + target.freight + target.extraCosts) - paidOf(target.id)) / 10_000) * 10_000
    db.movements.push(mv({ id: 'm-ant-fer1', type: 'egreso', date: addDays(target.date, -12), amount, description: `Anticipo a Hnos. Ferraro — Productores — imputado a compra ${target.number}`, link: { kind: 'purchase', id: target.id }, partyId: 'pr-fer', receipt: 'Transf. 88412' }))
  }
  db.movements.push(mv({ id: 'm-ant-fer2', type: 'egreso', date: addDays(today, -20), amount: 3_500_000, description: 'Anticipo a Hnos. Ferraro — Productores', link: { kind: 'onAccount', id: 'pr-fer' }, partyId: 'pr-fer', receipt: 'Transf. 90127', notes: 'A cuenta de la cebolla del lote 4 (cosecha de marzo).' }))
  // Cobro a cuenta de Distribuidora Del Sur (adelanto para el próximo camión).
  db.movements.push(mv({ id: 'm-acta-sur', type: 'ingreso', date: addDays(today, -4), amount: 1_800_000, description: 'Cobro a cuenta de Distribuidora Del Sur S.R.L.', link: { kind: 'onAccount', id: 'cl-sur' }, partyId: 'cl-sur', receipt: 'Transf. 55310' }))
}

/**
 * Fase 6: galpón de empaque. Antes de cada venta desde el galpón se empaca lo necesario: lo del mercado interno
 * sale de los lotes propios guardados en el galpón; lo de exportación, de compras a productores (con RENSPA).
 * Cada venta queda vinculada a sus partidas (trazabilidad). La última partida queda con mercadería sin vender.
 */
function fase6(db: DB, today: string) {
  if (!db.packRuns) db.packRuns = []
  const P = 'p-val', GALPON = 'l-emp'
  const from0 = addDays(today, -70)
  // Stock más bajo que tendrá una ubicación desde una fecha en adelante (para no dejar stock negativo en ningún momento).
  const minFrom = (loc: string, day: string) => {
    const ev: [string, number][] = []
    for (const h of db.harvests) if (h.productId === P && h.locationId === loc) ev.push([h.date, h.kg])
    for (const x of db.purchases) if (x.productId === P && x.locationId === loc) ev.push([x.date, x.kg])
    for (const x of db.sales) if (x.productId === P && x.locationId === loc && x.status !== 'Anulada') ev.push([x.date, -x.kg])
    for (const a of db.adjustments) if (a.productId === P && a.locationId === loc) ev.push([a.date, a.kg])
    ev.sort((a, b) => a[0].localeCompare(b[0]))
    let lvl = 0, min = Infinity
    for (let i = 0; i < ev.length; i++) {
      lvl += ev[i][1]
      const endOfDay = i === ev.length - 1 || ev[i + 1][0] !== ev[i][0]
      if (endOfDay && ev[i][0] >= day) min = Math.min(min, lvl)
    }
    return min === Infinity ? lvl : min
  }
  const lots = db.lots.filter((l) => l.productId === P && db.harvests.some((h) => h.lotId === l.id && h.locationId === GALPON))
  const bags = (kg: number, size: number) => Math.max(1, Math.floor(kg / size))
  const domestic = (kgIn: number, seed: string): PackLineInput[] => {
    const j = (k: string) => 1 + (hash01(seed + k) - 0.5) * 0.12
    return [
      { caliber: 'Calibre 3', quality: 'Primera', market: 'Mercado interno', unit: 'bolsa20', unitKg: 20, units: bags(kgIn * 0.38 * j('3'), 20) },
      { caliber: 'Calibre 4', quality: 'Primera', market: 'Mercado interno', unit: 'bolsa20', unitKg: 20, units: bags(kgIn * 0.22 * j('4'), 20) },
      { caliber: 'Calibre 2', quality: 'Primera', market: 'Mercado interno', unit: 'bolsa20', unitKg: 20, units: bags(kgIn * 0.15 * j('2'), 20) },
      { caliber: 'Mixta', quality: 'Segunda', market: 'Mercado interno', unit: 'bolsa20', unitKg: 20, units: bags(kgIn * 0.07 * j('m'), 20) },
    ]
  }
  const exportLines = (kgIn: number, seed: string): PackLineInput[] => {
    const j = (k: string) => 1 + (hash01(seed + k) - 0.5) * 0.1
    return [
      { caliber: 'Calibre 3', quality: 'Primera', market: 'Exportación', unit: 'bolsa25', unitKg: 25, units: bags(kgIn * 0.5 * j('3'), 25) },
      { caliber: 'Calibre 4', quality: 'Primera', market: 'Exportación', unit: 'bolsa25', unitKg: 25, units: bags(kgIn * 0.3 * j('4'), 25) },
      { caliber: 'Calibre 2', quality: 'Primera', market: 'Mercado interno', unit: 'bolsa20', unitKg: 20, units: bags(kgIn * 0.05 * j('2'), 20) },
    ]
  }
  const pack = (day: string, kgIn: number, market: 'Mercado interno' | 'Exportación', n: number) => {
    const seed = `pk${n}${day}`
    const lines = market === 'Exportación' ? exportLines(kgIn, seed) : domestic(kgIn, seed)
    const packed = lines.reduce((t, l) => t + l.units * l.unitKg, 0)
    const discardKg = Math.round((kgIn - packed) * (0.55 + hash01(seed + 'd') * 0.15) / 10) * 10
    // Exportación: de la última compra a un productor (con RENSPA) que alcance; si no, de un lote propio.
    if (market === 'Exportación') {
      const pu = db.purchases.filter((x) => x.productId === P && x.date <= day && x.origin?.renspa && minFrom(x.locationId, day) >= kgIn).sort((a, b) => b.date.localeCompare(a.date))[0]
      if (pu) {
        try { return savePackRun(db, { date: day, productId: P, fromLocationId: pu.locationId, locationId: GALPON, kgIn, origin: { kind: 'purchase', purchaseId: pu.id }, lines, discardKg, notes: `Exportación a Brasil · ${pu.condition?.toLowerCase() ?? ''}`.trim() }) } catch { /* sigue con un lote propio */ }
      }
    }
    if (!lots.length || minFrom(GALPON, day) < kgIn - packed + 1) return undefined
    const lot = lots[n % lots.length]
    try {
      return savePackRun(db, { date: day, productId: P, fromLocationId: GALPON, locationId: GALPON, kgIn, origin: { kind: 'lot', lotId: lot.id }, lines, discardKg, notes: hash01(seed + 'n') < 0.3 ? 'Algo de brotado en la punta de la pila.' : '' })
    } catch { return undefined }
  }

  const sales = db.sales.filter((x) => x.productId === P && x.locationId === GALPON && x.status !== 'Anulada' && x.date >= from0).sort((a, b) => a.date.localeCompare(b.date))
  let n = 0
  for (const sale of sales) {
    const market = sale.saleType === 'Exportación' ? 'Exportación' : 'Mercado interno'
    const open = openLines(db, { productId: P, locationId: GALPON }).filter((l) => l.run.date <= sale.date && l.line.market === market)
    const have = open.reduce((t, l) => t + l.remaining, 0)
    if (have < sale.kg) {
      const need = sale.kg - have
      const kgIn = Math.ceil(need / (market === 'Exportación' ? 0.78 : 0.8) / 500) * 500 + (market === 'Exportación' ? 0 : 1500)
      pack(addDays(sale.date, -(1 + Math.floor(hash01(sale.id + 'pk') * 3))), kgIn, market, n++)
    }
    const lines = openLines(db, { productId: P, locationId: GALPON }).filter((l) => l.run.date <= sale.date)
    const alloc = allocate(suggestLines(lines, sale.kg, market), sale.kg)
    if (alloc.length) sale.packLines = alloc
  }
  // Una partida de exportación recién empacada, todavía sin vender (para ver el stock empacado).
  pack(addDays(today, -2), 6000, 'Exportación', n)
}

/**
 * Fase 7: cargas de los últimos 45 días con camión, chofer, flete y papeles. Casi todas completas; una
 * salió sin DTV-e, la de hoy no tiene el DTV-e, y una de exportación programada todavía no tiene los
 * certificados. Fletes a nuestro cargo pagados, salvo los dos últimos.
 */
function fase7(db: DB, today: string) {
  if (!db.loads) db.loads = []
  if (!db.suppliers.some((s) => s.id === 'pr-tra2')) {
    db.suppliers.push({ id: 'pr-tra2', name: 'Logística Patagones S.R.L.', cuit: '30-71000012-3', city: 'Carmen de Patagones, Bs. As.', phone: '02920 46-2280', email: 'logpatagones-demo@mail.com', type: 'Fletes', notes: 'Semis con lona para bolsas. Viajes a Neuquén, Mendoza y Buenos Aires.', createdAt: `${addDays(today, -200)}T10:00:00.000Z` })
  }
  const crews = [
    { carrierId: 'pr-tra', driver: 'Héctor Ramírez', driverDni: '23456789', truck: 'AE 482 KT', trailer: 'AD 913 PL' },
    { carrierId: 'pr-tra2', driver: 'Carlos Benítez', driverDni: '30111222', truck: 'AF 077 BN', trailer: 'AC 560 RT' },
    { carrierId: 'pr-tra', driver: 'Julio Sosa', driverDni: '27890123', truck: 'AB 205 QX', trailer: 'MZR 418' },
    { carrierId: 'pr-tra2', driver: 'Raúl Medina', driverDni: '25333444', truck: 'KLM 734', trailer: 'AA 318 FG' },
  ]
  const locName = (id: string) => db.locations.find((l) => l.id === id)?.name ?? ''
  const perKg = (dest: string) => (/Neuquén/.test(dest) ? 26 : /Mendoza/.test(dest) ? 34 : /Viedma/.test(dest) ? 12 : /Avellaneda|La Plata|Buenos Aires/.test(dest) ? 30 : 15)
  const groups = new Map<string, Sale[]>()
  for (const s of db.sales.filter((x) => x.status !== 'Anulada' && x.date >= addDays(today, -45)).sort((a, b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number))) {
    const k = `${s.date}|${s.clientId}|${s.locationId}`
    groups.set(k, [...(groups.get(k) ?? []), s])
  }
  let i = 0
  for (const sales of groups.values()) {
    const s0 = sales[0]
    const cli = db.clients.find((c) => c.id === s0.clientId)
    const exp = s0.saleType === 'Exportación'
    const kgT = sales.reduce((t, s) => t + s.kg, 0)
    const expenses = sales.reduce((t, s) => t + s.expenses, 0)
    const dest = s0.destination ?? cli?.city ?? ''
    const pickup = s0.clientId === 'cl-sur' // el cliente de Bahía Blanca retira con su camión
    const c = crews[i % crews.length]
    const freight: LoadInput['freight'] = exp ? { amount: Math.round(kgT * 0.45), currency: 'USD', fxRate: s0.fxRate ?? rateOn(db.fxRates, s0.date)?.rate ?? 1000, payer: 'Cliente' }
      : pickup ? { amount: 0, currency: 'ARS', payer: 'Cliente' }
        : expenses > 0 ? { amount: expenses, currency: 'ARS', payer: 'Nosotros', inSale: true }
          : { amount: Math.round((kgT * perKg(dest)) / 1000) * 1000, currency: 'ARS', payer: 'Nosotros' }
    const isToday = s0.date >= addDays(today, -1) && s0.status === 'Pendiente de entrega'
    const date = isToday ? (s0.date === today ? addDays(today, 1) : today) : s0.date
    const docs: LoadInput['docs'] = {
      remito: { number: suggestRemito(db, sales.map((s) => s.id)), date },
      dtve: { number: `26-${4810230 + i * 137}`, date },
      ...(exp ? { origen: { number: `COD 2026-${1500 + i}`, date }, fito: { number: `CFE ${73000 + i}/2026`, date } } : {}),
    }
    // La carga de hoy sin DTV-e todavía; una que ya salió sin DTV-e.
    if (date === today || s0.date === addDays(today, -5)) delete docs.dtve
    const l = saveLoad(db, {
      date, ...(pickup ? { carrier: 'Retira el cliente', driver: 'Mario Quiroga', driverDni: '28456123', truck: 'AD 744 TS' } : c),
      originLocationId: s0.locationId, origin: locName(s0.locationId), destination: dest,
      saleIds: sales.map((s) => s.id), kg: kgT, units: s0.unit !== 'kg' ? Math.round(kgT / (s0.unitKg || 1)) : undefined, unit: s0.unit !== 'kg' ? s0.unit : undefined,
      freight, docs, notes: exp ? 'Cruce por Paso de los Libres. Precinto aduanero en el galpón.' : '',
    })
    i++
    if (l.date < today) {
      dispatchLoad(db, l.id, l.date, true)
      if (l.date <= addDays(today, -4)) deliverLoad(db, l.id, addDays(l.date, exp ? 4 : /Neuquén|Mendoza|Avellaneda|La Plata/.test(dest) ? 2 : 1))
    }
    // Fletes a nuestro cargo: pagados al transportista a la semana, salvo los más recientes.
    if (freight.payer === 'Nosotros' && !freight.inSale && freight.amount > 0 && l.date <= addDays(today, -8)) {
      db.movements.push({
        id: `m-flete-${l.id}`, number: '', type: 'egreso', date: addDays(l.date, 7), amount: freight.amount, currency: 'ARS', categoryId: 'c-fle', activity: s0.activity,
        accountId: 'a-gal', method: 'Transferencia', description: `Flete carga ${l.number} — ${db.suppliers.find((x) => x.id === l.carrierId)?.name ?? ''}`, receipt: '', notes: '',
        link: { kind: 'load', id: l.id }, partyId: l.carrierId, createdAt: `${addDays(l.date, 7)}T12:00:00.000Z`,
      } as Movement)
    }
  }
  // Exportación programada para pasado mañana: falta el certificado de origen y el fitosanitario.
  saveLoad(db, {
    date: addDays(today, 2), ...crews[1], originLocationId: 'l-emp', origin: locName('l-emp'), destination: 'Brasil — São Paulo (CEAGESP)',
    saleIds: [], kg: 4_650, units: 186, unit: 'bolsa25', export: true,
    freight: { amount: 2_100, currency: 'USD', fxRate: rateOn(db.fxRates, today)?.rate ?? 1000, payer: 'Cliente' },
    docs: { remito: { number: 'R-0302', date: addDays(today, 2) } }, notes: 'Partida E-0012, calibres 3 y 4 en bolsa de 25 kg. Falta confirmar la venta con el cliente.',
  })
}

/**
 * Fase 8: un rodeo de cría y recría en La Esperanza y El Triunfo, desde hace 13 meses: existencia
 * inicial, destete y recría, traslado, compra de toros, nacimientos de primavera, muertes con causa y
 * tres ventas (frigorífico, remate feria y consignataria). La última venta todavía no se cobró.
 */
function fase8(db: DB, today: string) {
  if (!db.herdMoves) db.herdMoves = []
  if (!db.settings.businessRoles.includes('ganadero')) db.settings.businessRoles.push('ganadero')
  const created = `${addDays(today, -400)}T10:00:00.000Z`
  if (!db.clients.some((c) => c.id === 'cl-fri')) db.clients.push({ id: 'cl-fri', name: 'Frigorífico Río Colorado S.A.', cuit: '30-71000021-2', city: 'Río Colorado, Río Negro', phone: '02931 43-2100', email: 'compras-frc-demo@mail.com', type: 'Frigorífico', notes: 'Compra novillos al gancho y en pie. Paga a 30 días.', createdAt: created })
  if (!db.clients.some((c) => c.id === 'cl-cgm')) db.clients.push({ id: 'cl-cgm', name: 'Consignataria Ganadera Médanos', cuit: '30-71000034-4', city: 'Médanos, Villarino', phone: '0291 492-1180', email: 'remates-cgm-demo@mail.com', type: 'Consignataria de hacienda', notes: 'Remate feria mensual en Médanos. Comisión 4 %.', createdAt: created })
  if (!db.suppliers.some((s) => s.id === 'pr-cab')) db.suppliers.push({ id: 'pr-cab', name: 'Cabaña Los Médanos', cuit: '20-22000045-6', city: 'Médanos, Villarino', phone: '0291 492-0455', email: 'cabana-lm-demo@mail.com', type: 'Hacienda', notes: 'Toros Angus con servicio evaluado.', createdAt: created })
  const day = (n: number) => addDays(today, -n)
  const add = (x: Partial<HerdInput> & Pick<HerdInput, 'date' | 'kind' | 'fieldId' | 'category' | 'heads'>) => saveHerdMove(db, { notes: '', ...x })
  const E = 'f-esp', T = 'f-tri'
  // Existencia inicial (hace 13 meses).
  const d0 = day(395)
  for (const [f, c, n] of [[E, 'Vacas', 118], [E, 'Vaquillonas', 24], [E, 'Toros', 5], [E, 'Terneros', 50], [E, 'Terneras', 47], [T, 'Novillos', 40], [T, 'Novillitos', 12]] as const) add({ date: d0, kind: 'Existencia inicial', fieldId: f, category: c, heads: n })
  add({ date: day(360), kind: 'Muerte', fieldId: E, category: 'Terneros', heads: 1, cause: 'Enfermedad', notes: 'Diarrea neonatal tardía.' })
  // Destete de otoño y traslado de los machos a recría en El Triunfo.
  add({ date: day(270), kind: 'Cambio de categoría', fieldId: E, category: 'Terneros', toCategory: 'Novillitos', heads: 49, notes: 'Destete.' })
  add({ date: day(270), kind: 'Cambio de categoría', fieldId: E, category: 'Terneras', toCategory: 'Vaquillonas', heads: 47, notes: 'Destete. Quedan para reposición.' })
  add({ date: day(262), kind: 'Traslado', fieldId: E, category: 'Novillitos', toFieldId: T, heads: 49, dte: 'DT-e 06-4471201', notes: 'A recría en el verdeo de avena.' })
  // Venta de novillos al frigorífico (cobrada).
  const v1 = add({ date: day(205), kind: 'Venta', fieldId: T, category: 'Novillos', heads: 38, kg: 38 * 432, pricePerKg: 2_850, currency: 'ARS', partyId: 'cl-fri', channel: 'Directo a frigorífico', dueDate: day(175), dte: 'DT-e 06-4498310' })
  add({ date: day(200), kind: 'Muerte', fieldId: T, category: 'Novillos', heads: 1, cause: 'Accidente' })
  add({ date: day(185), kind: 'Compra', fieldId: E, category: 'Toros', heads: 2, kg: 2 * 760, pricePerKg: 3_900, currency: 'ARS', partyId: 'pr-cab', commissionPct: 0, dueDate: day(185), dte: 'DT-e 06-4510022', notes: 'Toros Angus de 2 años.' })
  add({ date: day(155), kind: 'Muerte', fieldId: E, category: 'Vacas', heads: 1, cause: 'Parto' })
  add({ date: day(115), kind: 'Cambio de categoría', fieldId: E, category: 'Vacas', toCategory: 'Vacas de descarte', heads: 16, notes: 'Vacías al tacto.' })
  add({ date: day(115), kind: 'Cambio de categoría', fieldId: T, category: 'Novillitos', toCategory: 'Novillos', heads: 30 })
  // Nacimientos de primavera.
  for (const [n, mm, ff] of [[100, 31, 29], [85, 22, 20], [70, 9, 10]] as const) {
    add({ date: day(n), kind: 'Nacimiento', fieldId: E, category: 'Terneros', heads: mm })
    add({ date: day(n), kind: 'Nacimiento', fieldId: E, category: 'Terneras', heads: ff })
  }
  const v2 = add({ date: day(96), kind: 'Venta', fieldId: E, category: 'Vacas de descarte', heads: 16, kg: 16 * 468, pricePerKg: 2_050, currency: 'ARS', partyId: 'cl-cgm', channel: 'Remate feria', commissionPct: 4, dueDate: day(66), dte: 'DT-e 06-4589114' })
  add({ date: day(80), kind: 'Muerte', fieldId: E, category: 'Terneros', heads: 2, cause: 'Enfermedad', notes: 'Neumonía después de la helada.' })
  add({ date: day(64), kind: 'Muerte', fieldId: E, category: 'Terneras', heads: 1, cause: 'Predador' })
  add({ date: day(35), kind: 'Traslado', fieldId: E, category: 'Vaquillonas', toFieldId: T, heads: 30, dte: 'DT-e 06-4620345' })
  // Venta de novillos por consignataria, a cobrar a 30 días (todavía no vence).
  add({ date: day(12), kind: 'Venta', fieldId: T, category: 'Novillos', heads: 28, kg: 28 * 418, pricePerKg: 3_100, currency: 'ARS', partyId: 'cl-cgm', channel: 'Consignataria', commissionPct: 3, dueDate: addDays(today, 18), dte: 'DT-e 06-4651870' })
  // Cobros y pagos.
  const pay = (m: { id: string; date: string }, type: 'ingreso' | 'egreso', when: string, amount: number, desc: string, partyId: string, cat: string) => db.movements.push({
    id: `m-herd-${m.id}`, number: '', type, date: when, amount, currency: 'ARS', categoryId: cat, activity: 'Ganadería', accountId: 'a-nac', method: 'Transferencia',
    description: desc, receipt: '', notes: '', link: { kind: 'herd', id: m.id }, partyId, createdAt: `${when}T12:00:00.000Z`,
  } as Movement)
  let cv = db.categories.find((c) => /hacienda/i.test(c.name) && c.type === 'ingreso')
  if (!cv) { cv = { id: 'c-hac', name: 'Venta de hacienda', type: 'ingreso' }; db.categories.push(cv) }
  let cc = db.categories.find((c) => /hacienda/i.test(c.name) && c.type === 'egreso')
  if (!cc) { cc = { id: 'c-hacc', name: 'Compra de hacienda', type: 'egreso' }; db.categories.push(cc) }
  pay(v1, 'ingreso', day(174), herdTotal(v1), `Cobro venta de hacienda ${v1.number} — Frigorífico Río Colorado`, 'cl-fri', cv.id)
  pay(v2, 'ingreso', day(68), herdTotal(v2), `Liquidación remate ${v2.number} — Consignataria Ganadera Médanos`, 'cl-cgm', cv.id)
  const toros = db.herdMoves.find((m) => m.kind === 'Compra')!
  pay(toros, 'egreso', toros.date, herdTotal(toros), `Compra de toros ${toros.number} — Cabaña Los Médanos`, 'pr-cab', cc.id)
}

/**
 * Fase 9: precios de mercado. Dos años y medio de precios semanales (ficticios, con la estacionalidad
 * típica de la cebolla del valle: barata en la cosecha de verano y cara a fin del invierno).
 * Mercado Central por calibre en bolsa de 25 kg, precio en zona por kg, Bahía Blanca y exportación en dólares.
 */
function fase9(db: DB, today: string) {
  if (!db.marketPrices) db.marketPrices = []
  const day = (n: number) => addDays(today, -n)
  const DAYS = 930
  // Tipos de cambio más viejos (para pasar los precios a dólares y calcular la estacionalidad sin inflación).
  const sorted = [...db.fxRates].sort((a, b) => a.date.localeCompare(b.date))
  const first = sorted[0]
  if (first) {
    const older = []
    for (let d = 7; first.date > day(DAYS + 7) && addDays(first.date, -d) >= day(DAYS + 7); d += 7) {
      const date = addDays(first.date, -d)
      older.push({ id: `fx-old-${d}`, date, rate: Math.round(first.rate / Math.pow(1.012, d / 30) * (1 + (hash01(date + 'fx') - 0.5) * 0.01) / 5) * 5, source: 'Ejemplo (demo)' })
    }
    db.fxRates = [...older.reverse(), ...db.fxRates]
  }
  const fx = (date: string) => rateOn(db.fxRates, date)?.rate ?? first?.rate ?? 1000
  // Estacionalidad (dólares por kg en zona, mitad de cada mes).
  const F = [0.82, 0.72, 0.74, 0.82, 0.9, 0.98, 1.05, 1.12, 1.18, 1.25, 1.2, 0.95]
  const season = (date: string) => {
    const m = Number(date.slice(5, 7)) - 1, dd = Number(date.slice(8, 10))
    const pos = (dd - 15) / 30
    const other = F[(m + (pos >= 0 ? 1 : 11)) % 12]
    return F[m] + (other - F[m]) * Math.abs(pos)
  }
  const zoneUSD = (date: string, back: number) => 0.27 * season(date) * (1 + 0.1 * (back / DAYS)) * (1 + (hash01(date + 'pz') - 0.5) * 0.08)
  const round = (n: number, to: number) => Math.round(n / to) * to
  const add = (date: string, market: string, productId: string, unit: UnitKey, unitKg: number, price: number, currency: 'ARS' | 'USD', o: { caliber?: string; spread?: boolean; source: string }) =>
    db.marketPrices.push({
      id: `mp-${date}-${market.split(/\s+/).map((w) => w[0]).join('').replace(/[^A-Za-z]/g, '')}-${productId}-${o.caliber ?? 'x'}`.replace(/\s+/g, ''), date, market, productId, caliber: o.caliber, unit, unitKg, price,
      min: o.spread ? round(price * 0.85, currency === 'USD' ? 5 : 100) : undefined, max: o.spread ? round(price * 1.12, currency === 'USD' ? 5 : 100) : undefined,
      currency, fxRate: currency === 'USD' ? fx(date) : undefined, source: o.source, createdAt: `${date}T12:00:00.000Z`,
    })
  const CAL: [string, number][] = [['Calibre 2', 0.86], ['Calibre 3', 1], ['Calibre 4', 1.08], ['Calibre 5', 1.15]]
  for (let back = 1; back <= DAYS; back += 7) {
    const date = day(back)
    const usd = zoneUSD(date, back), rate = fx(date)
    add(date, 'Precio en zona', 'p-val', 'kg', 1, round(usd * rate, 5), 'ARS', { source: 'Relevamiento propio en galpones de la zona' })
    for (const [cal, k] of CAL) {
      const v = usd * rate * 1.16 * k * (1 + (hash01(date + cal) - 0.5) * 0.04) * 25
      add(date, 'Mercado Central de Buenos Aires', 'p-val', 'bolsa25', 25, round(v, 100), 'ARS', { caliber: cal, spread: true, source: 'Boletín diario del Mercado Central' })
    }
    add(date, 'Precio en zona', 'p-mor', 'kg', 1, round(usd * rate * 1.3, 5), 'ARS', { source: 'Relevamiento propio en galpones de la zona' })
    add(date, 'Mercado Central de Buenos Aires', 'p-mor', 'bolsa25', 25, round(usd * rate * 1.16 * 1.3 * 25, 100), 'ARS', { caliber: 'Mixta', spread: true, source: 'Boletín diario del Mercado Central' })
    const m = Number(date.slice(5, 7))
    if (back % 14 === 1 && m >= 3 && m <= 8) add(date, 'Exportación (FOB)', 'p-val', 't', 1000, round(usd * 1000 * 1.22, 5), 'USD', { caliber: 'Calibre 4', source: 'Cámara de exportadores (dato de ejemplo)' })
    if (back % 14 === 8 && back <= 365) add(date, 'Mercado de Bahía Blanca', 'p-val', 'bolsa20', 20, round(usd * rate * 1.1 * 20, 100), 'ARS', { caliber: 'Calibre 3', source: 'Llamado al puestero' })
    // Granos: precio disponible en la Bolsa de Cereales de Bahía Blanca, en dólares por tonelada, cada dos semanas.
    if (back % 14 === 1) {
      const wave = Math.sin((Number(date.slice(5, 7)) / 12) * 2 * Math.PI)
      add(date, 'Bolsa de Cereales de Bahía Blanca', 'p-tri', 't', 1000, round(205 * (1 + 0.06 * wave) * (1 + (hash01(date + 'tr') - 0.5) * 0.04), 1), 'USD', { source: 'Pizarra de la Bolsa (dato de ejemplo)' })
      add(date, 'Bolsa de Cereales de Bahía Blanca', 'p-gis', 't', 1000, round(330 * (1 - 0.05 * wave) * (1 + (hash01(date + 'gi') - 0.5) * 0.04), 1), 'USD', { source: 'Pizarra de la Bolsa (dato de ejemplo)' })
    }
  }
}

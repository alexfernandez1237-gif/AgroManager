/**
 * Generador de DATOS DE DEMOSTRACIÓN.
 *
 * Todo lo que se genera acá es ficticio. La generación es determinística
 * (misma semilla → mismos datos) y cronológica: se simula día por día la
 * operación de la empresa, de modo que el stock nunca queda negativo, las
 * ventas sólo salen de mercadería disponible y los saldos de cuentas
 * corrientes surgen de los movimientos de pago/cobro vinculados.
 */
import type {
  Account as AccountNow, Activity, Campaign, Category, Client, Crew, CrewJob, DB, Field, Harvest, Location, Lot,
  FxRate, Movement as MovementNow, PaymentMethod, Product, Purchase as PurchaseNow, Sale as SaleNow, StockAdjustment, Supplier, TradeTerms, User,
} from './types.ts'
import { CURRENT_VERSION, DEFAULT_ROLES, DEFAULT_UNITS, asDB, migrateTo, type RawData } from './migrations.ts'
import { enrichDemo } from './demo.ts'

// La demo se genera con la forma de la versión 4 de los datos y se actualiza con las
// mismas migraciones que los datos reales (así cada carga de la demo prueba las migraciones).
// Después, enrichDemo agrega ejemplos de los módulos nuevos de cada fase.
type Account = Omit<AccountNow, 'currency'>
type Movement = Omit<MovementNow, 'currency' | 'fxRate' | 'reversal'>
type Purchase = Omit<PurchaseNow, keyof TradeTerms>
type Sale = Omit<SaleNow, keyof TradeTerms>
import { addDays, diffDays, parseDate, todayISO } from '../lib/format.ts'

/** Versión del modelo de datos (ver migrations.ts). */
export const DB_VERSION = CURRENT_VERSION

function mulberry32(a: number) {
  return function () {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const round = (n: number, step: number) => Math.round(n / step) * step

export function createSeed(today = todayISO()): DB {
  const r = mulberry32(20260523)
  const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)]
  const between = (a: number, b: number) => a + r() * (b - a)
  const D = (daysAgo: number) => addDays(today, -daysAgo)
  const START = 450
  const startISO = D(START)
  const created = (iso: string) => `${iso}T10:00:00.000Z`

  // ───────────────────────── Maestros ─────────────────────────
  const products: Product[] = [
    { id: 'p-val', name: 'Cebolla', variety: 'Valenciana', minStockKg: 30000, own: true, line: 'Cebolla' },
    { id: 'p-mor', name: 'Cebolla', variety: 'Morada', minStockKg: 8000, own: true, line: 'Cebolla' },
    { id: 'p-bla', name: 'Cebolla', variety: 'Blanca temprana', minStockKg: 4000, own: false, line: 'Cebolla' },
    { id: 'p-zap', name: 'Zapallo', variety: 'Anco', minStockKg: 5000, own: true, line: 'Otros' },
    { id: 'p-pap', name: 'Papa', variety: 'Spunta', minStockKg: 6000, own: false, line: 'Otros' },
    { id: 'p-ajo', name: 'Ajo', variety: 'Colorado', minStockKg: 800, own: false, line: 'Otros' },
  ]
  const locations: Location[] = [
    { id: 'l-emp', name: 'Galpón de empaque La Esperanza', kind: 'Galpón' },
    { id: 'l-aco', name: 'Galpón Central de acopio', kind: 'Galpón' },
    { id: 'l-fri', name: 'Cámara de frío', kind: 'Cámara de frío' },
  ]
  const accounts: Account[] = [
    { id: 'a-caja', name: 'Caja efectivo', kind: 'Caja', openingBalance: 3_500_000 },
    { id: 'a-nac', name: 'Banco Nación — Cta. Cte.', kind: 'Banco', openingBalance: 30_000_000 },
    { id: 'a-gal', name: 'Banco Galicia — Cta. Cte.', kind: 'Banco', openingBalance: 15_000_000 },
    { id: 'a-mp', name: 'Mercado Pago', kind: 'Billetera virtual', openingBalance: 1_500_000 },
  ]
  const cat = (id: string, name: string, type: 'ingreso' | 'egreso'): Category => ({ id, name, type })
  const categories: Category[] = [
    cat('c-vcb', 'Venta de cebolla', 'ingreso'),
    cat('c-vot', 'Venta de otros productos', 'ingreso'),
    cat('c-srv', 'Servicios a terceros', 'ingreso'),
    cat('c-oin', 'Otros ingresos', 'ingreso'),
    cat('c-mer', 'Compra de mercadería', 'egreso'),
    cat('c-cua', 'Mano de obra y cuadrillas', 'egreso'),
    cat('c-sem', 'Semillas', 'egreso'),
    cat('c-fer', 'Fertilizantes', 'egreso'),
    cat('c-agq', 'Agroquímicos', 'egreso'),
    cat('c-rie', 'Riego y energía', 'egreso'),
    cat('c-com', 'Combustible', 'egreso'),
    cat('c-fle', 'Fletes y logística', 'egreso'),
    cat('c-emb', 'Bolsas y embalaje', 'egreso'),
    cat('c-arr', 'Arrendamientos', 'egreso'),
    cat('c-sue', 'Sueldos y cargas sociales', 'egreso'),
    cat('c-man', 'Mantenimiento y reparaciones', 'egreso'),
    cat('c-imp', 'Impuestos y tasas', 'egreso'),
    cat('c-adm', 'Gastos administrativos', 'egreso'),
  ]
  const party = (id: string, name: string, cuit: string, city: string, phone: string, email: string, type: string, notes = ''): Client => ({
    id, name, cuit, city, phone, email, type, notes, createdAt: created(startISO),
  })
  const clients: Client[] = [
    party('cl-sur', 'Distribuidora Del Sur S.R.L.', '30-71000001-1', 'Bahía Blanca, Bs. As.', '0291 455-0101', 'compras@delsur-demo.com.ar', 'Mayorista', 'Cliente histórico. Paga a 30 días.'),
    party('cl-ave', 'Frutihortícola Avellaneda S.A.', '30-71000002-2', 'Avellaneda, Bs. As.', '011 4201-0202', 'pedidos@fhavellaneda-demo.com.ar', 'Mayorista', 'Puesto en mercado concentrador. Flete a nuestro cargo.'),
    party('cl-pam', 'Comercial Pampa Verde', '30-71000003-3', 'La Plata, Bs. As.', '0221 482-0303', 'administracion@pampaverde-demo.com.ar', 'Mayorista'),
    party('cl-tre', 'Supermercados El Trébol', '30-71000004-4', 'Viedma, Río Negro', '02920 42-0404', 'proveedores@eltrebol-demo.com.ar', 'Cadena minorista', 'Requiere factura A y remito firmado.'),
    party('cl-atl', 'Exportadora Atlántico Sur S.A.', '30-71000005-5', 'Bahía Blanca, Bs. As.', '0291 456-0505', 'operaciones@atlanticosur-demo.com.ar', 'Exportador', 'Calibre 2 y 3. Embarques a Brasil.'),
    party('cl-ald', 'Verdulería Don Aldo', '20-20000006-6', 'Pedro Luro, Bs. As.', '02928 46-0606', 'donaldo-demo@mail.com', 'Minorista', 'Paga en efectivo.'),
    party('cl-pat', 'Agroindustrias Patagónicas S.A.', '30-71000007-7', 'Neuquén, Neuquén', '0299 443-0707', 'insumos@agropat-demo.com.ar', 'Industria'),
    party('cl-and', 'Mayorista Los Andes', '30-71000008-8', 'Godoy Cruz, Mendoza', '0261 424-0808', 'ventas@losandes-demo.com.ar', 'Mayorista'),
  ]
  const suppliers: Supplier[] = [
    party('pr-fer', 'Hnos. Ferraro — Productores', '30-72000001-1', 'Mayor Buratovich, Bs. As.', '02928 49-1101', 'ferraro-demo@mail.com', 'Productor de cebolla'),
    party('pr-sbl', 'Agro San Blas S.A.', '30-72000002-2', 'Hilario Ascasubi, Bs. As.', '02928 49-1202', 'ventas@agrosanblas-demo.com.ar', 'Productor de cebolla'),
    party('pr-cuy', 'Hortícola Cuyo S.R.L.', '30-72000003-3', 'Pocito, San Juan', '0264 421-1303', 'comercial@horticolacuyo-demo.com.ar', 'Productor de cebolla', 'Cebolla blanca temprana y ajo.'),
    party('pr-pap', 'Papas del Sudeste S.A.', '30-72000004-4', 'Balcarce, Bs. As.', '02266 43-1404', 'ventas@papassudeste-demo.com.ar', 'Productor de papa'),
    party('pr-sem', 'Semillería Patagonia', '30-72000005-5', 'Pedro Luro, Bs. As.', '02928 46-1505', 'semillas@patagonia-demo.com.ar', 'Insumos'),
    party('pr-agq', 'AgroQuímica Villarino S.R.L.', '30-72000006-6', 'Médanos, Bs. As.', '0291 492-1606', 'ventas@aqvillarino-demo.com.ar', 'Insumos'),
    party('pr-tra', 'Transportes Colorado', '20-22000007-7', 'Pedro Luro, Bs. As.', '02928 46-1707', 'tcolorado-demo@mail.com', 'Fletes'),
    party('pr-env', 'Envases del Valle', '30-72000008-8', 'Bahía Blanca, Bs. As.', '0291 455-1808', 'ventas@envasesdelvalle-demo.com.ar', 'Envases'),
    party('pr-ene', 'Cooperativa de Servicios Luro', '30-72000009-9', 'Pedro Luro, Bs. As.', '02928 46-1909', 'facturacion@coopluro-demo.com.ar', 'Servicios'),
  ]
  const users: User[] = [
    { id: 'u-1', name: 'Martín Ferreyra', email: 'martin@agro-demo.com.ar', role: 'Administrador', active: true, lastAccess: today },
    { id: 'u-2', name: 'Laura Gómez', email: 'laura@agro-demo.com.ar', role: 'Administrativo', active: true, lastAccess: D(1) },
    { id: 'u-3', name: 'Jorge Ríos', email: 'jorge@agro-demo.com.ar', role: 'Encargado', active: true, lastAccess: D(3) },
    { id: 'u-4', name: 'Estudio Contable (externo)', email: 'estudio@contable-demo.com.ar', role: 'Solo lectura', active: true, lastAccess: D(12) },
  ]

  // ───────────────────────── Producción ─────────────────────────
  const fields: Field[] = [
    { id: 'f-esp', name: 'La Esperanza', location: 'Pedro Luro, Villarino', hectares: 120, tenure: 'Propio', notes: 'Riego gravitacional por canal. Galpón de empaque en el campo.' },
    { id: 'f-tri', name: 'El Triunfo', location: 'Mayor Buratovich, Villarino', hectares: 80, tenure: 'Propio', notes: 'Riego por pivote en lote 1.' },
    { id: 'f-sjv', name: 'San Javier', location: 'Hilario Ascasubi, Villarino', hectares: 60, tenure: 'Arrendado', notes: 'Arrendamiento trimestral.' },
  ]
  const harvestYear = parseDate(D(280)).getFullYear()
  const campaigns: Campaign[] = [
    { id: 'cp-1', name: `Campaña ${harvestYear - 1}/${String(harvestYear).slice(2)}`, startDate: D(470), endDate: D(230), status: 'Finalizada' },
    { id: 'cp-2', name: `Campaña ${harvestYear}/${String(harvestYear + 1).slice(2)}`, startDate: D(115), endDate: addDays(today, 120), status: 'En curso' },
  ]
  type LotDef = Lot & { actualKgHa?: number; harvestStart?: number }
  const lots: LotDef[] = [
    // Campaña finalizada
    { id: 'lt-1', fieldId: 'f-esp', campaignId: 'cp-1', name: 'Lote 1', hectares: 10, productId: 'p-val', sowingDate: D(452), status: 'Cosechado', expectedYieldKgHa: 50000, irrigation: 'Gravitacional', actualKgHa: 48200, harvestStart: 300 },
    { id: 'lt-2', fieldId: 'f-esp', campaignId: 'cp-1', name: 'Lote 2', hectares: 6, productId: 'p-mor', sowingDate: D(448), status: 'Cosechado', expectedYieldKgHa: 40000, irrigation: 'Gravitacional', actualKgHa: 38500, harvestStart: 290 },
    { id: 'lt-3', fieldId: 'f-tri', campaignId: 'cp-1', name: 'Lote 1', hectares: 8, productId: 'p-val', sowingDate: D(445), status: 'Cosechado', expectedYieldKgHa: 52000, irrigation: 'Pivote', actualKgHa: 53100, harvestStart: 285 },
    { id: 'lt-4', fieldId: 'f-tri', campaignId: 'cp-1', name: 'Lote 2', hectares: 4, productId: 'p-zap', sowingDate: D(395), status: 'Cosechado', expectedYieldKgHa: 25000, irrigation: 'Gravitacional', actualKgHa: 23400, harvestStart: 255 },
    { id: 'lt-5', fieldId: 'f-sjv', campaignId: 'cp-1', name: 'Lote A', hectares: 7, productId: 'p-val', sowingDate: D(440), status: 'Cosechado', expectedYieldKgHa: 46000, irrigation: 'Gravitacional', actualKgHa: 42900, harvestStart: 270 },
    // Campaña en curso
    { id: 'lt-6', fieldId: 'f-esp', campaignId: 'cp-2', name: 'Lote 1', hectares: 11, productId: 'p-val', sowingDate: D(98), status: 'En crecimiento', expectedYieldKgHa: 50000, irrigation: 'Gravitacional' },
    { id: 'lt-7', fieldId: 'f-esp', campaignId: 'cp-2', name: 'Lote 2', hectares: 5, productId: 'p-mor', sowingDate: D(94), status: 'En crecimiento', expectedYieldKgHa: 40000, irrigation: 'Gravitacional' },
    { id: 'lt-8', fieldId: 'f-tri', campaignId: 'cp-2', name: 'Lote 1', hectares: 9, productId: 'p-val', sowingDate: D(90), status: 'En crecimiento', expectedYieldKgHa: 52000, irrigation: 'Pivote' },
    { id: 'lt-9', fieldId: 'f-tri', campaignId: 'cp-2', name: 'Lote 2', hectares: 4, productId: 'p-zap', sowingDate: D(26), status: 'Sembrado', expectedYieldKgHa: 25000, irrigation: 'Gravitacional' },
    { id: 'lt-10', fieldId: 'f-sjv', campaignId: 'cp-2', name: 'Lote A', hectares: 8, productId: 'p-val', sowingDate: D(86), status: 'En crecimiento', expectedYieldKgHa: 46000, irrigation: 'Gravitacional' },
    { id: 'lt-11', fieldId: 'f-sjv', campaignId: 'cp-2', name: 'Lote B', hectares: 6, productId: 'p-val', sowingDate: '', status: 'En preparación', expectedYieldKgHa: 45000, irrigation: 'Gravitacional' },
  ]

  const crews: Crew[] = [
    { id: 'cr-ben', name: 'Cuadrilla Benítez', leader: 'Ramón Benítez', phone: '02928 15-40-1010', members: 14, dailyRate: 52000, specialty: 'Cosecha y descolado', laborType: 'Cuadrilla externa', active: true },
    { id: 'cr-tol', name: 'Cuadrilla Los Toldos', leader: 'Héctor Quispe', phone: '02928 15-40-2020', members: 10, dailyRate: 48000, specialty: 'Carpida y desmalezado', laborType: 'Cuadrilla externa', active: true },
    { id: 'cr-gal', name: 'Cuadrilla Galpón', leader: 'Silvia Ortiz', phone: '02928 15-40-3030', members: 8, dailyRate: 46000, specialty: 'Embolsado y clasificación', laborType: 'Personal de terceros', active: true },
  ]

  // ───────────────────────── Precios ─────────────────────────
  const BASE_SALE: Record<string, number> = { 'p-val': 300, 'p-mor': 390, 'p-bla': 420, 'p-zap': 230, 'p-pap': 320, 'p-ajo': 2300 }
  const ONION_SEASON = [0.84, 0.78, 0.8, 0.86, 0.92, 0.98, 1.04, 1.1, 1.16, 1.2, 1.18, 1.0]
  const inflation = (iso: string) => Math.pow(1.021, diffDays(iso, startISO) / 30.4)
  const salePrice = (pid: string, iso: string) => {
    const m = parseDate(iso).getMonth()
    const season = products.find((p) => p.id === pid)!.line === 'Cebolla' ? ONION_SEASON[m] : 1
    return round(BASE_SALE[pid] * inflation(iso) * season * between(0.97, 1.03), 5)
  }
  const purchasePrice = (pid: string, iso: string) => round(salePrice(pid, iso) * between(0.76, 0.83), 5)

  // ───────────────────────── Colecciones ─────────────────────────
  const movements: Omit<Movement, 'number'>[] = []
  const purchases: Purchase[] = []
  const sales: Sale[] = []
  const harvests: Harvest[] = []
  const adjustments: StockAdjustment[] = []
  const crewJobs: CrewJob[] = []
  let mId = 0
  const addMov = (m: Omit<Movement, 'id' | 'number' | 'createdAt' | 'receipt' | 'notes'> & { receipt?: string; notes?: string }) => {
    if (m.date > today) return
    movements.push({ receipt: '', notes: '', ...m, id: `m-${++mId}`, amount: Math.round(m.amount), createdAt: created(m.date) })
  }
  const receiptNo = () => `${pick(['A', 'A', 'B', 'C'])} 0003-${String(Math.floor(between(1000, 99999))).padStart(8, '0')}`

  const stock = new Map<string, number>()
  const key = (p: string, l: string) => `${p}|${l}`
  const addStock = (p: string, l: string, kg: number) => stock.set(key(p, l), (stock.get(key(p, l)) ?? 0) + kg)

  // Stock inicial (saldo de la campaña anterior al comienzo del período de demo)
  const initial: [string, string, number][] = [['p-val', 'l-emp', 260000], ['p-mor', 'l-fri', 42000], ['p-pap', 'l-aco', 12000]]
  for (const [p, l, kg] of initial) {
    adjustments.push({ id: `aj-${adjustments.length + 1}`, date: startISO, productId: p, locationId: l, kg, reason: 'Saldo inicial de stock (demo)' })
  }

  // Cosechas planificadas (varias entregas parciales por lote)
  const harvestPlan = new Map<string, { lot: LotDef; kg: number }[]>()
  for (const lot of lots.filter((l) => l.actualKgHa)) {
    const total = lot.hectares * lot.actualKgHa!
    const parts = 4
    let left = total
    for (let i = 0; i < parts; i++) {
      const kgPart = i === parts - 1 ? left : round(total / parts * between(0.85, 1.15), 500)
      left -= kgPart
      const date = D(lot.harvestStart! - i * 6)
      const arr = harvestPlan.get(date) ?? []
      arr.push({ lot, kg: kgPart })
      harvestPlan.set(date, arr)
    }
  }

  // Compras planificadas: [díasAtrás, proveedor, producto, kg base]
  const purchasePlan = new Map<string, { s: string; p: string; kg: number }[]>()
  const planPurchase = (daysAgo: number, s: string, p: string, kg: number) => {
    const d = D(daysAgo)
    const arr = purchasePlan.get(d) ?? []
    arr.push({ s, p, kg })
    purchasePlan.set(d, arr)
  }
  for (let d = START - 4; d > 3; d -= Math.round(d < 120 ? between(6, 9) : between(9, 15))) planPurchase(d, pick(['pr-fer', 'pr-sbl', 'pr-fer']), 'p-val', round(d < 120 ? between(22000, 30000) : between(14000, 28000), 1000))
  for (let d = START - 10; d > 6; d -= Math.round(between(22, 30))) planPurchase(d, 'pr-pap', 'p-pap', round(between(14000, 22000), 1000))
  for (let d = START - 30; d > 20; d -= Math.round(between(55, 75))) planPurchase(d, 'pr-cuy', 'p-ajo', round(between(1500, 2600), 100))
  // Caso testigo: compra de 10.000 kg de cebolla blanca → se venden 4.000 kg → quedan 6.000 kg.
  planPurchase(12, 'pr-cuy', 'p-bla', 10000)

  const SALE_CLIENTS: Record<string, string[]> = {
    'p-val': ['cl-sur', 'cl-ave', 'cl-pam', 'cl-atl', 'cl-atl', 'cl-pat', 'cl-tre', 'cl-and'],
    'p-mor': ['cl-ave', 'cl-pam', 'cl-tre', 'cl-and'],
    'p-zap': ['cl-tre', 'cl-pam', 'cl-ald', 'cl-sur'],
    'p-pap': ['cl-tre', 'cl-ald', 'cl-pam', 'cl-sur'],
    'p-ajo': ['cl-ave', 'cl-and', 'cl-tre'],
  }
  const FAR = new Set(['cl-ave', 'cl-pam', 'cl-and', 'cl-pat'])
  let pNo = 0
  let sNo = 0

  const saleActivity = (pid: string, lid: string): Activity => {
    const p = products.find((x) => x.id === pid)!
    if (p.own && lid !== 'l-aco') return 'Producción propia'
    return p.line === 'Cebolla' ? 'Reventa de cebolla' : 'Otros productos'
  }

  // ─────────────── Simulación día por día ───────────────
  for (let d = START; d >= 0; d--) {
    const iso = D(d)
    const dow = parseDate(iso).getDay()
    for (const a of adjustments.filter((x) => x.date === iso)) addStock(a.productId, a.locationId, a.kg)

    for (const h of harvestPlan.get(iso) ?? []) {
      const loc = h.lot.productId === 'p-mor' ? 'l-fri' : 'l-emp'
      harvests.push({ id: `h-${harvests.length + 1}`, date: iso, lotId: h.lot.id, productId: h.lot.productId, locationId: loc, kg: h.kg, notes: '' })
      addStock(h.lot.productId, loc, h.kg)
    }

    for (const pp of purchasePlan.get(iso) ?? []) {
      const price = purchasePrice(pp.p, iso)
      const far = pp.s === 'pr-cuy'
      const freight = round(pp.kg * (far ? 62 : pp.s === 'pr-pap' ? 38 : 14) * inflation(iso), 1000)
      const extra = round(pp.kg * 4 * inflation(iso), 500)
      const pu: Purchase = {
        id: `pu-${++pNo}`, number: `C-${String(pNo).padStart(4, '0')}`, date: iso, supplierId: pp.s, productId: pp.p,
        locationId: pp.p === 'p-ajo' ? 'l-fri' : 'l-aco', kg: pp.kg, pricePerKg: price, freight, extraCosts: extra,
        dueDate: addDays(iso, 30), notes: far ? 'Flete larga distancia incluido.' : '', createdAt: created(iso),
      }
      purchases.push(pu)
      addStock(pu.productId, pu.locationId, pu.kg)
    }

    // Ventas: no domingos; probabilidad diaria
    if (dow !== 0 && r() < 0.62) {
      const nSales = r() < 0.3 ? 2 : 1
      for (let i = 0; i < nSales; i++) {
        const cands = [...stock.entries()]
          .filter(([k, v]) => v >= 4000 && !k.startsWith('p-bla') && !(k.startsWith('p-ajo') && v < 400))
          .map(([k, v]) => {
            const [p, l] = k.split('|')
            const w = Math.sqrt(v) * (p === 'p-ajo' ? 2.5 : l === 'l-aco' ? 1.6 : 1)
            return { p, l, v, w }
          })
        if (!cands.length) break
        let t = r() * cands.reduce((s, c) => s + c.w, 0)
        let c = cands[0]
        for (const x of cands) { t -= x.w; if (t <= 0) { c = x; break } }
        const own = c.l !== 'l-aco' && c.p !== 'p-ajo'
        const client = pick(SALE_CLIENTS[c.p])
        let kgSale = c.p === 'p-ajo'
          ? Math.min(c.v, round(between(400, 900), 100))
          : Math.min(c.v, Math.max(4000, Math.min(28000, round(c.v * (own ? between(0.04, 0.07) : between(0.35, 0.6)), 1000))))
        if (c.v - kgSale < 2500 && c.p !== 'p-ajo') kgSale = c.v // vaciar el remanente chico
        if (client === 'cl-ald') kgSale = Math.min(c.v, round(between(1000, 2500), 100))
        kgSale = round(kgSale, 100)
        const price = salePrice(c.p, iso)
        const expenses = FAR.has(client) ? round(kgSale * 28 * inflation(iso), 1000) : 0
        const sa: Sale = {
          id: `sa-${++sNo}`, number: `V-${String(sNo).padStart(4, '0')}`, date: iso, clientId: client, productId: c.p,
          locationId: c.l, kg: kgSale, pricePerKg: price, expenses, activity: saleActivity(c.p, c.l), status: 'Cerrada',
          dueDate: addDays(iso, client === 'cl-ald' ? 0 : 30), notes: '', createdAt: created(iso),
        }
        sales.push(sa)
        addStock(c.p, c.l, -kgSale)
      }
    }
    // Caso testigo: venta de 4.000 kg de cebolla blanca
    if (d === 5) {
      const price = salePrice('p-bla', iso)
      const sa: Sale = {
        id: `sa-${++sNo}`, number: `V-${String(sNo).padStart(4, '0')}`, date: iso, clientId: 'cl-tre', productId: 'p-bla',
        locationId: 'l-aco', kg: 4000, pricePerKg: price, expenses: 0, activity: 'Reventa de cebolla', status: 'Entregada',
        dueDate: addDays(iso, 30), notes: 'Primera venta de cebolla blanca temprana de la temporada.', createdAt: created(iso),
      }
      sales.push(sa)
      addStock('p-bla', 'l-aco', -4000)
    }
  }

  // Merma de almacenamiento (ajuste de stock)
  const valEmp = stock.get(key('p-val', 'l-emp')) ?? 0
  if (valEmp > 20000) {
    const merma = round(valEmp * 0.02, 100)
    adjustments.push({ id: `aj-${adjustments.length + 1}`, date: D(40), productId: 'p-val', locationId: 'l-emp', kg: -merma, reason: 'Merma por deshidratación y descarte' })
  }

  // ─────────────── Pagos de compras ───────────────
  const bankFor = (income = false) => (r() < (income ? 0.62 : 0.3) ? 'a-nac' : 'a-gal')
  for (const pu of purchases) {
    const total = pu.kg * pu.pricePerKg + pu.freight + pu.extraCosts
    const age = diffDays(today, pu.date)
    const sup = suppliers.find((s) => s.id === pu.supplierId)!
    const act: Activity = products.find((p) => p.id === pu.productId)!.line === 'Cebolla' ? 'Reventa de cebolla' : 'Otros productos'
    const base = { type: 'egreso' as const, categoryId: 'c-mer', activity: act, method: 'Transferencia' as PaymentMethod, link: { kind: 'purchase' as const, id: pu.id }, partyId: pu.supplierId }
    let share = 1
    if (age < 15) share = pick([0, 0, 0.5, 1])
    else if (age < 45) share = r() < 0.7 ? 1 : 0.5
    if (pu.productId === 'p-bla') share = 0.4
    if (share === 0) continue
    if (share === 1 && age > 20 && r() < 0.5) {
      // dos pagos
      addMov({ ...base, date: addDays(pu.date, 2), amount: total * 0.5, accountId: bankFor(), description: `Pago 1/2 compra ${pu.number} — ${sup.name}`, receipt: receiptNo() })
      addMov({ ...base, date: addDays(pu.date, Math.min(age, 18)), amount: total - Math.round(total * 0.5), accountId: bankFor(), description: `Pago 2/2 compra ${pu.number} — ${sup.name}`, receipt: receiptNo() })
    } else {
      addMov({ ...base, date: addDays(pu.date, Math.min(age, share === 1 ? 5 : 1)), amount: total * share, accountId: bankFor(), description: `${share === 1 ? 'Pago' : 'Pago a cuenta'} compra ${pu.number} — ${sup.name}`, receipt: receiptNo() })
    }
  }

  // ─────────────── Cobros de ventas ───────────────
  const overdueSur = sales.filter((s) => s.clientId === 'cl-sur' && diffDays(today, s.date) > 32 && diffDays(today, s.date) < 75).slice(-2).map((s) => s.id)
  // Una venta anulada (no afecta stock ni cuenta corriente)
  const voidSale = sales.find((s) => diffDays(today, s.date) > 120 && s.productId === 'p-pap')
  for (const sa of sales) {
    if (sa === voidSale) { sa.status = 'Anulada'; sa.notes = 'Anulada por diferencia de calidad. Mercadería reingresada.'; continue }
    const total = sa.kg * sa.pricePerKg
    const age = diffDays(today, sa.date)
    const cli = clients.find((c) => c.id === sa.clientId)!
    const cat = products.find((p) => p.id === sa.productId)!.line === 'Cebolla' ? 'c-vcb' : 'c-vot'
    const cash = sa.clientId === 'cl-ald'
    const base = { type: 'ingreso' as const, categoryId: cat, activity: sa.activity, method: (cash ? 'Efectivo' : pick(['Transferencia', 'Transferencia', 'Echeq'])) as PaymentMethod, link: { kind: 'sale' as const, id: sa.id }, partyId: sa.clientId, accountId: cash ? 'a-caja' : bankFor(true) }
    let share = 1
    if (overdueSur.includes(sa.id)) share = sa.id === overdueSur[0] ? 0.3 : 0
    else if (cash) share = 1
    else if (age < 30) share = pick([0, 0, 0.5, 1, 1])
    else if (age < 60) share = r() < 0.75 ? 1 : 0.5
    if (sa.productId === 'p-bla') share = 0
    if (share > 0) {
      const delay = cash ? 0 : Math.min(age, Math.round(between(5, 28)))
      addMov({ ...base, date: addDays(sa.date, delay), amount: total * share, description: `${share === 1 ? 'Cobro' : 'Cobro parcial'} venta ${sa.number} — ${cli.name}`, receipt: `Recibo X 0001-${String(sNo * 7 + Number(sa.id.slice(3))).padStart(8, '0')}` })
    }
    if (sa.expenses > 0) {
      addMov({ type: 'egreso', categoryId: 'c-fle', activity: sa.activity, method: 'Transferencia', accountId: 'a-gal', link: { kind: 'sale', id: sa.id }, partyId: 'pr-tra', date: sa.date, amount: sa.expenses, description: `Flete venta ${sa.number} — ${cli.name}`, receipt: receiptNo() })
    }
    const collected = share === 1
    sa.status = age <= 1 ? 'Pendiente de entrega' : collected ? 'Cerrada' : 'Entregada'
  }

  // ─────────────── Cuadrillas ───────────────
  let cjNo = 0
  const addJob = (daysAgo: number, crewId: string, lotId: string, task: string, workers: number, days: number) => {
    const crew = crews.find((c) => c.id === crewId)!
    const date = D(daysAgo)
    const rate = round(crew.dailyRate / inflation(today) * inflation(date), 500)
    const job: CrewJob = { id: `cj-${++cjNo}`, date, crewId, lotId, task, workers, days, rate, notes: '' }
    crewJobs.push(job)
    const lot = lots.find((l) => l.id === lotId)
    const amount = workers * days * rate
    const method: PaymentMethod = pick(['Efectivo', 'Transferencia', 'Transferencia', 'Mercado Pago'])
    if (daysAgo > 9 || (daysAgo > 4 && r() < 0.5)) {
      addMov({
        type: 'egreso', categoryId: 'c-cua', activity: lot ? 'Producción propia' : 'Cuadrillas', method,
        accountId: method === 'Efectivo' ? 'a-caja' : method === 'Mercado Pago' ? 'a-mp' : 'a-nac', date: addDays(date, Math.min(daysAgo, Math.ceil(days) + 1)), amount, link: { kind: 'crewJob', id: job.id }, lotId: lot?.id,
        description: `Pago ${crew.name} — ${task}`, notes: `${workers} personas × ${days} días`,
      })
    }
  }
  for (const lot of lots) {
    if (lot.campaignId === 'cp-1') {
      const sow = diffDays(today, lot.sowingDate)
      addJob(sow - 50, 'cr-tol', lot.id, 'Carpida manual', 10, Math.ceil(lot.hectares / 3))
      addJob(sow - 95, 'cr-tol', lot.id, 'Desmalezado', 8, Math.ceil(lot.hectares / 4))
      addJob(lot.harvestStart! + 1, 'cr-ben', lot.id, 'Arrancado y descolado', 14, Math.ceil(lot.hectares / 1.6))
      addJob(lot.harvestStart! - 12, 'cr-ben', lot.id, 'Cosecha y carga', 12, Math.ceil(lot.hectares / 2))
    } else if (lot.sowingDate) {
      const sow = diffDays(today, lot.sowingDate)
      if (sow > 45) addJob(sow - 45, 'cr-tol', lot.id, 'Carpida manual', 10, Math.ceil(lot.hectares / 3))
      if (sow > 75) addJob(sow - 75, 'cr-tol', lot.id, 'Desmalezado', 8, Math.ceil(lot.hectares / 4))
    }
  }
  for (let d = START - 6; d > 1; d -= 14) addJob(d, 'cr-gal', '', 'Embolsado y clasificación en galpón', Math.round(between(6, 8)), Math.round(between(3, 5)))

  // ─────────────── Costos directos de producción por lote ───────────────
  for (const lot of lots.filter((l) => l.sowingDate)) {
    const sow = diffDays(today, lot.sowingDate)
    const infl = inflation(lot.sowingDate)
    const onion = lot.productId !== 'p-zap'
    const lotDesc = `${fields.find((f) => f.id === lot.fieldId)!.name} ${lot.name}`
    const prod = (daysAgo: number, categoryId: string, amount: number, desc: string, partyId: string) => addMov({
      type: 'egreso', categoryId, activity: 'Producción propia', method: 'Transferencia', accountId: 'a-nac', date: D(daysAgo),
      amount: amount * infl, description: `${desc} — ${lotDesc}`, lotId: lot.id, partyId, receipt: receiptNo(),
    })
    prod(sow + 6, 'c-sem', lot.hectares * (onion ? 1_150_000 : 420_000), onion ? 'Semilla de cebolla' : 'Semilla de zapallo', 'pr-sem')
    prod(sow + 3, 'c-fer', lot.hectares * 520_000, 'Fertilizante de base (fosfato diamónico)', 'pr-agq')
    if (sow > 40) prod(sow - 40, 'c-agq', lot.hectares * 310_000, 'Herbicida post-emergente', 'pr-agq')
    if (sow > 70) prod(sow - 70, 'c-fer', lot.hectares * 450_000, 'Urea — refertilización', 'pr-agq')
    if (sow > 110) prod(sow - 110, 'c-agq', lot.hectares * 280_000, 'Fungicida preventivo', 'pr-agq')
    const lastIrr = lot.campaignId === 'cp-1' ? Math.max(0, (lot.harvestStart ?? 0) + 10) : 0
    for (let d = sow - 20; d > lastIrr; d -= 30) {
      addMov({ type: 'egreso', categoryId: 'c-rie', activity: 'Producción propia', method: 'Transferencia', accountId: 'a-gal', date: D(d), amount: lot.hectares * 85_000 * inflation(D(d)), description: `Energía bombeo y canon de riego — ${lotDesc}`, lotId: lot.id, partyId: 'pr-ene', receipt: receiptNo() })
    }
  }

  // ─────────────── Gastos de estructura mensuales ───────────────
  const monthlySales = new Map<string, number>()
  const monthlyKg = new Map<string, number>()
  for (const s of sales.filter((x) => x.status !== 'Anulada')) {
    const k = s.date.slice(0, 7)
    monthlySales.set(k, (monthlySales.get(k) ?? 0) + s.kg * s.pricePerKg)
    monthlyKg.set(k, (monthlyKg.get(k) ?? 0) + s.kg)
  }
  for (let d = START; d >= 0; d--) {
    const iso = D(d)
    const day = parseDate(iso).getDate()
    const infl = inflation(iso)
    const prevMonth = (() => { const x = parseDate(iso); x.setMonth(x.getMonth() - 1); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}` })()
    if (day === 5) addMov({ type: 'egreso', categoryId: 'c-sue', activity: 'Administración', method: 'Transferencia', accountId: 'a-nac', date: iso, amount: 4_600_000 * infl, description: 'Sueldos personal permanente (3 empleados)', notes: 'Incluye cargas sociales.' })
    if (day === 15) {
      const ventas = monthlySales.get(prevMonth) ?? 0
      if (ventas) addMov({ type: 'egreso', categoryId: 'c-imp', activity: 'Administración', method: 'Transferencia', accountId: 'a-gal', date: iso, amount: ventas * 0.032, description: 'Ingresos Brutos y tasas municipales', receipt: 'VEP ' + String(Math.floor(between(1e7, 9e7))) })
      addMov({ type: 'egreso', categoryId: 'c-adm', activity: 'Administración', method: 'Transferencia', accountId: 'a-gal', date: iso, amount: 720_000 * infl, description: 'Honorarios estudio contable', receipt: receiptNo() })
    }
    if (day === 10) {
      const kgs = monthlyKg.get(prevMonth) ?? 0
      if (kgs) addMov({ type: 'egreso', categoryId: 'c-emb', activity: 'Producción propia', method: 'Transferencia', accountId: 'a-gal', date: iso, amount: kgs * 9 * infl, description: 'Bolsas de red 25 kg y etiquetas', partyId: 'pr-env', receipt: receiptNo() })
      addMov({ type: 'egreso', categoryId: 'c-rie', activity: 'Administración', method: 'Transferencia', accountId: 'a-gal', date: iso, amount: 380_000 * infl, description: 'Energía eléctrica galpón y cámara de frío', partyId: 'pr-ene', receipt: receiptNo() })
    }
    if (day === 3 || day === 18) addMov({ type: 'egreso', categoryId: 'c-com', activity: 'Producción propia', method: pick(['Tarjeta', 'Efectivo']), accountId: pick(['a-caja', 'a-nac']), date: iso, amount: round(between(650_000, 1_100_000) * infl, 1000), description: 'Gasoil maquinaria y camioneta', receipt: day === 18 && d < 20 ? '' : receiptNo() })
    if (day === 22 && r() < 0.45) addMov({ type: 'egreso', categoryId: 'c-man', activity: 'Producción propia', method: 'Transferencia', accountId: 'a-nac', date: iso, amount: round(between(400_000, 1_900_000) * infl, 1000), description: pick(['Reparación tractor', 'Service sembradora', 'Repuestos cosechadora de arrastre', 'Mantenimiento cámara de frío']), receipt: d < 30 ? '' : receiptNo() })
    if (day === 1 && parseDate(iso).getMonth() % 3 === 0) addMov({ type: 'egreso', categoryId: 'c-arr', activity: 'Producción propia', method: 'Transferencia', accountId: 'a-nac', date: iso, amount: 9_800_000 * infl, description: 'Arrendamiento trimestral campo San Javier', receipt: receiptNo() })
    if (day === 25 && r() < 0.3) addMov({ type: 'ingreso', categoryId: 'c-srv', activity: 'Cuadrillas', method: 'Transferencia', accountId: 'a-nac', date: iso, amount: round(between(900_000, 2_400_000) * infl, 1000), description: 'Servicio de cuadrilla a productor vecino', receipt: receiptNo() })
    if (day === 12 && r() < 0.25) addMov({ type: 'ingreso', categoryId: 'c-oin', activity: 'Otros productos', method: 'Efectivo', accountId: 'a-caja', date: iso, amount: round(between(250_000, 700_000) * infl, 1000), description: 'Venta de descarte para alimento animal', receipt: '' })
  }

  // ─────────────── Ordenar, numerar y ajustar saldos iniciales ───────────────
  movements.sort((a, b) => (a.date === b.date ? a.id.localeCompare(b.id) : a.date.localeCompare(b.date)))
  const numbered: Movement[] = movements.map((m, i) => ({ ...m, number: `M-${String(i + 1).padStart(5, '0')}` }))
  for (const acc of accounts) {
    let bal = acc.openingBalance
    let min = bal
    for (const m of numbered.filter((x) => x.accountId === acc.id)) {
      bal += m.type === 'ingreso' ? m.amount : -m.amount
      min = Math.min(min, bal)
    }
    if (min < 500_000) acc.openingBalance = round(acc.openingBalance - min + 2_000_000, 100_000)
  }

  // Tipos de cambio de ejemplo, uno por semana (valores ficticios de la demo, no son cotizaciones reales).
  const fxRates: FxRate[] = []
  for (let d = START; d >= 0; d -= 7) {
    const rate = round(1450 / Math.pow(1.012, d / 30) * (1 + (r() - 0.5) * 0.01), 5)
    fxRates.push({ id: `fx-${d}`, date: D(d), rate, source: 'Ejemplo (demo)' })
  }

  const v4 = {
    version: 4,
    seededAt: today,
    settings: {
      companyName: 'Agropecuaria Los Álamos (demo)', cuit: '30-70000000-0', address: 'Ruta Nacional 3 km 845, Pedro Luro, Bs. As.',
      currency: 'ARS', fiscalYearStartMonth: 7, lowStockAlerts: true, overdueDays: 30,
      units: { ...DEFAULT_UNITS }, businessRoles: [...DEFAULT_ROLES],
    },
    clients, suppliers, products, locations, accounts, categories, movements: numbered, purchases, sales, adjustments,
    fields, campaigns, lots: lots.map(({ actualKgHa: _a, harvestStart: _h, ...l }) => l), harvests, crews, crewJobs, users, invoices: [], fxRates,
  }
  return enrichDemo(asDB(migrateTo(v4 as unknown as RawData, CURRENT_VERSION).data), today)
}

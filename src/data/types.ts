export type ID = string

export type MovementType = 'ingreso' | 'egreso'
export type PaymentMethod = 'Efectivo' | 'Transferencia' | 'Cheque' | 'Echeq' | 'Tarjeta' | 'Mercado Pago'
export const PAYMENT_METHODS: PaymentMethod[] = ['Efectivo', 'Transferencia', 'Cheque', 'Echeq', 'Tarjeta', 'Mercado Pago']

export type Activity = 'Producción propia' | 'Reventa de cebolla' | 'Otros productos' | 'Cuadrillas' | 'Ganadería' | 'Administración'
export const ACTIVITIES: Activity[] = ['Producción propia', 'Reventa de cebolla', 'Otros productos', 'Cuadrillas', 'Ganadería', 'Administración']

export interface Party {
  id: ID
  name: string
  cuit: string
  city: string
  phone: string
  email: string
  type: string
  notes: string
  createdAt: string
  /** Condición frente al IVA (para facturar). */
  ivaCondition?: IvaCondition
}
export type Client = Party
export type Supplier = Party

export interface Product {
  id: ID
  name: string
  variety: string
  minStockKg: number
  own: boolean // se produce en campos propios
  line: 'Cebolla' | 'Otros'
  /** Alícuota de IVA para facturar (%). */
  ivaRate?: number
  /** Tipo de cultivo (desde la versión 7). */
  crop?: CropGroup
}

export type CropGroup = 'Cebolla' | 'Hortaliza' | 'Cereal' | 'Oleaginosa' | 'Forrajera' | 'Otro'
export const CROP_GROUPS: CropGroup[] = ['Cebolla', 'Hortaliza', 'Cereal', 'Oleaginosa', 'Forrajera', 'Otro']
/** Cultivos habituales del valle para agregar con un clic. */
export const ZONE_CROPS: { name: string; variety: string; crop: CropGroup; yieldKgHa: number }[] = [
  { name: 'Cebolla', variety: 'Valenciana', crop: 'Cebolla', yieldKgHa: 50000 },
  { name: 'Cebolla', variety: 'Morada', crop: 'Cebolla', yieldKgHa: 40000 },
  { name: 'Zapallo', variety: 'Anco', crop: 'Hortaliza', yieldKgHa: 25000 },
  { name: 'Trigo', variety: 'Pan', crop: 'Cereal', yieldKgHa: 3500 },
  { name: 'Cebada', variety: 'Cervecera', crop: 'Cereal', yieldKgHa: 4000 },
  { name: 'Avena', variety: 'Grano', crop: 'Cereal', yieldKgHa: 2500 },
  { name: 'Maíz', variety: 'Grano', crop: 'Cereal', yieldKgHa: 11000 },
  { name: 'Girasol', variety: 'Aceitero', crop: 'Oleaginosa', yieldKgHa: 2800 },
  { name: 'Girasol', variety: 'Semilla bajo contrato', crop: 'Oleaginosa', yieldKgHa: 1800 },
  { name: 'Verdeo', variety: 'Avena / vicia', crop: 'Forrajera', yieldKgHa: 0 },
]

export interface Location {
  id: ID
  name: string
  kind: 'Galpón' | 'Cámara de frío' | 'Campo' | 'Playón'
  /** Stock en campo: establecimiento y forma (pila, big bags…). Desde la versión 7. */
  fieldId?: ID
  format?: FieldStockFormat
}
export type FieldStockFormat = 'Pila' | 'Big bags' | 'Bolsas' | 'Granel'

export interface Account {
  id: ID
  name: string
  /** "Valores": cartera de cheques recibidos todavía no depositados. */
  kind: 'Caja' | 'Banco' | 'Billetera virtual' | 'Valores'
  openingBalance: number
  /** Moneda de la cuenta (desde la versión 5). Los saldos se llevan en esta moneda. */
  currency: Currency
}

export interface Category {
  id: ID
  name: string
  type: MovementType
}

/**
 * A qué se imputa un pago o cobro. `settlement` es el pago de una liquidación de personal y
 * `advance` un anticipo a cuenta (su id es el de la cuadrilla o el empleado).
 * `onAccount` es un pago o cobro a cuenta de un proveedor o cliente, todavía sin imputar a una operación (su id es el del proveedor o cliente).
 */
export type LinkKind = 'purchase' | 'sale' | 'crewJob' | 'lease' | 'canon' | 'task' | 'input' | 'settlement' | 'advance' | 'onAccount' | 'load' | 'herd'

export interface Movement {
  id: ID
  number: string
  type: MovementType
  date: string // YYYY-MM-DD
  amount: number
  categoryId: ID
  activity: Activity
  accountId: ID
  method: PaymentMethod
  description: string
  receipt: string
  notes: string
  link?: { kind: LinkKind; id: ID }
  partyId?: ID // cliente o proveedor asociado
  transferId?: ID // par de movimientos de una transferencia entre cuentas propias
  lotId?: ID
  createdAt: string
  /** Moneda del importe: la de la cuenta (desde la versión 5). */
  currency: Currency
  /** Pesos por dólar del día. Obligatorio si la moneda es USD o si se imputa a una operación en dólares. */
  fxRate?: number
  /** Contraasiento de un cobro (p. ej. cheque rechazado): resta de lo cobrado en la operación vinculada. */
  reversal?: boolean
  /** Parte de un cobro o pago que se dividió al imputarlo (el resto quedó a cuenta): id del movimiento original. */
  splitFrom?: ID
}

/** Datos comerciales comunes a compras y ventas (desde la versión 5). */
export interface TradeTerms {
  /** Moneda de la operación. pricePerKg, flete y gastos están en esta moneda. */
  currency: Currency
  /** Pesos por dólar de la fecha de la operación. */
  fxRate?: number
  /** Unidad en que se cargó y se muestra la cantidad (el kg sigue siendo la base). */
  unit: UnitKey
  /** Kilos por unidad al momento de la operación (para que un cambio de configuración no altere el histórico). */
  unitKg: number
}

export interface Purchase extends TradeTerms {
  id: ID
  number: string
  date: string
  supplierId: ID
  productId: ID
  locationId: ID
  kg: number
  pricePerKg: number
  freight: number
  extraCosts: number
  dueDate: string
  notes: string
  createdAt: string
  /** Desde la versión 9: cómo se compra la mercadería, condiciones y origen (trazabilidad). */
  condition?: PurchaseCondition
  terms?: string
  origin?: { renspa?: string; place?: string }
}
export type PurchaseCondition = 'A granel en el campo' | 'Embolsada en el campo' | 'Puesta en galpón'
export const PURCHASE_CONDITIONS: PurchaseCondition[] = ['A granel en el campo', 'Embolsada en el campo', 'Puesta en galpón']
/** Condiciones de pago habituales (texto libre, éstas se proponen). */
export const PAYMENT_TERMS = ['Contado', 'Contra entrega', '50 % de anticipo y saldo a 30 días', 'A 30 días', 'Cheque a 60 días', 'E-cheq a 30/60/90 días']

/** Tipo de venta (desde la versión 9). */
export type SaleType = 'Contado' | 'Cuenta corriente' | 'Consignación' | 'Exportación'
export const SALE_TYPES: { value: SaleType; hint: string }[] = [
  { value: 'Contado', hint: 'Se cobra todo en el momento' },
  { value: 'Cuenta corriente', hint: 'Se cobra después, al vencimiento' },
  { value: 'Consignación', hint: 'El consignatario vende y después liquida, descontando comisión y gastos' },
  { value: 'Exportación', hint: 'En dólares, por camión' },
]
/** Liquidación de una venta en consignación (la hace el consignatario cuando vendió). */
export interface Consignment {
  /** Comisión del consignatario, en %. */
  commissionPct: number
  /** Gastos que descuenta el consignatario (flete, descarga, changarines), en la moneda de la venta. */
  charges: number
  /** Fecha y número de la liquidación. Sin fecha, la venta está "a liquidar" y el precio es estimado. */
  settledDate?: string
  number?: string
  /** Kilos efectivamente vendidos (puede haber merma o descarte en el mercado). */
  kgSold?: number
}

export type SaleStatus = 'Pendiente de entrega' | 'Entregada' | 'Cerrada' | 'Anulada'
export const SALE_STATUSES: SaleStatus[] = ['Pendiente de entrega', 'Entregada', 'Cerrada', 'Anulada']

export interface Sale extends TradeTerms {
  id: ID
  number: string
  date: string
  clientId: ID
  productId: ID
  locationId: ID
  kg: number
  pricePerKg: number
  expenses: number
  activity: Activity
  status: SaleStatus
  dueDate: string
  notes: string
  createdAt: string
  /** Desde la versión 9: tipo de venta, consignación y destino (exportación). */
  saleType?: SaleType
  consignment?: Consignment
  destination?: string
  /** Desde la versión 10: de qué partidas empacadas salió la mercadería (trazabilidad). */
  packLines?: PackAlloc[]
}

// ───────────────────────── Ganadería (desde la versión 12) ─────────────────────────
export const CATTLE_CATEGORIES: { value: string; hint: string }[] = [
  { value: 'Vacas', hint: 'Hembras adultas en servicio' },
  { value: 'Vaquillonas', hint: 'Hembras de reposición' },
  { value: 'Terneros', hint: 'Machos hasta el destete' },
  { value: 'Terneras', hint: 'Hembras hasta el destete' },
  { value: 'Novillitos', hint: 'Machos en recría' },
  { value: 'Novillos', hint: 'Machos para faena' },
  { value: 'Toros', hint: 'Reproductores' },
  { value: 'Vacas de descarte', hint: 'Para vender' },
]
export type HerdMoveKind = 'Existencia inicial' | 'Nacimiento' | 'Compra' | 'Venta' | 'Muerte' | 'Traslado' | 'Cambio de categoría'
export const HERD_KINDS: { value: HerdMoveKind; label: string; hint: string; sign: 1 | -1 | 0 }[] = [
  { value: 'Nacimiento', label: 'Nacimiento', hint: 'Terneros y terneras nacidos', sign: 1 },
  { value: 'Compra', label: 'Compra', hint: 'Entra hacienda comprada', sign: 1 },
  { value: 'Venta', label: 'Venta', hint: 'Con kilos y precio', sign: -1 },
  { value: 'Muerte', label: 'Muerte', hint: 'Con la causa', sign: -1 },
  { value: 'Traslado', label: 'Traslado', hint: 'De un campo a otro', sign: 0 },
  { value: 'Cambio de categoría', label: 'Cambio de categoría', hint: 'Destete, recría, descarte', sign: 0 },
  { value: 'Existencia inicial', label: 'Existencia inicial', hint: 'Para empezar a llevar el rodeo', sign: 1 },
]
export const HERD_CHANNELS = ['Remate feria', 'Consignataria', 'Directo a frigorífico', 'Particular']
export const DEATH_CAUSES = ['Parto', 'Enfermedad', 'Accidente', 'Predador', 'Sequía o frío', 'Desconocida']
/** Movimiento de hacienda. Las existencias del rodeo se calculan sumando los movimientos. */
export interface HerdMove {
  id: ID
  number: string
  date: string
  kind: HerdMoveKind
  /** Campo (establecimiento) y categoría. En un traslado, el campo de origen. */
  fieldId: ID
  category: string
  heads: number
  toFieldId?: ID
  toCategory?: string
  /** Compra y venta: cliente o proveedor, kilos totales (peso vivo), precio por kg y comisión. */
  partyId?: ID
  kg?: number
  pricePerKg?: number
  currency?: Currency
  fxRate?: number
  commissionPct?: number
  channel?: string
  dueDate?: string
  /** DT-e (documento de tránsito de SENASA), cargado a mano. */
  dte?: string
  cause?: string
  notes: string
  createdAt: string
}

// ───────────────────────── Precios de mercado (desde la versión 13) ─────────────────────────
/** Mercados que se proponen al cargar precios (se puede escribir otro). */
export const PRICE_MARKETS = ['Mercado Central de Buenos Aires', 'Mercado de Bahía Blanca', 'Precio en zona', 'Exportación (FOB)', 'Bolsa de Cereales de Bahía Blanca']
/** Un precio publicado o relevado: fecha, mercado, producto, calibre y unidad. Se carga a mano. */
export interface MarketPrice {
  id: ID
  date: string
  market: string
  productId: ID
  /** Calibre (cebolla). Vacío si el precio no distingue calibres. */
  caliber?: string
  /** Unidad en que se publica el precio (bolsa de 25, kg, tonelada…) y su peso en kg. */
  unit: UnitKey
  unitKg: number
  /** Precio por unidad: el más frecuente (o promedio), y el mínimo y el máximo si se publican. */
  price: number
  min?: number
  max?: number
  currency: Currency
  fxRate?: number
  /** De dónde salió: boletín del mercado, llamado al puestero, cámara… */
  source?: string
  notes?: string
  createdAt: string
}
/** Contra qué mercado se compara cada venta, según el tipo de venta. */
export interface PriceRefs { local: string; consignment: string; export: string }

// ───────────────────────── Logística (desde la versión 11) ─────────────────────────
export type LoadStatus = 'Programada' | 'Despachada' | 'Entregada' | 'Anulada'
export const LOAD_STATUSES: LoadStatus[] = ['Programada', 'Despachada', 'Entregada', 'Anulada']
/** Quién paga el flete. */
export type FreightPayer = 'Nosotros' | 'Cliente' | 'Proveedor'
export const FREIGHT_PAYERS: { value: FreightPayer; label: string }[] = [
  { value: 'Nosotros', label: 'Lo pagamos nosotros' },
  { value: 'Cliente', label: 'Lo paga el cliente' },
  { value: 'Proveedor', label: 'Lo paga el productor' },
]
export type LoadDocKey = 'remito' | 'dtve' | 'origen' | 'fito'
/** Documentación de una carga. Se carga a mano (número, fecha y adjunto): no se conecta con SENASA. */
export const LOAD_DOCS: { key: LoadDocKey; label: string; hint: string; exportOnly?: boolean }[] = [
  { key: 'remito', label: 'Remito', hint: 'Acompaña la mercadería' },
  { key: 'dtve', label: 'DTV-e', hint: 'Documento de Tránsito Vegetal electrónico (SENASA)' },
  { key: 'origen', label: 'Certificado de origen', hint: 'Exportación', exportOnly: true },
  { key: 'fito', label: 'Certificado fitosanitario', hint: 'Exportación (SENASA)', exportOnly: true },
]
export interface LoadDoc { number: string; date?: string }
/** Carga o viaje: camión, chofer, ruta, mercadería, flete y papeles. */
export interface Load {
  id: ID
  number: string
  /** Fecha de carga (o programada). */
  date: string
  status: LoadStatus
  /** Transportista cargado como proveedor, o el nombre suelto. */
  carrierId?: ID
  carrier?: string
  driver: string
  driverDni?: string
  /** Patentes del camión y del acoplado o semi. */
  truck: string
  trailer?: string
  /** Depósito de donde sale (si es propio) y texto del origen y destino. */
  originLocationId?: ID
  origin: string
  destination: string
  /** Ventas que viajan en esta carga (cada venta va en una sola carga). */
  saleIds: ID[]
  kg: number
  units?: number
  unit?: UnitKey
  freight: { amount: number; currency: Currency; fxRate?: number; payer: FreightPayer; /** Ya está cargado como gasto de la venta. */ inSale?: boolean }
  docs: Partial<Record<LoadDocKey, LoadDoc>>
  /** Exportación: pide certificado de origen y fitosanitario (se marca solo si alguna venta es de exportación). */
  export?: boolean
  dispatchedAt?: string
  deliveredAt?: string
  notes: string
  createdAt: string
}

// ───────────────────────── Galpón de empaque (desde la versión 10) ─────────────────────────
/** De dónde viene la mercadería que entra al galpón. */
export type PackOrigin =
  | { kind: 'lot'; lotId: ID }
  | { kind: 'purchase'; purchaseId: ID }
  | { kind: 'other'; producer: string; renspa?: string; place?: string }
export type PackMarket = 'Mercado interno' | 'Exportación'
export const PACK_MARKETS: PackMarket[] = ['Mercado interno', 'Exportación']
export type PackQuality = 'Primera' | 'Segunda'
/** Calibres de cebolla (diámetro aproximado). */
export const CALIBERS: { value: string; hint: string }[] = [
  { value: 'Calibre 1', hint: '35 a 50 mm' },
  { value: 'Calibre 2', hint: '50 a 60 mm' },
  { value: 'Calibre 3', hint: '60 a 70 mm' },
  { value: 'Calibre 4', hint: '70 a 80 mm' },
  { value: 'Calibre 5', hint: 'más de 80 mm' },
  { value: 'Mixta', hint: 'calibres mezclados' },
]
/** Un tipo de producto empacado dentro de la partida: calibre, calidad, destino y envase. */
export interface PackLine {
  id: ID
  caliber: string
  quality: PackQuality
  market: PackMarket
  /** Envase: bolsa de 20 o 25 kg, big bag o granel (kg). */
  unit: UnitKey
  unitKg: number
  units: number
  kg: number
}
/** Partida empacada: ingreso al galpón, clasificación, descarte y merma. Su número es el lote de empaque. */
export interface PackRun {
  id: ID
  number: string
  date: string
  productId: ID
  /** De dónde sale la mercadería (pila en el campo, acopio o el mismo galpón). */
  fromLocationId: ID
  /** Galpón donde queda lo empacado. */
  locationId: ID
  kgIn: number
  origin: PackOrigin
  lines: PackLine[]
  /** Descarte (podrida, brotada, deforme). La merma es lo que falta: ingreso − empacado − descarte. */
  discardKg: number
  notes: string
  createdAt: string
}
/** Kilos de una venta que salieron de un renglón de una partida empacada. */
export interface PackAlloc { lineId: ID; kg: number }

export interface StockAdjustment {
  id: ID
  date: string
  productId: ID
  locationId: ID
  kg: number // positivo entra, negativo sale (merma, descarte)
  reason: string
  /** Origen del ajuste: pago de un arrendamiento en especie o un empaque (descarte, merma y traslado al galpón). */
  ref?: { kind: 'lease' | 'pack'; id: ID }
  /** Tipo de ajuste (desde la versión 7). Un traslado son dos ajustes con el mismo transferId. */
  kind?: AdjustmentKind
  transferId?: ID
}
export type AdjustmentKind = 'merma' | 'descarte' | 'traslado' | 'recuento'

export interface Field {
  id: ID
  name: string
  location: string
  hectares: number
  tenure: 'Propio' | 'Arrendado'
  notes: string
  /** Centro aproximado del campo [lat, lng] para el mapa. Opcional. */
  center?: [number, number]
  /** N° de RENSPA del establecimiento (desde la versión 6). */
  renspa?: string
  /** Hectáreas con derecho o posibilidad de riego. */
  irrigableHa?: number
}

/**
 * Lote físico (parcela): la tierra, que no cambia de una campaña a otra.
 * Cada campaña, lo que se siembra en él es un `Lot` (siembra) con `plotId`.
 */
export interface Plot {
  id: ID
  fieldId: ID
  name: string
  hectares: number
  soilType: string
  irrigable: boolean
  coords?: [number, number][]
  notes: string
}

/** Tenencia de un lote físico en una campaña. */
export type TenureKind = 'propio' | 'arrendado' | 'cedido' | 'medieria'
export const TENURE_LABEL: Record<TenureKind, string> = { propio: 'Propio', arrendado: 'Arrendado (yo arriendo)', cedido: 'Cedido (me arriendan)', medieria: 'Mediería' }
export interface Tenancy { id: ID; plotId: ID; campaignId: ID; kind: TenureKind; leaseId?: ID }

/** Contrato de arrendamiento. "tomado": yo arriendo y pago; "cedido": arriendo mi campo y cobro. */
export interface Lease {
  id: ID
  number: string
  direction: 'tomado' | 'cedido'
  /** Propietario (si lo tomo) o arrendatario (si lo cedo). */
  partyName: string
  partyId?: ID
  plotIds: ID[]
  campaignId: ID
  startDate: string
  endDate: string
  /** fijo: importe en $ o USD; especie: cantidad de un producto (p. ej. bolsas de cebolla); porcentaje: % de la cosecha. */
  priceType: 'fijo' | 'especie' | 'porcentaje'
  currency: Currency
  /** Producto y unidad para pagos en especie o porcentaje. */
  kindProductId?: ID
  kindUnit?: UnitKey
  kindUnitKg?: number
  percent?: number
  /** Cuotas: importe (fijo) o cantidad en la unidad del contrato (especie). */
  installments: { id: ID; dueDate: string; amount: number; note: string }[]
  notes: string
}

/** Derecho de riego de un establecimiento y su consorcio. */
export interface WaterRight { id: ID; fieldId: ID; consortium: string; rightHa: number; notes: string }
/** Cuota del canon de riego. Se paga con un movimiento vinculado (link 'canon'). */
export interface CanonInstallment { id: ID; waterRightId: ID; period: string; dueDate: string; amount: number; currency: Currency }
/** Turno de riego en un lote físico. */
export interface IrrigationTurn { id: ID; plotId: ID; date: string; hours: number; notes: string }

export type CampaignStatus = 'Planificada' | 'En curso' | 'Finalizada'
export interface Campaign {
  id: ID
  name: string
  startDate: string
  endDate: string
  status: CampaignStatus
  /** Presupuesto por rubro de costo (nombre del rubro → monto). Opcional. */
  budget?: Record<string, number>
}

export type LotStatus = 'En preparación' | 'Sembrado' | 'En crecimiento' | 'En cosecha' | 'Cosechado' | 'En descanso'
export const LOT_STATUSES: LotStatus[] = ['En preparación', 'Sembrado', 'En crecimiento', 'En cosecha', 'Cosechado', 'En descanso']

export interface Lot {
  id: ID
  fieldId: ID
  campaignId: ID
  name: string
  hectares: number
  productId: ID
  sowingDate: string
  status: LotStatus
  expectedYieldKgHa: number
  irrigation: string
  /** Contorno del lote en el mapa: lista de puntos [lat, lng]. Opcional. */
  coords?: [number, number][]
  /** Lote físico donde se hizo esta siembra (desde la versión 6). */
  plotId?: ID
  /** Datos de siembra (desde la versión 7). */
  cycle?: SowingCycle
  bed?: BedType
  /** Líneas por tablón o por surco. */
  rowsPerBed?: number
  seedKgHa?: number
  /** Densidad lograda o buscada (plantas por hectárea). */
  plantsHa?: number
  /** Lote o partida de la semilla (trazabilidad). */
  seedLot?: string
  /** Siembra bajo contrato (p. ej. girasol semilla): empresa y condiciones. */
  contract?: string
}
export type SowingCycle = 'Temprana' | 'Intermedia' | 'Tardía'
export type BedType = 'Tablón' | 'Surco' | 'Plano'

/** Insumos con stock: semillas, fertilizantes, fitosanitarios, combustible (desde la versión 7). */
export type InputKind = 'Semilla' | 'Fertilizante' | 'Herbicida' | 'Insecticida' | 'Fungicida' | 'Combustible' | 'Otro'
export const INPUT_KINDS: InputKind[] = ['Semilla', 'Fertilizante', 'Herbicida', 'Insecticida', 'Fungicida', 'Combustible', 'Otro']
export type InputUnit = 'kg' | 'l' | 'unidad'
export interface Input { id: ID; name: string; kind: InputKind; unit: InputUnit; minStock: number; notes: string }
/**
 * Movimiento de stock de un insumo. Entrada (compra): qty > 0 con costo unitario.
 * Salida (consumo en una labor): qty < 0 con taskId y lotId; se valúa al costo promedio.
 */
export interface InputMove {
  id: ID
  inputId: ID
  date: string
  qty: number
  unitCost?: number
  currency: Currency
  fxRate?: number
  supplierId?: ID
  taskId?: ID
  lotId?: ID
  notes: string
}

/** Labores del cuaderno de campo (desde la versión 7). */
export type TaskKind = 'Preparación de suelo' | 'Siembra' | 'Trasplante' | 'Fertilización' | 'Pulverización' | 'Riego' | 'Desmalezado' | 'Cosecha' | 'Otra'
export const TASK_KINDS: TaskKind[] = ['Preparación de suelo', 'Siembra', 'Trasplante', 'Fertilización', 'Pulverización', 'Riego', 'Desmalezado', 'Cosecha', 'Otra']
export interface FieldTask {
  id: ID
  lotId: ID
  date: string
  kind: TaskKind
  /** Propio (maquinaria y gente propia) o contratista (se le paga por hectárea). */
  mode: 'propio' | 'contratista'
  contractorId?: ID
  hectares: number
  /** Precio por hectárea del contratista, en la moneda de la labor. */
  costPerHa: number
  currency: Currency
  fxRate?: number
  notes: string
}

export interface Harvest {
  id: ID
  date: string
  lotId: ID
  productId: ID
  locationId: ID
  kg: number
  notes: string
  /** Desde la versión 7: forma de cosecha, unidad en que se cargó, calidad y cuadrilla. */
  method?: 'Manual' | 'Mecánica'
  unit?: UnitKey
  unitKg?: number
  quality?: HarvestQuality
  crewId?: ID
}
export type HarvestQuality = 'Primera' | 'Segunda' | 'Mezcla' | 'Descarte'
export const HARVEST_QUALITIES: HarvestQuality[] = ['Primera', 'Segunda', 'Mezcla', 'Descarte']

/** Tipo de personal. Opcional: sólo se muestra si fue registrado explícitamente. */
export type LaborType = 'Personal propio' | 'Personal de terceros' | 'Cuadrilla externa'
export const LABOR_TYPES: LaborType[] = ['Personal propio', 'Personal de terceros', 'Cuadrilla externa']

export interface Crew {
  id: ID
  name: string
  laborType?: LaborType
  leader: string
  phone: string
  members: number
  dailyRate: number // por jornal (persona/día)
  specialty: string
  active: boolean
  /** Forma de pago habitual (desde la versión 8): por jornal o a destajo (bolsa, big bag…). */
  basis?: PayBasis
  /** Precio por unidad cuando cobran a destajo (por bolsa, big bag, kg o hectárea). */
  unitRate?: number
}

/** Cómo se paga un trabajo: por jornal (personas × días) o a destajo por unidad. */
export type PayBasis = 'jornal' | 'bolsa' | 'bigbag' | 'kg' | 'ha'
export const PAY_BASES: { value: PayBasis; label: string; unit: string; units: string }[] = [
  { value: 'jornal', label: 'Por jornal', unit: 'jornal', units: 'jornales' },
  { value: 'bolsa', label: 'Por bolsa', unit: 'bolsa', units: 'bolsas' },
  { value: 'bigbag', label: 'Por big bag', unit: 'big bag', units: 'big bags' },
  { value: 'kg', label: 'Por kg', unit: 'kg', units: 'kg' },
  { value: 'ha', label: 'Por hectárea', unit: 'ha', units: 'ha' },
]

export interface CrewJob {
  id: ID
  date: string
  /** Cuadrilla que hizo el trabajo. Vacío si lo hizo un empleado (employeeId). */
  crewId: ID
  lotId: ID
  task: string
  workers: number
  days: number
  /** Jornal por persona y día, o precio por unidad si es a destajo. */
  rate: number
  notes: string
  /** Desde la versión 8: empleado (en lugar de cuadrilla), forma de pago, cantidad a destajo y cosecha de origen. */
  employeeId?: ID
  basis?: PayBasis
  qty?: number
  harvestId?: ID
}

/** Personal permanente o por jornal (desde la versión 8). */
export interface Employee {
  id: ID
  name: string
  cuil: string
  phone: string
  /** Puesto: encargado, tractorista, regador… */
  position: string
  pay: 'mensual' | 'jornal'
  /** Sueldo mensual o valor del jornal, según `pay`. */
  salary: number
  startDate: string
  active: boolean
  notes: string
}

/**
 * Liquidación de personal (desde la versión 8): reúne los trabajos de un período, el sueldo,
 * premios y descuentos, y descuenta los anticipos ya pagados. Lo que queda es el neto a pagar.
 */
export interface Settlement {
  id: ID
  number: string
  date: string
  from: string
  to: string
  crewId?: ID
  employeeId?: ID
  /** Trabajos incluidos y el importe que se liquida de cada uno (su saldo al liquidar). */
  jobs: { jobId: ID; amount: number }[]
  /** Sueldo del período (personal mensual). */
  salary: number
  /** Premios, horas extra, bonificaciones. */
  extras: number
  /** Otros descuentos. */
  deductions: number
  /** Anticipos (movimientos) que se descuentan. */
  advanceIds: ID[]
  /** Imputación del sueldo: a un lote, prorrateado entre los lotes de una campaña, o a gastos generales. */
  lotId?: ID
  campaignId?: ID
  notes: string
}

export type Role = 'Administrador' | 'Encargado' | 'Administrativo' | 'Solo lectura'
export interface User {
  id: ID
  name: string
  email: string
  role: Role
  active: boolean
  lastAccess: string
}

/** Registro de actividad: quién cambió qué y cuándo (desde la versión 15). */
export interface ChangeLogItem { coll: string; added: number; changed: number; removed: number; /** Número o nombre del primer registro tocado. */ ref?: string; /** Id del registro, si fue uno solo. */ id?: string }
export interface ChangeLog {
  id: ID
  /** Fecha y hora (ISO). */
  at: string
  userId: ID
  userName: string
  summary: string
  items: ChangeLogItem[]
}

/** Monedas: el peso es la moneda base; el dólar se convierte con el tipo de cambio de cada fecha. */
export type Currency = 'ARS' | 'USD'
export const CURRENCIES: Currency[] = ['ARS', 'USD']

/** Tipo de cambio ARS por 1 USD en una fecha (carga manual). */
export interface FxRate {
  id: ID
  date: string // YYYY-MM-DD
  rate: number // pesos por dólar
  source: string // p. ej. "BNA vendedor", "MEP", "acordado"
}

/** Unidades de carga. La base es siempre el kg; las cabezas son para hacienda (no se convierten a kg). */
export type UnitKey = 'kg' | 'bolsa20' | 'bolsa25' | 'bigbag' | 't' | 'cabeza'
/** Peso real (en kg) de cada envase. Configurable: una "bolsa de 20" puede pesar 19,5 kg netos. */
export interface UnitSettings {
  bolsa20Kg: number
  bolsa25Kg: number
  bigBagKg: number
}

/** Roles del negocio: definen qué módulos se muestran. Una empresa puede tener varios a la vez. */
export type BusinessRole = 'propietario' | 'productor' | 'acopiador' | 'empacador' | 'exportador' | 'ganadero'
export const BUSINESS_ROLES: { value: BusinessRole; label: string; hint: string }[] = [
  { value: 'propietario', label: 'Propietario de campo', hint: 'Lo trabaja, lo arrienda o hace mediería' },
  { value: 'productor', label: 'Productor', hint: 'Siembra y cosecha, en campo propio o arrendado' },
  { value: 'acopiador', label: 'Comprador / acopiador', hint: 'Compra cebolla a otros productores' },
  { value: 'empacador', label: 'Empacador', hint: 'Galpón: clasifica y embolsa' },
  { value: 'exportador', label: 'Vendedor / exportador', hint: 'Mercado interno y exportación' },
  { value: 'ganadero', label: 'Ganadero', hint: 'Hacienda: rodeo, altas, bajas y ventas' },
]

/** Cheques y e-cheq recibidos (de clientes) y emitidos (propios, a proveedores). */
export type ChequeStatus = 'En cartera' | 'Depositado' | 'Endosado' | 'Acreditado' | 'Rechazado' | 'Emitido' | 'Debitado' | 'Anulado'
export interface Cheque {
  id: ID
  direction: 'recibido' | 'emitido'
  kind: 'Cheque' | 'Echeq'
  number: string
  bank: string
  /** Quien firma el cheque (librador). */
  drawer: string
  partyId?: ID
  amount: number
  currency: Currency
  issueDate: string
  /** Fecha de pago (cheques de pago diferido). */
  dueDate: string
  status: ChequeStatus
  /** Movimiento que lo originó (cobro o pago). */
  movementId?: ID
  /** Movimientos posteriores: depósito, endoso, rechazo. */
  history: { date: string; status: ChequeStatus; note: string; movementId?: ID }[]
  notes: string
}

export interface Settings {
  companyName: string
  cuit: string
  address: string
  currency: 'ARS'
  fiscalYearStartMonth: number
  lowStockAlerts: boolean
  overdueDays: number
  /** Ubicación del establecimiento (clima y mapa). */
  location?: { lat: number; lng: number; label: string }
  /** WhatsApp de quien recibe los reportes. */
  reportPhone?: string
  /** Datos fiscales del emisor para la factura electrónica. */
  fiscal?: FiscalSettings
  /** Peso de cada envase (desde la versión 4 de los datos). */
  units: UnitSettings
  /** Roles del negocio activos (desde la versión 4 de los datos). */
  businessRoles: BusinessRole[]
  /** Mercado de referencia para comparar las ventas (desde la versión 13). */
  priceRefs?: PriceRefs
  /** Cómo se arman los costos por lote (desde la versión 14): qué parte de la administración se carga a la producción (%). */
  costing?: { adminShare: number }
}

export type IvaCondition = 'Responsable Inscripto' | 'Monotributo' | 'Exento' | 'Consumidor Final'
export const IVA_CONDITIONS: IvaCondition[] = ['Responsable Inscripto', 'Monotributo', 'Exento', 'Consumidor Final']

export interface FiscalSettings {
  ivaCondition: 'Responsable Inscripto' | 'Monotributo'
  ptoVta: number
  iibb: string
  startDate: string // inicio de actividades
}

export interface InvoiceItem { description: string; qty: number; unit: string; price: number; ivaRate: number }

export interface Invoice {
  id: ID
  cbteTipo: number // 1 A, 6 B, 11 C, 3/8/13 notas de crédito
  ptoVta: number
  numero: number
  fecha: string
  clientId: ID
  docTipo: number
  docNro: string
  condIvaReceptor: number
  items: InvoiceItem[]
  neto: number
  iva: { id: number; rate: number; base: number; importe: number }[]
  total: number
  cae: string
  caeVto: string
  env: 'simulacion' | 'homologacion' | 'produccion'
  saleId?: ID
  asoc?: { cbteTipo: number; ptoVta: number; numero: number; fecha: string; invoiceId: ID }
  observaciones: string[]
  createdAt: string
}


export interface DB {
  version: number
  seededAt: string
  settings: Settings
  clients: Client[]
  suppliers: Supplier[]
  products: Product[]
  locations: Location[]
  accounts: Account[]
  categories: Category[]
  movements: Movement[]
  purchases: Purchase[]
  sales: Sale[]
  adjustments: StockAdjustment[]
  fields: Field[]
  campaigns: Campaign[]
  lots: Lot[]
  harvests: Harvest[]
  crews: Crew[]
  crewJobs: CrewJob[]
  users: User[]
  invoices: Invoice[]
  /** Tipos de cambio ARS/USD por fecha (desde la versión 4). */
  fxRates: FxRate[]
  /** Partidas del galpón de empaque (desde la versión 10). */
  packRuns: PackRun[]
  /** Cargas y viajes con su documentación (desde la versión 11). */
  loads: Load[]
  /** Movimientos de hacienda (desde la versión 12). */
  herdMoves: HerdMove[]
  /** Precios de mercado cargados a mano (desde la versión 13). */
  marketPrices: MarketPrice[]
  /** Cartera de cheques y e-cheq (desde la versión 5). */
  cheques: Cheque[]
  /** Tierras, tenencia, arrendamientos y riego (desde la versión 6). */
  plots: Plot[]
  tenancies: Tenancy[]
  leases: Lease[]
  waterRights: WaterRight[]
  canonInstallments: CanonInstallment[]
  irrigationTurns: IrrigationTurn[]
  /** Labores e insumos (desde la versión 7). */
  inputs: Input[]
  inputMoves: InputMove[]
  fieldTasks: FieldTask[]
  /** Personal y liquidaciones (desde la versión 8). */
  employees: Employee[]
  settlements: Settlement[]
  /** Quién cambió qué (desde la versión 15). Se guardan los últimos 400. */
  changeLog: ChangeLog[]
}

export type CollectionKey = {
  [K in keyof DB]: DB[K] extends { id: ID }[] ? K : never
}[keyof DB]

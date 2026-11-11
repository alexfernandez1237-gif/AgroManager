export type ID = string

export type MovementType = 'ingreso' | 'egreso'
export type PaymentMethod = 'Efectivo' | 'Transferencia' | 'Cheque' | 'Echeq' | 'Tarjeta' | 'Mercado Pago'
export const PAYMENT_METHODS: PaymentMethod[] = ['Efectivo', 'Transferencia', 'Cheque', 'Echeq', 'Tarjeta', 'Mercado Pago']

export type Activity = 'Producción propia' | 'Reventa de cebolla' | 'Otros productos' | 'Cuadrillas' | 'Administración'
export const ACTIVITIES: Activity[] = ['Producción propia', 'Reventa de cebolla', 'Otros productos', 'Cuadrillas', 'Administración']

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
}

export interface Location {
  id: ID
  name: string
  kind: 'Galpón' | 'Cámara de frío' | 'Campo' | 'Playón'
}

export interface Account {
  id: ID
  name: string
  kind: 'Caja' | 'Banco' | 'Billetera virtual'
  openingBalance: number
}

export interface Category {
  id: ID
  name: string
  type: MovementType
}

export type LinkKind = 'purchase' | 'sale' | 'crewJob'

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
}

export interface Purchase {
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
}

export type SaleStatus = 'Pendiente de entrega' | 'Entregada' | 'Cerrada' | 'Anulada'
export const SALE_STATUSES: SaleStatus[] = ['Pendiente de entrega', 'Entregada', 'Cerrada', 'Anulada']

export interface Sale {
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
}

export interface StockAdjustment {
  id: ID
  date: string
  productId: ID
  locationId: ID
  kg: number // positivo entra, negativo sale (merma, descarte)
  reason: string
}

export interface Field {
  id: ID
  name: string
  location: string
  hectares: number
  tenure: 'Propio' | 'Arrendado'
  notes: string
  /** Centro aproximado del campo [lat, lng] para el mapa. Opcional. */
  center?: [number, number]
}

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
}

export interface Harvest {
  id: ID
  date: string
  lotId: ID
  productId: ID
  locationId: ID
  kg: number
  notes: string
}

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
}

export interface CrewJob {
  id: ID
  date: string
  crewId: ID
  lotId: ID
  task: string
  workers: number
  days: number
  rate: number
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
  /** Precios de referencia de mercado cargados manualmente. */
  refPrices?: RefPrice[]
  /** Datos fiscales del emisor para la factura electrónica. */
  fiscal?: FiscalSettings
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

export interface RefPrice {
  id: ID
  productId: ID
  date: string
  price: number // $/kg
  source: string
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
}

export type CollectionKey = {
  [K in keyof DB]: DB[K] extends { id: ID }[] ? K : never
}[keyof DB]

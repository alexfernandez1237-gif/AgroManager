/**
 * Sincronización por registros: cada registro (venta, movimiento, lote…) viaja entero y gana el último que
 * llega al servidor. La app guarda una "base" (cómo estaban los datos en la última sincronización); lo que
 * cambió desde ahí es lo que se manda. Acá solo hay funciones puras; la conexión está en sync-client.ts.
 */
import type { ChangeLog, ChangeLogItem, DB, User } from './types'
import { SYNC_COLLECTIONS, deniedChange } from './permissions'

/** Un registro que cambió. data = null: se borró. */
export interface Change { coll: string; id: string; data: unknown | null }
/** Un registro tal como lo tiene el servidor. */
export interface ServerRecord extends Change { rev: number; by?: string; at?: string }

type Rec = { id: string }
const SETTINGS = 'settings'
const list = (db: DB, coll: string) => ((db as unknown as Record<string, Rec[] | undefined>)[coll] ?? [])
const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b)

/** Qué cambió de `base` a `cur`. Sin base (primera vez), todo cuenta como nuevo. */
export function diffDB(base: DB | null, cur: DB, colls: string[] = SYNC_COLLECTIONS): Change[] {
  const out: Change[] = []
  for (const coll of colls) {
    const a = base ? list(base, coll) : []
    const b = list(cur, coll)
    if (a === b) continue
    const prev = new Map(a.map((r) => [r.id, r]))
    const seen = new Set<string>()
    for (const r of b) {
      seen.add(r.id)
      const p = prev.get(r.id)
      if (p !== r && (!p || !same(p, r))) out.push({ coll, id: r.id, data: r })
    }
    for (const r of a) if (!seen.has(r.id)) out.push({ coll, id: r.id, data: null })
  }
  if (!base || !same(base.settings, cur.settings)) out.push({ coll: SETTINGS, id: SETTINGS, data: cur.settings })
  return out
}

/** Aplica registros (del servidor o propios) sobre los datos, sin modificar el original. */
/**
 * Vuelve a poner los registros restaurados ("Deshacer") en el lugar que tenían en `snapshot`, en vez de al final:
 * así una lista ordenada por fecha muestra el registro donde estaba (a igual fecha manda el orden original).
 */
export function restoreOrder(db: DB, snapshot: DB, recs: Change[]): DB {
  const next = { ...db } as unknown as Record<string, unknown>
  const snap = snapshot as unknown as Record<string, unknown>
  const colls = new Set(recs.filter((r) => r.data !== null && r.coll !== SETTINGS).map((r) => r.coll))
  for (const coll of colls) {
    const before = snap[coll] as Rec[] | undefined
    const cur = next[coll] as Rec[] | undefined
    if (!before || !cur) continue
    const rank = new Map(before.map((r, i) => [r.id, i]))
    const ids = new Set(recs.filter((r) => r.coll === coll && r.data !== null).map((r) => r.id))
    const moved = cur.filter((r) => ids.has(r.id))
    let arr = cur.filter((r) => !ids.has(r.id))
    for (const r of moved.sort((a, b) => (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity))) {
      const k = rank.get(r.id)
      if (k === undefined) { arr.push(r); continue }
      const at = arr.findIndex((x) => (rank.get(x.id) ?? Infinity) > k)
      arr = at < 0 ? [...arr, r] : [...arr.slice(0, at), r, ...arr.slice(at)]
    }
    next[coll] = arr
  }
  return next as unknown as DB
}

export function applyRecords(db: DB, recs: Change[]): DB {
  if (!recs.length) return db
  const next = { ...db } as unknown as Record<string, unknown>
  const byColl = new Map<string, Change[]>()
  for (const r of recs) {
    if (r.coll === SETTINGS) { if (r.data) next.settings = r.data; continue }
    byColl.set(r.coll, [...(byColl.get(r.coll) ?? []), r])
  }
  for (const [coll, rs] of byColl) {
    const cur = (next[coll] as Rec[] | undefined) ?? []
    const pos = new Map(cur.map((r, i) => [r.id, i]))
    const arr = [...cur]
    const drop = new Set<string>()
    for (const r of rs) {
      const i = pos.get(r.id)
      if (r.data === null) { if (i !== undefined) drop.add(r.id); continue }
      if (i !== undefined) arr[i] = r.data as Rec
      else { pos.set(r.id, arr.length); arr.push(r.data as Rec) }
    }
    next[coll] = drop.size ? arr.filter((r) => !drop.has(r.id)) : arr
  }
  return next as unknown as DB
}

/** Arma los datos completos a partir de los registros del servidor (al entrar desde otro dispositivo). */
export function dbFromRecords(template: DB, recs: Change[], version: number): DB {
  const empty = { ...template, version } as unknown as Record<string, unknown>
  for (const c of SYNC_COLLECTIONS) empty[c] = []
  return applyRecords(empty as unknown as DB, recs.filter((r) => r.data !== null))
}

/** Valor actual de un registro en los datos (para comparar). */
export function recordOf(db: DB, coll: string, id: string): unknown {
  if (coll === SETTINGS) return db.settings
  return list(db, coll).find((r) => r.id === id) ?? null
}

/**
 * Junta la respuesta del servidor con lo que hay en pantalla. `sent` son los datos tal como estaban al mandar:
 * si un registro se volvió a tocar mientras tanto, se deja lo local (se manda en la próxima vuelta).
 */
export function mergeResponse(base: DB, sent: DB, latest: DB, recs: Change[]) {
  let kept = 0
  const take = recs.filter((r) => {
    const now = recordOf(latest, r.coll, r.id)
    if (!same(now, recordOf(sent, r.coll, r.id))) { kept++; return false }
    return !same(now, r.data)
  })
  return { base: applyRecords(base, recs), local: applyRecords(latest, take), kept, applied: take.length }
}

// ───────────────────────── Registro de actividad ─────────────────────────
/** Nombre de cada tabla: singular, plural y género (para "nueva" o "nuevo"). */
const LABELS: Record<string, [string, string, 'f' | 'm']> = {
  movements: ['movimiento', 'movimientos', 'm'], cheques: ['cheque', 'cheques', 'm'], fxRates: ['tipo de cambio', 'tipos de cambio', 'm'], invoices: ['factura', 'facturas', 'f'],
  clients: ['cliente', 'clientes', 'm'], suppliers: ['proveedor', 'proveedores', 'm'], purchases: ['compra', 'compras', 'f'], sales: ['venta', 'ventas', 'f'], marketPrices: ['precio de mercado', 'precios de mercado', 'm'],
  fields: ['campo', 'campos', 'm'], plots: ['parcela', 'parcelas', 'f'], tenancies: ['tenencia', 'tenencias', 'f'], leases: ['arrendamiento', 'arrendamientos', 'm'], waterRights: ['derecho de riego', 'derechos de riego', 'm'],
  canonInstallments: ['cuota de canon', 'cuotas de canon', 'f'], irrigationTurns: ['turno de riego', 'turnos de riego', 'm'], campaigns: ['campaña', 'campañas', 'f'], lots: ['lote', 'lotes', 'm'],
  harvests: ['cosecha', 'cosechas', 'f'], inputs: ['insumo', 'insumos', 'm'], inputMoves: ['movimiento de insumos', 'movimientos de insumos', 'm'], fieldTasks: ['labor', 'labores', 'f'],
  locations: ['ubicación', 'ubicaciones', 'f'], adjustments: ['ajuste de stock', 'ajustes de stock', 'm'], packRuns: ['partida de empaque', 'partidas de empaque', 'f'], loads: ['carga', 'cargas', 'f'],
  herdMoves: ['movimiento de hacienda', 'movimientos de hacienda', 'm'], employees: ['empleado', 'empleados', 'm'], crews: ['cuadrilla', 'cuadrillas', 'f'], crewJobs: ['trabajo de cuadrilla', 'trabajos de cuadrilla', 'm'],
  settlements: ['liquidación', 'liquidaciones', 'f'], users: ['usuario', 'usuarios', 'm'], products: ['producto', 'productos', 'm'], accounts: ['cuenta', 'cuentas', 'f'], categories: ['categoría', 'categorías', 'f'],
}
export const collLabel = (coll: string, n = 1) => (LABELS[coll] ?? [coll, coll, 'm'])[n === 1 ? 0 : 1]
const refOf = (r: unknown) => {
  if (!r || typeof r !== 'object') return undefined
  const x = r as Record<string, unknown>
  const v = x.number ?? x.name ?? x.description
  return typeof v === 'string' && v ? v.slice(0, 40) : undefined
}
const VERBS = { added: ['nuevo', 'nueva', 'nuevos', 'nuevas'], changed: ['modificado', 'modificada', 'modificados', 'modificadas'], removed: ['borrado', 'borrada', 'borrados', 'borradas'] } as const

function paymentSummary(prev: DB, changes: Change[], items: Map<string, ChangeLogItem>) {
  const mov = items.get('movements')
  if (!mov || mov.changed || mov.removed || !mov.added) return undefined
  for (const [coll, it] of items) if (coll !== 'movements' && !((coll === 'sales' || coll === 'purchases' || coll === 'cheques') && !it.removed && (coll === 'cheques' || !it.added))) return undefined
  const ms = changes.filter((c) => c.coll === 'movements').map((c) => c.data as Record<string, unknown> | null)
  const links = ms.map((m) => m?.link as { kind: string; id: string } | undefined)
  const other = otherPayment(prev, items, links)
  if (other) return other
  const target = links.find((l) => l?.kind === 'sale' || l?.kind === 'purchase')
  if (!target || !links.every((l) => l && (l.kind === 'onAccount' || (l.kind === target.kind && l.id === target.id)))) return undefined
  const isSale = target.kind === 'sale'
  const op = (isSale ? prev.sales : prev.purchases).find((x) => x.id === target.id)
  if (!op) return undefined
  const rest = links.some((l) => l?.kind === 'onAccount')
  return `${isSale ? 'Cobro' : 'Pago'} de la ${isSale ? 'venta' : 'compra'} ${op.number}${rest ? ', y el resto a cuenta' : ''}`
}

/** Un pago (o cobro) de una labor, una compra de insumos, una operación de hacienda o un flete. */
function otherPayment(prev: DB, items: Map<string, ChangeLogItem>, links: ({ kind: string; id: string } | undefined)[]) {
  if (items.size !== 1) return undefined
  const t = links[0]
  if (!t || !links.every((l) => l && l.kind === t.kind && l.id === t.id)) return undefined
  const day = (iso: string) => iso.split('-').reverse().slice(0, 2).join('/')
  if (t.kind === 'task') { const x = prev.fieldTasks.find((y) => y.id === t.id); return x && `Pago de la labor ${x.kind.toLowerCase()} del ${day(x.date)}` }
  if (t.kind === 'input') { const x = prev.inputMoves.find((y) => y.id === t.id); const i = x && prev.inputs.find((y) => y.id === x.inputId); return x && `Pago de la compra de ${i?.name ?? 'insumos'} del ${day(x.date)}` }
  if (t.kind === 'herd') { const x = prev.herdMoves.find((y) => y.id === t.id); return x && `${x.kind === 'Venta' ? 'Cobro' : 'Pago'} de la ${x.kind.toLowerCase()} de hacienda ${x.number}` }
  if (t.kind === 'load') { const x = prev.loads.find((y) => y.id === t.id); return x && `Pago del flete de la carga ${x.number}` }
  return undefined
}

/** Resume un conjunto de cambios: "Venta V-0301 nueva, con su cobro" o "Lote 3 modificado y 2 labores nuevas". */
export function summarize(prev: DB, changes: Change[]): { summary: string; items: ChangeLogItem[] } {
  const items = new Map<string, ChangeLogItem>()
  for (const c of changes) {
    if (c.coll === 'changeLog') continue
    const had = items.get(c.coll)
    const it = had ?? { coll: c.coll, id: c.id, added: 0, changed: 0, removed: 0 }
    if (had && it.id !== c.id) delete it.id
    const before = recordOf(prev, c.coll, c.id)
    if (c.data === null) it.removed++
    else if (before === null) it.added++
    else it.changed++
    it.ref ??= refOf(c.data ?? before)
    items.set(c.coll, it)
  }
  // Un cobro o pago de una venta o compra (a veces dividido: una parte a la operación y el resto a cuenta).
  const pay = paymentSummary(prev, changes, items)
  if (pay) return { summary: pay, items: [...items.values()] }
  // Primero lo puntual ("Venta V-0301 nueva") y después lo que vino con eso ("2 movimientos nuevos").
  // Los movimientos que se cargan junto con una venta o una compra son su cobro o su pago: se dice así.
  const mov = items.get('movements')
  const owner = items.get('sales')?.added ? 'cobro' : items.get('purchases')?.added ? 'pago' : null
  let tail = ''
  if (mov && owner && mov.added && !mov.changed && !mov.removed) {
    tail = mov.added === 1 ? `, con su ${owner}` : `, con ${mov.added} ${owner}s`
    items.delete('movements')
  }
  const ordered = [...items.values()].sort((a, b) => (a.added + a.changed + a.removed) - (b.added + b.changed + b.removed))
  const parts = ordered.map((it) => {
    if (it.coll === 'settings') return 'configuración modificada'
    const n = it.added + it.changed + it.removed
    const kind = it.removed === n ? 'removed' : it.added === n ? 'added' : 'changed'
    const g = (LABELS[it.coll]?.[2] ?? 'm') === 'f' ? 1 : 0
    const verb = VERBS[kind][(n === 1 ? 0 : 2) + g]
    return n === 1 ? `${collLabel(it.coll)}${it.ref ? ` ${it.ref}` : ''} ${verb}` : `${n} ${collLabel(it.coll, n)} ${verb}`
  })
  const summary = parts.length ? parts[0][0].toUpperCase() + parts[0].slice(1) + (parts.length > 1 ? `${parts.length > 2 ? `, ${parts.slice(1, -1).join(', ')}` : ''} y ${parts.at(-1)}` : '') + tail : ''
  return { summary, items: [...items.values(), ...(tail && mov ? [mov] : [])] }
}

export const MAX_LOG = 400

/** Ventana en la que varios retoques seguidos del mismo registro quedan como una sola entrada (ms). */
const MERGE_MS = 3 * 60000

/** Agrega una entrada al registro de actividad (y recorta las más viejas). */
export function withLog(next: DB, prev: DB, changes: Change[], user: Pick<User, 'id' | 'name'> | undefined, at: string): DB {
  const real = changes.filter((c) => c.coll !== 'changeLog')
  if (!real.length || !user) return next
  const { summary, items } = summarize(prev, real)
  const log = next.changeLog ?? []
  const last = log.at(-1)
  // Escribir un nombre letra por letra o corregir un dato enseguida no llena el registro: se junta con la entrada anterior.
  if (last && last.userId === user.id && items.length === 1 && last.items.length === 1 && items[0].added + items[0].removed === 0
    && last.items[0].coll === items[0].coll && !!items[0].id && last.items[0].id === items[0].id && last.items[0].removed === 0
    && new Date(at).getTime() - new Date(last.at).getTime() < MERGE_MS) {
    return { ...next, changeLog: [...log.slice(0, -1), { ...last, at }] }
  }
  const entry: ChangeLog = { id: `log-${at.replace(/\D/g, '').slice(0, 17)}-${Math.random().toString(36).slice(2, 6)}`, at, userId: user.id, userName: user.name, summary, items }
  const all = [...log, entry]
  return { ...next, changeLog: all.length > MAX_LOG ? all.slice(all.length - MAX_LOG) : all }
}

/** Controla un cambio hecho en pantalla: si el usuario no puede hacerlo devuelve el motivo. */
export function checkChange(role: unknown, changes: Change[], next?: DB): { coll: string; message: string } | undefined {
  const denied = deniedChange(role, [...new Set(changes.map((c) => c.coll))])
  if (denied) return denied
  if (next && changes.some((c) => c.coll === 'users') && !next.users.some((u) => u.active && u.role === 'Administrador')) {
    return { coll: 'users', message: 'Tiene que quedar al menos un administrador activo: si no, nadie podría cambiar los usuarios.' }
  }
  return undefined
}

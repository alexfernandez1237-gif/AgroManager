import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Building2, Check, FileSpreadsheet, Package, Plus, Rocket, Sprout, Trash2, Wallet } from 'lucide-react'
import { useStore } from '@/data/store'
import type { Account, IvaCondition, Product } from '@/data/types'
import { Button, Field, Input, Modal, NumberInput, Select, useToast } from '@/components/ui'
import { cn, uid } from '@/lib/utils'

const STEPS = [
  { id: 'empresa', label: 'Empresa', icon: Building2 },
  { id: 'cuentas', label: 'Cuentas', icon: Wallet },
  { id: 'productos', label: 'Productos', icon: Package },
  { id: 'listo', label: 'Listo', icon: Rocket },
] as const

const DONE_KEY = 'agromanager:onboarding-done'
const markDone = () => { try { localStorage.setItem(DONE_KEY, '1') } catch { /* noop */ } }

/** ¿La empresa está vacía? (sin clientes, proveedores ni operaciones). */
export function useIsEmptyCompany() {
  const { db } = useStore()
  return !db.clients.length && !db.suppliers.length && !db.movements.length && !db.sales.length && !db.purchases.length
}

/**
 * Asistente de inicio para una empresa nueva: datos de la empresa, cuentas de dinero y productos.
 * Todo se guarda al final, en una sola operación.
 */
export function OnboardingWizard({ onClose }: { onClose: () => void }) {
  const { db, transact, user, can } = useStore()
  const toast = useToast()
  const navigate = useNavigate()
  const [step, setStep] = useState(0)
  // Si quedaron los datos de la empresa de demostración, el asistente arranca en blanco.
  const demoCompany = /\(demo\)/i.test(db.settings.companyName)
  const [company, setCompany] = useState({ companyName: demoCompany ? '' : db.settings.companyName, cuit: demoCompany ? '' : db.settings.cuit, address: demoCompany ? '' : db.settings.address, iva: (db.settings.fiscal?.ivaCondition ?? 'Responsable Inscripto') as IvaCondition })
  const [myName, setMyName] = useState(user?.name ?? '')
  const used = (accId: string) => db.movements.some((m) => m.accountId === accId)
  const [accounts, setAccounts] = useState<Account[]>(db.accounts.map((a) => ({ ...a })))
  const [products, setProducts] = useState<Product[]>(db.products.map((p) => ({ ...p })))
  const prodUsed = (id: string) => db.sales.some((s) => s.productId === id) || db.purchases.some((p) => p.productId === id) || db.lots.some((l) => l.productId === id) || db.harvests.some((h) => h.productId === id)
  const errors = step === 0 ? (!company.companyName.trim() ? 'Ingresá el nombre de la empresa.' : '') : step === 1 ? (!accounts.length ? 'Necesitás al menos una cuenta (por ejemplo, Caja).' : accounts.some((a) => !a.name.trim()) ? 'Cada cuenta necesita un nombre.' : '') : step === 2 ? (products.some((p) => !p.name.trim()) ? 'Cada producto necesita un nombre.' : '') : ''

  const finish = (go?: string) => {
    transact((d) => {
      d.settings = { ...d.settings, companyName: company.companyName.trim(), cuit: company.cuit.trim(), address: company.address.trim(), fiscal: { ...(d.settings.fiscal ?? { ptoVta: 1, iibb: '', startDate: '' }), ivaCondition: company.iva === 'Monotributo' ? 'Monotributo' : 'Responsable Inscripto' } }
      const me = user && d.users.find((u) => u.id === user.id)
      if (me && can('users') && myName.trim() && myName.trim() !== me.name) me.name = myName.trim()
      const keepAcc = new Set(accounts.map((a) => a.id))
      d.accounts = [...d.accounts.filter((a) => !keepAcc.has(a.id) && used(a.id)), ...accounts.map((a) => ({ ...a, name: a.name.trim() }))]
      const keepProd = new Set(products.map((p) => p.id))
      d.products = [...d.products.filter((p) => !keepProd.has(p.id) && prodUsed(p.id)), ...products.map((p) => ({ ...p, name: p.name.trim(), variety: p.variety.trim() }))]
    })
    markDone()
    toast({ tone: 'success', title: '¡Empresa lista!', description: 'Ya podés empezar a registrar operaciones.' })
    onClose()
    if (go) navigate(go)
  }
  const skip = () => { markDone(); onClose() }

  return (
    <Modal open onClose={step === 3 ? () => finish() : skip} size="lg" icon={<Rocket className="size-4" />} title="Configurá tu empresa" description="Cuatro pasos cortos. Todo se puede cambiar después en Configuración."
      footer={
        <>
          <span className="mr-auto text-[12.5px] text-negative">{errors}</span>
          {step > 0 && step < 3 && <Button variant="ghost" onClick={() => setStep(step - 1)}>Atrás</Button>}
          {step < 3 ? <Button variant="primary" disabled={!!errors} onClick={() => setStep(step + 1)}>Siguiente</Button> : <Button variant="primary" icon={<Check className="size-4" />} onClick={() => finish()}>Terminar</Button>}
        </>
      }>
      <ol className="flex items-center gap-2 mb-5">
        {STEPS.map((s, i) => (
          <li key={s.id} className="flex items-center gap-2 flex-1 last:flex-none">
            <button type="button" disabled={i > step} onClick={() => setStep(i)} className={cn('flex items-center gap-1.5 text-[12.5px] font-medium whitespace-nowrap', i <= step ? 'text-ink cursor-pointer' : 'text-faint')}>
              <span className={cn('size-6 rounded-full grid place-items-center text-[11px]', i < step ? 'bg-brand-600 text-on-brand' : i === step ? 'bg-brand-50 text-brand-700 ring-2 ring-brand-400' : 'bg-ink/[0.06]')}>{i < step ? <Check className="size-3.5" /> : i + 1}</span>
              <span className="hidden sm:inline">{s.label}</span>
            </button>
            {i < STEPS.length - 1 && <span className={cn('h-px flex-1', i < step ? 'bg-brand-400' : 'bg-line')} />}
          </li>
        ))}
      </ol>

      {step === 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Nombre o razón social" required className="sm:col-span-2"><Input autoFocus value={company.companyName} onChange={(e) => setCompany({ ...company, companyName: e.target.value })} placeholder="Ej.: Agropecuaria El Molino" /></Field>
          <Field label="CUIT"><Input value={company.cuit} onChange={(e) => setCompany({ ...company, cuit: e.target.value })} placeholder="30-12345678-9" /></Field>
          <Field label="Condición frente al IVA" hint="Define el tipo de factura que emitís."><Select value={company.iva} onChange={(e) => setCompany({ ...company, iva: e.target.value as IvaCondition })}><option>Responsable Inscripto</option><option>Monotributo</option></Select></Field>
          {user && can('users') && <Field label="Tu nombre" hint="Para saludarte y para saber quién cargó cada cosa." className="sm:col-span-2"><Input value={myName} onChange={(e) => setMyName(e.target.value)} placeholder="Ej.: Pedro Martínez" autoComplete="name" /></Field>}
          <Field label="Domicilio" className="sm:col-span-2"><Input value={company.address} onChange={(e) => setCompany({ ...company, address: e.target.value })} placeholder="Ruta, localidad, provincia" /></Field>
        </div>
      )}

      {step === 1 && (
        <div>
          <p className="text-[13px] text-muted mb-3">¿Dónde está la plata? Cargá cada caja, cuenta bancaria o billetera virtual con el saldo que tiene hoy.</p>
          <div className="flex flex-col gap-2">
            {accounts.map((a, i) => (
              <div key={a.id} className="grid grid-cols-[1fr_1fr_auto] sm:grid-cols-[1fr_170px_170px_auto] gap-2 items-center max-sm:pb-3 max-sm:border-b max-sm:border-line max-sm:last:border-0">
                <div className="col-span-2 sm:col-span-1 min-w-0"><Input value={a.name} onChange={(e) => setAccounts(accounts.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} placeholder="Nombre (ej.: Banco Nación)" aria-label="Nombre de la cuenta" /></div>
                <div className="max-sm:order-1 min-w-0"><Select value={a.kind} onChange={(e) => setAccounts(accounts.map((x, j) => (j === i ? { ...x, kind: e.target.value as Account['kind'] } : x)))} aria-label="Tipo de cuenta"><option>Caja</option><option>Banco</option><option>Billetera virtual</option></Select></div>
                <div className="max-sm:order-2 max-sm:col-span-2 min-w-0"><NumberInput value={a.openingBalance || ''} onChange={(v) => setAccounts(accounts.map((x, j) => (j === i ? { ...x, openingBalance: v === '' ? 0 : v } : x)))} prefix="$" placeholder="Saldo hoy" /></div>
                <Button variant="ghost" size="icon-sm" aria-label="Quitar cuenta" disabled={used(a.id)} title={used(a.id) ? 'Tiene movimientos: no se puede quitar' : undefined} onClick={() => setAccounts(accounts.filter((_, j) => j !== i))}><Trash2 className="size-3.5" /></Button>
              </div>
            ))}
          </div>
          <Button size="sm" className="mt-3" icon={<Plus className="size-3.5" />} onClick={() => setAccounts([...accounts, { id: uid('ac-'), name: '', kind: 'Banco', openingBalance: 0, currency: 'ARS' }])}>Agregar cuenta</Button>
        </div>
      )}

      {step === 2 && (
        <div>
          <p className="text-[13px] text-muted mb-3">¿Qué comprás, producís o vendés? El stock mínimo sirve para que la app te avise cuando falta mercadería.</p>
          <div className="flex flex-col gap-2">
            {products.map((p, i) => (
              <div key={p.id} className="grid grid-cols-[1fr_1fr_auto] sm:grid-cols-[1fr_1fr_150px_auto_auto] gap-2 items-center">
                <Input value={p.name} onChange={(e) => setProducts(products.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} placeholder="Producto (ej.: Cebolla)" aria-label="Producto" />
                <Input value={p.variety} onChange={(e) => setProducts(products.map((x, j) => (j === i ? { ...x, variety: e.target.value } : x)))} placeholder="Variedad" aria-label="Variedad" />
                <div className="hidden sm:block"><NumberInput value={p.minStockKg || ''} onChange={(v) => setProducts(products.map((x, j) => (j === i ? { ...x, minStockKg: v === '' ? 0 : v } : x)))} suffix="kg mín." placeholder="0" /></div>
                <label className="hidden sm:flex items-center gap-1.5 text-[12.5px] text-muted whitespace-nowrap"><input type="checkbox" checked={p.own} onChange={(e) => setProducts(products.map((x, j) => (j === i ? { ...x, own: e.target.checked } : x)))} className="accent-[var(--color-brand-600)]" />Lo produzco</label>
                <Button variant="ghost" size="icon-sm" aria-label="Quitar producto" disabled={prodUsed(p.id)} onClick={() => setProducts(products.filter((_, j) => j !== i))}><Trash2 className="size-3.5" /></Button>
              </div>
            ))}
          </div>
          <Button size="sm" className="mt-3" icon={<Plus className="size-3.5" />} onClick={() => setProducts([...products, { id: uid('pd-'), name: '', variety: '', minStockKg: 0, own: false, line: 'Otros', ivaRate: 10.5 }])}>Agregar producto</Button>
        </div>
      )}

      {step === 3 && (
        <div>
          <p className="text-[13.5px] text-ink-2 mb-4">Listo, <b>{company.companyName}</b> ya está configurada con {accounts.length} {accounts.length === 1 ? 'cuenta' : 'cuentas'} y {products.length} {products.length === 1 ? 'producto' : 'productos'}. ¿Por dónde seguís?</p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {[
              { icon: FileSpreadsheet, label: 'Importar clientes y proveedores', hint: 'Desde una planilla CSV o Excel', go: '/config/general#importar' },
              { icon: Sprout, label: 'Cargar campos y lotes', hint: 'Dibujalos en el mapa', go: '/produccion/campos' },
              { icon: Wallet, label: 'Ir al inicio', hint: 'Empezar a registrar', go: '/' },
            ].map((x) => (
              <button key={x.label} type="button" onClick={() => finish(x.go)} className="lift text-left rounded-xl border border-line p-3.5 hover:border-brand-400 cursor-pointer">
                <x.icon className="size-5 text-brand-600 mb-2" />
                <div className="text-[13.5px] font-medium text-ink">{x.label}</div>
                <div className="text-[12px] text-muted">{x.hint}</div>
              </button>
            ))}
          </div>
          <p className="mt-4 text-[12px] text-faint">Los datos se guardan en este navegador, como el resto de la preview.</p>
        </div>
      )}
    </Modal>
  )
}

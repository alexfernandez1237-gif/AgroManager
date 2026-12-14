import { OnboardingWizard } from '@/components/Onboarding'
import { ImportSection } from '@/components/ImportCsv'
import { useEffect, useState } from 'react'
import { Building2, Database, Download, FlaskConical, RefreshCw, RotateCcw, Server, Trash2, Upload } from 'lucide-react'
import { useStore } from '@/data/store'
import { Badge, Button, Card, CardHeader, Checkbox, Field, Input, NumberInput, Select, useConfirm, useToast } from '@/components/ui'
import { useForm, num } from '@/lib/useForm'
import { downloadFile } from '@/lib/utils'
import { BackupsSection } from './Backups'
import { UnitsCurrencySection, BusinessRolesSection, ProductsSection } from './Business'
import { SinglePhoto } from '@/components/media'
import { FiscalSection, LocationSection } from './Adapt'
import { plural } from '@/lib/format'
import { useLocation } from 'react-router-dom'

const MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre']

export function General() {
  const { db, updateSettings, update, resetDemo, clearAll, importData, today, user, can, sync } = useStore()
  const [wizard, setWizard] = useState(false)
  useEffect(() => {
    const id = window.location.hash.slice(1)
    if (id) setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150)
  }, [])
  const confirm = useConfirm()
  const toast = useToast()
  const s = db.settings
  const f = useForm({ companyName: s.companyName, cuit: s.cuit, address: s.address, fiscalYearStartMonth: s.fiscalYearStartMonth, overdueDays: s.overdueDays as number | '', lowStockAlerts: s.lowStockAlerts })
  const v = f.values
  const [api, setApi] = useState<{ ok: boolean } | null>(null)
  const { hash } = useLocation()
  useEffect(() => {
    if (hash) setTimeout(() => document.querySelector(hash)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 120)
  }, [hash])
  useEffect(() => {
    if (import.meta.env.VITE_STATIC === '1') { setApi({ ok: false }); return }
    fetch('/api/meta').then((r) => r.json()).then((j) => setApi({ ok: !!j.ok })).catch(() => setApi({ ok: false }))
  }, [])
  const size = new Blob([JSON.stringify(db)]).size

  const save = () => {
    if (!f.validate({ companyName: (x) => (!String(x).trim() ? 'Ingresá la razón social' : undefined), cuit: (x) => (x && !/^\d{2}-?\d{8}-?\d$/.test(String(x)) ? 'CUIT inválido' : undefined) })) return
    updateSettings({ ...v, overdueDays: num(v.overdueDays) })
    toast({ tone: 'success', title: 'Configuración guardada' })
  }
  const restore = async (file: File) => {
    try {
      const next = await importData(JSON.parse(await file.text()), `Antes de restaurar el archivo ${file.name}`)
      toast({ tone: 'success', title: 'Copia restaurada', description: `${plural(next.movements.length, 'movimiento', 'movimientos')}. Los datos anteriores quedaron en las copias de seguridad.` })
    } catch (e) {
      toast({ tone: 'error', title: 'No se pudo restaurar', description: e instanceof SyntaxError ? 'El archivo no es una copia de AgroManager.' : e instanceof Error ? e.message : 'Archivo inválido.' })
    }
  }


  return (
    <div className="max-w-4xl">
      <div className="mb-6">
        <h1 className="text-[28px] sm:text-[32px] leading-[1.1] font-semibold tracking-[-0.035em] text-ink">Configuración general</h1>
        <p className="text-[13.5px] text-muted mt-1">Datos de la empresa, preferencias y administración de los datos de la preview.</p>
      </div>
      <div className="flex flex-col gap-6">
        <Card>
          <CardHeader title={<span className="flex items-center gap-2"><Building2 className="size-4 text-muted" />Empresa</span>} />
          <div className="px-5 pb-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Tu nombre" hint={can('users') ? 'Aparece en el saludo del inicio y en el registro de actividad.' : 'Sólo el administrador puede cambiar los nombres (Configuración → Usuarios).'} className="sm:col-span-2"><Input value={user?.name ?? ''} disabled={!can('users')} onChange={(e) => user && update('users', user.id, { name: e.target.value })} placeholder="Tu nombre" /></Field>
            <Field label="Razón social" required error={f.errors.companyName}><Input value={v.companyName} onChange={(e) => f.set('companyName', e.target.value)} invalid={!!f.errors.companyName} /></Field>
            <Field label="CUIT" error={f.errors.cuit}><Input value={v.cuit} onChange={(e) => f.set('cuit', e.target.value)} invalid={!!f.errors.cuit} /></Field>
            <Field label="Domicilio" className="sm:col-span-2"><Input value={v.address} onChange={(e) => f.set('address', e.target.value)} /></Field>
            <Field label="Inicio del ejercicio"><Select value={v.fiscalYearStartMonth} onChange={(e) => f.set('fiscalYearStartMonth', Number(e.target.value))}>{MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</Select></Field>
            <Field label="Moneda"><Input value="Peso argentino (ARS)" disabled /></Field>
            <Field label="Logo" className="sm:col-span-2" hint="Reemplaza al logo de AgroManager en la barra de arriba. Ideal: imagen cuadrada PNG con fondo transparente."><SinglePhoto kind="logo" refId="company" name={v.companyName || 'Empresa'} label="Cambiar logo" className="rounded-xl" /></Field>
          </div>
        </Card>
        <Card>
          <CardHeader title="Preferencias y alertas" />
          <div className="px-5 pb-5 grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
            <Checkbox checked={v.lowStockAlerts} onChange={(x) => f.set('lowStockAlerts', x)} label="Alertas de stock bajo" description="Avisar cuando un producto baja del mínimo." />
            <Field label="Plazo de cobro por defecto" hint="Días para el vencimiento de ventas a cuenta corriente."><NumberInput value={v.overdueDays} onChange={(x) => f.set('overdueDays', x)} suffix="días" /></Field>
          </div>
          <div className="px-5 py-3 border-t border-line bg-subtle flex justify-end rounded-b-xl"><Button variant="primary" onClick={save} disabled={!can('settings')} title={can('settings') ? undefined : 'Sólo el administrador puede cambiar la configuración'}>Guardar cambios</Button></div>
        </Card>
        <ImportSection />
        <FiscalSection />
        <BusinessRolesSection />
        <ProductsSection />
        <UnitsCurrencySection />
        <LocationSection />
        <Card>
          <CardHeader title={<span className="flex items-center gap-2"><Database className="size-4 text-muted" />Datos de la preview</span>} subtitle="Los datos se guardan en este navegador (IndexedDB). Descargá una copia cada tanto para tenerla también fuera del navegador." />
          <div className="px-5 pb-5 flex flex-col gap-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-[13px]">
              <div className="rounded-xl border border-line px-3.5 py-3"><div className="text-muted text-[12px]">Modo</div><div className="font-medium flex items-center gap-1.5 mt-0.5">{sync.on ? <><RefreshCw className="size-3.5 text-positive" />Sincronizados</> : <><FlaskConical className="size-3.5 text-warning" />En este dispositivo</>}</div></div>
              <div className="rounded-xl border border-line px-3.5 py-3"><div className="text-muted text-[12px]">Registros guardados</div><div className="font-medium mt-0.5 tabular">{(db.movements.length + db.sales.length + db.purchases.length).toLocaleString('es-AR')} · {(size / 1024).toFixed(0)} KB</div></div>
              <div className="rounded-xl border border-line px-3.5 py-3"><div className="text-muted text-[12px] flex items-center gap-1"><Server className="size-3" />Servidor (facturación ARCA)</div><div className="mt-0.5">{api === null ? 'Verificando…' : api.ok ? <Badge tone="positive" dot>Conectado</Badge> : <Badge tone="neutral" dot>No disponible</Badge>}</div></div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button icon={<Download className="size-4" />} onClick={() => { downloadFile(`agromanager_backup_${today}.json`, JSON.stringify(db, null, 2), 'application/json'); toast({ tone: 'success', title: 'Copia descargada' }) }}>Descargar copia (JSON)</Button>
              <label className="inline-flex"><input type="file" accept="application/json" className="hidden" onChange={(e) => e.target.files?.[0] && restore(e.target.files[0])} /><span className="inline-flex items-center gap-2 h-9 px-3.5 rounded-xl border border-line bg-surface text-[13.5px] font-medium text-ink-2 hover:bg-subtle shadow-xs cursor-pointer"><Upload className="size-4" />Restaurar copia</span></label>
              <Button icon={<RotateCcw className="size-4" />} disabled={sync.on || !can('users')} onClick={async () => { if (await confirm({ title: 'Restablecer datos de demostración', description: 'Se reemplazarán todos los datos actuales por el conjunto de demostración original. Antes se guarda una copia de seguridad automática de los datos actuales.', confirmLabel: 'Restablecer', danger: true })) { await resetDemo(); toast({ tone: 'success', title: 'Datos de demostración restablecidos' }) } }}>Restablecer demo</Button>
              <Button variant="ghost" className="text-negative" icon={<Trash2 className="size-4" />} disabled={sync.on || !can('sales')} onClick={async () => { if (await confirm({ title: 'Vaciar datos', description: 'Se eliminarán clientes, proveedores, personal, campos, campañas, depósitos, operaciones y movimientos. Se conservan la configuración, las cuentas (con saldo en cero), las categorías y los productos. Después te guiamos para configurar tu empresa. Podés restablecer la demo cuando quieras.', confirmLabel: 'Vaciar todo', danger: true })) { await clearAll(); setWizard(true) } }}>Empezar en blanco</Button>
            </div>
            {sync.on && <p className="text-[12.5px] text-muted">Con la sincronización activa no se puede restablecer la demo ni vaciar los datos desde acá: cambiaría los datos de todos los dispositivos.</p>}
          </div>
        </Card>
        <BackupsSection />
      </div>
      {wizard && <OnboardingWizard onClose={() => setWizard(false)} />}
    </div>
  )
}

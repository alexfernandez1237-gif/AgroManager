import { useState } from 'react'
import { Banknote, Landmark, Pencil, Plus, Smartphone, Wallet } from 'lucide-react'
import { useStore } from '@/data/store'
import { accountBalance, arsOf, latestRate } from '@/data/selectors'
import { formatMoney } from '@/lib/currency'
import type { Account, Currency } from '@/data/types'
import { Button, Card, Field, Input, Metric, Modal, NumberInput, PageHeader, Select, useToast } from '@/components/ui'
import { useForm, num } from '@/lib/useForm'
import { date, money, plural } from '@/lib/format'
import { uid } from '@/lib/utils'
import { useNavigate } from 'react-router-dom'

const icon = (k: Account['kind']) => (k === 'Caja' ? <Banknote className="size-4.5" /> : k === 'Banco' ? <Landmark className="size-4.5" /> : <Smartphone className="size-4.5" />)

function AccountForm({ id, onClose }: { id?: string; onClose: () => void }) {
  const { db, insert, update } = useStore()
  const toast = useToast()
  const ex = db.accounts.find((a) => a.id === id)
  const f = useForm({ name: ex?.name ?? '', kind: (ex?.kind ?? 'Banco') as Account['kind'], openingBalance: (ex?.openingBalance ?? 0) as number | '', currency: (ex?.currency ?? 'ARS') as Currency })
  const hasMovs = !!ex && db.movements.some((m) => m.accountId === ex.id)
  const save = () => {
    if (!f.validate({ name: (x) => (!String(x).trim() ? 'Ingresá un nombre' : undefined) })) return
    const data = { name: f.values.name.trim(), kind: f.values.kind, openingBalance: num(f.values.openingBalance), currency: f.values.currency }
    if (ex) update('accounts', ex.id, data)
    else insert('accounts', { ...data, id: uid('a-') })
    toast({ tone: 'success', title: ex ? 'Cuenta actualizada' : 'Cuenta creada' })
    onClose()
  }
  return (
    <Modal open onClose={onClose} size="sm" icon={<Wallet className="size-4.5" />} title={ex ? 'Editar cuenta' : 'Nueva cuenta'} footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" onClick={save}>Guardar</Button></>}>
      <div className="grid gap-4">
        <Field label="Nombre" required error={f.errors.name}><Input value={f.values.name} onChange={(e) => f.set('name', e.target.value)} placeholder="Ej.: Banco Provincia — Cta. Cte." invalid={!!f.errors.name} /></Field>
        <Field label="Tipo"><Select value={f.values.kind} onChange={(e) => f.set('kind', e.target.value as Account['kind'])}><option>Caja</option><option>Banco</option><option>Billetera virtual</option><option value="Valores">Cartera de cheques (valores)</option></Select></Field>
        <Field label="Moneda" hint={hasMovs ? 'No se puede cambiar: la cuenta ya tiene movimientos.' : 'Una cuenta en dólares lleva su saldo en dólares.'}><Select value={f.values.currency} disabled={hasMovs} onChange={(e) => f.set('currency', e.target.value as Currency)}><option value="ARS">Pesos (ARS)</option><option value="USD">Dólares (USD)</option></Select></Field>
        <Field label="Saldo inicial" hint="Saldo al comienzo del registro en el sistema."><NumberInput value={f.values.openingBalance} onChange={(x) => f.set('openingBalance', x)} prefix={f.values.currency === 'USD' ? 'US$' : '$'} /></Field>
      </div>
    </Modal>
  )
}

export function Cuentas() {
  const { db } = useStore()
  const navigate = useNavigate()
  const [form, setForm] = useState<{ id?: string } | null>(null)
  const rate = latestRate(db)
  const ars = (a: Account) => arsOf(accountBalance(db, a.id), a.currency, rate)
  const total = db.accounts.reduce((s, a) => s + ars(a), 0)
  return (
    <div>
      <PageHeader title="Cuentas" description="Caja, cuentas bancarias y billeteras virtuales. Los saldos se calculan con los movimientos registrados." actions={<Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setForm({})}>Nueva cuenta</Button>} />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        <Metric label="Saldo total en pesos" value={money(total)} sub={db.accounts.some((a) => a.currency === 'USD') ? `Dólares al ${rate ? money(rate) : 'tipo de cambio sin cargar'}` : `${plural(db.accounts.length, 'cuenta', 'cuentas')}`} />
        {((w) => <Metric label={w ? 'Bancos y billeteras' : 'Bancos'} value={money(db.accounts.filter((a) => a.kind === 'Banco' || a.kind === 'Billetera virtual').reduce((s, a) => s + ars(a), 0))} sub={w ? `${money(w)} en billeteras` : undefined} />)(db.accounts.filter((a) => a.kind === 'Billetera virtual').reduce((s, a) => s + ars(a), 0))}
        {((usd) => <Metric label="Caja" value={money(db.accounts.filter((a) => a.kind === 'Caja').reduce((s, a) => s + ars(a), 0))} sub={usd > 0.5 ? `incluye ${formatMoney(usd, 'USD')}` : undefined} />)(db.accounts.filter((a) => a.kind === 'Caja' && a.currency === 'USD').reduce((s, a) => s + accountBalance(db, a.id), 0))}
        <Metric label="Cheques en cartera" value={money(db.accounts.filter((a) => a.kind === 'Valores').reduce((s, a) => s + ars(a), 0))} />
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {db.accounts.map((a) => {
          const movs = db.movements.filter((m) => m.accountId === a.id)
          const last = movs.reduce((m, x) => (x.date > m ? x.date : m), '')
          const bal = accountBalance(db, a.id)
          return (
            <Card key={a.id} padded>
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-3">
                  <span className="size-10 rounded-xl bg-brand-50 text-brand-700 grid place-items-center">{icon(a.kind)}</span>
                  <div><div className="text-[14.5px] font-semibold text-ink">{a.name}</div><div className="text-[12.5px] text-muted">{a.kind === 'Valores' ? 'Cartera de cheques' : a.kind} · {a.currency === 'USD' ? 'Dólares' : 'Pesos'}</div></div>
                </div>
                <Button size="icon-sm" variant="ghost" aria-label="Editar" onClick={() => setForm({ id: a.id })}><Pencil className="size-3.5" /></Button>
              </div>
              <div className={`mt-4 text-[26px] font-semibold tabular tracking-tight ${bal < 0 ? 'text-negative' : 'text-ink'}`}>{formatMoney(bal, a.currency)}</div>
              <div className="flex items-center justify-between mt-2 text-[12.5px] text-muted">
                <span>Saldo inicial {formatMoney(a.openingBalance, a.currency)} · {plural(movs.length, 'movimiento', 'movimientos')}{last && ` · último ${date(last)}`}</span>
                <button className="text-brand-700 hover:underline cursor-pointer whitespace-nowrap shrink-0" onClick={() => navigate(`/finanzas?cuenta=${a.id}`)}>Ver movimientos</button>
              </div>
            </Card>
          )
        })}
      </div>
      {form && <AccountForm id={form.id} onClose={() => setForm(null)} />}
    </div>
  )
}

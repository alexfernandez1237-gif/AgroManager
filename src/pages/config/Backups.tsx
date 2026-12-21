import { useCallback, useEffect, useState } from 'react'
import { Download, History, RotateCcw, Save } from 'lucide-react'
import { useStore } from '@/data/store'
import { backupsAvailable, getBackup, listBackups, type BackupInfo } from '@/data/persist'
import { CURRENT_VERSION } from '@/data/migrations'
import { Badge, Button, Card, CardHeader, useConfirm, useToast } from '@/components/ui'
import { downloadFile } from '@/lib/utils'
import { toISO } from '@/lib/format'

/** Copias de seguridad automáticas: antes de migrar, restaurar o borrar datos. */
export function BackupsSection() {
  const { restoreBackup, backupNow, readOnly } = useStore()
  const confirm = useConfirm()
  const toast = useToast()
  const [list, setList] = useState<BackupInfo[] | null>(null)
  const reload = useCallback(() => { listBackups().then(setList).catch(() => setList([])) }, [])
  useEffect(reload, [reload])

  const when = (iso: string) => new Date(iso).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
  const restore = async (b: BackupInfo) => {
    if (!(await confirm({ title: 'Restaurar copia', description: <>Los datos van a volver a como estaban el <b>{when(b.at)}</b>. Antes se guarda una copia de los datos actuales, así que podés deshacerlo.</>, confirmLabel: 'Restaurar' }))) return
    try {
      await restoreBackup(b.id)
      toast({ tone: 'success', title: 'Copia restaurada' })
      reload()
    } catch (e) {
      toast({ tone: 'error', title: 'No se pudo restaurar', description: e instanceof Error ? e.message : undefined })
    }
  }
  const download = async (b: BackupInfo) => {
    const full = await getBackup(b.id)
    if (full) downloadFile(`agromanager_copia_${toISO(new Date(b.at))}_v${b.version}.json`, JSON.stringify(full.data, null, 2), 'application/json')
  }

  return (
    <Card id="copias" className="scroll-mt-20">
      <CardHeader title={<span className="flex items-center gap-2"><History className="size-4 text-muted" />Copias de seguridad automáticas</span>}
        subtitle={`Se guarda una copia antes de actualizar la versión de los datos, restaurar o borrar. Se conservan las últimas 20. Versión actual de los datos: ${CURRENT_VERSION}.`}
        actions={<Button size="sm" icon={<Save className="size-3.5" />} disabled={!!readOnly || !backupsAvailable()} onClick={async () => { await backupNow('Copia manual'); toast({ tone: 'success', title: 'Copia guardada' }); reload() }}>Crear copia ahora</Button>} />
      <div className="px-5 pb-5">
        {!backupsAvailable() ? (
          <p className="text-[13px] text-muted">Este navegador no permite guardar copias automáticas (modo privado). Usá "Descargar copia (JSON)".</p>
        ) : list === null ? (
          <p className="text-[13px] text-muted">Cargando…</p>
        ) : list.length === 0 ? (
          <p className="text-[13px] text-muted">Todavía no hay copias. Se crean solas antes de cualquier cambio grande.</p>
        ) : (
          <ul className="divide-y divide-line/70 border border-line rounded-xl">
            {list.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3.5 py-2.5 text-[13px]">
                <div className="min-w-0 flex-1">
                  <div className="text-ink">{b.reason}</div>
                  <div className="text-[12px] text-muted">{when(b.at)} · {(b.size / 1024).toFixed(0)} KB</div>
                </div>
                <Badge tone={b.version === CURRENT_VERSION ? 'neutral' : 'info'}>v{b.version}</Badge>
                <Button size="sm" variant="ghost" icon={<Download className="size-3.5" />} onClick={() => download(b)}>Descargar</Button>
                <Button size="sm" icon={<RotateCcw className="size-3.5" />} disabled={!!readOnly} onClick={() => restore(b)}>Restaurar</Button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  )
}

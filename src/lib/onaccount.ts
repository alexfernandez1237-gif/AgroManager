import type { DB, ID, LinkKind } from '@/data/types'

/**
 * Al borrar una operación, sus cobros o pagos no se pierden: quedan a cuenta del cliente o proveedor
 * (saldo a favor o anticipo, para imputarlos a otra operación). Si no hay a quién, quedan sueltos.
 */
export function releaseLinks(d: DB, kind: LinkKind, id: ID, partyId?: ID) {
  for (const m of d.movements) {
    if (m.link?.kind !== kind || m.link.id !== id) continue
    const party = !partyId || m.reversal ? undefined : m.type === 'ingreso' ? d.clients.find((c) => c.id === partyId) : m.type === 'egreso' ? d.suppliers.find((s) => s.id === partyId) : undefined
    if (party) { m.link = { kind: 'onAccount', id: party.id }; m.partyId = party.id } else delete m.link
  }
}

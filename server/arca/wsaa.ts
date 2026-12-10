/**
 * WSAA: autenticación ante ARCA. Firma un "Ticket de Requerimiento de Acceso"
 * (TRA) con el certificado (CMS/PKCS#7) y obtiene un token + sign válidos ~12 h.
 * El ticket se guarda en SQLite para no pedir uno nuevo en cada factura
 * (ARCA rechaza pedidos repetidos mientras hay uno vigente).
 */
import forge from 'node-forge'
import { db } from '../db.ts'
import { ENDPOINTS, readCredentials, type ArcaEnv } from './config.ts'
import { postSoap, tag, unescapeXml } from './soap.ts'

/** Fecha en formato ISO con zona horaria de Argentina (-03:00). */
export function isoAR(d: Date) {
  const t = new Date(d.getTime() - 3 * 3600_000)
  return t.toISOString().replace(/\.\d{3}Z$/, '-03:00')
}

export function buildTRA(service: string, now = new Date()) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<loginTicketRequest version="1.0"><header><uniqueId>${Math.floor(now.getTime() / 1000)}</uniqueId><generationTime>${isoAR(new Date(now.getTime() - 10 * 60_000))}</generationTime><expirationTime>${isoAR(new Date(now.getTime() + 10 * 60_000))}</expirationTime></header><service>${service}</service></loginTicketRequest>`
}

/** Firma el TRA en CMS (PKCS#7, contenido incluido, SHA-256) y lo devuelve en base64. */
export function signTRA(tra: string, certPem: string, keyPem: string) {
  const cert = forge.pki.certificateFromPem(certPem)
  const key = forge.pki.privateKeyFromPem(keyPem)
  const p7 = forge.pkcs7.createSignedData()
  p7.content = forge.util.createBuffer(tra, 'utf8')
  p7.addCertificate(cert)
  p7.addSigner({
    key,
    certificate: cert,
    digestAlgorithm: forge.pki.oids.sha256,
    authenticatedAttributes: [
      { type: forge.pki.oids.contentType, value: forge.pki.oids.data },
      { type: forge.pki.oids.messageDigest },
      { type: forge.pki.oids.signingTime, value: new Date() as unknown as string },
    ],
  })
  p7.sign()
  return forge.util.encode64(forge.asn1.toDer(p7.toAsn1()).getBytes())
}

export interface Ticket { token: string; sign: string; expires: string }

export async function getTicket(env: Exclude<ArcaEnv, 'simulacion'>, service = 'wsfe'): Promise<Ticket> {
  const row = db.prepare('SELECT token, sign, expires FROM arca_tokens WHERE service = ? AND env = ?').get(service, env) as Ticket | undefined
  if (row && new Date(row.expires).getTime() - Date.now() > 5 * 60_000) return row

  const { cert, key } = readCredentials()
  const cms = signTRA(buildTRA(service), cert, key)
  const body = `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:wsaa="http://wsaa.view.sua.dvadac.desein.afip.gov"><soapenv:Header/><soapenv:Body><wsaa:loginCms><wsaa:in0>${cms}</wsaa:in0></wsaa:loginCms></soapenv:Body></soapenv:Envelope>`
  const xml = await postSoap(ENDPOINTS[env].wsaa, '', body)
  const fault = tag(xml, 'faultstring')
  if (fault) throw new Error(`WSAA: ${fault}`)
  const ret = unescapeXml(tag(xml, 'loginCmsReturn') ?? '')
  const t: Ticket = { token: tag(ret, 'token') ?? '', sign: tag(ret, 'sign') ?? '', expires: tag(ret, 'expirationTime') ?? '' }
  if (!t.token || !t.sign) throw new Error('WSAA: respuesta sin token. Verificá el certificado y que el servicio "wsfe" esté asociado al CUIT.')
  db.prepare('INSERT OR REPLACE INTO arca_tokens (service, env, token, sign, expires) VALUES (?, ?, ?, ?, ?)').run(service, env, t.token, t.sign, t.expires)
  return t
}

/** Genera clave privada RSA 2048 y el pedido de certificado (CSR) para presentar en ARCA. */
export function generateCSR(cuit: string, razonSocial: string, alias = 'agromanager') {
  const keys = forge.pki.rsa.generateKeyPair(2048)
  const csr = forge.pki.createCertificationRequest()
  csr.publicKey = keys.publicKey
  csr.setSubject([
    { shortName: 'C', value: 'AR' },
    { shortName: 'O', value: razonSocial },
    { shortName: 'CN', value: alias },
    { name: 'serialNumber', value: `CUIT ${cuit}` },
  ])
  csr.sign(keys.privateKey, forge.md.sha256.create())
  return { keyPem: forge.pki.privateKeyToPem(keys.privateKey), csrPem: forge.pki.certificationRequestToPem(csr) }
}

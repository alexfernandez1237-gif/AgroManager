/** Utilidades mínimas para SOAP/XML (sin dependencias). */

export async function postSoap(url: string, action: string, body: string, timeoutMs = 25_000) {
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/xml; charset=utf-8', SOAPAction: `"${action}"` },
      body,
      signal: ctrl.signal,
    })
    const text = await r.text()
    if (!r.ok && !text.includes('Fault')) throw new Error(`HTTP ${r.status} en ${new URL(url).host}`)
    return text
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw new Error(`Tiempo de espera agotado al conectar con ${new URL(url).host}`, { cause: e })
    if ((e as Error).message.startsWith('HTTP')) throw e
    throw new Error(`No se pudo conectar con ${new URL(url).host}: ${(e as Error).message}`, { cause: e })
  } finally {
    clearTimeout(t)
  }
}

/** Contenido del primer elemento <tag> (ignora prefijos de namespace). */
export function tag(xml: string, name: string) {
  const m = xml.match(new RegExp(`<(?:\\w+:)?${name}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${name}>`))
  return m ? m[1].trim() : undefined
}
export function tags(xml: string, name: string) {
  return [...xml.matchAll(new RegExp(`<(?:\\w+:)?${name}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${name}>`, 'g'))].map((m) => m[1].trim())
}
export function unescapeXml(s: string) {
  return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
}
export function escapeXml(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/** Importe en letras (español rioplatense), para recibos. Ej.: 1250.5 → "UN MIL DOSCIENTOS CINCUENTA CON 50/100". */
const U = ['', 'UN', 'DOS', 'TRES', 'CUATRO', 'CINCO', 'SEIS', 'SIETE', 'OCHO', 'NUEVE', 'DIEZ', 'ONCE', 'DOCE', 'TRECE', 'CATORCE', 'QUINCE', 'DIECISÉIS', 'DIECISIETE', 'DIECIOCHO', 'DIECINUEVE', 'VEINTE', 'VEINTIÚN', 'VEINTIDÓS', 'VEINTITRÉS', 'VEINTICUATRO', 'VEINTICINCO', 'VEINTISÉIS', 'VEINTISIETE', 'VEINTIOCHO', 'VEINTINUEVE']
const D = ['', '', '', 'TREINTA', 'CUARENTA', 'CINCUENTA', 'SESENTA', 'SETENTA', 'OCHENTA', 'NOVENTA']
const C = ['', 'CIENTO', 'DOSCIENTOS', 'TRESCIENTOS', 'CUATROCIENTOS', 'QUINIENTOS', 'SEISCIENTOS', 'SETECIENTOS', 'OCHOCIENTOS', 'NOVECIENTOS']

function hundreds(n: number): string {
  if (n === 0) return ''
  if (n === 100) return 'CIEN'
  const c = Math.floor(n / 100)
  const r = n % 100
  const rest = r < 30 ? U[r] : D[Math.floor(r / 10)] + (r % 10 ? ` Y ${U[r % 10]}` : '')
  return [C[c], rest].filter(Boolean).join(' ')
}

export function toWords(n: number): string {
  const int = Math.floor(Math.abs(n))
  const cents = Math.round((Math.abs(n) - int) * 100)
  if (int === 0) return `CERO CON ${String(cents).padStart(2, '0')}/100`
  const millions = Math.floor(int / 1_000_000)
  const thousands = Math.floor((int % 1_000_000) / 1000)
  const rest = int % 1000
  const parts: string[] = []
  if (millions) parts.push(millions === 1 ? 'UN MILLÓN' : `${toWords(millions).replace(/ CON 00\/100$/, '')} MILLONES`)
  if (thousands) parts.push(thousands === 1 ? 'UN MIL' : `${hundreds(thousands)} MIL`)
  if (rest) parts.push(hundreds(rest))
  return `${parts.join(' ')} CON ${String(cents).padStart(2, '0')}/100`
}

/** Imprime (o guarda como PDF desde el diálogo del navegador) sólo el documento marcado con .print-target. */
export function printDocument(title?: string) {
  const prev = document.title
  if (title) document.title = title
  document.body.classList.add('printing')
  const done = () => { document.body.classList.remove('printing'); document.title = prev; window.removeEventListener('afterprint', done) }
  window.addEventListener('afterprint', done)
  setTimeout(() => { window.print(); setTimeout(done, 500) }, 50)
}

/** Abre WhatsApp (web o app) con un mensaje armado. Si se indica teléfono, va directo a ese contacto. */
export function shareWhatsApp(text: string, phone?: string) {
  const digits = (phone ?? '').replace(/\D/g, '')
  const to = digits ? (digits.startsWith('54') ? digits : `54${digits.replace(/^0/, '')}`) : ''
  window.open(`https://wa.me/${to}?text=${encodeURIComponent(text)}`, '_blank', 'noopener')
}

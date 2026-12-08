/** La app usa siempre el estilo oscuro premium (las facturas y documentos impresos salen en blanco). */
export function applyTheme() {
  document.documentElement.dataset.theme = 'dark'
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', '#0d110e')
}

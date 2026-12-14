import { extendTailwindMerge } from 'tailwind-merge'

// Sabe que text-[13px] es un tamaño y text-ink un color, y que los nombres propios del tema son colores/sombras.
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      color: ['canvas', 'sidebar', 'surface', 'subtle', 'line', 'line-strong', 'ink', 'ink-2', 'muted', 'faint', 'on-brand', 'accent', 'accent-soft',
        'positive', 'positive-soft', 'negative', 'negative-soft', 'warning', 'warning-soft', 'info', 'info-soft', 'transfer', 'transfer-soft',
        's1', 's2', 's3', 's4', 's5', 's6', 'brand-50', 'brand-100', 'brand-200', 'brand-300', 'brand-400', 'brand-500', 'brand-600', 'brand-700', 'brand-800', 'brand-900'],
      shadow: ['xs', 'card', 'lift', 'pop', 'modal'],
    },
  },
})

/** Une clases de Tailwind; si dos chocan (p. ej. h-8 y h-10), gana la última: así un `className` pasado a un componente pisa su estilo por defecto. */
export function cn(...xs: (string | false | null | undefined)[]) {
  return twMerge(xs.filter(Boolean).join(' '))
}

export function uid(prefix = '') {
  return `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`
}


export function normalize(s: string) {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

export function matches(q: string, ...fields: (string | number | undefined | null)[]) {
  if (!q.trim()) return true
  const nq = normalize(q.trim())
  return nq.split(/\s+/).every((t) => fields.some((f) => f != null && normalize(String(f)).includes(t)))
}

export function downloadFile(filename: string, content: string, mime = 'text/csv;charset=utf-8') {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 500)
}

export function toCSV(rows: Record<string, string | number>[]) {
  if (!rows.length) return ''
  const headers = Object.keys(rows[0])
  const esc = (v: string | number) => {
    const s = String(v ?? '')
    return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  return '﻿' + [headers.join(';'), ...rows.map((r) => headers.map((h) => esc(r[h])).join(';'))].join('\n')
}

export function pctChange(curr: number, prev: number) {
  if (!prev) return curr ? 100 : 0
  return ((curr - prev) / Math.abs(prev)) * 100
}

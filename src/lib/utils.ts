export function cn(...xs: (string | false | null | undefined)[]) {
  return xs.filter(Boolean).join(' ')
}

export function uid(prefix = '') {
  return `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`
}

export function sum<T>(xs: T[], f: (x: T) => number) {
  let s = 0
  for (const x of xs) s += f(x)
  return s
}

export function groupBy<T>(xs: T[], f: (x: T) => string) {
  const m = new Map<string, T[]>()
  for (const x of xs) {
    const k = f(x)
    const arr = m.get(k)
    if (arr) arr.push(x)
    else m.set(k, [x])
  }
  return m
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

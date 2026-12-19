import type { ReactNode } from 'react'

/** Markdown simple (párrafos, listas, tablas, títulos, negrita, cursiva, código y enlaces), sin HTML crudo. */
export function Markdown({ text }: { text: string }) {
  const lines = text.replace(/\r/g, '').split('\n')
  const out: ReactNode[] = []
  let i = 0
  const key = () => out.length
  while (i < lines.length) {
    const l = lines[i]
    if (!l.trim()) { i++; continue }
    const h = /^(#{1,4})\s+(.*)$/.exec(l)
    if (h) { out.push(<p key={key()} className="font-semibold text-ink mt-1">{inline(h[2])}</p>); i++; continue }
    if (/^\s*\|.*\|\s*$/.test(l)) {
      const rows: string[][] = []
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) {
        const cells = lines[i].trim().slice(1, -1).split('|').map((c) => c.trim())
        if (!cells.every((c) => /^:?-{2,}:?$/.test(c))) rows.push(cells)
        i++
      }
      const [head, ...body] = rows
      out.push(
        <div key={key()} className="overflow-x-auto scrollbar-thin -mx-1 px-1">
          <table className="w-full text-[13px] border-collapse">
            <thead><tr>{head.map((c, j) => <th key={j} className="text-left font-semibold text-ink-2 border-b border-line py-1.5 pr-3 whitespace-nowrap">{inline(c)}</th>)}</tr></thead>
            <tbody>{body.map((r, k) => <tr key={k}>{r.map((c, j) => <td key={j} className="border-b border-line/70 py-1.5 pr-3 align-top">{inline(c)}</td>)}</tr>)}</tbody>
          </table>
        </div>,
      )
      continue
    }
    if (/^\s*([-*•]|\d+[.)])\s+/.test(l)) {
      const ordered = /^\s*\d/.test(l)
      const items: string[] = []
      while (i < lines.length && /^\s*([-*•]|\d+[.)])\s+/.test(lines[i])) {
        let item = lines[i].replace(/^\s*([-*•]|\d+[.)])\s+/, '')
        i++
        while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !/^\s*([-*•]|\d+[.)])\s+/.test(lines[i])) item += ' ' + lines[i++].trim()
        items.push(item)
      }
      const Tag = ordered ? 'ol' : 'ul'
      out.push(<Tag key={key()} className={ordered ? 'list-decimal pl-5 space-y-1' : 'list-disc pl-5 space-y-1 marker:text-brand-500'}>{items.map((it, j) => <li key={j}>{inline(it)}</li>)}</Tag>)
      continue
    }
    const para: string[] = []
    while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|\s*\||\s*([-*•]|\d+[.)])\s+)/.test(lines[i])) para.push(lines[i++].trim())
    out.push(<p key={key()}>{inline(para.join(' '))}</p>)
  }
  return <div className="space-y-2.5 text-[14px] leading-relaxed text-ink-2 [overflow-wrap:anywhere]">{out}</div>
}

function inline(s: string): ReactNode[] {
  const parts: ReactNode[] = []
  const re = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^)\s]+\)|\*[^*\s][^*]*\*)/g
  let last = 0
  for (const m of s.matchAll(re)) {
    if (m.index! > last) parts.push(s.slice(last, m.index))
    const t = m[0]
    const k = parts.length
    if (t.startsWith('**')) parts.push(<strong key={k} className="font-semibold text-ink">{t.slice(2, -2)}</strong>)
    else if (t.startsWith('`')) parts.push(<code key={k} className="px-1 rounded bg-subtle text-[0.92em]">{t.slice(1, -1)}</code>)
    else if (t.startsWith('[')) {
      const mm = /^\[([^\]]+)\]\((.+)\)$/.exec(t)!
      parts.push(<a key={k} href={mm[2]} target="_blank" rel="noreferrer noopener" className="text-brand-700 underline underline-offset-2">{mm[1]}</a>)
    } else parts.push(<em key={k}>{t.slice(1, -1)}</em>)
    last = m.index! + t.length
  }
  if (last < s.length) parts.push(s.slice(last))
  return parts
}

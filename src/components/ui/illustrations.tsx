/** Ilustraciones livianas para estados vacíos. Usan los colores del tema (claro/oscuro). */
export type Art = 'empty' | 'search' | 'field' | 'receipt' | 'calendar' | 'done' | 'photo'

const P = { a: 'var(--color-brand-100)', b: 'var(--color-brand-400)', c: 'var(--color-line-strong)', d: 'var(--color-surface)', e: 'var(--color-brand-600)' }

export function Illustration({ art, className = 'w-36 h-24' }: { art: Art; className?: string }) {
  const base = (children: React.ReactNode) => (
    <svg viewBox="0 0 160 104" className={className} aria-hidden fill="none" strokeLinecap="round" strokeLinejoin="round">
      <ellipse cx="80" cy="96" rx="58" ry="5" fill={P.a} opacity=".7" />
      {children}
    </svg>
  )
  switch (art) {
    case 'field':
      return base(<>
        <path d="M20 82 L60 50 L140 50 L110 82 Z" fill={P.a} stroke={P.b} strokeWidth="1.5" />
        {[0, 1, 2, 3, 4].map((i) => <path key={i} d={`M${34 + i * 18} 78 L${68 + i * 15} 54`} stroke={P.b} strokeWidth="1.5" strokeDasharray="2 4" />)}
        <circle cx="122" cy="26" r="9" fill={P.d} stroke={P.b} strokeWidth="1.5" />
        <path d="M80 50 v-14 m0 4 c-6 -2 -9 -6 -9 -11 c6 0 9 4 9 9 m0 -2 c6 -2 9 -6 9 -11 c-6 0 -9 4 -9 9" stroke={P.e} strokeWidth="1.6" />
      </>)
    case 'receipt':
      return base(<>
        <path d="M56 12 h48 v78 l-6 -4 l-6 4 l-6 -4 l-6 4 l-6 -4 l-6 4 l-6 -4 l-6 4 Z" fill={P.d} stroke={P.c} strokeWidth="1.5" />
        {[28, 38, 48, 58].map((y, i) => <path key={y} d={`M66 ${y} h${i === 3 ? 16 : 28}`} stroke={P.c} strokeWidth="2" />)}
        <circle cx="104" cy="70" r="13" fill={P.a} stroke={P.b} strokeWidth="1.5" />
        <path d="M98 70 l4 4 l8 -8" stroke={P.e} strokeWidth="2" />
      </>)
    case 'search':
      return base(<>
        <rect x="34" y="22" width="72" height="56" rx="8" fill={P.d} stroke={P.c} strokeWidth="1.5" />
        {[36, 48, 60].map((y) => <path key={y} d={`M46 ${y} h40`} stroke={P.c} strokeWidth="2" />)}
        <circle cx="106" cy="62" r="14" fill={P.a} stroke={P.b} strokeWidth="2" />
        <path d="M116 72 l12 12" stroke={P.e} strokeWidth="3" />
      </>)
    case 'calendar':
      return base(<>
        <rect x="40" y="18" width="80" height="66" rx="8" fill={P.d} stroke={P.c} strokeWidth="1.5" />
        <path d="M40 34 h80" stroke={P.c} strokeWidth="1.5" />
        <path d="M58 12 v12 M102 12 v12" stroke={P.b} strokeWidth="2.5" />
        {[0, 1, 2, 3].map((c) => [0, 1, 2].map((r) => <rect key={`${c}${r}`} x={50 + c * 16} y={42 + r * 13} width="10" height="8" rx="2" fill={c === 2 && r === 1 ? P.b : P.a} />))}
      </>)
    case 'done':
      return base(<>
        <circle cx="80" cy="48" r="30" fill={P.a} stroke={P.b} strokeWidth="1.5" />
        <path d="M66 48 l10 10 l20 -20" stroke={P.e} strokeWidth="3.5" />
        <path d="M30 30 l4 0 M32 28 l0 4 M126 22 l4 0 M128 20 l0 4 M120 76 l4 0 M122 74 l0 4" stroke={P.b} strokeWidth="1.5" />
      </>)
    case 'photo':
      return base(<>
        <rect x="36" y="20" width="88" height="64" rx="8" fill={P.d} stroke={P.c} strokeWidth="1.5" />
        <path d="M44 76 l22 -24 l14 14 l10 -10 l26 20 Z" fill={P.a} stroke={P.b} strokeWidth="1.5" />
        <circle cx="102" cy="38" r="6" fill={P.a} stroke={P.b} strokeWidth="1.5" />
      </>)
    default:
      return base(<>
        <path d="M44 40 l36 -16 l36 16 l-36 16 Z" fill={P.a} stroke={P.b} strokeWidth="1.5" />
        <path d="M44 40 v30 l36 16 v-30 M116 40 v30 l-36 16" fill={P.d} stroke={P.c} strokeWidth="1.5" />
        <path d="M62 32 l36 16" stroke={P.b} strokeWidth="1.5" strokeDasharray="3 3" />
      </>)
  }
}

export function LogoMark({ className = 'size-8' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <rect width="32" height="32" rx="8" fill="#1f6b47" />
      <path d="M16 25c0-6 0-10 6-15-1 6-3 9-6 11m0 4c0-5-1-8-6-11 1 5 3 7 6 8" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

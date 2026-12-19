import { useId } from 'react'
export function LogoMark({ className = 'size-8' }: { className?: string }) {
  // Un id por logo: si dos logos comparten el degradado y uno está oculto, el otro se ve vacío.
  const id = `agm-logo-${useId().replace(/:/g, '')}`
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#2f7522" />
          <stop offset="1" stopColor="#9fd356" />
        </linearGradient>
      </defs>
      <circle cx="16" cy="16" r="16" fill={`url(#${id})`} />
      <path d="M16 24.5c0-5.5 0-9 5.5-13.5-1 5.5-2.8 8.2-5.5 10m0 3.5c0-4.5-1-7.2-5.5-10 1 4.5 2.8 6.4 5.5 7.2" fill="none" stroke="white" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

import { useMedia } from '@/lib/media'

/** Logo de la empresa si fue cargado en Configuración; si no, el isotipo de AgroManager. */
export function BrandMark({ className = 'size-8' }: { className?: string }) {
  const logo = useMedia('logo', 'company')[0]
  if (logo?.thumb) return <img src={logo.thumb} alt="Logo" className={`${className} rounded-full object-contain bg-surface shrink-0`} />
  return <LogoMark className={className} />
}

import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { Link, type LinkProps } from 'react-router-dom'
import { cn } from '@/lib/utils'

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'subtle'
type Size = 'sm' | 'md' | 'icon' | 'icon-sm'

const variants: Record<Variant, string> = {
  primary: 'bg-brand-600 text-on-brand hover:bg-brand-700 active:bg-brand-800 shadow-[0_6px_16px_-8px_rgb(109_74_244/0.7)]',
  secondary: 'bg-surface text-ink-2 border border-line hover:bg-subtle hover:border-line-strong active:bg-canvas shadow-xs',
  ghost: 'text-ink-2 hover:bg-ink/[0.05] active:bg-ink/[0.07]',
  subtle: 'bg-brand-50 text-brand-700 hover:bg-brand-100',
  danger: 'bg-negative text-on-brand hover:brightness-95 shadow-xs',
}
const sizes: Record<Size, string> = {
  sm: 'h-8 px-3 text-[13px] gap-1.5 rounded-full',
  md: 'h-10 px-4 text-[13.5px] gap-2 rounded-full',
  icon: 'h-10 w-10 rounded-full justify-center',
  'icon-sm': 'h-8 w-8 rounded-full justify-center',
}

const base =
  'inline-flex items-center font-medium whitespace-nowrap transition-[color,background-color,border-color,filter,transform] duration-150 select-none active:scale-[0.98] ' +
  'disabled:opacity-50 disabled:pointer-events-none cursor-pointer'

export const buttonClass = (variant: Variant = 'secondary', size: Size = 'md', className?: string) => cn(base, variants[variant], sizes[size], className)

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: Size
  icon?: ReactNode
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', icon, className, children, type = 'button', ...rest },
  ref,
) {
  return (
    <button ref={ref} type={type} className={buttonClass(variant, size, className)} {...rest}>
      {icon}
      {children}
    </button>
  )
})

/** Enlace con aspecto de botón (en vez de anidar un <button> dentro de un <a>, que no es válido). */
export function ButtonLink({ variant = 'secondary', size = 'md', icon, className, children, ...rest }: LinkProps & { variant?: Variant; size?: Size; icon?: ReactNode }) {
  return <Link className={buttonClass(variant, size, className)} {...rest}>{icon}{children}</Link>
}

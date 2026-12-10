import { useCallback, useState } from 'react'

export function useForm<T extends Record<string, unknown>>(initial: T) {
  const [values, setValues] = useState<T>(initial)
  const [errors, setErrors] = useState<Partial<Record<keyof T, string>>>({})
  const set = useCallback(<K extends keyof T>(k: K, v: T[K]) => {
    setValues((s) => ({ ...s, [k]: v }))
    setErrors((e) => (e[k] ? { ...e, [k]: undefined } : e))
  }, [])
  const validate = (rules: Partial<Record<keyof T, (v: T[keyof T], all: T) => string | undefined | false>>) => {
    const errs: Partial<Record<keyof T, string>> = {}
    for (const k in rules) {
      const msg = rules[k]!(values[k], values)
      if (msg) errs[k] = msg
    }
    setErrors(errs)
    return Object.keys(errs).length === 0
  }
  return { values, set, setValues, errors, setErrors, validate }
}

export const num = (v: unknown) => (typeof v === 'number' && isFinite(v) ? v : 0)
export const required = (label = 'Este campo') => (v: unknown) => (v === '' || v === undefined || v === null ? `${label} es obligatorio` : undefined)
export const positive = (label = 'El importe') => (v: unknown) => (typeof v !== 'number' || !(v > 0) ? `${label} debe ser mayor a cero` : undefined)

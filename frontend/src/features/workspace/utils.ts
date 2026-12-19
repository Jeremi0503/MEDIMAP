import { useState, useEffect } from 'react'
import type { Product } from './api'
export function title(p: Product) {
  return [p.generic_name, p.strength, p.dosage_form].join(' · ')
}
export function useDebounce(value: string) {
  const [v, set] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => set(value), 180)
    return () => clearTimeout(t)
  }, [value])
  return v
}
export function lotData(f: FormData) {
  return f.get('lot')
    ? {
        lot: f.get('lot'),
        expiry: f.get('expiry'),
        received_on: f.get('received_on'),
        manufactured: f.get('manufactured') || null,
        supplier_id: f.get('supplier_id') || null,
        verified_unit_cost: f.get('cost') ? Number(f.get('cost')) : null,
      }
    : undefined
}

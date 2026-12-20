import { useQuery } from '@tanstack/react-query'
import { useOutletContext, useSearchParams } from 'react-router'

export type Product = {
  id: string
  generic_name: string
  brand_name: string | null
  strength: string
  dosage_form: string
  is_demo: boolean
}
export type Status = 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK' | 'UNCONFIRMED'
export type Observation = {
  product_id: string
  availability: Status
  last_confirmed_at: string | null
  expires_at: string | null
}
export type Branch = {
  observations: Observation[]
  branch_id: string
  name: string
  address: string
  latitude: number
  longitude: number
  contact_number: string | null
  hours: { weekday: number; opens_at: string; closes_at: string }[]
  open_now: boolean | null
  last_confirmed_at: string | null
  expires_at: string | null
  availability: Status | null
  is_demo: boolean
  directions_url: string
  straight_line_distance_m: number | null
  verification_status: 'verified'
}
export type Page<T> = {
  items: T[]
  page: number
  page_size: number
  has_more: boolean
}
export type Place = {
  name: string
  latitude: number
  longitude: number
  accuracy?: number
  heading?: number | null
  timestamp?: number
}
export function usePlace() {
  return useOutletContext<{
    place: Place | null
    live: Place | null
    tracking: boolean
    message: string
    startTracking: () => void
    beginGuidance: () => void
    setPlace: (place: Place | null) => void
  }>()
}
export const demoSupported = import.meta.env.VITE_PILOT !== 'true'
export function useDemo() {
  const [params] = useSearchParams()
  return demoSupported && params.get('demo') === 'true'
}
export function query(
  values: Record<string, string | number | boolean | undefined>,
) {
  const p = new URLSearchParams()
  for (const [k, v] of Object.entries(values))
    if (v !== undefined) p.set(k, String(v))
  return p.toString()
}
export function useApi<T>(path: string, enabled = true) {
  return useQuery<T>({
    queryKey: ['discovery', path],
    enabled,
    staleTime: 1500,
    refetchInterval: path.startsWith('medicines?') ? false : 15000,
    refetchOnReconnect: 'always',
    gcTime: 0,
    retry: false,
    queryFn: async ({ signal }) => {
      const r = await fetch('/api/v1/' + path, { signal })
      if (!r.ok)
        throw new Error(
          r.status === 429
            ? 'Too many requests. Please try again in a minute.'
            : 'Unable to load this information.',
        )
      return r.json() as Promise<T>
    },
  })
}
export function productName(p: Product) {
  return [p.generic_name, p.brand_name, p.strength, p.dosage_form]
    .filter(Boolean)
    .join(' · ')
}
export const statuses = {
  IN_STOCK: 'available',
  LOW_STOCK: 'low',
  OUT_OF_STOCK: 'out',
  UNCONFIRMED: 'unconfirmed',
} as const
export function confirmed(time: string | null) {
  const fil = document.documentElement.lang === 'fil'
  return time
    ? (fil ? 'Huling kinumpirma ' : 'Last confirmed ') +
        new Intl.DateTimeFormat('en-PH', {
          dateStyle: 'medium',
          timeStyle: 'short',
          timeZone: 'Asia/Manila',
        }).format(new Date(time)) +
        (fil ? ' (oras sa Pilipinas)' : ' (Philippine time)')
    : fil
      ? 'Walang oras ng kumpirmasyon'
      : 'No confirmation time reported'
}

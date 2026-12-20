import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { Product, Branch, Page } from './api'
export function useClock() {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [])
  return now
}
export function meters(value: number) {
  return value >= 1000
    ? (value / 1000).toFixed(1) + ' km'
    : Math.round(value) + ' m'
}
export function eta(seconds: number, now: number) {
  return (
    new Date(now + seconds * 1000).toLocaleTimeString('en-PH', {
      timeZone: 'Asia/Manila',
      hour: 'numeric',
      minute: '2-digit',
    }) + ' PHT'
  )
}

export function useDeparture(
  branch: Branch,
  products: Product[],
  enabled: boolean,
) {
  const ids = products.map((p) => p.id)
  return useQuery({
    queryKey: ['departure', branch.branch_id, branch.is_demo, ids],
    enabled,
    refetchInterval: 15000,
    gcTime: 0,
    retry: false,
    queryFn: async ({ signal }) => {
      const r = await fetch(
        '/api/v1/pharmacies/' + branch.branch_id + '?demo=' + branch.is_demo,
        { cache: 'no-store', signal },
      )
      if (!r.ok) throw Error('Branch unavailable')
      const fresh = (await r.json()) as Branch
      if (
        fresh.latitude !== branch.latitude ||
        fresh.longitude !== branch.longitude
      )
        throw Error('Destination changed')
      if (ids.length) {
        const reports = await fetch('/api/v1/finder', {
          signal,
          cache: 'no-store',
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            demo: branch.is_demo,
            branch_id: branch.branch_id,
            product_ids: ids,
          }),
        })
        if (!reports.ok) throw Error('Availability unavailable')
        fresh.observations =
          ((await reports.json()) as Page<Branch>).items[0]?.observations ?? []
      }
      return fresh
    },
  })
}

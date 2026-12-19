import type { Branch } from './api'
import { effective, positive } from './guidance'
export function available(b: Branch, now: number) {
  return b.observations
    .filter((o) => positive(effective(o, now)))
    .map((o) => o.product_id)
}
// Greedy coverage in ranked order. This is a suggestion, not a route optimizer.
export function splitTrip(rows: Branch[], ids: string[], now: number) {
  const missing = new Set(ids),
    stops: Branch[] = []
  while (missing.size) {
    let best: Branch | undefined
    let gains: string[] = []
    for (const row of rows) {
      const extras = available(row, now).filter((p) => missing.has(p))
      if (extras.length > gains.length) {
        best = row
        gains = extras
      }
    }
    if (!best) return []
    gains.forEach((p) => missing.delete(p))
    stops.push(best)
  }
  return stops.length > 1 ? stops : []
}

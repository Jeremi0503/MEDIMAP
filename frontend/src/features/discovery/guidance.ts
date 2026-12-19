import type { Branch, Place, Observation, Status } from './api'
import type { Point, RoadRoute } from './driving-route'

export function effective(
  report: Pick<Branch, 'availability' | 'expires_at'> | Observation | undefined,
  now: number,
): Status {
  return report?.availability && Date.parse(report.expires_at ?? '') > now
    ? report.availability
    : 'UNCONFIRMED'
}
export function positive(status: Status) {
  return status === 'IN_STOCK' || status === 'LOW_STOCK'
}
export function coversJourney(
  hours: Branch['hours'],
  now: number,
  duration: number,
) {
  // Manila has no daylight-saving changes. Include yesterday for overnight hours.
  const local = new Date(now + 8 * 3600000)
  const start =
    ((local.getUTCDay() + 6) % 7) * 86400 +
    local.getUTCHours() * 3600 +
    local.getUTCMinutes() * 60 +
    local.getUTCSeconds()
  const seconds = (s: string) =>
    Number(s.slice(0, 2)) * 3600 +
    Number(s.slice(3, 5)) * 60 +
    Number(s.slice(6) || 0)
  let through = start
  for (let day = -1; day <= 7; day++) {
    for (const h of hours
      .filter((h) => h.weekday === (day + 7) % 7)
      .sort((a, b) => a.opens_at.localeCompare(b.opens_at))) {
      const opens = day * 86400 + seconds(h.opens_at)
      const closes =
        day * 86400 +
        seconds(h.closes_at) +
        (h.opens_at > h.closes_at ? 86400 : 0)
      if (opens <= through) through = Math.max(through, closes)
    }
  }
  return through > start + duration
}
export function progress(route: RoadRoute, here: Place, branch: Branch) {
  // Project onto road segments in the local tangent plane. Keep only the current fix.
  const east = 111320 * Math.cos((here.latitude * Math.PI) / 180)
  function relative([lat, lng]: Point): Point {
    return [(lng - here.longitude) * east, (lat - here.latitude) * 111320]
  }
  let length = 0,
    best = Infinity,
    along = 0
  for (let i = 1; i < route.points.length; i++) {
    const [x, y] = relative(route.points[i - 1]!),
      [u, v] = relative(route.points[i]!)
    const dx = u - x,
      dy = v - y,
      size = Math.hypot(dx, dy)
    if (!size) continue
    const t = Math.min(1, Math.max(0, -(x * dx + y * dy) / (size * size)))
    const gap = Math.hypot(x + t * dx, y + t * dy)
    if (gap < best) {
      best = gap
      along = length + t * size
    }
    length += size
  }
  const traveled = length ? (route.distance * along) / length : 0
  const distance = Math.max(0, route.distance - traveled)
  let start = 0,
    seconds = 0,
    upcoming = '',
    turn = Infinity
  for (const step of route.steps) {
    const end = start + step.distance
    if (!upcoming && start > traveled + 3) {
      upcoming = step.instruction
      turn = start - traveled
    }
    if (end > traveled && step.distance > 0)
      seconds += step.duration * Math.min(1, (end - traveled) / step.distance)
    start = end
  }
  const near = Math.hypot(...relative([branch.latitude, branch.longitude]))
  return {
    distance,
    seconds:
      seconds ||
      (route.distance ? (route.duration * distance) / route.distance : 0),
    upcoming,
    turn,
    offRoute: best > Math.max(60, (here.accuracy ?? 100) * 1.5),
    arrived: near <= 35 && (here.accuracy ?? 100) <= 40,
  }
}

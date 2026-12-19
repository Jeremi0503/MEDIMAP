import type { Branch, Place } from './api'
import { z } from 'zod'

export type Mode = 'driving' | 'walking' | 'cycling'
export type Point = [number, number]
function endpoint(setting: string | undefined, profile: string) {
  const value =
    setting ||
    (import.meta.env.VITE_PILOT === 'true'
      ? ''
      : 'https://routing.openstreetmap.de/routed-' + profile)
  if (!value) return null
  try {
    const url = new URL(value, window.location.origin)
    if (url.username || url.password || url.search || url.hash) return null
    return url.protocol === 'https:' || url.origin === window.location.origin
      ? url
      : null
  } catch {
    return null
  }
}
export const providers = {
  driving: endpoint(import.meta.env.VITE_ROUTING_URL, 'car'),
  walking: endpoint(import.meta.env.VITE_WALKING_URL, 'foot'),
  cycling: endpoint(import.meta.env.VITE_CYCLING_URL, 'bike'),
}
const coordinate = z.tuple([
  z.number().min(-180).max(180),
  z.number().min(-90).max(90),
])
const amount = z.number().nonnegative()
const routeSchema = z.object({
  code: z.literal('Ok'),
  routes: z
    .array(
      z.object({
        distance: amount,
        duration: amount,
        geometry: z.object({
          type: z.literal('LineString'),
          coordinates: z.array(coordinate).min(2),
        }),
        legs: z
          .array(
            z.object({
              steps: z
                .array(
                  z.object({
                    distance: amount,
                    duration: amount,
                    name: z.string(),
                    maneuver: z.object({
                      type: z.string(),
                      modifier: z.string().optional(),
                      exit: z.number().optional(),
                    }),
                  }),
                )
                .default([]),
            }),
          )
          .default([]),
      }),
    )
    .min(1),
})
let nextRequest = 0
async function request(
  base: URL | null,
  origin: Place,
  stops: Branch[],
  signal: AbortSignal,
  table = false,
) {
  if (!base || !stops.length) throw Error('Routing unavailable')
  const wait = Math.max(0, nextRequest - Date.now())
  nextRequest = Date.now() + wait + 1100
  if (wait) await new Promise((resolve) => setTimeout(resolve, wait))
  signal.throwIfAborted()
  const locations = [origin, ...stops]
  const url = new URL(base.href)
  // OSRM builds use a single routing profile per dataset, selected by the base URL.
  url.pathname =
    url.pathname.replace(/\/$/, '') +
    (table ? '/table' : '/route') +
    '/v1/driving/' +
    locations.map((p) => p.longitude + ',' + p.latitude).join(';')
  url.search =
    (table
      ? 'sources=0&destinations=' + stops.map((_, i) => i + 1).join(';')
      : 'overview=full&geometries=geojson&steps=true') +
    '&radiuses=' +
    locations.map(() => 500).join(';')
  const response = await fetch(url, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
    credentials: 'omit',
    cache: 'no-store',
    referrerPolicy: 'origin',
  })
  if (!response.ok) throw Error('Road route unavailable.')
  return response.json() as Promise<unknown>
}
export async function driveTimes(
  origin: Place,
  stops: Branch[],
  signal: AbortSignal,
) {
  const result = z
    .object({
      code: z.literal('Ok'),
      durations: z
        .array(z.array(amount.nullable()).length(stops.length))
        .length(1),
    })
    .parse(await request(providers.driving, origin, stops, signal, true))
  return new Map(
    stops.map((stop, i) => [stop.branch_id, result.durations[0]?.[i] ?? null]),
  )
}
export async function getRoute(
  origin: Place,
  stops: Branch[],
  mode: Mode,
  signal: AbortSignal,
) {
  const route = routeSchema.parse(
    await request(providers[mode], origin, stops, signal),
  ).routes[0]!
  return {
    distance: route.distance,
    duration: route.duration,
    points: route.geometry.coordinates.map(([lng, lat]): Point => [lat, lng]),
    steps: route.legs.flatMap((leg) =>
      leg.steps.map(({ name, maneuver: m, distance, duration }) => ({
        distance,
        duration,
        instruction: [
          m.type === 'depart'
            ? 'Start'
            : m.type === 'arrive'
              ? 'Arrive'
              : m.type,
          m.modifier,
          m.exit ? 'exit ' + m.exit : '',
          name ? '· ' + name : '',
        ]
          .filter(Boolean)
          .join(' '),
      })),
    ),
  }
}
export type RoadRoute = Awaited<ReturnType<typeof getRoute>>

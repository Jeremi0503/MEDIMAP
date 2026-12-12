import type { Branch, Place } from './api'
import { z } from 'zod'

const configured: string | undefined = import.meta.env.VITE_ROUTING_URL
const endpoint =
  configured ||
  (import.meta.env.VITE_PILOT === 'true'
    ? ''
    : 'https://routing.openstreetmap.de/routed-car')
const base = endpoint ? new URL(endpoint, window.location.origin) : null
export const routingBase =
  base && (base.protocol === 'https:' || base.origin === window.location.origin)
    ? base
    : null

const routeSchema = z.object({
  code: z.literal('Ok'),
  routes: z
    .array(
      z.object({
        distance: z.number().nonnegative(),
        duration: z.number().nonnegative(),
        geometry: z.object({
          type: z.literal('LineString'),
          coordinates: z
            .array(
              z.tuple([
                z.number().min(-180).max(180),
                z.number().min(-90).max(90),
              ]),
            )
            .min(2),
        }),
      }),
    )
    .min(1),
})

let nextRequest = 0
export async function drivingRoute(
  origin: Place,
  branch: Branch,
  signal: AbortSignal,
) {
  if (!routingBase) throw new Error('Routing unavailable.')
  const wait = Math.max(0, nextRequest - Date.now())
  nextRequest = Date.now() + wait + 1100
  if (wait) await new Promise((resolve) => setTimeout(resolve, wait))
  signal.throwIfAborted()
  const waypoints =
    origin.longitude +
    ',' +
    origin.latitude +
    ';' +
    branch.longitude +
    ',' +
    branch.latitude
  const url = new URL(routingBase.href)
  url.pathname =
    url.pathname.replace(/\/$/, '') + '/route/v1/driving/' + waypoints
  url.search = 'overview=full&geometries=geojson&radiuses=500;500'
  const response = await fetch(url, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
    credentials: 'omit',
    cache: 'no-store',
    referrerPolicy: 'origin',
  })
  if (!response.ok) throw new Error('Road route unavailable.')
  const result = routeSchema.parse(await response.json()).routes[0]!
  return {
    distance: result.distance,
    duration: result.duration,
    points: result.geometry.coordinates.map(([lon, lat]): [number, number] => [
      lat,
      lon,
    ]),
  }
}

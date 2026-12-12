import { useMemo, useState } from 'react'
import { useQuery, keepPreviousData } from '@tanstack/react-query'
import { usePlace, type Branch } from './api'
import { drivingRoute, routingBase } from './driving-route'
import BranchMap from './branch-map'

export default function RouteMap({ branch }: { branch: Branch }) {
  const { place } = usePlace()
  const [enabled, setEnabled] = useState(false)
  const rows = useMemo(() => [branch], [branch])
  const route = useQuery({
    queryKey: [
      'driving-route',
      enabled,
      branch.branch_id,
      branch.latitude,
      branch.longitude,
      place?.latitude,
      place?.longitude,
    ],
    queryFn: ({ signal }) => drivingRoute(place!, branch, signal),
    enabled: enabled && !!place && !!routingBase,
    retry: false,
    gcTime: 0,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    placeholderData: keepPreviousData,
  })
  const data = enabled && !route.isError ? route.data : undefined
  return (
    <section aria-label="Directions to the branch">
      <BranchMap rows={rows} route={data?.points} />
      <h2>Driving route</h2>
      {!routingBase ? (
        <p>In-app driving routes are unavailable on this site.</p>
      ) : !place ? (
        <p>Use your location or select a city to see the road route here.</p>
      ) : (
        <>
          <p>
            {place.name === 'Current location'
              ? 'While the route is on, your updated starting point'
              : 'The selected city center'}{' '}
            and the branch coordinates are sent to {routingBase.host}. The
            provider may log these requests.
          </p>
          <button className="text-action" onClick={() => setEnabled(!enabled)}>
            {enabled ? 'Stop driving route' : 'Show driving route'}
          </button>
        </>
      )}
      {enabled && route.isFetching && (
        <p role="status">Calculating driving route…</p>
      )}
      {enabled && route.isError && (
        <p role="alert">
          A driving route could not be found. Check your connection or choose
          another starting point.{' '}
          <button className="text-action" onClick={() => void route.refetch()}>
            Retry route
          </button>
        </p>
      )}
      {data && (
        <p role="status">
          {(data.distance / 1000).toFixed(1)} km by road · about{' '}
          {Math.max(1, Math.round(data.duration / 60))} min driving from{' '}
          {place?.name === 'Current location'
            ? 'your location'
            : place?.name + ' city center'}
          .
        </p>
      )}
      {routingBase && enabled && (
        <small>
          Routing by{' '}
          {routingBase.hostname === 'routing.openstreetmap.de' ? (
            <a href="https://routing.openstreetmap.de/about.html">
              FOSSGIS / OSRM
            </a>
          ) : (
            routingBase.host
          )}
          . ©{' '}
          <a href="https://www.openstreetmap.org/copyright">
            OpenStreetMap contributors
          </a>{' '}
          · <a href="https://www.openstreetmap.org/fixthemap">Fix the map</a>
        </small>
      )}
    </section>
  )
}

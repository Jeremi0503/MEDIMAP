import { useMemo, useState } from 'react'
import { useQuery, keepPreviousData } from '@tanstack/react-query'
import { Bike, Car, Footprints, Navigation } from 'lucide-react'
import { usePlace, type Branch, type Place, type Product } from './api'
import { getRoute, providers, type Mode } from './driving-route'
import { eta, useClock, useDeparture } from './navigation-data'
import { Journey, Departure, Credits } from './journey'
import { useCopy } from '../customer/language'
import BranchMap from './branch-map'

export default function RouteMap({
  branch,
  products = [],
  stops,
}: {
  branch: Branch
  products?: Product[]
  stops?: Branch[]
}) {
  const { place, live, setPlace, beginGuidance } = usePlace(),
    t = useCopy(),
    now = useClock()
  const [mode, setMode] = useState<Mode>('driving'),
    [enabled, setEnabled] = useState(false)
  const [origin, lock] = useState<Place | null>(null)
  const rows = useMemo(() => stops ?? [branch], [stops, branch])
  const base = providers[mode],
    source = origin ?? place
  const route = useQuery({
    queryKey: [
      'road',
      enabled,
      mode,
      rows.map((b) => [b.longitude, b.latitude]),
      source?.latitude,
      source?.longitude,
    ],
    queryFn: ({ signal }) => getRoute(source!, rows, mode, signal),
    enabled: enabled && !!source && !!base,
    retry: false,
    gcTime: 0,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    ...(origin ? { placeholderData: keepPreviousData } : {}),
  })
  const data = enabled ? route.data : undefined
  const check = useDeparture(branch, products, !!data && !stops)
  const fresh =
    !check.isError && now - check.dataUpdatedAt < 60000 ? check.data : undefined
  const [previous, store] = useState<typeof data>()
  const road = data ?? previous
  const title =
    mode === 'driving' ? 'Driving' : mode === 'walking' ? 'Walking' : 'Cycling'
  const canStart =
    !!live &&
    now - (live.timestamp ?? 0) < 30000 &&
    (live.accuracy ?? Infinity) <= 80
  if (origin && road)
    return (
      <Journey
        branch={branch}
        road={road}
        provider={base}
        products={products}
        fresh={fresh}
        busy={route.isFetching}
        failed={route.isError || !road.steps.length}
        stop={() => {
          lock(null)
          setEnabled(false)
          setPlace(null)
        }}
        retry={() => void route.refetch()}
        reroute={() => {
          if (live) {
            store(road)
            lock({
              name: live.name,
              latitude: Number(live.latitude.toFixed(4)),
              longitude: Number(live.longitude.toFixed(4)),
            })
          }
        }}
      />
    )
  return (
    <section aria-label="Directions to the branch">
      <BranchMap rows={rows} route={data?.points} />
      <h2>{title} route</h2>
      <div className="inline-actions">
        {(
          [
            ['driving', Car],
            ['walking', Footprints],
            ['cycling', Bike],
          ] as const
        ).map(([m, Icon]) => (
          <button
            key={m}
            disabled={!providers[m]}
            className="mini-action"
            aria-pressed={mode === m}
            onClick={() => {
              setEnabled(false)
              setMode(m)
            }}
          >
            <Icon size={16} />
            {m === 'walking'
              ? t('Walk', 'Lakad')
              : m === 'driving'
                ? t('Drive', 'Kotse')
                : t('Cycle', 'Bisikleta')}
          </button>
        ))}
      </div>
      {!base ? (
        <p>In-app {mode} routes are unavailable on this site.</p>
      ) : !place ? (
        <p>Use your location or select a city to see the road route here.</p>
      ) : (
        <>
          <p>
            {live
              ? 'Your updated starting point'
              : 'The selected starting point'}{' '}
            and destination coordinates are sent to {base.host}.{' '}
            {base.hostname === 'routing.openstreetmap.de'
              ? 'This provider logs route requests.'
              : 'This provider may record the request.'}
          </p>
          <button className="text-action" onClick={() => setEnabled(!enabled)}>
            {enabled ? 'Stop' : 'Show'} {mode} route
          </button>
        </>
      )}
      {enabled && route.isFetching && (
        <p role="status">Calculating {mode} route…</p>
      )}
      {enabled && route.isError && (
        <p role="alert">
          A {mode} route could not be found. Check your connection or choose
          another starting point.{' '}
          <button className="text-action" onClick={() => void route.refetch()}>
            Retry route
          </button>
        </p>
      )}
      {data && (
        <>
          <p role="status">
            {(data.distance / 1000).toFixed(1)} km by road · about{' '}
            {Math.max(1, Math.round(data.duration / 60))} min {mode} from{' '}
            {live ? 'your location' : place?.name} · ETA{' '}
            {eta(data.duration, now)}
          </p>
          <small>
            Estimated without live traffic. Follow road signs and local rules.
          </small>
          {data.steps.length > 0 && (
            <details>
              <summary>Turn-by-turn directions</summary>
              <ol>
                {data.steps.map((s, i) => (
                  <li key={i}>
                    {s.instruction} · {Math.round(s.distance)} m
                  </li>
                ))}
              </ol>
            </details>
          )}
          {!stops && (
            <>
              {check.isError ? (
                <p role="alert">
                  Could not refresh this listing.{' '}
                  <button onClick={() => void check.refetch()}>Retry</button>
                </p>
              ) : fresh ? (
                <Departure
                  branch={fresh}
                  products={products}
                  now={now}
                  duration={data.duration}
                />
              ) : (
                <p role="status">Checking hours and latest reports…</p>
              )}
              {live && data.steps.length > 0 ? (
                <button
                  className="primary-link"
                  disabled={
                    !canStart || !fresh || check.isFetching || route.isFetching
                  }
                  onClick={() => {
                    beginGuidance()
                    store(data)
                    lock(place)
                  }}
                >
                  <Navigation size={16} />
                  {t('Start navigation', 'Simulan ang nabigasyon')}
                </button>
              ) : (
                <p>
                  {!live
                    ? 'Use live location for navigation.'
                    : 'The provider returned no turn instructions.'}
                </p>
              )}
              {live && !canStart && <p>Waiting for an accurate GPS fix.</p>}
            </>
          )}
        </>
      )}
      {enabled && <Credits base={base} />}
    </section>
  )
}

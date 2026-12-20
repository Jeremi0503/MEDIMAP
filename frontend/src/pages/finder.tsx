import { lazy, Suspense, useState, useCallback, useRef, useMemo } from 'react'
import { Link, useLocation } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { X, MapPin, Map, List, Phone, ChevronUp } from 'lucide-react'
import { LocationSelector, SearchBox } from '@/features/discovery/search'
import {
  usePlace,
  useDemo,
  confirmed,
  statuses,
  query,
  productName,
  type Product,
  type Branch,
  type Page,
} from '@/features/discovery/api'
import { useCopy } from '@/features/customer/language'
import { Save } from '@/features/customer/account'
import { useCustomer } from '@/features/customer/profile'
import {
  AvailabilityBadge,
  Dialog,
  LoadingSkeleton,
  ErrorState,
} from '@/components/ui/foundation'
import { available, splitTrip } from '@/features/discovery/coverage'
import { effective } from '@/features/discovery/guidance'
import { providers, driveTimes } from '@/features/discovery/driving-route'
import { Summary } from './customer'
import { useEffect } from 'react'
const BranchMap = lazy(() =>
  import('@/features/discovery/branch-map').catch(() => ({
    default: () => <p>Map unavailable. Use the list below.</p>,
  })),
)
const RouteMap = lazy(() =>
  import('@/features/discovery/route-map').catch(() => ({
    default: () => <p>Map unavailable. Use branch directions.</p>,
  })),
)
const empty: Branch[] = []
export function Nearby() {
  return <Explore products={[]} nearby />
}
export function Finder() {
  const { state } = useLocation(),
    { account, profile } = useCustomer()
  if (state?.saved && account.isLoading) return <LoadingSkeleton />
  const saved = profile?.saved.find(
    (s) => s.id === state?.saved && !s.unavailable,
  )
  return (
    <ListBuilder key={saved?.id ?? 'new'} initial={saved?.products ?? []} />
  )
}
function ListBuilder({ initial }: { initial: Product[] }) {
  const [products, set] = useState(initial),
    [notice, notify] = useState('')
  const t = useCopy(),
    demo = useDemo()
  return (
    <>
      <h1 className="page-title">
        {t('Multiple medicine finder', 'Maghanap ng maraming gamot')}
      </h1>
      <p className="lead">
        {t(
          'Add up to 10 exact products. Check the strength and form on each label.',
          'Magdagdag ng hanggang 10 gamot. Tingnan ang lakas at anyo sa bawat label.',
        )}
      </p>
      {demo && <p>Fictional demonstration catalog</p>}
      {products.length < 10 && (
        <SearchBox
          onAdd={(p) => {
            if (products.some((item) => item.id === p.id)) {
              notify(t('Already on your list.', 'Nasa listahan na.'))
              return
            }
            set([...products, p])
            notify('')
          }}
        />
      )}
      {notice && <p role="status">{notice}</p>}
      <div className="inline-actions selection">
        {products.map((p) => (
          <button
            key={p.id}
            className="mini-action"
            aria-label={'Remove ' + productName(p)}
            onClick={() => {
              set(products.filter((x) => x.id !== p.id))
              notify('')
            }}
          >
            {productName(p)} <X size={16} />
          </button>
        ))}
        {!!products.length && <Save products={products} />}
      </div>
      {!!products.length && (
        <Explore
          key={products.map((p) => p.id).join('-')}
          products={products}
        />
      )}
    </>
  )
}
function Matches({
  b,
  products,
  now,
}: {
  b: Branch
  products: Product[]
  now: number
}) {
  const t = useCopy()
  return (
    <>
      <Summary b={b} />
      {!!products.length && (
        <>
          <strong className="coverage">
            {available(b, now).length} {t('out of', 'sa')} {products.length}{' '}
            {t('medicines available', 'gamot ang mayroon')}
          </strong>
          {products.map((p) => {
            const report = b.observations.find((o) => o.product_id === p.id)
            return (
              <div className="observation" key={p.id}>
                <strong>{productName(p)}</strong>{' '}
                <AvailabilityBadge status={statuses[effective(report, now)]} />
                <small>{confirmed(report?.last_confirmed_at ?? null)}</small>
              </div>
            )
          })}
        </>
      )}
      {b.contact_number && (
        <a
          href={'tel:' + b.contact_number.replace(/[^+0-9]/g, '')}
          className="text-action"
        >
          <Phone size={15} />
          {b.contact_number}
        </a>
      )}
    </>
  )
}
function Explore({
  products,
  nearby = false,
}: {
  products: Product[]
  nearby?: boolean
}) {
  const { place, setPlace } = usePlace(),
    demo = useDemo(),
    t = useCopy()
  const [page, paginate] = useState(1),
    [hours, changeHours] = useState(''),
    [radius, resize] = useState(10),
    [all, requireAll] = useState(false)
  const [map, show] = useState(true),
    [selected, select] = useState(''),
    [compare, choose] = useState<string[]>([]),
    [dialog, open] = useState(false),
    [preview, plan] = useState(''),
    [times, estimate] = useState(false)
  const [now, tick] = useState(Date.now)
  const drag = useRef(false)
  const [height, setHeight] = useState(365),
    start = useRef(0)
  const ids = products.map((p) => p.id)
  const params = {
    demo,
    page,
    page_size: 20,
    latitude: place?.latitude,
    longitude: place?.longitude,
    radius_km: place ? radius : undefined,
    open_now: hours === 'open' || undefined,
    always_open: hours === 'always',
  }
  const result = useQuery<Page<Branch>>({
    queryKey: ['explore', ids, all, params],
    gcTime: 0,
    enabled: !nearby || !!place,
    refetchOnReconnect: 'always',
    refetchInterval: 15000,
    retry: false,
    queryFn: async ({ signal }) => {
      const r = nearby
        ? await fetch('/api/v1/pharmacies/nearby?' + query(params), { signal })
        : await fetch('/api/v1/finder', {
            signal,
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              ...params,
              product_ids: ids,
              complete_only: all,
            }),
          })
      if (!r.ok)
        throw Error(
          'Could not load branches. Check your filters or try again later.',
        )
      return r.json()
    },
  })
  const raw = result.isError ? empty : (result.data?.items ?? empty)
  const timing = useQuery({
    queryKey: [
      'drive-times',
      place,
      raw.map((b) => [b.branch_id, b.latitude, b.longitude]),
    ],
    enabled: times && !!place && !!raw.length,
    retry: false,
    gcTime: 0,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    queryFn: ({ signal }) => driveTimes(place!, raw, signal),
  })
  const durations = times ? timing.data : undefined
  useEffect(() => {
    const expired = () => tick(Date.now())
    const deadlines = raw
      .flatMap((b) => b.observations)
      .map((o) => Date.parse(o.expires_at ?? ''))
      .filter((x) => x > now)
    const timer = deadlines.length
      ? window.setTimeout(
          expired,
          Math.min(2147483647, Math.min(...deadlines) - Date.now() + 1),
        )
      : undefined
    document.addEventListener('visibilitychange', expired)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', expired)
    }
  }, [raw, now])
  const rows = useMemo(() => {
    const minutes = (b: Branch) => durations?.get(b.branch_id) ?? Infinity
    const count = (b: Branch) => available(b, now).length
    return raw
      .filter((b) => !all || count(b) === products.length)
      .sort((a, b) => count(b) - count(a) || minutes(a) - minutes(b))
  }, [raw, now, durations, all, products.length])
  const stops = splitTrip(rows, ids, now)
  const chosen = rows.filter((b) => compare.includes(b.branch_id))
  const focus = useCallback((id: string) => {
    select(id)
    const card = document.getElementById('card-' + id)
    card?.focus({ preventScroll: true })
    card?.scrollIntoView({ block: 'nearest' })
  }, [])
  const itinerary =
    preview === 'split' ? stops : rows.filter((b) => b.branch_id === preview)
  function reset() {
    paginate(1)
    choose([])
    plan('')
    estimate(false)
  }
  return (
    <section className="explore">
      {nearby && (
        <>
          <h1 className="page-title">
            {t('Nearby pharmacies', 'Mga botika sa malapit')}
          </h1>
          <p className="lead">
            {t(
              'Choose a city or use your location to explore verified branches.',
              'Pumili ng lungsod o gamitin ang iyong lokasyon upang makita ang mga beripikadong botika.',
            )}
          </p>
        </>
      )}
      <div className="filters explore-tools">
        <LocationSelector />
        <label>
          {t('Search radius', 'Layo')}
          <select
            disabled={!place}
            value={radius}
            onChange={(e) => {
              resize(Number(e.target.value))
              reset()
            }}
          >
            {[1, 5, 10, 25, 50].map((n) => (
              <option key={n} value={n}>
                {n} km
              </option>
            ))}
          </select>
        </label>
        <label>
          {t('Opening hours', 'Oras')}
          <select
            value={hours}
            onChange={(e) => {
              changeHours(e.target.value)
              reset()
            }}
          >
            <option value="">{t('All hours', 'Lahat')}</option>
            <option value="open">{t('Open now', 'Bukas ngayon')}</option>
            <option value="always">24/7</option>
          </select>
        </label>
        {!nearby && (
          <label>
            <input
              type="checkbox"
              checked={all}
              onChange={(e) => {
                requireAll(e.target.checked)
                reset()
              }}
            />{' '}
            {t('All medicines available', 'Mayroong lahat ng gamot')}
          </label>
        )}
        <button onClick={() => show(!map)}>
          {map ? <List size={16} /> : <Map size={16} />}
          {map ? t('List only', 'Listahan') : t('Show map', 'Mapa')}
        </button>
      </div>
      {map && !rows.length && !result.isLoading && (
        <>
          {!place && (
            <p className="advice">
              {t(
                'Browse the map from Manila or choose your area above.',
                'Tingnan ang mapa mula sa Maynila o pumili ng ibang lugar.',
              )}
            </p>
          )}
          <Suspense fallback={<LoadingSkeleton />}>
            <BranchMap
              rows={empty}
              onArea={(area) => {
                setPlace(area)
                reset()
              }}
            />
          </Suspense>
        </>
      )}
      {place && raw.length > 0 && providers.driving && (
        <div className="travel-choice">
          <label>
            <input
              type="checkbox"
              checked={times}
              onChange={(e) => estimate(e.target.checked)}
            />{' '}
            {t(
              nearby
                ? 'Sort this page by driving time'
                : 'Sort by driving time for equal matches on this page',
              nearby
                ? 'Ayusin ayon sa oras ng biyahe'
                : 'Ayusin ayon sa oras ng biyahe sa bawat pangkat sa pahinang ito',
            )}
          </label>
          <small>
            Sends origin and branch coordinates to {providers.driving.host}.
            Estimates exclude live traffic.{' '}
            {times && (
              <>
                <a href="https://routing.openstreetmap.de/about.html">OSRM</a> ·
                ©{' '}
                <a href="https://www.openstreetmap.org/copyright">
                  OpenStreetMap contributors
                </a>{' '}
                ·{' '}
                <a href="https://www.openstreetmap.org/fixthemap">
                  Fix the map
                </a>
              </>
            )}
          </small>
          {times && timing.isFetching && (
            <p role="status">Checking travel times…</p>
          )}
          {times && timing.isError && (
            <p role="alert">
              Travel estimates unavailable. Default order retained.
            </p>
          )}
        </div>
      )}
      {result.isLoading && <LoadingSkeleton />}
      {result.error && (
        <ErrorState
          message={result.error.message}
          onRetry={() => void result.refetch()}
        />
      )}
      {result.isSuccess && !rows.length && (
        <div className="feedback">
          {t(
            'No matching branches. Try another radius or opening filter.',
            'Walang tugma. Subukan ang ibang layo o oras.',
          )}
        </div>
      )}
      {rows.length > 0 && (
        <>
          <div className="inline-actions results-toolbar">
            <p className="advice">
              {t(
                'Stock can change. Contact the pharmacy before traveling.',
                'Maaaring magbago ang stock. Tawagan muna ang botika bago bumiyahe.',
              )}
            </p>
            <button
              className="mini-action"
              disabled={chosen.length < 2}
              onClick={() => open(true)}
            >
              {t('Compare', 'Ihambing')} ({chosen.length}/3)
            </button>
            {stops.length > 0 && (
              <button className="mini-action" onClick={() => plan('split')}>
                {t(
                  'Preview stops for the full list',
                  'Mga hinto para sa buong listahan',
                )}{' '}
                ({stops.length})
              </button>
            )}
          </div>
          <Dialog
            open={dialog}
            title={t('Compare pharmacies', 'Ihambing ang mga botika')}
            onClose={() => open(false)}
          >
            <div className="compare-grid">
              {chosen.map((b) => (
                <article className="branch-card" key={b.branch_id}>
                  <h3>{b.name}</h3>
                  <Matches b={b} products={products} now={now} />
                  {durations?.get(b.branch_id) != null && (
                    <small>
                      ~{Math.ceil(durations.get(b.branch_id)! / 60)} min drive
                    </small>
                  )}
                </article>
              ))}
            </div>
          </Dialog>
          {itinerary[0] && (
            <section className="branch-card trip">
              <button className="mini-action" onClick={() => plan('')}>
                Close preview
              </button>
              {itinerary.length > 1 && (
                <>
                  <p>
                    Suggested stops on this page, in coverage order. Call each
                    branch before traveling.
                  </p>
                  <ol>
                    {itinerary.map((b) => (
                      <li key={b.branch_id}>
                        {b.name} ·{' '}
                        {products
                          .filter((p) => available(b, now).includes(p.id))
                          .map(productName)
                          .join(', ')}
                      </li>
                    ))}
                  </ol>
                </>
              )}
              <Suspense fallback={<LoadingSkeleton />}>
                <RouteMap
                  key={itinerary.map((b) => b.branch_id).join() + place?.name}
                  branch={itinerary[0]}
                  products={products}
                  {...(itinerary.length > 1 ? { stops: itinerary } : {})}
                />
              </Suspense>
            </section>
          )}
          <div className={map ? 'results-with-map sheet-layout' : ''}>
            {map && (
              <div className="results-map">
                <Suspense fallback={<LoadingSkeleton />}>
                  <BranchMap
                    rows={rows}
                    productCount={products.length}
                    selected={selected}
                    onSelect={focus}
                    onArea={(area) => {
                      setPlace(area)
                      reset()
                    }}
                  />
                </Suspense>
              </div>
            )}
            <div
              className="branch-list"
              style={{ '--sheet-height': height + 'px' } as React.CSSProperties}
            >
              {map && (
                <button
                  className="sheet-grip"
                  aria-label="Resize pharmacy list"
                  onPointerDown={(e) => {
                    drag.current = false
                    start.current = height + e.clientY
                    e.currentTarget.setPointerCapture(e.pointerId)
                  }}
                  onPointerMove={(e) => {
                    if (
                      e.currentTarget.hasPointerCapture(e.pointerId) &&
                      Math.abs(start.current - e.clientY - height) > 2
                    )
                      drag.current = true
                    if (e.currentTarget.hasPointerCapture(e.pointerId))
                      setHeight(
                        Math.max(150, Math.min(650, start.current - e.clientY)),
                      )
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                      e.preventDefault()
                      setHeight(
                        Math.min(
                          650,
                          Math.max(
                            150,
                            height + (e.key === 'ArrowUp' ? 50 : -50),
                          ),
                        ),
                      )
                    }
                  }}
                  onClick={(e) => {
                    if (!e.detail || !drag.current)
                      setHeight(height > 400 ? 240 : 530)
                  }}
                >
                  <ChevronUp size={18} />
                  {t('Pharmacies', 'Mga botika')}
                </button>
              )}
              {rows.map((b, i) => {
                const duration = durations?.get(b.branch_id),
                  checked = chosen.includes(b)
                return (
                  <article
                    key={b.branch_id}
                    id={'card-' + b.branch_id}
                    tabIndex={-1}
                    className={
                      'branch-card ' +
                      (selected === b.branch_id ? 'selected' : '')
                    }
                  >
                    <h3>
                      <Link
                        to={
                          '/pharmacies/' +
                          b.branch_id +
                          '?' +
                          query({
                            demo,
                            product: products.length === 1 ? ids[0] : undefined,
                          })
                        }
                      >
                        {b.name}
                      </Link>
                    </h3>
                    {duration != null && (
                      <small>~{Math.ceil(duration / 60)} min drive</small>
                    )}
                    <Matches b={b} products={products} now={now} />
                    <div className="inline-actions">
                      {map && (
                        <button
                          className="mini-action"
                          onClick={() => {
                            select(b.branch_id)
                            document
                              .querySelector('.results-map')
                              ?.scrollIntoView({ block: 'nearest' })
                          }}
                        >
                          <MapPin size={16} />
                          {t('Marker', 'Marka')} {i + 1}
                        </button>
                      )}
                      <Save branch={b} />
                      <button
                        className="mini-action"
                        onClick={() => {
                          plan(b.branch_id)
                          requestAnimationFrame(() =>
                            document
                              .querySelector('.trip')
                              ?.scrollIntoView({ block: 'start' }),
                          )
                        }}
                      >
                        {t('Directions', 'Direksiyon')}
                      </button>
                      <label>
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={!checked && chosen.length >= 3}
                          onChange={() =>
                            choose(
                              checked
                                ? compare.filter((id) => id !== b.branch_id)
                                : [
                                    ...chosen.map((c) => c.branch_id),
                                    b.branch_id,
                                  ],
                            )
                          }
                        />{' '}
                        {t('Compare', 'Ihambing')}
                      </label>
                    </div>
                  </article>
                )
              })}
            </div>
          </div>
        </>
      )}
      {(page > 1 || result.data?.has_more) && (
        <nav className="pagination">
          <button
            disabled={page === 1}
            onClick={() => {
              reset()
              paginate(page - 1)
            }}
          >
            Previous
          </button>{' '}
          {page}{' '}
          <button
            disabled={!result.data?.has_more || page >= 100}
            onClick={() => {
              reset()
              paginate(page + 1)
            }}
          >
            Next
          </button>
        </nav>
      )}
    </section>
  )
}

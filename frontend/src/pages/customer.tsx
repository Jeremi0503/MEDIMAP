import {
  lazy,
  Suspense,
  useCallback,
  useSyncExternalStore,
  useState,
} from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import {
  ArrowUpRight,
  MapPinPlus,
  Phone,
  Store,
  ShieldCheck,
  Search,
  MapPin,
} from 'lucide-react'
import {
  AvailabilityBadge,
  VerificationIndicator,
} from '@/components/ui/foundation'
import { HealthPanel } from '@/features/health/health-panel'
import { SearchBox, LocationSelector } from '@/features/discovery/search'
import {
  useApi,
  useDemo,
  demoSupported,
  usePlace,
  query,
  productName,
  confirmed,
  statuses,
  type Branch,
  type Product,
  type Page,
} from '@/features/discovery/api'
import './customer.css'
const BranchMap = lazy(() =>
  import('@/features/discovery/branch-map').catch(() => ({
    default: () => (
      <p role="status">Map unavailable. Use the branch address or list.</p>
    ),
  })),
)
const empty: Branch[] = []
const RouteMap = lazy(() =>
  import('@/features/discovery/route-map').catch(() => ({
    default: () => (
      <p role="status">
        Map unavailable. Use the branch address or directions link.
      </p>
    ),
  })),
)
const warning = 'Stock can change. Contact the pharmacy before traveling.'
function Notice({ error, retry }: { error: Error; retry: () => void }) {
  return (
    <div className="feedback" role="alert">
      {error.message} <button onClick={retry}>Try again</button>
    </div>
  )
}
export function Home() {
  const demo = useDemo()
  return (
    <>
      <section className="intro customer-hero">
        <div className="intro-copy">
          <h1>
            Find your medicine. <em>Save the trip.</em>
          </h1>
          <p>
            Search by medicine name and check what participating pharmacies have
            recently reported near you.
          </p>
        </div>
        <div className="map-art" aria-hidden="true">
          <div className="city-grid" />
          <div className="river" />
          <div className="journey" />
          <div className="map-marker">
            <MapPinPlus size={42} />
          </div>
          <div className="origin-dot" />
        </div>
      </section>
      <section className="home-finder" aria-label="Medicine finder">
        {demo && <p>Fictional demonstration catalog</p>}
        <SearchBox />
      </section>
      <section className="how">
        <h2>How MedicineMap works</h2>
        <div className="steps">
          {(
            [
              [
                Search,
                'Choose your medicine',
                'Match the name, strength and dosage form on your packaging.',
              ],
              [
                MapPin,
                'Find a branch',
                'Choose an area or explore all pharmacies reporting that product.',
              ],
              [
                Phone,
                'Call before you go',
                'Check the confirmation time and call the branch before traveling.',
              ],
            ] as const
          ).map(([Icon, title, copy]) => {
            return (
              <article key={title}>
                <Icon size={23} />
                <h3>{title}</h3>
                <p>{copy}</p>
              </article>
            )
          })}
        </div>
      </section>
      <div className="home-details">
        <section>
          <ShieldCheck />
          <h2>How recent is a report?</h2>
          <p>
            Each report has a confirmation time. Once its freshness window ends,
            the status changes to Unconfirmed.
          </p>
          <Link to={demo ? '/help?demo=true' : '/help'}>
            Understand availability →
          </Link>
        </section>
        <section className="directory-callout">
          <Store />
          <h2>For pharmacies</h2>
          <p>See how branch teams manage their reported availability.</p>
          <Link to="/pharmacy">
            Pharmacy workspace <ArrowUpRight size={16} />
          </Link>
        </section>
      </div>
    </>
  )
}
export function Info({ help = false }: { help?: boolean }) {
  const email = import.meta.env.VITE_SUPPORT_EMAIL
  return (
    <article className="info">
      <h1 className="page-title">
        {help ? 'Help and support' : 'About MedicineMap'}
      </h1>
      <p className="lead">
        MedicineMap helps you find participating pharmacies that recently
        reported a specific medicine.
      </p>
      <h2>Reading availability</h2>
      {(
        [
          ['IN_STOCK', 'The branch reported the product in stock.'],
          ['LOW_STOCK', 'The branch reported limited stock.'],
          ['OUT_OF_STOCK', 'The branch last reported no stock.'],
          ['UNCONFIRMED', 'The confirmation has expired or is missing.'],
        ] as const
      ).map(([s, t]) => (
        <div className="status-row" key={s}>
          <AvailabilityBadge status={statuses[s]} />
          <p>{t}</p>
        </div>
      ))}
      <h2>What verification covers</h2>
      <p>
        MedicineMap administrators review branch and organization details. This
        internal review does not certify a pharmacy on behalf of a government
        agency. {warning}
      </p>
      <h2>Contact and support</h2>
      <p>
        Call the number on the branch page for stock and opening hours. Use
        “Report inaccurate information” on that page to send a correction to
        MedicineMap without sharing personal details.
      </p>
      {email && <a href={'mailto:' + email}>{email}</a>}
      {help && <HealthPanel />}
    </article>
  )
}
function ReportBadge({ branch }: { branch: Branch }) {
  const deadline = Date.parse(branch.expires_at ?? '')
  const subscribe = useCallback(
    (changed: () => void) => {
      let timer: number | undefined
      function schedule() {
        const remaining = deadline - Date.now()
        if (remaining > 0)
          timer = window.setTimeout(
            schedule,
            Math.min(remaining + 1, 2147483647),
          )
        else changed()
      }
      schedule()
      document.addEventListener('visibilitychange', changed)
      return () => {
        window.clearTimeout(timer)
        document.removeEventListener('visibilitychange', changed)
      }
    },
    [deadline],
  )
  const fresh = useSyncExternalStore(subscribe, () => deadline > Date.now())
  const status =
    fresh && branch.availability ? branch.availability : 'UNCONFIRMED'
  return <AvailabilityBadge status={statuses[status]} />
}
function Summary({ b }: { b: Branch }) {
  return (
    <>
      <div className="badges">
        {b.availability && <ReportBadge branch={b} />}
        <VerificationIndicator
          verified={b.verification_status === 'verified'}
        />
        {b.is_demo && <small>Fictional demo</small>}
      </div>
      <p>{b.address}</p>
      <small>
        {b.straight_line_distance_m !== null &&
          (b.straight_line_distance_m / 1000).toFixed(1) +
            ' km straight-line · '}
        {b.open_now === null
          ? 'Hours unpublished'
          : b.open_now
            ? 'Open now'
            : 'Closed now'}
      </small>
      {b.availability && <small>{confirmed(b.last_confirmed_at)}</small>}
    </>
  )
}
export function Directory() {
  const demo = useDemo()
  return (
    <>
      <h1 className="page-title">Find a medicine</h1>
      <p className="lead">Select an exact product to see pharmacy reports.</p>
      {demo ? (
        <p>Fictional demonstration catalog</p>
      ) : (
        demoSupported &&
        ['127.0.0.1', 'localhost', '[::1]'].includes(
          window.location.hostname,
        ) && (
          <Link className="text-action" to="/medicines?demo=true">
            Search the fictional demo catalog
          </Link>
        )
      )}
      <SearchBox key={String(demo)} />
    </>
  )
}
export function Results() {
  const { id } = useParams()
  const { place } = usePlace()
  return <ResultList key={[id, place?.name].join('/')} />
}
function ResultList() {
  const { id = '' } = useParams(),
    demo = useDemo(),
    { place } = usePlace()
  const [status, filter] = useState(''),
    [radius, setRadius] = useState('10'),
    [sort, setSort] = useState(
      place?.name === 'Current location' ? 'distance' : 'availability',
    ),
    [page, paginate] = useState(1),
    [map, showMap] = useState(place?.name === 'Current location'),
    [selected, select] = useState('')
  const product = useApi<Product>('medicines/' + id + '?' + query({ demo }))
  const result = useApi<Page<Branch>>(
    'availability?' +
      query({
        product_id: id,
        demo,
        page,
        page_size: 10,
        availability: status || undefined,
        latitude: place?.latitude,
        longitude: place?.longitude,
        radius_km: place ? radius : undefined,
        sort: place ? sort : 'availability',
      }),
  )
  const rows = result.isError ? empty : (result.data?.items ?? empty)
  const mark = useCallback((bid: string) => {
    select(bid)
    document.getElementById('card-' + bid)?.focus({ preventScroll: true })
    document.getElementById('card-' + bid)?.scrollIntoView({ block: 'nearest' })
  }, [])
  return (
    <>
      <h1 className="page-title">
        {product.data?.generic_name ?? 'Pharmacy results'}
      </h1>
      {product.data && (
        <p className="lead">
          {[
            product.data.brand_name,
            product.data.strength,
            product.data.dosage_form,
            product.data.is_demo ? 'Fictional demo' : '',
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      )}
      {product.error && (
        <Notice error={product.error} retry={product.refetch} />
      )}
      <SearchBox key={product.data?.id} initial={product.data} />
      <h2 className="section-title">Pharmacy reports</h2>
      <p>{warning}</p>
      <div className="filters">
        <label>
          Availability
          <select
            value={status}
            onChange={(e) => {
              filter(e.target.value)
              paginate(1)
            }}
          >
            <option value="">All statuses</option>
            {Object.keys(statuses).map((s) => (
              <option key={s} value={s}>
                {s.replaceAll('_', ' ').toLowerCase()}
              </option>
            ))}
          </select>
        </label>
        <label>
          Search radius
          <select
            disabled={!place}
            value={radius}
            onChange={(e) => {
              setRadius(e.target.value)
              paginate(1)
            }}
          >
            {[1, 5, 10, 25, 50].map((n) => (
              <option value={n} key={n}>
                {n} km
              </option>
            ))}
          </select>
        </label>
        <label>
          Sort by
          <select
            value={place ? sort : 'availability'}
            onChange={(e) => {
              setSort(e.target.value)
              paginate(1)
            }}
          >
            <option value="availability">Recent positive reports first</option>
            <option disabled={!place} value="distance">
              Nearest first
            </option>
          </select>
        </label>
        <button aria-pressed={map} onClick={() => showMap(!map)}>
          {map ? 'List only' : 'Show map'}
        </button>
      </div>
      {result.isLoading && <p role="status">Loading branch reports…</p>}
      {result.error && <Notice error={result.error} retry={result.refetch} />}
      {result.data && !rows.length && (
        <p className="feedback">
          No matching branch reports. Try another area or availability filter.
          {demo &&
            ' The fictional branches are near Manila. Select Manila to try a demo route.'}
        </p>
      )}
      <div className={map && rows.length ? 'results-with-map' : undefined}>
        {map && rows.length > 0 && (
          <div className="results-map">
            <Suspense fallback={<p>Loading map…</p>}>
              <BranchMap rows={rows} selected={selected} onSelect={mark} />
            </Suspense>
          </div>
        )}
        <div className="branch-list">
          {rows.map((b, i) => (
            <article
              tabIndex={-1}
              id={'card-' + b.branch_id}
              key={b.branch_id}
              className={
                'branch-card ' + (selected === b.branch_id ? 'selected' : '')
              }
            >
              <h3>
                <Link
                  to={
                    '/pharmacies/' +
                    b.branch_id +
                    '?' +
                    query({ product: id, demo })
                  }
                >
                  {b.name}
                </Link>
              </h3>
              <Summary b={b} />
              {place && sort === 'distance' && page === 1 && i === 0 && (
                <small>Closest matching branch by straight-line distance</small>
              )}
              {place && (
                <Link
                  className="text-action"
                  to={
                    '/pharmacies/' +
                    b.branch_id +
                    '?' +
                    query({ product: id, demo }) +
                    '#directions'
                  }
                >
                  View driving route
                </Link>
              )}
              {map && (
                <button
                  className="text-action"
                  onClick={() => select(b.branch_id)}
                >
                  Locate marker {i + 1}
                </button>
              )}
            </article>
          ))}
        </div>
      </div>
      {(page > 1 || result.data?.has_more) && (
        <nav className="pagination">
          <button disabled={page <= 1} onClick={() => paginate(page - 1)}>
            Previous
          </button>{' '}
          Page {page}{' '}
          <button
            disabled={!result.data?.has_more || page === 100}
            onClick={() => paginate(page + 1)}
          >
            Next
          </button>
        </nav>
      )}
    </>
  )
}
export function Detail() {
  const { branchId = '' } = useParams(),
    [params] = useSearchParams(),
    product = params.get('product'),
    demo = useDemo()
  const branch = useApi<Branch>(
    'pharmacies/' + branchId + '?' + query({ demo }),
  )
  const med = useApi<Product>(
    'medicines/' + product + '?' + query({ demo }),
    !!product,
  )
  const reports = useApi<Page<Branch>>(
    'availability?' +
      query({ branch_id: branchId, product_id: product ?? undefined, demo }),
    !!product,
  )
  const b = branch.data,
    stock = reports.data?.items[0]
  const { place } = usePlace()
  const [report, setReport] = useState(false),
    [issue, setIssue] = useState('incorrect_hours'),
    [state, setState] = useState('')
  async function submit() {
    setState('Sending…')
    try {
      const r = await fetch(
        '/api/v1/pharmacies/' + branchId + '/corrections?' + query({ demo }),
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ issue, product_id: product }),
        },
      )
      if (!r.ok) throw Error()
      setState('Correction submitted for review.')
      setReport(false)
    } catch {
      setState('Could not send the correction. Try again.')
    }
  }
  if (!b || branch.error)
    return branch.error ? (
      <Notice error={branch.error} retry={branch.refetch} />
    ) : (
      <p role="status">Loading branch details…</p>
    )
  return (
    <>
      <h1 className="page-title">{b.name}</h1>
      <div className="detail-grid">
        <section className="branch-card">
          <Summary b={b} />
          <a
            className="text-action"
            href={b.directions_url}
            target="_blank"
            rel="noreferrer"
          >
            Get directions <ArrowUpRight size={16} />
          </a>
          {b.contact_number ? (
            <a
              className="text-action"
              href={'tel:' + b.contact_number.replace(/[^+0-9]/g, '')}
            >
              <Phone size={16} />
              {b.contact_number}
            </a>
          ) : (
            <p>Contact number unpublished</p>
          )}
          <h2>Operating hours</h2>
          <small>Philippine time · Asia/Manila</small>
          {b.hours.length ? (
            b.hours.map((h) => (
              <p key={h.weekday + h.opens_at}>
                {
                  [
                    'Monday',
                    'Tuesday',
                    'Wednesday',
                    'Thursday',
                    'Friday',
                    'Saturday',
                    'Sunday',
                  ][h.weekday]
                }{' '}
                · {h.opens_at.slice(0, 5)}–{h.closes_at.slice(0, 5)}
                {h.closes_at < h.opens_at ? ' (next day)' : ''}
              </p>
            ))
          ) : (
            <p>No schedule published.</p>
          )}
        </section>
        <section id="directions" className="route-panel">
          <LocationSelector />
          {b.is_demo && (
            <p>Fictional branch. Use this route for demonstration only.</p>
          )}
          <Suspense fallback={<p>Loading map…</p>}>
            <RouteMap key={[b.branch_id, place?.name].join('/')} branch={b} />
          </Suspense>
        </section>
      </div>
      {product && (
        <section className="branch-card">
          <h2>{med.data ? productName(med.data) : 'Selected medicine'}</h2>
          {med.error && <Notice error={med.error} retry={med.refetch} />}{' '}
          {reports.error ? (
            <Notice error={reports.error} retry={reports.refetch} />
          ) : reports.isLoading ? (
            <p>Loading availability…</p>
          ) : stock?.availability ? (
            <>
              <ReportBadge branch={stock} />
              <small>{confirmed(stock.last_confirmed_at)}</small>
            </>
          ) : (
            <p>No report for this medicine.</p>
          )}
          <p>{warning}</p>
        </section>
      )}
      <button className="text-action" onClick={() => setReport(!report)}>
        Report inaccurate information
      </button>
      {report && (
        <form
          className="filters"
          onSubmit={(e) => {
            e.preventDefault()
            void submit()
          }}
        >
          <label>
            What needs review?
            <select value={issue} onChange={(e) => setIssue(e.target.value)}>
              <option value="incorrect_hours">Incorrect operating hours</option>
              <option value="incorrect_contact">
                Incorrect contact information
              </option>
              <option value="incorrect_location">
                Incorrect branch location
              </option>
              <option value="other_accuracy">
                Other information accuracy issue
              </option>
              {stock && (
                <option value="availability_incorrect">
                  Medicine reported available but unavailable
                </option>
              )}
            </select>
          </label>
          <button disabled={state === 'Sending…'}>Send correction</button>
        </form>
      )}
      <p role="status">{state}</p>
    </>
  )
}

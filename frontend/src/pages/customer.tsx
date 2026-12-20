import { usePlatform } from '@/features/platform/policy'
import { Save, Share } from '@/features/customer/account'
import { useCopy } from '@/features/customer/language'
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
  ListPlus,
  Map as MapIcon,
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
function ExploreLinks() {
  const t = useCopy(),
    suffix = useDemo() ? '?demo=true' : ''
  return (
    <div className="explore-links">
      <Link to={'/finder' + suffix}>
        <ListPlus size={19} />
        {t('Find multiple medicines', 'Maghanap ng maraming gamot')}
      </Link>
      <Link to={'/map' + suffix}>
        <MapIcon size={18} />
        {t('Nearby pharmacies', 'Mga botika sa malapit')}
      </Link>
    </div>
  )
}
export function Home() {
  const demo = useDemo(),
    t = useCopy()
  return (
    <>
      <section className="intro customer-hero">
        <div className="intro-copy">
          <h1>
            {t('Find your medicine.', 'Hanapin ang gamot.')}{' '}
            <em>{t('Save the trip.', 'Iwasang masayang ang biyahe.')}</em>
          </h1>
          <p>
            {t(
              'Search by medicine name and check what participating pharmacies have recently reported near you.',
              'Maghanap ng gamot at tingnan ang mga bagong ulat ng mga botika sa malapit.',
            )}
          </p>
        </div>
        <img
          className="hero-pharmacy"
          src="/pharmacy.webp"
          alt=""
          fetchPriority="high"
        />
      </section>
      <section className="home-finder" aria-label="Medicine finder">
        {demo && (
          <p>
            {t(
              'Fictional demo · try “Demo Fictional Product 01” and Manila',
              'Demo lamang · subukan ang “Demo Fictional Product 01” at Maynila',
            )}
          </p>
        )}
        <SearchBox />
        <ExploreLinks />
        {!demo &&
          demoSupported &&
          ['localhost', '127.0.0.1', '[::1]'].includes(
            window.location.hostname,
          ) && (
            <Link className="demo-switch" to="/?demo=true">
              {t(
                'Try the fictional demo catalog',
                'Subukan ang katalogo ng demo',
              )}
            </Link>
          )}
      </section>
      <section className="how">
        <h2>{t('How MedicineMap works', 'Paano gumagana ang MedicineMap')}</h2>
        <div className="steps">
          {(
            [
              [
                Search,
                t('Choose your medicine', 'Piliin ang gamot'),
                t(
                  'Match the name, strength and dosage form on your packaging.',
                  'Itugma ang pangalan, lakas at anyo na nasa pakete.',
                ),
              ],
              [
                MapPin,
                t('Find a branch', 'Humanap ng botika'),
                t(
                  'Choose an area or explore all pharmacies reporting that product.',
                  'Piliin ang lugar o tingnan ang mga botikang nag-ulat ng gamot.',
                ),
              ],
              [
                Phone,
                t('Call before you go', 'Tumawag bago bumiyahe'),
                t(
                  'Check the confirmation time and call the branch before traveling.',
                  'Tingnan ang oras ng ulat at tumawag muna.',
                ),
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
          <h2>{t('How recent is a report?', 'Gaano kabago ang ulat?')}</h2>
          <p>
            {t(
              'Each report has a confirmation time. Once its freshness window ends, the status changes to Unconfirmed.',
              'May oras ng kumpirmasyon ang bawat ulat. Kapag paso na ang ulat, magiging Hindi kumpirmado ang katayuan.',
            )}
          </p>
          <Link to={demo ? '/help?demo=true' : '/help'}>
            {t('Understand availability', 'Unawain ang mga ulat')} →
          </Link>
        </section>
        <section className="directory-callout">
          <Store />
          <h2>{t('For pharmacies', 'Para sa mga botika')}</h2>
          <p>
            {t(
              'See how branch teams manage their reported availability.',
              'Tingnan kung paano pinamamahalaan ng mga botika ang mga ulat.',
            )}
          </p>
          <Link to="/pharmacy">
            {t('Pharmacy workspace', 'Portal ng botika')}{' '}
            <ArrowUpRight size={16} />
          </Link>
        </section>
      </div>
    </>
  )
}
export function Info({ help = false }: { help?: boolean }) {
  const t = useCopy(),
    email = import.meta.env.VITE_SUPPORT_EMAIL
  return (
    <article className="info">
      <h1 className="page-title">
        {help
          ? t('Help and support', 'Tulong at suporta')
          : t('About MedicineMap', 'Tungkol sa MedicineMap')}
      </h1>
      <p className="lead">
        MedicineMap helps you find participating pharmacies that recently
        reported a specific medicine.
      </p>
      <h2>Reading availability</h2>
      {(
        [
          [
            'IN_STOCK',
            t(
              'The branch reported the product in stock.',
              'May stock ayon sa botika.',
            ),
          ],
          [
            'LOW_STOCK',
            t(
              'The branch reported limited stock.',
              'Kaunti na lang ang stock ayon sa botika.',
            ),
          ],
          [
            'OUT_OF_STOCK',
            t(
              'The branch last reported no stock.',
              'Walang stock sa huling ulat ng botika.',
            ),
          ],
          [
            'UNCONFIRMED',
            t(
              'The confirmation has expired or is missing.',
              'Paso na ang ulat o wala pang kumpirmasyon.',
            ),
          ],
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
function useFresh(expires: string | null | undefined) {
  const deadline = Date.parse(expires ?? '')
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
  return useSyncExternalStore(subscribe, () => deadline > Date.now())
}
function ReportBadge({ branch }: { branch: Branch }) {
  const fresh = useFresh(branch.expires_at)
  const status =
    fresh && branch.availability ? branch.availability : 'UNCONFIRMED'
  return <AvailabilityBadge status={statuses[status]} />
}
export function Summary({ b }: { b: Branch }) {
  const t = useCopy()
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
          ? t('Hours unpublished', 'Walang oras na nakasaad')
          : b.open_now
            ? t('Open now', 'Bukas ngayon')
            : t('Closed now', 'Sarado ngayon')}
      </small>
      {b.availability && <small>{confirmed(b.last_confirmed_at)}</small>}
    </>
  )
}
export function Directory() {
  const demo = useDemo(),
    t = useCopy()
  return (
    <>
      <h1 className="page-title">
        {t('Find a medicine', 'Maghanap ng gamot')}
      </h1>
      <p className="lead">
        {t(
          'Select an exact product to see pharmacy reports.',
          'Piliin ang eksaktong gamot upang makita ang mga ulat ng botika.',
        )}
      </p>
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
      <ExploreLinks />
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
    { place, setPlace } = usePlace(),
    t = useCopy()
  const [hours, changeHours] = useState('')
  const [status, filter] = useState(''),
    [radius, setRadius] = useState('10'),
    [sort, setSort] = useState(
      place?.name === 'Current location' ? 'distance' : 'availability',
    ),
    [page, paginate] = useState(1),
    [map, showMap] = useState(
      place?.name === 'Current location' || place?.name === 'Map center',
    ),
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
        open_now: hours === 'open' || undefined,
        always_open: hours === 'always',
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
      <h2 className="section-title">
        {t('Pharmacy reports', 'Mga ulat ng botika')}
      </h2>
      <p>
        {t(
          warning,
          'Maaaring magbago ang stock. Tawagan muna ang botika bago bumiyahe.',
        )}
      </p>
      <div className="filters">
        <label>
          {t('Availability', 'Stock')}
          <select
            value={status}
            onChange={(e) => {
              filter(e.target.value)
              paginate(1)
            }}
          >
            <option value="">{t('All statuses', 'Lahat')}</option>
            {Object.keys(statuses).map((s) => (
              <option key={s} value={s}>
                {s.replaceAll('_', ' ').toLowerCase()}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t('Search radius', 'Layo')}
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
          {t('Sort by', 'Ayusin ayon sa')}
          <select
            value={place ? sort : 'availability'}
            onChange={(e) => {
              setSort(e.target.value)
              paginate(1)
            }}
          >
            <option value="availability">
              {t(
                'Recent positive reports first',
                'Unahin ang bagong ulat na may stock',
              )}
            </option>
            <option disabled={!place} value="distance">
              {t('Nearest first', 'Pinakamalapit muna')}
            </option>
          </select>
        </label>
        <label>
          {t('Opening hours', 'Oras')}
          <select
            value={hours}
            onChange={(e) => {
              changeHours(e.target.value)
              paginate(1)
            }}
          >
            <option value="">{t('All hours', 'Lahat')}</option>
            <option value="open">{t('Open now', 'Bukas ngayon')}</option>
            <option value="always">24/7</option>
          </select>
        </label>
        <button aria-pressed={map} onClick={() => showMap(!map)}>
          {map ? t('List only', 'Listahan') : t('Show map', 'Ipakita ang mapa')}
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
              <BranchMap
                rows={rows}
                selected={selected}
                onSelect={mark}
                onArea={setPlace}
              />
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
  const reportsEnabled = usePlatform().data?.reports_enabled !== false
  const t = useCopy(),
    { branchId = '' } = useParams(),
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
  const current = useFresh(stock?.expires_at)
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
          <Summary b={b} />{' '}
          <div className="inline-actions">
            <Save branch={b} />
            <Share branch={b} />
          </div>
          <a
            className="text-action"
            href={b.directions_url}
            target="_blank"
            rel="noreferrer"
          >
            {t('Get directions', 'Mga direksiyon')} <ArrowUpRight size={16} />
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
            <p>
              {t('Contact number unpublished', 'Walang numero ng telepono')}
            </p>
          )}
          <h2>{t('Operating hours', 'Mga oras ng pagbubukas')}</h2>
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
            <p>{t('No schedule published.', 'Walang nakasaad na iskedyul.')}</p>
          )}
        </section>
        <section id="directions" className="route-panel">
          <LocationSelector />
          {b.is_demo && (
            <p>Fictional branch. Use this route for demonstration only.</p>
          )}
          <Suspense fallback={<p>Loading map…</p>}>
            {(!product || med.data) && (
              <RouteMap
                products={med.data ? [med.data] : []}
                key={[b.branch_id, place?.name].join('/')}
                branch={b}
              />
            )}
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
          <p>
            {t(
              warning,
              'Maaaring magbago ang stock. Tawagan muna ang botika bago bumiyahe.',
            )}
          </p>
          {med.data && (
            <div className="inline-actions">
              <Save products={[med.data]} />
              {reports.isSuccess &&
                (!current ||
                  stock?.availability === 'OUT_OF_STOCK' ||
                  stock?.availability === 'UNCONFIRMED') && (
                  <Save branch={b} products={[med.data]} />
                )}
            </div>
          )}
        </section>
      )}
      {reportsEnabled && (
        <button className="text-action" onClick={() => setReport(!report)}>
          {t('Report inaccurate information', 'Iulat ang maling impormasyon')}
        </button>
      )}
      {reportsEnabled && report && (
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

import { lazy, Suspense, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { stamp, usePrivate } from '../workspace/api'
import type { Page } from '../discovery/api'
import type { Settings } from './settings'
const CoverageMap = lazy(() =>
  import('./coverage-map').catch(() => ({
    default: () => <p>Map unavailable. Use the branch links below.</p>,
  })),
)
export type BranchInfo = {
  id: string
  name: string
  address: string
  organization_id: string
  organization: string
  longitude: number
  latitude: number
  status: string
  active: boolean
  eligible: boolean
  records: number
  stale: number
  freshness: number | null
  changes: number
  confirmations: number
  investigated: number
  unresolved: number
  resolved: number
  latest: string | null
}
export type Cell = Pick<BranchInfo, 'latitude' | 'longitude'> & { band: string }
const modes = {
  all: 'All branches',
  active: 'Active inventory',
  verified: 'Publicly verified',
  pending: 'Pending review',
  suspended: 'Suspended',
  expired: 'Expired',
  stale: 'Stale inventory',
  unresolved: 'Unresolved reports',
}
export function Monitor({ map }: { map: boolean }) {
  const [params] = useSearchParams(),
    [query, set] = useState(
      'mode=' +
        (Object.hasOwn(modes, params.get('mode') ?? '')
          ? params.get('mode')
          : 'all'),
    )
  const [page, move] = useState(1),
    [heat, toggle] = useState(false)
  const locations = usePrivate<Settings>('admin/policy')
  const data = usePrivate<Page<BranchInfo>>(
    'admin/coverage?' +
      query +
      '&page=' +
      page +
      '&page_size=' +
      (map ? 50 : 15),
  )
  const demand = usePrivate<Cell[]>('admin/demand', map && heat)
  return (
    <>
      <form
        className="ws-tools"
        onSubmit={(e) => {
          e.preventDefault()
          const q = new URLSearchParams()
          new FormData(e.currentTarget).forEach((v, k) => {
            if (v) q.set(k, String(v))
          })
          move(1)
          set(q.toString())
        }}
      >
        <label>
          Branch or address
          <input name="q" type="search" maxLength={100} />
        </label>
        <label>
          Filter
          <select name="mode" defaultValue={query.slice(5)}>
            {Object.entries(modes).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label>
          Coverage center
          <select name="location">
            <option value="">All areas</option>
            {locations.data?.locations
              .filter((c) => c.active)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
          </select>
        </label>
        <label>
          Radius (km)
          <input
            type="number"
            name="radius"
            defaultValue={25}
            min="1"
            max="250"
            required
          />
        </label>
        <button>Apply filters</button>
      </form>
      {map && (
        <>
          <label>
            <input
              type="checkbox"
              checked={heat}
              onChange={(e) => toggle(e.target.checked)}
            />{' '}
            Show aggregate restock demand
          </label>
          {heat && (
            <p>
              All areas · active alerts by branch area in half-degree cells.
              Teal 10–29, amber 30–99, red 100+ distinct customers.{' '}
              {demand.error
                ? 'Demand unavailable.'
                : !demand.data
                  ? 'Loading…'
                  : !demand.data.length
                    ? 'No group meets the privacy minimum.'
                    : ''}
            </p>
          )}
          <small>
            Markers show this page of results. Select a branch to manage its
            profile. Green indicates a public listing, amber a pending or hidden
            listing and red a suspension.
          </small>
        </>
      )}
      {data.error ? (
        <p role="alert">{data.error.message}</p>
      ) : !data.data ? (
        <p role="status">Loading branches…</p>
      ) : (
        <>
          {map && (
            <Suspense fallback={<p>Loading map…</p>}>
              <CoverageMap
                branches={data.data.items}
                cells={heat ? demand.data : undefined}
              />
            </Suspense>
          )}
          <details>
            <summary>How to read branch indicators</summary>
            <p>
              Freshness is the percentage of approved inventory records
              confirmed within the policy window. Missing confirmations count as
              stale. Updates include stock changes and confirmations over seven
              days, excluding settings edits. Reconfirmations count explicit
              individual and bulk checks. Investigated counts reports currently
              reviewed, resolved or dismissed. Unresolved counts open or
              reviewed reports. Report totals cover all time. No indicator
              automatically changes verification.
            </p>
          </details>
          {!data.data.items.length && <p>No matching branches.</p>}
          {data.data.items.map((b) => (
            <article className="surface" key={b.id}>
              <header>
                <h2>
                  <Link
                    to={
                      '/admin/branches?branch=' +
                      b.id +
                      '&org=' +
                      b.organization_id
                    }
                  >
                    {b.name}
                  </Link>
                </h2>
                <span>
                  {b.status.replaceAll('_', ' ')} ·{' '}
                  {b.eligible ? 'Public' : 'Hidden'}
                  {!b.active ? ' · Inactive' : ''}
                </span>
              </header>
              <p>
                {b.organization} · {b.address}
              </p>
              <div className="reliability">
                <span>
                  <strong>
                    {b.freshness == null ? '—' : b.freshness + '%'}
                  </strong>{' '}
                  fresh · {b.stale} stale of {b.records}
                </span>
                <span>
                  {b.changes} updates · {b.confirmations} reconfirmations in 7
                  days
                </span>
                <Link to={'/admin/reports?branch_id=' + b.id}>
                  {b.unresolved} unresolved · {b.investigated} investigated ·{' '}
                  {b.resolved} resolved
                </Link>
              </div>
              <small>Latest confirmation · {stamp(b.latest)}</small>
            </article>
          ))}
          <div className="ws-tools">
            <button disabled={page === 1} onClick={() => move(page - 1)}>
              Previous
            </button>
            Page {page}
            <button
              disabled={!data.data.has_more}
              onClick={() => move(page + 1)}
            >
              Next
            </button>
          </div>
        </>
      )}
    </>
  )
}

import { useState } from 'react'
import { Link } from 'react-router'
import { ArrowUpRight, Clock3 } from 'lucide-react'
import { usePrivate } from '../workspace/api'
import { Filters } from './controls'

const cards = [
  ['organizations', 'Registered organizations', 'organizations'],
  ['total_branches', 'Total branches', 'branches'],
  [
    'verified_organizations',
    'Verified pharmacies',
    'organizations?status=verified',
  ],
  ['verified_branches', 'Public branches', 'map?mode=verified'],
  ['pending_applications', 'Pending applications', 'verifications'],
  [
    'suspended_organizations',
    'Suspended pharmacies',
    'organizations?status=suspended',
  ],
  ['approved_products', 'Approved products', 'catalog?approval=approved'],
  ['users', 'Registered users', 'users'],
  ['active_inventory', 'Active inventory records', 'inventory?mode=active'],
  ['fresh', 'Inventory freshness', 'inventory?mode=stale'],
  ['pending_reports', 'Pending reports', 'reports?status=open'],
  ['due', 'Due within 30 days', 'verifications?status=due'],
] as const

export function Metrics() {
  const data = usePrivate<Record<string, number | null>>('admin/overview')
  if (data.error) return <p role="alert">{data.error.message}</p>
  const result = data.data
  if (!result) return <p role="status">Loading statistics…</p>
  const values: Record<string, string | number | null> = {
    ...result,
    users: (result.workforce ?? 0) + (result.customers ?? 0),
    fresh:
      result.stale_percent == null
        ? null
        : (100 - result.stale_percent).toFixed(1) + '%',
  }
  return (
    <>
      <div className="desk-shortcuts">
        <Link to="/admin/verifications?status=due">
          <Clock3 size={17} />
          Review upcoming expirations
        </Link>
        <Link to="/admin/branches">Branches</Link>
        <Link to="/admin/map">View coverage</Link>
      </div>
      <div className="desk-metrics">
        {cards.map(([key, label, path]) => (
          <Link key={key} to={'/admin/' + path}>
            <span>{label}</span>
            <strong>{values[key] ?? '—'}</strong>
            <ArrowUpRight size={16} aria-hidden />
          </Link>
        ))}
      </div>
      <small>
        Registered users include {result.workforce} workspace accounts and{' '}
        {result.customers} customer accounts. Customer identities stay private.
        Freshness covers active inventory.
      </small>
    </>
  )
}

type Day = { d: string; actions: number; updates: number; reviews: number }
const series = {
  actions: 'All activity',
  updates: 'Inventory',
  reviews: 'Verification',
}
export function Trends() {
  const [period, setPeriod] = useState(''),
    [metric, setMetric] = useState<keyof typeof series>('actions')
  const data = usePrivate<Day[]>('admin/trends?' + period)
  const days = data.data ?? [],
    peak = Math.max(...days.map((d) => d[metric]), 1)
  return (
    <section className="surface trends">
      <header>
        <h2>Platform activity</h2>
        <select
          aria-label="Activity measure"
          value={metric}
          onChange={(e) => setMetric(e.target.value as keyof typeof series)}
        >
          {Object.entries(series).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </header>
      <Filters fields={['start', 'end']} set={setPeriod} />
      {data.error ? (
        <p role="alert">
          Could not load activity. Choose up to 93 days through today.
        </p>
      ) : !days.length ? (
        <p>Loading activity…</p>
      ) : (
        <>
          <p>
            <strong>
              {days.reduce((n, d) => n + d[metric], 0).toLocaleString()}
            </strong>{' '}
            recorded actions by workspace accounts · {days[0]?.d} to{' '}
            {days.at(-1)?.d} PHT
          </p>
          <div className="desk-bars">
            {days.map(({ d, ...day }) => (
              <Link
                key={d}
                to={'/admin/audit?start=' + d + '&end=' + d}
                aria-label={d + ', ' + day[metric] + ' actions. View daily log'}
                title={d + ' · ' + day[metric]}
              >
                <small>{day[metric]}</small>
                <span
                  style={{ height: (day[metric] / peak) * 106 + 3 + 'px' }}
                />
                <time dateTime={d}>{d.slice(5)}</time>
              </Link>
            ))}
          </div>
          <small>
            Select a day to open its audit log. Dates use Philippine time.
          </small>
        </>
      )}
    </section>
  )
}

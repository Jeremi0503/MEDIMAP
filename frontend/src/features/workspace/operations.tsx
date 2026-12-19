import { title, useDebounce } from './utils'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import {
  ArrowUpRight,
  ScanBarcode,
  ClipboardList,
  PackagePlus,
} from 'lucide-react'
import { usePrivate, useWrite, stamp, readable, type Stock } from './api'
import {
  Adjust,
  Exports,
  Paging,
  ProductPicker,
  type Context,
  type Batch,
} from './tools'
import { type Detail } from './management'
import { Scanner } from './scanner'
import { Documents, Suppliers } from './documents'
import { Analytics } from './productivity'

type Row = Record<string, string | number | null>
const windows: [string, string, string][] = [7, 30, 60].map((n) => [
  'due' + n,
  'Expiring within ' + n + ' days',
  'expiration?bucket=' + n,
])
const cards: [string, string, string][] = [
  ['total', 'Listed products', 'inventory'],
  ['in_stock', 'In stock', 'inventory?status=IN_STOCK'],
  ['low_stock', 'Low stock', 'inventory?status=LOW_STOCK'],
  ['out_of_stock', 'Out of stock', 'inventory?status=OUT_OF_STOCK'],
  ['unconfirmed', 'Unconfirmed', 'inventory?status=UNCONFIRMED'],
  ['expiring', 'Expiring within 90 days', 'expiration?bucket=90'],
  ['expired', 'Expired lots', 'expiration?bucket=expired'],
  ['deliveries', 'Pending deliveries', 'orders?pending=true'],
  ['drafts', 'Orders to approve', 'orders?pending=true'],
  ['transfers', 'Pending transfers', 'transfers?pending=true'],
  [
    'discrepancies',
    'Count or transfer differences',
    'analytics?report=discrepancies',
  ],
]
function Summary({ root, alerts = false }: { root: string; alerts?: boolean }) {
  const summary = usePrivate<Record<string, number | null>>(
      root + '/stock/summary',
    ),
    detail = usePrivate<Detail>(root, !alerts),
    data = summary.data
  if (summary.error) return <p role="alert">{summary.error.message}</p>
  if (!data) return <p>Loading stock counts…</p>
  return (
    <>
      {!alerts && (
        <section className="stock-banner">
          <div>
            <small>
              {detail.data?.status ?? 'Checking'} · Branch verification
            </small>
            <h2>Inventory freshness</h2>
            <Link to="/pharmacy/analytics?report=freshness">
              {data.freshness == null ? 'No reports yet' : data.freshness + '%'}{' '}
              <ArrowUpRight />
            </Link>
            <progress
              max="100"
              value={data.freshness ?? 0}
              aria-label="Inventory freshness"
            />
          </div>
          <nav>
            <Link to="/pharmacy/inventory">
              <PackagePlus /> Update inventory
            </Link>
            <Link to="/pharmacy/scanner">
              <ScanBarcode /> Scan barcode
            </Link>
            <Link to="/pharmacy/counts">
              <ClipboardList /> Start a count
            </Link>
          </nav>
        </section>
      )}
      {!alerts && (
        <section className="summary-band">
          {cards.slice(0, 5).map(([k, label, path]) => (
            <Link key={k} to={'/pharmacy/' + path}>
              <span>{label}</span>
              <strong>{data[k]}</strong>
            </Link>
          ))}
        </section>
      )}
      <div className="split">
        <section className="surface attention">
          <header>
            <h2>Needs attention</h2>
            {!alerts && <Link to="/pharmacy/notifications">View all</Link>}
          </header>
          {[...cards.slice(alerts ? 2 : 5), ...(alerts ? windows : [])].map(
            ([k, label, path]) => (
              <Link to={'/pharmacy/' + path} key={k}>
                <span>
                  {k === 'unconfirmed' ? 'Stale or unconfirmed' : label}
                </span>
                <strong>{data[k]}</strong>
                <ArrowUpRight size={16} />
              </Link>
            ),
          )}
        </section>
        <section className="surface">
          <header>
            <h2>Fast-moving products</h2>
            <Link to="/pharmacy/analytics?report=fast">Details</Link>
          </header>
          <small>Outgoing quantities · last 30 days</small>
          <Top root={root} />
        </section>
      </div>
      {!alerts && (
        <section className="surface">
          <header>
            <h2>Recent stock movements</h2>
            <Link to="/pharmacy/movements">Open ledger</Link>
          </header>
          <Latest root={root} />
        </section>
      )}
    </>
  )
}
function Top({ root }: { root: string }) {
  const data = usePrivate<Row[]>(root + '/stock/reports/fast?limit=6')
  if (!data.data) return <p>{data.error?.message ?? 'Loading…'}</p>
  return (
    <Chart
      rows={data.data.filter((r) => Number(r.outgoing) > 0)}
      field="outgoing"
    />
  )
}
function Latest({ root }: { root: string }) {
  const data = usePrivate<Row[]>(root + '/stock/reports/movements?limit=5')
  if (!data.data) return <p>{data.error?.message ?? 'Loading…'}</p>
  return data.data.length ? (
    data.data.map((r) => (
      <div key={r.id} className="feed-line">
        <Link to={'/pharmacy/movements?product=' + r.product_id}>
          {r.generic_name} · {r.strength}
        </Link>
        <span>
          {readable(String(r.kind))}{' '}
          {r.delta != null && Number(r.delta) > 0 ? '+' : ''}
          {r.delta}
        </span>
        <small>{stamp(String(r.created_at))}</small>
      </div>
    ))
  ) : (
    <p>No movements in the last 30 days.</p>
  )
}
function Chart({
  rows,
  field,
  onSelect,
}: {
  rows: Row[]
  field: string
  onSelect?: (index: number) => void
}) {
  const max = Math.max(...rows.map((r) => Number(r[field])), 1)
  if (!rows.length)
    return <p className="quiet">No recorded activity for this period.</p>
  return (
    <div className="stock-chart">
      {rows.slice(0, 10).map((r, i) => {
        const label =
          String(r.generic_name ?? r.period ?? r.day) +
          ' ' +
          (r.strength ?? '') +
          ' ' +
          (r.dosage_form ?? '')
        const content = (
          <>
            <span>{label}</span>
            <progress aria-label={label} value={Number(r[field])} max={max} />
            <strong>
              {r[field]} {field === 'fresh_percent' ? '%' : r.unit}
            </strong>
          </>
        )
        return onSelect ? (
          <button key={i} onClick={() => onSelect(i)}>
            {content}
          </button>
        ) : (
          <Link key={i} to={'/pharmacy/movements?product=' + r.product_id}>
            {content}
          </Link>
        )
      })}
    </div>
  )
}
function Batches({
  root,
  site,
  expiration,
}: Context & { expiration: boolean }) {
  const [params] = useSearchParams(),
    [bucket, filter] = useState(
      params.get('bucket') ?? (expiration ? '90' : 'all'),
    ),
    [page, set] = useState(0),
    [choose, show] = useState(false),
    [row, select] = useState<Stock | null>(null),
    [opening, assign] = useState(false),
    write = useWrite()
  const path = root + '/stock/reports/batches?bucket=' + bucket,
    data = usePrivate<Batch[]>(path + '&limit=21&offset=' + page * 20)
  return (
    <>
      <div className="ws-tools">
        <label>
          Expiry window
          <select
            value={bucket}
            onChange={(e) => {
              filter(e.target.value)
              set(0)
            }}
          >
            {['all', 'active', 'expired', '7', '30', '60', '90'].map((v) => (
              <option value={v} key={v}>
                {Number(v) ? 'Within ' + v + ' days' : v}
              </option>
            ))}
          </select>
        </label>
        {site.can_adjust && (
          <button
            className="commit"
            onClick={() => {
              assign(false)
              show(!choose)
            }}
          >
            Receive batch
          </button>
        )}
        {site.role === 'manager' && (
          <button
            onClick={() => {
              assign(true)
              show(true)
            }}
          >
            Assign opening lot
          </button>
        )}
        <Exports path={path} />
      </div>
      {choose && (
        <section className="surface">
          <h2>{opening ? 'Assign existing count' : 'Receive a new lot'}</h2>
          <p>
            {opening
              ? 'Only use this if the full count belongs to one verified lot.'
              : 'Start with zero tracked stock or an existing lot.'}
          </p>
          <ProductPicker
            root={root}
            onPick={(p) => {
              select(p)
              show(false)
            }}
          />
        </section>
      )}
      {row && (
        <Adjust
          site={site}
          root={root}
          initial={opening ? 'opening' : 'delivery'}
          items={[row]}
          close={() => select(null)}
        />
      )}
      <small>
        Expiry starts at midnight in Manila. Only active, unexpired lots count
        toward availability. Earliest expiry is used first.
      </small>
      {write.error && <p role="alert">{write.error.message}</p>}
      {!data.data ? (
        <p>{data.error?.message ?? 'Loading batches…'}</p>
      ) : !data.data.length ? (
        <p className="surface">No lots match this window.</p>
      ) : (
        data.data.slice(0, 20).map((b) => (
          <article key={b.id} className="stock-row">
            <div>
              <strong>{title(b)}</strong>
              <small>
                Lot {b.lot} · {b.supplier ?? 'Supplier unspecified'}
              </small>
              <small>
                Made {b.manufactured ?? '—'} · Received {b.received_on}
              </small>
            </div>
            <span>
              {b.remaining} / {b.received} {b.unit ?? 'units'}
              <small>{b.status}</small>
            </span>
            <span>
              {b.expiry}
              <small>
                {b.days_left <= 0 ? 'Expired' : b.days_left + ' days left'}
              </small>
            </span>
            {site.role === 'manager' && b.days_left > 0 && b.remaining > 0 && (
              <form
                className="ws-tools"
                onSubmit={(e) => {
                  e.preventDefault()
                  const state = new FormData(e.currentTarget).get('state'),
                    reason = prompt(
                      'Reason for changing lot ' + b.lot + ' to ' + state + '?',
                    )
                  if (reason)
                    write.mutate({
                      path: root + '/stock/batches/' + b.id,
                      method: 'POST',
                      body: {
                        state,
                        reason,
                        product_id: b.product_id,
                        expected_version: b.version,
                      },
                    })
                }}
              >
                <label>
                  Disposition
                  <select name="state" defaultValue={b.state}>
                    {['active', 'damaged', 'quarantined', 'recalled'].map(
                      (k) => (
                        <option key={k}>{k}</option>
                      ),
                    )}
                  </select>
                </label>
                <button disabled={write.isPending}>Apply</button>
              </form>
            )}
            <Link
              to={'/pharmacy/inventory?q=' + encodeURIComponent(b.generic_name)}
            >
              Adjust inventory
            </Link>
          </article>
        ))
      )}
      <Paging page={page} set={set} next={data.data?.length === 21} />
    </>
  )
}
const reports: Record<string, string> = {
  period: 'Movement summary',
  reorder: 'Reorder suggestions',
  fast: 'Fast-moving products',
  slow: 'Slow-moving products',
  low: 'Low or empty stock',
  stockouts: 'Stockout frequency',
  freshness: 'Freshness trend',
  losses: 'Expiration losses',
  batches: 'Expiration report',
  discrepancies: 'Discrepancies',
  deliveries: 'Supplier delivery report',
  counts: 'Stocktaking report',
  orders: 'Purchase orders',
  transfers: 'Transfers',
  inventory: 'Current inventory',
}
function Reports({ root, site, ledger }: Context & { ledger: boolean }) {
  const [params] = useSearchParams(),
    [report, select] = useState(
      ledger ? 'movements' : (params.get('report') ?? 'period'),
    ),
    [period, group] = useState('day'),
    [start, from] = useState(''),
    [end, to] = useState(''),
    [page, set] = useState(0),
    [q, search] = useState(''),
    term = useDebounce(q),
    write = useWrite()
  const query = new URLSearchParams({ period, q: term })
  const snapshot = ['inventory', 'low', 'batches'].includes(report)
  if (!snapshot && start) query.set('start', start)
  if (!snapshot && end) query.set('end', end)
  if (ledger && params.get('product'))
    query.set('product', String(params.get('product')))
  const path = root + '/stock/reports/' + report + '?' + query,
    data = usePrivate<Row[]>(path + '&limit=26&offset=' + page * 25)
  const rows = data.data?.slice(0, 25) ?? [],
    cols = ledger
      ? []
      : Object.keys(rows[0] ?? {}).filter(
          (k) =>
            ![
              'id',
              'version',
              'supplier_id',
              'product_id',
              'reversed',
            ].includes(k),
        )
  const chart: Record<string, string> = {
    period: 'movements',
    fast: 'outgoing',
    slow: 'outgoing',
    stockouts: 'stockouts',
    freshness: 'fresh_percent',
  }
  return (
    <>
      <div className="ws-tools">
        {ledger ? (
          <label>
            Search movements
            <input
              type="search"
              value={q}
              placeholder="Product, lot, staff, reason"
              onChange={(e) => {
                search(e.target.value)
                set(0)
              }}
            />
          </label>
        ) : (
          <label>
            Report
            <select
              value={report}
              onChange={(e) => {
                select(e.target.value)
                set(0)
              }}
            >
              {Object.entries(reports).map(([k, v]) => (
                <option value={k} key={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
        )}
        {report === 'period' && (
          <label>
            Group by
            <select
              value={period}
              onChange={(e) => {
                group(e.target.value)
                set(0)
              }}
            >
              <option value="day">Daily</option>
              <option value="week">Weekly</option>
              <option value="month">Monthly</option>
            </select>
          </label>
        )}
        {!snapshot && (
          <>
            <label>
              From
              <input
                type="date"
                value={start}
                onChange={(e) => {
                  from(e.target.value)
                  set(0)
                }}
              />
            </label>
            <label>
              Through
              <input
                type="date"
                value={end}
                onChange={(e) => {
                  to(e.target.value)
                  set(0)
                }}
              />
            </label>
          </>
        )}
        <Exports path={path} />
      </div>
      <small>
        {snapshot
          ? 'Current snapshot'
          : 'Manila calendar dates · default last 30 days · up to 366 days'}{' '}
        · Print shows the current page.
      </small>
      {report === 'reorder' && (
        <p className="surface">
          Daily use = unreversed outgoing units ÷ days. At least 7 days of
          history, a record by the start date and 3 outgoing days are required.
          Reorder point = daily use × lead days + safety stock, rounded up.
          Suggested quantities include 7 more days of supply. Review pending
          orders first.
        </p>
      )}
      {report === 'losses' && (
        <p>
          Only confirmed expired write-offs with verified unit costs have a PHP
          value.
        </p>
      )}
      {ledger && (
        <p>
          Balances are per lot for lot movements, and total usable stock for
          disposition changes. Manual observations have no quantity.
        </p>
      )}
      {write.error && <p role="alert">{write.error.message}</p>}
      {data.error ? (
        <p role="alert">{data.error.message}</p>
      ) : !data.data ? (
        <p>Loading report…</p>
      ) : !rows.length ? (
        <p className="surface">No matching data for this period.</p>
      ) : (
        <>
          {chart[report] && (
            <div className="surface">
              <h2>
                {reports[report]} · {readable(chart[report])}
              </h2>
              <Chart
                rows={rows}
                field={chart[report]}
                onSelect={(i) =>
                  document.getElementById('report-' + i)?.focus()
                }
              />
            </div>
          )}
          <div className="sheet-wrap">
            <table>
              <thead>
                <tr>
                  {(ledger || report === 'reorder') && <th>Action</th>}
                  {ledger && (
                    <>
                      <th>Product & lot</th>
                      <th>Movement</th>
                      <th>Change</th>
                      <th>Staff & time</th>
                      <th>Reason & reference</th>
                    </>
                  )}
                  {cols.map((k) => (
                    <th key={k}>{readable(k)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i} tabIndex={-1} id={'report-' + i}>
                    {ledger && (
                      <td>
                        {r.reversed ? (
                          'Reversed'
                        ) : site.role === 'manager' &&
                          [
                            'add',
                            'deduct',
                            'damaged',
                            'return',
                            'outgoing',
                            'correction',
                            'count',
                          ].includes(String(r.kind)) ? (
                          <button
                            disabled={write.isPending}
                            onClick={() => {
                              const reason = prompt(
                                'Reverse ' +
                                  r.delta +
                                  ' for ' +
                                  r.generic_name +
                                  '? Enter the reason.',
                              )
                              if (reason)
                                write.mutate({
                                  path: root + '/stock/reverse/' + r.id,
                                  method: 'POST',
                                  body: { reason, expected_version: r.version },
                                })
                            }}
                          >
                            Reverse
                          </button>
                        ) : (
                          '—'
                        )}
                      </td>
                    )}
                    {ledger && (
                      <>
                        <td>
                          <strong>{r.generic_name}</strong>
                          <small>
                            {r.brand_name} {r.strength} {r.dosage_form}
                          </small>
                          {r.lot && <small>Lot {r.lot}</small>}
                        </td>
                        <td>{readable(String(r.kind))}</td>
                        <td>
                          <strong>
                            {Number(r.delta) > 0 ? '+' : ''}
                            {r.delta ?? '?'} {r.unit}
                          </strong>
                          <small>
                            {r.previous ?? '?'} ? {r.balance ?? '?'}
                          </small>
                        </td>
                        <td>
                          {r.email}
                          <small>{stamp(String(r.created_at))}</small>
                        </td>
                        <td>
                          {r.reason}
                          <small>{r.reference}</small>
                        </td>
                      </>
                    )}
                    {report === 'reorder' && (
                      <td>
                        {Number(r.suggested) > 0 ? (
                          <Link
                            to={
                              '/pharmacy/orders?supplier=' +
                              r.supplier_id +
                              '&product=' +
                              r.product_id +
                              '&qty=' +
                              r.suggested
                            }
                          >
                            Draft order
                          </Link>
                        ) : r.daily == null ? (
                          'Insufficient data'
                        ) : !r.supplier ? (
                          'Link supplier'
                        ) : (
                          'Covered'
                        )}
                      </td>
                    )}
                    {cols.map((k) => (
                      <td key={k}>
                        {r[k] == null
                          ? '—'
                          : k.endsWith('_at') || k === 'last_receipt'
                            ? stamp(String(r[k]))
                            : String(r[k])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <Paging page={page} set={set} next={data.data?.length === 26} />
      {!ledger && <Analytics path={root + '/analytics'} />}
    </>
  )
}
export function Operations({ title, ...context }: Context & { title: string }) {
  switch (title) {
    case 'Barcode Scanner':
      return <Scanner {...context} />
    case 'Suppliers':
      return <Suppliers {...context} />
    case 'Purchase Orders':
      return <Documents {...context} kind="order" />
    case 'Branch Transfers':
      return <Documents {...context} kind="transfer" />
    case 'Stocktaking':
      return <Documents {...context} kind="count" />
    case 'Expiration Monitoring':
    case 'Batch Management':
      return (
        <Batches {...context} expiration={title === 'Expiration Monitoring'} />
      )
    case 'Analytics':
    case 'Stock Movements':
      return <Reports {...context} ledger={title === 'Stock Movements'} />
    default:
      return <Summary root={context.root} alerts={title === 'Notifications'} />
  }
}

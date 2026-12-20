import { useDebounce } from './utils'
import { Adjust, Setup, Exports, type Context } from './tools'
import { useSearchParams } from 'react-router'
import { useState, useEffect, useRef } from 'react'
import { Dialog, AvailabilityBadge } from '@/components/ui/foundation'
import { statuses, type Status } from '@/features/discovery/api'
import {
  usePrivate,
  useWrite,
  stamp,
  readable,
  states,
  type Stock,
  type Product,
} from './api'
const columns = [
  'Brand',
  'Category',
  'Barcode',
  'Availability',
  'Quantity',
  'Threshold',
  'Nearest expiry',
  'Last confirmed',
  'Updates / 30d',
]
export function Inventory({ root, site }: Context) {
  const [params] = useSearchParams(),
    searchBox = useRef<HTMLInputElement>(null),
    savedKey = 'mm-filter:' + site.id
  const [q, search] = useState(params.get('q') ?? ''),
    term = useDebounce(q),
    [filter, setFilter] = useState(params.get('status') ?? ''),
    [mode, setMode] = useState(params.get('mode') ?? 'all'),
    [sort, setSort] = useState('name'),
    [page, setPage] = useState(0),
    [selected, choose] = useState<Record<string, Stock>>({}),
    [edit, setEdit] = useState<Product | Stock | null>(null),
    [add, setAdd] = useState(false),
    [termInput, setTerm] = useState(''),
    catalogTerm = useDebounce(termInput),
    [message, notify] = useState(''),
    [adjust, setAdjust] = useState<Stock[]>([]),
    [setup, configure] = useState<Stock | null>(null),
    [hidden, hide] = useState<string[]>([
      'Category',
      'Barcode',
      'Updates / 30d',
    ])
  const write = useWrite(),
    query = new URLSearchParams({
      q: term,
      limit: '16',
      offset: String(page * 15),
      mode,
      sort: sort.replace('-', ''),
      descending: String(sort.startsWith('-')),
    })
  if (filter === 'stale') query.set('stale', 'true')
  else if (filter) query.set('status', filter)
  const data = usePrivate<Stock[]>(root + '/reports?' + query),
    catalog = usePrivate<Product[]>(
      root + '/catalog?q=' + encodeURIComponent(catalogTerm),
      add && catalogTerm.trim().length >= 2,
    )
  const chosen = Object.values(selected),
    products = chosen.map((p) => ({
      product_id: p.product_id,
      expected_version: p.version,
    }))
  function reset() {
    choose({})
    setPage(0)
  }
  function feedback() {
    notify('Inventory saved.')
    choose({})
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        e.target instanceof HTMLElement &&
        e.target.closest('input,select,textarea,dialog,[contenteditable]')
      )
        return
      if (e.key === '/' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault()
        searchBox.current?.focus()
      }
      if (e.altKey && e.key === 'n' && site.can_adjust) {
        e.preventDefault()
        setAdd(true)
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [site.can_adjust])
  const visible = (i: number) => !hidden.includes(columns[i]!)
  return (
    <>
      <div className="ws-tools stock-filter">
        <label>
          Search inventory
          <input
            ref={searchBox}
            type="search"
            placeholder="Name, category, barcode  /"
            maxLength={100}
            value={q}
            onChange={(e) => {
              search(e.target.value)
              reset()
            }}
          />
        </label>
        <label>
          Availability
          <select
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value)
              reset()
            }}
          >
            <option value="">All statuses</option>
            {[...states, 'stale'].map((s) => (
              <option key={s} value={s}>
                {readable(s)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Tracking
          <select
            value={mode}
            onChange={(e) => {
              setMode(e.target.value)
              reset()
            }}
          >
            {['all', 'manual', 'tracked', 'batched', 'low'].map((m) => (
              <option key={m} value={m}>
                {m === 'low' ? 'Low or empty' : m}
              </option>
            ))}
          </select>
        </label>
        <label>
          Sort by
          <select
            value={sort}
            onChange={(e) => {
              setSort(e.target.value)
              reset()
            }}
          >
            {Object.entries({
              name: 'Name A–Z',
              '-name': 'Name Z–A',
              quantity: 'Fewest units',
              '-quantity': 'Most units',
              expiry: 'Expires first',
              '-confirmed': 'Recently confirmed',
              '-updated': 'Recently updated',
              '-frequency': 'Frequently updated',
              status: 'Status',
            }).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        {site.can_adjust && (
          <button
            className="commit"
            title="Alt + N"
            onClick={() => {
              setAdd(true)
              setTerm('')
            }}
          >
            Add product
          </button>
        )}
      </div>
      <div className="ws-tools compact">
        <details className="column-menu">
          <summary>Columns</summary>
          <div>
            {columns.map((name, i) => (
              <label key={name}>
                <input
                  type="checkbox"
                  checked={visible(i)}
                  onChange={() =>
                    hide(
                      visible(i)
                        ? [...hidden, name]
                        : hidden.filter((h) => h !== name),
                    )
                  }
                />
                {name}
              </label>
            ))}
          </div>
        </details>
        <button
          onClick={() => {
            localStorage.setItem(
              savedKey,
              JSON.stringify({ filter, mode, sort, hidden }),
            )
            notify('View saved on this device.')
          }}
        >
          Save view
        </button>
        <button
          onClick={() => {
            const v = localStorage.getItem(savedKey)
            if (v) {
              const a = JSON.parse(v)
              setFilter(a.filter)
              setSort(a.sort)
              setMode(a.mode)
              hide(a.hidden)
              reset()
            } else notify('No saved view yet.')
          }}
        >
          Load view
        </button>
        <span>Full inventory</span>
        <Exports path={root + '/stock/reports/inventory'} />
      </div>
      {site.can_adjust && chosen.length > 0 && (
        <div className="ws-tools">
          <button
            disabled={write.isPending}
            onClick={() => {
              if (confirm('Reconfirm ' + chosen.length + ' selected products?'))
                write.mutate(
                  {
                    path: root + '/reports/reconfirm',
                    method: 'POST',
                    body: { products },
                  },
                  { onSuccess: feedback, onError: () => choose({}) },
                )
            }}
          >
            Reconfirm selected ({chosen.length})
          </button>
          <button
            disabled={chosen.some((p) => !p.tracking_enabled || p.batched)}
            onClick={() => setAdjust(chosen)}
          >
            Adjust selected
          </button>
          <small>Bulk adjustments require tracked products without lots.</small>
        </div>
      )}
      {!site.can_adjust && (
        <p>
          Read-only inventory. Ask your branch manager for adjustment access.
        </p>
      )}
      {adjust.length > 0 && (
        <Adjust
          root={root}
          site={site}
          items={adjust}
          close={() => {
            setAdjust([])
            choose({})
          }}
        />
      )}
      {setup && (
        <Setup
          item={setup}
          site={site}
          root={root}
          close={() => configure(null)}
        />
      )}
      {write.error && <p role="alert">{write.error.message}</p>}
      <p role="status">{message}</p>
      {data.isLoading && <p>Loading inventory…</p>}
      {data.error ? (
        <p role="alert">
          {data.error.message}{' '}
          <button onClick={() => data.refetch()}>Retry</button>
        </p>
      ) : (
        <div className="sheet-wrap inventory-table">
          <table>
            <thead>
              <tr>
                <th>Medicine</th>
                {columns.map((c, i) => visible(i) && <th key={c}>{c}</th>)}
                {site.can_adjust && <th>Actions</th>}
              </tr>
            </thead>
            <tbody>
              {data.data?.slice(0, 15).map((row) => (
                <tr className="stock-row" key={row.product_id}>
                  <th scope="row">
                    <label>
                      {site.can_adjust && (
                        <input
                          type="checkbox"
                          aria-label={'Select ' + row.generic_name}
                          disabled={
                            !row.last_confirmed_at ||
                            row.status === 'UNCONFIRMED'
                          }
                          checked={!!selected[row.product_id]}
                          onChange={(e) => {
                            const next = { ...selected }
                            if (e.target.checked) next[row.product_id] = row
                            else delete next[row.product_id]
                            choose(next)
                          }}
                        />
                      )}{' '}
                      <strong>{row.generic_name}</strong>
                    </label>
                    <small>
                      {row.strength} · {row.dosage_form}
                    </small>
                  </th>
                  {[
                    row.brand_name ?? '—',
                    row.classification ?? '—',
                    row.packages.map((p) => p.barcode).join(', ') || '—',
                    <div>
                      <AvailabilityBadge
                        status={statuses[row.effective_status as Status]}
                      />
                      {row.stale && (
                        <small>Stale · verify before confirming</small>
                      )}
                    </div>,
                    row.tracking_enabled
                      ? String(row.quantity) + ' ' + (row.unit ?? 'units')
                      : 'Manual',
                    row.low_stock_threshold,
                    row.nearest ?? '—',
                    stamp(row.last_confirmed_at),
                    row.frequency,
                  ].map(
                    (v, i) =>
                      visible(i) && (
                        <td key={i} data-label={columns[i]}>
                          {v}
                        </td>
                      ),
                  )}
                  {site.can_adjust && (
                    <td>
                      <div className="row-actions">
                        {row.tracking_enabled && (
                          <button
                            className="commit"
                            onClick={() => setAdjust([row])}
                          >
                            Adjust
                          </button>
                        )}
                        <button onClick={() => setEdit(row)}>
                          {row.batched ? 'Threshold' : 'Update'}
                        </button>
                        <button
                          disabled={!row.last_confirmed_at || write.isPending}
                          onClick={() =>
                            write.mutate(
                              {
                                path:
                                  root +
                                  '/reports/' +
                                  row.product_id +
                                  '/reconfirm',
                                method: 'POST',
                                body: { expected_version: row.version },
                              },
                              { onSuccess: feedback },
                            )
                          }
                        >
                          Reconfirm
                        </button>
                        {site.role === 'manager' && (
                          <button onClick={() => configure(row)}>
                            Packaging
                          </button>
                        )}
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data.data?.length === 0 && <p>No matching inventory records.</p>}
      <div className="ws-tools">
        <button
          disabled={!page}
          onClick={() => {
            choose({})
            setPage(page - 1)
          }}
        >
          Previous
        </button>
        Page {page + 1}
        <button
          disabled={(data.data?.length ?? 0) <= 15}
          onClick={() => {
            choose({})
            setPage(page + 1)
          }}
        >
          Next
        </button>
      </div>
      <Dialog
        open={add}
        title="Add approved product"
        onClose={() => setAdd(false)}
      >
        <label>
          Find catalog product
          <input
            value={termInput}
            maxLength={100}
            onChange={(e) => setTerm(e.target.value)}
          />
        </label>
        {termInput.length < 2
          ? 'Enter at least two characters.'
          : catalog.isLoading
            ? 'Searching…'
            : catalog.error
              ? catalog.error.message
              : !catalog.data?.length
                ? 'No matching unlisted products.'
                : catalog.data.map((p) => (
                    <button
                      key={p.product_id}
                      onClick={() => {
                        setAdd(false)
                        setEdit(p)
                      }}
                    >
                      {p.generic_name} · {p.strength} · {p.dosage_form}
                    </button>
                  ))}
      </Dialog>
      {edit && (
        <Editor
          key={edit.product_id}
          root={root}
          item={edit}
          close={() => setEdit(null)}
          saved={feedback}
        />
      )}
    </>
  )
}
function Editor({
  root,
  item,
  close,
  saved,
}: {
  root: string
  item: Product | Stock
  close: () => void
  saved: () => void
}) {
  const policy = usePrivate<{ threshold: number }>('workspace/notices')
  const row = 'version' in item ? item : null,
    [tracking, track] = useState(row?.tracking_enabled ?? false),
    write = useWrite()
  return (
    <Dialog open title={'Update ' + item.generic_name} onClose={close}>
      <form
        className="ws-form"
        onSubmit={(e) => {
          e.preventDefault()
          const d = new FormData(e.currentTarget)
          write.mutate(
            {
              path:
                root +
                '/reports/' +
                item.product_id +
                (row?.batched ? '/threshold' : ''),
              method: row?.batched ? 'PATCH' : 'PUT',
              body: row?.batched
                ? {
                    expected_version: row.version,
                    low_stock_threshold: Number(d.get('threshold')),
                  }
                : {
                    expected_version: row?.version ?? 0,
                    tracking_enabled: tracking,
                    low_stock_threshold: Number(d.get('threshold')),
                    ...(tracking
                      ? { quantity: Number(d.get('qty')) }
                      : { status: d.get('status') }),
                  },
            },
            {
              onSuccess: () => {
                saved()
                close()
              },
            },
          )
        }}
      >
        <p>
          {item.strength} · {item.dosage_form}
        </p>
        {!row?.batched && (
          <>
            <label>
              <input
                type="checkbox"
                checked={tracking}
                onChange={(e) => track(e.target.checked)}
              />{' '}
              Track quantity
            </label>
            {tracking ? (
              <label>
                Internal quantity
                <input
                  name="qty"
                  type="number"
                  min="0"
                  max="2147483647"
                  required
                  defaultValue={row?.quantity ?? ''}
                />
              </label>
            ) : (
              <label>
                Reported status
                <select
                  name="status"
                  defaultValue={row?.status ?? 'UNCONFIRMED'}
                >
                  {states.map((s) => (
                    <option value={s} key={s}>
                      {readable(s)}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </>
        )}
        <label>
          Low-stock threshold
          <input
            name="threshold"
            type="number"
            min="0"
            max="2147483647"
            required
            defaultValue={
              row?.low_stock_threshold ?? policy.data?.threshold ?? 0
            }
          />
        </label>
        {!row?.batched && <p>Saving records a new stock observation.</p>}
        {write.error && (
          <p role="alert">{write.error.message} Close and reopen to reload.</p>
        )}
        <button disabled={write.isPending}>Save stock report</button>
      </form>
    </Dialog>
  )
}

import { useState } from 'react'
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
export function Inventory({ root }: { root: string }) {
  const [q, search] = useState(''),
    [filter, setFilter] = useState(''),
    [page, setPage] = useState(0),
    [selected, choose] = useState<Record<string, number>>({}),
    [edit, setEdit] = useState<Product | Stock | null>(null),
    [add, setAdd] = useState(false),
    [term, setTerm] = useState(''),
    [message, notify] = useState('')
  const write = useWrite(),
    params = new URLSearchParams({ q, offset: String(page * 15), limit: '16' })
  if (filter === 'stale') params.set('stale', 'true')
  else if (filter) params.set('status', filter)
  const data = usePrivate<Stock[]>(root + '/reports?' + params),
    catalog = usePrivate<Product[]>(
      root + '/catalog?q=' + encodeURIComponent(term),
      add && term.trim().length >= 2,
    )
  function reset() {
    choose({})
    setPage(0)
  }
  function feedback() {
    notify('Inventory saved.')
    choose({})
  }
  const products = Object.entries(selected).map(
    ([product_id, expected_version]) => ({ product_id, expected_version }),
  )
  return (
    <>
      <div className="ws-tools">
        <label>
          Search inventory
          <input
            type="search"
            maxLength={100}
            value={q}
            onChange={(e) => {
              search(e.target.value)
              reset()
            }}
          />
        </label>
        <label>
          Filter
          <select
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value)
              reset()
            }}
          >
            <option value="">All products</option>
            {[...states, 'stale'].map((s) => (
              <option key={s} value={s}>
                {readable(s)}
              </option>
            ))}
          </select>
        </label>
        <button
          onClick={() => {
            setAdd(true)
            setTerm('')
          }}
        >
          Add product
        </button>
        <button
          disabled={!products.length || write.isPending}
          onClick={() => {
            if (
              confirm(
                'Reconfirm the previously reported stock for ' +
                  products.length +
                  ' selected products?',
              )
            )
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
          Reconfirm selected ({products.length})
        </button>
      </div>
      {write.error && <p role="alert">{write.error.message}</p>}
      <p role="status">{message}</p>
      {data.isLoading && <p>Loading inventory…</p>}
      {data.error ? (
        <p role="alert">
          {data.error.message}{' '}
          <button onClick={() => data.refetch()}>Retry</button>
        </p>
      ) : (
        <div className="stock-grid">
          {data.data?.slice(0, 15).map((row) => (
            <article className="stock-row" key={row.product_id}>
              <div>
                <label>
                  <input
                    type="checkbox"
                    aria-label={'Select ' + row.generic_name}
                    disabled={
                      !row.last_confirmed_at || row.status === 'UNCONFIRMED'
                    }
                    checked={selected[row.product_id] !== undefined}
                    onChange={(e) => {
                      const next = { ...selected }
                      if (e.target.checked) next[row.product_id] = row.version
                      else delete next[row.product_id]
                      choose(next)
                    }}
                  />{' '}
                  <strong>{row.generic_name}</strong>
                </label>
                <small>
                  {row.strength} · {row.dosage_form}
                </small>
              </div>
              <div>
                <AvailabilityBadge
                  status={statuses[row.effective_status as Status]}
                />
                {row.stale && <small>Stale · verify before reconfirming</small>}
              </div>
              <div>
                Quantity {row.quantity ?? '—'}
                <small>Low threshold {row.low_stock_threshold}</small>
              </div>
              <div>
                <small>Last confirmed</small>
                {stamp(row.last_confirmed_at)}
              </div>
              <div>
                <button onClick={() => setEdit(row)}>Update</button>{' '}
                <button
                  disabled={!row.last_confirmed_at || write.isPending}
                  onClick={() =>
                    write.mutate(
                      {
                        path:
                          root + '/reports/' + row.product_id + '/reconfirm',
                        method: 'POST',
                        body: { expected_version: row.version },
                      },
                      { onSuccess: feedback },
                    )
                  }
                >
                  Reconfirm
                </button>
              </div>
            </article>
          ))}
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
            value={term}
            maxLength={100}
            onChange={(e) => setTerm(e.target.value)}
          />
        </label>
        {term.length < 2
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
              path: root + '/reports/' + item.product_id,
              method: 'PUT',
              body: {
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
            <select name="status" defaultValue={row?.status ?? 'UNCONFIRMED'}>
              {states.map((s) => (
                <option value={s} key={s}>
                  {readable(s)}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          Low-stock threshold
          <input
            name="threshold"
            type="number"
            min="0"
            max="2147483647"
            required
            defaultValue={row?.low_stock_threshold ?? 0}
          />
        </label>
        <p>Saving records a new stock observation.</p>
        {write.error && (
          <p role="alert">{write.error.message} Close and reopen to reload.</p>
        )}
        <button disabled={write.isPending}>Save stock report</button>
      </form>
    </Dialog>
  )
}

import { lotData, title, useDebounce } from './utils'
import { useState } from 'react'
import { Dialog } from '@/components/ui/foundation'
import {
  usePrivate,
  useWrite,
  readable,
  type Stock,
  type Site,
  type Product,
} from './api'

export type Context = { root: string; site: Site }
export type Batch = Product & {
  id: string
  version: number
  lot: string
  remaining: number
  received: number
  unit: string | null
  expiry: string
  days_left: number
  status: string
  state: string
  received_on: string
  supplier: string | null
  manufactured: string | null
}
export type Supplier = {
  id: string
  name: string
  contact: string
  lead_days: number
  active: boolean
  products: { name: string; id: string }[]
}
export function Exports({ path }: { path: string }) {
  return (
    <span className="exports">
      <span>Export</span>
      {['CSV', 'XLSX'].map((f) => (
        <a
          key={f}
          download
          href={
            '/api/v1/' +
            path +
            (path.includes('?') ? '&' : '?') +
            'format=' +
            f.toLowerCase()
          }
        >
          {f}
        </a>
      ))}
      <button type="button" onClick={() => window.print()}>
        Print
      </button>
    </span>
  )
}
export function Paging({
  page,
  set,
  next,
}: {
  page: number
  set: (n: number) => void
  next: boolean
}) {
  return (
    <div className="ws-tools pager">
      <button type="button" disabled={!page} onClick={() => set(page - 1)}>
        Previous
      </button>
      Page {page + 1}
      <button type="button" disabled={!next} onClick={() => set(page + 1)}>
        Next
      </button>
    </div>
  )
}
export function ProductPicker({
  root,
  onPick,
  allowed,
}: {
  root: string
  onPick: (p: Stock) => void
  allowed?: string[] | undefined
}) {
  const [q, set] = useState(''),
    term = useDebounce(q)
  const result = usePrivate<Stock[]>(
    root +
      '/reports?mode=tracked&sort=name&limit=100&q=' +
      encodeURIComponent(term),
  )
  const matches = result.data?.filter(
    (p) => !allowed || allowed.includes(p.product_id),
  )
  return (
    <div className="picker">
      <label>
        Find tracked product
        <input
          type="search"
          value={q}
          maxLength={100}
          placeholder="Name, form or barcode"
          onChange={(e) => set(e.target.value)}
        />
      </label>
      {result.error ? (
        <p role="alert">{result.error.message}</p>
      ) : !matches ? (
        'Searching…'
      ) : matches.length === 0 ? (
        'No matches. Enable quantity tracking in Inventory and check supplier links.'
      ) : (
        matches.slice(0, 10).map((p) => (
          <button key={p.product_id} type="button" onClick={() => onPick(p)}>
            {title(p)} · {p.quantity} {p.unit ?? 'units'}
          </button>
        ))
      )}
    </div>
  )
}
export function LotFields({
  site,
  root,
  supplier = false,
}: Context & { supplier?: boolean }) {
  const suppliers = usePrivate<Supplier[]>(root + '/stock/suppliers', !supplier)
  return (
    <fieldset className="field-pair">
      <legend>Batch details</legend>
      <label>
        Lot number
        <input name="lot" maxLength={80} required />
      </label>
      <label>
        Expiration
        <input type="date" name="expiry" required />
      </label>
      <label>
        Manufactured (optional)
        <input type="date" name="manufactured" />
      </label>
      <label>
        Date received
        <input type="date" name="received_on" required />
      </label>
      {!supplier && (
        <label>
          Supplier
          <select name="supplier_id">
            <option value="">Unspecified</option>
            {suppliers.data
              ?.filter((s) => s.active)
              .map((s) => (
                <option value={s.id} key={s.id}>
                  {s.name}
                </option>
              ))}
          </select>
        </label>
      )}
      {site.role === 'manager' && (
        <label>
          Verified PHP per unit (optional)
          <input type="number" name="cost" min={0} step=".01" />
        </label>
      )}
    </fieldset>
  )
}
export function LotPicker({
  root,
  product,
  auto = false,
}: {
  root: string
  product: string
  auto?: boolean
}) {
  const [page, set] = useState(0)
  const lots = usePrivate<Batch[]>(
    root +
      '/stock/reports/batches?product=' +
      product +
      '&limit=51&offset=' +
      page * 50,
  )
  return (
    <>
      <label>
        Batch
        <select name="batch_id" required={!auto} key={page}>
          <option value="">
            {auto ? 'Automatic · earliest eligible expiry' : 'Choose a lot'}
          </option>
          {lots.data?.slice(0, 50).map((l) => (
            <option key={l.id} value={l.id}>
              {l.lot} · {l.status} · {l.remaining} left · {l.expiry}
            </option>
          ))}
        </select>
      </label>
      {lots.error && <p role="alert">{lots.error.message}</p>}
      {(page > 0 || lots.data?.length === 51) && (
        <Paging page={page} set={set} next={lots.data?.length === 51} />
      )}
    </>
  )
}
type Popup = Context & { close: () => void }
export function Setup({ root, item, close }: Popup & { item: Stock }) {
  const write = useWrite(),
    [code, set] = useState('')
  return (
    <Dialog open title="Units & packaging" onClose={close}>
      <form
        className="ws-form"
        onSubmit={(e) => {
          e.preventDefault()
          const f = new FormData(e.currentTarget)
          write.mutate(
            {
              path: root + '/stock/settings',
              method: 'POST',
              body: {
                product_id: item.product_id,
                expected_version: item.version,
                unit: f.get('unit'),
                safety_stock: Number(f.get('safety')),
                barcode: code || null,
                ...(code
                  ? {
                      factor: Number(f.get('factor')),
                      packaging: f.get('packaging'),
                    }
                  : {}),
              },
            },
            { onSuccess: close },
          )
        }}
      >
        <strong>{title(item)}</strong>
        <label>
          Base unit (fixed after saving)
          <input
            name="unit"
            defaultValue={item.unit ?? ''}
            readOnly={!!item.unit}
            required
            maxLength={32}
            placeholder="e.g. tablet"
          />
        </label>
        <label>
          Safety stock
          <input
            type="number"
            min={0}
            required
            name="safety"
            defaultValue={item.safety_stock}
          />
        </label>
        {item.packages.map((p) => (
          <small key={p.barcode}>
            {p.barcode} · {p.packaging} × {p.factor}
          </small>
        ))}
        <label>
          New barcode (optional)
          <input
            value={code}
            maxLength={80}
            onChange={(e) => set(e.target.value)}
          />
        </label>
        {code && (
          <>
            <label>
              Packaging
              <input required name="packaging" maxLength={60} />
            </label>
            <label>
              Base units per package
              <input name="factor" min={1} type="number" required />
            </label>
          </>
        )}
        {write.error && <p role="alert">{write.error.message}</p>}
        <button disabled={write.isPending}>Save settings</button>
      </form>
    </Dialog>
  )
}
export function Adjust({
  root,
  site,
  items,
  close,
  initial = 'add',
}: Popup & { items: Stock[]; initial?: string }) {
  const row = items[0]!,
    single = items.length === 1,
    write = useWrite(),
    [kind, setKind] = useState(initial),
    [amount, set] = useState(
      initial === 'opening' ? String(row.quantity ?? 0) : '1',
    ),
    [newLot, create] = useState(initial === 'opening' || initial === 'delivery')
  const batch =
    single && (kind === 'opening' || (kind === 'delivery' && newLot))
  const options = [
    'add',
    'deduct',
    'delivery',
    'outgoing',
    'damaged',
    'expired',
    'return',
    'correction',
    ...(site.role === 'manager' && single && !row.batched && row.quantity
      ? ['opening']
      : []),
  ]
  return (
    <Dialog
      open
      title={single ? 'Adjust stock' : 'Adjust selected products'}
      onClose={close}
    >
      <form
        className="ws-form"
        onSubmit={(e) => {
          e.preventDefault()
          const f = new FormData(e.currentTarget)
          if (
            !single &&
            !confirm('Apply this change to all ' + items.length + ' products?')
          )
            return
          write.mutate(
            {
              path: root + '/stock/adjust',
              method: 'POST',
              body: {
                items: items.map((p) => ({
                  product_id: p.product_id,
                  expected_version: p.version,
                  kind,
                  amount: Number(amount),
                  decrease: f.get('direction') === 'minus',
                  reason: f.get('reason') || readable(kind),
                  reference: f.get('reference') || null,
                  batch_id: f.get('batch_id') || null,
                  batch: lotData(f),
                })),
              },
            },
            { onSuccess: close },
          )
        }}
      >
        {items.map((p) => (
          <div key={p.product_id}>
            <strong>{title(p)}</strong>
            <small>
              {p.quantity} {p.unit ?? 'units'} usable
            </small>
          </div>
        ))}
        <div className="steps">
          {[1, 5, 10, -1, -5, -10].map((n) => (
            <button
              type="button"
              key={n}
              onClick={() => {
                setKind(n > 0 ? 'add' : 'deduct')
                set(String(Math.abs(n)))
              }}
            >
              {n > 0 ? '+' : ''}
              {n}
            </button>
          ))}
        </div>
        <label>
          Movement
          <select
            value={kind}
            onChange={(e) => {
              setKind(e.target.value)
              create(row.batched)
            }}
          >
            {options.map((k) => (
              <option key={k} value={k}>
                {k === 'opening'
                  ? 'Assign existing count to first lot'
                  : readable(k)}
              </option>
            ))}
          </select>
        </label>
        {['return', 'correction'].includes(kind) && (
          <label>
            Direction
            <select name="direction">
              <option value="plus">Increase</option>
              <option value="minus">Decrease</option>
            </select>
          </label>
        )}
        <label>
          Amount ({single ? (row.unit ?? 'units') : 'base units per product'})
          <input
            type="number"
            min={1}
            required
            value={amount}
            onChange={(e) => set(e.target.value)}
          />
        </label>
        {single && kind === 'delivery' && (
          <label>
            <input
              type="checkbox"
              checked={newLot}
              onChange={(e) => create(e.target.checked)}
            />{' '}
            Receive new batch
          </label>
        )}
        {batch ? (
          <LotFields site={site} root={root} />
        ) : single && row.batched ? (
          <LotPicker
            root={root}
            product={row.product_id}
            auto={['deduct', 'outgoing'].includes(kind)}
          />
        ) : null}
        <label>
          Reason
          <input
            name="reason"
            maxLength={200}
            required={[
              'correction',
              'damaged',
              'expired',
              'return',
              'opening',
            ].includes(kind)}
            placeholder={readable(kind)}
          />
        </label>
        <label>
          Reference (optional)
          <input name="reference" maxLength={80} />
        </label>
        {write.error && <p role="alert">{write.error.message}</p>}
        <small>
          Check the resulting count. Confirming a change in usable stock also
          confirms its availability.
        </small>
        <button className="commit" disabled={write.isPending}>
          Confirm {readable(kind)} · {amount}{' '}
          {single ? (row.unit ?? 'units') : 'each'}
        </button>
      </form>
    </Dialog>
  )
}

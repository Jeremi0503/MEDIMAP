import { title, lotData } from './utils'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { Dialog } from '@/components/ui/foundation'
import { stamp, usePrivate, useWrite, type Stock, type Product } from './api'
import {
  ProductPicker,
  LotFields,
  LotPicker,
  Exports,
  Paging,
  type Context,
  type Supplier,
} from './tools'
import { Capture } from './scanner'

export function Suppliers({ root, site }: Context) {
  const path = root + '/stock/suppliers',
    query = usePrivate<Supplier[]>(path),
    write = useWrite(),
    [editing, edit] = useState<Supplier | null | undefined>(),
    [products, select] = useState<Stock[]>([])
  function open(s: Supplier | null) {
    edit(s)
    select([])
  }
  return (
    <>
      {site.role === 'manager' && (
        <button className="commit" onClick={() => open(null)}>
          Add supplier
        </button>
      )}
      {editing !== undefined && (
        <Dialog
          open
          title={editing ? 'Edit supplier' : 'Supplier profile'}
          onClose={() => edit(undefined)}
        >
          <form
            className="ws-form"
            onSubmit={(e) => {
              e.preventDefault()
              const f = new FormData(e.currentTarget)
              write.mutate(
                {
                  method: 'POST',
                  path,
                  body: {
                    id: editing?.id,
                    name: f.get('name'),
                    contact: f.get('contact'),
                    active: f.has('active'),
                    lead_days: Number(f.get('lead')),
                    products: products.map((p) => p.product_id),
                  },
                },
                { onSuccess: () => edit(undefined) },
              )
            }}
          >
            <label>
              Supplier name
              <input
                name="name"
                defaultValue={editing?.name}
                required
                maxLength={80}
              />
            </label>
            <label>
              Contact information
              <input
                name="contact"
                defaultValue={editing?.contact}
                required
                maxLength={200}
              />
            </label>
            <label>
              Delivery lead time (days)
              <input
                name="lead"
                type="number"
                min={0}
                max={365}
                defaultValue={editing?.lead_days}
                required
              />
            </label>
            <label>
              <input
                name="active"
                type="checkbox"
                defaultChecked={editing?.active ?? true}
              />{' '}
              Active
            </label>
            <small>
              Add supplied products ·{' '}
              {editing?.products.map((p) => p.name).join(', ')}
            </small>
            <ProductPicker
              root={root}
              onPick={(p) => {
                if (!products.some((i) => i.product_id === p.product_id))
                  select([...products, p])
              }}
            />
            {products.map((p) => (
              <button
                type="button"
                key={p.product_id}
                onClick={() => select(products.filter((i) => i !== p))}
              >
                Remove {title(p)}
              </button>
            ))}
            {write.error && <p role="alert">{write.error.message}</p>}
            <button className="commit" disabled={write.isPending}>
              Save supplier
            </button>
          </form>
        </Dialog>
      )}
      {query.error ? (
        <p role="alert">{query.error.message}</p>
      ) : !query.data ? (
        <p>Loading suppliers…</p>
      ) : !query.data.length ? (
        <p className="surface">
          No suppliers yet. Managers can link products with quantity tracking.
        </p>
      ) : (
        query.data.map((s) => (
          <article className="stock-row" key={s.id}>
            <div>
              <strong>{s.name}</strong>
              <small>
                {s.contact} · {s.lead_days} lead days ·{' '}
                {s.active ? 'Active' : 'Inactive'}
              </small>
              <small>
                {s.products.map((p) => p.name).join(', ') ||
                  'No products linked'}
              </small>
            </div>
            <Link to={'/pharmacy/orders?supplier=' + s.id}>
              Purchase history
            </Link>
            {site.role === 'manager' && (
              <button onClick={() => open(s)}>Edit supplier</button>
            )}
          </article>
        ))
      )}
    </>
  )
}
type Kind = 'order' | 'transfer' | 'count'
type Line = Product & {
  id: string
  lot: string | null
  unit: string | null
  requested: number
  received: number
  snapshot: number
}
type Document = {
  id: string
  state: string
  created_at: string
  origin: string
  target: string
  destination: string
  branch_id: string
  supplier: string
  expected: string
  note: string
  items: Line[] | null
  events: { at: string; by: string; action: string }[]
}
type Item = {
  product_id: string
  expected_version: number
  quantity: number
  batch_id?: FormDataEntryValue | null
}
function Entry({
  root,
  kind,
  allowed,
  add,
  defaultQty,
  selected,
}: {
  root: string
  kind: Kind
  allowed?: string[] | undefined
  add: (item: Item, name: string) => void
  defaultQty?: string | null
  selected?: string | null
}) {
  const [p, choose] = useState<Stock | null>(null),
    [message, say] = useState('')
  return (
    <section className="entry">
      {kind === 'count' && (
        <Capture
          root={root}
          onScan={(item) => {
            if (item.product.tracking_enabled) {
              choose(item.product)
              say('Enter the physical count in base units.')
            } else say('Enable tracking in Inventory first.')
          }}
        />
      )}
      {selected && <p>Suggested order · confirm the product and amount.</p>}
      {!p ? (
        <ProductPicker
          root={root}
          allowed={selected ? [selected] : allowed}
          onPick={choose}
        />
      ) : (
        <form
          className="ws-form"
          key={p.product_id}
          onSubmit={(e) => {
            e.preventDefault()
            const f = new FormData(e.currentTarget)
            add(
              {
                product_id: p.product_id,
                expected_version: p.version,
                quantity: Number(f.get('qty')),
                batch_id: f.get('batch_id'),
              },
              title(p) + ' · ' + (p.unit ?? 'units'),
            )
            choose(null)
          }}
        >
          <strong>
            {title(p)} · {p.quantity} {p.unit ?? 'units'} usable
          </strong>
          {p.batched && kind !== 'order' && (
            <LotPicker root={root} product={p.product_id} />
          )}
          <label>
            {kind === 'count' ? 'Physical count' : 'Requested quantity'} (
            {p.unit ?? 'units'})
            <input
              type="number"
              name="qty"
              required
              min={kind === 'count' ? 0 : 1}
              defaultValue={defaultQty ?? ''}
            />
          </label>
          <div className="steps">
            <button>Add line</button>
            <button type="button" onClick={() => choose(null)}>
              Change product
            </button>
          </div>
        </form>
      )}
      {message && <p role="status">{message}</p>}
    </section>
  )
}

export function Documents({ root, site, kind }: Context & { kind: Kind }) {
  const [params] = useSearchParams(),
    order = kind === 'order',
    count = kind === 'count',
    transfer = kind === 'transfer',
    supplier = params.get('supplier') ?? '',
    selected = params.get('product'),
    [pending, filter] = useState(params.has('pending')),
    [page, set] = useState(0),
    path = root + '/stock/documents',
    query = usePrivate<Document[]>(
      path +
        '?kind=' +
        kind +
        '&pending=' +
        pending +
        '&limit=11&offset=' +
        page * 10 +
        (order && supplier ? '&supplier_id=' + supplier : ''),
    ),
    suppliers = usePrivate<Supplier[]>(root + '/stock/suppliers', order),
    destinations = usePrivate<{ id: string; name: string }[]>(
      root + '/stock/destinations',
      transfer,
    ),
    [draft, show] = useState(!!selected),
    [sid, setSid] = useState(supplier),
    [destination, target] = useState(''),
    [expected, date] = useState(''),
    [items, lines] = useState<{ item: Item; name: string }[]>([]),
    [key, rekey] = useState(() => crypto.randomUUID()),
    [receipt, receive] = useState<{ doc: Document; line: Line } | null>(null),
    [batched, batch] = useState(false),
    write = useWrite(),
    manager = site.role === 'manager'
  function act(doc: Document, action: string, details: object = {}) {
    write.mutate(
      {
        method: 'POST',
        path: path + '/' + doc.id,
        body: { action, id: crypto.randomUUID(), ...details },
      },
      { onSuccess: () => receive(null) },
    )
  }
  function save() {
    write.mutate(
      {
        method: 'POST',
        path,
        body: {
          id: key,
          kind,
          supplier_id: order ? sid : null,
          expected: order ? expected : null,
          destination: transfer ? destination : null,
          items: items.map((i) => i.item),
        },
      },
      {
        onSuccess: () => {
          show(false)
          lines([])
          rekey(crypto.randomUUID())
          set(0)
        },
      },
    )
  }
  const name = count
    ? 'Stocktaking session'
    : order
      ? 'Purchase order'
      : 'Transfer request'
  const report = root + '/stock/reports/' + kind + 's'
  return (
    <>
      <div className="ws-tools">
        {site.can_adjust && (
          <button
            disabled={write.isPending}
            className="commit"
            onClick={() => (count ? save() : show(!draft))}
          >
            {count
              ? 'Start stocktaking'
              : draft
                ? 'Close draft'
                : 'New ' + name.toLowerCase()}
          </button>
        )}
        <label>
          <input
            type="checkbox"
            checked={pending}
            onChange={(e) => {
              filter(e.target.checked)
              set(0)
            }}
          />{' '}
          Open only
        </label>
        {supplier && <Link to="/pharmacy/orders">All suppliers</Link>}
        <Exports path={report} />
      </div>
      <small>
        {order
          ? 'Orders stay internal. Only a confirmed delivery increases stock.'
          : transfer
            ? 'Send one product and lot per request. Dispatch subtracts stock. The receiving branch confirms the actual arrival.'
            : 'Count tracked products in base units. A manager must approve differences before balances change.'}
      </small>
      {draft && !count && (
        <section className="surface">
          <h2>{name}</h2>
          <div className="ws-tools">
            {order ? (
              <>
                <label>
                  Supplier
                  <select
                    value={sid}
                    onChange={(e) => {
                      setSid(e.target.value)
                      lines([])
                    }}
                  >
                    <option value="">Select supplier</option>
                    {suppliers.data
                      ?.filter((s) => s.active)
                      .map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                  </select>
                </label>
                <label>
                  Expected delivery
                  <input
                    type="date"
                    value={expected}
                    onChange={(e) => date(e.target.value)}
                  />
                </label>
                <Link to="/pharmacy/suppliers">Manage suppliers</Link>
              </>
            ) : (
              <label>
                Destination branch
                <select
                  value={destination}
                  onChange={(e) => target(e.target.value)}
                >
                  <option value="">Select branch</option>
                  {destinations.data?.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          {(order ? !!sid : !items.length) && (
            <Entry
              key={sid}
              kind={kind}
              root={root}
              allowed={
                order
                  ? (suppliers.data
                      ?.find((s) => s.id === sid)
                      ?.products.map((p) => p.id) ?? [])
                  : undefined
              }
              selected={selected}
              defaultQty={params.get('qty')}
              add={(item, name) =>
                lines([
                  ...items.filter((i) => i.item.product_id !== item.product_id),
                  { item, name },
                ])
              }
            />
          )}
          {items.map((i) => (
            <p key={i.name}>
              {i.name} × {i.item.quantity}{' '}
              <button onClick={() => lines(items.filter((l) => l !== i))}>
                Remove
              </button>
            </p>
          ))}
          <button
            className="commit"
            disabled={
              write.isPending ||
              !items.length ||
              (order ? !expected || !sid : !destination)
            }
            onClick={save}
          >
            {order ? 'Save draft' : 'Request transfer'}
          </button>
        </section>
      )}
      {write.error && !receipt && <p role="alert">{write.error.message}</p>}
      {query.error ? (
        <p role="alert">{query.error.message}</p>
      ) : !query.data ? (
        <p>Loading history…</p>
      ) : !query.data.length ? (
        <p className="surface">No matching records.</p>
      ) : (
        query.data.slice(0, 10).map((d) => {
          const source = d.branch_id === site.id,
            canReceive =
              site.can_adjust &&
              (order
                ? ['approved', 'partial'].includes(d.state)
                : transfer && !source && d.state === 'transit')
          return (
            <article key={d.id} className="surface document">
              <header>
                <h2>
                  {d.supplier || d.origin}
                  {transfer ? ' → ' + d.target : ''}
                </h2>
                <strong>
                  {d.state === 'transit' ? 'In transit' : d.state}
                </strong>
              </header>
              <small>
                {name} · {d.id} · {stamp(d.created_at)}{' '}
                {d.expected && ' · Due ' + d.expected}
              </small>
              {d.items?.map((line) => (
                <div className="feed-line" key={line.id}>
                  <strong>
                    {title(line)} {line.lot}
                  </strong>
                  <span>
                    {count
                      ? 'System ' +
                        line.snapshot +
                        ' · Counted ' +
                        line.requested +
                        ' · Difference ' +
                        (line.requested - line.snapshot)
                      : line.received +
                        ' / ' +
                        line.requested +
                        ' received'}{' '}
                    {line.unit ?? 'units'}
                  </span>
                  {canReceive && line.received < line.requested && (
                    <button
                      onClick={() => {
                        batch(false)
                        receive({ doc: d, line })
                      }}
                    >
                      Receive
                    </button>
                  )}
                </div>
              ))}
              {count && d.state === 'draft' && site.can_adjust && (
                <details>
                  <summary>Add physical count</summary>
                  <Entry
                    kind={kind}
                    root={root}
                    add={(item) => act(d, 'count', { item })}
                  />
                </details>
              )}
              {d.note && <p>{d.note}</p>}
              <div className="ws-tools compact">
                {source && site.can_adjust && (
                  <>
                    {d.state === 'draft' && manager && (
                      <button
                        disabled={write.isPending || !d.items?.length}
                        className="commit"
                        onClick={() => {
                          if (
                            confirm(
                              count
                                ? 'Apply counted differences to inventory?'
                                : 'Approve this ' + kind + '?',
                            )
                          )
                            act(d, 'approve')
                        }}
                      >
                        Approve {count ? 'corrections' : kind}
                      </button>
                    )}
                    {d.state === 'approved' && transfer && (
                      <button
                        disabled={write.isPending}
                        onClick={() => {
                          if (confirm('Dispatch and deduct this stock?'))
                            act(d, 'dispatch')
                        }}
                      >
                        Dispatch
                      </button>
                    )}
                    {manager &&
                      ['draft', 'approved', 'partial'].includes(d.state) && (
                        <button
                          disabled={write.isPending}
                          onClick={() => {
                            const reason = prompt(
                              'Why cancel the remaining request?',
                            )
                            if (reason) act(d, 'cancel', { reason })
                          }}
                        >
                          Cancel
                        </button>
                      )}
                  </>
                )}
                <Exports path={report + '?doc=' + d.id} />
              </div>
              <details>
                <summary>Activity history</summary>
                {d.events.map((e) => (
                  <p key={e.at}>
                    {stamp(e.at)} · {e.action} · {e.by}
                  </p>
                ))}
              </details>
            </article>
          )
        })
      )}
      <Paging page={page} set={set} next={query.data?.length === 11} />
      {receipt && (
        <Dialog open title="Confirm receipt" onClose={() => receive(null)}>
          <form
            className="ws-form"
            onSubmit={(e) => {
              e.preventDefault()
              const f = new FormData(e.currentTarget)
              act(receipt.doc, 'receive', {
                line_id: receipt.line.id,
                expected_received: receipt.line.received,
                quantity: Number(f.get('qty')),
                reason: f.get('reason') || null,
                batch: lotData(f),
              })
            }}
          >
            <strong>{title(receipt.line)}</strong>
            <label>
              Actually received ({receipt.line.unit ?? 'units'})
              <input
                type="number"
                min={order ? 1 : 0}
                max={receipt.line.requested - receipt.line.received}
                name="qty"
                required
              />
            </label>
            {transfer && (
              <label>
                Reason if short
                <input maxLength={200} name="reason" />
              </label>
            )}
            {order && (
              <>
                <label>
                  <input
                    type="checkbox"
                    checked={batched}
                    onChange={(e) => batch(e.target.checked)}
                  />{' '}
                  Receive as a new lot
                </label>
                {batched && <LotFields root={root} site={site} supplier />}
              </>
            )}
            {write.error && <p role="alert">{write.error.message}</p>}
            <button className="commit" disabled={write.isPending}>
              Confirm received stock
            </button>
          </form>
        </Dialog>
      )}
    </>
  )
}

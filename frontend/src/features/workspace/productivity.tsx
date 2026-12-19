import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { usePrivate, stamp } from './api'
const metrics = {
  fresh_percent: 'Fresh confirmations',
  in_stock: 'In stock',
  low_stock: 'Low stock',
  out_of_stock: 'Out of stock',
  unconfirmed: 'Unconfirmed',
  updates_week: 'Inventory changes · last 7 days',
  active_branches: 'Active branches',
  unresolved_reports: 'Unresolved accuracy reports',
} as const
export function Analytics({ path }: { path: string }) {
  const data = usePrivate<Record<string, number | null>>(path)
  return (
    <section>
      <h2>Operational reporting</h2>
      {data.error ? (
        <p role="alert">{data.error.message}</p>
      ) : !data.data ? (
        <p>Loading metrics…</p>
      ) : (
        <dl className="ws-metrics">
          {Object.entries(metrics).map(([key, label]) => (
            <div key={key}>
              <dt>{label}</dt>
              <dd>
                {data.data[key] ?? '—'}
                {key === 'fresh_percent' && data.data[key] != null ? '%' : ''}
              </dd>
            </div>
          ))}
        </dl>
      )}
      <small>
        Freshness is unavailable for empty inventories. Search interest is
        unavailable because customer searches are not collected.
      </small>
    </section>
  )
}
type Row = {
  row: number
  product_id: string
  name: string
  strength: string
  form: string
  action: string
  status: string
  quantity: number | null
  threshold: number
}
type Preview = {
  id: string | null
  rows: Row[]
  errors: { row: number; message: string }[]
}
type Receipt = {
  id: string
  rows: number
  created: number
  updated: number
  created_at: string
  applied_at: string | null
}
async function upload<T>(path: string, file: File): Promise<T> {
  const csrf =
    document.cookie
      .split('; ')
      .find((s) => s.startsWith('medicinemap_csrf='))
      ?.slice('medicinemap_csrf='.length) ?? ''
  const r = await fetch('/api/v1/' + path, {
    method: 'POST',
    headers: {
      'Content-Type': file.name.toLowerCase().endsWith('.xlsx')
        ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        : 'text/csv',
      'X-CSRF-Token': csrf,
    },
    body: file,
  })
  if (!r.ok) {
    const err = await r.json().catch(() => null)
    throw new Error(
      typeof err?.detail === 'string'
        ? err.detail
        : 'Upload failed. Check your access and try again.',
    )
  }
  return r.json() as Promise<T>
}
export function Imports({ root }: { root: string }) {
  const [file, setFile] = useState<File | null>(null),
    [preview, setPreview] = useState<Preview | null>(null),
    [busy, setBusy] = useState(false),
    [message, notify] = useState(''),
    [page, setPage] = useState(0),
    [q, search] = useState('')
  const cache = useQueryClient(),
    url = root + '/imports',
    history = usePrivate<Receipt[]>(url + '?limit=11&offset=' + page * 10),
    products = usePrivate<
      { id: string; name: string; strength: string; form: string }[]
    >(url + '/products?q=' + encodeURIComponent(q), q.trim().length >= 2)
  async function read() {
    if (!file) return
    setBusy(true)
    setPreview(null)
    notify('')
    try {
      setPreview(await upload<Preview>(url + '/preview', file))
      await cache.invalidateQueries({ queryKey: ['workspace'] })
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Preview failed.')
    } finally {
      setBusy(false)
    }
  }
  async function apply() {
    if (
      !file ||
      !preview?.id ||
      !confirm(
        'Apply all ' +
          preview.rows.length +
          ' stock observations to this branch?',
      )
    )
      return
    setBusy(true)
    try {
      const r = await upload<{ created: number; updated: number }>(
        url + '/' + preview.id + '/confirm',
        file,
      )
      notify(
        'Import complete · ' +
          r.created +
          ' created, ' +
          r.updated +
          ' updated.',
      )
      setPreview(null)
      await cache.invalidateQueries({ queryKey: ['workspace'] })
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Confirmation failed.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="surface">
      <h2>Import branch inventory</h2>
      <a href={'/api/v1/' + url + '/template'} download>
        Download CSV template
      </a>
      <p>
        UTF-8 CSV or single-sheet XLSX · 256 KiB maximum · up to 500 products.
        Each row is a new stock observation.
      </p>
      <details>
        <summary>Find an approved product ID</summary>
        <label>
          Product name
          <input
            value={q}
            onChange={(e) => search(e.target.value)}
            maxLength={100}
          />
        </label>
        {products.error && <p>{products.error.message}</p>}
        {products.data?.map((p) => (
          <p key={p.id}>
            {p.name} · {p.strength} · {p.form} <code>{p.id}</code>
          </p>
        ))}
      </details>
      <label>
        Inventory CSV or Excel (.xlsx)
        <input
          type="file"
          accept=".csv,.xlsx,text/csv"
          disabled={busy}
          onChange={(e) => {
            const f = e.target.files?.[0]
            setFile(f && f.size <= 262144 ? f : null)
            setPreview(null)
            notify(f && f.size > 262144 ? 'Maximum file size is 256 KiB.' : '')
          }}
        />
      </label>
      <button disabled={!file || busy} onClick={read}>
        Preview import
      </button>
      {busy && <p role="status">Processing…</p>}
      {preview && (
        <>
          <h3>Preview</h3>
          {preview.errors.map((e) => (
            <p role="alert" key={e.row}>
              Row {e.row}: {e.message}
            </p>
          ))}
          <div style={{ maxHeight: 320, overflow: 'auto' }}>
            {preview.rows.map((r) => (
              <p key={r.row}>
                Row {r.row} · {r.action} · {r.name} {r.strength} {r.form} ·{' '}
                {r.status} · Quantity {r.quantity ?? '—'} · Threshold{' '}
                {r.threshold}
              </p>
            ))}
          </div>
          <button disabled={busy || !preview.id} onClick={apply}>
            Confirm inventory import
          </button>
        </>
      )}
      <p role="status">{message}</p>
      <h3>Import history</h3>
      {history.error ? (
        <p>{history.error.message}</p>
      ) : !history.data ? (
        <p>Loading history…</p>
      ) : !history.data.length ? (
        <p>No imports.</p>
      ) : (
        history.data.slice(0, 10).map((h) => (
          <p key={h.id}>
            {stamp(h.applied_at ?? h.created_at)} ·{' '}
            {h.applied_at ? 'Applied' : 'Preview only'} · {h.created} creations,{' '}
            {h.updated} updates
          </p>
        ))
      )}
      {(page > 0 || (history.data?.length ?? 0) > 10) && (
        <div>
          <button disabled={!page} onClick={() => setPage(page - 1)}>
            Previous imports
          </button>
          <button
            disabled={(history.data?.length ?? 0) <= 10}
            onClick={() => setPage(page + 1)}
          >
            Next imports
          </button>
        </div>
      )}
    </section>
  )
}

import { useState, type ReactNode } from 'react'
import { usePrivate, useWrite } from '@/features/workspace/api'
export function Listing<T extends { id: string }>({
  url,
  render,
  size = 15,
}: {
  url: string
  render: (item: T) => ReactNode
  size?: number
}) {
  return <Paged key={url} url={url} render={render} size={size} />
}
function Paged<T extends { id: string }>({
  url,
  render,
  size,
}: {
  url: string
  render: (item: T) => ReactNode
  size: number
}) {
  const [page, set] = useState(1),
    data = usePrivate<{ items: T[]; has_more: boolean }>(
      url +
        (url.includes('?') ? '&' : '?') +
        'page=' +
        page +
        '&page_size=' +
        size,
    )
  if (data.error)
    return (
      <p role="alert">
        {data.error.message}{' '}
        <button onClick={() => data.refetch()}>Retry</button>
      </p>
    )
  if (!data.data) return <p role="status">Loading records…</p>
  return (
    <>
      {data.data.items.map((item) => (
        <article className="surface" key={item.id}>
          {render(item)}
        </article>
      ))}
      {!data.data.items.length && <p>No matching records.</p>}
      {(page > 1 || data.data.has_more) && (
        <div className="ws-tools">
          <button disabled={page === 1} onClick={() => set(page - 1)}>
            Previous
          </button>{' '}
          Page {page}{' '}
          <button disabled={!data.data.has_more} onClick={() => set(page + 1)}>
            Next
          </button>
        </div>
      )}
    </>
  )
}
export function Action({
  label,
  path,
  method = 'PATCH',
  body,
  children,
  done,
}: {
  label: string
  path: string
  method?: string
  body: (f: FormData) => unknown
  children?: ReactNode
  done?: () => void
}) {
  const write = useWrite()
  return (
    <form
      className="ws-form"
      onSubmit={(e) => {
        e.preventDefault()
        if (!window.confirm(label + '?')) return
        write.mutate(
          { path, method, body: body(new FormData(e.currentTarget)) },
          { onSuccess: () => done?.() },
        )
      }}
    >
      {children}
      <button disabled={write.isPending}>{label}</button>
      {write.error && <p role="alert">{write.error.message}</p>}
      {write.isSuccess && <small role="status">Saved.</small>}
    </form>
  )
}
export function Filters({
  fields,
  set,
  initial,
  choices = {},
}: {
  fields: string[]
  initial?: URLSearchParams
  choices?: Record<string, string[]>
  set: (q: string) => void
}) {
  return (
    <form
      className="ws-tools"
      onSubmit={(e) => {
        e.preventDefault()
        const q = new URLSearchParams()
        new FormData(e.currentTarget).forEach((v, k) => {
          if (String(v).trim()) q.set(k, String(v).trim())
        })
        set(q.toString())
      }}
    >
      {fields.map((k) => (
        <label key={k}>
          {k === 'q'
            ? 'Search'
            : (k[0]?.toUpperCase() ?? '') + k.slice(1).replaceAll('_', ' ')}
          {choices[k] ? (
            <select name={k} defaultValue={initial?.get(k) ?? ''}>
              <option value="">All</option>
              {choices[k].map((c) => (
                <option key={c} value={c}>
                  {c.replaceAll('_', ' ')}
                </option>
              ))}
            </select>
          ) : (
            <input
              defaultValue={initial?.get(k) ?? ''}
              name={k}
              maxLength={100}
              type={['start', 'end'].includes(k) ? 'date' : 'text'}
            />
          )}
        </label>
      ))}
      <button>Apply filters</button>
    </form>
  )
}

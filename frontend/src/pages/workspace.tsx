import { Imports, Analytics } from '@/features/workspace/productivity'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { Inventory } from '@/features/workspace/inventory'
import { Branch, Staff, type Detail } from '@/features/workspace/management'
import {
  request,
  usePrivate,
  stamp,
  readable,
  type Site,
} from '@/features/workspace/api'
import './workspace.css'
export function SignIn() {
  const [message, set] = useState(''),
    [busy, wait] = useState(false),
    nav = useNavigate(),
    cache = useQueryClient()
  return (
    <section className="ws surface">
      <h1>Portal sign in</h1>
      <form
        className="ws-form"
        onSubmit={async (e) => {
          e.preventDefault()
          const d = new FormData(e.currentTarget)
          wait(true)
          try {
            const session = await request<{ workspace: string }>(
              'session',
              'POST',
              Object.fromEntries(d),
            )
            cache.removeQueries({ queryKey: ['workspace'] })
            nav(session.workspace === 'admin' ? '/admin' : '/pharmacy', {
              replace: true,
            })
          } catch {
            set('Sign-in failed. Check your credentials or try again shortly.')
          } finally {
            wait(false)
          }
        }}
      >
        <label>
          Email
          <input required name="email" type="email" autoComplete="username" />
        </label>
        <label>
          Password
          <input
            required
            name="password"
            type="password"
            autoComplete="current-password"
          />
        </label>
        <button disabled={busy}>Sign in</button>
        {message && <p role="alert">{message}</p>}
      </form>
    </section>
  )
}
export function Workspace({ title }: { title: string }) {
  const sites = usePrivate<Site[]>('pharmacy/workspaces'),
    [id, set] = useState(() => sessionStorage.getItem('selected-branch') ?? ''),
    site = sites.data?.find((s) => s.id === id) ?? sites.data?.[0]
  return (
    <section className="ws">
      <header className="ws-title">
        <h1>{title}</h1>
        {site && (
          <label>
            Current branch
            <select
              value={site.id}
              onChange={(e) => {
                set(e.target.value)
                sessionStorage.setItem('selected-branch', e.target.value)
              }}
            >
              {sites.data?.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </header>
      {sites.error ? (
        <div className="surface">
          <p>{sites.error.message}</p>
          <Link to="/auth/sign-in">Portal sign in</Link> ·{' '}
          <button onClick={() => sites.refetch()}>Retry</button>
        </div>
      ) : !sites.data ? (
        <p>Loading workspace…</p>
      ) : !site ? (
        <p>
          No active branch assignments.{' '}
          <Link to="/auth/sign-in">Switch account</Link>
        </p>
      ) : (
        <Panel key={site.id + title} site={site} title={title} />
      )}
    </section>
  )
}
function Panel({ site, title }: { site: Site; title: string }) {
  const root = 'pharmacy/branches/' + site.id,
    nav = useNavigate(),
    cache = useQueryClient(),
    [error, set] = useState('')
  if (title === 'Inventory')
    return (
      <>
        <Inventory root={root} />
        <Imports root={root} />
      </>
    )
  if (title === 'Branches') return <Branch root={root} site={site} />
  if (title === 'Staff')
    return site.role === 'manager' ? (
      <Staff root={root} />
    ) : (
      <p>Branch manager access required.</p>
    )
  if (title === 'Inventory history' || title === 'Reports')
    return <Feed root={root} reports={title === 'Reports'} />
  if (title === 'Settings')
    return (
      <article className="surface">
        <h2>Account settings</h2>
        <p>
          {site.email} · {site.role}
        </p>
        <p>Operational timezone · Asia/Manila</p>
        <button
          onClick={async () => {
            try {
              await request('session', 'DELETE')
              cache.removeQueries({ queryKey: ['workspace'] })
              sessionStorage.removeItem('selected-branch')
              nav('/auth/sign-in')
            } catch {
              set('Unable to sign out. Please retry.')
            }
          }}
        >
          Sign out
        </button>
        {error && <p role="alert">{error}</p>}
      </article>
    )
  return <Overview root={root} />
}
function Overview({ root }: { root: string }) {
  const stats = usePrivate<Record<string, number>>(root + '/overview'),
    detail = usePrivate<Detail>(root)
  return (
    <>
      {detail.data && (
        <p>
          Branch verification · <strong>{detail.data.status}</strong>
        </p>
      )}
      {detail.error && <p>{detail.error.message}</p>}
      {stats.error ? (
        <p role="alert">{stats.error.message}</p>
      ) : stats.data ? (
        <dl className="ws-metrics">
          {Object.entries({
            total: 'Listed products',
            in_stock: 'In stock',
            low_stock: 'Low stock',
            out_of_stock: 'Out of stock',
            stale: 'Stale records',
          }).map(([k, name]) => (
            <div key={k}>
              <dt>{name}</dt>
              <dd>{stats.data[k]}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p>Loading stock counts…</p>
      )}
      <Link className="primary-link" to="/pharmacy/inventory">
        Update branch inventory →
      </Link>
      <h2>Recent inventory activity</h2>
      <Feed root={root} recent />
      <Analytics path={root + '/analytics'} />
    </>
  )
}
type Event = {
  id: string
  generic_name: string | null
  strength: string
  dosage_form: string
  previous: string | null
  status: string
  update_source: string
  email: string
  created_at: string
  reconfirmation_requested_at: string | null
  issue: string
  state: string
}
function Feed({
  root,
  reports = false,
  recent = false,
}: {
  root: string
  reports?: boolean
  recent?: boolean
}) {
  const [page, set] = useState(0),
    size = recent ? 5 : 15,
    feed = usePrivate<Event[]>(
      root +
        (reports ? '/corrections' : '/activity') +
        '?limit=' +
        (size + 1) +
        '&offset=' +
        page * size,
    )
  return (
    <>
      {feed.error ? (
        <p role="alert">
          {feed.error.message}{' '}
          <button onClick={() => feed.refetch()}>Retry</button>
        </p>
      ) : !feed.data ? (
        <p>Loading records…</p>
      ) : !feed.data.length ? (
        <p>No records for this branch.</p>
      ) : (
        feed.data.slice(0, size).map((e) => (
          <article className="stock-row" key={e.id}>
            <div>
              <strong>{e.generic_name ?? 'Branch details'}</strong>
              <small>
                {e.strength} {e.dosage_form}
              </small>
            </div>
            {reports ? (
              <span>
                {e.reconfirmation_requested_at && (
                  <strong>Stock reconfirmation requested · </strong>
                )}
                {readable(e.issue)} · {e.state}
              </span>
            ) : (
              <>
                <span>
                  {e.previous ? readable(e.previous) : 'First report'} →{' '}
                  {readable(e.status)}
                </span>
                <span>
                  {readable(e.update_source)}
                  <small>{e.email}</small>
                </span>
              </>
            )}
            <small>{stamp(e.created_at)}</small>
          </article>
        ))
      )}
      {!recent && (
        <div className="ws-tools">
          <button disabled={!page} onClick={() => set(page - 1)}>
            Previous
          </button>{' '}
          Page {page + 1}{' '}
          <button
            disabled={(feed.data?.length ?? 0) <= size}
            onClick={() => set(page + 1)}
          >
            Next
          </button>
        </div>
      )}
    </>
  )
}

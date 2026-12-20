import { Preferences } from '@/features/customer/preferences'
import { Analytics } from '@/features/workspace/productivity'
import { useState } from 'react'
import { Metrics, Trends } from '@/features/admin/insights'
import { Notices, Policy, Health } from '@/features/admin/settings'
import { Monitor } from '@/features/admin/monitor'
import { Investigation } from '@/features/admin/review-tools'
import '@/features/admin/admin.css'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { usePrivate, stamp, request } from '@/features/workspace/api'
import { Action, Filters, Listing } from '@/features/admin/controls'
import { Reviews } from '@/features/admin/reviews'
import { Catalog } from '@/features/admin/catalog'
type Profile = {
  email: string
  demo: boolean
  freshness_hours: number
  verification_days: number
}
type Event = {
  id: string
  action: string
  actor_id: string | null
  resource_type: string
  resource_id: string
  created_at: string
}
type Account = {
  id: string
  email: string
  active: boolean
  is_admin: boolean
  assignments: { branch: string; role: string; active: boolean }[]
}
type Report = {
  priority: string
  revision: number
  assignee_id: string | null
  id: string
  issue: string
  state: string
  branch: string
  branch_id: string
  product: string | null
  reconfirmation_requested_at: string | null
  created_at: string
}
function Audit({ recent = false }: { recent?: boolean }) {
  const [initial] = useSearchParams()
  const [q, set] = useState(recent ? '' : initial.toString())
  return (
    <>
      {!recent && (
        <Filters
          initial={initial}
          fields={['action', 'actor_id', 'entity', 'start', 'end']}
          set={set}
        />
      )}
      <Listing<Event>
        url={'admin/audit?' + q}
        size={recent ? 5 : 15}
        render={(e) => (
          <>
            <strong>{e.action}</strong>
            <p>
              {e.resource_type} · {e.resource_id}
            </p>
            <small>
              {stamp(e.created_at)} · Actor{' '}
              {e.actor_id ?? 'System or public submission'}
            </small>
          </>
        )}
      />
    </>
  )
}
function Overview() {
  return (
    <>
      <Metrics />
      <Trends />
      <h2>Recent platform activity</h2>
      <Audit recent />
    </>
  )
}
function Users() {
  const [q, set] = useState('')
  return (
    <>
      <Filters fields={['q']} set={set} />
      <Listing<Account>
        url={'admin/users?' + q}
        render={(u) => (
          <>
            <h2>{u.email}</h2>
            <p>
              {u.is_admin ? 'Platform administrator' : 'Pharmacy account'} ·{' '}
              {u.active ? 'Active' : 'Suspended'}
            </p>
            {u.assignments.map((a) => (
              <p key={a.branch + a.role}>
                {a.branch} · {a.role} · {a.active ? 'Assigned' : 'Revoked'}
              </p>
            ))}
            {!u.is_admin && (
              <Action
                path={'admin/users/' + u.id}
                label={(u.active ? 'Suspend' : 'Reactivate') + ' account'}
                body={() => ({ active: !u.active })}
              />
            )}
          </>
        )}
      />
    </>
  )
}
function Reports() {
  const [initial] = useSearchParams()
  const [q, set] = useState(initial.toString())
  return (
    <>
      <p>
        Review customer reports and request a fresh observation from branch
        staff.
      </p>
      <Filters
        initial={initial}
        fields={['q', 'branch_id', 'reason', 'status', 'priority']}
        set={set}
        choices={{
          reason: [
            'availability_incorrect',
            'incorrect_hours',
            'incorrect_contact',
            'incorrect_location',
            'details_incorrect',
            'other_accuracy',
          ],
          status: ['open', 'reviewed', 'resolved', 'dismissed'],
          priority: ['normal', 'high', 'urgent'],
        }}
      />
      <Listing<Report>
        url={'admin/accuracy-reports?' + q}
        render={(r) => (
          <>
            <h2>{r.branch}</h2>
            <p>
              {r.product ?? 'Branch details'} · {r.issue.replaceAll('_', ' ')} ·{' '}
              {r.state} · {r.priority} priority
            </p>
            <small>
              {stamp(r.created_at)} · Branch ID {r.branch_id}
            </small>
            {r.reconfirmation_requested_at && (
              <p>
                Reconfirmation requested {stamp(r.reconfirmation_requested_at)}
              </p>
            )}
            <Investigation key={r.revision} report={r} />
            {['open', 'reviewed'].includes(r.state) && (
              <div className="ws-tools">
                {(r.state === 'open' ? ['reviewed', 'resolved'] : ['resolved'])
                  .concat('dismissed')
                  .concat(
                    r.product && !r.reconfirmation_requested_at
                      ? ['request_reconfirmation']
                      : [],
                  )
                  .map((action) => (
                    <Action
                      key={action}
                      path={'admin/accuracy-reports/' + r.id}
                      label={
                        action === 'request_reconfirmation'
                          ? 'Request pharmacy reconfirmation'
                          : 'Mark ' + action
                      }
                      body={() => ({ action, expected_revision: r.revision })}
                    />
                  ))}
              </div>
            )}
          </>
        )}
      />
    </>
  )
}
function Settings({ p }: { p: Profile }) {
  const cache = useQueryClient(),
    nav = useNavigate(),
    [error, set] = useState('')
  return (
    <article className="surface">
      <h2>Administration account</h2>
      <Preferences />
      <p>{p.email}</p>
      <p>Inventory freshness · {p.freshness_hours} hours</p>
      <p>Verification policy · {p.verification_days} days</p>
      <p>Operational timezone · Asia/Manila</p>
      <button
        onClick={async () => {
          try {
            await request('session', 'DELETE')
            cache.removeQueries({ queryKey: ['workspace'] })
            nav('/auth/sign-in', { replace: true })
          } catch {
            set('Sign-out failed. Try again.')
          }
        }}
      >
        Sign out
      </button>
      {error && <p role="alert">{error}</p>}
    </article>
  )
}
export function AdminDashboard({ title }: { title: string }) {
  const auth = usePrivate<Profile>('admin/profile'),
    p = auth.data
  return (
    <section className="ws control-center">
      <header className="ws-title">
        <h1>{title}</h1>
        {!auth.error && p?.demo && <span>Fictional demonstration data</span>}
      </header>
      {auth.error ? (
        <div className="surface">
          <p>{auth.error.message}</p>
          <Link to="/auth/sign-in">Administrator sign in</Link>
        </div>
      ) : !p ? (
        <p>Checking administrator access…</p>
      ) : title === 'Overview' ? (
        <Overview />
      ) : title === 'Analytics' ? (
        <>
          <Trends />
          <Analytics path="admin/analytics" />
        </>
      ) : title === 'System Health' ? (
        <Health />
      ) : title === 'Announcements' ? (
        <Notices />
      ) : title === 'Interactive Map' || title === 'Inventory Monitoring' ? (
        <Monitor key={title} map={title === 'Interactive Map'} />
      ) : title === 'Medicine Catalog' ? (
        <Catalog demo={p.demo} />
      ) : title === 'User Management' ? (
        <Users />
      ) : title === 'Audit logs' ? (
        <Audit />
      ) : title === 'Customer Reports' ? (
        <Reports />
      ) : title === 'Platform Settings' ? (
        <>
          <Policy />
          <Settings p={p} />
        </>
      ) : (
        <Reviews
          key={title}
          kind={
            title === 'Pharmacy Management'
              ? 'organizations'
              : title === 'Branch Management'
                ? 'branches'
                : ''
          }
        />
      )}
    </section>
  )
}
import './workspace.css'

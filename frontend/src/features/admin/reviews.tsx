import { useState } from 'react'
import { usePrivate, stamp } from '@/features/workspace/api'
import { Action, Listing } from './controls'
type Entry = {
  id: string
  name: string
  kind: string
  status: string
  organization_id: string
}
type Details = Entry & {
  address: string
  latitude: number
  longitude: number
  phone: string
  representative: string
  contact_email: string
  contact_number: string
  license_reference: string
  reason: string | null
  revalidate_at: string | null
  revision: number
}
type History = {
  id: string
  decision: string
  reason: string
  created_at: string
  reviewer_id: string
}
export function Reviews({ kind }: { kind: string }) {
  const [status, set] = useState(kind ? '' : 'pending'),
    [entry, select] = useState<Entry | null>(null)
  return (
    <>
      <label>
        Verification status
        <select
          value={status}
          onChange={(e) => {
            set(e.target.value)
            select(null)
          }}
        >
          {[
            '',
            'pending',
            'under_review',
            'verified',
            'suspended',
            'rejected',
            'expired',
          ].map((s) => (
            <option value={s} key={s}>
              {s || 'All states'}
            </option>
          ))}
        </select>
      </label>
      {entry ? (
        <>
          <button onClick={() => select(null)}>Back to applications</button>
          <Review entry={entry} />
        </>
      ) : (
        <Listing<Entry>
          url={
            'admin/registrations?status=' +
            status +
            (kind ? '&kind=' + kind : '')
          }
          render={(r) => (
            <>
              <h2>{r.name}</h2>
              <p>
                {r.kind === 'branches' ? 'Branch' : 'Organization'} · {r.status}
              </p>
              <button onClick={() => select(r)}>Review application</button>
            </>
          )}
        />
      )}
    </>
  )
}
function Review({ entry }: { entry: Entry }) {
  const branch = entry.kind === 'branches',
    data = usePrivate<Details>(
      (branch ? 'pharmacy/branches/' : 'admin/organizations/') + entry.id,
    ),
    org = usePrivate<Details>(
      'admin/organizations/' + entry.organization_id,
      branch,
    ),
    r = data.data
  if (data.error || !r)
    return <p>{data.error?.message ?? 'Loading application…'}</p>
  const allowed =
    r.status === 'under_review'
      ? ['verified', 'rejected', 'suspended']
      : r.status === 'verified'
        ? ['under_review', 'suspended']
        : ['under_review']
  const business = branch ? org.data : r
  return (
    <section className="surface">
      <h2>{r.name}</h2>
      <p>
        {r.status} · License reference {r.license_reference ?? 'missing'}
      </p>
      {branch && (
        <p>
          {r.address} · {r.phone} · {r.latitude}, {r.longitude}
        </p>
      )}
      <p>
        {business?.name} · {business?.representative} ·{' '}
        {business?.contact_email} · {business?.contact_number}
      </p>
      {r.reason && <p>Last decision · {r.reason}</p>}
      {r.revalidate_at && <p>Revalidate by {stamp(r.revalidate_at)}</p>}
      <ReviewForm key={r.revision} allowed={allowed} r={r} entry={entry} />
      <h2>Verification history</h2>
      <Listing<History>
        url={
          'admin/organizations/' +
          entry.organization_id +
          '/verification-history?' +
          (branch ? 'branch_id=' + entry.id : 'organization_only=true')
        }
        render={(h) => (
          <>
            <strong>{h.decision}</strong>
            <p>{h.reason}</p>
            <small>
              {stamp(h.created_at)} · Reviewer {h.reviewer_id}
            </small>
          </>
        )}
      />
    </section>
  )
}
function ReviewForm({
  allowed,
  r,
  entry,
}: {
  allowed: string[]
  r: Details
  entry: Entry
}) {
  const [decision, set] = useState(allowed[0] ?? 'under_review')
  return (
    <Action
      label={'Record ' + decision.replace('_', ' ') + ' decision'}
      path={'admin/' + entry.kind + '/' + entry.id + '/verification'}
      body={(f) => ({
        status: decision,
        expected_revision: r.revision,
        reason: f.get('reason'),
        ...(f.get('deadline')
          ? {
              revalidate_at: new Date(
                String(f.get('deadline')) + 'T00:00:00+08:00',
              ).toISOString(),
            }
          : {}),
      })}
    >
      <label>
        Decision
        <select value={decision} onChange={(e) => set(e.target.value)}>
          {allowed.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </label>
      <label>
        Decision reason
        <input name="reason" required maxLength={500} />
      </label>
      {decision === 'verified' && (
        <label>
          Revalidation date (Philippine time, optional)
          <input name="deadline" type="date" />
        </label>
      )}
    </Action>
  )
}

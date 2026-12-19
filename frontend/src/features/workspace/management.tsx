import { useState } from 'react'
import { usePrivate, useWrite, type Site } from './api'
export type Detail = {
  id: string
  name: string
  address: string
  phone: string | null
  latitude: number
  longitude: number
  license_reference: string
  status: string
  hours: Hour[]
}
type Hour = { weekday: number; opens_at: string; closes_at: string }
const days = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
]
export function Branch({ root, site }: { root: string; site: Site }) {
  const detail = usePrivate<Detail>(root),
    [editing, edit] = useState(''),
    write = useWrite()
  const d = detail.data
  if (detail.error || !d)
    return <p>{detail.error?.message ?? 'Loading branch details…'}</p>
  return (
    <>
      <article className="surface">
        <h2>{d.name}</h2>
        <p>{d.address}</p>
        <p>{d.phone ?? 'Contact number unpublished'}</p>
        <p>
          {d.latitude}, {d.longitude}
        </p>
        <p>Verification · {d.status}</p>
        {site.role === 'manager' && (
          <button onClick={() => edit('details')}>Edit branch details</button>
        )}
      </article>
      <article className="surface">
        <h2>Operating hours</h2>
        <small>Asia/Manila</small>
        {d.hours.map((h) => (
          <p key={h.weekday + h.opens_at}>
            {days[h.weekday]} · {h.opens_at} – {h.closes_at}
            {h.closes_at < h.opens_at ? ' (next day)' : ''}
          </p>
        ))}
        {!d.hours.length && <p>No hours published.</p>}
        {site.role === 'manager' && (
          <button onClick={() => edit('hours')}>Edit hours</button>
        )}
      </article>
      {editing === 'details' && (
        <form
          className="surface ws-form"
          onSubmit={(e) => {
            e.preventDefault()
            if (
              !confirm('Save branch changes and submit for verification again?')
            )
              return
            const f = Object.fromEntries(new FormData(e.currentTarget))
            write.mutate(
              {
                method: 'PUT',
                path: root,
                body: {
                  ...f,
                  latitude: Number(f.latitude),
                  longitude: Number(f.longitude),
                  phone: f.phone || null,
                },
              },
              { onSuccess: () => edit('') },
            )
          }}
        >
          {(
            [
              'name',
              'address',
              'phone',
              'latitude',
              'longitude',
              'license_reference',
            ] as const
          ).map((k) => (
            <label key={k}>
              {k.replace('_', ' ')}
              <input
                name={k}
                required={k !== 'phone'}
                defaultValue={d[k] ?? ''}
              />
            </label>
          ))}
          <button disabled={write.isPending}>Save details</button>
          <button type="button" onClick={() => edit('')}>
            Cancel
          </button>
        </form>
      )}
      {editing === 'hours' && (
        <Hours root={root} initial={d.hours} close={() => edit('')} />
      )}
      {write.error && <p role="alert">{write.error.message}</p>}
    </>
  )
}
function Hours({
  root,
  initial,
  close,
}: {
  root: string
  initial: Hour[]
  close: () => void
}) {
  const [hours, set] = useState(initial),
    write = useWrite()
  function change(index: number, patch: Partial<Hour>) {
    set(hours.map((h, i) => (i === index ? { ...h, ...patch } : h)))
  }
  return (
    <form
      className="surface ws-form"
      onSubmit={(e) => {
        e.preventDefault()
        write.mutate(
          { method: 'PUT', path: root + '/hours', body: { hours } },
          { onSuccess: close },
        )
      }}
    >
      {hours.map((h, i) => (
        <fieldset key={i}>
          <legend>Interval {i + 1}</legend>
          <select
            aria-label="Weekday"
            value={h.weekday}
            onChange={(e) => change(i, { weekday: Number(e.target.value) })}
          >
            {days.map((day, n) => (
              <option value={n} key={day}>
                {day}
              </option>
            ))}
          </select>
          {(['opens_at', 'closes_at'] as const).map((k) => (
            <label key={k}>
              {k.replace('_', ' ')}
              <input
                type="time"
                required
                value={h[k].slice(0, 5)}
                onChange={(e) => change(i, { [k]: e.target.value })}
              />
            </label>
          ))}
          <button
            type="button"
            onClick={() => set(hours.filter((_, n) => n !== i))}
          >
            Remove interval
          </button>
        </fieldset>
      ))}
      <button
        type="button"
        disabled={hours.length >= 28}
        onClick={() =>
          set([...hours, { weekday: 0, opens_at: '08:00', closes_at: '17:00' }])
        }
      >
        Add interval
      </button>
      <button disabled={write.isPending}>Save hours</button>
      <button type="button" onClick={close}>
        Cancel
      </button>
      {write.error && <p role="alert">{write.error.message}</p>}
    </form>
  )
}
type Member = {
  id: string
  email: string
  role: string
  active: boolean
  revoked_at: string | null
  can_adjust: boolean
  account_editable: boolean
}
export function Staff({ root }: { root: string }) {
  const team = usePrivate<Member[]>(root + '/team'),
    write = useWrite(),
    [reason, set] = useState('')
  function apply(
    id: string,
    action: 'assign' | 'remove' | 'activate' | 'suspend',
  ) {
    if (
      !reason.trim() ||
      !confirm('Confirm ' + action + ' for this staff member?')
    )
      return
    const account = action === 'activate' || action === 'suspend'
    write.mutate({
      path: root + (account ? '/team/' : '/members/') + id,
      method: account ? 'PATCH' : action === 'remove' ? 'DELETE' : 'PUT',
      reason,
      body: account
        ? { active: action === 'activate', reason }
        : action === 'assign'
          ? { role: 'staff', reason }
          : undefined,
    })
  }
  return (
    <>
      <label>
        Reason for access change
        <input
          maxLength={450}
          value={reason}
          onChange={(e) => set(e.target.value)}
        />
      </label>
      <form
        className="ws-tools"
        onSubmit={(e) => {
          e.preventDefault()
          apply(String(new FormData(e.currentTarget).get('id')), 'assign')
        }}
      >
        <label>
          Existing staff account ID
          <input name="id" required pattern="[0-9a-fA-F-]{36}" />
        </label>
        <button disabled={!reason.trim() || write.isPending}>
          Assign to branch
        </button>
      </form>
      {team.error ? (
        <p>{team.error.message}</p>
      ) : !team.data ? (
        <p>Loading staff…</p>
      ) : (
        team.data.map((m) => (
          <article className="stock-row" key={m.id}>
            <strong>{m.email}</strong>
            <span>
              {m.role} · {m.revoked_at ? 'Assignment suspended' : 'Assigned'} ·
              Account {m.active ? 'active' : 'suspended'}
            </span>
            {m.role === 'staff' && (
              <div>
                <button
                  disabled={!reason.trim() || write.isPending}
                  onClick={() =>
                    apply(m.id, m.revoked_at ? 'assign' : 'remove')
                  }
                >
                  {m.revoked_at ? 'Restore assignment' : 'Suspend assignment'}
                </button>
                {!m.revoked_at && (
                  <button
                    disabled={write.isPending}
                    onClick={() => {
                      if (
                        confirm(
                          'Change stock adjustment access for ' + m.email + '?',
                        )
                      )
                        write.mutate({
                          method: 'POST',
                          path: root + '/stock/permissions/' + m.id,
                          body: { can_adjust: !m.can_adjust },
                        })
                    }}
                  >
                    {m.can_adjust
                      ? 'Restrict adjustments'
                      : 'Allow adjustments'}
                  </button>
                )}
                {m.account_editable && (
                  <button
                    disabled={!reason.trim() || write.isPending}
                    onClick={() =>
                      apply(m.id, m.active ? 'suspend' : 'activate')
                    }
                  >
                    {m.active ? 'Suspend account' : 'Activate account'}
                  </button>
                )}
              </div>
            )}
          </article>
        ))
      )}
      {write.error && <p role="alert">{write.error.message}</p>}
      {write.isSuccess && <p role="status">Access updated.</p>}
    </>
  )
}

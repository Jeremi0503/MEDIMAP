import { useState } from 'react'
import { Link } from 'react-router'
import { Action, Listing } from './controls'
import { stamp, usePrivate } from '../workspace/api'
import type { Notice } from '../platform/policy'

const flags = {
  reports_enabled: 'Accept customer reports',
  alerts_enabled: 'Allow outbound restock notifications',
  location_enabled: 'Show device location controls',
  maintenance: 'Pause public and pharmacy services',
}
type City = {
  id: string
  name: string
  active: boolean
  latitude: number
  longitude: number
}
export type Settings = Record<keyof typeof flags, boolean> & {
  revision: number
  freshness_hours: number
  threshold: number
  locations: City[]
}
export function Policy() {
  const { data: p, error } = usePrivate<Settings>('admin/policy')
  if (error || !p) return <p>{error?.message ?? 'Loading policy…'}</p>
  return (
    <>
      <section className="surface">
        <h2>Inventory and service availability</h2>
        <p>
          Changing freshness re-evaluates every report, including older reports.
          The stock threshold applies to new records only. Maintenance leaves
          administrator access open.
        </p>
        <Action
          key={p.revision}
          path="admin/policy"
          label="Apply platform settings"
          body={(f) => ({
            expected_revision: p.revision,
            freshness_hours: Number(f.get('freshness')),
            threshold: Number(f.get('threshold')),
            reason: f.get('reason'),
            ...Object.fromEntries(Object.keys(flags).map((k) => [k, f.has(k)])),
          })}
        >
          <label>
            Freshness window in hours
            <input
              type="number"
              min="1"
              max="8760"
              required
              name="freshness"
              defaultValue={p.freshness_hours}
            />
          </label>
          <label>
            Default low-stock threshold
            <input
              type="number"
              min="0"
              max="1000000"
              required
              name="threshold"
              defaultValue={p.threshold}
            />
          </label>
          {Object.entries(flags).map(([key, label]) => (
            <label key={key}>
              <input
                type="checkbox"
                name={key}
                defaultChecked={p[key as keyof typeof flags]}
              />{' '}
              {label}
            </label>
          ))}
          <label>
            Change reason
            <input name="reason" required maxLength={200} />
          </label>
        </Action>
      </section>
      <section className="surface">
        <h2>Supported locations</h2>
        <p>
          Public search shortcuts use the center of each area. Disabling a
          shortcut keeps branch records intact.
        </p>
        {p.locations.map((c) => (
          <div className="desk-line" key={c.id}>
            <span>
              {c.name} · {c.latitude}, {c.longitude}
            </span>
            <Action
              key={String(c.active)}
              path="admin/locations"
              method="POST"
              label={(c.active ? 'Disable ' : 'Enable ') + c.name}
              body={() => ({
                id: c.id,
                name: c.name,
                latitude: c.latitude,
                longitude: c.longitude,
                active: !c.active,
              })}
            />
          </div>
        ))}
        <details>
          <summary>Add a location</summary>
          <Action
            label="Add location"
            method="POST"
            path="admin/locations"
            body={(f) => ({
              name: f.get('name'),
              latitude: Number(f.get('lat')),
              longitude: Number(f.get('lng')),
              active: true,
            })}
          >
            <label>
              Area name
              <input name="name" required maxLength={80} />
            </label>
            <label>
              Latitude
              <input
                name="lat"
                type="number"
                min="-90"
                max="90"
                step="any"
                required
              />
            </label>
            <label>
              Longitude
              <input
                name="lng"
                type="number"
                min="-180"
                max="180"
                step="any"
                required
              />
            </label>
          </Action>
        </details>
      </section>
    </>
  )
}
type Bulletin = Notice & {
  id: string
  audience: string
  starts_at: string
  status: string
}
export function Notices() {
  const [version, clear] = useState(0)
  return (
    <>
      <section className="surface">
        <h2>Schedule a notice</h2>
        <p>
          Use Philippine time. Maintenance notices announce a window. Switch
          maintenance mode on or off separately in{' '}
          <Link to="/admin/settings">Platform Settings</Link>.
        </p>
        <Action
          key={version}
          path="admin/notices"
          method="POST"
          label="Schedule notice"
          done={() => clear(version + 1)}
          body={(f) => ({
            ...Object.fromEntries(f),
            starts_at: f.get('starts_at') + ':00+08:00',
            ends_at: f.get('ends_at') + ':00+08:00',
          })}
        >
          <label>
            Title
            <input name="title" maxLength={80} required />
          </label>
          <label>
            Message
            <textarea name="message" maxLength={600} required />
          </label>
          <label>
            Audience
            <select name="audience">
              <option value="admin">Administrators</option>
              <option value="pharmacy">Pharmacy teams</option>
              <option value="public">Public</option>
              <option value="all">Everyone</option>
            </select>
          </label>
          <label>
            Notice type
            <select name="kind">
              <option value="announcement">Announcement</option>
              <option value="maintenance">Maintenance</option>
            </select>
          </label>
          <label>
            Starts (PHT)
            <input type="datetime-local" name="starts_at" required />
          </label>
          <label>
            Ends (PHT)
            <input type="datetime-local" name="ends_at" required />
          </label>
        </Action>
      </section>
      <h2>Publication history</h2>
      <Listing<Bulletin>
        url="admin/notices"
        render={(n) => (
          <>
            <h2>
              {n.title} · {n.status}
            </h2>
            <p>{n.message}</p>
            <small>
              {n.audience} · {n.kind} · {stamp(n.starts_at)} to{' '}
              {stamp(n.ends_at)}
            </small>
            {['active', 'scheduled'].includes(n.status) && (
              <Action
                path={'admin/notices/' + n.id}
                label="Withdraw notice"
                body={() => undefined}
              />
            )}
          </>
        )}
      />
    </>
  )
}

type HealthData = {
  database: boolean
  server_errors: number
  watching: number
  delivered: number
  relay: boolean
  push: boolean
  alerts_enabled: boolean
  job: null | { finished_at: string; processed: number; failures: number }
}
export function Health() {
  const {
    data: d,
    error,
    dataUpdatedAt,
  } = usePrivate<HealthData>('admin/system')
  if (!d || error)
    return (
      <p role="alert">
        {error
          ? 'Health check unavailable. Check your session and the API.'
          : 'Checking services…'}
      </p>
    )
  const info = {
    'API response': 'Online',
    'Database and PostGIS': d.database ? 'Ready' : 'Unavailable',
    'Server errors on this worker since start': d.server_errors,
    'Latest notification job': d.job
      ? stamp(d.job.finished_at)
      : 'No run recorded',
    'Processed in last run': d.job?.processed ?? 'Unknown',
    'Failed notifications in last run': d.job?.failures ?? 'Unknown',
    'Waiting restock watches': d.watching,
    'Delivered watches': d.delivered,
    'Outbound notifications': d.alerts_enabled ? 'Allowed' : 'Paused',
    'Delivery relay': d.relay ? 'Configured' : 'Unavailable',
    'Web push': d.push ? 'Configured' : 'Unavailable',
  }
  return (
    <section className="surface">
      <h2>Service checks</h2>
      <p>
        Checked {stamp(new Date(dataUpdatedAt).toISOString())}. Integration
        status reflects configuration only. Demo notifications stay local.
      </p>
      <dl>
        {Object.entries(info).map(([k, v]) => (
          <div key={k} className="desk-line">
            <dt>{k}</dt>
            <dd>
              <strong>{v}</strong>
            </dd>
          </div>
        ))}
      </dl>
      <Link to="/admin/settings">Manage notification settings</Link>
    </section>
  )
}

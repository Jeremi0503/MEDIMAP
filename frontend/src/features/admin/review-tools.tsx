import { useState } from 'react'
import { stamp, usePrivate, useWrite } from '../workspace/api'
import { Action, Listing } from './controls'
function Reason() {
  return (
    <label>
      Change reason
      <input name="reason" required maxLength={200} />
    </label>
  )
}
type Evidence = {
  id: string
  label: string
  created_at: string
  email: string
  decisions:
    null | { at: string; reviewer: string; outcome: string; note: string }[]
}
function EvidenceViewer({ file }: { file: Evidence }) {
  const [open, set] = useState(false),
    [failed, failedLoad] = useState(false),
    [loaded, mark] = useState(false)
  return (
    <>
      <p>
        {file.label} · {file.email} · {stamp(file.created_at)}
      </p>
      {file.decisions?.map((r) => (
        <p key={r.at}>
          {r.outcome} · {r.reviewer} · {stamp(r.at)} · {r.note}
        </p>
      ))}
      <button
        aria-expanded={open}
        onClick={() => {
          failedLoad(false)
          mark(false)
          set(!open)
        }}
      >
        {open ? 'Close document' : 'View private document'}
      </button>
      {open && (
        <>
          <img
            className="review-image"
            src={'/api/v1/admin/evidence/' + file.id}
            alt={file.label}
            onError={() => failedLoad(true)}
            onLoad={() => mark(true)}
          />
          {failed && (
            <p role="alert">
              Document unavailable. Check your session, then close and reopen
              the document.
            </p>
          )}
          {loaded && (
            <Action
              method="POST"
              path={'admin/evidence/' + file.id + '/reviews'}
              label="Save document review"
              done={() => set(false)}
              body={(f) => Object.fromEntries(f)}
            >
              <label>
                Evidence assessment
                <select name="outcome">
                  <option value="insufficient">Insufficient</option>
                  <option value="accepted">Accepted</option>
                </select>
              </label>
              <label>
                Review note
                <input name="note" required maxLength={200} />
              </label>
            </Action>
          )}
        </>
      )}
    </>
  )
}
function EvidencePanel({ path }: { path: string }) {
  const upload = useWrite(),
    [error, set] = useState('')
  return (
    <>
      <p>
        Only attach authorized, redacted business evidence. Use a single PNG or
        JPEG up to 1 MiB and 6 megapixels. Document review does not approve the
        application.
      </p>
      <form
        className="ws-form"
        onSubmit={(e) => {
          e.preventDefault()
          const form = e.currentTarget,
            f = new FormData(form),
            file = f.get('file')
          if (
            !(file instanceof File) ||
            file.size > 1048576 ||
            !['image/png', 'image/jpeg'].includes(file.type)
          )
            return set('Choose a PNG or JPEG up to 1 MiB.')
          if (
            !window.confirm(
              'Add this redacted image to the private verification record?',
            )
          )
            return
          set('')
          upload.mutate(
            {
              path:
                path + '?label=' + encodeURIComponent(String(f.get('label'))),
              method: 'POST',
              body: file,
            },
            { onSuccess: () => form.reset() },
          )
        }}
      >
        <label>
          Document label
          <input name="label" required maxLength={80} />
        </label>
        <label>
          Redacted image
          <input
            type="file"
            accept="image/jpeg,image/png"
            name="file"
            required
          />
        </label>
        <button disabled={upload.isPending}>Add private document</button>
        {(error || upload.error) && (
          <p role="alert">{error || upload.error?.message}</p>
        )}
      </form>
      <Listing<Evidence>
        url={path}
        render={(file) => <EvidenceViewer file={file} />}
      />
    </>
  )
}
export function License({
  path,
  revision,
  reference,
  active,
}: {
  path: string
  revision: number
  reference: string
  active: boolean
}) {
  const [inspect, set] = useState(false)
  return (
    <>
      <details onToggle={(e) => set(e.currentTarget.open)}>
        <summary>Private verification documents</summary>
        {inspect && <EvidencePanel path={path + '/evidence'} />}
      </details>
      <details>
        <summary>
          License and activation · {active ? 'Active' : 'Inactive'}
        </summary>
        <p>
          Changing the license requires a new review. Reactivation still
          requires valid verification at both levels.
        </p>
        <Action
          label="Correct license reference"
          path={path + '/license'}
          body={(f) => ({
            ...Object.fromEntries(f),
            expected_revision: revision,
          })}
        >
          <label>
            License reference
            <input
              name="license_reference"
              defaultValue={reference ?? ''}
              required
              maxLength={80}
            />
          </label>
          <Reason />
        </Action>
        <Action
          label={active ? 'Deactivate registration' : 'Reactivate registration'}
          path={path + '/activation'}
          body={(f) => ({ active: !active, reason: f.get('reason') })}
        >
          <Reason />
        </Action>
      </details>
    </>
  )
}

type Code = {
  id: string
  code: string
  packaging: string
  factor: number
  unit: string
}
type Revision = {
  id: string
  action: string
  created_at: string
  reason: string | null
  revision: number
  email: string
  snapshot: Record<string, unknown>
}
export function ProductTools({
  path,
  revision,
  archived,
  recalled,
}: {
  path: string
  revision: number
  archived: boolean
  recalled: boolean
}) {
  const [history, show] = useState(false)
  const codes = usePrivate<Code[]>(path + '/barcodes')
  const change = (f: FormData) => ({
    reason: f.get('reason'),
    expected_revision: revision,
  })
  return (
    <>
      <details>
        <summary>Package barcodes</summary>
        {codes.error ? (
          <p role="alert">{codes.error.message}</p>
        ) : codes.data?.length === 0 ? (
          <p>No central barcodes assigned.</p>
        ) : (
          codes.data?.map((c) => (
            <div key={c.id}>
              <p>
                {c.code} · {c.packaging} · {c.factor} × {c.unit}
              </p>
              {!archived && !recalled && (
                <Action
                  label="Retire barcode"
                  path={path + '/barcodes/' + c.id}
                  body={change}
                >
                  <Reason />
                </Action>
              )}
            </div>
          ))
        )}
        {!archived && !recalled && (
          <>
            <p>
              Check the package and match the branch base unit exactly before
              assigning a barcode.
            </p>
            <Action
              label="Assign barcode"
              path={path + '/barcodes'}
              method="POST"
              body={(f) => ({
                ...Object.fromEntries(f),
                ...change(f),
                factor: Number(f.get('factor')),
              })}
            >
              <label>
                Barcode
                <input name="code" required maxLength={80} />
              </label>
              <label>
                Packaging
                <input name="packaging" required maxLength={60} />
              </label>
              <label>
                Base unit
                <input name="unit" required maxLength={32} />
              </label>
              <label>
                Units per package
                <input
                  name="factor"
                  required
                  type="number"
                  min={1}
                  max={2147483647}
                />
              </label>
              <Reason />
            </Action>
          </>
        )}
      </details>
      {!archived && (
        <details open={recalled}>
          <summary>
            {recalled
              ? 'Recall active · listing suspended'
              : 'Recall management'}
          </summary>
          <p>
            Record only authorized decisions. A recall removes the listing.
            Release returns it to draft for independent review.
          </p>
          <Action
            path={path + '/recall'}
            label={recalled ? 'Release to draft' : 'Recall and unlist'}
            body={(f) => ({ ...change(f), active: !recalled })}
          >
            <Reason />
          </Action>
        </details>
      )}
      <details onToggle={(e) => show(e.currentTarget.open)}>
        <summary>Product history</summary>
        {history && (
          <Listing<Revision>
            url={path + '/history'}
            render={(h) => (
              <>
                <strong>
                  Revision {h.revision} · {h.action}
                </strong>
                <p>
                  {h.email} · {stamp(h.created_at)} · {h.reason}
                </p>
                <details>
                  <summary>Recorded fields</summary>
                  {Object.entries(h.snapshot).map(([k, v]) => (
                    <p key={k}>
                      {k.replaceAll('_', ' ')} ·{' '}
                      {typeof v === 'object' && v
                        ? JSON.stringify(v)
                        : String(v ?? '—')}
                    </p>
                  ))}
                </details>
              </>
            )}
          />
        )}
      </details>
    </>
  )
}

type CaseEvent = {
  id: string
  action: string
  created_at: string
  priority: string
  note: string | null
  actor: string
  assigned: string | null
}
export function Investigation({
  report: r,
}: {
  report: {
    id: string
    state: string
    revision: number
    priority: string
    assignee_id: string | null
  }
}) {
  const [open, set] = useState(false)
  const path = 'admin/accuracy-reports/' + r.id
  const admins = usePrivate<{ id: string; email: string }[]>(
    'admin/investigators',
    open,
  )
  return (
    <details onToggle={(e) => set(e.currentTarget.open)}>
      <summary>Assignment, investigation and history</summary>
      {open && (
        <>
          {['open', 'reviewed'].includes(r.state) && admins.data && (
            <Action
              path={path}
              label="Save investigation"
              body={(f) => ({
                action: 'investigate',
                expected_revision: r.revision,
                priority: f.get('priority'),
                assignee_id: f.get('assigned') || null,
                note: f.get('note'),
              })}
            >
              <label>
                Case priority
                <select name="priority" defaultValue={r.priority}>
                  {['normal', 'high', 'urgent'].map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </label>
              <label>
                Assigned administrator
                <select name="assigned" defaultValue={r.assignee_id ?? ''}>
                  <option value="">Unassigned</option>
                  {admins.data.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.email}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Investigation note (omit personal and medical details)
                <textarea name="note" required maxLength={600} />
              </label>
            </Action>
          )}
          {admins.error && <p role="alert">{admins.error.message}</p>}
          <Listing<CaseEvent>
            url={path + '/history'}
            render={(h) => (
              <>
                <strong>
                  {h.action.replaceAll('_', ' ')} · {h.priority}
                </strong>
                <p>
                  {h.actor} · {stamp(h.created_at)} ·{' '}
                  {h.assigned ?? 'Unassigned'}
                </p>
                <p>{h.note}</p>
              </>
            )}
          />
        </>
      )}
    </details>
  )
}

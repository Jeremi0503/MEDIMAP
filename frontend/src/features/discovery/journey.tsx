import { useEffect, useState, useRef } from 'react'
import { meters, eta, useClock } from './navigation-data'
import { Phone, Navigation, Volume2 } from 'lucide-react'
import {
  usePlace,
  confirmed,
  statuses,
  productName,
  type Product,
  type Branch,
} from './api'
import { AvailabilityBadge } from '@/components/ui/foundation'
import { useCopy } from '../customer/language'
import { coversJourney, effective, progress } from './guidance'
import type { RoadRoute } from './driving-route'
import BranchMap from './branch-map'

function useWakeLock() {
  useEffect(() => {
    let disposed = false
    let lock: WakeLockSentinel | undefined
    async function request() {
      if (!navigator.wakeLock || document.hidden) return
      try {
        const item = await navigator.wakeLock.request('screen')
        if (disposed) await item.release()
        else lock = item
      } catch {
        /* The device may be in low power mode. */
      }
    }
    void request()
    document.addEventListener('visibilitychange', request)
    return () => {
      disposed = true
      document.removeEventListener('visibilitychange', request)
      void lock?.release()
    }
  }, [])
}

export function Departure({
  branch,
  products,
  duration,
  now,
}: {
  branch: Branch
  products: Product[]
  duration: number
  now: number
}) {
  const t = useCopy()
  return (
    <div className="departure">
      <strong>{branch.name}</strong>
      {branch.contact_number && (
        <a
          className="mini-action"
          href={'tel:' + branch.contact_number.replace(/[^+0-9]/g, '')}
        >
          <Phone size={15} />
          {branch.contact_number}
        </a>
      )}
      <p>
        {branch.open_now == null
          ? t('Hours unpublished', 'Walang oras na nakasaad')
          : !branch.open_now
            ? t('Currently closed', 'Kasalukuyang sarado')
            : coversJourney(branch.hours, now, duration)
              ? t(
                  'Open now · check hours before travel',
                  'Bukas ngayon · alamin ang oras bago bumiyahe',
                )
              : t(
                  'May close before arrival. Call before leaving.',
                  'Maaaring magsara bago ka dumating. Tumawag muna.',
                )}
      </p>
      <div aria-live="polite" aria-atomic="true">
        {products.map((p) => {
          const o = branch.observations.find(
            (record) => record.product_id === p.id,
          )
          const status = effective(o, now)
          return (
            <div key={p.id}>
              {productName(p)} <AvailabilityBadge status={statuses[status]} />
              <small>{confirmed(o?.last_confirmed_at ?? null)}</small>
              {status !== 'IN_STOCK' && (
                <strong className="stock-warning">
                  {t(
                    'Stock warning · call before traveling.',
                    'Babala sa stock · tumawag muna bago bumiyahe.',
                  )}
                </strong>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
export function Credits({ base }: { base: URL | null }) {
  if (!base) return null
  return (
    <small>
      Routing by{' '}
      {base.hostname === 'routing.openstreetmap.de' ? (
        <a href="https://routing.openstreetmap.de/about.html">FOSSGIS / OSRM</a>
      ) : (
        base.host
      )}{' '}
      · ©{' '}
      <a href="https://www.openstreetmap.org/copyright">
        OpenStreetMap contributors
      </a>{' '}
      · <a href="https://www.openstreetmap.org/fixthemap">Fix the map</a>
    </small>
  )
}
type Props = {
  provider: URL | null
  branch: Branch
  road: RoadRoute
  products: Product[]
  fresh?: Branch | undefined
  stop: () => void
  reroute: () => void
  busy: boolean
  failed: boolean
  retry: () => void
}
export function Journey({
  provider,
  branch,
  road,
  products,
  fresh,
  stop,
  reroute,
  busy,
  failed,
  retry,
}: Props) {
  const { live, setPlace } = usePlace(),
    now = useClock(),
    t = useCopy()
  const [follow, toggle] = useState(true),
    [voice, speak] = useState(false)
  const [rows] = useState(() => [branch])
  const [initial] = useState(() =>
    products.map((p) =>
      effective(
        fresh?.observations.find((o) => o.product_id === p.id),
        now,
      ),
    ),
  )
  const changed = products.some(
    (p, i) =>
      initial[i] !==
      effective(
        fresh?.observations.find((o) => o.product_id === p.id),
        now,
      ),
  )
  const panel = useRef<HTMLDialogElement>(null)
  const last = useRef(0)
  const reliable =
    !!live &&
    now - (live.timestamp ?? 0) < 30000 &&
    (live.accuracy ?? Infinity) <= 80
  const state = live ? progress(road, live, branch) : undefined
  const arrived = reliable && !!state?.arrived
  const off = reliable && !!state?.offRoute && !arrived
  const cue = failed
    ? 'Route unavailable'
    : busy
      ? 'Updating route'
      : !reliable
        ? 'Waiting for GPS'
        : arrived
          ? 'You have arrived'
          : off
            ? 'Off route'
            : state?.upcoming || 'Continue on the marked route'
  useWakeLock()
  useEffect(() => {
    const node = panel.current
    node?.showModal()
    return () => node?.close()
  }, [])
  useEffect(() => {
    if (!off || busy || failed || now - last.current < 15000) return
    last.current = now
    reroute()
  }, [off, busy, failed, now, reroute])
  useEffect(() => {
    if (!voice || !window.speechSynthesis) return
    const speech = new SpeechSynthesisUtterance(cue)
    speech.lang = 'en-PH'
    window.speechSynthesis.speak(speech)
    return () => window.speechSynthesis.cancel()
  }, [voice, cue])
  // StrictMode replays effects during mount. Only stop the watch on an actual exit.
  const exit = useRef(false)
  useEffect(() => {
    exit.current = false
    return () => {
      exit.current = true
      queueMicrotask(() => {
        if (exit.current) setPlace(null)
      })
    }
  }, [setPlace])
  return (
    <dialog
      className="journey-view"
      ref={panel}
      aria-label="Navigation"
      onCancel={(e) => {
        e.preventDefault()
        stop()
      }}
    >
      <header>
        <div>
          <small>
            {branch.is_demo ? 'Fictional demo · ' : ''}
            {branch.name}
          </small>
          <h2 aria-live="polite">{cue}</h2>
          {reliable &&
            state &&
            !failed &&
            !busy &&
            !off &&
            !arrived &&
            Number.isFinite(state.turn) && (
              <strong>In {meters(state.turn)}</strong>
            )}
        </div>
        <button className="mini-action danger" onClick={stop}>
          {t('Stop navigation', 'Ihinto ang nabigasyon')}
        </button>
      </header>
      <BranchMap rows={rows} navigation follow={follow} route={road.points} />
      <div className="nav-meta">
        <small>
          {reliable
            ? 'GPS ±' + Math.round(live.accuracy ?? 0) + ' m'
            : 'GPS weak or unavailable'}
        </small>
        {reliable && state && !off && !arrived && !busy && !failed && (
          <strong>
            {meters(state.distance)} remaining · ~
            {Math.ceil(state.seconds / 60)} min · ETA {eta(state.seconds, now)}
          </strong>
        )}
        {busy && <p role="status">Updating route…</p>}
        {failed && (
          <p role="alert">
            Route unavailable. <button onClick={retry}>Retry route</button>
          </p>
        )}
        <div className="inline-actions">
          <button
            className="mini-action"
            aria-pressed={follow}
            onClick={() => toggle(!follow)}
          >
            <Navigation size={15} />
            Follow me
          </button>
          {'speechSynthesis' in window && (
            <button
              className="mini-action"
              aria-pressed={voice}
              onClick={() => speak(!voice)}
            >
              <Volume2 size={15} />
              Voice
            </button>
          )}
          <a
            className="text-action"
            href={branch.directions_url}
            target="_blank"
            rel="noreferrer"
          >
            Google Maps
          </a>
        </div>
        <Credits base={provider} />
        {!fresh ? (
          <p role="alert">
            Cannot verify current listing or stock. Call the branch.
          </p>
        ) : (
          <>
            {changed && (
              <p role="alert">
                Availability has changed. Check the latest report.
              </p>
            )}
            <Departure
              branch={fresh}
              products={products}
              duration={state?.seconds ?? road.duration}
              now={now}
            />
          </>
        )}
      </div>
    </dialog>
  )
}

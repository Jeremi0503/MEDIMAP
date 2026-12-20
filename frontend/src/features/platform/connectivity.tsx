import {
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { useLocation } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { usePrivate, stamp } from '../workspace/api'
import { usePlatform, type Notice } from './policy'

type InstallEvent = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: string }>
}
let promptEvent: InstallEvent | undefined
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault()
  promptEvent = event as InstallEvent
})
function onlineSubscription(change: () => void) {
  window.addEventListener('online', change)
  window.addEventListener('offline', change)
  return () => {
    window.removeEventListener('online', change)
    window.removeEventListener('offline', change)
  }
}

export function Install() {
  const [help, set] = useState(false),
    [installed, mark] = useState(
      () => window.matchMedia('(display-mode: standalone)').matches,
    )
  useEffect(() => {
    const done = () => mark(true)
    window.addEventListener('appinstalled', done)
    return () => window.removeEventListener('appinstalled', done)
  }, [])
  if (installed) return null
  return (
    <>
      <button
        type="button"
        className="install-app"
        onClick={async () => {
          const event = promptEvent
          if (!event) {
            set(!help)
            return
          }
          promptEvent = undefined
          try {
            await event.prompt()
            await event.userChoice
          } catch {
            set(true)
          }
        }}
      >
        Install MedicineMap
      </button>
      {help && (
        <p role="status">
          Open your browser menu and choose Install app or Add to Home Screen.
          On iPhone or iPad use Share in Safari. If neither option is shown,
          continue in your browser.
        </p>
      )}
    </>
  )
}

function Update() {
  const [worker, ready] = useState<ServiceWorker | null>(null)
  useEffect(() => {
    if (!('serviceWorker' in navigator) || !window.isSecureContext) return
    let active = true,
      registration: ServiceWorkerRegistration | undefined,
      installing: ServiceWorker | null = null
    const check = () => {
      if (active && registration?.waiting && navigator.serviceWorker.controller)
        ready(registration.waiting)
    }
    const onUpdate = () => {
      installing?.removeEventListener('statechange', check)
      installing = registration?.installing ?? null
      installing?.addEventListener('statechange', check)
    }
    const onFocus = () => {
      if (document.visibilityState === 'visible')
        void registration?.update().catch(() => {})
    }
    const timer = window.setInterval(onFocus, 3600000)
    navigator.serviceWorker
      .register('/push.js', { updateViaCache: 'none' })
      .then((r) => {
        if (!active) return
        registration = r
        check()
        onUpdate()
        r.addEventListener('updatefound', onUpdate)
        document.addEventListener('visibilitychange', onFocus)
      })
      .catch(() => {})
    return () => {
      active = false
      window.clearInterval(timer)
      registration?.removeEventListener('updatefound', onUpdate)
      installing?.removeEventListener('statechange', check)
      document.removeEventListener('visibilitychange', onFocus)
    }
  }, [])
  return worker ? (
    <div className="sync-warning" role="status">
      An update is ready. Save your work.{' '}
      <button
        onClick={() => {
          navigator.serviceWorker.addEventListener(
            'controllerchange',
            () => location.reload(),
            { once: true },
          )
          worker.postMessage('activate-update')
        }}
      >
        Update and reload
      </button>
    </div>
  ) : null
}

export function Connectivity({ children }: { children: ReactNode }) {
  const online = useSyncExternalStore(
    onlineSubscription,
    () => navigator.onLine,
  )
  const { pathname } = useLocation(),
    portal = /^\/(admin|pharmacy)(\/|$)/.test(pathname),
    auth = pathname.startsWith('/auth/'),
    privateView = portal && document.cookie.includes('medicinemap_csrf=')
  const pub = usePlatform(!portal && !auth && online)
  const member = usePrivate<{ notices: Notice[]; maintenance: boolean }>(
    'workspace/notices',
    privateView && online,
  )
  const state = privateView ? member : pub
  const cache = useQueryClient()
  useEffect(() => {
    const reset = () => cache.clear()
    window.addEventListener('offline', reset)
    return () => window.removeEventListener('offline', reset)
  }, [cache])
  const maintenance =
    state.data?.maintenance && !auth && (!portal || privateView)
  const notices =
    auth || (portal && !privateView) ? [] : (state.data?.notices ?? [])
  if (!online)
    return (
      <main className="frame offline-screen">
        <img width="72" height="72" src="/medicine-192.png" alt="MedicineMap" />
        <h1>You’re offline</h1>
        <p>
          Inventory, maps and accounts require a connection. Reconnect and check
          the latest report before traveling.
        </p>
      </main>
    )
  return (
    <>
      <Update />
      {!auth && (!portal || privateView) && state.error && (
        <div className="sync-warning" role="status">
          Updates interrupted. Retrying automatically.{' '}
          <button onClick={() => state.refetch()}>Retry connection</button>
        </div>
      )}
      {notices.map((n, i) => (
        <aside className="platform-notice" key={n.title + n.ends_at + i}>
          <strong>
            {n.kind === 'maintenance' ? 'Scheduled maintenance · ' : ''}
            {n.title}
          </strong>{' '}
          {n.message} <small>Until {stamp(n.ends_at)}</small>
        </aside>
      ))}
      {maintenance && (
        <div className="sync-warning">
          Maintenance mode is active. Public and pharmacy services are paused.
        </div>
      )}
      {maintenance && !pathname.startsWith('/admin') ? (
        <main className="frame offline-screen">
          <h1>We’ll be back shortly</h1>
          <p>
            Availability cannot be checked during maintenance. Please contact
            the pharmacy directly.
          </p>
          <a href="/auth/sign-in">Portal sign in</a>
        </main>
      ) : (
        children
      )}
    </>
  )
}
export function ConnectionLabel() {
  const { pathname } = useLocation()
  const portal = /^\/(admin|pharmacy)(\/|$)/.test(pathname)
  const pub = usePlatform(!portal),
    member = usePrivate(
      'workspace/notices',
      portal && document.cookie.includes('medicinemap_csrf='),
    )
  const state = portal ? member : pub
  if (portal && !document.cookie.includes('medicinemap_csrf=')) return null
  return (
    <span
      className="connection-label"
      title="Active stock views check for changes every 15 seconds"
    >
      {state.isError ? 'Retrying' : state.data ? 'Online' : 'Connecting'}
    </span>
  )
}

import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import {
  Bookmark,
  Bell,
  Heart,
  Trash2,
  Share2,
  CircleUserRound,
} from 'lucide-react'
import {
  ConfirmationDialog,
  LoadingSkeleton,
  Toast,
  ErrorState,
} from '@/components/ui/foundation'
import {
  useDemo,
  productName,
  confirmed,
  type Branch,
  type Product,
} from '@/features/discovery/api'
import { useCustomer } from './profile'
import { Preferences } from './preferences'
import { useCopy } from './language'

export function Save({
  branch,
  products = [],
}: {
  branch?: Branch
  products?: Product[]
}) {
  const { profile, write } = useCustomer(),
    demo = useDemo(),
    t = useCopy()
  const saved = profile?.saved.find(
    (item) =>
      !item.unavailable &&
      item.branch_id === (branch?.branch_id ?? null) &&
      item.products.length === products.length &&
      products.every((p) => item.products.some((other) => other.id === p.id)),
  )
  const watching = branch && products.length
  const label = watching
    ? t('Alert me when available', 'Abisuhan kapag mayroon na')
    : branch
      ? t('Save pharmacy', 'I-save ang botika')
      : t('Save medicine list', 'I-save ang listahan')
  const Icon = watching ? Bell : branch ? Heart : Bookmark
  if (!profile)
    return (
      <Link
        className="mini-action"
        to={'/account' + (demo ? '?demo=true' : '')}
      >
        <Icon size={16} />
        {label}
      </Link>
    )
  return (
    <>
      <button
        className="mini-action"
        aria-pressed={!!saved}
        disabled={write.isPending}
        onClick={() =>
          write.mutate(
            saved
              ? { path: 'saved/' + saved.id, method: 'DELETE' }
              : {
                  path: 'saved',
                  data: {
                    branch_id: branch?.branch_id,
                    product_ids: products.map((p) => p.id),
                  },
                },
          )
        }
      >
        <Icon size={16} />
        {saved
          ? watching
            ? t('Stop alerts', 'Itigil ang abiso')
            : t('Remove from saved', 'Alisin sa na-save')
          : label}
      </button>
      {write.isError && <p role="alert">{write.error.message}</p>}
    </>
  )
}

export function Share({ branch }: { branch: Branch }) {
  const [message, set] = useState('')
  const t = useCopy()
  async function share() {
    const url =
      location.origin +
      '/pharmacies/' +
      branch.branch_id +
      (branch.is_demo ? '?demo=true' : '')
    try {
      if (navigator.share) await navigator.share({ url, title: branch.name })
      else {
        await navigator.clipboard.writeText(url)
        set(t('Branch link copied', 'Nakopya ang link'))
      }
    } catch (error) {
      if (!(error instanceof Error && error.name === 'AbortError')) set(url)
    }
  }
  return (
    <>
      <button className="mini-action" onClick={share}>
        <Share2 size={16} />
        {t('Share location', 'Ibahagi ang lokasyon')}
      </button>
      {message && <Toast message={message} onDismiss={() => set('')} />}
    </>
  )
}

export function Saved() {
  const demo = useDemo(),
    suffix = demo ? '?demo=true' : '',
    t = useCopy()
  const { account, profile, write } = useCustomer()
  const [remove, setRemove] = useState('')
  const nav = useNavigate()
  if (account.isLoading) return <LoadingSkeleton />
  if (account.isError)
    return (
      <ErrorState
        message="Could not load saved items."
        onRetry={() => void account.refetch()}
      />
    )
  const notices =
    profile?.saved.filter((s) => s.restocked_at && !s.dismissed) ?? []
  return (
    <section className="collection">
      <h1 className="page-title">
        {t('Saved & alerts', 'Mga na-save at abiso')}
      </h1>
      {!profile ? (
        <>
          <p>
            {t(
              'Sign in to save pharmacies, medicine lists and restock alerts.',
              'Mag-sign in para mag-save ng mga botika, listahan ng gamot at abiso.',
            )}
          </p>
          <Link className="primary-link" to={'/account' + suffix}>
            {t('Customer account', 'Account')}
          </Link>
        </>
      ) : (
        <>
          <h2>
            <Bell size={20} /> {t('Notification center', 'Mga abiso')}
          </h2>
          {notices.length === 0 && (
            <p>{t('No new availability reports.', 'Walang bagong ulat.')}</p>
          )}
          {notices.map((n) => (
            <article className="branch-card" key={n.id}>
              <strong>
                {n.branch_name} · {n.products.map(productName).join(', ')}
              </strong>
              <p>{confirmed(n.restocked_at)}. Call to confirm stock.</p>
              <button
                className="mini-action"
                onClick={() =>
                  write.mutate({ path: 'saved/' + n.id + '/read' })
                }
              >
                {t('Mark read', 'Nabasa na')}
              </button>
            </article>
          ))}
          <h2>
            <Bookmark size={20} /> {t('Your collection', 'Iyong koleksiyon')}
          </h2>
          {!profile.saved.length && (
            <p>
              {t(
                'Save a branch or list from your search results.',
                'Mag-save ng botika o listahan mula sa paghahanap.',
              )}
            </p>
          )}
          {profile.saved.map((s) => (
            <article className="branch-card" key={s.id}>
              {s.unavailable ? (
                <p>Listing currently unavailable</p>
              ) : s.branch_id ? (
                <Link
                  className="text-action"
                  to={
                    '/pharmacies/' +
                    s.branch_id +
                    '?demo=' +
                    demo +
                    (s.products[0] ? '&product=' + s.products[0].id : '')
                  }
                >
                  {s.branch_name}
                </Link>
              ) : (
                <button
                  className="text-action"
                  onClick={() =>
                    nav('/finder' + suffix, { state: { saved: s.id } })
                  }
                >
                  {t('Find this list', 'Hanapin ang listahan')}
                </button>
              )}
              {s.branch_id && s.products.length > 0 && (
                <small>{t('Restock alert', 'Abiso sa stock')}</small>
              )}
              {s.products.map((p) => (
                <p key={p.id}>{productName(p)}</p>
              ))}
              <button className="mini-action" onClick={() => setRemove(s.id)}>
                <Trash2 size={15} />
                {t('Remove', 'Alisin')}
              </button>
            </article>
          ))}
          <ConfirmationDialog
            open={!!remove}
            title="Remove saved item?"
            message="This also ends any alert for this saved item."
            confirmLabel="Remove"
            onClose={() => setRemove('')}
            onConfirm={() => {
              write.mutate({ path: 'saved/' + remove, method: 'DELETE' })
              setRemove('')
            }}
          />
          {write.error && <p role="alert">{write.error.message}</p>}
        </>
      )}
    </section>
  )
}

export function Account() {
  const { profile, account, write } = useCustomer(),
    demo = useDemo(),
    t = useCopy()
  const [register, set] = useState(false),
    [erase, confirm] = useState(false),
    [error, report] = useState('')
  async function togglePush() {
    if (!profile) return
    try {
      report('')
      if (profile.push_enabled) {
        await write.mutateAsync({
          path: 'channels',
          method: 'PATCH',
          data: { push: null },
        })
        const worker = await navigator.serviceWorker?.getRegistration()
        await (await worker?.pushManager?.getSubscription())?.unsubscribe()
        return
      }
      const permission = await Notification.requestPermission()
      if (permission !== 'granted') throw Error()
      await navigator.serviceWorker.register('/push.js')
      const worker = await navigator.serviceWorker.ready
      const sub = await worker.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: profile.push_key,
      })
      await write.mutateAsync({
        path: 'channels',
        method: 'PATCH',
        data: { push: { endpoint: sub.endpoint, keys: sub.toJSON().keys } },
      })
    } catch {
      report('Could not update browser alerts. Check your permissions.')
    }
  }
  return (
    <section className="collection">
      <h1 className="page-title">{t('Your account', 'Iyong account')}</h1>
      <div className="account-grid">
        <section className="branch-card">
          <CircleUserRound size={28} />
          {demo && <p>Fictional demo · use test credentials only</p>}
          {account.isLoading ? (
            <LoadingSkeleton />
          ) : account.isError ? (
            <ErrorState
              message="Unable to check account."
              onRetry={() => void account.refetch()}
            />
          ) : profile ? (
            <>
              <h2>{profile.email}</h2>
              <Link
                className="text-action"
                to={'/saved' + (demo ? '?demo=true' : '')}
              >
                {t('Saved items and alerts', 'Mga na-save at abiso')}
              </Link>
              <p>
                {t(
                  'Only items you explicitly save are kept in your account.',
                  'Ang mga pinili mong i-save lang ang itinatago sa account.',
                )}
              </p>
              {(profile.delivery_available ||
                profile.email_alerts ||
                profile.push_enabled) && (
                <>
                  <label>
                    <input
                      type="checkbox"
                      checked={profile.email_alerts}
                      disabled={
                        write.isPending ||
                        (!profile.delivery_available && !profile.email_alerts)
                      }
                      onChange={(e) =>
                        write.mutate({
                          path: 'channels',
                          method: 'PATCH',
                          data: { email: e.target.checked },
                        })
                      }
                    />{' '}
                    Email updates to my verified address
                  </label>
                  {(profile.push_enabled ||
                    (profile.push_key &&
                      'serviceWorker' in navigator &&
                      'PushManager' in window &&
                      'Notification' in window)) && (
                    <button
                      className="mini-action"
                      disabled={write.isPending}
                      onClick={togglePush}
                    >
                      {profile.push_enabled
                        ? 'Disable push alerts'
                        : 'Enable push alerts'}
                    </button>
                  )}
                </>
              )}
              {!profile.delivery_available && (
                <small>
                  In-app alerts are available. Email and push delivery are
                  currently unavailable.
                </small>
              )}
              <button
                className="mini-action"
                onClick={() =>
                  write.mutate({ path: 'session', method: 'DELETE' })
                }
              >
                {t('Sign out', 'Mag-sign out')}
              </button>
              <button
                className="mini-action danger"
                onClick={() => confirm(true)}
              >
                {t('Delete account', 'Burahin ang account')}
              </button>
              <ConfirmationDialog
                title="Delete your customer account?"
                message="Your lists, favorites, alerts and customer sessions will be permanently removed."
                open={erase}
                onClose={() => confirm(false)}
                confirmLabel="Delete account"
                onConfirm={() => {
                  write.mutate({ path: 'profile', method: 'DELETE' })
                  confirm(false)
                }}
              />
            </>
          ) : (
            <>
              <h2>
                {register
                  ? t('Create a customer account', 'Gumawa ng account')
                  : t('Customer sign in', 'Mag-sign in')}
              </h2>
              <p>
                {t(
                  'Search as a guest anytime. An account lets you save a list or receive restock alerts.',
                  'Puwedeng maghanap bilang bisita. Mag-account para mag-save ng listahan o tumanggap ng abiso.',
                )}
              </p>
              <form
                className="personal-form"
                onSubmit={(e) => {
                  e.preventDefault()
                  write.mutate({
                    path: register ? 'register' : 'session',
                    data: Object.fromEntries(new FormData(e.currentTarget)),
                  })
                }}
              >
                <label>
                  Email
                  <input
                    type="email"
                    name="email"
                    autoComplete="username"
                    required
                    maxLength={320}
                  />
                </label>
                <label>
                  Password
                  <input
                    name="password"
                    type="password"
                    autoComplete={
                      register ? 'new-password' : 'current-password'
                    }
                    required
                    minLength={12}
                    maxLength={256}
                  />
                </label>
                <small>
                  {t(
                    'Use at least 12 characters.',
                    'Gumamit ng 12 character o higit pa.',
                  )}
                </small>
                <button className="primary-link" disabled={write.isPending}>
                  {register
                    ? t('Create account', 'Gumawa ng account')
                    : t('Sign in', 'Mag-sign in')}
                </button>
              </form>
              <button
                className="text-action"
                onClick={() => {
                  set(!register)
                  write.reset()
                }}
              >
                {register
                  ? t(
                      'Already registered? Sign in',
                      'May account na? Mag-sign in',
                    )
                  : t('Register for free', 'Magrehistro')}
              </button>
            </>
          )}
          {(write.error || error) && (
            <p role="alert">{error || write.error?.message}</p>
          )}
        </section>
        <section className="branch-card">
          <h2>{t('Reading preferences', 'Mga kagustuhan sa pagbasa')}</h2>
          <Preferences />
          <h2>{t('Location & privacy', 'Lokasyon at privacy')}</h2>
          <p>
            {t(
              'Stop live location from the finder at any time. Location is optional.',
              'Opsiyonal ang lokasyon. Maaari itong ihinto anumang oras.',
            )}
          </p>
          <Link className="text-action" to="/privacy">
            {t('Privacy notice', 'Abiso sa privacy')}
          </Link>
        </section>
      </div>
    </section>
  )
}

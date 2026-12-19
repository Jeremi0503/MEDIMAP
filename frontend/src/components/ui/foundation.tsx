import { useCopy } from '@/features/customer/language'
import {
  useEffect,
  useId,
  useRef,
  type ComponentProps,
  type ReactNode,
} from 'react'
import {
  BadgeCheck,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Clock3,
  Minus,
  Search,
  TriangleAlert,
  X,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from './button'

export function Card({ className, ...props }: ComponentProps<'section'>) {
  return <section {...props} className={cn('surface', className)} />
}
type FieldProps = ComponentProps<'input'> & { label: string; error?: string }
export function FormField({ label, error, id, ...props }: FieldProps) {
  const auto = useId()
  const inputId = id ?? auto
  return (
    <div className="field">
      <label htmlFor={inputId}>{label}</label>
      <input
        {...props}
        id={inputId}
        aria-invalid={error ? true : props['aria-invalid']}
        aria-describedby={
          [props['aria-describedby'], error && inputId + '-error']
            .filter(Boolean)
            .join(' ') || undefined
        }
      />
      {error && (
        <p id={inputId + '-error'} className="text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}
export function SearchInput(props: FieldProps) {
  return (
    <div className="search-field">
      <FormField {...props} type="search" />
      <Search size={18} aria-hidden="true" />
    </div>
  )
}
export function DataTable({
  caption,
  headers,
  rows,
}: {
  caption: string
  headers: readonly string[]
  rows: readonly { id: string; cells: readonly ReactNode[] }[]
}) {
  return (
    <div role="region" aria-label={caption} tabIndex={0} className="table-wrap">
      <table>
        <caption>{caption}</caption>
        <thead>
          <tr>
            {headers.map((h) => (
              <th key={h} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              {row.cells.map((cell, i) => (
                <td key={headers[i]}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
const statuses = {
  available: { label: 'Available', icon: Check },
  low: { label: 'Low stock', icon: TriangleAlert },
  out: { label: 'Out of stock', icon: Minus },
  unconfirmed: { label: 'Unconfirmed', icon: Clock3 },
}
export type Availability = keyof typeof statuses
export function AvailabilityBadge({ status }: { status: Availability }) {
  const t = useCopy()
  const fil = {
    available: 'May stock',
    low: 'Kaunti ang stock',
    out: 'Walang stock',
    unconfirmed: 'Hindi kumpirmado',
  }
  const { icon: Icon, label } = statuses[status]
  return (
    <span className={'badge ' + status}>
      <Icon size={15} aria-hidden="true" />
      {t(label, fil[status])}
    </span>
  )
}
export function VerificationIndicator({ verified }: { verified: boolean }) {
  const t = useCopy()
  const Icon = verified ? BadgeCheck : CircleHelp
  return (
    <span className="badge verification">
      <Icon size={16} aria-hidden="true" />
      {verified
        ? t('Verified', 'Beripikado')
        : t('Verification pending', 'Sinusuri pa')}
    </span>
  )
}
export function Dialog({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean
  title: string
  onClose: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => {
    const el = ref.current
    if (!el || !open) return
    el.showModal()
    return () => el.close()
  }, [open])
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
    >
      <div className="dialog-head">
        <h2 id={id}>{title}</h2>
        <button
          className="icon-button"
          aria-label="Close dialog"
          onClick={onClose}
        >
          <X aria-hidden="true" />
        </button>
      </div>
      {children}
    </dialog>
  )
}
export function ConfirmationDialog({
  open,
  title,
  message,
  confirmLabel,
  onConfirm,
  onClose,
}: {
  open: boolean
  title: string
  message: string
  confirmLabel: string
  onConfirm: () => void
  onClose: () => void
}) {
  return (
    <Dialog open={open} title={title} onClose={onClose}>
      <p>{message}</p>
      <div className="dialog-actions">
        <button onClick={onClose}>Cancel</button>
        <Button onClick={onConfirm}>{confirmLabel}</Button>
      </div>
    </Dialog>
  )
}
export function Toast({
  message,
  onDismiss,
}: {
  message: string
  onDismiss: () => void
}) {
  return (
    <div className={message ? 'toast' : ''}>
      <span role="status">{message}</span>
      {message && (
        <button
          className="icon-button"
          aria-label="Dismiss notification"
          onClick={onDismiss}
        >
          <X aria-hidden="true" />
        </button>
      )}
    </div>
  )
}
export function LoadingSkeleton({ label = 'Loading' }: { label?: string }) {
  return (
    <div role="status" className="skeleton">
      <span className="sr-only">{label}</span>
      <i />
      <i />
    </div>
  )
}
export function EmptyState({
  title,
  children,
}: {
  title: string
  children: ReactNode
}) {
  return (
    <Card>
      <h2>{title}</h2>
      <p>{children}</p>
    </Card>
  )
}
export function ErrorState({
  message,
  onRetry,
}: {
  message: string
  onRetry: () => void
}) {
  return (
    <Card>
      <p role="alert">{message}</p>
      <Button onClick={onRetry}>Try again</Button>
    </Card>
  )
}
export function Pagination({
  page,
  pages,
  onChange,
}: {
  page: number
  pages: number
  onChange: (n: number) => void
}) {
  return (
    <nav aria-label="Pagination" className="pagination">
      <button
        className="icon-button"
        disabled={page <= 1}
        aria-label="Previous page"
        onClick={() => onChange(page - 1)}
      >
        <ChevronLeft />
      </button>
      <span>
        Page {page} of {pages}
      </span>
      <button
        className="icon-button"
        disabled={page >= pages}
        aria-label="Next page"
        onClick={() => onChange(page + 1)}
      >
        <ChevronRight />
      </button>
    </nav>
  )
}

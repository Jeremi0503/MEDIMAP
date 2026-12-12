import { useState } from 'react'
import {
  AvailabilityBadge,
  Card,
  ConfirmationDialog,
  DataTable,
  EmptyState,
  ErrorState,
  FormField,
  LoadingSkeleton,
  Pagination,
  SearchInput,
  Toast,
  VerificationIndicator,
} from '@/components/ui/foundation'
import { Button } from '@/components/ui/button'
export function DesignSystem() {
  const [page, setPage] = useState(1)
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState('')
  const [query, setQuery] = useState('')
  const badges = ['available', 'low', 'out', 'unconfirmed'] as const
  return (
    <>
      <h1 className="page-title">Component preview</h1>
      <p className="muted">
        Interactive examples use interface labels and local page state.
      </p>
      <div className="mt-6 grid gap-5">
        <Card>
          <h2>Availability and verification</h2>
          <div className="mt-3 flex flex-wrap gap-2">
            {badges.map((s) => (
              <AvailabilityBadge key={s} status={s} />
            ))}
            <VerificationIndicator verified />
            <VerificationIndicator verified={false} />
          </div>
        </Card>
        <Card>
          <h2>Directory controls</h2>
          <SearchInput
            label="Filter example labels"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setPage(1)
            }}
          />
          <ExampleTable query={query} page={page} onPage={setPage} />
        </Card>
        <Card>
          <h2>Form feedback</h2>
          <FormField
            label="Example branch name"
            value=""
            readOnly
            error="Enter a branch name to continue."
          />
          <Button className="mt-4" onClick={() => setOpen(true)}>
            Reset preview
          </Button>
        </Card>
        <Card>
          <h2>Loading example</h2>
          <LoadingSkeleton />
        </Card>
        <ErrorState
          message="Example error loading branch details."
          onRetry={() => setNote('Retry example activated.')}
        />
      </div>
      <ConfirmationDialog
        open={open}
        title="Reset preview?"
        message="Clear the label filter and return to the first page."
        confirmLabel="Reset"
        onClose={() => setOpen(false)}
        onConfirm={() => {
          setQuery('')
          setPage(1)
          setOpen(false)
          setNote('Preview reset.')
        }}
      />
      <Toast message={note} onDismiss={() => setNote('')} />
    </>
  )
}
function ExampleTable({
  query,
  page,
  onPage,
}: {
  query: string
  page: number
  onPage: (page: number) => void
}) {
  const labels = [
    'Available',
    'Low stock',
    'Out of stock',
    'Unconfirmed',
  ].filter((label) => label.toLowerCase().includes(query.trim().toLowerCase()))
  if (!labels.length)
    return (
      <EmptyState title="No matching labels">Try another label.</EmptyState>
    )
  return (
    <>
      <DataTable
        caption="Example labels"
        headers={['Label']}
        rows={labels
          .slice((page - 1) * 2, page * 2)
          .map((label) => ({ id: label, cells: [label] }))}
      />
      <Pagination
        page={page}
        pages={Math.ceil(labels.length / 2)}
        onChange={onPage}
      />
    </>
  )
}

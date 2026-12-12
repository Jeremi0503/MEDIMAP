import { useQuery } from '@tanstack/react-query'
import { Activity, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { fetchHealth } from './api'

export function HealthPanel() {
  const health = useQuery({
    queryKey: ['api-health'],
    queryFn: ({ signal }) => fetchHealth(signal),
    retry: false,
  })

  let message = 'Checking the MedicineMap API…'
  if (health.isError && !health.isFetching) {
    message = 'The MedicineMap API is unavailable. Try again in a moment.'
  } else if (health.isSuccess && !health.isFetching) {
    message = 'Connected to the MedicineMap API.'
  }

  return (
    <section
      aria-labelledby="connection-heading"
      className="flex flex-col gap-5 rounded-lg border border-border bg-card p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6"
    >
      <div className="flex items-start gap-4">
        <span className="grid size-11 shrink-0 place-items-center rounded-sm bg-accent text-accent-foreground">
          <Activity size={20} aria-hidden="true" />
        </span>
        <div>
          <h2 id="connection-heading" className="font-semibold">
            API connection
          </h2>
          <p role="status" className="mt-1 text-sm text-muted-foreground">
            {message}
          </p>
        </div>
      </div>
      <Button
        disabled={health.isFetching}
        onClick={() => void health.refetch()}
      >
        <RefreshCw size={16} aria-hidden="true" />
        Check connection
      </Button>
    </section>
  )
}

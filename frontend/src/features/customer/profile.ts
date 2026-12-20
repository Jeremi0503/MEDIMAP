import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useDemo, type Product } from '@/features/discovery/api'

export type SavedItem = {
  id: string
  branch_id: string | null
  branch_name: string | null
  products: Product[]
  unavailable: boolean
  restocked_at: string | null
  dismissed: boolean
}
type Profile = {
  email: string
  saved: SavedItem[]
  email_alerts: boolean
  push_enabled: boolean
  delivery_available: boolean
  push_key: string
}
type Action = { path: string; method?: string; data?: unknown }
async function customerApi(
  demo: boolean,
  { path, method = 'POST', data }: Action,
) {
  const csrf =
    document.cookie
      .split('; ')
      .find((c) => c.startsWith('mm_customer_csrf='))
      ?.split('=')[1] ?? ''
  if (method === 'GET' && !csrf) return null
  const response = await fetch('/api/v1/customer/' + path + '?demo=' + demo, {
    method,
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
    ...(data === undefined ? {} : { body: JSON.stringify(data) }),
  })
  if (response.status === 401 && method === 'GET') return null
  if (!response.ok) {
    const error = await response.json().catch(() => null)
    throw new Error(
      error?.message ?? 'Could not save changes. Please try again.',
    )
  }
  return response.status === 204 ? null : ((await response.json()) as Profile)
}
export function useCustomer(enabled = true) {
  const demo = useDemo(),
    cache = useQueryClient()
  const account = useQuery({
    enabled,
    queryKey: ['customer', demo],
    queryFn: () => customerApi(demo, { path: 'profile', method: 'GET' }),
    staleTime: 15000,
    refetchOnReconnect: 'always',
    refetchInterval: 15000,
    retry: false,
    gcTime: 0,
  })
  const write = useMutation({
    networkMode: 'always',
    gcTime: 0,
    mutationFn: (action: Action) => customerApi(demo, action),
    onSuccess: async (_, action) => {
      if (
        action.method === 'DELETE' &&
        ['session', 'profile'].includes(action.path)
      )
        cache.setQueryData(['customer', demo], null)
      await cache.invalidateQueries({ queryKey: ['customer'] })
    },
  })
  return { profile: account.isError ? null : account.data, account, write }
}

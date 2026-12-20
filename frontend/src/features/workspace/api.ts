import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query'
export async function request<T>(
  path: string,
  method = 'GET',
  body?: unknown,
  reason?: string,
  signal?: AbortSignal,
): Promise<T> {
  const csrf =
    document.cookie
      .split('; ')
      .find((c) => c.startsWith('medicinemap_csrf='))
      ?.split('=')[1] ?? ''
  const res = await fetch('/api/v1/' + path, {
    method,
    ...(signal ? { signal } : {}),
    cache: 'no-store',
    credentials: 'same-origin',
    headers: {
      'Content-Type': body instanceof File ? body.type : 'application/json',
      'X-CSRF-Token': csrf,
      ...(reason ? { 'X-Change-Reason': reason } : {}),
    },
    ...(body === undefined
      ? {}
      : { body: body instanceof File ? body : JSON.stringify(body) }),
  })
  if (
    !res.ok &&
    (path.includes('/stock/') || path.startsWith('admin/')) &&
    res.status !== 401
  ) {
    const info = await res.json().catch(() => null)
    if (typeof info?.message === 'string') throw Error(info.message)
  }
  if (!res.ok)
    throw Error(
      (
        {
          401: 'Sign in to continue.',
          403: 'You do not have permission for this action.',
          404: 'This record is unavailable.',
          409: 'Another update was saved. Reload the latest record before trying again.',
          422: 'Check the values you entered.',
          429: 'Too many requests. Try again shortly.',
        } as Record<number, string>
      )[res.status] ?? 'Request failed. Please try again.',
    )
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T)
}
export function usePrivate<T>(path: string, enabled = true) {
  return useQuery({
    queryKey: ['workspace', path],
    queryFn: ({ signal }) =>
      request<T>(path, 'GET', undefined, undefined, signal),
    enabled,
    retry: false,
    staleTime: 3000,
    refetchInterval:
      /(?:profile|workspaces|notices|overview|summary|activity|reports|analytics|coverage|trends|system|corrections|documents|registrations)/.test(
        path,
      )
        ? 15000
        : 60000,
    refetchOnReconnect: 'always',
    gcTime: 0,
  })
}
export function useWrite() {
  const cache = useQueryClient()
  return useMutation({
    gcTime: 0,
    networkMode: 'always',
    mutationFn: ({
      path,
      method,
      body,
      reason,
    }: {
      path: string
      method: string
      body?: unknown
      reason?: string
    }) => request(path, method, body, reason),
    onSettled: () =>
      cache.invalidateQueries({
        predicate: (q) =>
          [
            'workspace',
            'discovery',
            'explore',
            'departure',
            'platform',
            'customer',
          ].includes(String(q.queryKey[0])),
      }),
  })
}
export type Site = {
  can_adjust: boolean
  id: string
  name: string
  role: string
  email: string
}
export type Product = {
  product_id: string
  generic_name: string
  strength: string
  dosage_form: string
}
export type Stock = Product & {
  unit: string | null
  packages: { barcode: string; packaging: string; factor: number }[]
  batched: boolean
  safety_stock: number
  nearest: string | null
  classification: string | null
  frequency: number
  brand_name: string | null
  version: number
  status: string
  effective_status: string
  quantity: number | null
  low_stock_threshold: number
  last_confirmed_at: string | null
  stale: boolean
  tracking_enabled: boolean
}
export const states = ['IN_STOCK', 'LOW_STOCK', 'OUT_OF_STOCK', 'UNCONFIRMED']
export function stamp(value: string | null) {
  return value
    ? new Intl.DateTimeFormat('en-PH', {
        timeZone: 'Asia/Manila',
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(new Date(value)) + ' PHT'
    : 'Never confirmed'
}
export function readable(value: string) {
  return value.replaceAll('_', ' ').toLowerCase()
}

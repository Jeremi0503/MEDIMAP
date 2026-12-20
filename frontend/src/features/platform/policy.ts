import { useQuery } from '@tanstack/react-query'
import { useDemo, type Place } from '../discovery/api'
import { request } from '../workspace/api'

export type Notice = {
  title: string
  message: string
  ends_at: string
  kind: string
}
type State = {
  maintenance: boolean
  location_enabled: boolean
  reports_enabled: boolean
  locations: Place[]
  notices: Notice[]
}
export function usePlatform(enabled = true) {
  const demo = useDemo()
  return useQuery({
    queryKey: ['platform', demo],
    queryFn: () => request<State>('platform?demo=' + demo),
    enabled,
    staleTime: 12000,
    refetchInterval: 15000,
    retry: false,
    gcTime: 0,
    refetchOnReconnect: 'always',
  })
}

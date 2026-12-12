import { z } from 'zod'

const healthResponse = z.object({ status: z.literal('ok') })

export async function fetchHealth(signal?: AbortSignal) {
  const response = await fetch('/api/v1/health', { signal: signal ?? null })

  if (!response.ok) {
    throw new Error('The MedicineMap API is unavailable.')
  }

  return healthResponse.parse(await response.json())
}

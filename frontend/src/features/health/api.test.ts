import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchHealth } from './api'

afterEach(() => vi.unstubAllGlobals())

describe('fetchHealth', () => {
  it('requests the relative API and validates a healthy response', async () => {
    const fetch = vi.fn().mockResolvedValue(Response.json({ status: 'ok' }))
    vi.stubGlobal('fetch', fetch)
    const { signal } = new AbortController()

    await expect(fetchHealth(signal)).resolves.toEqual({ status: 'ok' })
    expect(fetch).toHaveBeenCalledWith('/api/v1/health', { signal })
  })

  it('rejects an unsuccessful API response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(null, { status: 503 })),
    )

    await expect(fetchHealth()).rejects.toThrow(
      'The MedicineMap API is unavailable.',
    )
  })

  it('rejects a malformed success response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(Response.json({ status: 'ready' })),
    )

    await expect(fetchHealth()).rejects.toThrow()
  })
})

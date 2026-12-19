import { describe, expect, it } from 'vitest'
import { coversJourney, effective, progress } from './guidance'
import { splitTrip } from './coverage'
import type { Branch, Status } from './api'
import type { RoadRoute } from './driving-route'

const now = Date.parse('2026-12-20T16:00:00Z')
function store(id: string, product: string, availability: Status = 'IN_STOCK') {
  return {
    branch_id: id,
    latitude: 14.6,
    longitude: 121,
    observations: [
      {
        product_id: product,
        availability,
        expires_at: new Date(now + 1000).toISOString(),
        last_confirmed_at: new Date(now).toISOString(),
      },
    ],
  } as Branch
}
describe('planning travel to a branch', () => {
  it('merges Sunday overnight and Monday split hours, excluding the closing time', () => {
    const hours = [
      { weekday: 6, opens_at: '22:00:00', closes_at: '01:00:00' },
      { weekday: 0, opens_at: '01:00:00', closes_at: '02:00:00' },
    ]
    expect(coversJourney(hours, now, 7199)).toBe(true)
    expect(coversJourney(hours, now, 7200)).toBe(false)
    expect(coversJourney(hours.slice(1), now, 7199)).toBe(false)
  })
  it('never proposes a trip for stale or incomplete coverage', () => {
    const a = store('1', 'a'),
      b = store('2', 'b', 'LOW_STOCK')
    expect(splitTrip([a, b], ['a', 'b'], now)).toEqual([a, b])
    expect(splitTrip([a, b], ['a', 'b'], now + 1000)).toEqual([])
    expect(
      splitTrip([a, store('3', 'b', 'OUT_OF_STOCK')], ['a', 'b'], now),
    ).toEqual([])
    expect(effective(undefined, now)).toBe('UNCONFIRMED')
  })
  it('tracks the next maneuver, detects off-route fixes and requires accurate arrival', () => {
    const road: RoadRoute = {
      distance: 1000,
      duration: 200,
      points: [
        [14.6, 120.99],
        [14.6, 121],
      ],
      steps: [
        { distance: 750, duration: 150, instruction: 'depart' },
        { distance: 250, duration: 50, instruction: 'turn left' },
      ],
    }
    const here = {
      name: 'GPS',
      latitude: 14.6,
      longitude: 120.995,
      accuracy: 10,
    }
    const b = store('1', 'a')
    const p = progress(road, here, b)
    expect(p.distance).toBeCloseTo(500)
    expect(p.seconds).toBeCloseTo(100)
    expect(p.turn).toBeCloseTo(250)
    expect(p.upcoming).toBe('turn left')
    expect(progress(road, { ...here, latitude: 14.605 }, b).offRoute).toBe(true)
    expect(progress(road, { ...here, longitude: 121 }, b).arrived).toBe(true)
    expect(
      progress(road, { ...here, longitude: 121, accuracy: 100 }, b).arrived,
    ).toBe(false)
  })
})

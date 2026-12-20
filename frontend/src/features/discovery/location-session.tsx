import { usePlatform } from '../platform/policy'
import { useCallback, useEffect, useState, useRef } from 'react'
import { Outlet } from 'react-router'
import type { Place } from './api'

export function LocationSession() {
  const [manual, setManual] = useState<Place | null>(null)
  const enabled = usePlatform().data?.location_enabled !== false
  const [requested, setTracking] = useState(false),
    tracking = requested && enabled
  if (requested && !enabled) setTracking(false)
  const [live, setLive] = useState<Place | null>(null)
  const [anchor, setAnchor] = useState<Place | null>(null)
  const [message, setMessage] = useState('')
  const navigating = useRef(false)

  useEffect(() => {
    if (!tracking) return
    let active = true
    let timer: number | undefined
    let nextSearch = 0
    let latest: Place
    function refreshSearch() {
      timer = undefined
      if (navigating.current) return
      nextSearch = Date.now() + 15000
      // Keep full-precision fixes on the map. Nearby searches only need a local origin.
      const latitude = Number(latest.latitude.toFixed(4))
      const longitude = Number(latest.longitude.toFixed(4))
      setAnchor((previous) =>
        previous?.latitude === latitude && previous.longitude === longitude
          ? previous
          : { name: 'Current location', latitude, longitude },
      )
    }
    const stopHidden = () => {
      if (document.hidden) {
        active = false
        setTracking(false)
        setAnchor(null)
        setLive(null)
        setMessage('Location paused. Restart it to continue.')
      }
    }
    document.addEventListener('visibilitychange', stopHidden)
    const id = navigator.geolocation.watchPosition(
      ({ coords, timestamp }) => {
        if (!active) return
        latest = {
          name: 'Current location',
          latitude: coords.latitude,
          longitude: coords.longitude,
          accuracy: coords.accuracy,
          heading: coords.heading,
          timestamp,
        }
        setLive(latest)
        setMessage('Live location is on.')
        if (timer === undefined) {
          const delay = nextSearch - Date.now()
          if (delay <= 0) refreshSearch()
          else timer = window.setTimeout(refreshSearch, delay)
        }
      },
      (error) => {
        if (!active) return
        if (latest && error?.code !== 1) {
          setLive({ ...latest, timestamp: 0 })
          setMessage('GPS signal interrupted. Waiting for a new fix.')
          return
        }
        active = false
        setTracking(false)
        setLive(null)
        setAnchor(null)
        setMessage('Location unavailable. Choose a city or search anywhere.')
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 },
    )
    return () => {
      active = false
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', stopHidden)
      navigator.geolocation.clearWatch(id)
    }
  }, [tracking])

  function startTracking() {
    navigating.current = false
    if (!enabled) {
      setMessage('Live location is currently disabled.')
      return
    }
    if (!navigator.geolocation?.watchPosition) {
      setMessage('Location unavailable. Choose a city or search anywhere.')
      return
    }
    setMessage('Finding your location…')
    setTracking(true)
  }
  const setPlace = useCallback((value: Place | null) => {
    navigating.current = false
    setTracking(false)
    setLive(null)
    setAnchor(null)
    setMessage('')
    setManual(value)
  }, [])
  return (
    <Outlet
      context={{
        place: tracking ? anchor : manual,
        live: tracking ? live : null,
        tracking,
        message,
        startTracking,
        beginGuidance: () => {
          navigating.current = true
        },
        setPlace,
      }}
    />
  )
}

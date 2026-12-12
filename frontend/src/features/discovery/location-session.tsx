import { useEffect, useState } from 'react'
import { Outlet } from 'react-router'
import type { Place } from './api'

export function LocationSession() {
  const [manual, setManual] = useState<Place | null>(null)
  const [tracking, setTracking] = useState(false)
  const [live, setLive] = useState<Place | null>(null)
  const [anchor, setAnchor] = useState<Place | null>(null)
  const [message, setMessage] = useState('')

  useEffect(() => {
    if (!tracking) return
    let active = true
    let timer: number | undefined
    let nextSearch = 0
    let latest: Place
    function refreshSearch() {
      timer = undefined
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
    const id = navigator.geolocation.watchPosition(
      ({ coords }) => {
        if (!active) return
        latest = {
          name: 'Current location',
          latitude: coords.latitude,
          longitude: coords.longitude,
        }
        setLive(latest)
        setMessage('Live location is on.')
        if (timer === undefined) {
          const delay = nextSearch - Date.now()
          if (delay <= 0) refreshSearch()
          else timer = window.setTimeout(refreshSearch, delay)
        }
      },
      () => {
        if (!active) return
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
      navigator.geolocation.clearWatch(id)
    }
  }, [tracking])

  function startTracking() {
    if (!navigator.geolocation?.watchPosition) {
      setMessage('Location unavailable. Choose a city or search anywhere.')
      return
    }
    setMessage('Finding your location…')
    setTracking(true)
  }
  function setPlace(value: Place | null) {
    setTracking(false)
    setLive(null)
    setAnchor(null)
    setMessage('')
    setManual(value)
  }
  return (
    <Outlet
      context={{
        place: tracking ? anchor : manual,
        live,
        tracking,
        message,
        startTracking,
        setPlace,
      }}
    />
  )
}

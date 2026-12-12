import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { usePlace, type Branch } from './api'

export default function BranchMap({
  rows,
  selected,
  onSelect,
  route,
}: {
  route?: [number, number][] | undefined
  rows: Branch[]
  selected?: string
  onSelect?: (id: string) => void
}) {
  const { live } = usePlace()
  const origin = useRef<L.Marker | null>(null)
  const host = useRef<HTMLDivElement>(null),
    map = useRef<L.Map | null>(null),
    markers = useRef(new Map<string, L.Marker>()),
    [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!host.current) return
    const m = L.map(host.current, { scrollWheelZoom: false })
    map.current = m
    const url =
      import.meta.env.VITE_TILE_URL ||
      'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
    const attribution =
      import.meta.env.VITE_TILE_ATTRIBUTION ||
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    const tiles = L.tileLayer(url, {
      attribution,
      maxZoom: 19,
      referrerPolicy: 'origin',
    }).addTo(m)
    tiles.on('tileerror', () => setFailed(true))
    return () => {
      m.remove()
      map.current = null
      origin.current = null
    }
  }, [])
  useEffect(() => {
    const m = map.current
    if (!m) return
    const group = L.layerGroup().addTo(m)
    const points: L.LatLngExpression[] = []
    rows.forEach((b, i) => {
      const pos: L.LatLngTuple = [b.latitude, b.longitude]
      points.push(pos)
      const label = document.createElement('span')
      label.textContent = b.name
      const marker = L.marker(pos, {
        title: b.name,
        alt: b.name,
        icon: L.divIcon({
          className: 'branch-pin',
          html: String(i + 1),
          iconSize: [30, 30],
        }),
      })
        .addTo(group)
        .bindTooltip(label)
      marker.on('click', () => onSelect?.(b.branch_id))
      markers.current.set(b.branch_id, marker)
    })
    if (origin.current) points.push(origin.current.getLatLng())
    if (points.length)
      m.fitBounds(L.latLngBounds(points), { padding: [24, 24], maxZoom: 15 })
    const pins = markers.current
    return () => {
      pins.clear()
      group.remove()
    }
  }, [rows, onSelect])
  useEffect(() => {
    const marker = selected ? markers.current.get(selected) : undefined
    if (marker) {
      marker.openTooltip()
      map.current?.panTo(marker.getLatLng())
    }
  }, [selected, rows])
  useEffect(() => {
    const m = map.current
    if (!m) return
    if (!live) {
      origin.current?.remove()
      origin.current = null
      return
    }
    const position: L.LatLngTuple = [live.latitude, live.longitude]
    if (origin.current) {
      origin.current.setLatLng(position)
    } else {
      origin.current = L.marker(position, {
        title: 'Your live location',
        alt: 'Your live location',
        icon: L.divIcon({ className: 'live-location-pin', iconSize: [18, 18] }),
      })
        .bindTooltip('Your location')
        .addTo(m)
      const bounds = L.latLngBounds([position])
      markers.current.forEach((pin) => bounds.extend(pin.getLatLng()))
      m.fitBounds(bounds, { padding: [24, 24], maxZoom: 15 })
    }
  }, [live])
  useEffect(() => {
    if (!route || !map.current) return
    const line = L.polyline(route, {
      color: '#2462af',
      weight: 5,
      className: 'driving-path',
    }).addTo(map.current)
    map.current.fitBounds(line.getBounds(), { padding: [24, 24], maxZoom: 17 })
    return () => {
      line.remove()
    }
  }, [route])
  return (
    <section aria-label="Branch map">
      {failed && (
        <p role="status">
          Map tiles unavailable. Branch addresses are listed below.
        </p>
      )}
      <div className="branch-map" ref={host} />
      {live && (
        <button
          type="button"
          className="text-action"
          onClick={() =>
            map.current?.setView([live.latitude, live.longitude], 16)
          }
        >
          Center on my location
        </button>
      )}
    </section>
  )
}

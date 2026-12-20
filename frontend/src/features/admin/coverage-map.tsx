import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import type { BranchInfo, Cell } from './monitor'

export default function CoverageMap({
  branches,
  cells,
}: {
  branches: BranchInfo[]
  cells: Cell[] | undefined
}) {
  const host = useRef<HTMLDivElement>(null),
    map = useRef<L.Map | null>(null),
    boundsKey = useRef('')
  const nav = useNavigate(),
    [failed, set] = useState(false)
  useEffect(() => {
    if (!host.current) return
    const m = L.map(host.current, { scrollWheelZoom: false }).setView(
      [12.8, 121.8],
      5,
    )
    map.current = m
    const layer = L.tileLayer(
      import.meta.env.VITE_TILE_URL ||
        'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      {
        attribution:
          import.meta.env.VITE_TILE_ATTRIBUTION ||
          '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
        maxZoom: 19,
        referrerPolicy: 'origin',
      },
    ).addTo(m)
    layer.on('tileerror', () => set(true))
    const observer = new ResizeObserver(() => m.invalidateSize())
    observer.observe(host.current)
    return () => {
      observer.disconnect()
      layer.off('tileerror')
      m.remove()
      map.current = null
      boundsKey.current = ''
    }
  }, [])
  useEffect(() => {
    const m = map.current
    if (!m) return
    const group = L.layerGroup().addTo(m),
      bounds = L.latLngBounds([])
    for (const c of cells ?? []) {
      const high = c.band === '100+',
        mid = c.band.startsWith('30')
      const point = L.latLng(c.latitude, c.longitude)
      bounds.extend(point)
      L.circle(point, {
        radius: high ? 28000 : mid ? 21000 : 14000,
        fillOpacity: 0.35,
        stroke: false,
        color: high ? '#c33935' : mid ? '#c87505' : '#087f73',
      })
        .bindTooltip(c.band + ' customers')
        .addTo(group)
    }
    for (const b of branches) {
      const point = L.latLng(b.latitude, b.longitude)
      bounds.extend(point)
      const label = b.name + ' · ' + b.status
      const icon = L.divIcon({
        className:
          'desk-pin ' +
          (b.eligible
            ? 'public'
            : b.status === 'suspended'
              ? 'suspended'
              : 'hidden-listing'),
        iconSize: [26, 26],
      })
      const marker = L.marker(point, { icon, title: label, alt: label }).addTo(
        group,
      )
      marker.getElement()?.setAttribute('aria-label', label)
      const tip = document.createElement('span')
      tip.textContent = label
      marker
        .bindTooltip(tip)
        .on('click', () =>
          nav('/admin/branches?branch=' + b.id + '&org=' + b.organization_id),
        )
    }
    const key = bounds.isValid() ? bounds.toBBoxString() : ''
    if (key && key !== boundsKey.current)
      m.fitBounds(bounds, { padding: [32, 32], maxZoom: 15, animate: false })
    boundsKey.current = key
    return () => {
      group.clearLayers()
      group.remove()
    }
  }, [branches, cells, nav])
  return (
    <>
      {failed && (
        <p role="status">
          Some map tiles could not load. Use the branch links below.
        </p>
      )}
      <div
        ref={host}
        className="coverage-map"
        role="region"
        aria-label="Pharmacy coverage"
      />
    </>
  )
}

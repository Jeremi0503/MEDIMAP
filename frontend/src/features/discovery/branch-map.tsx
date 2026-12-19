import { Maximize2, Minimize2, LocateFixed, ScanSearch } from 'lucide-react'
import { useCopy } from '../customer/language'
import { effective, positive } from './guidance'
import type { Place } from './api'
import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { usePlace, type Branch } from './api'

export default function BranchMap({
  rows,
  selected,
  onSelect,
  route,
  follow = false,
  onArea,
  navigation = false,
  productCount = 0,
}: {
  follow?: boolean
  productCount?: number
  navigation?: boolean
  onArea?: (place: Place) => void
  route?: [number, number][] | undefined
  rows: Branch[]
  selected?: string
  onSelect?: (id: string) => void
}) {
  const { live, place } = usePlace(),
    t = useCopy()
  const [expanded, expand] = useState(false)
  const frame = useRef<HTMLDialogElement>(null)
  const accuracy = useRef<L.Circle | null>(null)
  useEffect(() => {
    const node = frame.current
    node?.close()
    if (expanded) node?.showModal()
    else node?.setAttribute('open', '')
  }, [expanded])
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
    const observer = new ResizeObserver(() => m.invalidateSize())
    observer.observe(host.current)
    return () => {
      observer.disconnect()
      accuracy.current = null
      m.remove()
      map.current = null
      origin.current = null
    }
  }, [])
  useEffect(() => {
    const m = map.current
    if (!m) return
    const group = L.layerGroup().addTo(m)
    const pins = markers.current
    const points = rows.map((b) => L.latLng(b.latitude, b.longitude))
    if (origin.current) points.push(origin.current.getLatLng())
    if (!navigation && !route && points.length)
      m.fitBounds(L.latLngBounds(points), { padding: [32, 32], maxZoom: 15 })
    if (!rows.length)
      m.setView(
        place ? [place.latitude, place.longitude] : [14.5995, 120.9842],
        13,
      )
    else if (!m.getZoom()) m.setView(points[0]!, 15)
    const draw = () => {
      group.clearLayers()
      pins.clear()
      const cells = new Map<string, number[]>()
      rows.forEach((b, i) => {
        const pixel = m.project([b.latitude, b.longitude])
        const key =
          m.getZoom() >= 18 || route || b.branch_id === selected
            ? 'solo' + i
            : Math.floor(pixel.x / 56) + '/' + Math.floor(pixel.y / 56)
        const bucket = cells.get(key) ?? []
        bucket.push(i)
        cells.set(key, bucket)
      })
      const now = Date.now()
      for (const cell of cells.values()) {
        const i = cell[0]!,
          b = rows[i]!,
          pos = points[i]!
        if (cell.length > 1) {
          const bounds = L.latLngBounds(cell.map((idx) => points[idx]!))
          L.marker(bounds.getCenter(), {
            title: cell.length + ' pharmacies · zoom in',
            icon: L.divIcon({
              className: 'branch-pin cluster',
              html: String(cell.length),
              iconSize: [42, 42],
            }),
          })
            .addTo(group)
            .on('click', () =>
              m.setView(bounds.getCenter(), Math.min(18, m.getZoom() + 2)),
            )
          continue
        }
        const matches =
          b.observations?.filter((o) => positive(effective(o, now))) ?? []
        const status = b.availability
          ? effective(b, now)
          : matches.length
            ? matches.some((o) => o.availability === 'LOW_STOCK')
              ? 'LOW_STOCK'
              : 'IN_STOCK'
            : b.observations?.length &&
                b.observations.every(
                  (o) => effective(o, now) === 'OUT_OF_STOCK',
                )
              ? 'OUT_OF_STOCK'
              : b.observations?.length
                ? 'UNCONFIRMED'
                : ''
        const partial =
          productCount > 1 &&
          matches.length > 0 &&
          matches.length < productCount
        const symbol = partial
          ? '◐'
          : status === 'LOW_STOCK'
            ? '!'
            : status === 'OUT_OF_STOCK'
              ? '−'
              : status === 'UNCONFIRMED'
                ? '?'
                : status
                  ? '✓'
                  : ''
        const label = document.createElement('span')
        label.textContent =
          b.name +
          (productCount > 1
            ? ' · ' +
              matches.length +
              ' of ' +
              productCount +
              ' medicines available'
            : status
              ? ' · ' + status.replaceAll('_', ' ').toLowerCase()
              : '')
        const marker = L.marker(pos, {
          title: label.textContent,
          icon: L.divIcon({
            className:
              'branch-pin ' +
              (partial ? 'LOW_STOCK' : status) +
              (selected === b.branch_id ? ' chosen' : ''),
            html: String(i + 1) + symbol,
            iconSize: [36, 36],
          }),
        })
          .addTo(group)
          .bindTooltip(label)
        marker.on('click', () => {
          expand(false)
          onSelect?.(b.branch_id)
        })
        pins.set(b.branch_id, marker)
        if (selected === b.branch_id) marker.openTooltip()
      }
    }
    draw()
    m.on('zoomend', draw)
    let timer: number
    const expire = () => {
      const now = Date.now()
      const deadlines = rows
        .flatMap((b) => [b, ...(b.observations ?? [])])
        .map((o) => Date.parse(o.expires_at ?? ''))
        .filter((x) => x > now)
      if (deadlines.length)
        timer = window.setTimeout(
          () => {
            draw()
            expire()
          },
          Math.min(2147483647, Math.min(...deadlines) - now + 1),
        )
    }
    expire()
    return () => {
      window.clearTimeout(timer)
      m.off('zoomend', draw)
      pins.clear()
      group.remove()
    }
  }, [rows, selected, onSelect, route, navigation, place, productCount])
  useEffect(() => {
    const marker = selected ? markers.current.get(selected) : undefined
    if (marker) map.current?.panTo(marker.getLatLng())
  }, [selected, rows])
  useEffect(() => {
    const m = map.current
    if (!m) return
    if (!live) {
      accuracy.current?.remove()
      accuracy.current = null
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
        icon: L.divIcon({
          className: 'live-location-pin',
          html: '<span></span>',
          iconSize: [18, 18],
        }),
      })
        .bindTooltip('Your location')
        .addTo(m)
      const bounds = L.latLngBounds([position])
      markers.current.forEach((pin) => bounds.extend(pin.getLatLng()))
      m.fitBounds(bounds, { padding: [24, 24], maxZoom: 15 })
    }
    const node = origin.current.getElement()?.querySelector('span')
    if (node) {
      node.hidden = live.heading == null || !Number.isFinite(live.heading)
      node.style.transform = 'rotate(' + (live.heading ?? 0) + 'deg)'
    }
    if (live.accuracy != null) {
      accuracy.current ??= L.circle(position, {
        color: '#2462af',
        opacity: 0.45,
        weight: 1,
        interactive: false,
      }).addTo(m)
      accuracy.current.setLatLng(position).setRadius(live.accuracy)
    }
    if (follow) m.setView(position, 17, { animate: false })
  }, [live, follow])
  useEffect(() => {
    if (!route || !map.current) return
    const line = L.polyline(route, {
      color: '#2462af',
      weight: 5,
      className: 'driving-path',
    }).addTo(map.current)
    if (!follow)
      map.current.fitBounds(line.getBounds(), {
        padding: [24, 24],
        maxZoom: 17,
      })
    return () => {
      line.remove()
    }
  }, [route, follow])
  return (
    <section aria-label="Branch map">
      <dialog
        className="map-frame"
        aria-label="Interactive map"
        ref={frame}
        onCancel={() => expand(false)}
      >
        {failed && (
          <p role="status">
            Map tiles unavailable. Branch addresses are listed below.
          </p>
        )}
        <div className="branch-map" ref={host} />
        <div className="map-tools">
          {!navigation && (
            <button
              className="mini-action"
              aria-label={expanded ? 'Exit fullscreen' : 'Fullscreen map'}
              onClick={() => expand(!expanded)}
            >
              {expanded ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
            </button>
          )}
          {(live || place) && (
            <button
              className="mini-action"
              aria-label="Center on my location"
              onClick={() => {
                const p = live ?? place
                if (p) map.current?.setView([p.latitude, p.longitude], 16)
              }}
            >
              <LocateFixed size={18} />
            </button>
          )}
          {onArea && (
            <button
              className="mini-action"
              onClick={() => {
                const center = map.current?.getCenter()
                if (center) {
                  onArea({
                    name: 'Map center',
                    latitude: Number(center.lat.toFixed(4)),
                    longitude: Number(center.wrap().lng.toFixed(4)),
                  })
                  expand(false)
                }
              }}
            >
              <ScanSearch size={16} />
              {t('Search this area', 'Hanapin sa lugar na ito')}
            </button>
          )}
        </div>
      </dialog>
    </section>
  )
}

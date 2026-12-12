import { useEffect, useState, useId } from 'react'
import { Search, MapPin, LocateFixed, ArrowRight } from 'lucide-react'
import { useNavigate } from 'react-router'
import {
  useApi,
  useDemo,
  usePlace,
  productName,
  query,
  type Page,
  type Product,
  type Place,
} from './api'

const cities: Place[] = [
  { name: 'Manila', latitude: 14.5995, longitude: 120.9842 },
  { name: 'Quezon City', latitude: 14.676, longitude: 121.0437 },
  { name: 'Cebu City', latitude: 10.3157, longitude: 123.8854 },
  { name: 'Davao City', latitude: 7.1907, longitude: 125.4553 },
]
export function LocationSelector() {
  const { place, setPlace, tracking, startTracking, message } = usePlace()
  return (
    <div>
      <label className="control-label">
        Location <span>(optional)</span>
        <span className="search-control">
          <MapPin size={18} />
          <select
            value={place?.name ?? ''}
            onChange={(e) => {
              setPlace(cities.find((c) => c.name === e.target.value) ?? null)
            }}
          >
            <option value="">Anywhere</option>
            {cities.map((c) => (
              <option key={c.name}>{c.name}</option>
            ))}
            {place?.name === 'Current location' && (
              <option>Current location</option>
            )}
          </select>
        </span>
      </label>
      <button
        type="button"
        className="text-action"
        onClick={tracking ? () => setPlace(null) : startTracking}
      >
        <LocateFixed size={14} />{' '}
        {tracking ? 'Stop live location' : 'Use my location'}
      </button>
      {!tracking && (
        <small>Follow your position while the medicine finder is open.</small>
      )}
      {message && <small role="status">{message}</small>}
    </div>
  )
}
export function SearchBox({ initial }: { initial?: Product | undefined }) {
  const demo = useDemo(),
    nav = useNavigate(),
    id = useId()
  const [value, setValue] = useState(initial ? productName(initial) : ''),
    [chosen, choose] = useState<Product | undefined>(initial),
    [term, debounce] = useState(''),
    [expanded, expand] = useState(false),
    [active, highlight] = useState(-1),
    [hint, setHint] = useState('')
  useEffect(() => {
    const t = setTimeout(() => debounce(value.trim()), 250)
    return () => clearTimeout(t)
  }, [value])
  const ready = expanded && !chosen && term === value.trim() && term.length >= 2
  const suggestions = useApi<Page<Product>>(
    'medicines/autocomplete?' + query({ q: term, demo, page_size: 7 }),
    ready,
  )
  const options = ready ? (suggestions.data?.items ?? []) : []
  function pick(p: Product) {
    choose(p)
    setValue(productName(p))
    expand(false)
    highlight(-1)
    setHint('')
  }
  return (
    <form
      className="finder"
      onSubmit={(e) => {
        e.preventDefault()
        if (!chosen) {
          setHint(
            'Choose a medicine with its strength and form from the suggestions.',
          )
          expand(true)
          return
        }
        nav('/medicines/' + chosen.id + (demo ? '?demo=true' : ''))
      }}
    >
      <div
        className="medicine-field"
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) expand(false)
        }}
      >
        <label className="control-label" htmlFor={id}>
          Medicine name
        </label>
        <div className="search-control">
          <Search size={19} />
          <input
            id={id}
            role="combobox"
            autoComplete="off"
            aria-autocomplete="list"
            aria-expanded={ready}
            aria-controls={id + '-list'}
            aria-activedescendant={
              active >= 0 && options[active] ? id + '-' + active : undefined
            }
            placeholder="Enter generic or brand name"
            value={value}
            maxLength={chosen ? undefined : 100}
            onFocus={() => expand(true)}
            onChange={(e) => {
              setValue(e.target.value)
              choose(undefined)
              expand(true)
              highlight(-1)
              setHint('')
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') expand(false)
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault()
                expand(true)
                highlight(
                  Math.max(
                    0,
                    Math.min(
                      options.length - 1,
                      active + (e.key === 'ArrowDown' ? 1 : -1),
                    ),
                  ),
                )
              }
              if (e.key === 'Enter' && expanded && options[active]) {
                e.preventDefault()
                pick(options[active])
              }
            }}
          />
        </div>
        <div className="suggestions" hidden={!ready}>
          <ul
            id={id + '-list'}
            role="listbox"
            aria-label="Medicine suggestions"
          >
            {options.map((p, i) => (
              <li
                key={p.id}
                id={id + '-' + i}
                role="option"
                aria-selected={i === active}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(p)}
              >
                <strong>{p.generic_name}</strong>
                <small>
                  {[p.brand_name, p.strength, p.dosage_form]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              </li>
            ))}
          </ul>
          {ready && !options.length && (
            <p role="status">
              {suggestions.isError
                ? suggestions.error.message
                : suggestions.isLoading
                  ? 'Searching…'
                  : 'No matching products.'}
            </p>
          )}
        </div>
        {hint && <small role="alert">{hint}</small>}
      </div>
      <LocationSelector />
      <button className="primary-link" type="submit">
        Find pharmacies <ArrowRight size={17} />
      </button>
    </form>
  )
}

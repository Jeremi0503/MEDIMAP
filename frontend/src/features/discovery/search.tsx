import { usePlatform } from '../platform/policy'
import { useCopy } from '../customer/language'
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

const fallback: Place[] = [
  { name: 'Manila', latitude: 14.5995, longitude: 120.9842 },
  { name: 'Quezon City', latitude: 14.676, longitude: 121.0437 },
  { name: 'Cebu City', latitude: 10.3157, longitude: 123.8854 },
  { name: 'Davao City', latitude: 7.1907, longitude: 125.4553 },
]
export function LocationSelector() {
  const policy = usePlatform().data,
    cities = policy?.locations ?? fallback
  const t = useCopy()
  const { place, setPlace, tracking, startTracking, message } = usePlace()
  return (
    <div>
      <label className="control-label">
        {t('Location', 'Lokasyon')}{' '}
        <span>{t('(optional)', '(opsiyonal)')}</span>
        <span className="search-control">
          <MapPin size={18} />
          <select
            value={place?.name ?? ''}
            onChange={(e) => {
              setPlace(cities.find((c) => c.name === e.target.value) ?? null)
            }}
          >
            <option value="">{t('Anywhere', 'Kahit saan')}</option>
            {cities.map((c) => (
              <option key={c.name}>{c.name}</option>
            ))}
            {place && !cities.some((c) => c.name === place.name) && (
              <option>{place.name}</option>
            )}
          </select>
        </span>
      </label>
      {policy?.location_enabled !== false && (
        <button
          type="button"
          className="text-action"
          onClick={tracking ? () => setPlace(null) : startTracking}
        >
          <LocateFixed size={14} />{' '}
          {tracking
            ? t('Stop live location', 'Ihinto ang lokasyon')
            : t('Use my location', 'Gamitin ang lokasyon ko')}
        </button>
      )}
      {policy?.location_enabled !== false && !tracking && (
        <small>
          {t(
            'Follows you while the finder is open.',
            'Susundan ang lokasyon habang naghahanap.',
          )}
        </small>
      )}
      {message && <small role="status">{message}</small>}
    </div>
  )
}
function matchText(text: string, term: string) {
  const i = text.toLowerCase().indexOf(term.toLowerCase())
  return i < 0 ? (
    text
  ) : (
    <>
      {text.slice(0, i)}
      <mark>{text.slice(i, i + term.length)}</mark>
      {text.slice(i + term.length)}
    </>
  )
}
export function SearchBox({
  initial,
  onAdd,
}: {
  initial?: Product | undefined
  onAdd?: (p: Product) => void
}) {
  const t = useCopy()
  const [strength, setStrength] = useState(''),
    [form, setForm] = useState('')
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
    'medicines/autocomplete?' +
      query({
        q: term,
        demo,
        page_size: 7,
        strength: strength || undefined,
        form: form || undefined,
      }),
    ready,
  )
  const options = ready ? (suggestions.data?.items ?? []) : []
  const spelling = useApi<{ spelling_suggestions: string[] }>(
    'public/products/suggestions?' + query({ q: term, demo }),
    ready && !!suggestions.data && !options.length && term.length >= 3,
  )
  function pick(p: Product) {
    choose(p)
    setValue(productName(p))
    expand(false)
    highlight(-1)
    setHint('')
  }
  return (
    <form
      className={onAdd ? 'finder adding' : 'finder'}
      onSubmit={(e) => {
        e.preventDefault()
        if (!chosen) {
          setHint(
            t(
              'Choose a medicine with its strength and form from the suggestions.',
              'Pumili ng gamot na may tamang lakas at anyo mula sa listahan.',
            ),
          )
          expand(true)
          return
        }
        if (onAdd) {
          onAdd(chosen)
          choose(undefined)
          setValue('')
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
          {t('Medicine name', 'Pangalan ng gamot')}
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
            placeholder={t(
              'Enter generic or brand name',
              'Ilagay ang generic o brand',
            )}
            value={value}
            maxLength={chosen ? undefined : 100}
            onFocus={(e) => {
              expand(true)
              if (chosen) e.target.select()
            }}
            onChange={(e) => {
              setValue(e.target.value.slice(0, 100))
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
                <strong>{matchText(p.generic_name, term)}</strong>
                <small>
                  {matchText(
                    [p.brand_name, p.strength, p.dosage_form]
                      .filter(Boolean)
                      .join(' · '),
                    term,
                  )}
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
                  : t('No matching products.', 'Walang tugmang produkto.')}
            </p>
          )}
          {ready &&
            !options.length &&
            spelling.data?.spelling_suggestions.map((name) => (
              <button
                type="button"
                key={name}
                className="text-action"
                onClick={() => {
                  setValue(name)
                  highlight(-1)
                  document.getElementById(id)?.focus()
                }}
              >
                {t('Check spelling', 'Tingnan ang baybay')}: {name}
              </button>
            ))}
        </div>
        <details className="advanced">
          <summary>{t('Strength & form', 'Lakas at anyo')}</summary>
          <label>
            {t('Strength', 'Lakas')}
            <input
              maxLength={80}
              value={strength}
              onChange={(e) => {
                if (chosen) setValue(chosen.generic_name)
                setStrength(e.target.value)
                choose(undefined)
              }}
            />
          </label>
          <label>
            {t('Dosage form', 'Anyo')}
            <input
              maxLength={80}
              value={form}
              onChange={(e) => {
                if (chosen) setValue(chosen.generic_name)
                setForm(e.target.value)
                choose(undefined)
              }}
            />
          </label>
          <button
            className="text-action"
            type="button"
            onClick={() => document.getElementById(id)?.focus()}
          >
            {t('Show matches', 'Tingnan ang tugma')}
          </button>
        </details>
        {hint && <small role="alert">{hint}</small>}
      </div>
      {!onAdd && <LocationSelector />}
      <button className="primary-link" type="submit">
        {onAdd
          ? t('Add medicine', 'Idagdag')
          : t('Find pharmacies', 'Maghanap ng botika')}{' '}
        <ArrowRight size={17} />
      </button>
    </form>
  )
}

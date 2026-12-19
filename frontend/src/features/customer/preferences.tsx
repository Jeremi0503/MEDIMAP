import { useSyncExternalStore } from 'react'

function read(key: string, fallback: string) {
  try {
    return localStorage.getItem(key) ?? fallback
  } catch {
    return fallback
  }
}
const root = document.documentElement
root.lang = read('mm-language', 'en') === 'fil' ? 'fil' : 'en'
root.style.fontSize = ['112.5%', '125%'].includes(read('mm-size', ''))
  ? read('mm-size', '100%')
  : '100%'
function subscribe(callback: () => void) {
  window.addEventListener('preferences', callback)
  return () => window.removeEventListener('preferences', callback)
}
function change(key: string, value: string) {
  if (key === 'mm-language') root.lang = value
  else root.style.fontSize = value
  try {
    localStorage.setItem(key, value)
  } catch {
    /* Apply for this visit. */
  }
  window.dispatchEvent(new Event('preferences'))
}
export function Preferences() {
  const lang = useSyncExternalStore(subscribe, () => root.lang)
  const size = useSyncExternalStore(subscribe, () => root.style.fontSize)
  return (
    <div className="preference-row">
      <label>
        {lang === 'fil' ? 'Wika' : 'Language'}
        <select
          value={lang}
          onChange={(e) => change('mm-language', e.target.value)}
        >
          <option value="en">English</option>
          <option value="fil">Filipino</option>
        </select>
      </label>
      <label>
        {lang === 'fil' ? 'Laki ng teksto' : 'Text size'}
        <select
          value={size}
          onChange={(e) => change('mm-size', e.target.value)}
        >
          {['100%', '112.5%', '125%'].map((value) => (
            <option key={value}>{value}</option>
          ))}
        </select>
      </label>
    </div>
  )
}

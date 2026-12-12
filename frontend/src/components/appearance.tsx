import { useState } from 'react'

type Appearance = 'system' | 'light' | 'dark'

export function AppearanceSelect() {
  const root = document.documentElement
  const [appearance, setAppearance] = useState(
    () => root.dataset.appearance ?? 'system',
  )

  function changeAppearance(value: Appearance) {
    setAppearance(value)
    if (value === 'system') delete root.dataset.appearance
    else root.dataset.appearance = value

    try {
      if (value === 'system') localStorage.removeItem('medicinemap-appearance')
      else localStorage.setItem('medicinemap-appearance', value)
    } catch {
      // The preference still applies for the current visit.
    }
  }

  return (
    <label className="appearance">
      <span className="appearance-label">Appearance</span>
      <select
        value={appearance}
        onChange={(event) => changeAppearance(event.target.value as Appearance)}
      >
        <option value="system">System</option>
        <option value="light">Light</option>
        <option value="dark">Dark</option>
      </select>
    </label>
  )
}

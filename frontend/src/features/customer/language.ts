import { useSyncExternalStore } from 'react'

function subscribe(callback: () => void) {
  window.addEventListener('preferences', callback)
  return () => window.removeEventListener('preferences', callback)
}
export function useCopy() {
  const language = useSyncExternalStore(
    subscribe,
    () => document.documentElement.lang,
  )
  return (english: string, filipino: string) =>
    language === 'fil' ? filipino : english
}

try {
  const appearance = localStorage.getItem('medicinemap-appearance')
  if (appearance === 'light' || appearance === 'dark')
    document.documentElement.dataset.appearance = appearance
} catch {
  /* Use the system preference if storage is disabled. */
}

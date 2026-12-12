import { expect, test } from '@playwright/test'

test('select an exact demo medicine, compare branch reports and submit a correction', async ({
  page,
}) => {
  await page.route('https://tile.openstreetmap.org/**', (r) => r.abort())
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/?demo=true')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Find your medicine. Save the trip.',
  )
  const search = page.getByRole('combobox', { name: 'Medicine name' })
  await search.fill('Demo Fictional Product 01')
  await expect(
    page.getByRole('option', { name: /Demo Fictional Product 01/ }),
  ).toBeVisible()
  await search.press('ArrowDown')
  await search.press('Enter')
  await page.getByLabel('Location (optional)').selectOption('Manila')
  await page.getByRole('button', { name: 'Find pharmacies' }).click()
  const branch = page.getByRole('link', { name: 'Demo Lantern Branch' })
  await expect(branch).toBeVisible()
  await page.getByLabel('Sort by').selectOption('distance')
  await page.getByLabel('Search radius').selectOption('25')
  await page
    .getByRole('combobox', { name: 'Availability', exact: true })
    .selectOption('LOW_STOCK')
  await expect(page.getByText(/No matching branch/)).toBeVisible()
  await page
    .getByRole('combobox', { name: 'Availability', exact: true })
    .selectOption('')
  await page.getByRole('button', { name: 'Show map' }).click()
  await page.getByRole('button', { name: 'Locate marker 1' }).click()
  await expect(page.locator('.branch-card.selected')).toContainText(
    'Demo Lantern Branch',
  )
  await expect(page.getByText(/Map tiles unavailable/)).toBeVisible()
  const map = page.getByRole('region', { name: 'Branch map' })
  await expect(map).toBeVisible()
  expect((await map.boundingBox())!.y).toBeLessThan(
    (await branch.boundingBox())!.y,
  )
  await page.setViewportSize({ width: 1280, height: 900 })
  expect((await map.boundingBox())!.x).toBeLessThan(
    (await branch.boundingBox())!.x,
  )
  await branch.click()
  await page.reload()
  await expect(
    page.getByRole('heading', { name: 'Demo Lantern Branch' }),
  ).toBeVisible()
  await expect(page.getByText(/Last confirmed/)).toBeVisible()
  await expect(
    page.getByRole('link', { name: 'Get directions' }),
  ).toHaveAttribute('href', /^https:\/\/www.google.com\/maps\/dir\//)
  await page
    .getByRole('button', { name: 'Report inaccurate information' })
    .click()
  await page
    .getByLabel('What needs review?')
    .selectOption('availability_incorrect')
  await page.getByRole('button', { name: 'Send correction' }).click()
  await expect(page.getByText('Correction submitted for review.')).toBeVisible()
})

test('denied location still permits location-free search and API retry', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'geolocation', {
      value: {
        watchPosition: (_success: unknown, denied: () => void) => {
          queueMicrotask(denied)
          return 1
        },
        clearWatch: () => {},
      },
    })
  })
  await page.goto('/?demo=true')
  await page.getByRole('button', { name: 'Use my location' }).click()
  await expect(page.getByText(/Location unavailable/)).toBeVisible()
  await page
    .getByRole('combobox', { name: 'Medicine name' })
    .fill('Demo Fictional Product 02')
  await page.getByRole('option', { name: /Demo Fictional Product 02/ }).click()
  await page.route('**/api/v1/availability?*', (route) =>
    route.fulfill({ status: 503 }),
  )
  await page.getByRole('button', { name: 'Find pharmacies' }).click()
  await expect(page.getByRole('alert')).toBeVisible()
  await page.unroute('**/api/v1/availability?*')
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(
    page.getByRole('link', { name: 'Demo Lantern Branch' }),
  ).toBeVisible()
})

test('public navigation keeps the demo catalog searchable', async ({
  page,
}) => {
  await page.goto('/?demo=true')
  await page
    .getByRole('navigation', { name: 'Primary' })
    .getByRole('link', { name: 'Medicines' })
    .click()
  await expect(page).toHaveURL(/\/medicines\?demo=true$/)
  await page
    .getByRole('combobox', { name: 'Medicine name' })
    .fill('Demo Product 01')
  await page.getByRole('option', { name: /Demo Fictional Product 01/ }).click()
  await page.getByRole('button', { name: 'Find pharmacies' }).click()
  await expect(
    page.getByRole('link', { name: 'Demo Lantern Branch' }),
  ).toBeVisible()
})

test('stock badge expires on an open results page between API refreshes', async ({
  page,
}) => {
  const now = new Date('2026-01-01T00:00:00Z')
  await page.clock.install({ time: now })
  await page.route('**/api/v1/availability?*', async (route) => {
    const response = await route.fetch()
    const body = await response.json()
    body.items[0].availability = 'IN_STOCK'
    body.items[0].expires_at = new Date(now.getTime() + 10000).toISOString()
    await route.fulfill({ response, json: body })
  })
  const medicine = await page.request.get(
    '/api/v1/medicines?q=Demo%20Fictional%20Product%2001&demo=true',
  )
  const id = (await medicine.json()).items[0].id
  await page.goto('/medicines/' + id + '?demo=true')
  await expect(page.locator('.branch-card .badge.available')).toBeVisible()
  await page.clock.fastForward(11000)
  await expect(page.locator('.branch-card .badge.unconfirmed')).toBeVisible()
})

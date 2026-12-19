import { test, expect, type Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'

test.beforeEach(async ({ page }) => {
  await page.route('https://tile.openstreetmap.org/**', (r) => r.abort())
})
async function add(page: Page, n: string) {
  const name = 'Demo Fictional Product ' + n
  await page.getByRole('combobox', { name: 'Medicine name' }).fill(name)
  await page.getByRole('option', { name: new RegExp(name) }).click()
  await page.getByRole('button', { name: 'Add medicine' }).click()
}
test('guest builds an exact list, compares branches, and keeps the list without tiles', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 850 })
  await page.goto('/finder?demo=true')
  await add(page, '01')
  await add(page, '06')
  const cards = page.locator('.branch-list .branch-card')
  await expect(cards).toHaveCount(2)
  await expect(cards.first()).toContainText('out of 2 medicines available')
  await page.getByRole('button', { name: 'Fullscreen map' }).click()
  await page.getByRole('button', { name: 'Exit fullscreen' }).click()
  await page.getByRole('button', { name: 'List only' }).click()
  await cards.first().getByLabel('Compare').check()
  await cards.last().getByLabel('Compare').check()
  await page.getByRole('button', { name: 'Compare (2/3)' }).click()
  await expect(
    page.getByRole('dialog', { name: 'Compare pharmacies' }).locator('article'),
  ).toHaveCount(2)
  await page.keyboard.press('Escape')
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true)
})
test('optional account can save a list, reopen, and erase it', async ({
  page,
}) => {
  await page.goto('/account?demo=true')
  await page.getByText('Register for free').click()
  const email = randomUUID() + '@test.invalid'
  await page.getByLabel('Email', { exact: true }).fill(email)
  await page.getByLabel('Password', { exact: true }).fill(randomUUID())
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByText(email)).toBeVisible()
  await page.goto('/finder?demo=true')
  await add(page, '01')
  await page.getByRole('button', { name: 'Save medicine list' }).click()
  await expect(
    page.getByRole('button', { name: 'Remove from saved' }),
  ).toBeVisible()
  await page.goto('/saved?demo=true')
  await page.getByText('Find this list').click()
  await expect(
    page.getByRole('button', { name: /Remove Demo Fictional Product 01/ }),
  ).toBeVisible()
  await page.goto('/account?demo=true')
  await page.getByRole('button', { name: 'Delete account' }).click()
  await page
    .getByRole('dialog')
    .getByText('Delete account', { exact: true })
    .click()
  await expect(page.getByText('Customer sign in')).toBeVisible()
})
test('nearby filters, map area and Filipino preferences work on a tablet', async ({
  page,
}) => {
  await page.setViewportSize({ width: 768, height: 960 })
  await page.goto('/map?demo=true')
  await page.getByLabel('Location (optional)').selectOption('Manila')
  await expect(page.locator('.branch-card').first()).toBeVisible()
  await page.getByText('Search this area').click()
  await expect(page.getByLabel('Location (optional)')).toHaveValue('Map center')
  await page.getByLabel('Opening hours').selectOption('always')
  await expect(page.getByText(/No matching branches/)).toBeVisible()
  await page.goto('/account?demo=true')
  await page.getByLabel('Text size').selectOption('125%')
  await page.getByLabel('Language').selectOption('fil')
  await page.goto('/?demo=true')
  await expect(page.locator('html')).toHaveAttribute('lang', 'fil')
  await expect(page.getByLabel('Pangalan ng gamot')).toBeVisible()
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true)
})
test('walking navigation checks stock, follows GPS, reroutes and stops tracking', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['geolocation'])
  await context.setGeolocation({
    latitude: 14.5995,
    longitude: 120.9842,
    accuracy: 12,
  })
  const product = (
    await (
      await page.request.get(
        '/api/v1/medicines?q=Demo%20Fictional%20Product%2001&demo=true',
      )
    ).json()
  ).items[0]
  let routes = 0
  let destination: number[] = []
  await page.route(
    'https://routing.openstreetmap.de/routed-foot/**',
    async (r) => {
      routes++
      const coords = new URL(r.request().url()).pathname
        .split('/')
        .pop()!
        .split(';')
        .map((p) => p.split(',').map(Number))
      destination = coords.at(-1)!
      await r.fulfill({
        json: {
          code: 'Ok',
          routes: [
            {
              distance: 1500,
              duration: 900,
              geometry: { type: 'LineString', coordinates: coords },
              legs: [
                {
                  steps: [
                    {
                      name: 'First',
                      distance: 1000,
                      duration: 600,
                      maneuver: { type: 'depart' },
                    },
                    {
                      name: 'Second',
                      distance: 500,
                      duration: 300,
                      maneuver: { type: 'turn', modifier: 'right' },
                    },
                  ],
                },
              ],
            },
          ],
        },
      })
    },
  )
  await page.goto('/medicines/' + product.id + '?demo=true')
  await page.getByText('Use my location').click()
  await page.getByText('View driving route').first().click()
  await page.getByRole('button', { name: 'Walk', exact: true }).click()
  await page.getByText('Show walking route').click()
  await expect(page.locator('.departure')).toContainText('Last confirmed')
  await page.getByText('Start navigation').click()
  const panel = page.getByRole('dialog', { name: 'Navigation', exact: true })
  await expect(panel).toContainText('turn right')
  await context.setGeolocation({
    latitude: 14.609,
    longitude: 120.984,
    accuracy: 12,
  })
  await expect.poll(() => routes, { timeout: 20000 }).toBeGreaterThan(1)
  await context.setGeolocation({
    latitude: destination[1]!,
    longitude: destination[0]!,
    accuracy: 12,
  })
  await expect(panel).toContainText('You have arrived')
  await page.getByText('Stop navigation').click()
  await expect(page.locator('.live-location-pin')).toHaveCount(0)
  await expect(page.getByText('Use my location')).toBeVisible()
})

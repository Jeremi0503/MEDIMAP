import { expect, test } from '@playwright/test'

test('live search ranks nearby branches and updates an opt-in road route', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['geolocation'])
  await context.setGeolocation({ latitude: 14.5995, longitude: 120.9842 })
  await page.route('https://tile.openstreetmap.org/**', (r) => r.abort())
  const starts: string[] = []
  await page.route(
    'https://routing.openstreetmap.de/routed-car/**',
    async (r) => {
      const [start, end] = new URL(r.request().url()).pathname
        .split('/')
        .pop()!
        .split(';')
      starts.push(start!)
      const origin = start!.split(',').map(Number)
      const destination = end!.split(',').map(Number)
      await r.fulfill({
        json: {
          code: 'Ok',
          routes: [
            {
              distance: 3200,
              duration: 600,
              geometry: {
                type: 'LineString',
                coordinates: [origin, [120.99, 14.595], destination],
              },
            },
          ],
        },
      })
    },
  )
  const item = await page.request.get(
    '/api/v1/medicines?q=Demo%20Fictional%20Product%2001&demo=true',
  )
  await page.goto(
    '/medicines/' + (await item.json()).items[0].id + '?demo=true',
  )
  await page.getByRole('button', { name: 'Use my location' }).click()
  await expect(page.getByLabel('Sort by')).toHaveValue('distance')
  await expect(
    page.getByText('Closest matching branch by straight-line distance'),
  ).toBeVisible()
  await expect(page.locator('.live-location-pin')).toBeVisible()
  await page.getByRole('link', { name: 'View driving route' }).first().click()
  await expect(
    page.getByRole('button', { name: 'Show driving route' }),
  ).toBeVisible()
  expect(starts).toEqual([])
  await page.getByRole('button', { name: 'Show driving route' }).click()
  await expect(page.locator('.driving-path')).toBeVisible()
  await expect(page.getByText(/3.2 km by road/)).toBeVisible()
  expect(starts).toEqual(['120.9842,14.5995'])
  await context.setGeolocation({ latitude: 14.6, longitude: 120.99 })
  await expect.poll(() => starts.at(-1), { timeout: 21000 }).toBe('120.99,14.6')
  await page.getByRole('button', { name: 'Stop live location' }).click()
  await expect(page.locator('.live-location-pin')).toHaveCount(0)
  await expect(page.locator('.driving-path')).toHaveCount(0)
  await expect(
    page.getByRole('button', { name: 'Show driving route' }),
  ).toHaveCount(0)
})

test('a manual city route can fail and retry without GPS', async ({ page }) => {
  await page.route('https://tile.openstreetmap.org/**', (r) => r.abort())
  await page.route('https://routing.openstreetmap.de/routed-car/**', (r) =>
    r.fulfill({ status: 400, json: { code: 'NoRoute' } }),
  )
  const item = await page.request.get(
    '/api/v1/medicines?q=Demo%20Fictional%20Product%2001&demo=true',
  )
  await page.goto(
    '/medicines/' + (await item.json()).items[0].id + '?demo=true',
  )
  await page.getByRole('link', { name: 'Demo Lantern Branch' }).click()
  await page.getByLabel('Location (optional)').selectOption('Manila')
  await page.getByRole('button', { name: 'Show driving route' }).click()
  await expect(page.getByRole('alert')).toContainText(
    'A driving route could not be found',
  )
  await expect(page.locator('.driving-path')).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Get directions' })).toBeVisible()
  await page.getByRole('button', { name: 'Stop driving route' }).click()
  await expect(
    page.getByRole('button', { name: 'Show driving route' }),
  ).toBeVisible()
})

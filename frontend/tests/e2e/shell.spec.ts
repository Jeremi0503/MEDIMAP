import { expect, test } from '@playwright/test'

test('the mobile shell connects to the API through the frontend origin', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto('/help')

  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Help and support',
  )
  await expect(page.getByRole('status')).toHaveText(
    'Connected to the MedicineMap API.',
  )
  const response = page.waitForResponse(
    (result) => new URL(result.url()).pathname === '/api/v1/health',
  )
  await page.getByRole('button', { name: 'Check connection' }).click()
  expect((await response).ok()).toBe(true)
  await expect(page.getByRole('status')).toHaveText(
    'Connected to the MedicineMap API.',
  )
})

test('a failed connection can be retried', async ({ page }) => {
  const endpoint = '**/api/v1/health'
  await page.route(endpoint, (route) => route.fulfill({ status: 503 }))
  await page.goto('/help')

  await expect(page.getByRole('status')).toContainText('unavailable')
  await page.unroute(endpoint)
  await page.getByRole('button', { name: 'Check connection' }).click()
  await expect(page.getByRole('status')).toHaveText(
    'Connected to the MedicineMap API.',
  )
})
test('public footer opens both pilot drafts and keeps help accessible', async ({
  page,
}) => {
  await page.goto('/')
  for (const label of ['Privacy', 'Terms']) {
    await page.getByRole('link', { name: label + ' (draft)' }).click()
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/Draft/)
    await expect(
      page.getByText(/Professional review is required/),
    ).toBeVisible()
    await expect(
      page.getByRole('link', { name: 'Help and contact' }),
    ).toBeVisible()
  }
})

import { expect, test } from '@playwright/test'

test('staff switches branches and updates only the selected inventory', async ({
  page,
}) => {
  const password = process.env.MEDICINEMAP_DEMO_STAFF_PASSWORD
  if (!password)
    throw Error(
      'Provide the development seed staff password for the workspace browser test.',
    )
  await page.goto('/auth/sign-in')
  await page.getByLabel('Email', { exact: true }).fill('staff@demo.invalid')
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  const branch = page.getByLabel('Current branch')
  await branch.selectOption({ label: 'Demo Lantern Branch' })
  await expect(page.getByText('Listed products', { exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'Inventory', exact: true }).click()
  await expect(
    page.getByText('Demo Fictional Product 01', { exact: true }),
  ).toBeVisible()
  await branch.selectOption({ label: 'Demo Kite Branch' })
  await expect(
    page.getByText('Demo Fictional Product 01', { exact: true }),
  ).toHaveCount(0)
  const row = page
    .locator('.stock-row')
    .filter({ hasText: 'Demo Fictional Product 06' })
  await row.getByRole('button', { name: 'Update', exact: true }).click()
  await page.getByLabel('Track quantity').check()
  await page.getByLabel('Internal quantity').fill('2')
  await page.getByLabel('Low-stock threshold').fill('3')
  await page.getByRole('button', { name: 'Save stock report' }).click()
  await expect(row.getByText('Low stock', { exact: true })).toBeVisible()
  await page.reload()
  await expect(row.getByText('Low stock', { exact: true })).toBeVisible()
  await page.getByText('Find an approved product ID').click()
  await page
    .getByLabel('Product name', { exact: true })
    .fill('Demo Fictional Product 06')
  const identifier = await page.locator('details code').first().innerText()
  await page.getByLabel('Inventory CSV').setInputFiles({
    name: 'observations.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      'product_id,tracking_enabled,status,quantity,low_stock_threshold\n' +
        identifier +
        ',true,,0,3\n',
    ),
  })
  await page.getByRole('button', { name: 'Preview import' }).click()
  await expect(row.getByText('Low stock', { exact: true })).toBeVisible()
  page.once('dialog', (dialog) => dialog.accept())
  await page.getByRole('button', { name: 'Confirm inventory import' }).click()
  await expect(
    page.getByText('Import complete · 0 created, 1 updated.'),
  ).toBeVisible()
  await expect(row.getByText('Out of stock', { exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'Inventory history' }).click()
  await expect(page.locator('.stock-row').first()).toContainText(
    'staff@demo.invalid',
  )
  await page.getByRole('link', { name: 'Staff', exact: true }).click()
  await expect(page.getByText('Branch manager access required.')).toBeVisible()
})

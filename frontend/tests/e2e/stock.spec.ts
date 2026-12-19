import { test, expect } from '@playwright/test'

test('manager adjusts stock, links packaging, scans once and reviews a physical count', async ({
  page,
}) => {
  const password = process.env.MEDICINEMAP_DEMO_MANAGER_PASSWORD
  if (!password) throw Error('Use the local demo manager password')
  await page.goto('/auth/sign-in')
  await page.getByLabel('Email', { exact: true }).fill('manager@demo.invalid')
  await page.getByLabel('Password', { exact: true }).fill(password)
  const button = (name: string) =>
    page.getByRole('button', { name, exact: true })
  await button('Sign in').click()
  await page
    .getByLabel('Current branch')
    .selectOption({ label: 'Demo Lantern Branch' })
  await page.getByText('Listed products', { exact: true }).click()
  const product = 'Demo Fictional Product 04'
  const row = page
    .locator('.inventory-table tr.stock-row')
    .filter({ hasText: product })
  await row.getByRole('button', { name: 'Update', exact: true }).click()
  await page.getByLabel('Track quantity').check()
  await page.getByLabel('Internal quantity').fill('8')
  await button('Save stock report').click()
  await row.getByRole('button', { name: 'Packaging' }).click()
  const unit = page.getByLabel('Base unit (fixed after saving)')
  if (await unit.isEditable()) await unit.fill('pieces')
  const code = 'QA' + Date.now()
  await page.getByLabel('New barcode').fill(code)
  await page.getByLabel('Packaging', { exact: true }).fill('pack')
  await page.getByLabel('Base units per package').fill('3')
  await button('Save settings').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await row.getByRole('button', { name: 'Adjust' }).click()
  await button('+5').click()
  await button('Confirm add · 5 pieces').click()
  await expect(row).toContainText('13 pieces')
  await page.getByRole('link', { name: 'Barcode Scanner' }).click()
  await page.getByLabel('Scan mode').selectOption('outgoing')
  const input = page.getByLabel('Barcode · USB or manual')
  for (let n = 0; n < 2; n++) {
    await input.fill(code)
    await input.press('Enter')
    await expect(page.locator('.stock-row')).toHaveCount(1)
  }
  await expect(page.getByText(/Already scanned/)).toBeVisible()
  page.once('dialog', (d) => d.accept())
  await button('Confirm outgoing').click()
  await expect(page.getByText(/Stock recorded/)).toBeVisible()
  await page.getByRole('link', { name: 'Stocktaking', exact: true }).click()
  await button('Start stocktaking').click()
  const doc = page.locator('.document').first()
  await doc.getByText('Add physical count').click()
  await doc.getByRole('button', { name: new RegExp(product) }).click()
  await doc.getByLabel(/Physical count/).fill('9')
  await doc.getByRole('button', { name: 'Add line' }).click()
  await expect(doc).toContainText('Difference -1')
  page.once('dialog', (d) => d.accept())
  await doc.getByRole('button', { name: 'Approve corrections' }).click()
  await expect(doc).toContainText('completed')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/pharmacy/inventory')
  await expect(row).toContainText('9 pieces')
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390)
})

test('confirmed partial deliveries create lots and quarantine removes usable stock', async ({
  page,
}) => {
  const password = process.env.MEDICINEMAP_DEMO_MANAGER_PASSWORD
  if (!password) throw Error('Use the local demo manager password')
  const button = (name: string) =>
    page.getByRole('button', { name, exact: true })
  const nav = (name: string) =>
    page.getByRole('link', { name, exact: true }).click()
  await page.goto('/auth/sign-in')
  await page.getByLabel('Email', { exact: true }).fill('manager@demo.invalid')
  await page.getByLabel('Password', { exact: true }).fill(password)
  await button('Sign in').click()
  await page
    .getByLabel('Current branch')
    .selectOption({ label: 'Demo Willow Branch' })
  await nav('Inventory')
  const name = 'Demo Fictional Product 25',
    row = page
      .locator('.inventory-table tr.stock-row')
      .filter({ hasText: name })
  await expect(row).toBeVisible()
  if (await row.getByRole('button', { name: 'Update', exact: true }).count()) {
    await row.getByRole('button', { name: 'Update', exact: true }).click()
    await page.getByLabel('Track quantity').check()
    await page.getByLabel('Internal quantity').fill('0')
    await button('Save stock report').click()
    await expect(row.getByRole('button', { name: 'Adjust' })).toBeVisible()
  }
  await nav('Suppliers')
  await button('Add supplier').click()
  const supplier = 'Test supplier ' + Date.now()
  await page.getByLabel('Supplier name').fill(supplier)
  await page.getByLabel('Contact information').fill('Fictional test contact')
  await page.getByLabel(/Delivery lead time/).fill('5')
  await page.getByRole('button', { name: new RegExp(name) }).click()
  await button('Save supplier').click()
  await expect(page.getByText(supplier, { exact: true })).toBeVisible()
  await nav('Purchase Orders')
  await button('New purchase order').click()
  await page
    .getByRole('combobox', { name: 'Supplier', exact: true })
    .selectOption({ label: supplier })
  const day = (offset: number) =>
    new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10)
  await page.getByLabel('Expected delivery').fill(day(3))
  await page.getByRole('button', { name: new RegExp(name) }).click()
  await page.getByLabel(/Requested quantity/).fill('15')
  await button('Add line').click()
  await button('Save draft').click()
  const doc = page.locator('.document').filter({ hasText: supplier })
  await expect(doc).toContainText('0 / 15 received')
  page.once('dialog', (d) => d.accept())
  await doc.getByRole('button', { name: 'Approve order' }).click()
  await doc.getByRole('button', { name: 'Receive' }).click()
  await page.getByLabel(/Actually received/).fill('5')
  await page.getByLabel('Receive as a new lot').check()
  await page.getByLabel('Lot number').fill(supplier)
  await page.getByLabel('Expiration', { exact: true }).fill(day(10))
  await page.getByLabel('Date received').fill(day(-1))
  await button('Confirm received stock').click()
  await expect(doc).toContainText('5 / 15 received')
  await expect(doc).toContainText('partial')
  await nav('Expiration Monitoring')
  const lot = page.locator('.stock-row').filter({ hasText: supplier })
  await lot.getByLabel('Disposition').selectOption('quarantined')
  page.once('dialog', (d) => d.accept('Test hold'))
  await lot.getByRole('button', { name: 'Apply' }).click()
  await expect(
    lot.locator('small').filter({ hasText: 'quarantined' }),
  ).toBeVisible()
  await nav('Inventory')
  await expect(row).toContainText('0 units')
  await expect(row).toContainText('Out of stock')
})

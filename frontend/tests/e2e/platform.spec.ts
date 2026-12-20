import { test, expect, type Page } from '@playwright/test'
import { workspaceLinks } from '../../src/components/navigation'

async function signIn(page: Page, role: 'manager' | 'admin' | 'staff') {
  const password =
    process.env['MEDICINEMAP_DEMO_' + role.toUpperCase() + '_PASSWORD']
  if (!password)
    throw Error('Provide the corresponding development seed password')
  await page.goto('/auth/sign-in')
  await page.getByLabel('Email', { exact: true }).fill(role + '@demo.invalid')
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await page.waitForURL(role === 'admin' ? '**/admin' : '**/pharmacy')
}

test('administrator drills into a map marker, reviews health and withdraws a private notice', async ({
  page,
}) => {
  await page.route('https://tile.openstreetmap.org/**', (r) => r.abort())
  await signIn(page, 'admin')
  await page.getByRole('link', { name: /Public branches/ }).click()
  await page.getByLabel('Show aggregate restock demand').check()
  await expect(
    page.getByText(/No group meets the privacy minimum/),
  ).toBeVisible()
  await page.locator('.desk-pin').first().click()
  await expect(page.getByText('Private verification documents')).toBeVisible()
  await page.getByRole('link', { name: 'System Health' }).click()
  await expect(page.getByText('Ready', { exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'Announcements' }).click()
  const title = 'Fictional bulletin ' + Date.now()
  await page.getByLabel('Title', { exact: true }).fill(title)
  await page.getByLabel('Message', { exact: true }).fill('Internal sample only')
  const manila = (offset: number) =>
    new Date(Date.now() + (8 + offset) * 3600000).toISOString().slice(0, 16)
  await page.getByLabel('Starts (PHT)').fill(manila(-1))
  await page.getByLabel('Ends (PHT)').fill(manila(1))
  page.on('dialog', (d) => d.accept())
  await page.getByRole('button', { name: 'Schedule notice' }).click()
  const notice = page.locator('.platform-notice').filter({ hasText: title })
  await expect(notice).toBeVisible()
  expect(
    await (await page.request.get('/api/v1/platform?demo=true')).text(),
  ).not.toContain(title)
  await page
    .locator('article')
    .filter({ hasText: title })
    .getByRole('button', { name: 'Withdraw notice' })
    .click()
  await expect(notice).toHaveCount(0)
})

test('offline recovery hides stock and keeps only the static fallback and app icons', async ({
  page,
  context,
}) => {
  await signIn(page, 'manager')
  await expect(page.getByText('Listed products', { exact: true })).toBeVisible()
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  await expect
    .poll(() =>
      page.evaluate(() => Boolean(navigator.serviceWorker.controller)),
    )
    .toBe(true)
  const contents = await page.evaluate(async () => {
    const paths = await Promise.all(
      (await caches.keys()).map(async (k) =>
        (await (await caches.open(k)).keys()).map(
          (r) => new URL(r.url).pathname,
        ),
      ),
    )
    return paths.flat().sort()
  })
  expect(contents).toEqual([
    '/medicine-192.png',
    '/medicine-512.png',
    '/medicine-mask.png',
    '/offline.html',
  ])
  await context.setOffline(true)
  await expect(page.getByRole('heading', { name: /offline/ })).toBeVisible()
  await expect(page.getByText('Listed products', { exact: true })).toHaveCount(
    0,
  )
  await context.setOffline(false)
  await expect(page.getByText('Listed products', { exact: true })).toBeVisible()
  await context.setOffline(true)
  await page.reload()
  await expect(
    page.getByText(/Inventory\s+is unavailable offline/),
  ).toBeVisible()
  await context.setOffline(false)
  await page.getByRole('link', { name: 'Try again' }).click()
  await expect(page.getByText('Listed products', { exact: true })).toBeVisible()
})

test('an open customer result follows an actual staff update', async ({
  browser,
  page,
}) => {
  test.setTimeout(50000)
  await signIn(page, 'staff')
  await page
    .getByLabel('Current branch')
    .selectOption({ label: 'Demo Kite Branch' })
  await page.getByRole('link', { name: 'Inventory', exact: true }).click()
  const name = 'Demo Fictional Product 07'
  const row = page.locator('.stock-row').filter({ hasText: name })
  await expect(row).toBeVisible()
  const guest = await browser.newPage({ baseURL: new URL(page.url()).origin })
  try {
    await guest.goto('/?demo=true')
    const search = guest.getByRole('combobox', { name: 'Medicine name' })
    await search.fill(name)
    await guest
      .getByRole('option', { name: new RegExp(name) })
      .first()
      .click()
    await guest.getByRole('button', { name: 'Find pharmacies' }).click()
    await expect(
      guest.getByRole('link', { name: 'Demo Kite Branch' }),
    ).toBeVisible()
    const low = await row.getByText('Low stock', { exact: true }).isVisible()
    const target = low ? 'Out of stock' : 'Low stock'
    await row.getByRole('button', { name: 'Update', exact: true }).click()
    await page.getByLabel('Track quantity').check()
    await page.getByLabel('Internal quantity').fill(low ? '0' : '1')
    await page.getByLabel('Low-stock threshold').fill('3')
    await page.getByRole('button', { name: 'Save stock report' }).click()
    await expect(row.getByText(target, { exact: true })).toBeVisible()
    await expect(guest.getByText(target, { exact: true }).first()).toBeVisible({
      timeout: 24000,
    })
  } finally {
    await guest.close()
  }
})

test('public and signed-in dashboard routes fit all pilot widths', async ({
  page,
}) => {
  test.setTimeout(200000)
  await page.route('https://tile.openstreetmap.org/**', (r) => r.abort())
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('response', (r) => {
    if (r.status() >= 500 && r.url().includes('/api/'))
      errors.push(r.url().split('?')[0] ?? 'server error')
  })
  const medicine = (
    await (await page.request.get('/api/v1/medicines?demo=true&q=Demo')).json()
  ).items[0]
  const branch = (
    await (await page.request.get('/api/v1/public/branches?demo=true')).json()
  ).items[0]
  const widths = [320, 375, 390, 430, 768, 1024, 1366, 1920]
  for (const area of ['public', 'pharmacy', 'admin'] as const) {
    if (area !== 'public')
      await signIn(page, area === 'pharmacy' ? 'manager' : 'admin')
    const pages =
      area === 'public'
        ? [
            '/',
            '/medicines',
            '/pharmacies',
            '/finder',
            '/map',
            '/saved',
            '/account',
            '/about',
            '/help',
            '/terms',
            '/privacy',
            '/auth/sign-in',
            '/medicines/' + medicine.id,
            '/pharmacies/' + branch.id,
          ]
        : workspaceLinks[area].map(([path]) => path)
    for (const path of pages) {
      await page.goto(path + (area === 'public' ? '?demo=true' : ''))
      await expect(
        page.getByRole('heading', { level: 1 }).first(),
      ).toBeVisible()
      await page.evaluate(() => document.fonts.ready)
      await page.waitForTimeout(210)
      for (const width of widths) {
        await page.setViewportSize({ width, height: 850 })
        await page.emulateMedia({
          colorScheme: width % 2 === 0 && width !== 320 ? 'dark' : 'light',
        })
        const overflow = await page.evaluate(async () => {
          await new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(resolve)),
          )
          return document.documentElement.scrollWidth - window.innerWidth
        })
        if (overflow > 0) errors.push(path + ' at ' + width + ' by ' + overflow)
      }
    }
  }
  expect(errors).toEqual([])
})

test('admin records private evidence and recalls a fictional catalog record', async ({
  page,
}) => {
  test.setTimeout(45000)
  await signIn(page, 'admin')
  page.on('dialog', (d) => d.accept())
  const button = (name: string) =>
    page.getByRole('button', { name, exact: true })
  await page.getByRole('link', { name: 'Branches', exact: true }).click()
  await button('Review application').first().click()
  await page.getByText('Private verification documents').click()
  const id = String(Date.now())
  const label = 'Demo image ' + id
  await page.getByLabel('Document label').fill(label)
  await page
    .getByLabel('Redacted image')
    .setInputFiles('public/medicine-192.png')
  await button('Add private document').click()
  const doc = page.locator('article').filter({ hasText: label })
  await doc.getByRole('button', { name: 'View private document' }).click()
  await doc.getByLabel('Review note').fill('Demo image only')
  await doc.getByRole('button', { name: 'Save document review' }).click()
  await expect(doc).toContainText('insufficient')
  await page.getByRole('link', { name: 'Medicine Catalog' }).click()
  await button('New product').click()
  const name = 'Demo control ' + id
  const fields = {
    'generic name': name,
    strength: 'Demo strength',
    'dosage form': 'Demo form',
    'active ingredients': 'Fictional sample',
    classification: 'Demo only',
  }
  for (const [key, value] of Object.entries(fields))
    await page.getByLabel(key, { exact: true }).fill(value)
  await button('Create draft product').click()
  await page.getByLabel('Search', { exact: true }).fill(name)
  await button('Apply filters').click()
  await page
    .locator('article')
    .filter({ hasText: name })
    .getByRole('button', { name: 'Manage product' })
    .click()
  await page.getByText('Recall management').click()
  const recall = page
    .locator('details')
    .filter({ hasText: 'Recall management' })
  await recall.getByLabel('Change reason').fill('Simulated recall')
  await button('Recall and unlist').click()
  await expect(page.getByText(/Recall active/)).toBeVisible()
  await expect(button('Approve product')).toHaveCount(0)
  await page.getByText('Product history').click()
  await expect(page.getByText(/catalog.recalled/)).toBeVisible()
})

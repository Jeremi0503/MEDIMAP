import { expect, test } from '@playwright/test'
test('admin reviews a branch and the public listing follows the decision', async ({
  page,
}) => {
  await page.goto('/admin')
  await expect(
    page.getByRole('link', { name: 'Administrator sign in' }),
  ).toBeVisible()
  await page.getByRole('link', { name: 'Administrator sign in' }).click()
  await page.getByLabel('Email', { exact: true }).fill('admin@demo.invalid')
  const password = process.env.MEDICINEMAP_DEMO_ADMIN_PASSWORD
  if (!password) throw Error('Set the development admin seed password')
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(
    page.getByText('Approved products', { exact: true }),
  ).toBeVisible()
  await page.getByRole('link', { name: 'Branches', exact: true }).click()
  const name = 'Demo Willow Branch'
  await page
    .locator('article')
    .filter({ hasText: name })
    .getByRole('button', { name: 'Review application' })
    .click()
  page.on('dialog', (d) => d.accept())
  async function decide(status: string) {
    await page
      .getByRole('combobox', { name: 'Decision', exact: true })
      .selectOption(status)
    await page
      .getByLabel('Decision reason')
      .fill('Fictional branch browser review')
    await page
      .getByRole('button', {
        name: 'Record ' + status.replace('_', ' ') + ' decision',
      })
      .click()
    await expect(
      page.getByText(status + ' · License reference', { exact: false }),
    ).toBeVisible()
  }
  const directory = async () => {
    const r = await page.request.get('/api/v1/public/branches?demo=true')
    return (await r.json()).items.map((b: { name: string }) => b.name)
  }
  await decide('under_review')
  expect(await directory()).not.toContain(name)
  await decide('verified')
  expect(await directory()).toContain(name)
  await page.getByRole('link', { name: 'Audit logs' }).click()
  await expect(
    page.getByText('verification.verified', { exact: true }).first(),
  ).toBeVisible()
})

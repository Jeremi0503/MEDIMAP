import { expect, test } from '@playwright/test'
test('mobile navigation opens with keyboard and reaches the protected inventory page', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto('/pharmacy')
  const menu = page.getByRole('button', { name: 'Open navigation' })
  await menu.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(menu).toBeFocused()
  await menu.click()
  await page.getByRole('link', { name: 'Inventory', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Inventory')
  await expect(page.getByRole('link', { name: 'Portal sign in' })).toBeVisible()
  await expect(page.locator('main')).toBeFocused()
})
test('component preview supports filtering, pagination and confirmed reset', async ({
  page,
}) => {
  await page.goto('/design-system')
  await page.getByRole('button', { name: 'Next page' }).click()
  await expect(page.getByRole('cell', { name: 'Unconfirmed' })).toBeVisible()
  await page.getByLabel('Filter example labels').fill('absent')
  await expect(
    page.getByRole('heading', { name: 'No matching labels' }),
  ).toBeVisible()
  await page.getByRole('button', { name: 'Reset preview' }).click()
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Reset', exact: true })
    .click()
  await expect(page.getByLabel('Filter example labels')).toHaveValue('')
  await expect(page.getByText('Preview reset.')).toBeVisible()
})
test('public, pharmacy, admin and sign-in routes fit narrow and wide screens', async ({
  page,
}) => {
  for (const width of [320, 768, 960, 961, 1280, 1920]) {
    await page.setViewportSize({ width, height: 800 })
    for (const path of [
      '/',
      '/auth/sign-in',
      '/admin/verifications',
      '/pharmacy/branches',
    ]) {
      await page.goto(path)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await expect(page.getByLabel('Appearance')).toBeVisible()
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true)
    }
  }
})

test('appearance follows the system and saves user choices across layouts', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 700 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/')

  const appearance = page.getByLabel('Appearance')
  const background = () =>
    page
      .locator('body')
      .evaluate((body) => getComputedStyle(body).backgroundColor)
  await expect(appearance).toHaveValue('system')
  const darkBackground = await background()

  await appearance.focus()
  await page.keyboard.press('End')
  await expect(appearance).toHaveValue('dark')
  await page.emulateMedia({ colorScheme: 'light' })
  expect(await background()).toBe(darkBackground)

  await page.getByRole('button', { name: 'Open navigation' }).click()
  await page.getByRole('link', { name: 'Portal sign in' }).click()
  await expect(appearance).toHaveValue('dark')
  await expect(page.getByRole('textbox', { name: 'Email' })).toHaveCSS(
    'background-color',
    'rgb(23, 38, 39)',
  )
  await appearance.selectOption('light')
  const lightBackground = await background()
  expect(lightBackground).not.toBe(darkBackground)

  await page.emulateMedia({ colorScheme: 'dark' })
  await page.reload()
  await expect(appearance).toHaveValue('light')
  expect(await background()).toBe(lightBackground)
  await appearance.selectOption('system')
  expect(await background()).toBe(darkBackground)
  await page.emulateMedia({ colorScheme: 'light' })
  expect(await background()).toBe(lightBackground)
})

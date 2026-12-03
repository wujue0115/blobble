import { test, expect } from '@playwright/test'

test('pours a bowl of soup', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('h1')).toHaveText('Blobble')
  await expect(page.locator('canvas.soup')).toBeVisible()
})

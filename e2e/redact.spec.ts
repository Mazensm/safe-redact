import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'

test('finds PII in the sample, exports a PDF with no text left in it', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))

  await page.goto('./')
  await page.getByRole('button', { name: /sample bank letter/i }).click()
  await expect(page.locator('.page canvas')).toHaveCount(2)

  await page.getByLabel('Also find these words').fill('Jordan Lee')
  await page.getByRole('button', { name: 'Find & mark' }).click()
  await expect(page.locator('#find-result')).toContainText('2 emails, 2 phones, 1 SSN, 2 cards')

  // Draw one manual box on page 1.
  const overlay = page.locator('.overlay').first()
  const box = (await overlay.boundingBox())!
  await page.mouse.move(box.x + box.width * 0.1, box.y + box.height * 0.7)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.73, { steps: 4 })
  await page.mouse.up()
  const before = Number(await page.locator('#count').textContent())

  // Undo removes it again.
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.locator('#count')).toHaveText(String(before - 1))

  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export redacted file' }).click()
  const file = await (await download).path()
  await expect(page.locator('#status')).toContainText('Verified')

  const bytes = await readFile(file)
  const raw = bytes.toString('latin1')
  expect(raw.startsWith('%PDF')).toBe(true)
  // No fonts means no text layer; the original author and the redacted values are gone.
  expect(raw).not.toContain('/Font')
  expect(raw).not.toContain('Jordan')
  expect(errors).toEqual([])
})

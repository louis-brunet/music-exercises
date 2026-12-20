import { expect, test } from '@playwright/test';
import { collectPageErrors } from './helpers.mjs';

test('aligned slurred take detects all notes including the soft 14th-note C4', async ({ page }) => {
  const errors = collectPageErrors(page);
  await page.goto('/');

  await page.getByRole('button', { name: /start exercise/i }).click();
  await expect(page.locator('.results')).toBeVisible({ timeout: 30_000 });

  const rows = page.locator('.note-row');
  await expect(rows).toHaveCount(15);
  for (let index = 0; index < 15; index++) {
    const played = (await rows.nth(index).locator('span').nth(0).textContent())?.trim() ?? '';
    expect(played).not.toBe('—');
  }
  // Row 14 is written D4 / concert C4; it is soft with mean clarity ~0.49 in pYIN notes.
  await expect(rows.nth(13).locator('span').nth(0)).toHaveText('C4');
  await expect(page.locator('.extra-summary')).toHaveText(/^Extra notes: 0\b/);
  await expect(page.locator('.result-badge')).toHaveText('KEEP PRACTISING');
  await expect(page.locator('.results h2')).toHaveText('Practice results');
  expect(errors).toEqual([]);
});

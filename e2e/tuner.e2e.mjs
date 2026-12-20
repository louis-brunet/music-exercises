import { expect, test } from '@playwright/test';
import { collectPageErrors } from './helpers.mjs';

test('live tuner reads notes from the raw recording fixture', async ({ page }) => {
  const errors = collectPageErrors(page);
  await page.goto('/');

  await page.getByRole('button', { name: 'ENABLE MICROPHONE' }).click();
  await expect(page.locator('.mic-status')).toHaveText('● LIVE');

  await expect(page.locator('.tuner-note.reliable')).toBeVisible({ timeout: 15_000 });
  const note = (await page.locator('.tuner-note strong').textContent())?.trim() ?? '';
  expect(['C4', 'D4', 'E4', 'F4', 'G4', 'A4', 'B4', 'C5']).toContain(note);

  const cents = (await page.locator('.tuner-note span').textContent())?.trim() ?? '';
  expect(cents).toMatch(/^[+-]?\d+ cents$/);
  const frequencyText = (await page.locator('.frequency strong').textContent())?.trim() ?? '';
  const frequency = Number.parseFloat(frequencyText);
  expect(Number.isFinite(frequency)).toBe(true);
  expect(frequency).toBeGreaterThan(200);
  expect(frequency).toBeLessThan(550);
  await expect(page.locator('.tuner-indicator')).not.toHaveClass(/unreliable/);
  expect(errors).toEqual([]);
});

test('manual finish evaluates a take and saves a result', async ({ page }) => {
  const errors = collectPageErrors(page);
  await page.goto('/');

  await page.getByRole('button', { name: /start exercise/i }).click();
  await expect(page.getByRole('button', { name: /finish session/i })).toBeVisible();
  await expect(page.locator('.score-footer')).toContainText('1 / 15', { timeout: 10_000 });
  await page.waitForTimeout(2000);
  await page.getByRole('button', { name: /finish session/i }).click();

  await expect(page.locator('.results')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.note-row')).toHaveCount(15);
  await expect(page.locator('.history-row')).toHaveCount(1);
  const played = await page
    .locator('.note-row span')
    .evaluateAll((cells) =>
      cells.filter((_, index) => index % 4 === 0).map((cell) => cell.textContent.trim()),
    );
  expect(played.some((text) => text !== '—')).toBe(true);
  expect(errors).toEqual([]);
});

import { expect, test } from '@playwright/test';
import { collectPageErrors } from './helpers.mjs';

test('aligned missing-notes take reports missing rows, extras and persists the result', async ({
  page,
}) => {
  const errors = collectPageErrors(page);
  await page.goto('/');

  // Start directly from mic-off so fake playback starts near the app's origin clock.
  await page.getByRole('button', { name: /start exercise/i }).click();
  await expect(page.locator('.results')).toBeVisible({ timeout: 30_000 });

  const rows = page.locator('.note-row');
  await expect(rows).toHaveCount(15);
  for (let index = 0; index < 15; index++) {
    const cells = await rows.nth(index).locator('span').allTextContents();
    if (index >= 5 && index <= 10) {
      expect(cells).toEqual(['—', '—', '—', 'red', 'missing']);
    } else {
      expect(cells[0]).not.toBe('—');
      expect(cells[1]).toMatch(/^[+-]?\d+¢$/);
      expect(cells[2]).not.toBe('—');
      expect(['green', 'orange', 'red']).toContain(cells[3]);
      expect(['green', 'orange', 'red']).toContain(cells[4]);
    }
  }
  await expect(page.locator('.extra-summary')).toHaveText(/^Extra notes: 0\b/);
  await expect(page.locator('.result-badge')).toHaveText('KEEP PRACTISING');
  await expect(page.locator('.results h2')).toHaveText('Practice results');
  await expect(page.locator('.history-row')).toHaveCount(1);

  const saved = await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = globalThis.indexedDB.open('trumpet-practice-lab');
      request.onsuccess = () => {
        resolve(request.result);
      };
      request.onerror = () => {
        reject(request.error);
      };
    });
    const results = await new Promise((resolve, reject) => {
      const request = db.transaction('results', 'readonly').objectStore('results').getAll();
      request.onsuccess = () => {
        resolve(request.result);
      };
      request.onerror = () => {
        reject(request.error);
      };
    });
    return results.map((result) => ({
      noteCount: result.notes.length,
      extraCount: result.extraOnsetsMs.length,
      allGreen: result.allGreen,
      audioSize: result.audio?.size ?? 0,
    }));
  });
  expect(saved).toEqual([
    { noteCount: 15, extraCount: 0, allGreen: false, audioSize: expect.any(Number) },
  ]);
  expect(saved[0].audioSize).toBeGreaterThan(0);
  expect(errors).toEqual([]);

  // Drill-down: hover or click a note group to see that note's individual results.
  // After a take the active note is the last one, so index 6 carries the played class.
  const missingGroup = page.locator('.vf-note--played').nth(6);
  await missingGroup.hover();
  await expect(page.locator('.note-detail')).toContainText('missing');
  await expect(page.locator('.note-detail')).toContainText('—');
  await page.locator('.score-head').hover();
  await expect(page.locator('.note-detail')).toContainText('missing');
  await missingGroup.click();
  await expect(page.locator('.note-detail')).toContainText('missing');
  await page.locator('.score-head').hover();
  await expect(page.locator('.note-detail')).toContainText('missing');

  await page.reload();
  await expect(page.locator('.history-row')).toHaveCount(1);
  await expect(page.locator('.history-row')).toContainText('100 BPM');
  await expect(page.locator('.history-row')).toContainText('In progress');
});

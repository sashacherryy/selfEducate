import { expect, test } from '@playwright/test';

/**
 * Автоматична перевірка контенту: для кожного завдання з кодом у браузерній пісочниці
 * еталон має пройти всі тести, а стартовий код — ні (інакше тести нічого не перевіряють).
 */
test('еталони проходять, заготовки падають', async ({ page }) => {
  test.setTimeout(20 * 60_000);
  await page.goto('/verify');
  const status = page.getByTestId('verify-status');
  await expect(status).toHaveAttribute('data-status', /done|error/, { timeout: 19 * 60_000 });
  const failedRows = await page.locator('tr[data-ok="false"]').evaluateAll((rows) => rows.map((r) => (r as HTMLElement).innerText.replace(/\s+/g, ' ').slice(0, 600)));
  expect(failedRows, failedRows.join('\n')).toEqual([]);
  await expect(status).toHaveAttribute('data-status', 'done');
  expect(Number(await status.getAttribute('data-total'))).toBeGreaterThan(0);
});

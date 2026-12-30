// LIVE NETWORK TESTS (Playwright).
// Skipped in a normal `npm run test:e2e`. Run with:
//   LIVE_TESTS=1 npm run test:e2e:live
import { test, expect } from '@playwright/test';

test.describe('live free services', () => {
  test.skip(process.env.LIVE_TESTS !== '1', 'Live network tests: run with LIVE_TESTS=1 npm run test:e2e:live');

  test('real generation through the live free providers (no stubs)', async ({ page }) => {
    test.setTimeout(320_000);
    const consoleErrors: string[] = [];
    page.on('pageerror', (error) => consoleErrors.push(error.message));

    await page.goto('/projects/lawha/');
    await page.locator('#prompt-en').fill('a cozy library with warm lamps and old wooden shelves, digital painting');
    await page.locator('#size-presets .preset[data-size="square"]').click();
    await page.locator('#generate-btn').click();

    const card = page.locator('.result-card').first();
    const errorPanel = page.locator('#error-panel');
    // Wait until either an image card appears or the error panel is shown.
    await expect
      .poll(async () => (await page.locator('.result-card').count()) > 0 || (await errorPanel.isVisible()), { timeout: 240_000 })
      .toBe(true);
    if (await errorPanel.isVisible()) {
      throw new Error(`Live generation failed: ${await errorPanel.innerText()}`);
    }

    await expect
      .poll(async () => card.locator('img').evaluate((img) => (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth > 0), {
        timeout: 20_000,
      })
      .toBe(true);

    const provider = await card.getAttribute('data-provider');
    const seed = await card.getAttribute('data-seed');
    const meta = await card.locator('.card-meta').innerText();
    console.log(`[live e2e] real image generated: provider=${provider} seed=${seed} meta="${meta}"`);
    expect(['pollinations', 'huggingface-space']).toContain(provider);
    await page.screenshot({ path: 'e2e-output/live-generation.png', fullPage: true });
    expect(consoleErrors).toEqual([]);
  });

  test('real Arabic translation through MyMemory (skips only when its daily limit is reached)', async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto('/projects/lawha/');
    await page.locator('#prompt-ar').fill('قطة جميلة تجلس على سجادة شرقية');
    await page.locator('#translate-btn').click();

    // Wait until the English box is filled or a final (non "in progress") status is shown.
    await expect
      .poll(
        async () => {
          const english = await page.locator('#prompt-en').inputValue();
          const status = await page.locator('#translate-status').innerText();
          return english.length > 0 || (status.length > 0 && !status.includes('جاري الترجمة'));
        },
        { timeout: 45_000 },
      )
      .toBe(true);

    const english = await page.locator('#prompt-en').inputValue();
    const status = await page.locator('#translate-status').innerText();
    console.log(`[live e2e] translation status="${status}" english="${english}"`);
    if (!english && status.includes('حدّها اليوم')) {
      test.skip(true, 'MyMemory daily limit reached on this network');
      return;
    }
    expect(english.toLowerCase()).toContain('cat');
  });
});

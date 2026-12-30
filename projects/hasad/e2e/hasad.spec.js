// End-to-end tests for Hasad:
//  1. the MV3 extension in headless Chromium (scan, filter, download, retry, zip)
//  2. the login-wall check
//  3. the side panel page
//  4. the fallback page and the bookmarklet
import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import {
  OTHER, ROOT, prepareTestExtension, launchWithExtension, walkFiles, watchErrors,
} from './helpers.mjs';
import { imageBytes } from '../scripts/fixtures.mjs';
import { readZip } from '../tests/helpers/read-zip.js';

const OUTPUT = path.join(ROOT, 'e2e-output');
fs.mkdirSync(OUTPUT, { recursive: true });

const VISIBLE_ON_PAGE = [
  'og-1200x630.png', 'photo-800x600.png', 'large-1600x1000.png', 'pic-large-1200x800.png',
  'lazy-1000x700.png', 'missing-700x500.png', 'flaky-720x480.png',
  'band-900x500.png', 'bg-1280x720.png', 'card-640x480.png', 'svgimg-500x260.png',
];

const card = (name) => `.shot[data-url$="${name}"]`;

test.describe.configure({ mode: 'serial' });

test('login page: plain message and scanning stops', async () => {
  const extensionDir = prepareTestExtension();
  const { context, popupUrl } = await launchWithExtension(extensionDir);
  try {
    const loginPage = await context.newPage();
    await loginPage.goto(`${OTHER}/__hasad__/login.html`);
    await loginPage.waitForLoadState('load');

    const popup = await context.newPage();
    await popup.setViewportSize({ width: 420, height: 600 });
    await popup.goto(popupUrl);

    const warning = popup.locator('#login-warning');
    await expect(warning).toBeVisible();
    await expect(warning).toContainText('هذه الصفحة تحتاج إلى تسجيل الدخول');
    await expect(warning).toContainText('سجّل الدخول');
    await expect(popup.locator('.shot')).toHaveCount(0);
    await expect(popup.locator('#grid')).toBeHidden();
    await expect(popup.locator('#btn-download-all')).toBeDisabled();
    await expect(popup.locator('#btn-download-selected')).toBeDisabled();
    await expect(popup.locator('#page-host')).toHaveText('127.0.0.1');
    await popup.screenshot({ path: path.join(OUTPUT, 'popup-login.png') });
  } finally {
    await context.close();
  }
});

test('extension: scans, filters, downloads, retries and zips', async () => {
  test.setTimeout(200_000);
  await fetch(`${OTHER}/__hasad__/reset`).catch(() => {});
  const extensionDir = prepareTestExtension();
  const { context, downloads, popupUrl } = await launchWithExtension(extensionDir);
  try {
    const site = await context.newPage();
    const siteErrors = watchErrors(site, 'site');
    await site.goto(`${OTHER}/__hasad__/page.html`);
    await site.waitForLoadState('load');

    const popup = await context.newPage();
    await popup.setViewportSize({ width: 420, height: 600 });
    const popupErrors = watchErrors(popup, 'popup');
    await popup.goto(popupUrl);

    // ---- scan ----
    await popup.waitForSelector('.shot', { timeout: 25_000 });
    await expect(popup.locator('.shot')).toHaveCount(12);
    await expect(popup.locator('#page-host')).toHaveText('127.0.0.1');
    await expect(popup.locator('#stat-shown')).toHaveText('المعروض 12 من 14');

    const urls = await popup.locator('.shot').evaluateAll((nodes) => nodes.map((node) => node.dataset.url));
    for (const name of VISIBLE_ON_PAGE) {
      expect(urls.some((url) => url.endsWith(`/${name}`)), name).toBe(true);
    }
    // Tiny icons, tracking pixels, smaller srcset variants and picture fallbacks are not primary cards.
    for (const name of ['icon-32x32.png', 'pixel-1x1.png', 'small-320x240.png', 'medium-800x600.png', 'pic-small-400x300.png', 'pic-fallback-600x450.png']) {
      expect(urls.some((url) => url.endsWith(`/${name}`)), name).toBe(false);
    }

    // Real pixel sizes, types and source labels.
    const expectedDims = {
      'og-1200x630.png': '1200 × 630',
      'photo-800x600.png': '800 × 600',
      'large-1600x1000.png': '1600 × 1000',
      'pic-large-1200x800.png': '1200 × 800',
      'lazy-1000x700.png': '1000 × 700',
      'band-900x500.png': '900 × 500',
      'bg-1280x720.png': '1280 × 720',
      'card-640x480.png': '640 × 480',
      'svgimg-500x260.png': '500 × 260',
      'flaky-720x480.png': '720 × 480',
      'missing-700x500.png': '700 × 500',
    };
    for (const [name, dims] of Object.entries(expectedDims)) {
      await expect(popup.locator(`${card(name)} .dims`)).toContainText(dims);
      await expect(popup.locator(`${card(name)} .badge.type`)).toHaveText('PNG');
    }
    await expect(popup.locator(card('lazy-1000x700.png'))).toContainText('تحميل كسول');
    await expect(popup.locator(card('band-900x500.png'))).toContainText('خلفية CSS');
    await expect(popup.locator(card('bg-1280x720.png'))).toContainText('خلفية CSS');
    await expect(popup.locator(card('card-640x480.png'))).toContainText('خلفية CSS');
    await expect(popup.locator(card('svgimg-500x260.png'))).toContainText('SVG');
    await expect(popup.locator(card('og-1200x630.png'))).toContainText('meta');
    await expect(popup.locator(card('large-1600x1000.png'))).toContainText('srcset');
    await expect(popup.locator(card('pic-large-1200x800.png'))).toContainText('<picture>');
    await expect(popup.locator(card('lazy-1000x700.png'))).toContainText('1000x700.png');

    // Thumbnails really load (at least one finished with natural size).
    const loadedThumb = await popup.locator(card('photo-800x600.png') + ' .thumb img').evaluate((img) => img.complete && img.naturalWidth);
    expect(loadedThumb).toBe(800);

    await popup.screenshot({ path: path.join(OUTPUT, 'popup-scan.png') });

    // ---- filters ----
    await popup.locator('#hide-tiny').uncheck();
    await expect(popup.locator('.shot')).toHaveCount(14);
    await expect(popup.locator(card('icon-32x32.png'))).toBeVisible();
    await expect(popup.locator(card('pixel-1x1.png'))).toBeVisible();
    await popup.locator('#hide-tiny').check();
    await expect(popup.locator('.shot')).toHaveCount(12);

    await popup.locator('#q').fill('كسولة');
    await expect(popup.locator('.shot')).toHaveCount(1);
    await expect(popup.locator(card('lazy-1000x700.png'))).toBeVisible();
    await popup.locator('#q').fill('');

    await popup.locator('#min-w').fill('1000');
    await expect(popup.locator('.shot')).toHaveCount(5);
    await expect(popup.locator(card('band-900x500.png'))).toHaveCount(0);
    await popup.locator('#min-w').fill('');

    await popup.locator('#only-large').check();
    await expect(popup.locator('.shot')).toHaveCount(6);
    await expect(popup.locator(card('flaky-720x480.png'))).toHaveCount(0);
    await expect(popup.locator(card('band-900x500.png'))).toHaveCount(0);
    await popup.locator('#only-large').uncheck();
    await expect(popup.locator('.shot')).toHaveCount(12);

    await popup.locator('#type').selectOption('svg');
    await expect(popup.locator('.shot')).toHaveCount(0);
    await expect(popup.locator('#empty')).toContainText('لا توجد صور تطابق عوامل التصفية');
    await popup.locator('#type').selectOption('');
    await expect(popup.locator('.shot')).toHaveCount(12);

    // ---- download selected (all 12) ----
    await popup.locator('#btn-select-all').click();
    await expect(popup.locator('#stat-selected')).toHaveText('12 محددة');
    await expect(popup.locator('#btn-download-selected')).toHaveText('تنزيل المحدد (12)');
    await popup.locator('#btn-download-selected').click();

    const summary = popup.locator('#summary');
    const summaryText = popup.locator('#summary-text');
    await expect(summary).toBeVisible({ timeout: 45_000 });
    await expect(summaryText).toHaveText('تم تنزيل 9 صور، فشلت 3.');
    await expect(popup.locator('#progress')).toBeHidden();

    // Files land on disk with the expected folder and names.
    const files = walkFiles(downloads);
    const base = 'hasad/127.0.0.1/';
    const expectedFiles = [
      'og-1200x630.png', 'photo-800x600.png', 'large-1600x1000.png', 'pic-large-1200x800.png',
      'lazy-1000x700.png', 'band-900x500.png', 'bg-1280x720.png', 'card-640x480.png', 'svgimg-500x260.png',
    ];
    for (const name of expectedFiles) expect(files, name).toContain(`${base}${name}`);
    for (const name of ['small-320x240.png', 'medium-800x600.png', 'icon-32x32.png', 'pixel-1x1.png', 'pic-small-400x300.png', 'pic-fallback-600x450.png']) {
      expect(files.some((file) => file.endsWith(`/${name}`)), name).toBe(false);
    }
    // Downloaded bytes are the real images from the site, not the tiny placeholders.
    for (const name of ['photo-800x600.png', 'lazy-1000x700.png', 'band-900x500.png', 'svgimg-500x260.png']) {
      const onDisk = fs.readFileSync(path.join(downloads, base, name));
      expect(onDisk.equals(imageBytes(name)), name).toBe(true);
    }

    // Failed images are marked with a reason and a retry button.
    await expect(popup.locator('.shot.is-failed')).toHaveCount(3);
    await expect(popup.locator(card('missing-700x500.png') + ' .err')).toHaveText('غير موجودة (404)');
    await expect(popup.locator(card('not-an-image?name=fake-700x500.png') + ' .err')).toHaveText('الرابط لا يعيد صورة');
    await expect(popup.locator(card('flaky-720x480.png') + ' .err')).toHaveText('خطأ من الخادم (503)');
    await expect(popup.locator(card('flaky-720x480.png') + ' .retry')).toBeVisible();
    await expect(popup.locator(card('photo-800x600.png') + ' .err')).toHaveText('تم التنزيل');
    await expect(popup.locator('#btn-retry-failed')).toHaveText('إعادة محاولة الفشل (3)');
    await popup.screenshot({ path: path.join(OUTPUT, 'popup-after-download.png') });

    // ---- retry failed: the flaky image works now, the broken two still fail ----
    await popup.locator('#btn-retry-failed').click();
    await expect(summaryText).toHaveText('تم تنزيل صورة واحدة، فشلت 2.', { timeout: 30_000 });
    await expect(popup.locator('.shot.is-failed')).toHaveCount(2);
    expect(walkFiles(downloads)).toContain(`${base}flaky-720x480.png`);
    expect(fs.readFileSync(path.join(downloads, base, 'flaky-720x480.png')).equals(imageBytes('flaky-720x480.png'))).toBe(true);
    await expect(popup.locator('#btn-retry-failed')).toHaveText('إعادة محاولة الفشل (2)');

    // ---- zip: three chosen images in one archive ----
    await popup.locator('#btn-select-all').click(); // deselect all visible
    await expect(popup.locator('#stat-selected')).toHaveText('0 محددة');
    for (const name of ['photo-800x600.png', 'band-900x500.png', 'svgimg-500x260.png']) {
      await popup.locator(`${card(name)} .pick-input`).check();
    }
    await expect(popup.locator('#stat-selected')).toHaveText('3 محددة');
    await popup.locator('#chk-zip').check();
    await expect(popup.locator('#btn-download-selected')).toHaveText('ZIP للمحدد (3)');
    await expect(popup.locator('#btn-download-all')).toHaveText('ZIP للكل (12)');
    await popup.locator('#btn-download-selected').click();
    await expect(summaryText).toContainText(/^تم تنزيل 3 صور داخل ملف ZIP \(/, { timeout: 30_000 });
    const zipSummary = await summaryText.textContent();
    expect(zipSummary).toMatch(/hasad-127\.0\.0\.1-\d{4}-\d{2}-\d{2}-\d{4}\.zip/);
    expect(zipSummary.endsWith(').')).toBe(true);

    const zipFiles = walkFiles(downloads).filter((file) => file.endsWith('.zip'));
    expect(zipFiles).toHaveLength(1);
    const zipPath = path.join(downloads, zipFiles[0]);
    const entries = readZip(fs.readFileSync(zipPath));
    expect(entries.map((entry) => entry.name).sort()).toEqual([
      '127.0.0.1/band-900x500.png',
      '127.0.0.1/photo-800x600.png',
      '127.0.0.1/svgimg-500x260.png',
    ]);
    for (const entry of entries) {
      expect(entry.crcOk, entry.name).toBe(true);
      const name = entry.name.split('/').pop();
      expect(Buffer.from(entry.data).equals(imageBytes(name)), entry.name).toBe(true);
    }
    await popup.locator('#chk-zip').uncheck();

    // Re-verify the archive with the system unzip tool when it is installed.
    try {
      const { execFileSync } = await import('node:child_process');
      const listing = execFileSync('unzip', ['-t', zipPath], { encoding: 'utf8' });
      expect(listing).toContain('No errors detected');
      expect((listing.match(/testing:/g) || []).length).toBe(3);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }

    // ---- rescan merges lazy / infinite-scroll additions and keeps selection ----
    await site.evaluate(() => {
      const img = document.createElement('img');
      img.src = '/__hasad__/images/added-1100x700.png';
      img.alt = 'صورة مضافة بعد التمرير';
      img.width = 1100;
      img.height = 700;
      document.querySelector('.row').append(img);
    });
    await popup.locator('#btn-rescan').click();
    await expect(popup.locator('#notice')).toContainText('أُضيفت صورة واحدة جديدة');
    await expect(popup.locator('.shot')).toHaveCount(13);
    await expect(popup.locator('#stat-shown')).toHaveText('المعروض 13 من 15');
    await expect(popup.locator(card('added-1100x700.png') + ' .dims')).toContainText('1100 × 700');
    await expect(popup.locator('#stat-selected')).toHaveText('3 محددة');
    await expect(popup.locator('#btn-rescan')).toBeEnabled();
    await popup.screenshot({ path: path.join(OUTPUT, 'popup-rescan.png') });

    // ---- extension pages: no unexpected console or page errors ----
    expect([...popupErrors.errors, ...siteErrors.errors]).toEqual([]);
  } finally {
    await context.close();
  }
});

test('side panel page loads and scans the active page', async () => {
  const extensionDir = prepareTestExtension();
  const { context, extensionId } = await launchWithExtension(extensionDir);
  try {
    const site = await context.newPage();
    await site.goto(`${OTHER}/__hasad__/page.html`);
    await site.waitForLoadState('load');

    const panel = await context.newPage();
    await panel.setViewportSize({ width: 420, height: 760 });
    const panelErrors = watchErrors(panel, 'sidepanel');
    await panel.goto(`chrome-extension://${extensionId}/sidepanel.html`);
    await panel.waitForSelector('.shot', { timeout: 25_000 });
    await expect(panel.locator('.shot')).toHaveCount(12);
    await expect(panel.locator('#stat-shown')).toHaveText('المعروض 12 من 14');
    await expect(panel.locator('#btn-download-all')).toBeEnabled();
    // The side panel has no "open side panel" button.
    await expect(panel.locator('#btn-sidepanel')).toBeHidden();
    await panel.screenshot({ path: path.join(OUTPUT, 'sidepanel-scan.png') });
    expect(panelErrors.errors).toEqual([]);
  } finally {
    await context.close();
  }
});

test('fallback page: direct URL, CORS message, proxy scan and bookmarklet', async ({ browser }) => {
  test.setTimeout(150_000);
  await fetch(`${OTHER}/__hasad__/reset`).catch(() => {});
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  try {
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    await page.goto('/projects/hasad/downloader/');

    // Bookmarklet link and code are generated locally.
    const bmHref = await page.locator('#bm-link').getAttribute('href');
    const bmCode = await page.locator('#bm-code').inputValue();
    expect(bmHref.startsWith('javascript:')).toBe(true);
    expect(bmCode).toBe(bmHref);
    expect(decodeURIComponent(bmCode.slice('javascript:'.length))).toContain('hasad-bm-host');

    // 1) Direct image URL: shows the image with its real size and type.
    await page.locator('#direct-url').fill(`${OTHER}/__hasad__/images/photo-800x600.png`);
    await page.locator('#btn-direct').click();
    await expect(page.locator('#results-grid .shot')).toHaveCount(1);
    await expect(page.locator('#results-grid .dims')).toHaveText('800 × 600');
    await expect(page.locator('#results-grid .badge')).toHaveText('PNG');
    await expect(page.locator('#stat')).toHaveText('المعروض 1 من 1');

    // 2) A page on another site: the browser blocks the direct read (CORS). Say so plainly.
    await page.locator('#page-url').fill(`${OTHER}/__hasad__/page.html`);
    await page.locator('#btn-scan-page').click();
    const pageMsg = page.locator('#page-msg');
    await expect(pageMsg).toBeVisible({ timeout: 20_000 });
    await expect(pageMsg).toContainText('حماية CORS');
    await expect(pageMsg).toContainText('إضافة «حصاد»');
    await expect(pageMsg).toContainText('وسيط CORS عام');
    await page.screenshot({ path: path.join(OUTPUT, 'fallback-blocked.png'), fullPage: true });

    // 3) With a proxy the user chooses (here a local stand-in for a public proxy).
    await page.locator('#use-proxy').check();
    await expect(page.locator('#proxy-row')).toBeVisible();
    await page.locator('#proxy-prefix').fill('http://127.0.0.1:4188/__hasad__/proxy?url=');
    await page.locator('#btn-scan-page').click();
    await expect(pageMsg).toContainText('تم العثور على 14 صورة', { timeout: 20_000 });
    await expect(page.locator('#results-grid .shot')).toHaveCount(12);
    await expect(page.locator('#stat')).toHaveText('المعروض 12 من 14');
    const fallbackUrls = await page.locator('#results-grid .shot').evaluateAll((nodes) => nodes.map((node) => node.dataset.url));
    expect(fallbackUrls.some((url) => url.endsWith('/lazy-1000x700.png'))).toBe(true);
    expect(fallbackUrls.some((url) => url.endsWith('/large-1600x1000.png'))).toBe(true);
    expect(fallbackUrls.some((url) => url.endsWith('/bg-1280x720.png'))).toBe(true);
    expect(fallbackUrls.some((url) => url.endsWith('/pixel-1x1.png'))).toBe(false);

    // Search + tiny toggle on the fallback results.
    await page.locator('#q').fill('كسولة');
    await expect(page.locator('#results-grid .shot')).toHaveCount(1);
    await page.locator('#q').fill('');
    await page.locator('#hide-tiny').uncheck();
    await expect(page.locator('#results-grid .shot')).toHaveCount(14);
    await page.locator('#hide-tiny').check();
    await expect(page.locator('#results-grid .shot')).toHaveCount(12);
    await expect(page.locator('#results-grid .shot .acts a.primary').first()).toHaveAttribute('href', /\/__hasad__\/images\//);
    await page.screenshot({ path: path.join(OUTPUT, 'fallback.png'), fullPage: true });

    // 4) Bookmarklet runs on the page the user is viewing.
    const target = await context.newPage();
    await target.goto(`${OTHER}/__hasad__/page.html`);
    await target.waitForLoadState('load');
    const source = decodeURIComponent(bmCode.slice('javascript:'.length));
    await target.evaluate(source);
    const shadowCount = await target.evaluate(() => {
      const host = document.getElementById('hasad-bm-host');
      return host && host.shadowRoot ? host.shadowRoot.querySelectorAll('.card').length : -1;
    });
    expect(shadowCount).toBeGreaterThanOrEqual(11);
    const bmUrls = await target.evaluate(() => Array.from(
      document.getElementById('hasad-bm-host').shadowRoot.querySelectorAll('.card a.dl'),
      (link) => link.getAttribute('href'),
    ));
    expect(bmUrls.some((url) => url.endsWith('/lazy-1000x700.png'))).toBe(true);
    expect(bmUrls.some((url) => url.endsWith('/large-1600x1000.png'))).toBe(true);
    expect(bmUrls.some((url) => url.endsWith('/band-900x500.png'))).toBe(true);
    expect(bmUrls.some((url) => url.endsWith('/icon-32x32.png'))).toBe(false);
    await target.screenshot({ path: path.join(OUTPUT, 'bookmarklet.png') });
    // Close button removes the overlay.
    await target.evaluate(() => document.getElementById('hasad-bm-host').shadowRoot.querySelector('.head button').click());
    expect(await target.evaluate(() => document.getElementById('hasad-bm-host'))).toBeNull();

    expect(pageErrors).toEqual([]);
  } finally {
    await context.close();
  }
});

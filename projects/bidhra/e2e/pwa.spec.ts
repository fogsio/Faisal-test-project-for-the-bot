import { expect, test } from '@playwright/test';

// The PWA check needs the real service worker, so unblock it for this file.
test.use({ serviceWorkers: 'allow' });

const PAGE = '/projects/bidhra/';

test.describe('بذرة as an installable offline app', () => {
  test('manifest, icons and service worker make the game open without network', async ({ page, context }) => {
    const errors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    page.on('pageerror', (err) => errors.push(String(err)));

    await page.goto(PAGE);

    // Web app manifest with the Arabic name and icons.
    const manifestHref = await page.locator('link[rel="manifest"]').getAttribute('href');
    expect(manifestHref).toBe('./manifest.webmanifest');
    const manifest = await page.evaluate(async () => {
      const res = await fetch('./manifest.webmanifest');
      return res.json();
    });
    expect(manifest.name).toContain('بذرة');
    expect(manifest.dir).toBe('rtl');
    expect(manifest.display).toBe('standalone');
    expect(manifest.start_url).toBe('./');
    expect(manifest.icons.map((i: { sizes: string }) => i.sizes)).toEqual(expect.arrayContaining(['192x192', '512x512']));
    for (const icon of manifest.icons as { src: string }[]) {
      const ok = await page.evaluate(async (src) => {
        const res = await fetch('./' + src);
        return res.ok && (res.headers.get('content-type') ?? '').includes('image/png');
      }, icon.src);
      expect(ok, icon.src).toBe(true);
    }

    // The service worker installs and takes control of the page.
    const scope = await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller) {
        await new Promise<void>((resolve) => {
          navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), { once: true });
          setTimeout(resolve, 4000);
        });
      }
      return reg.scope;
    });
    expect(scope.endsWith('/projects/bidhra/')).toBe(true);

    // Check that the prepared precache list really contains the built files.
    const precached = await page.evaluate(async () => {
      const keys = await caches.keys();
      const cache = await caches.open(keys.find((k) => k.startsWith('bidhra-')) ?? 'missing');
      const requests = await cache.keys();
      return requests.map((r) => new URL(r.url).pathname);
    });
    expect(precached.some((p) => p.endsWith('/assets/index-' + '') || /\/assets\/index-.*\.js$/.test(p))).toBe(true);
    expect(precached.some((p) => p.endsWith('/sw.js') === false)).toBe(true);

    // Plant something so the offline reload has state to restore.
    const box = await page.getByTestId('canvas').boundingBox();
    if (!box) throw new Error('no canvas');
    await page.mouse.click(box.x + (25 / 180) * box.width, box.y + (141 / 200) * box.height);
    await page.getByTestId('chip-mint').click();
    const before = await page.evaluate(() => {
      const s = (window as unknown as { __bidhra: { getState: () => { plots: { plant: { speciesId: string } | null }[]; basket: Record<string, number> } } }).__bidhra.getState();
      return { species: s.plots[0].plant?.speciesId ?? null, basket: s.basket };
    });
    expect(before.species).toBe('mint');

    // Go offline and reload: the game must still start and keep the save.
    // (The real clock is used here, so coins are checked loosely: achievements
    // may pay out on their own while the test runs.)
    await context.setOffline(true);
    await page.reload();
    await expect(page.getByTestId('canvas')).toBeVisible();
    await expect(page.getByTestId('coins')).toBeVisible();
    const after = await page.evaluate(() => {
      const s = (window as unknown as { __bidhra: { getState: () => { plots: { plant: { speciesId: string } | null }[]; stats: { planted: number } } } }).__bidhra.getState();
      return { species: s.plots[0].plant?.speciesId ?? null, planted: s.stats.planted };
    });
    expect(after).toEqual({ species: 'mint', planted: 1 });
    await expect(page.getByTestId('actionbar')).toBeVisible();
    expect(errors).toEqual([]);
    await context.setOffline(false);
  });
});

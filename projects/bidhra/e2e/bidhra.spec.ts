import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { PLOT_RECTS } from '../src/art/art';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const SAVE_KEY = 'bidhra.save.v1';
/** The published game lives in this sub-folder, like on GitHub Pages. */
const PAGE = '/projects/bidhra/';
const START_TIME = new Date('2026-12-29T09:00:00Z');
/**
 * A weather seed whose 12 weather periods from START_TIME on are only clear or
 * mist (summer weights). It keeps the economy numbers in this test exact.
 */
const CALM_SEED = 72332;

function makeSave(now: number, patch: Record<string, unknown> = {}) {
  return {
    v: 1,
    seed: CALM_SEED,
    createdAt: now,
    lastSeenAt: now,
    coins: 60,
    xp: 0,
    plots: Array.from({ length: 18 }, (_, i) => ({ unlocked: i < 6, plant: null })),
    basket: {},
    upgrades: [],
    achievements: {},
    stats: {
      planted: 0,
      harvested: 0,
      harvestedBySpecies: {},
      earned: 0,
      sold: 0,
      beeHarvests: 0,
      tended: 0,
      autoHarvests: 0,
      upgrades: 0,
      plots: 0,
      weatherSeen: { clear: 0, sun: 0, rain: 0, storm: 0, mist: 0 },
      seasonsSeen: { spring: 0, summer: 0, autumn: 0, winter: 0 },
    },
    muted: true,
    ...patch,
  };
}

/** Writes a save once per tab, before the game loads (survives reloads). */
async function seedSave(page: Page, save: unknown): Promise<void> {
  await page.addInitScript(
    ({ key, text }) => {
      try {
        if (!sessionStorage.getItem('bidhra-e2e-seeded')) {
          sessionStorage.setItem('bidhra-e2e-seeded', '1');
          localStorage.setItem(key, text);
        }
      } catch {
        // ignore storage errors
      }
    },
    { key: SAVE_KEY, text: JSON.stringify(save) },
  );
}

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(String(err)));
  return errors;
}

async function clickPlot(page: Page, index: number): Promise<void> {
  const box = await page.getByTestId('canvas').boundingBox();
  if (!box) throw new Error('canvas is not visible');
  const r = PLOT_RECTS[index];
  await page.mouse.click(box.x + (r.cx / 180) * box.width, box.y + (r.cy / 200) * box.height);
}

async function clickSky(page: Page): Promise<void> {
  const box = await page.getByTestId('canvas').boundingBox();
  if (!box) throw new Error('canvas is not visible');
  // Logical point (90, 12) is empty sky, far from every plot.
  await page.mouse.click(box.x + (90 / 180) * box.width, box.y + (12 / 200) * box.height);
}

interface Snapshot {
  coins: number;
  xp: number;
  plots: { unlocked: boolean; plant: { speciesId: string; progress: number; water: number; harvests: number } | null }[];
  basket: Record<string, number>;
  upgrades: string[];
  achievements: Record<string, number>;
  muted: boolean;
}

async function snapshot(page: Page): Promise<Snapshot> {
  return page.evaluate(() => {
    const handle = (window as unknown as { __bidhra: { getState: () => Snapshot } }).__bidhra;
    const s = handle.getState();
    return JSON.parse(JSON.stringify({ coins: s.coins, xp: s.xp, plots: s.plots, basket: s.basket, upgrades: s.upgrades, achievements: s.achievements, muted: s.muted })) as Snapshot;
  });
}

async function shot(page: Page, name: string): Promise<void> {
  mkdirSync('e2e-output', { recursive: true });
  await page.screenshot({ path: `e2e-output/${test.info().project.name}-${name}.png` });
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

test.describe('بذرة (Bidhra)', () => {
  test('plays the full loop: plant, grow, harvest, sell, shop, save and continue', async ({ page }) => {
    const errors = watchErrors(page);
    await page.clock.install({ time: START_TIME });
    await seedSave(page, makeSave(START_TIME.getTime()));

    await page.goto(PAGE);
    await expect(page.getByTestId('coins')).toHaveText('60');
    await expect(page.getByTestId('level')).toContainText('المستوى 1');
    await expect(page.getByTestId('season')).toContainText('الصيف');
    await expect(page.getByTestId('clock')).toContainText('نهار');
    await expect(page.getByTestId('weather')).toHaveText('صحو');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await shot(page, '01-start');

    // --- Plant a seed by tapping a plot, then a seed chip -------------------
    await clickPlot(page, 0);
    await expect(page.getByTestId('seed-chips')).toBeVisible();
    await expect(page.getByTestId('chip-wheat')).toBeVisible();
    await page.getByTestId('chip-mint').click();
    // 60 - 5 for the seed + 10 for the "first seed" achievement.
    await expect(page.getByTestId('coins')).toHaveText('65');
    await expect(page.getByTestId('tend')).toBeVisible();
    let s = await snapshot(page);
    expect(s.plots[0].plant?.speciesId).toBe('mint');
    expect(s.achievements.firstSeed).toBeDefined();

    // --- Tend by tapping the plant -----------------------------------------
    const beforeTend = s.plots[0].plant!.progress;
    await clickPlot(page, 0);
    await expect.poll(async () => (await snapshot(page)).plots[0].plant?.progress ?? 0).toBeGreaterThan(beforeTend);

    // --- Fast-forward real time: the mint ripens -----------------------------
    await page.clock.fastForward(60_000);
    await page.clock.runFor(500);
    await expect(page.getByTestId('harvest')).toBeVisible();
    await shot(page, '02-ripe');

    // --- Harvest and sell from the basket ------------------------------------
    await page.getByTestId('harvest').click();
    await expect(page.getByTestId('tab-basket')).toContainText('2');
    await page.getByTestId('tab-basket').click();
    await expect(page.getByTestId('basket-mint')).toBeVisible();
    await page.getByTestId('sell-all').click();
    await expect(page.getByTestId('coins')).toHaveText('102'); // 80 + 2 * 11
    s = await snapshot(page);
    expect(s.basket).toEqual({});
    expect(s.achievements.firstHarvest).toBeDefined();
    await shot(page, '03-basket');

    // --- Buy seeds in the shop and plant three wheat plots -------------------
    await page.getByTestId('tab-seeds').click();
    await page.getByTestId('plant-wheat').scrollIntoViewIfNeeded();
    for (let i = 0; i < 3; i += 1) {
      await page.getByTestId('plant-wheat').click();
      await page.clock.runFor(200);
    }
    await expect(page.getByTestId('coins')).toHaveText('66'); // 102 - 3 * 12
    s = await snapshot(page);
    expect(s.plots.slice(0, 3).map((p) => p.plant?.speciesId)).toEqual(['wheat', 'wheat', 'wheat']);

    // --- Five minutes later all wheat is ripe: harvest all and sell ----------
    await page.clock.fastForward(300_000);
    await page.clock.runFor(500);
    await clickSky(page);
    await expect(page.getByTestId('harvest-all')).toContainText('3');
    await shot(page, '04-harvest-all');
    await page.getByTestId('harvest-all').click();
    await page.getByTestId('tab-basket').click();
    await page.getByTestId('sell-all').click();
    // 66 + 6 * 34 = 270, plus the "100 coins earned" achievement (+25).
    await expect(page.getByTestId('coins')).toHaveText('295');

    // --- Buy an upgrade and a new plot in the shop ---------------------------
    await page.getByTestId('tab-upgrades').click();
    await page.getByTestId('buy-compostBin').scrollIntoViewIfNeeded();
    await page.getByTestId('buy-compostBin').click();
    await expect(page.getByTestId('upgrade-card-compostBin')).toContainText('عندك');
    await expect(page.getByTestId('coins')).toHaveText('215');

    await page.getByTestId('tab-land').click();
    await page.getByTestId('buy-plot').click();
    await expect(page.getByTestId('coins')).toHaveText('170');
    // The new plot is selected and ready for a seed.
    await expect(page.getByTestId('seed-chips')).toBeVisible();
    await shot(page, '05-shop');

    // --- Plant basil on the new plot, then save, reload and continue ---------
    await page.getByTestId('tab-seeds').click();
    await page.getByTestId('plant-basil').scrollIntoViewIfNeeded();
    await page.getByTestId('plant-basil').click();
    await expect(page.getByTestId('coins')).toHaveText('162'); // 170 - 8
    const saved = await snapshot(page);
    expect(saved.upgrades).toEqual(['compostBin']);
    expect(saved.plots[6].unlocked).toBe(true);
    expect(saved.plots[6].plant?.speciesId).toBe('basil');

    await page.reload();
    await expect(page.getByTestId('coins')).toHaveText('162');
    await expect(page.getByTestId('level')).toContainText('المستوى 1');
    const reloaded = await snapshot(page);
    expect(reloaded.coins).toBe(saved.coins);
    expect(reloaded.xp).toBe(saved.xp);
    expect(reloaded.upgrades).toEqual(['compostBin']);
    expect(reloaded.plots[6].unlocked).toBe(true);
    expect(reloaded.plots[6].plant?.speciesId).toBe('basil');
    expect(reloaded.plots[6].plant!.progress).toBeGreaterThanOrEqual(saved.plots[6].plant!.progress);
    expect(await page.evaluate(() => localStorage.getItem('bidhra.save.v1') !== null)).toBe(true);
    await shot(page, '06-after-reload');

    // --- Mute button toggles and is remembered --------------------------------
    await expect(page.getByTestId('mute')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('mute').click();
    await expect(page.getByTestId('mute')).toHaveAttribute('aria-pressed', 'false');
    await page.getByTestId('mute').click();
    await expect(page.getByTestId('mute')).toHaveAttribute('aria-pressed', 'true');

    expect(errors).toEqual([]);
  });

  test('keeps progress after being away (plants grow and ripen while closed)', async ({ page }) => {
    const errors = watchErrors(page);
    await page.clock.install({ time: START_TIME });
    const now = START_TIME.getTime();
    const twoHours = 2 * 3_600_000;
    const save = makeSave(now - twoHours, {
      plots: Array.from({ length: 18 }, (_, i) => ({
        unlocked: i < 6,
        plant: i === 0 ? { speciesId: 'wheat', progress: 0, water: 100, harvests: 0, plantedAt: now - twoHours - 1000, lastTendAt: 0 } : null,
      })),
    });
    await seedSave(page, save);

    await page.goto(PAGE);
    const welcome = page.getByTestId('welcome-close');
    await expect(welcome).toBeVisible();
    await expect(page.locator('#modal-body')).toContainText('كنت غائبًا 2 ساعة');
    await expect(page.locator('#modal-body')).toContainText('نضج 1 نبات');
    await shot(page, '07-welcome-back');
    await welcome.click();

    // The wheat grew while the game was closed and is ready to harvest.
    const s = await snapshot(page);
    expect(s.plots[0].plant?.progress).toBe(180_000);
    await expect(page.getByTestId('harvest-all')).toContainText('1');
    expect(errors).toEqual([]);
  });

  test('caps the offline time at 6 hours without storage upgrades', async ({ page }) => {
    const errors = watchErrors(page);
    await page.clock.install({ time: START_TIME });
    const now = START_TIME.getTime();
    await seedSave(page, makeSave(now - 100 * 3_600_000));

    await page.goto(PAGE);
    await expect(page.getByTestId('welcome-close')).toBeVisible();
    await expect(page.locator('#modal-body')).toContainText('كنت غائبًا 100 ساعة');
    await expect(page.locator('#modal-body')).toContainText('أقصى مدة نمو أثناء الغياب: 6 ساعات');
    await shot(page, '07b-offline-cap');
    await page.getByTestId('welcome-close').click();
    expect(errors).toEqual([]);
  });

  test('a corrupted save does not crash the game and starts a fresh garden', async ({ page }) => {
    const errors = watchErrors(page);
    await page.clock.install({ time: START_TIME });
    await page.addInitScript((key) => {
      try {
        if (!sessionStorage.getItem('bidhra-corrupt-seeded')) {
          sessionStorage.setItem('bidhra-corrupt-seeded', '1');
          localStorage.setItem(key, '{"v":1,"coins":12,"plots":[{');
        }
      } catch {
        // ignore
      }
    }, SAVE_KEY);

    await page.goto(PAGE);
    await expect(page.getByTestId('coins')).toHaveText('60');
    await expect(page.locator('#toast')).toContainText('تعذرت قراءة النسخة المحفوظة');
    // The fresh garden still plays: tap a plot and plant.
    await clickPlot(page, 1);
    await page.getByTestId('chip-mint').click();
    await expect(page.getByTestId('tend')).toBeVisible();
    const s = await snapshot(page);
    expect(s.plots[1].plant?.speciesId).toBe('mint');
    // The broken save was replaced by a healthy one.
    const stored = await page.evaluate((key) => localStorage.getItem(key) ?? '', SAVE_KEY);
    expect(JSON.parse(stored).v).toBe(1);
    await shot(page, '08-corrupt-recovered');
    expect(errors).toEqual([]);
  });

  test('export, import and reset the save from the settings tab', async ({ page }) => {
    const errors = watchErrors(page);
    await page.clock.install({ time: START_TIME });
    await seedSave(page, makeSave(START_TIME.getTime()));

    await page.goto(PAGE);
    await page.getByTestId('tab-settings').click();
    await page.getByTestId('export-show').scrollIntoViewIfNeeded();
    await page.getByTestId('export-show').click();
    const box = page.getByTestId('save-box');
    await expect(box).toBeVisible();
    const exported = await box.inputValue();
    const parsed = JSON.parse(exported);
    expect(parsed.v).toBe(1);
    expect(parsed.coins).toBe(60);

    // Change the exported copy and import it.
    await page.getByTestId('backup-close').click();
    parsed.coins = 777;
    parsed.upgrades = ['sprinkler'];
    await page.getByTestId('import-show').scrollIntoViewIfNeeded();
    await page.getByTestId('import-show').click();
    await page.getByTestId('save-box').fill(JSON.stringify(parsed));
    await page.getByTestId('import-apply').click();
    await expect(page.getByTestId('import-yes')).toBeVisible();
    await page.getByTestId('import-yes').click();
    await expect(page.getByTestId('coins')).toHaveText('777');
    let s = await snapshot(page);
    expect(s.upgrades).toEqual(['sprinkler']);

    // Garbage text is refused without changing anything.
    await page.getByTestId('import-show').scrollIntoViewIfNeeded();
    await page.getByTestId('import-show').click();
    await page.getByTestId('save-box').fill('this is not a save');
    await page.getByTestId('import-apply').click();
    await expect(page.locator('#toast')).toContainText('النص ليس نسخة صالحة');
    await expect(page.getByTestId('coins')).toHaveText('777');
    await page.getByTestId('backup-close').click();

    // Reset asks first, then starts a new garden.
    await page.getByTestId('reset').scrollIntoViewIfNeeded();
    await page.getByTestId('reset').click();
    await expect(page.getByTestId('reset-yes')).toBeVisible();
    await shot(page, '09-reset-confirm');
    await page.getByTestId('reset-yes').click();
    await expect(page.getByTestId('coins')).toHaveText('60');
    s = await snapshot(page);
    expect(s.upgrades).toEqual([]);
    expect(s.plots.filter((p) => p.unlocked)).toHaveLength(6);
    expect(errors).toEqual([]);
  });

  test('layout: no horizontal scroll and every control stays on screen', async ({ page }) => {
    const errors = watchErrors(page);
    await page.clock.install({ time: START_TIME });
    await seedSave(page, makeSave(START_TIME.getTime()));
    await page.goto(PAGE);
    await expect(page.getByTestId('canvas')).toBeVisible();

    const checkLayout = async (label: string) => {
      const info = await page.evaluate(() => {
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const ids = ['canvas', 'actionbar', 'tabs', 'sheet', 'coins', 'mute'];
        const boxes: Record<string, { left: number; right: number; top: number; bottom: number }> = {};
        for (const id of ids) {
          const node = document.querySelector(`[data-testid="${id}"]`);
          if (!node) continue;
          const r = node.getBoundingClientRect();
          boxes[id] = { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
        }
        return {
          vw,
          vh,
          scrollWidth: document.documentElement.scrollWidth,
          bodyScrollWidth: document.body.scrollWidth,
          scrollHeight: document.documentElement.scrollHeight,
          boxes,
        };
      });
      expect(info.scrollWidth, `${label}: page scroll width`).toBeLessThanOrEqual(info.vw);
      expect(info.bodyScrollWidth, `${label}: body scroll width`).toBeLessThanOrEqual(info.vw);
      for (const [id, b] of Object.entries(info.boxes)) {
        expect(b.left, `${label}: ${id} left edge`).toBeGreaterThanOrEqual(0);
        expect(b.right, `${label}: ${id} right edge`).toBeLessThanOrEqual(info.vw + 0.5);
        expect(b.top, `${label}: ${id} top edge`).toBeGreaterThanOrEqual(-0.5);
        expect(b.bottom, `${label}: ${id} bottom edge`).toBeLessThanOrEqual(info.vh + 0.5);
      }
      return info;
    };

    const start = await checkLayout('garden');
    // On a phone the whole game fits one screen without page scrolling.
    if (start.vw <= 480) expect(start.scrollHeight).toBeLessThanOrEqual(start.vh);

    // Seed chips bar appears when a plot is tapped and must not widen the page.
    await clickPlot(page, 2);
    await expect(page.getByTestId('seed-chips')).toBeVisible();
    await checkLayout('seed-chips');

    // Every tab keeps the page inside the viewport.
    for (const tab of ['seeds', 'upgrades', 'land', 'basket', 'achievements', 'settings']) {
      await page.getByTestId(`tab-${tab}`).click();
      await expect(page.getByTestId('sheet')).toBeVisible();
      await checkLayout(`tab-${tab}`);
    }

    await page.getByTestId('tab-seeds').click();
    await clickSky(page);
    await shot(page, 'layout');

    // Tabs and canvas must not overlap each other.
    const overlap = await page.evaluate(() => {
      const a = document.querySelector('[data-testid="actionbar"]')!.getBoundingClientRect();
      const c = document.querySelector('[data-testid="canvas"]')!.getBoundingClientRect();
      const t = document.querySelector('[data-testid="tabs"]')!.getBoundingClientRect();
      const s = document.querySelector('[data-testid="sheet"]')!.getBoundingClientRect();
      return { canvasBottom: c.bottom, actionTop: a.top, actionBottom: a.bottom, tabsTop: t.top, tabsBottom: t.bottom, sheetTop: s.top, canvasHeight: c.height, canvasWidth: c.width };
    });
    expect(overlap.actionTop).toBeGreaterThanOrEqual(overlap.canvasBottom - 0.5);
    expect(overlap.tabsTop).toBeGreaterThanOrEqual(overlap.actionBottom - 0.5);
    expect(overlap.sheetTop).toBeGreaterThanOrEqual(overlap.tabsBottom - 0.5);
    // The pixel-art canvas is shown at an integer scale (2x on phones).
    expect(overlap.canvasWidth).toBeGreaterThanOrEqual(180);
    expect(overlap.canvasHeight).toBeGreaterThan(250);

    expect(errors).toEqual([]);
  });
});

// Shared helpers for the Playwright tests.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const MAIN = 'http://127.0.0.1:4188';
export const OTHER = 'http://127.0.0.1:4189';

/**
 * Copy the real extension to .tmp/ and only change the manifest for the test:
 * the optional host permissions become normal host permissions (Chromium cannot
 * click its own permission prompt in headless mode) and "tabs" lets the popup
 * find the test page when popup.html itself is opened in a tab.
 */
export function prepareTestExtension() {
  const source = path.join(ROOT, 'extension');
  const target = path.join(ROOT, '.tmp', `ext-e2e-${process.pid}`);
  fs.rmSync(target, { recursive: true, force: true });
  fs.cpSync(source, target, { recursive: true });
  const manifestPath = path.join(target, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  manifest.host_permissions = manifest.optional_host_permissions;
  delete manifest.optional_host_permissions;
  manifest.permissions = Array.from(new Set([...manifest.permissions, 'tabs']));
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  return target;
}

/** Launch headless Chromium ("new" headless) with the unpacked extension. */
export async function launchWithExtension(extensionDir) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'hasad-e2e-profile-'));
  const downloads = fs.mkdtempSync(path.join(os.tmpdir(), 'hasad-e2e-dl-'));

  // Chrome's own download folder, so chrome.downloads writes real file names there.
  fs.mkdirSync(path.join(profile, 'Default'), { recursive: true });
  fs.writeFileSync(path.join(profile, 'Default', 'Preferences'), JSON.stringify({
    download: { default_directory: downloads, prompt_for_download: false, directory_upgrade: true },
    savefile: { default_directory: downloads },
    profile: { default_content_setting_values: { automatic_downloads: 1 } },
  }));

  const context = await chromium.launchPersistentContext(profile, {
    channel: 'chromium',
    headless: true,
    acceptDownloads: false,
    args: [
      `--disable-extensions-except=${extensionDir}`,
      `--load-extension=${extensionDir}`,
      '--no-first-run',
      '--disable-features=Translate',
    ],
  });

  let [worker] = context.serviceWorkers();
  if (!worker) worker = await context.waitForEvent('serviceworker', { timeout: 20_000 });
  const extensionId = new URL(worker.url()).host;

  // Cancel Playwright's download interception so Chrome uses its normal
  // download path and honors chrome.downloads filenames.
  const blank = context.pages()[0] || await context.newPage();
  const cdp = await context.newCDPSession(blank);
  await cdp.send('Browser.setDownloadBehavior', { behavior: 'default' });
  if (context.pages().length > 1 || blank.url() !== 'about:blank') await blank.close();

  return { context, downloads, extensionId, popupUrl: `chrome-extension://${extensionId}/popup.html` };
}

/** All files below dir as relative paths with forward slashes. */
export function walkFiles(dir, base = '', out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const rel = base ? `${base}/${entry.name}` : entry.name;
    if (entry.isDirectory()) walkFiles(full, rel, out);
    else out.push(rel);
  }
  return out.sort();
}

/**
 * Collect console errors and uncaught page errors. Resource load failures for
 * the deliberately broken fixture images are kept apart in `ignored`.
 */
export function watchErrors(page, label) {
  const errors = [];
  const ignored = [];
  page.on('pageerror', (error) => errors.push(`[${label}] pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const text = message.text();
    const url = message.location()?.url || '';
    const expected = /Failed to load resource/.test(text)
      && /missing-700x500|not-an-image|favicon\.ico/.test(url);
    if (expected) ignored.push(`[${label}] ${text} (${url})`);
    else errors.push(`[${label}] console: ${text}${url ? ` (${url})` : ''}`);
  });
  return { errors, ignored };
}

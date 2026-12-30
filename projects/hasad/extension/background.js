// Hasad service worker (MV3). Downloads images and zip archives.
// Privacy: requests are sent only to the image URLs themselves, with
// credentials: 'omit' and no referrer. Nothing is sent to a third-party server.
import { buildDownloadPath, sanitizeFilename } from './lib/filename.js';
import { createZip, bytesToBase64 } from './lib/zip.js';
import { detectImageType, looksLikeTextDocument } from './lib/filetype.js';

const ROOT_FOLDER = 'hasad';
const MAX_IMAGE_BYTES = 60 * 1024 * 1024;
const MAX_ZIP_BYTES = 400 * 1024 * 1024;
const CONCURRENCY = 3;
const DOWNLOAD_TIMEOUT_MS = 120000;
const activeJobs = new Set();

class JobError extends Error {
  constructor(code) {
    super(code);
    this.name = 'JobError';
    this.code = code;
  }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || typeof message !== 'object') return undefined;

  if (message.type === 'hasad:ping') {
    sendResponse({ ok: true, version: chrome.runtime.getManifest().version });
    return undefined;
  }

  if (message.type === 'hasad:download') {
    const job = message;
    const items = Array.isArray(job.items) ? job.items : [];
    if (activeJobs.has(job.jobId)) {
      sendResponse({ accepted: false, error: 'duplicate' });
      return undefined;
    }
    activeJobs.add(job.jobId);
    startJob(job)
      .catch((error) => broadcast({
        type: 'hasad:done',
        jobId: job.jobId,
        phase: 'error',
        error: `تعذر بدء التنزيل: ${error?.message || String(error)}`,
        ok: 0,
        failed: items.length,
        total: items.length,
        failedItems: [],
        okItems: [],
        zip: { enabled: Boolean(job.zip?.enabled), ok: false, error: null },
      }))
      .finally(() => activeJobs.delete(job.jobId));
    sendResponse({ accepted: true, jobId: job.jobId });
    return undefined;
  }

  return undefined;
});

function broadcast(message) {
  return chrome.runtime.sendMessage(message).catch(() => {});
}

async function runPool(items, limit, worker) {
  let next = 0;
  const count = Math.min(limit, items.length);
  const runners = Array.from({ length: count }, async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      await worker(items[index], index);
    }
  });
  await Promise.all(runners);
}

function toBase64(bytes) {
  return bytesToBase64(bytes);
}

function dataUrl(bytes, mime) {
  return `data:${mime || 'application/octet-stream'};base64,${toBase64(bytes)}`;
}

/** Fetch one image without cookies or referrer and check that it really is an image. */
async function fetchImage(url) {
  let response;
  try {
    response = await fetch(url, {
      credentials: 'omit',
      cache: 'force-cache',
      referrerPolicy: 'no-referrer',
      redirect: 'follow',
    });
  } catch {
    throw new JobError('network');
  }
  if (!response.ok) {
    try { response.body?.cancel?.(); } catch { /* ignore */ }
    throw new JobError(`http:${response.status}`);
  }
  const mime = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  const declared = Number(response.headers.get('content-length') || 0);
  if (declared > MAX_IMAGE_BYTES) throw new JobError('too-large');
  let bytes;
  try {
    bytes = new Uint8Array(await response.arrayBuffer());
  } catch {
    throw new JobError('network');
  }
  if (!bytes.length) throw new JobError('empty');
  if (bytes.length > MAX_IMAGE_BYTES) throw new JobError('too-large');
  if (looksLikeTextDocument(bytes)) throw new JobError('not-image');
  const info = detectImageType({ bytes, mime, url });
  if (!info.type || !info.mime.startsWith('image/')) throw new JobError('not-image');
  return { bytes, type: info.type, mime: info.mime };
}

/** Wait until Chrome reports the download as complete or interrupted. */
function waitForDownload(downloadId) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let timer = null;
    const finish = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      chrome.downloads.onChanged.removeListener(onChanged);
      if (error) reject(error); else resolve();
    };
    const onChanged = (delta) => {
      if (delta.id !== downloadId || !delta.state) return;
      if (delta.state.current === 'complete') finish();
      else if (delta.state.current === 'interrupted') finish(new JobError('download-interrupted'));
    };
    chrome.downloads.onChanged.addListener(onChanged);
    timer = setTimeout(() => finish(new JobError('timeout')), DOWNLOAD_TIMEOUT_MS);
    chrome.downloads.search({ id: downloadId }).then((found) => {
      const item = found && found[0];
      if (!item) return;
      if (item.state === 'complete') finish();
      else if (item.state === 'interrupted') finish(new JobError('download-interrupted'));
    }).catch(() => {});
  });
}

async function saveFile(filename, bytes, mime) {
  let downloadId;
  try {
    downloadId = await chrome.downloads.download({
      url: dataUrl(bytes, mime),
      filename,
      conflictAction: 'uniquify',
      saveAs: false,
    });
  } catch {
    throw new JobError('download-failed');
  }
  if (typeof downloadId !== 'number') throw new JobError('download-failed');
  await waitForDownload(downloadId);
}

function errorCodeOf(error) {
  if (error instanceof JobError) return error.code;
  return 'unknown';
}

function zipErrorText(code) {
  if (code === 'download-interrupted') return 'قاطع المتصفح إنشاء ملف ZIP';
  if (code === 'download-failed') return 'تعذر حفظ ملف ZIP';
  if (code === 'timeout') return 'انتهت مهلة حفظ ملف ZIP';
  if (code === 'too-large') return 'حجم الصور أكبر من أن تُجمع في ملف ZIP واحد';
  return 'تعذر إنشاء ملف ZIP';
}

async function startJob(job) {
  const { jobId, items, zip, site, subfolder } = job;
  const useZip = Boolean(zip?.enabled);
  const state = {
    total: items.length,
    done: 0,
    ok: 0,
    failed: 0,
    zip: { enabled: useZip, filename: zip?.filename || '', ok: false, error: null },
  };
  const results = [];
  const zipEntries = [];
  let zipBytes = 0;

  await runPool(items, CONCURRENCY, async (item) => {
    let result;
    try {
      const fetched = await fetchImage(item.url);
      let filename = sanitizeFilename(item.filename || 'image', 'image');
      if (item.guess && fetched.type) {
        // The URL had no known extension; the real type comes from the bytes.
        filename = `${filename.replace(/\.[a-z0-9]{2,5}$/i, '') || 'image'}.${fetched.type}`;
      }
      if (!/\.[a-z0-9]{2,5}$/i.test(filename)) filename = `${filename}.${fetched.type}`;
      if (useZip) {
        zipBytes += fetched.bytes.length;
        if (zipBytes > MAX_ZIP_BYTES) throw new JobError('too-large');
        zipEntries.push({ name: item.zipName || filename, data: fetched.bytes });
        state.ok += 1;
        result = { id: item.id, ok: true, filename };
      } else {
        const path = buildDownloadPath(filename, { site, subfolder, root: ROOT_FOLDER });
        await saveFile(path, fetched.bytes, fetched.mime);
        state.ok += 1;
        result = { id: item.id, ok: true, filename: path };
      }
    } catch (error) {
      const code = errorCodeOf(error);
      state.failed += 1;
      result = { id: item.id, ok: false, error: code };
    }
    results.push(result);
    state.done += 1;
    broadcast({
      type: 'hasad:progress',
      jobId,
      phase: useZip ? 'fetch-zip' : 'fetch',
      done: state.done,
      total: state.total,
      ok: state.ok,
      failed: state.failed,
      last: result,
    });
  });

  if (useZip) {
    if (zipEntries.length > 0) {
      try {
        broadcast({ type: 'hasad:progress', jobId, phase: 'zip', done: state.done, total: state.total, ok: state.ok, failed: state.failed });
        const archive = createZip(zipEntries);
        const zipName = sanitizeFilename(String(zip.filename || 'hasad-images.zip'), 'hasad-images.zip');
        const path = buildDownloadPath(zipName, { site, subfolder: false, root: ROOT_FOLDER });
        await saveFile(path, archive, 'application/zip');
        state.zip.ok = true;
        state.zip.filename = zipName;
        state.zip.path = path;
      } catch (error) {
        state.zip.ok = false;
        state.zip.error = zipErrorText(errorCodeOf(error));
      }
    } else {
      state.zip.error = 'لا توجد صور ناجحة لجمعها في ملف ZIP';
    }
  }

  await broadcast({
    type: 'hasad:done',
    jobId,
    phase: 'done',
    ok: state.ok,
    failed: state.failed,
    total: state.total,
    zip: state.zip,
    okItems: results.filter((r) => r.ok),
    failedItems: results.filter((r) => !r.ok),
  });
}

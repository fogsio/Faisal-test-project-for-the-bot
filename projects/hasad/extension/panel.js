// Hasad popup / side panel app. Plain ES modules, no framework.
import { filterImages, normalizeFilters, DEFAULT_FILTERS, imageType } from './lib/filter.js';
import { buildFilename, uniqueFilename, siteSlug, zipFileName, DEFAULT_PATTERN } from './lib/filename.js';
import { hostOf, stripHash } from './lib/url.js';

const $ = (id) => document.getElementById(id);
const els = {
  pageHost: $('page-host'), pageTitle: $('page-title'), pageDot: $('page-dot'),
  btnRescan: $('btn-rescan'), btnSidepanel: $('btn-sidepanel'),
  q: $('q'), minW: $('min-w'), minH: $('min-h'), type: $('type'), onlyLarge: $('only-large'), hideTiny: $('hide-tiny'),
  statShown: $('stat-shown'), statSelected: $('stat-selected'),
  btnSelectAll: $('btn-select-all'), chkZip: $('chk-zip'),
  btnDownloadSelected: $('btn-download-selected'), btnDownloadAll: $('btn-download-all'),
  settings: document.querySelector('details.settings'), subfolder: $('subfolder'), pattern: $('pattern'), patternPreview: $('pattern-preview'),
  notice: $('notice'), loginWarning: $('login-warning'), errorBox: $('error-box'),
  summary: $('summary'), summaryText: $('summary-text'), btnRetryFailed: $('btn-retry-failed'),
  progress: $('progress'), progressText: $('progress-text'), progressCount: $('progress-count'),
  progressTrack: $('progress-track'), progressBar: $('progress-bar'),
  grid: $('grid'), empty: $('empty'),
};

const SETTINGS_KEY = 'hasad:settings';
const isSidePanel = document.body.classList.contains('side');
const LOGIN_MESSAGE = 'هذه الصفحة تحتاج إلى تسجيل الدخول. حصاد لا يفحص الصفحات المحمية ولا يتجاوز تسجيل الدخول. سجّل الدخول في المتصفح أولاً، ثم أعد فتح حصاد.';
const INTERNAL_PAGE_MESSAGE = 'لا يمكن فحص هذه الصفحة. صفحات المتصفح الداخلية ومتجر الإضافات لا تسمح بالوصول. افتح صفحة ويب عادية ثم أعد المحاولة.';

const state = {
  tabId: null,
  pageUrl: '',
  pageTitle: '',
  site: '',
  images: [],
  nextId: 1,
  selected: new Set(),
  filters: { ...DEFAULT_FILTERS },
  settings: { subfolder: true, pattern: DEFAULT_PATTERN },
  needsLogin: false,
  loginReason: '',
  scanning: false,
  scanned: false,
  hadScan: false,
  truncated: false,
  scanError: '',
  notice: null, // {text, kind}
  job: null, // running job
  lastResult: null,
  summary: '',
  lastAdded: 0,
};
let currentWindowId = null;
let persistTimer = null;
let summaryTimer = null;

/* ------------------------------- helpers ------------------------------- */

const isScannable = (url) => /^https?:\/\//i.test(url || '');
const byId = (id) => state.images.find((image) => image.id === id) || null;
const cacheKey = () => `hasad:tab:${state.tabId}`;

function visibleImages() {
  return filterImages(state.images, state.filters);
}

function okText(count) {
  if (count === 1) return 'صورة واحدة';
  if (count === 2) return 'صورتان';
  if (count >= 3 && count <= 10) return `${count} صور`;
  return `${count} صورة`;
}

function formatResultSummary(result) {
  if (!result) return '';
  if (result.phase === 'error') return result.error || 'تعذر بدء التنزيل.';
  const ok = Number(result.ok) || 0;
  const failed = Number(result.failed) || 0;
  const zip = result.zip || {};
  const parts = [];
  if (zip.enabled) {
    if (zip.ok) {
      // Bidi isolates keep the Latin file name readable inside the Arabic sentence.
      parts.push(`تم تنزيل ${okText(ok)} داخل ملف ZIP${zip.filename ? ` (\u2066${zip.filename}\u2069)` : ''}`);
    } else {
      parts.push(`فشل إنشاء ملف ZIP${zip.error ? `: ${zip.error}` : ''}`);
    }
    if (failed > 0) parts.push(`فشلت ${failed}`);
  } else {
    if (ok > 0) parts.push(`تم تنزيل ${okText(ok)}`);
    if (failed > 0) parts.push(`فشلت ${failed}`);
    if (ok === 0 && failed === 0) return 'لم يتم تنزيل أي صورة.';
  }
  return `${parts.join('، ')}.`;
}

function errorLabel(code) {
  const value = String(code || '');
  if (value === 'http:404' || value === 'http:410') return 'غير موجودة (404)';
  if (value === 'http:401' || value === 'http:403') return 'الموقع رفض التنزيل';
  if (value === 'http:429') return 'طلبات كثيرة (429)';
  if (value.startsWith('http:')) return `خطأ من الخادم (${value.slice(5)})`;
  if (value === 'not-image') return 'الرابط لا يعيد صورة';
  if (value === 'too-large') return 'الملف كبير جداً';
  if (value === 'empty') return 'ملف فارغ';
  if (value === 'timeout') return 'انتهت المهلة';
  if (value === 'network') return 'تعذر الاتصال أو منع الموقع الوصول';
  if (value === 'download-interrupted') return 'قاطع المتصفح التنزيل';
  if (value === 'download-failed') return 'تعذر حفظ الملف';
  return 'فشل التنزيل';
}

function sourceLabel(source) {
  switch (source) {
    case 'img': return '<img>';
    case 'srcset': return 'srcset';
    case 'lazy': return 'تحميل كسول';
    case 'picture': return '<picture>';
    case 'background': return 'خلفية CSS';
    case 'inline-style': return 'نمط مضمّن';
    case 'stylesheet': return 'ورقة CSS';
    case 'svg': return 'SVG';
    case 'meta': return 'meta';
    default: return source || '';
  }
}

function prettyUrl(url) {
  try {
    const parsed = new URL(url);
    const path = parsed.pathname === '/' ? '' : parsed.pathname;
    const text = `${parsed.hostname}${path}${parsed.search}`;
    return text.length > 70 ? `${text.slice(0, 67)}…` : text;
  } catch {
    return url;
  }
}

function setNotice(text, kind = 'info') {
  state.notice = text ? { text, kind } : null;
  renderMessages();
}

/* ------------------------------- settings ------------------------------ */

async function loadSettings() {
  try {
    const stored = await chrome.storage.local.get(SETTINGS_KEY);
    const saved = stored && stored[SETTINGS_KEY];
    if (saved && typeof saved === 'object') {
      state.filters = normalizeFilters({ ...DEFAULT_FILTERS, ...(saved.filters || {}), query: '' });
      state.settings = {
        subfolder: saved.settings?.subfolder !== false,
        pattern: String(saved.settings?.pattern || DEFAULT_PATTERN),
      };
    }
  } catch { /* keep defaults */ }
  syncControls();
}

function saveSettings() {
  try {
    chrome.storage.local.set({
      [SETTINGS_KEY]: {
        filters: { ...state.filters, query: '' },
        settings: state.settings,
      },
    }).catch(() => {});
  } catch { /* ignore */ }
}

function syncControls() {
  els.q.value = state.filters.query || '';
  els.minW.value = state.filters.minWidth > 0 ? String(state.filters.minWidth) : '';
  els.minH.value = state.filters.minHeight > 0 ? String(state.filters.minHeight) : '';
  els.type.value = state.filters.type || '';
  els.onlyLarge.checked = Boolean(state.filters.onlyLarge);
  els.hideTiny.checked = Boolean(state.filters.hideTiny);
  els.subfolder.checked = Boolean(state.settings.subfolder);
  els.pattern.value = state.settings.pattern || DEFAULT_PATTERN;
  updatePatternPreview();
}

function updatePatternPreview() {
  const sample = visibleImages()[0] || { url: 'https://example.com/photos/sunset.jpg', width: 1280, height: 720 };
  const type = imageType(sample) || 'jpg';
  const example = buildFilename(sample, {
    index: 0, site: state.site || 'example.com', pattern: state.settings.pattern, ext: type,
  });
  els.patternPreview.textContent = `مثال: ${example}`;
  els.patternPreview.dir = 'ltr';
  els.patternPreview.style.textAlign = 'right';
}

/* --------------------------- cache per tab ----------------------------- */

function persist() {
  if (state.tabId == null) return;
  clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    const payload = {
      url: state.pageUrl,
      site: state.site,
      title: state.pageTitle,
      scannedAt: Date.now(),
      needsLogin: state.needsLogin,
      loginReason: state.loginReason,
      truncated: state.truncated,
      images: state.images.map((image) => ({
        id: image.id, url: image.url, source: image.source, alt: image.alt,
        width: image.width, height: image.height, status: image.status, error: image.error, savedAs: image.savedAs,
      })),
      selected: state.images.filter((image) => state.selected.has(image.id)).map((image) => image.url),
      lastResult: state.lastResult,
    };
    try {
      chrome.storage.session.set({ [cacheKey()]: payload }).catch(() => {});
    } catch { /* ignore */ }
  }, 150);
}

async function restoreCache() {
  if (state.tabId == null) return;
  try {
    const stored = await chrome.storage.session.get(cacheKey());
    const cached = stored && stored[cacheKey()];
    if (!cached || cached.url !== state.pageUrl || !Array.isArray(cached.images)) return;
    const urlToId = new Map();
    let maxId = 0;
    state.images = cached.images.filter((image) => image && typeof image.url === 'string').map((image) => {
      const id = Number(image.id) || (maxId + 1);
      maxId = Math.max(maxId, id);
      urlToId.set(image.url, id);
      return {
        id, url: image.url, source: image.source || 'img', alt: image.alt || '',
        width: image.width ?? null, height: image.height ?? null,
        status: ['ok', 'failed'].includes(image.status) ? image.status : 'idle',
        error: image.error || '', savedAs: image.savedAs || '',
      };
    });
    state.nextId = maxId + 1;
    state.selected = new Set((cached.selected || []).map((url) => urlToId.get(url)).filter((id) => id != null));
    state.needsLogin = Boolean(cached.needsLogin);
    state.loginReason = cached.loginReason || '';
    state.truncated = Boolean(cached.truncated);
    state.lastResult = cached.lastResult || null;
    state.summary = state.lastResult ? formatResultSummary(state.lastResult) : '';
    state.scanned = state.images.length > 0 || state.needsLogin;
    state.hadScan = state.scanned;
  } catch { /* ignore broken cache */ }
}

/* ------------------------------- scanning ------------------------------ */

async function getTargetTab() {
  const tabs = await chrome.tabs.query({ currentWindow: true });
  const active = tabs.find((tab) => tab.active);
  if (active && isScannable(active.url)) return active;
  // Popup opened as its own tab or inside the side panel: use the newest web page tab.
  const webTabs = tabs.filter((tab) => isScannable(tab.url));
  webTabs.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0));
  return webTabs[0] || active || null;
}

async function scan({ merge = false } = {}) {
  if (state.scanning || state.job?.running) return;
  if (state.tabId == null) return;
  state.scanning = true;
  state.scanError = '';
  if (!merge) setNotice('', 'info');
  render();
  try {
    const tabId = state.tabId;
    await chrome.scripting.executeScript({ target: { tabId }, files: ['content/scan-page.js'] });
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => (globalThis.__hasadScanPage ? globalThis.__hasadScanPage() : null),
    });
    const result = results && results[0] ? results[0].result : null;
    if (!result || !Array.isArray(result.images)) throw new Error('empty-scan');

    if (result.url && stripHash(result.url) !== stripHash(state.pageUrl)) {
      // The tab navigated to another page since it was cached.
      state.pageUrl = result.url;
      state.site = result.site || hostOf(result.url);
      state.pageTitle = result.title || '';
      state.images = [];
      state.selected.clear();
      state.lastResult = null;
      state.summary = '';
    } else {
      state.pageTitle = result.title || state.pageTitle;
    }

    const wasScanned = state.hadScan;
    state.needsLogin = Boolean(result.needsLogin);
    state.loginReason = result.loginReason || '';
    state.truncated = Boolean(result.truncated);
    state.scanned = true;

    const existing = new Map(state.images.map((image) => [image.url, image]));
    let added = 0;
    for (const raw of result.images) {
      if (!raw || typeof raw.url !== 'string') continue;
      const known = existing.get(raw.url);
      if (known) {
        if (raw.width > 0 && raw.height > 0) { known.width = raw.width; known.height = raw.height; }
        if (!known.alt && raw.alt) known.alt = raw.alt;
        continue;
      }
      const image = {
        id: state.nextId++, url: raw.url, source: raw.source || 'img', alt: raw.alt || '',
        width: raw.width ?? null, height: raw.height ?? null,
        status: 'idle', error: '', savedAs: '',
      };
      state.images.push(image);
      existing.set(image.url, image);
      added += 1;
    }

    if (state.needsLogin) {
      state.job = null;
      state.lastResult = null;
      state.summary = '';
      setNotice('', 'info');
    } else if (merge && wasScanned && added > 0) {
      setNotice(added === 1
        ? 'أُضيفت صورة واحدة جديدة من الفحص الجديد.'
        : `أُضيفت ${added} صور جديدة من الفحص الجديد.`, 'info');
    } else {
      setNotice('', 'info');
    }
    state.hadScan = true;
    state.lastAdded = added;
    render();
    persist();
  } catch (error) {
    const message = String(error?.message || error);
    if (/cannot access|cannot be scripted|missing host permission|chrome:\/\/|extensions gallery|permission|empty-scan/i.test(message)) {
      state.scanError = INTERNAL_PAGE_MESSAGE;
    } else {
      state.scanError = `تعذر فحص الصفحة: ${message}`;
    }
    state.scanned = true;
    render();
  } finally {
    state.scanning = false;
    render();
  }
}

/* ------------------------------ rendering ------------------------------ */

function render() {
  els.pageHost.textContent = state.site || 'الصفحة الحالية';
  els.pageTitle.textContent = state.pageTitle || '';
  els.pageDot.classList.toggle('bad', Boolean(state.scanError || state.needsLogin));
  renderMessages();
  renderControls();
  renderGrid();
  updatePatternPreview();
}

function renderMessages() {
  if (state.notice) {
    els.notice.hidden = false;
    els.notice.className = `notice ${state.notice.kind || 'info'}`;
    els.notice.textContent = state.notice.text;
  } else {
    els.notice.hidden = true;
    els.notice.textContent = '';
  }

  els.loginWarning.hidden = !state.needsLogin;
  if (state.needsLogin) els.loginWarning.textContent = LOGIN_MESSAGE;

  els.errorBox.hidden = !state.scanError || state.needsLogin;
  if (state.scanError) els.errorBox.textContent = state.scanError;

  const job = state.job;
  els.progress.hidden = !job;
  if (job) {
    const percent = job.total > 0 ? Math.min(100, Math.round((job.done / job.total) * 100)) : 0;
    els.progressText.textContent = job.phase === 'zip' ? 'جارٍ إنشاء ملف ZIP…' : 'جارٍ التنزيل…';
    els.progressCount.textContent = `${job.done} / ${job.total}`;
    els.progressBar.style.width = `${percent}%`;
    els.progressTrack.setAttribute('aria-valuenow', String(percent));
  }

  const showSummary = Boolean(state.summary) && !job && !state.needsLogin && !state.scanError;
  els.summary.hidden = !showSummary;
  if (showSummary) {
    els.summaryText.textContent = state.summary;
    const result = state.lastResult;
    const hasFailed = Boolean(result && Array.isArray(result.failedIds) && result.failedIds.length > 0);
    els.btnRetryFailed.hidden = !hasFailed;
    els.btnRetryFailed.textContent = hasFailed ? `إعادة محاولة الفشل (${result.failedIds.length})` : 'إعادة محاولة الفشل';
    const zipFailed = Boolean(result && result.zip && result.zip.enabled && !result.zip.ok);
    els.summary.className = `notice ${zipFailed ? 'warn' : (result && result.failed > 0 && result.ok === 0 ? 'warn' : 'ok')}`;
  }
}

function renderControls() {
  const visible = state.needsLogin || state.scanError ? [] : visibleImages();
  const selectedVisible = visible.filter((image) => state.selected.has(image.id));
  const running = Boolean(state.job?.running);

  els.statShown.textContent = state.needsLogin || state.scanError
    ? 'المعروض 0 من 0'
    : `المعروض ${visible.length} من ${state.images.length}`;
  els.statSelected.textContent = `${selectedVisible.length} محددة`;

  const allSelected = visible.length > 0 && selectedVisible.length === visible.length;
  els.btnSelectAll.disabled = visible.length === 0 || running;
  els.btnSelectAll.textContent = allSelected ? 'إلغاء التحديد' : 'تحديد الكل';

  const zip = els.chkZip.checked;
  els.btnDownloadSelected.disabled = selectedVisible.length === 0 || running;
  els.btnDownloadAll.disabled = visible.length === 0 || running;
  els.btnDownloadSelected.textContent = zip
    ? `ZIP للمحدد (${selectedVisible.length})`
    : `تنزيل المحدد (${selectedVisible.length})`;
  els.btnDownloadAll.textContent = zip ? `ZIP للكل (${visible.length})` : `تنزيل الكل (${visible.length})`;
  els.btnRescan.disabled = state.scanning || running;
  els.btnRescan.textContent = state.scanning ? 'جارٍ الفحص…' : 'فحص جديد';
  els.q.disabled = running;
  els.minW.disabled = running;
  els.minH.disabled = running;
  els.type.disabled = running;
  els.onlyLarge.disabled = running;
  els.hideTiny.disabled = running;
  els.chkZip.disabled = running;
  els.subfolder.disabled = running;
  els.pattern.disabled = running;
}

function stateBadgeText(status) {
  if (status === 'queued') return '…';
  if (status === 'ok') return '✓';
  if (status === 'failed') return '✗';
  return '';
}

function actionText(image) {
  if (image.status === 'failed') return errorLabel(image.error);
  if (image.status === 'ok') return 'تم التنزيل';
  if (image.status === 'queued') return 'قيد التنزيل…';
  return '';
}

function applyCardState(card, image) {
  card.classList.toggle('is-selected', state.selected.has(image.id));
  card.classList.toggle('is-failed', image.status === 'failed');
  card.classList.toggle('is-ok', image.status === 'ok');
  card.classList.toggle('is-queued', image.status === 'queued');
  card.dataset.status = image.status;
  const badge = card.querySelector('.badge.state');
  if (badge) {
    badge.hidden = image.status === 'idle';
    badge.textContent = stateBadgeText(image.status);
  }
  const pick = card.querySelector('.pick-input');
  if (pick) pick.checked = state.selected.has(image.id);
  const err = card.querySelector('.err');
  if (err) {
    err.textContent = actionText(image);
    err.classList.toggle('fail', image.status === 'failed');
    err.classList.toggle('ok', image.status === 'ok');
    err.title = image.status === 'failed' ? errorLabel(image.error) : '';
  }
  const retry = card.querySelector('.retry');
  if (retry) retry.hidden = image.status !== 'failed';
}

function buildCard(image) {
  const card = document.createElement('article');
  card.className = 'shot';
  card.dataset.id = String(image.id);
  card.dataset.url = image.url;

  const thumbWrap = document.createElement('label');
  thumbWrap.className = 'thumb-wrap';
  const pick = document.createElement('input');
  pick.type = 'checkbox';
  pick.className = 'pick-input';
  pick.dataset.id = String(image.id);
  pick.checked = state.selected.has(image.id);
  pick.setAttribute('aria-label', 'تحديد الصورة');
  const thumb = document.createElement('span');
  thumb.className = 'thumb';
  const preview = document.createElement('img');
  preview.loading = 'lazy';
  preview.alt = image.alt || '';
  preview.src = image.url;
  preview.addEventListener('error', () => thumbWrap.classList.add('no-thumb'), { once: true });
  const noimg = document.createElement('span');
  noimg.className = 'noimg';
  noimg.textContent = 'لا معاينة';
  thumb.append(preview, noimg);
  const typeBadge = document.createElement('span');
  typeBadge.className = 'badge type';
  typeBadge.textContent = (imageType(image) || 'IMG').toUpperCase();
  const stateBadge = document.createElement('span');
  stateBadge.className = 'badge state';
  stateBadge.hidden = true;
  thumbWrap.append(pick, thumb, typeBadge, stateBadge);

  const info = document.createElement('div');
  info.className = 'info';
  const dims = document.createElement('div');
  dims.className = 'dims';
  const sizeText = image.width && image.height ? `${image.width} × ${image.height}` : 'المقاس غير معروف';
  dims.append(document.createTextNode(sizeText + ' '));
  const src = document.createElement('span');
  src.className = 'srctag';
  src.textContent = sourceLabel(image.source);
  dims.append(src);
  const alt = document.createElement('div');
  alt.className = `alt${image.alt ? '' : ' empty'}`;
  alt.textContent = image.alt || 'بلا وصف';
  alt.title = image.alt || '';
  const link = document.createElement('a');
  link.className = 'url';
  link.href = image.url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.dir = 'ltr';
  link.textContent = prettyUrl(image.url);
  link.title = image.url;
  info.append(dims, alt, link);

  const actions = document.createElement('div');
  actions.className = 'shot-actions';
  const err = document.createElement('span');
  err.className = 'err';
  const retry = document.createElement('button');
  retry.type = 'button';
  retry.className = 'retry';
  retry.dataset.id = String(image.id);
  retry.textContent = 'إعادة المحاولة';
  retry.hidden = true;
  actions.append(err, retry);

  card.append(thumbWrap, info, actions);
  applyCardState(card, image);
  return card;
}

function renderGrid() {
  els.grid.textContent = '';
  const blocked = state.needsLogin || Boolean(state.scanError);
  els.grid.hidden = blocked;

  if (blocked) {
    els.empty.hidden = true;
    return;
  }

  if (state.scanning && state.images.length === 0) {
    els.empty.hidden = false;
    showEmpty('جارٍ فحص الصفحة والبحث عن الصور…', 'قد يستغرق هذا بضع ثوانٍ على الصفحات الكبيرة.');
    return;
  }

  const visible = visibleImages();
  if (state.images.length === 0) {
    els.empty.hidden = false;
    if (state.scanned) showEmpty('لم نعثر على صور في هذه الصفحة.', 'قد تكون الصور تُحمَّل بعد التمرير. مرّر الصفحة إلى الأسفل ثم اضغط «فحص جديد».');
    else showEmpty('افتح صفحة ويب ثم اضغط «فحص جديد».', 'سيبحث حصاد عن الصور في الصفحة المفتوحة.');
    return;
  }

  if (visible.length === 0) {
    els.empty.hidden = false;
    showEmpty('لا توجد صور تطابق عوامل التصفية.', 'جرّب تغيير البحث أو المقاس أو إلغاء «إخفاء الأيقونات الصغيرة».', 'إعادة ضبط التصفية', resetFilters);
    return;
  }

  els.empty.hidden = true;
  const fragment = document.createDocumentFragment();
  for (const image of visible) fragment.append(buildCard(image));
  els.grid.append(fragment);
  if (state.truncated) setNotice('الصفحة فيها صور كثيرة جداً. عُرضت أول 1000 صورة فقط.', 'info');
}

function showEmpty(title, detail, actionLabel, onAction) {
  els.empty.textContent = '';
  const icon = document.createElement('span');
  icon.className = 'big';
  icon.setAttribute('aria-hidden', 'true');
  icon.textContent = '🌾';
  const strong = document.createElement('strong');
  strong.textContent = title;
  const p = document.createElement('span');
  p.textContent = detail || '';
  els.empty.append(icon, strong, p);
  if (actionLabel && onAction) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn ghost tiny';
    button.textContent = actionLabel;
    button.addEventListener('click', onAction);
    els.empty.append(button);
  }
}

function resetFilters() {
  state.filters = { ...DEFAULT_FILTERS };
  syncControls();
  saveSettings();
  render();
}

/* ------------------------------ selection ------------------------------ */

function toggleSelection(id, checked) {
  if (checked) state.selected.add(id); else state.selected.delete(id);
  const image = byId(id);
  const card = els.grid.querySelector(`.shot[data-id="${id}"]`);
  const visible = visibleImages();
  if (card && image) {
    applyCardState(card, image);
  }
  void visible;
  renderControls();
  persist();
}

function toggleSelectAll() {
  const visible = visibleImages();
  const allSelected = visible.length > 0 && visible.every((image) => state.selected.has(image.id));
  for (const image of visible) {
    if (allSelected) state.selected.delete(image.id); else state.selected.add(image.id);
  }
  renderGrid();
  renderControls();
  persist();
}

/* ------------------------------ downloads ------------------------------ */

async function ensureHostPermission() {
  const origins = ['http://*/*', 'https://*/*'];
  try {
    if (await chrome.permissions.contains({ origins })) return true;
    return await chrome.permissions.request({ origins });
  } catch {
    return false;
  }
}

function updateProgressCard(id) {
  const image = byId(id);
  const card = els.grid.querySelector(`.shot[data-id="${id}"]`);
  if (image && card) applyCardState(card, image);
}

async function startDownload(list, { zip }) {
  if (state.job?.running || list.length === 0) return;
  const granted = await ensureHostPermission();
  if (!granted) {
    setNotice('لم يُمنح إذن الوصول إلى المواقع. قد تفشل بعض الصور. اسمح به من نافذة المتصفح ثم أعد المحاولة.', 'warn');
  } else {
    setNotice('', 'info');
  }

  const visible = visibleImages();
  const usedNames = new Set();
  const items = list.map((image) => {
    const position = visible.findIndex((entry) => entry.id === image.id);
    const knownType = imageType(image);
    const filename = uniqueFilename(buildFilename(image, {
      index: position >= 0 ? position : 0,
      site: state.site,
      pattern: state.settings.pattern,
      ext: knownType || 'jpg',
    }), usedNames);
    return {
      id: image.id,
      url: image.url,
      filename,
      guess: !knownType,
      zipName: `${siteSlug(state.site)}/${filename}`,
    };
  });

  const jobId = `job-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const ids = new Set(items.map((item) => item.id));
  for (const image of state.images) {
    if (ids.has(image.id)) { image.status = 'queued'; image.error = ''; }
  }
  state.job = { jobId, running: true, zip: Boolean(zip), total: items.length, done: 0, ok: 0, failed: 0, ids, phase: 'fetch' };
  state.lastResult = null;
  state.summary = '';
  render();

  const payload = {
    type: 'hasad:download',
    jobId,
    items,
    zip: { enabled: Boolean(zip), filename: zipFileName(state.site) },
    site: state.site,
    subfolder: state.settings.subfolder,
  };
  try {
    const response = await chrome.runtime.sendMessage(payload);
    if (!response || !response.accepted) throw new Error(response?.error || 'no-response');
  } catch {
    finishJob({
      jobId, phase: 'error', ok: 0, failed: items.length,
      error: 'تعذر بدء التنزيل. أعد فتح حصاد ثم أعد المحاولة.',
      failedItems: items.map((item) => ({ id: item.id, ok: false, error: 'unknown' })),
      okItems: [], zip: { enabled: Boolean(zip), ok: false, error: null },
    });
  }
}

function onProgress(message) {
  const job = state.job;
  if (!job || message.jobId !== job.jobId) return;
  job.done = message.done ?? job.done;
  job.ok = message.ok ?? job.ok;
  job.failed = message.failed ?? job.failed;
  job.phase = message.phase || job.phase;
  job.total = message.total ?? job.total;
  const last = message.last;
  if (last && job.ids.has(last.id)) {
    const image = byId(last.id);
    if (image) {
      image.status = last.ok ? 'ok' : 'failed';
      image.error = last.ok ? '' : (last.error || 'unknown');
      image.savedAs = last.ok ? (last.filename || '') : '';
      updateProgressCard(last.id);
    }
  }
  renderMessages();
}

function finishJob(result) {
  const job = state.job;
  if (!job || result.jobId !== job.jobId) return;
  for (const item of result.okItems || []) {
    const image = byId(item.id);
    if (image) { image.status = 'ok'; image.error = ''; image.savedAs = item.filename || ''; }
  }
  for (const item of result.failedItems || []) {
    const image = byId(item.id);
    if (image) { image.status = 'failed'; image.error = item.error || 'unknown'; }
  }
  if (result.phase === 'error') {
    for (const image of state.images) {
      if (job.ids.has(image.id) && image.status === 'queued') { image.status = 'failed'; image.error = 'unknown'; }
    }
  }
  const failedItems = result.failedItems || [];
  state.job = null;
  state.lastResult = {
    jobId: job.jobId,
    ok: Number(result.ok) || 0,
    failed: Number(result.failed) || 0,
    total: Number(result.total) || job.total,
    phase: result.phase || 'done',
    error: result.error || '',
    zip: result.zip || { enabled: job.zip, ok: false, error: null },
    failedIds: failedItems.map((item) => item.id),
    zipEnabled: job.zip,
  };
  state.summary = formatResultSummary(state.lastResult);
  render();
  persist();
}

async function handleRetryFailed() {
  const result = state.lastResult;
  if (!result || state.job?.running || !Array.isArray(result.failedIds) || result.failedIds.length === 0) return;
  const list = result.failedIds.map(byId).filter(Boolean);
  // Failed images may be hidden by the current filters; retry works on any of them.
  if (list.length === 0) return;
  // Reuse startDownload, but build items only for the failed images.
  await startDownload(list, { zip: Boolean(result.zipEnabled) });
}

/* -------------------------------- events ------------------------------- */

function bindEvents() {
  const onFilterChange = () => {
    state.filters = normalizeFilters({
      query: els.q.value,
      minWidth: els.minW.value,
      minHeight: els.minH.value,
      type: els.type.value,
      onlyLarge: els.onlyLarge.checked,
      hideTiny: els.hideTiny.checked,
    });
    saveSettings();
    render();
  };
  els.q.addEventListener('input', onFilterChange);
  els.minW.addEventListener('input', onFilterChange);
  els.minH.addEventListener('input', onFilterChange);
  els.type.addEventListener('change', onFilterChange);
  els.onlyLarge.addEventListener('change', onFilterChange);
  els.hideTiny.addEventListener('change', onFilterChange);

  els.subfolder.addEventListener('change', () => {
    state.settings.subfolder = els.subfolder.checked;
    saveSettings();
    updatePatternPreview();
  });
  els.pattern.addEventListener('input', () => {
    state.settings.pattern = els.pattern.value;
    saveSettings();
    updatePatternPreview();
  });

  els.btnRescan.addEventListener('click', () => scan({ merge: true }));
  els.btnSelectAll.addEventListener('click', toggleSelectAll);
  els.chkZip.addEventListener('change', renderControls);
  els.btnDownloadSelected.addEventListener('click', () => {
    const list = visibleImages().filter((image) => state.selected.has(image.id));
    startDownload(list, { zip: els.chkZip.checked });
  });
  els.btnDownloadAll.addEventListener('click', () => {
    startDownload(visibleImages(), { zip: els.chkZip.checked });
  });
  els.btnRetryFailed.addEventListener('click', handleRetryFailed);

  els.grid.addEventListener('change', (event) => {
    const input = event.target.closest && event.target.closest('.pick-input');
    if (!input) return;
    toggleSelection(Number(input.dataset.id), input.checked);
  });
  els.grid.addEventListener('click', (event) => {
    const button = event.target.closest && event.target.closest('.retry');
    if (!button || state.job?.running) return;
    const image = byId(Number(button.dataset.id));
    if (!image) return;
    startDownload([image], { zip: false });
  });

  chrome.runtime.onMessage.addListener((message) => {
    if (!message || typeof message !== 'object' || !state.job) return;
    if (message.jobId !== state.job.jobId) return;
    if (message.type === 'hasad:progress') onProgress(message);
    else if (message.type === 'hasad:done') finishJob(message);
  });

  if (els.btnSidepanel) {
    const supported = !isSidePanel && chrome.sidePanel && typeof chrome.sidePanel.open === 'function';
    els.btnSidepanel.hidden = !supported;
    els.btnSidepanel.addEventListener('click', () => {
      if (!supported || currentWindowId == null) return;
      // sidePanel.open() must be called while the click gesture is still active.
      chrome.sidePanel.open({ windowId: currentWindowId }).then(() => window.close()).catch(() => {});
    });
  }
}

async function init() {
  bindEvents();
  render();
  try { currentWindowId = (await chrome.windows.getCurrent()).id; } catch { currentWindowId = null; }

  let tab = null;
  try { tab = await getTargetTab(); } catch { tab = null; }
  if (!tab || !isScannable(tab.url)) {
    state.site = '';
    state.scanError = INTERNAL_PAGE_MESSAGE;
    state.scanned = true;
    render();
    return;
  }
  state.tabId = tab.id;
  state.pageUrl = tab.url;
  state.pageTitle = tab.title || '';
  state.site = hostOf(tab.url) || tab.url;
  await loadSettings();
  await restoreCache();
  render();
  // Auto-scan and merge with anything already cached for this tab.
  await scan({ merge: true });
}

init();

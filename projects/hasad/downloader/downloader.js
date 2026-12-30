// Hasad fallback page logic: direct image URL, public page URL (direct or via a
// proxy the user chooses) and the bookmarklet. Honest about CORS limits.
import { isHttpUrl, hostOf } from '../extension/lib/url.js';
import { scanHtml } from '../extension/lib/html-scan.js';
import { filterImages, DEFAULT_FILTERS, imageType } from '../extension/lib/filter.js';
import { buildBookmarklet } from './bookmarklet.js';

const $ = (id) => document.getElementById(id);
const els = {
  directForm: $('direct-form'), directUrl: $('direct-url'),
  pageForm: $('page-form'), pageUrl: $('page-url'), btnScanPage: $('btn-scan-page'),
  useProxy: $('use-proxy'), proxyRow: $('proxy-row'), proxyPrefix: $('proxy-prefix'),
  pageMsg: $('page-msg'),
  resultsSection: $('results-section'), resultsGrid: $('results-grid'), resultsEmpty: $('results-empty'),
  q: $('q'), hideTiny: $('hide-tiny'), stat: $('stat'),
  bmLink: $('bm-link'), bmCopy: $('bm-copy'), bmCode: $('bm-code'), bmCopyMsg: $('bm-copy-msg'),
};

const state = {
  items: [],
  nextId: 1,
  filters: { ...DEFAULT_FILTERS },
  busy: false,
};

const SOURCE_LABELS = {
  direct: 'رابط مباشر',
  img: '<img>',
  srcset: 'srcset',
  lazy: 'تحميل كسول',
  picture: '<picture>',
  background: 'خلفية CSS',
  'inline-style': 'نمط مضمّن',
  stylesheet: 'ورقة CSS',
  svg: 'SVG',
  meta: 'meta',
};

const BLOCKED_MESSAGE = 'لم نتمكن من قراءة الصفحة. الأرجح أن الموقع يمنع الصفحات الأخرى من قراءة محتواه (حماية CORS)، وهذا طبيعي في صفحات الويب العادية. الحلول: ١) استخدم إضافة «حصاد» في متصفحك — تعمل على أي صفحة تفتحها. ٢) فعّل «وسيط CORS عام» (للصفحات العامة فقط، والوسيط يرى الرابط). ٣) استخدم زر الحفظ (Bookmarklet) من هذه الصفحة.';

/* ------------------------------- messages ------------------------------ */

function showPageMessage(text, kind = 'info') {
  els.pageMsg.hidden = !text;
  els.pageMsg.className = `notice ${kind}`;
  els.pageMsg.textContent = text || '';
}

function setBusy(busy) {
  state.busy = busy;
  els.btnScanPage.disabled = busy;
  els.btnScanPage.textContent = busy ? 'جارٍ الفحص…' : 'افحص الصفحة';
  $('btn-direct').disabled = busy;
}

/* ------------------------------- results ------------------------------- */

function visibleItems() {
  return filterImages(state.items, state.filters);
}

function renderResults() {
  els.resultsSection.hidden = state.items.length === 0;
  const visible = visibleItems();
  els.stat.textContent = `المعروض ${visible.length} من ${state.items.length}`;
  els.resultsGrid.textContent = '';
  if (visible.length === 0) {
    els.resultsEmpty.hidden = false;
    els.resultsEmpty.textContent = state.items.length === 0
      ? 'لا توجد نتائج بعد.'
      : 'لا توجد صور تطابق البحث أو عوامل التصفية. جرّب البحث باسم آخر أو ألغِ «إخفاء الأيقونات الصغيرة».';
    return;
  }
  els.resultsEmpty.hidden = true;
  const fragment = document.createDocumentFragment();
  for (const item of visible) fragment.append(buildCard(item));
  els.resultsGrid.append(fragment);
}

function dimsText(item) {
  return item.width && item.height ? `${item.width} × ${item.height}` : 'المقاس غير معروف';
}

function buildCard(item) {
  const card = document.createElement('article');
  card.className = 'shot';
  card.dataset.url = item.url;

  const thumb = document.createElement('div');
  thumb.className = 'thumb';
  const preview = document.createElement('img');
  preview.loading = 'lazy';
  preview.alt = item.alt || '';
  preview.src = item.url;
  const noimg = document.createElement('span');
  noimg.className = 'noimg';
  noimg.textContent = 'لا معاينة';
  const badge = document.createElement('span');
  badge.className = 'badge';
  badge.textContent = (imageType(item) || 'IMG').toUpperCase();
  thumb.append(preview, noimg, badge);
  preview.addEventListener('error', () => thumb.classList.add('no-thumb'));
  preview.addEventListener('load', () => {
    if (preview.naturalWidth > 0 && preview.naturalHeight > 0 && !item.measured) {
      item.measured = true;
      item.width = preview.naturalWidth;
      item.height = preview.naturalHeight;
      const dimsNode = card.querySelector('.dims');
      if (dimsNode) dimsNode.textContent = dimsText(item);
    }
  });

  const info = document.createElement('div');
  info.className = 'info';
  const dims = document.createElement('div');
  dims.className = 'dims';
  dims.textContent = dimsText(item);
  const alt = document.createElement('div');
  alt.className = `alt${item.alt ? '' : ' empty'}`;
  alt.textContent = item.alt || 'بلا وصف';
  alt.title = item.alt || '';
  const origin = document.createElement('div');
  origin.className = 'origin';
  origin.dir = 'ltr';
  origin.title = item.url;
  origin.textContent = `${SOURCE_LABELS[item.source] || item.source || ''} · ${shortUrl(item.url)}`;
  info.append(dims, alt, origin);

  const acts = document.createElement('div');
  acts.className = 'acts';
  const download = document.createElement('a');
  download.className = 'btn primary';
  download.href = item.url;
  download.download = '';
  download.target = '_blank';
  download.rel = 'noopener noreferrer';
  download.textContent = 'تنزيل';
  download.setAttribute('aria-label', `تنزيل ${item.alt || 'الصورة'}`);
  const open = document.createElement('a');
  open.className = 'btn secondary';
  open.href = item.url;
  open.target = '_blank';
  open.rel = 'noopener noreferrer';
  open.textContent = 'فتح';
  acts.append(download, open);

  card.append(thumb, info, acts);
  return card;
}

function shortUrl(url) {
  try {
    const parsed = new URL(url);
    const text = `${parsed.hostname}${parsed.pathname === '/' ? '' : parsed.pathname}${parsed.search}`;
    return text.length > 54 ? `${text.slice(0, 51)}…` : text;
  } catch {
    return url;
  }
}

function setItems(items) {
  state.nextId = 1;
  state.items = items.map((item) => ({
    id: state.nextId++,
    url: item.url,
    source: item.source || 'img',
    alt: item.alt || '',
    width: item.width ?? null,
    height: item.height ?? null,
  }));
  renderResults();
  if (state.items.length) els.resultsSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/* ------------------------------ direct URL ----------------------------- */

function handleDirect(event) {
  event.preventDefault();
  const url = els.directUrl.value.trim();
  if (!url || !isHttpUrl(url)) {
    setItems([]);
    els.resultsSection.hidden = false;
    els.resultsGrid.textContent = '';
    els.resultsEmpty.hidden = false;
    els.resultsEmpty.textContent = 'أدخل رابط صورة صحيحاً يبدأ بـ http:// أو https://.';
    els.stat.textContent = '';
    return;
  }
  setItems([{ url, source: 'direct', alt: '' }]);
}

/* ------------------------------ public page ---------------------------- */

function itemFromCandidate(candidate) {
  return {
    url: candidate.url,
    source: candidate.source,
    alt: candidate.alt || '',
    width: candidate.width ?? null,
    height: candidate.height ?? null,
  };
}

async function handleScanPage(event) {
  event.preventDefault();
  if (state.busy) return;
  const pageUrl = els.pageUrl.value.trim();
  if (!pageUrl || !isHttpUrl(pageUrl)) {
    showPageMessage('أدخل رابط صفحة صحيحاً يبدأ بـ http:// أو https://.', 'warn');
    return;
  }
  const useProxy = els.useProxy.checked;
  const prefix = els.proxyPrefix.value.trim();
  if (useProxy && !isHttpUrl(prefix)) {
    showPageMessage('عنوان الوسيط يجب أن يبدأ بـ http:// أو https:// (أو ألغِ خيار الوسيط).', 'warn');
    return;
  }

  setBusy(true);
  showPageMessage(useProxy
    ? 'جارٍ قراءة الصفحة عبر الوسيط العام…'
    : 'جارٍ محاولة قراءة الصفحة مباشرة…', 'info');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  let response;
  try {
    const target = useProxy ? prefix + encodeURIComponent(pageUrl) : pageUrl;
    response = await fetch(target, { credentials: 'omit', redirect: 'follow', signal: controller.signal });
  } catch (error) {
    clearTimeout(timer);
    setBusy(false);
    if (error && error.name === 'AbortError') {
      showPageMessage('انتهت المهلة (15 ثانية) دون رد من الموقع. جرّب مرة أخرى، أو استخدم الإضافة في متصفحك.', 'warn');
    } else if (useProxy) {
      showPageMessage('تعذر الاتصال بالوسيط العام. قد يكون الوسيط متوقفاً أو الرابط غير صحيح. جرّب إلغاء الوسيط أو ضع عنوان وسيط آخر، أو استخدم إضافة «حصاد».', 'warn');
    } else {
      showPageMessage(BLOCKED_MESSAGE, 'warn');
    }
    return;
  }
  clearTimeout(timer);

  if (!response.ok) {
    setBusy(false);
    const reason = response.status === 401 || response.status === 403
      ? ' قد يكون الموقع محمياً أو يمنع القراءة من خارجه.'
      : response.status === 404 ? ' تأكد من الرابط.' : '';
    showPageMessage(`الخادم رفض الطلب (رمز ${response.status}).${reason}`, 'warn');
    return;
  }

  let html = '';
  try {
    html = await response.text();
  } catch {
    setBusy(false);
    showPageMessage('تعذر قراءة محتوى الصفحة.', 'warn');
    return;
  }
  setBusy(false);

  const images = scanHtml(html, pageUrl);
  if (images.length === 0) {
    setItems([]);
    showPageMessage('قُرئت الصفحة لكن لم نعثر على صور في كود HTML. قد تكون الصور تُحمَّل بجافاسكربت، أو أن الصفحة تحتاج إلى تسجيل دخول. إضافة «حصاد» تفحص الصفحة كما تظهر في متصفحك بعد تحميلها بالكامل.', 'info');
    return;
  }

  const host = hostOf(pageUrl);
  showPageMessage(`تم العثور على ${images.length} صورة في كود HTML الخاص بصفحة ${host}${useProxy ? ' (عبر الوسيط)' : ''}. الصور التي يحمّلها الموقع بجافاسكربت قد لا تظهر هنا.`, 'ok');
  setItems(images.map(itemFromCandidate));
}

/* ------------------------------ bookmarklet ---------------------------- */

function setupBookmarklet() {
  let code = '';
  try {
    code = buildBookmarklet();
  } catch {
    code = '';
  }
  els.bmLink.href = code || '#';
  els.bmCode.value = code;

  els.bmCopy.addEventListener('click', async () => {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      els.bmCopyMsg.textContent = 'تم نسخ الكود.';
    } catch {
      els.bmCode.focus();
      els.bmCode.select();
      els.bmCopyMsg.textContent = 'انسخ الكود من المربع أدناه (Ctrl+C).';
    }
    setTimeout(() => { els.bmCopyMsg.textContent = ''; }, 4000);
  });
}

/* -------------------------------- events ------------------------------- */

function bindEvents() {
  els.directForm.addEventListener('submit', handleDirect);
  els.pageForm.addEventListener('submit', handleScanPage);

  els.useProxy.addEventListener('change', () => {
    els.proxyRow.hidden = !els.useProxy.checked;
    if (els.useProxy.checked) els.proxyPrefix.focus();
  });

  const onFilter = () => {
    state.filters = { ...state.filters, query: els.q.value, hideTiny: els.hideTiny.checked };
    renderResults();
  };
  els.q.addEventListener('input', onFilter);
  els.hideTiny.addEventListener('change', onFilter);
}

bindEvents();
setupBookmarklet();

import './styles.css';
import {
  CHIP_GROUPS,
  ENGINES,
  MAX_IMAGES,
  PROMPT_EXAMPLES,
  PROVIDER_LABELS,
  SIZE_MAX,
  SIZE_MIN,
  SIZE_PRESETS,
  type SizePreset,
} from './lib/constants';
import { describeAllFailed } from './lib/errors';
import { createRecordId, openHistoryStore, type HistoryInput, type HistoryRecord, type HistoryStore } from './lib/history';
import { pngFilename, readImageSize, saveBlob, toPngBlob } from './lib/image';
import { appendChip, cleanNegative, cleanPrompt, hasArabic, sentPrompt, shouldResetEnglish } from './lib/prompt';
import { generateImage, RateLimitTracker } from './lib/providers';
import { batchSeeds, formatSeed, parseSeedInput, randomSeed, varySeed } from './lib/seed';
import { TRANSLATE_MESSAGES, TranslateError, translateToEnglish } from './lib/translate';
import {
  AllProvidersFailedError,
  CancelledError,
  type Engine,
  type GenerationEvent,
  type GenerationRequest,
  type ProviderId,
  type ProviderKeys,
} from './lib/types';
import { makeIcon } from './ui/icons';

// ---------------------------------------------------------------------------
// Tiny DOM helpers
// ---------------------------------------------------------------------------

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing element #${id}`);
  return node as T;
}

type SizeId = SizePreset['id'] | 'custom';

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

const KEYS_STORAGE = 'lawha.keys.v1';

const state = {
  promptAr: '',
  translatedFrom: null as string | null,
  englishTouched: false,
  sizeId: 'square' as SizeId,
  customWidth: 1024,
  customHeight: 1024,
  count: 1,
  engine: 'auto' as Engine,
  seed: randomSeed(),
  seedLocked: false,
  keys: { pollinations: '', huggingface: '' } as ProviderKeys,
};

const rateTracker = new RateLimitTracker();
let busy = false;
let translating = false;
let activeController: AbortController | null = null;

let store: HistoryStore | null = null;
let records: HistoryRecord[] = [];
let historyReady: Promise<void> = Promise.resolve();
const objectUrls = new Map<string, string>();

// ---------------------------------------------------------------------------
// Form elements
// ---------------------------------------------------------------------------

const arBox = el<HTMLTextAreaElement>('prompt-ar');
const enBox = el<HTMLTextAreaElement>('prompt-en');
const negInput = el<HTMLInputElement>('negative');
const seedInput = el<HTMLInputElement>('seed');
const engineSelect = el<HTMLSelectElement>('engine');
const translateStatus = el<HTMLParagraphElement>('translate-status');
const formError = el<HTMLParagraphElement>('form-error');
const statusPanel = el<HTMLElement>('status-panel');
const statusMain = el<HTMLParagraphElement>('status-main');
const statusSub = el<HTMLParagraphElement>('status-sub');
const cancelBtn = el<HTMLButtonElement>('cancel-btn');
const errorPanel = el<HTMLElement>('error-panel');

function clampDimension(value: number): number {
  if (!Number.isFinite(value)) return 1024;
  return Math.min(SIZE_MAX, Math.max(SIZE_MIN, Math.round(value)));
}

function clearFormError(): void {
  formError.hidden = true;
  formError.textContent = '';
}

function showFormError(message: string): void {
  formError.textContent = message;
  formError.hidden = false;
}

function setInlineStatus(node: HTMLElement, text: string, tone: 'none' | 'pending' | 'ok' | 'error' | 'warn'): void {
  node.textContent = text;
  if (tone === 'none' || !text) node.removeAttribute('data-tone');
  else node.dataset.tone = tone;
}

function setTranslateStatus(text: string, tone: 'none' | 'pending' | 'ok' | 'error' | 'warn'): void {
  setInlineStatus(translateStatus, text, tone);
}

// ---------------------------------------------------------------------------
// Toast
// ---------------------------------------------------------------------------

let toastTimer: number | undefined;

function showToast(message: string, duration = 2600): void {
  const toast = el('toast');
  toast.textContent = message;
  toast.hidden = false;
  if (toastTimer) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toast.hidden = true;
  }, duration);
}

// ---------------------------------------------------------------------------
// Static lists: examples, chips, sizes, counts, engines
// ---------------------------------------------------------------------------

function renderExamples(): void {
  const wrap = el('examples');
  const buttons = PROMPT_EXAMPLES.map((example) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'example-chip';
    button.textContent = example.label;
    button.title = example.prompt;
    button.addEventListener('click', () => {
      arBox.value = example.prompt;
      onArabicInput();
      arBox.focus();
    });
    return button;
  });
  wrap.replaceChildren(...buttons);
}

function renderChips(): void {
  const wrap = el('chips');
  const groups = CHIP_GROUPS.map((group) => {
    const container = document.createElement('div');
    container.className = 'chip-group';
    const label = document.createElement('div');
    label.className = 'chip-group-label';
    label.textContent = group.label;
    const row = document.createElement('div');
    row.className = 'chip-row';
    for (const chip of group.chips) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'chip';
      button.lang = 'en';
      button.dir = 'ltr';
      button.textContent = chip;
      button.title = `إضافة: ${chip}`;
      button.addEventListener('click', () => applyChip(chip));
      row.appendChild(button);
    }
    container.append(label, row);
    return container;
  });
  wrap.replaceChildren(...groups);
}

function applyChip(chip: string): void {
  const next = appendChip(enBox.value, chip);
  enBox.value = next;
  state.englishTouched = true;
  clearFormError();
}

const PRESET_ICONS: Record<SizeId, string> = {
  square: 'square',
  portrait: 'portrait',
  landscape: 'landscape',
  phone: 'phone',
  custom: 'custom',
};

function renderSizePresets(): void {
  const wrap = el('size-presets');
  const items: { id: SizeId; label: string; dims: string }[] = [
    ...SIZE_PRESETS.map((preset) => ({ id: preset.id as SizeId, label: preset.label, dims: `${preset.width}×${preset.height}` })),
    { id: 'custom', label: 'مخصص', dims: 'حسب اختيارك' },
  ];
  const buttons = items.map((item) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'preset';
    button.setAttribute('role', 'radio');
    button.dataset.size = item.id;
    button.setAttribute('aria-checked', state.sizeId === item.id ? 'true' : 'false');

    const icon = document.createElement('span');
    icon.className = 'preset-icon';
    icon.appendChild(makeIcon(PRESET_ICONS[item.id]));

    const text = document.createElement('span');
    text.className = 'preset-text';
    const name = document.createElement('span');
    name.className = 'preset-name';
    name.textContent = item.label;
    const dims = document.createElement('span');
    dims.className = 'preset-dims';
    dims.textContent = item.dims;
    text.append(name, dims);

    button.append(icon, text);
    button.addEventListener('click', () => selectSize(item.id));
    return button;
  });
  wrap.replaceChildren(...buttons);
}

function selectSize(id: SizeId): void {
  state.sizeId = id;
  clearFormError();
  updateSizeUi();
}

function updateSizeUi(): void {
  for (const button of el('size-presets').querySelectorAll<HTMLButtonElement>('.preset')) {
    button.setAttribute('aria-checked', button.dataset.size === state.sizeId ? 'true' : 'false');
  }
  const custom = el('custom-size');
  custom.hidden = state.sizeId !== 'custom';
  if (state.sizeId === 'custom') {
    el<HTMLInputElement>('custom-width').value = String(state.customWidth);
    el<HTMLInputElement>('custom-height').value = String(state.customHeight);
  }
}

function readSize(): { width: number; height: number } | null {
  if (state.sizeId !== 'custom') {
    const preset = SIZE_PRESETS.find((item) => item.id === state.sizeId);
    return preset ? { width: preset.width, height: preset.height } : { width: 1024, height: 1024 };
  }
  const width = Number(el<HTMLInputElement>('custom-width').value);
  const height = Number(el<HTMLInputElement>('custom-height').value);
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width < SIZE_MIN ||
    height < SIZE_MIN ||
    width > SIZE_MAX ||
    height > SIZE_MAX
  ) {
    return null;
  }
  return { width: Math.round(width), height: Math.round(height) };
}

function renderCounts(): void {
  const wrap = el('count-group');
  const buttons: HTMLButtonElement[] = [];
  for (let n = 1; n <= MAX_IMAGES; n += 1) {
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('role', 'radio');
    button.dataset.count = String(n);
    button.setAttribute('aria-label', n === 1 ? 'صورة واحدة' : `${n} صور`);
    button.setAttribute('aria-checked', n === state.count ? 'true' : 'false');
    button.textContent = String(n);
    button.addEventListener('click', () => {
      state.count = n;
      clearFormError();
      for (const other of wrap.querySelectorAll<HTMLButtonElement>('button')) {
        other.setAttribute('aria-checked', other.dataset.count === String(n) ? 'true' : 'false');
      }
    });
    buttons.push(button);
  }
  wrap.replaceChildren(...buttons);
}

function renderEngines(): void {
  const options = ENGINES.map((item) => {
    const option = document.createElement('option');
    option.value = item.id;
    option.textContent = item.label;
    return option;
  });
  engineSelect.replaceChildren(...options);
  engineSelect.value = state.engine;
  updateEngineHint();
}

function updateEngineHint(): void {
  const current = ENGINES.find((item) => item.id === state.engine);
  el('engine-hint').textContent = current ? current.hint : '';
}

// ---------------------------------------------------------------------------
// Seeds
// ---------------------------------------------------------------------------

function updateSeedLockUi(): void {
  const button = el<HTMLButtonElement>('seed-lock');
  button.setAttribute('aria-pressed', state.seedLocked ? 'true' : 'false');
  button.setAttribute('aria-label', state.seedLocked ? 'فتح قفل البذرة' : 'قفل البذرة');
  button.title = state.seedLocked ? 'البذرة مقفولة: اضغط لفتحها' : 'اضغط لقفل البذرة عند القيمة الحالية';
  button.replaceChildren(makeIcon(state.seedLocked ? 'lock' : 'unlock'));
}

function validateSeedInput(): number | null {
  const parsed = parseSeedInput(seedInput.value);
  if (parsed === null) seedInput.setAttribute('aria-invalid', 'true');
  else {
    seedInput.removeAttribute('aria-invalid');
    state.seed = parsed;
  }
  return parsed;
}

// ---------------------------------------------------------------------------
// Keys (advanced, optional)
// ---------------------------------------------------------------------------

function loadKeys(): ProviderKeys {
  try {
    const raw = localStorage.getItem(KEYS_STORAGE);
    if (!raw) return { pollinations: '', huggingface: '' };
    const parsed = JSON.parse(raw) as Partial<ProviderKeys>;
    return {
      pollinations: typeof parsed.pollinations === 'string' ? parsed.pollinations : '',
      huggingface: typeof parsed.huggingface === 'string' ? parsed.huggingface : '',
    };
  } catch {
    return { pollinations: '', huggingface: '' };
  }
}

function persistKeys(keys: ProviderKeys): boolean {
  try {
    if (!keys.pollinations && !keys.huggingface) localStorage.removeItem(KEYS_STORAGE);
    else localStorage.setItem(KEYS_STORAGE, JSON.stringify(keys));
    return true;
  } catch {
    return false;
  }
}

function updateKeysUi(): void {
  el('keys-badge').hidden = !(state.keys.pollinations || state.keys.huggingface);
}

function setupKeys(): void {
  state.keys = loadKeys();
  el<HTMLInputElement>('hf-token').value = state.keys.huggingface;
  el<HTMLInputElement>('poll-key').value = state.keys.pollinations;
  updateKeysUi();
}

function saveKeys(): void {
  state.keys = {
    huggingface: el<HTMLInputElement>('hf-token').value.trim(),
    pollinations: el<HTMLInputElement>('poll-key').value.trim(),
  };
  const ok = persistKeys(state.keys);
  setInlineStatus(
    el('keys-status'),
    ok ? 'حُفظت المفاتيح في هذا المتصفح فقط.' : 'تعذّر الحفظ في هذا المتصفح (قد يكون التخزين معطّلاً).',
    ok ? 'ok' : 'error',
  );
  updateKeysUi();
}

function clearKeys(): void {
  state.keys = { pollinations: '', huggingface: '' };
  el<HTMLInputElement>('hf-token').value = '';
  el<HTMLInputElement>('poll-key').value = '';
  persistKeys(state.keys);
  setInlineStatus(el('keys-status'), 'مُسحت المفاتيح.', 'ok');
  updateKeysUi();
}

// ---------------------------------------------------------------------------
// Prompt inputs
// ---------------------------------------------------------------------------

function onArabicInput(): void {
  clearFormError();
  if (
    shouldResetEnglish({
      english: enBox.value,
      translatedFrom: state.translatedFrom,
      englishTouched: state.englishTouched,
    })
  ) {
    enBox.value = '';
    state.translatedFrom = null;
    state.englishTouched = false;
    setTranslateStatus('', 'none');
  }
}

function onEnglishInput(): void {
  state.englishTouched = true;
  clearFormError();
}

// ---------------------------------------------------------------------------
// Translation
// ---------------------------------------------------------------------------

async function handleTranslateClick(): Promise<void> {
  if (translating || busy) return;
  clearFormError();
  const arabic = cleanPrompt(arBox.value);
  if (!arabic) {
    setTranslateStatus('اكتب الوصف أولاً ثم اضغط «ترجمة النص».', 'warn');
    arBox.focus();
    return;
  }
  if (!hasArabic(arabic)) {
    enBox.value = arabic;
    state.translatedFrom = null;
    state.englishTouched = false;
    setTranslateStatus('النص إنجليزي بالفعل، نُسخ إلى خانة الإنجليزية.', 'ok');
    return;
  }

  translating = true;
  updateBusyUi();
  setTranslateStatus('جاري الترجمة…', 'pending');
  try {
    const english = await translateToEnglish(arabic);
    if (cleanPrompt(arBox.value) === arabic) {
      enBox.value = english;
      state.translatedFrom = arabic;
      state.englishTouched = false;
    }
    setTranslateStatus('تمت الترجمة. يمكنك تعديل النص الإنجليزي أو إضافة كلمات مساعدة.', 'ok');
  } catch (error) {
    const kind = error instanceof TranslateError ? error.kind : 'error';
    setTranslateStatus(TRANSLATE_MESSAGES[kind], 'error');
  } finally {
    translating = false;
    updateBusyUi();
  }
}

// ---------------------------------------------------------------------------
// Status panel + error panel
// ---------------------------------------------------------------------------

const statusState = {
  index: 0,
  total: 1,
  providerId: null as ProviderId | null,
  waitingSeconds: 0,
  startedAt: 0,
  cancelRequested: false,
};
let statusTick: number | undefined;
let statusHideTimer: number | undefined;

function renderLoadingStatus(): void {
  if (statusState.cancelRequested) {
    statusMain.textContent = 'جاري الإلغاء…';
    statusSub.textContent = '';
    return;
  }
  const elapsed = Math.max(0, Math.floor((Date.now() - statusState.startedAt) / 1000));
  let main: string;
  if (statusState.waitingSeconds > 0) {
    main = `الخدمات المجانية مزدحمة الآن. إعادة المحاولة بعد ${statusState.waitingSeconds} ثانية…`;
  } else if (statusState.total === 1) {
    main = 'جاري توليد الصورة…';
  } else {
    main = `جاري توليد الصورة ${Math.min(statusState.index + 1, statusState.total)} من ${statusState.total}…`;
  }
  statusMain.textContent = main;
  const parts: string[] = [];
  if (statusState.providerId) parts.push(`المزوّد: ${PROVIDER_LABELS[statusState.providerId]}`);
  if (statusState.startedAt > 0) parts.push(`مضى ${elapsed} ثانية`);
  statusSub.textContent =
    parts.length > 0 ? parts.join(' · ') : 'قد يستغرق التوليد من 10 إلى 60 ثانية على الخدمات المجانية.';
}

function beginLoadingStatus(total: number): void {
  if (statusHideTimer) window.clearTimeout(statusHideTimer);
  if (statusTick) window.clearInterval(statusTick);
  statusState.index = 0;
  statusState.total = total;
  statusState.providerId = null;
  statusState.waitingSeconds = 0;
  statusState.startedAt = Date.now();
  statusState.cancelRequested = false;
  statusPanel.hidden = false;
  statusPanel.dataset.tone = 'loading';
  cancelBtn.disabled = false;
  renderLoadingStatus();
  statusTick = window.setInterval(renderLoadingStatus, 500);
}

function showTonedStatus(text: string, tone: 'success' | 'cancelled'): void {
  if (statusTick) {
    window.clearInterval(statusTick);
    statusTick = undefined;
  }
  if (statusHideTimer) window.clearTimeout(statusHideTimer);
  statusPanel.hidden = false;
  statusPanel.dataset.tone = tone;
  statusMain.textContent = text;
  statusSub.textContent = '';
  statusHideTimer = window.setTimeout(() => {
    if (!busy) statusPanel.hidden = true;
  }, 4200);
}

function showErrorPanel(error: AllProvidersFailedError): void {
  const report = describeAllFailed(error);
  el('error-title').textContent = report.title;
  el('error-message').textContent = report.message;
  el('error-details').replaceChildren(
    ...report.details.map((detail) => {
      const item = document.createElement('li');
      item.textContent = detail;
      return item;
    }),
  );
  errorPanel.hidden = false;
}

function showUnexpectedError(detail: string): void {
  el('error-title').textContent = 'حدث خطأ غير متوقع';
  el('error-message').textContent = 'لم تكتمل العملية. أعد المحاولة بعد قليل.';
  const item = document.createElement('li');
  item.textContent = detail.slice(0, 200);
  el('error-details').replaceChildren(item);
  errorPanel.hidden = false;
}

function hideErrorPanel(): void {
  errorPanel.hidden = true;
}

function updateBusyUi(): void {
  const generateBtn = el<HTMLButtonElement>('generate-btn');
  generateBtn.disabled = busy || translating;
  generateBtn.setAttribute('aria-busy', busy ? 'true' : 'false');
  el('generate-btn-label').textContent = busy ? 'جاري التوليد…' : translating ? 'جاري الترجمة…' : 'ولّد الصورة';
  const translateBtn = el<HTMLButtonElement>('translate-btn');
  translateBtn.disabled = busy || translating;
  el('translate-btn-label').textContent = translating ? 'جاري الترجمة…' : 'ترجمة النص';
}

// ---------------------------------------------------------------------------
// History + gallery
// ---------------------------------------------------------------------------

function ensureUrl(record: HistoryRecord): string {
  let url = objectUrls.get(record.id);
  if (!url) {
    url = URL.createObjectURL(record.blob);
    objectUrls.set(record.id, url);
  }
  return url;
}

function releaseUrl(id: string): void {
  const url = objectUrls.get(id);
  if (url) {
    URL.revokeObjectURL(url);
    objectUrls.delete(id);
  }
}

function dotNode(): HTMLElement {
  const dot = document.createElement('span');
  dot.className = 'dot';
  dot.setAttribute('aria-hidden', 'true');
  dot.textContent = '·';
  return dot;
}

function metaNodes(record: HistoryRecord): HTMLElement[] {
  const size = document.createElement('span');
  size.textContent = `${record.width}×${record.height}`;
  const seed = document.createElement('span');
  seed.textContent = `بذرة ${record.seed}`;
  const badge = document.createElement('span');
  badge.className = 'provider-badge';
  badge.textContent = PROVIDER_LABELS[record.providerId] ?? record.providerId;
  return [size, dotNode(), seed, dotNode(), badge];
}

function actionButton(action: string, icon: string, label: string, extraClass = ''): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.action = action;
  button.setAttribute('aria-label', label);
  button.title = label;
  if (extraClass) button.className = extraClass;
  button.appendChild(makeIcon(icon));
  return button;
}

function buildCard(record: HistoryRecord): HTMLElement {
  const article = document.createElement('article');
  article.className = 'result-card';
  article.dataset.id = record.id;
  article.dataset.seed = String(record.seed);
  article.dataset.provider = record.providerId;

  const thumb = document.createElement('button');
  thumb.type = 'button';
  thumb.className = 'thumb';
  thumb.dataset.action = 'open';
  thumb.setAttribute('aria-label', 'عرض الصورة بحجم أكبر');
  thumb.title = 'عرض الصورة بحجم أكبر';
  const img = document.createElement('img');
  img.src = ensureUrl(record);
  img.alt = record.promptEn;
  img.loading = 'lazy';
  img.decoding = 'async';
  img.draggable = false;
  thumb.appendChild(img);

  const body = document.createElement('div');
  body.className = 'card-body';

  const prompt = document.createElement('p');
  prompt.className = 'card-prompt';
  prompt.dir = 'auto';
  prompt.textContent = record.promptEn;
  prompt.title = record.promptEn;

  const meta = document.createElement('p');
  meta.className = 'card-meta';
  meta.append(...metaNodes(record));

  const actions = document.createElement('div');
  actions.className = 'card-actions';
  actions.append(
    actionButton('download', 'download', 'تنزيل الصورة بصيغة PNG'),
    actionButton('redo', 'redo', 'إعادة التوليد بنفس البذرة'),
    actionButton('vary', 'vary', 'توليد جديد ببذرة مختلفة'),
    actionButton('copy', 'copy', 'نسخ الوصف الإنجليزي'),
    actionButton('delete', 'trash', 'حذف الصورة من المعرض', 'danger'),
  );

  body.append(prompt, meta, actions);
  article.append(thumb, body);
  return article;
}

function renderGallery(): void {
  el('gallery').replaceChildren(...records.map(buildCard));
  el('gallery-count').textContent = String(records.length);
  el('empty-state').hidden = records.length > 0;
  el('clear-all').hidden = records.length === 0;
}

async function addRecord(input: HistoryInput): Promise<void> {
  await historyReady;
  let record: HistoryRecord;
  try {
    if (!store) throw new Error('history is not ready');
    record = await store.add(input);
  } catch {
    record = { ...input, id: input.id ?? createRecordId(), createdAt: input.createdAt ?? Date.now() };
    showToast('تعذّر حفظ الصورة في السجل الدائم، لكنها تظهر في المعرض.', 3800);
  }
  records = [record, ...records.filter((item) => item.id !== record.id)];
  renderGallery();
}

async function initHistory(): Promise<void> {
  try {
    store = await openHistoryStore();
    records = await store.list();
  } catch {
    store = null;
    records = [];
    showToast('تعذّر فتح سجل المعرض في هذا المتصفح.', 3200);
  }
  renderGallery();
}

// ---------------------------------------------------------------------------
// Image actions
// ---------------------------------------------------------------------------

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // use the fallback below
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '0';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

async function downloadRecord(record: HistoryRecord): Promise<void> {
  try {
    const png = await toPngBlob(record.blob);
    saveBlob(png, pngFilename(record.seed, record.width, record.height));
  } catch {
    showToast('تعذّر تجهيز ملف PNG. حاول مرة أخرى.');
  }
}

async function copyRecordPrompt(record: HistoryRecord): Promise<void> {
  const ok = await copyText(record.promptEn);
  showToast(ok ? 'تم نسخ الوصف الإنجليزي.' : 'تعذّر النسخ. انسخ النص يدوياً.');
}

async function deleteRecord(record: HistoryRecord): Promise<void> {
  try {
    if (store) await store.remove(record.id);
  } catch {
    showToast('تعذّر الحذف من السجل. حاول مرة أخرى.');
    return;
  }
  records = records.filter((item) => item.id !== record.id);
  releaseUrl(record.id);
  if (lightboxRecord && lightboxRecord.id === record.id) closeLightbox();
  renderGallery();
  showToast('حُذفت الصورة من المعرض.');
}

function onGalleryClick(event: MouseEvent): void {
  const target = event.target instanceof Element ? event.target : null;
  const button = target?.closest<HTMLButtonElement>('button[data-action]');
  if (!button) return;
  const card = button.closest<HTMLElement>('.result-card');
  const record = records.find((item) => item.id === card?.dataset.id);
  if (!record) return;
  switch (button.dataset.action) {
    case 'open':
      openLightbox(record);
      break;
    case 'download':
      void downloadRecord(record);
      break;
    case 'redo':
      regenerate(record, false);
      break;
    case 'vary':
      regenerate(record, true);
      break;
    case 'copy':
      void copyRecordPrompt(record);
      break;
    case 'delete':
      void deleteRecord(record);
      break;
    default:
      break;
  }
}

// ---------------------------------------------------------------------------
// Modals: lightbox + confirm
// ---------------------------------------------------------------------------

let lightboxRecord: HistoryRecord | null = null;
let lightboxReturnFocus: HTMLElement | null = null;
let confirmReturnFocus: HTMLElement | null = null;

function openLightbox(record: HistoryRecord): void {
  lightboxRecord = record;
  lightboxReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const img = el<HTMLImageElement>('lightbox-img');
  img.src = ensureUrl(record);
  img.alt = record.promptEn;
  el('lightbox-prompt').textContent = record.promptEn;
  const original = el('lightbox-original');
  const arabic = cleanPrompt(record.promptAr);
  if (arabic && arabic !== record.promptEn) {
    original.textContent = `الوصف الأصلي: ${record.promptAr}`;
    original.hidden = false;
  } else {
    original.textContent = '';
    original.hidden = true;
  }
  el('lightbox-meta').replaceChildren(...metaNodes(record));
  el('lightbox').hidden = false;
  document.body.style.overflow = 'hidden';
  el<HTMLButtonElement>('lightbox-close').focus();
}

function closeLightbox(): void {
  if (el('lightbox').hidden) return;
  el('lightbox').hidden = true;
  lightboxRecord = null;
  document.body.style.overflow = '';
  lightboxReturnFocus?.focus?.();
  lightboxReturnFocus = null;
}

function openConfirm(): void {
  confirmReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  el('confirm').hidden = false;
  document.body.style.overflow = 'hidden';
  el<HTMLButtonElement>('confirm-no').focus();
}

function closeConfirm(): void {
  if (el('confirm').hidden) return;
  el('confirm').hidden = true;
  document.body.style.overflow = '';
  confirmReturnFocus?.focus?.();
  confirmReturnFocus = null;
}

async function clearAllRecords(): Promise<void> {
  closeConfirm();
  try {
    if (store) await store.clear();
  } catch {
    showToast('تعذّر حذف السجل. حاول مرة أخرى.');
    return;
  }
  for (const record of records) releaseUrl(record.id);
  records = [];
  if (lightboxRecord) closeLightbox();
  renderGallery();
  showToast('تم حذف كل الصور من المعرض.');
}

// ---------------------------------------------------------------------------
// Generation
// ---------------------------------------------------------------------------

interface JobSpec {
  promptAr: string;
  promptEn: string;
  negative: string;
  width: number;
  height: number;
  seeds: number[];
  engine: Engine;
  advanceSeed: boolean;
}

async function runJob(spec: JobSpec): Promise<void> {
  if (busy) return;
  busy = true;
  updateBusyUi();
  clearFormError();
  hideErrorPanel();

  const controller = new AbortController();
  activeController = controller;
  beginLoadingStatus(spec.seeds.length);

  let done = 0;
  let cancelled = false;
  let failed: AllProvidersFailedError | null = null;
  let unexpected: string | null = null;

  try {
    for (let i = 0; i < spec.seeds.length; i += 1) {
      if (controller.signal.aborted) throw new CancelledError();
      const seed = spec.seeds[i];
      statusState.index = i;
      statusState.providerId = null;
      statusState.waitingSeconds = 0;
      statusState.cancelRequested = false;
      renderLoadingStatus();

      const request: GenerationRequest = {
        prompt: spec.promptEn,
        negativePrompt: spec.negative,
        width: spec.width,
        height: spec.height,
        seed,
        engine: spec.engine,
      };
      const onEvent = (event: GenerationEvent): void => {
        if (event.type === 'provider-start') {
          statusState.providerId = event.providerId;
          statusState.waitingSeconds = 0;
        } else if (event.type === 'waiting') {
          statusState.providerId = event.providerId;
          statusState.waitingSeconds = event.seconds;
        }
        renderLoadingStatus();
      };

      const image = await generateImage(request, {
        keys: state.keys,
        signal: controller.signal,
        tracker: rateTracker,
        onEvent,
      });

      let actual = { width: spec.width, height: spec.height };
      try {
        actual = await readImageSize(image.blob);
      } catch {
        // keep the requested size when the browser cannot read the image size
      }

      await addRecord({
        promptAr: spec.promptAr,
        promptEn: spec.promptEn,
        negativePrompt: spec.negative,
        width: actual.width,
        height: actual.height,
        requestedWidth: spec.width,
        requestedHeight: spec.height,
        seed: image.seed,
        engine: spec.engine,
        providerId: image.providerId,
        mime: image.mime,
        blob: image.blob,
      });
      done += 1;
    }
  } catch (error) {
    if (error instanceof CancelledError || controller.signal.aborted) cancelled = true;
    else if (error instanceof AllProvidersFailedError) failed = error;
    else unexpected = error instanceof Error ? error.message : String(error);
  } finally {
    busy = false;
    activeController = null;
    updateBusyUi();
    if (spec.advanceSeed && done > 0 && !state.seedLocked) {
      state.seed = randomSeed();
      seedInput.value = formatSeed(state.seed);
      seedInput.removeAttribute('aria-invalid');
    }
    if (cancelled) {
      const text =
        done > 0
          ? done === 1
            ? 'تم الإلغاء بعد توليد صورة واحدة.'
            : `تم الإلغاء بعد توليد ${done} صور.`
          : 'تم إلغاء التوليد.';
      showTonedStatus(text, 'cancelled');
    } else if (failed) {
      statusPanel.hidden = true;
      showErrorPanel(failed);
    } else if (unexpected !== null) {
      statusPanel.hidden = true;
      showUnexpectedError(unexpected);
    } else {
      showTonedStatus(done === 1 ? 'تم توليد الصورة وحفظها في المعرض.' : `تم توليد ${done} صور وحفظها في المعرض.`, 'success');
    }
  }
}

function regenerate(record: HistoryRecord, withNewSeed: boolean): void {
  if (busy) {
    showToast('انتظر انتهاء التوليد الحالي أو اضغط «إلغاء».');
    return;
  }
  if (translating) {
    showToast('انتظر انتهاء الترجمة.');
    return;
  }
  clearFormError();
  hideErrorPanel();
  const seed = withNewSeed ? varySeed(record.seed) : record.seed;
  void runJob({
    promptAr: record.promptAr,
    promptEn: record.promptEn,
    negative: record.negativePrompt,
    width: record.requestedWidth || record.width,
    height: record.requestedHeight || record.height,
    seeds: [seed],
    engine: record.engine,
    advanceSeed: false,
  });
}

async function handleGenerate(): Promise<void> {
  if (busy || translating) return;
  clearFormError();
  hideErrorPanel();

  const arabic = cleanPrompt(arBox.value);
  let english = sentPrompt(enBox.value);

  if (!english) {
    if (!arabic) {
      showFormError('اكتب وصفاً أولاً، بالعربية أو الإنجليزية.');
      arBox.focus();
      return;
    }
    translating = true;
    updateBusyUi();
    try {
      if (hasArabic(arabic)) {
        setTranslateStatus('جاري ترجمة الوصف…', 'pending');
        const translated = await translateToEnglish(arabic);
        if (cleanPrompt(arBox.value) === arabic) {
          english = translated;
          enBox.value = translated;
          state.translatedFrom = arabic;
          state.englishTouched = false;
        } else {
          // The Arabic text changed while translating; let the new text use the normal flow.
          return;
        }
        setTranslateStatus('تمت الترجمة. يمكنك تعديل النص الإنجليزي قبل التوليد.', 'ok');
      } else {
        english = arabic;
        enBox.value = arabic;
        state.translatedFrom = null;
        state.englishTouched = false;
        setTranslateStatus('', 'none');
      }
    } catch (error) {
      const kind = error instanceof TranslateError ? error.kind : 'error';
      setTranslateStatus(TRANSLATE_MESSAGES[kind], 'error');
      showFormError(TRANSLATE_MESSAGES[kind]);
      return;
    } finally {
      translating = false;
      updateBusyUi();
    }
  }

  if (!english) {
    showFormError('اكتب وصفاً أولاً، بالعربية أو الإنجليزية.');
    return;
  }

  const parsedSeed = validateSeedInput();
  if (parsedSeed === null) {
    showFormError('البذرة يجب أن تكون رقماً صحيحاً بين 0 و 2147483647.');
    seedInput.focus();
    return;
  }

  const size = readSize();
  if (!size) {
    showFormError('المقاس يجب أن يكون بين 256 و 2048 بكسل للعرض والارتفاع.');
    return;
  }

  void runJob({
    promptAr: arabic,
    promptEn: english,
    negative: cleanNegative(negInput.value),
    width: size.width,
    height: size.height,
    seeds: batchSeeds(parsedSeed, state.count),
    engine: state.engine,
    advanceSeed: true,
  });
}

function handleCancel(): void {
  if (!activeController) return;
  statusState.cancelRequested = true;
  statusState.waitingSeconds = 0;
  cancelBtn.disabled = true;
  renderLoadingStatus();
  activeController.abort();
}

// ---------------------------------------------------------------------------
// Wiring
// ---------------------------------------------------------------------------

function setupIcons(): void {
  for (const node of document.querySelectorAll<HTMLElement>('[data-icon]')) {
    const name = node.dataset.icon;
    if (name) node.replaceChildren(makeIcon(name));
  }
}

function setupEvents(): void {
  arBox.addEventListener('input', onArabicInput);
  enBox.addEventListener('input', onEnglishInput);

  el('translate-btn').addEventListener('click', () => void handleTranslateClick());
  el('generate-btn').addEventListener('click', () => void handleGenerate());
  cancelBtn.addEventListener('click', handleCancel);

  seedInput.addEventListener('input', () => {
    clearFormError();
    validateSeedInput();
  });
  el('seed-random').addEventListener('click', () => {
    state.seed = randomSeed();
    seedInput.value = formatSeed(state.seed);
    seedInput.removeAttribute('aria-invalid');
    clearFormError();
  });
  el('seed-lock').addEventListener('click', () => {
    state.seedLocked = !state.seedLocked;
    updateSeedLockUi();
  });

  el('custom-width').addEventListener('input', () => {
    clearFormError();
    state.customWidth = clampDimension(Number(el<HTMLInputElement>('custom-width').value));
  });
  el('custom-height').addEventListener('input', () => {
    clearFormError();
    state.customHeight = clampDimension(Number(el<HTMLInputElement>('custom-height').value));
  });

  engineSelect.addEventListener('change', () => {
    state.engine = engineSelect.value as Engine;
    updateEngineHint();
  });

  el('keys-save').addEventListener('click', saveKeys);
  el('keys-clear').addEventListener('click', clearKeys);

  el('gallery').addEventListener('click', onGalleryClick);
  el('clear-all').addEventListener('click', openConfirm);
  el('confirm-yes').addEventListener('click', () => void clearAllRecords());
  el('confirm-no').addEventListener('click', closeConfirm);
  el('lightbox-close').addEventListener('click', closeLightbox);
  el('lightbox-download').addEventListener('click', () => {
    if (lightboxRecord) void downloadRecord(lightboxRecord);
  });

  for (const backdrop of document.querySelectorAll<HTMLElement>('.modal-backdrop[data-close]')) {
    backdrop.addEventListener('click', () => {
      if (backdrop.dataset.close === 'lightbox') closeLightbox();
      else if (backdrop.dataset.close === 'confirm') closeConfirm();
    });
  }

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (!el('confirm').hidden) closeConfirm();
    else if (!el('lightbox').hidden) closeLightbox();
  });
}

function registerServiceWorker(): void {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('./sw.js').catch(() => {
    // Offline support is optional; the app works without it.
  });
}

function init(): void {
  setupIcons();
  renderExamples();
  renderChips();
  renderSizePresets();
  updateSizeUi();
  renderCounts();
  renderEngines();
  setupKeys();
  seedInput.value = formatSeed(state.seed);
  updateSeedLockUi();
  updateBusyUi();
  setupEvents();

  historyReady = initHistory();
  if (document.readyState === 'complete') registerServiceWorker();
  else window.addEventListener('load', registerServiceWorker, { once: true });
}

init();

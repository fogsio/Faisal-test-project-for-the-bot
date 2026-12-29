import './style.css';
import type { AdvanceReport, GameEvent, GameState } from './rules/types';
import { SEASON_NAMES, SPECIES, SPECIES_BY_ID, UPGRADES_BY_ID, WEATHER_NAMES } from './rules/content';
import {
  advance,
  basketCount,
  basketValue,
  buyPlot,
  buyUpgrade,
  growthProgress,
  harvest,
  harvestAll,
  isRipe,
  nextPlotCost,
  plant,
  seedCostFor,
  sell,
  sellAll,
  tend,
  unlockedPlotCount,
} from './rules/engine';
import { deriveModifiers } from './rules/modifiers';
import { ACHIEVEMENTS, achievementProgress, unlockedCount } from './rules/achievements';
import { levelInfo } from './rules/progress';
import { DAY_PHASE_NAMES, dayOfSeason, dayPhaseAt, seasonAt } from './rules/time';
import { weatherNow } from './rules/weather';
import { formatClock, formatDuration, formatNum } from './rules/format';
import { createNewGame } from './rules/state';
import { clearSave, importSave, loadSave, writeSave, type SaveStorage } from './rules/save';
import { PLOT_RECTS, VIEW_H, VIEW_W, drawScene, hitTestPlot } from './art/art';
import { GameAudio } from './audio';
import { tabHtml, weatherHint } from './ui/tabs';

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

const audio = new GameAudio();
let state: GameState;
let storage: SaveStorage | null = null;
let lastLevel = 1;

type TabId = 'seeds' | 'upgrades' | 'land' | 'basket' | 'achievements' | 'settings';

const TABS: { id: TabId; label: string }[] = [
  { id: 'seeds', label: 'البذور' },
  { id: 'upgrades', label: 'الترقيات' },
  { id: 'land', label: 'الأرض' },
  { id: 'basket', label: 'السلة' },
  { id: 'achievements', label: 'الإنجازات' },
  { id: 'settings', label: 'الإعدادات' },
];

const ui = {
  selected: null as number | null,
  tab: 'seeds' as TabId,
  upgradeFilter: 'all',
  actionSig: '',
  sheetSig: '',
  textMode: 'none' as 'none' | 'export' | 'import',
};

function byId<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`missing element #${id}`);
  return node as T;
}

const el = {
  coins: byId('coins'),
  level: byId('level-label'),
  xpFill: byId('xp-fill'),
  mute: byId<HTMLButtonElement>('mute-btn'),
  stage: byId('stage'),
  canvas: byId<HTMLCanvasElement>('game'),
  chipSeason: byId('chip-season'),
  chipWeather: byId('chip-weather'),
  chipTime: byId('chip-time'),
  toast: byId('toast'),
  fx: byId('fx'),
  actionbar: byId('actionbar'),
  tabs: byId('tabs'),
  sheet: byId('sheet'),
  modal: byId('modal'),
  modalTitle: byId('modal-title'),
  modalBody: byId('modal-body'),
  modalActions: byId('modal-actions'),
};
const ctx = el.canvas.getContext('2d');
if (!ctx) throw new Error('canvas 2d context is not available');

const esc = (s: string): string => s.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch] ?? ch);

const SPEAKER_ON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor"/><path d="M16.5 8.5a5 5 0 0 1 0 7"/><path d="M19 6a8.5 8.5 0 0 1 0 12"/></svg>';
const SPEAKER_OFF =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor"/><path d="M17 9l5 6M22 9l-5 6"/></svg>';

// ---------------------------------------------------------------------------
// Small UI helpers
// ---------------------------------------------------------------------------

let toastTimer = 0;
function showToast(text: string, ms = 2400): void {
  el.toast.textContent = text;
  el.toast.hidden = false;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    el.toast.hidden = true;
  }, ms);
}

function floatAt(plotIndex: number, text: string, kind: 'good' | 'water' | 'bad' = 'good'): void {
  const r = PLOT_RECTS[plotIndex];
  if (!r) return;
  const span = document.createElement('span');
  span.className = `float float-${kind}`;
  span.textContent = text;
  span.style.left = `${(r.cx / VIEW_W) * 100}%`;
  span.style.top = `${((r.y - 4) / VIEW_H) * 100}%`;
  el.fx.appendChild(span);
  window.setTimeout(() => span.remove(), 1300);
}

function currencyFloat(text: string): void {
  const span = document.createElement('span');
  span.className = 'float float-coin';
  span.textContent = text;
  span.style.left = '50%';
  // Stack several coin popups so they never lie on top of each other.
  const stacked = el.fx.querySelectorAll('.float-coin').length;
  span.style.top = `calc(17% + ${stacked * 26}px)`;
  el.fx.appendChild(span);
  window.setTimeout(() => span.remove(), 1300);
}

function saveNow(): void {
  if (state) writeSave(storage, state);
}

function levelOf(): number {
  return levelInfo(state.xp).level;
}

function hasEmptyPlot(): boolean {
  return state.plots.some((p) => p.unlocked && p.plant === null);
}

function emptyPlotTarget(): number | null {
  if (ui.selected !== null) {
    const p = state.plots[ui.selected];
    if (p && p.unlocked && p.plant === null) return ui.selected;
  }
  const idx = state.plots.findIndex((p) => p.unlocked && p.plant === null);
  return idx === -1 ? null : idx;
}

const FAIL_TEXT: Record<string, string> = {
  coins: 'لا تكفي العملات.',
  level: 'هذا النوع يُفتح في مستوى أعلى.',
  occupied: 'هذه الأرض مزروعة بالفعل.',
  locked: 'هذه الأرض مقفلة. افتح أرضًا جديدة أولًا.',
  none: 'لا توجد أرض فارغة. افتح أرضًا جديدة من تبويب الأرض.',
  notRipe: 'هذا النبات لم ينضج بعد.',
  empty: 'هذه الأرض فارغة.',
  count: 'لا يوجد محصول لبيعه.',
  max: 'اكتملت الجزيرة: كل الأرض مفتوحة.',
  requires: 'تحتاج ترقية أخرى أولًا.',
  owned: 'هذه الترقية عندك بالفعل.',
};

// ---------------------------------------------------------------------------
// HUD, tabs, action bar and sheet
// ---------------------------------------------------------------------------

function renderTabs(): void {
  el.tabs.innerHTML = TABS.map(
    (t) =>
      `<button class="tab${t.id === ui.tab ? ' active' : ''}" type="button" role="tab" aria-selected="${t.id === ui.tab}" data-act="tab" data-tab="${t.id}" data-testid="tab-${t.id}">${t.label}<span class="badge" data-badge="${t.id}" hidden></span></button>`,
  ).join('');
}

function updateHud(now: number): void {
  el.coins.textContent = formatNum(state.coins);
  const info = levelInfo(state.xp);
  el.level.textContent = info.max ? `المستوى ${info.level} (الأعلى)` : `المستوى ${info.level}`;
  el.xpFill.style.width = info.max ? '100%' : `${Math.min(100, Math.round((info.into / info.need) * 100))}%`;

  const season = seasonAt(now);
  const weather = weatherNow(state.seed, now);
  el.chipSeason.textContent = `${SEASON_NAMES[season]} · اليوم ${dayOfSeason(now) + 1}`;
  el.chipWeather.textContent = WEATHER_NAMES[weather];
  el.chipWeather.title = weatherHint(weather);
  el.chipWeather.dataset.kind = weather;
  el.chipTime.textContent = `${DAY_PHASE_NAMES[dayPhaseAt(now)]} ${formatClock(now)}`;

  const badge = el.tabs.querySelector<HTMLElement>('[data-badge="basket"]');
  const count = basketCount(state);
  if (badge) {
    badge.hidden = count === 0;
    badge.textContent = count > 99 ? '99+' : String(count);
  }
}

function renderMute(): void {
  el.mute.innerHTML = state.muted ? SPEAKER_OFF : SPEAKER_ON;
  el.mute.setAttribute('aria-label', state.muted ? 'تشغيل الصوت' : 'كتم الصوت');
  el.mute.setAttribute('aria-pressed', String(state.muted));
}

function actionSignature(): string {
  const mods = deriveModifiers(state);
  const base = `${state.coins}|${levelOf()}|${mods.seedDiscount}`;
  const i = ui.selected;
  if (i === null) {
    let ripe = 0;
    for (const p of state.plots) {
      if (p.unlocked && p.plant && isRipe(SPECIES_BY_ID[p.plant.speciesId], p.plant)) ripe += 1;
    }
    return `${base}|none|${ripe}`;
  }
  const plot = state.plots[i];
  if (!plot) return `${base}|plot`;
  if (!plot.unlocked) return `${base}|locked|${nextPlotCost(state) ?? 'max'}`;
  if (!plot.plant) return `${base}|empty`;
  const sp = SPECIES_BY_ID[plot.plant.speciesId];
  const prog = Math.floor(growthProgress(sp, plot.plant) * 100);
  return `${base}|${isRipe(sp, plot.plant) ? 'ripe' : 'grow'}|${sp.id}|${prog}|${Math.floor(plot.plant.water / 10)}|${plot.plant.harvests}`;
}

function renderActionBar(force = false): void {
  const sig = actionSignature();
  if (!force && sig === ui.actionSig) return;
  ui.actionSig = sig;
  const i = ui.selected;

  if (i === null) {
    let ripe = 0;
    for (const p of state.plots) {
      if (p.unlocked && p.plant && isRipe(SPECIES_BY_ID[p.plant.speciesId], p.plant)) ripe += 1;
    }
    el.actionbar.innerHTML =
      ripe > 0
        ? `<div class="ab-info"><b>لديك ${ripe} نبات ناضج</b><span>المس النبات الناضج، أو احصد الكل دفعة واحدة.</span></div><button class="btn gold" type="button" data-act="harvest-all" data-testid="harvest-all">احصد الكل (${ripe})</button>`
        : `<div class="ab-info"><b>${hasEmptyPlot() ? 'المس أرضًا فارغة لتزرع' : 'كل الأرض مزروعة'}</b><span>المس نباتًا لتسقيه، وحصاده عندما ينضج.</span></div>`;
    return;
  }

  const plot = state.plots[i];
  if (!plot || !plot.unlocked) {
    const cost = nextPlotCost(state);
    const can = cost !== null && state.coins >= cost;
    el.actionbar.innerHTML =
      `<div class="ab-info"><b>أرض مقفلة</b><span>${cost === null ? 'اكتملت الجزيرة.' : 'وسّع الجزيرة لتفتح أرضًا جديدة.'}</span></div>` +
      (cost === null ? '' : `<button class="btn primary" type="button" data-act="buy-plot" data-testid="ab-buy-plot" ${can ? '' : 'disabled'}>افتحها بـ ${formatNum(cost)}</button>`);
    return;
  }
  if (!plot.plant) {
    const level = levelOf();
    const chips = SPECIES.filter((sp) => sp.unlockLevel <= level)
      .sort((a, b) => a.seedCost - b.seedCost)
      .map((sp) => {
        const cost = seedCostFor(state, sp.id);
        return `<button class="seed-chip" type="button" data-act="plant" data-species="${sp.id}" data-testid="chip-${sp.id}" ${state.coins < cost ? 'disabled' : ''}><span class="dot" style="background:${sp.palette.fruit}"></span>${sp.name}<b>${formatNum(cost)}</b></button>`;
      })
      .join('');
    el.actionbar.innerHTML = `<div class="ab-seeds" data-testid="seed-chips"><span class="hint" style="flex:none">ازرع:</span>${chips}</div>`;
    return;
  }

  const sp = SPECIES_BY_ID[plot.plant.speciesId];
  const prog = Math.floor(growthProgress(sp, plot.plant) * 100);
  const round = sp.maxHarvests > 1 ? ` · الحصاد ${plot.plant.harvests + 1} من ${sp.maxHarvests}` : '';
  if (isRipe(sp, plot.plant)) {
    el.actionbar.innerHTML = `<div class="ab-info"><b>${sp.name} ناضجة!</b><span>جاهزة للحصاد${round}</span></div><button class="btn gold" type="button" data-act="harvest" data-testid="harvest">احصد</button>`;
  } else {
    el.actionbar.innerHTML = `<div class="ab-info"><b>${sp.name}</b><span>تنمو… ${prog}% · الماء ${Math.round(plot.plant.water)}%${round}</span></div><button class="btn primary" type="button" data-act="tend" data-testid="tend">اسقِ واعتنِ</button>`;
  }
}

function sheetSignature(now: number): string {
  const info = levelInfo(state.xp);
  switch (ui.tab) {
    case 'seeds':
      return `s|${state.coins}|${info.level}|${deriveModifiers(state).seedDiscount}|${hasEmptyPlot()}`;
    case 'upgrades':
      return `u|${state.coins}|${state.upgrades.join(',')}|${ui.upgradeFilter}`;
    case 'land':
      return `l|${state.coins}|${state.upgrades.join(',')}|${unlockedPlotCount(state)}`;
    case 'basket':
      return `b|${JSON.stringify(state.basket)}|${basketValue(state, now)}|${basketValue(state, now, 0.9)}`;
    case 'achievements':
      return `a|${Object.keys(state.achievements).join(',')}|${ACHIEVEMENTS.map((a) => achievementProgress(state, a)).join(',')}`;
    case 'settings':
    default:
      return `g|${state.muted}|${ui.textMode}|${state.stats.planted}|${state.stats.harvested}|${state.stats.earned}|${state.stats.sold}|${unlockedPlotCount(state)}|${state.upgrades.length}|${unlockedCount(state)}|${state.createdAt}`;
  }
}

function refreshSheet(now: number, force = false): void {
  const sig = `${ui.tab}|${sheetSignature(now)}`;
  if (!force && sig === ui.sheetSig) return;
  ui.sheetSig = sig;
  el.sheet.innerHTML = tabHtml(
    { state, tab: ui.tab, level: levelOf(), upgradeFilter: ui.upgradeFilter, textMode: ui.textMode, hasEmptyPlot: hasEmptyPlot() },
    now,
  );
}

// ---------------------------------------------------------------------------
// Modal
// ---------------------------------------------------------------------------

interface ModalAction {
  label: string;
  act: string;
  cls?: string;
  testid?: string;
}

function openModal(title: string, bodyHtml: string, actions: ModalAction[]): void {
  el.modalTitle.textContent = title;
  el.modalBody.innerHTML = bodyHtml;
  el.modalActions.innerHTML = actions
    .map((a) => `<button class="btn ${a.cls ?? ''}" type="button" data-act="${a.act}"${a.testid ? ` data-testid="${a.testid}"` : ''}>${a.label}</button>`)
    .join('');
  el.modal.hidden = false;
}

function closeModal(): void {
  el.modal.hidden = true;
}

function showWelcome(report: AdvanceReport): void {
  const lines: string[] = [];
  lines.push(`<p>كنت غائبًا ${esc(formatDuration(report.elapsedMs))}. نباتاتك لم تتوقف عن النمو.</p>`);
  if (report.capped) {
    lines.push(`<p>أقصى مدة نمو أثناء الغياب: ${esc(formatDuration(report.creditedMs))}. طوّر المخزن وساعة الرمل وبوابة النجوم لتمددها حتى 24 ساعة.</p>`);
  }
  const stats: string[] = [];
  if (report.ripened > 0) stats.push(`نضج ${report.ripened} نبات`);
  if (report.crops > 0) stats.push(`حصد العامل ${report.crops} محصولًا`);
  if (report.coins > 0) stats.push(`باع التاجر بـ ${formatNum(report.coins)} عملة`);
  const rewards = report.events.filter((e) => e.type === 'achievement');
  if (rewards.length > 0) stats.push(`إنجازات جديدة: ${rewards.length}`);
  if (stats.length === 0) stats.push('الحديقة بانتظارك كما تركتها');
  lines.push(`<p><b>${esc(stats.join(' · '))}</b></p>`);
  openModal('مرحبًا بعودتك', lines.join(''), [{ label: 'رائع', act: 'modal-close', cls: 'primary', testid: 'welcome-close' }]);
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

function handleEvents(events: GameEvent[]): void {
  for (const ev of events) {
    if (ev.type === 'achievement') {
      audio.sfx('achievement');
      showToast(ev.text);
    } else if (ev.type === 'autoSell') {
      audio.sfx('coin');
      currencyFloat(`+${formatNum(ev.coins ?? 0)}`);
      showToast(ev.text);
    }
  }
}

function afterChange(force = false): void {
  const now = Date.now();
  const info = levelInfo(state.xp);
  if (info.level > lastLevel) {
    lastLevel = info.level;
    audio.sfx('level');
    showToast(`مستوى جديد: ${info.level}! قد تُفتح بذور جديدة في المتجر.`, 3200);
  }
  updateHud(now);
  renderActionBar(true);
  refreshSheet(now, force);
  saveNow();
}

function doHarvest(index: number, now: number): void {
  const res = harvest(state, index, now);
  if (!res.ok) {
    audio.sfx('error');
    showToast(FAIL_TEXT[res.reason ?? ''] ?? 'لا يمكن الحصاد الآن.');
    return;
  }
  const sp = SPECIES_BY_ID[res.speciesId ?? ''];
  audio.sfx('harvest');
  floatAt(index, `+${res.count} ${sp ? sp.name : ''}`);
  if (res.bee) floatAt(index, 'النحل ساعد!');
  handleEvents(res.events ?? []);
  afterChange();
}

function doPlant(index: number, speciesId: string, now: number): void {
  const res = plant(state, index, speciesId, now);
  if (!res.ok) {
    audio.sfx('error');
    showToast(FAIL_TEXT[res.reason ?? ''] ?? 'لا يمكن الزراعة الآن.');
    return;
  }
  ui.selected = index;
  audio.sfx('plant');
  const sp = SPECIES_BY_ID[speciesId];
  floatAt(index, `−${formatNum(Math.abs(res.coins ?? 0))}`, 'water');
  if (sp) showToast(`زُرع ${sp.name}. اسقه بين الحين والآخر.`);
  handleEvents(res.events ?? []);
  afterChange();
}

function pickSpeciesForShop(speciesId: string): void {
  const now = Date.now();
  const target = emptyPlotTarget();
  if (target === null) {
    audio.sfx('error');
    showToast(FAIL_TEXT.none);
    return;
  }
  doPlant(target, speciesId, now);
}

function onAction(act: string, node: HTMLElement): void {
  const now = Date.now();
  const ds = node.dataset;
  switch (act) {
    case 'tab': {
      const tab = ds.tab as TabId;
      if (!TABS.some((t) => t.id === tab)) return;
      ui.tab = tab;
      audio.sfx('tap');
      renderTabs();
      el.sheet.scrollTop = 0;
      refreshSheet(now, true);
      return;
    }
    case 'filter': {
      ui.upgradeFilter = ds.cat ?? 'all';
      audio.sfx('tap');
      refreshSheet(now, true);
      return;
    }
    case 'plant': {
      if (ui.selected === null) return;
      doPlant(ui.selected, ds.species ?? '', now);
      return;
    }
    case 'plant-first': {
      pickSpeciesForShop(ds.species ?? '');
      return;
    }
    case 'tend': {
      if (ui.selected === null) return;
      tendAt(ui.selected, now);
      return;
    }
    case 'harvest': {
      if (ui.selected === null) return;
      doHarvest(ui.selected, now);
      return;
    }
    case 'harvest-all': {
      const res = harvestAll(state, now);
      if (!res.ok) {
        audio.sfx('error');
        showToast('لا يوجد نبات ناضج الآن.');
        return;
      }
      audio.sfx('harvest');
      currencyFloat(`+${res.crops} محصول`);
      showToast(`حُصد ${res.crops} محصولًا من ${res.count} نبات. تجدها في السلة.`);
      handleEvents(res.events ?? []);
      afterChange();
      return;
    }
    case 'buy-plot': {
      const res = buyPlot(state, now);
      if (!res.ok) {
        audio.sfx('error');
        showToast(FAIL_TEXT[res.reason ?? ''] ?? 'لا يمكن فتح أرض جديدة.');
        return;
      }
      audio.sfx('buy');
      ui.selected = res.index ?? null;
      showToast('أرض جديدة جاهزة للزراعة!');
      handleEvents(res.events ?? []);
      afterChange(true);
      return;
    }
    case 'buy-upgrade': {
      const id = ds.id ?? '';
      const up = UPGRADES_BY_ID[id];
      const res = buyUpgrade(state, id, now);
      if (!res.ok) {
        audio.sfx('error');
        showToast(FAIL_TEXT[res.reason ?? ''] ?? 'لا يمكن الشراء الآن.');
        return;
      }
      audio.sfx('buy');
      showToast(`${up ? up.name : 'ترقية'}: صارت لك!`);
      handleEvents(res.events ?? []);
      afterChange(true);
      return;
    }
    case 'sell': {
      const id = ds.species ?? '';
      const res = sell(state, id, state.basket[id] ?? 0, now);
      if (!res.ok) {
        audio.sfx('error');
        showToast(FAIL_TEXT[res.reason ?? ''] ?? 'لا يوجد محصول.');
        return;
      }
      audio.sfx('coin');
      currencyFloat(`+${formatNum(res.coins ?? 0)}`);
      handleEvents(res.events ?? []);
      afterChange(true);
      return;
    }
    case 'sell-all': {
      const res = sellAll(state, now);
      if (!res.ok) {
        audio.sfx('error');
        showToast('السلة فارغة.');
        return;
      }
      audio.sfx('coin');
      currencyFloat(`+${formatNum(res.coins ?? 0)}`);
      showToast(`بِعت كل ما في السلة بـ ${formatNum(res.coins ?? 0)} عملة.`);
      handleEvents(res.events ?? []);
      afterChange(true);
      return;
    }
    case 'mute': {
      state.muted = !state.muted;
      audio.setMuted(state.muted);
      renderMute();
      renderTabs();
      afterChange(true);
      return;
    }
    case 'export-show': {
      ui.textMode = 'export';
      refreshSheet(now, true);
      return;
    }
    case 'import-show': {
      ui.textMode = 'import';
      refreshSheet(now, true);
      return;
    }
    case 'backup-close': {
      ui.textMode = 'none';
      refreshSheet(now, true);
      return;
    }
    case 'copy-save': {
      const box = document.getElementById('save-box') as HTMLTextAreaElement | null;
      if (box) {
        box.select();
        try {
          void navigator.clipboard?.writeText(box.value);
          showToast('نُسخ النص.');
        } catch {
          showToast('حدد النص وانسخه يدويًا.');
        }
      }
      return;
    }
    case 'import-apply': {
      const box = document.getElementById('save-box') as HTMLTextAreaElement | null;
      const text = box?.value ?? '';
      const res = importSave(text, now);
      if (res.error) {
        audio.sfx('error');
        showToast(res.error === 'version' ? 'هذه النسخة من إصدار آخر من اللعبة.' : 'النص ليس نسخة صالحة. لم يتغير شيء.');
        return;
      }
      audio.sfx('tap');
      openModal(
        'استيراد النسخة',
        `<p>سيستبدل هذا نسختك الحالية (${formatNum(state.coins)} عملة) بالنسخة المستوردة (${formatNum(res.state.coins)} عملة). هل تريد المتابعة؟</p>`,
        [
          { label: 'نعم، استورد', act: 'import-yes', cls: 'primary', testid: 'import-yes' },
          { label: 'إلغاء', act: 'modal-close' },
        ],
      );
      pendingImport = res.state;
      return;
    }
    case 'import-yes': {
      if (!pendingImport) return;
      state = pendingImport;
      pendingImport = null;
      audio.setMuted(state.muted);
      lastLevel = levelOf();
      ui.selected = null;
      ui.textMode = 'none';
      advance(state, now);
      renderMute();
      closeModal();
      showToast('تم استيراد النسخة بنجاح.');
      afterChange(true);
      updateHud(now);
      return;
    }
    case 'reset-ask': {
      audio.sfx('tap');
      openModal(
        'البدء من جديد',
        `<p>سيُمسح كل شيء: ${formatNum(state.coins)} عملة، ${unlockedPlotCount(state)} أرض، و${state.upgrades.length} ترقية. لا يمكن التراجع.</p>`,
        [
          { label: 'نعم، امسح وابدأ من جديد', act: 'reset-yes', cls: 'danger', testid: 'reset-yes' },
          { label: 'إلغاء', act: 'modal-close', testid: 'reset-cancel' },
        ],
      );
      return;
    }
    case 'reset-yes': {
      state = createNewGame(now);
      lastLevel = 1;
      ui.selected = null;
      ui.tab = 'seeds';
      ui.textMode = 'none';
      clearSave(storage);
      saveNow();
      audio.setMuted(state.muted);
      renderMute();
      renderTabs();
      closeModal();
      showToast('بدأت حديقة جديدة. بالتوفيق!');
      afterChange(true);
      return;
    }
    case 'modal-close':
    default: {
      pendingImport = null;
      closeModal();
      return;
    }
  }
}

let pendingImport: GameState | null = null;

function tendAt(index: number, now: number): void {
  const res = tend(state, index, now);
  if (!res.ok) {
    audio.sfx('error');
    return;
  }
  audio.sfx('water');
  floatAt(index, 'سُقيت', 'water');
  handleEvents(res.events ?? []);
  afterChange();
}

function onPlotTap(index: number | null): void {
  const now = Date.now();
  if (index === null) {
    ui.selected = null;
    renderActionBar(true);
    return;
  }
  ui.selected = index;
  const plot = state.plots[index];
  if (plot.unlocked && plot.plant) {
    const sp = SPECIES_BY_ID[plot.plant.speciesId];
    if (isRipe(sp, plot.plant)) {
      doHarvest(index, now);
      return;
    }
    tendAt(index, now);
    return;
  }
  audio.sfx('tap');
  renderActionBar(true);
}

// ---------------------------------------------------------------------------
// Canvas sizing, input and main loop
// ---------------------------------------------------------------------------

function resizeCanvas(): void {
  const avail = Math.max(180, Math.min(el.stage.clientWidth || window.innerWidth - 16, 460));
  const scale = Math.floor(avail / VIEW_W);
  const cssW = scale >= 2 ? VIEW_W * scale : avail;
  const cssH = Math.round(cssW * (VIEW_H / VIEW_W));
  el.canvas.style.width = `${cssW}px`;
  el.canvas.style.height = `${cssH}px`;
}

function bindEvents(): void {
  el.canvas.addEventListener('pointerdown', (ev) => {
    ev.preventDefault();
    audio.unlock();
    const rect = el.canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const lx = ((ev.clientX - rect.left) / rect.width) * VIEW_W;
    const ly = ((ev.clientY - rect.top) / rect.height) * VIEW_H;
    onPlotTap(hitTestPlot(lx, ly));
  });

  document.addEventListener('click', (ev) => {
    const target = (ev.target as HTMLElement | null)?.closest<HTMLElement>('[data-act]');
    if (!target || target.hasAttribute('disabled')) return;
    audio.unlock();
    onAction(target.dataset.act ?? '', target);
  });

  el.modal.addEventListener('pointerdown', (ev) => {
    if (ev.target === el.modal) {
      pendingImport = null;
      closeModal();
    }
  });

  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && !el.modal.hidden) {
      pendingImport = null;
      closeModal();
    }
    audio.unlock();
  });

  window.addEventListener('resize', resizeCanvas);
  window.addEventListener('orientationchange', resizeCanvas);
  window.addEventListener('pagehide', saveNow);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') saveNow();
  });
}

function setupServiceWorker(): void {
  if (!('serviceWorker' in navigator) || !import.meta.env.PROD) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // Offline mode is optional; the game still works without it.
    });
  });
}

function frame(): void {
  const now = Date.now();
  if (now - lastTick >= 250) {
    lastTick = now;
    const before = levelInfo(state.xp).level;
    const report = advance(state, now);
    if (report.events.length > 0) handleEvents(report.events);
    updateHud(now);
    renderActionBar();
    refreshSheet(now);
    const after = levelInfo(state.xp).level;
    if (after > before && after > lastLevel) {
      lastLevel = after;
      audio.sfx('level');
      showToast(`مستوى جديد: ${after}! قد تُفتح بذور جديدة في المتجر.`, 3200);
      refreshSheet(now, true);
    }
    if (now - lastSaveAt > 5000) {
      lastSaveAt = now;
      saveNow();
    }
  }
  drawScene(ctx as CanvasRenderingContext2D, state, now, { selected: ui.selected });
  window.requestAnimationFrame(frame);
}

let lastTick = 0;
let lastSaveAt = 0;

function safeStorage(): SaveStorage | null {
  try {
    const s = window.localStorage;
    const probe = '__bidhra_probe__';
    s.setItem(probe, '1');
    s.removeItem(probe);
    return s;
  } catch {
    return null;
  }
}

function boot(): void {
  storage = safeStorage();
  const now = Date.now();
  const loaded = loadSave(storage, now);
  state = loaded.state;
  audio.setMuted(state.muted);
  lastLevel = levelOf();
  lastTick = now;
  lastSaveAt = now;

  let welcome: AdvanceReport | null = null;
  if (loaded.loaded) {
    const report = advance(state, now, { offline: true });
    if (report.elapsedMs > 60_000) welcome = report;
  }
  if (loaded.error) {
    showToast(loaded.error === 'version' ? 'النسخة المحفوظة من إصدار آخر. بدأنا حديقة جديدة.' : 'تعذرت قراءة النسخة المحفوظة، فبدأنا حديقة جديدة.', 4200);
  }

  renderTabs();
  renderMute();
  updateHud(now);
  renderActionBar(true);
  refreshSheet(now, true);
  bindEvents();
  resizeCanvas();
  saveNow();
  setupServiceWorker();
  if (welcome) showWelcome(welcome);
  window.requestAnimationFrame(frame);
}

// Small debug handle for browser tests (read-only use).
(window as unknown as { __bidhra?: unknown }).__bidhra = {
  getState: () => state,
  plotRects: PLOT_RECTS,
  viewW: VIEW_W,
  viewH: VIEW_H,
  weatherHint,
};

boot();

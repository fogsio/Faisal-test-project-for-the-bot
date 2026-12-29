// HTML builders for the tab panels of the sheet (seeds, upgrades, land, basket,
// achievements and settings). The builders read a small context object, so they
// stay free of DOM access and are easy to keep in sync with the rules.

import type { GameState, Species, WeatherKind } from '../rules/types';
import {
  PLOT_COUNT,
  SEASON_HINT,
  SEASON_NAMES,
  SPECIES,
  SPECIES_BY_ID,
  UPGRADES,
  UPGRADES_BY_ID,
  UPGRADE_CATEGORIES,
  UPGRADE_CATEGORY_NAMES,
  WEATHER_HINTS,
  WEATHER_NAMES,
} from '../rules/content';
import { ACHIEVEMENTS, achievementProgress, unlockedCount } from '../rules/achievements';
import { deriveModifiers, hasUpgrade } from '../rules/modifiers';
import {
  basketCount,
  basketValue,
  nextPlotCost,
  seedCostFor,
  sellPriceFor,
  unlockedPlotCount,
  upgradeRequiresMet,
} from '../rules/engine';
import { exportSave } from '../rules/save';
import { seasonAt } from '../rules/time';
import { weatherNow } from '../rules/weather';
import { formatNum, formatShort } from '../rules/format';

export type TextMode = 'none' | 'export' | 'import';

export type TabId = 'seeds' | 'upgrades' | 'land' | 'basket' | 'achievements' | 'settings';

export interface TabContext {
  state: GameState;
  /** Active tab of the sheet. */
  tab: TabId;
  /** Current player level. */
  level: number;
  /** Selected category in the upgrades tab ('all' or a category id). */
  upgradeFilter: string;
  /** Which backup text box is open in the settings tab. */
  textMode: TextMode;
  /** True while at least one unlocked plot is empty. */
  hasEmptyPlot: boolean;
}

const esc = (s: string): string => s.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch] ?? ch);

export function speciesBest(sp: Species): string {
  const order = ['spring', 'summer', 'autumn', 'winter'] as const;
  let best: (typeof order)[number] = order[0];
  for (const s of order) if (sp.seasons[s] > sp.seasons[best]) best = s;
  return `${SEASON_NAMES[best]} ×${sp.seasons[best]}`;
}

export function weatherList(sp: Species, good: boolean): string {
  const names: string[] = [];
  for (const k of Object.keys(sp.weather) as WeatherKind[]) {
    const v = sp.weather[k] ?? 1;
    if (good ? v > 1.05 : v < 0.95) names.push(WEATHER_NAMES[k]);
  }
  return names.join('، ');
}

export function weatherHint(weather: WeatherKind): string {
  return WEATHER_HINTS[weather];
}

export function bonusLines(state: GameState): string[] {
  const m = deriveModifiers(state);
  const pct = (v: number) => `${v >= 0 ? '+' : '−'}${Math.abs(Math.round(v * 100))}%`;
  const lines: string[] = [];
  lines.push(`<div class="brow"><span>سرعة النمو</span><b>${pct(m.growthMul - 1)}</b></div>`);
  lines.push(`<div class="brow"><span>تبخّر الماء</span><b>${pct(m.waterDrainMul - 1)}</b></div>`);
  if (m.autoWaterRate > 0) lines.push(`<div class="brow"><span>ماء تلقائي</span><b>${m.autoWaterRate.toFixed(2)} في الثانية</b></div>`);
  lines.push(`<div class="brow"><span>سقي كل لمسة</span><b>${m.tendWater}+</b></div>`);
  lines.push(`<div class="brow"><span>سعر البيع</span><b>${pct(m.sellBonus)}</b></div>`);
  if (m.nightSellBonus > 0) lines.push(`<div class="brow"><span>البيع ليلًا</span><b>${pct(m.nightSellBonus)} إضافية</b></div>`);
  if (m.yieldBonus > 0) lines.push(`<div class="brow"><span>ثمرة إضافية لكل حصاد</span><b>${m.yieldBonus}+</b></div>`);
  if (m.beeYieldChance > 0) lines.push(`<div class="brow"><span>فرصة ثمرة النحل</span><b>${Math.round(m.beeYieldChance * 100)}%</b></div>`);
  lines.push(`<div class="brow"><span>أقصى نمو أثناء الغياب</span><b>${Math.round(m.offlineCapMs / 3_600_000)} ساعة</b></div>`);
  lines.push(`<div class="brow"><span>حصاد تلقائي</span><b>${m.autoHarvest ? 'نعم ✓' : 'لا'}</b></div>`);
  lines.push(`<div class="brow"><span>بيع تلقائي</span><b>${m.autoSell ? 'نعم ✓' : 'لا'}</b></div>`);
  return lines;
}

export function seedsTabHtml(ctx: TabContext): string {
  const state = ctx.state;
  const level = ctx.level;
  const cards = SPECIES.map((sp) => {
    const locked = level < sp.unlockLevel;
    const cost = seedCostFor(state, sp.id);
    const can = !locked && state.coins >= cost && ctx.hasEmptyPlot;
    const loves = weatherList(sp, true);
    const hates = weatherList(sp, false);
    return `<article class="card${locked ? ' locked' : ''}" data-testid="seed-card-${sp.id}">
      <div class="card-head"><span class="dot" style="background:${sp.palette.fruit}"></span><h3>${sp.name}</h3><span class="tag">${speciesBest(sp)}</span></div>
      <p class="desc">${sp.quirk}${loves ? ` يحب: ${loves}.` : ''}${hates ? ` يكره: ${hates}.` : ''}</p>
      <div class="meta"><span>ينمو: <b>${formatShort(sp.growMs)}</b></span><span>الثمن: <b>${formatNum(cost)}</b></span><span>البيع: <b>${formatNum(sp.sellPrice)}</b> × ${sp.yield}</span><span>خبرة: <b>${sp.xp}</b></span>${sp.maxHarvests > 1 ? `<span>حصادات: <b>${sp.maxHarvests}</b></span>` : ''}</div>
      ${locked ? `<div class="lockline">يُفتح في المستوى ${sp.unlockLevel}</div>` : `<button class="btn primary" type="button" data-act="plant-first" data-species="${sp.id}" data-testid="plant-${sp.id}" ${can ? '' : 'disabled'}>${ctx.hasEmptyPlot ? (state.coins < cost ? 'ازرع (لا تكفي العملات)' : 'ازرع') : 'ازرع (لا توجد أرض فارغة)'}</button>`}
    </article>`;
  }).join('');
  return `<div class="sheet-head"><b>البذور</b><span class="hint">الثمن بعد التخفيضات. اضغط «ازرع» فتذهب البذرة إلى أول أرض فارغة، أو المس أرضًا في الجزيرة ثم اختر بذرتها.</span></div>${cards}`;
}

export function upgradesTabHtml(ctx: TabContext): string {
  const state = ctx.state;
  const cats = UPGRADE_CATEGORIES.map((c) => `<button class="cat${ctx.upgradeFilter === c.id ? ' active' : ''}" type="button" data-act="filter" data-cat="${c.id}">${c.name}</button>`).join('');
  const list = UPGRADES.filter((u) => ctx.upgradeFilter === 'all' || u.category === ctx.upgradeFilter);
  const rank = (id: string): number => (state.upgrades.includes(id) ? 1 : upgradeRequiresMet(state, id) ? 0 : 2);
  const sorted = [...list].sort((a, b) => rank(a.id) - rank(b.id) || a.cost - b.cost);
  const cards = sorted
    .map((u) => {
      const owned = hasUpgrade(state, u.id);
      const missing = (u.requires ?? []).filter((r) => !hasUpgrade(state, r));
      const can = !owned && missing.length === 0 && state.coins >= u.cost;
      return `<article class="card${owned ? ' owned' : ''}" data-testid="upgrade-card-${u.id}">
        <div class="card-head"><h3>${u.name}</h3><span class="tag">${UPGRADE_CATEGORY_NAMES[u.category]}</span></div>
        <p class="desc">${u.desc}</p>
        ${owned ? '<div class="lockline ok">عندك ✓</div>' : missing.length > 0 ? `<div class="lockline">يتطلب: ${missing.map((m) => esc(UPGRADES_BY_ID[m]?.name ?? m)).join('، ')}</div>` : `<button class="btn ${can ? 'gold' : ''}" type="button" data-act="buy-upgrade" data-id="${u.id}" data-testid="buy-${u.id}" ${can ? '' : 'disabled'}>${state.coins >= u.cost ? 'اشترِ' : 'تحتاج عملات أكثر'} · ${formatNum(u.cost)}</button>`}
      </article>`;
    })
    .join('');
  return `<div class="sheet-head"><b>الترقيات (${state.upgrades.length} من ${UPGRADES.length})</b><span class="hint">كل ترقية تغيّر طريقة عمل الحديقة. بعضها يحتاج ترقية قبله.</span></div><div class="cat-row">${cats}</div>${cards}`;
}

export function landTabHtml(ctx: TabContext): string {
  const state = ctx.state;
  const unlocked = unlockedPlotCount(state);
  const cost = nextPlotCost(state);
  const can = cost !== null && state.coins >= cost;
  const nextCard = `<article class="card">
    <div class="card-head"><span class="dot" style="background:#b57e50"></span><h3>أرض جديدة</h3><span class="tag">${unlocked} من ${PLOT_COUNT} أرض</span></div>
    <p class="desc">كل أرض جديدة تفتح مكانًا لبذرة إضافية، وثمنها يرتفع في كل مرة.</p>
    ${cost === null ? '<div class="lockline ok">اكتملت الجزيرة: كل الأرض مفتوحة ✓</div>' : `<button class="btn primary" type="button" data-act="buy-plot" data-testid="buy-plot" ${can ? '' : 'disabled'}>${state.coins >= cost ? `افتح الأرض رقم ${unlocked + 1} · ${formatNum(cost)}` : `تحتاج ${formatNum(cost)} عملة`}</button>`}
  </article>`;
  const bonus = `<article class="card"><div class="card-head"><h3>قوة الحديقة الآن</h3></div><div class="bonus-list">${bonusLines(state).join('')}</div></article>`;
  return `<div class="sheet-head"><b>الأرض والجزيرة</b><span class="hint">${SEASON_HINT[seasonAt(Date.now())]}</span></div>${nextCard}${bonus}`;
}

export function basketTabHtml(ctx: TabContext, now: number): string {
  const state = ctx.state;
  const ids = Object.keys(state.basket)
    .filter((id) => SPECIES_BY_ID[id] && (state.basket[id] ?? 0) > 0)
    .sort((a, b) => SPECIES_BY_ID[b].sellPrice - SPECIES_BY_ID[a].sellPrice);
  const mods = deriveModifiers(state);
  const note = mods.autoSell
    ? '<p class="hint">التاجر المتجول يبيع كل ما في السلة تلقائيًا بسعر 90% من السعر العادي.</p>'
    : '';
  if (ids.length === 0) return `<div class="sheet-head"><b>السلة</b><span class="hint">المحاصيل المحصودة تنتظر هنا حتى تبيعها.</span></div><div class="empty">السلة فارغة. احصد محصولًا ناضجًا ثم عُد إلى هنا لبيعه.</div>${note}`;
  const rows = ids
    .map((id) => {
      const sp = SPECIES_BY_ID[id];
      const n = state.basket[id];
      const unit = sellPriceFor(state, id, now);
      return `<div class="row basket-row" data-testid="basket-${id}">
        <span class="dot" style="background:${sp.palette.fruit}"></span>
        <div class="grow"><div class="name">${sp.name}</div><div class="sub">${formatNum(n)} × ${formatNum(unit)} عملة</div></div>
        <button class="btn" type="button" data-act="sell" data-species="${id}" data-testid="sell-${id}">بِع · ${formatNum(unit * n)}</button>
      </div>`;
    })
    .join('');
  const total = basketValue(state, now);
  const count = basketCount(state);
  return `<div class="sheet-head"><b>السلة (${count})</b><span class="hint">سعر البيع يشمل ترقياتك وتعويذة القمر ليلًا.</span></div>
    <article class="card">${rows}</article>
    <button class="btn gold wide" type="button" data-act="sell-all" data-testid="sell-all">بيع الكل (${count} قطعة) · ${formatNum(total)} عملة</button>${note}`;
}

export function achievementsTabHtml(ctx: TabContext): string {
  const state = ctx.state;
  const done = unlockedCount(state);
  const cards = ACHIEVEMENTS.map((a) => {
    const unlocked = state.achievements[a.id] !== undefined;
    const value = achievementProgress(state, a);
    const pct = Math.round((value / a.goal) * 100);
    return `<article class="card achievement${unlocked ? ' done' : ''}" data-testid="ach-${a.id}">
      <div class="card-head"><h3>${a.name}</h3><span class="tag">${unlocked ? 'مكتمل ✓' : `الجائزة ${formatNum(a.reward)} عملة`}</span></div>
      <p class="desc">${a.desc}</p>
      <div class="progress"><i style="width:${pct}%"></i></div>
      <div class="meta"><span>${formatNum(value)} من ${formatNum(a.goal)}</span></div>
    </article>`;
  }).join('');
  return `<div class="sheet-head"><b>الإنجازات (${done} من ${ACHIEVEMENTS.length})</b><span class="hint">تُفتح تلقائيًا عندما تتحقق، وجائزتها عملات تصل فورًا.</span></div>${cards}`;
}

export function settingsTabHtml(ctx: TabContext): string {
  const state = ctx.state;
  const now = Date.now();
  const m = deriveModifiers(state);
  let backup = '';
  if (ctx.textMode === 'export') {
    backup = `<textarea id="save-box" data-testid="save-box" readonly aria-label="نص النسخة المحفوظة">${esc(exportSave(state))}</textarea>
      <div class="row wrap"><button class="btn" type="button" data-act="copy-save" data-testid="copy-save">انسخ النص</button><button class="btn" type="button" data-act="backup-close" data-testid="backup-close">إغلاق</button></div>
      <p class="hint">انسخ النص كله واحفظه في مكان آمن. يمكنك لصقه لاحقًا في «استيراد نسخة».</p>`;
  } else if (ctx.textMode === 'import') {
    backup = `<textarea id="save-box" data-testid="save-box" placeholder="الصق نص النسخة هنا" aria-label="نص النسخة للاستيراد"></textarea>
      <div class="row wrap"><button class="btn primary" type="button" data-act="import-apply" data-testid="import-apply">استيراد النسخة</button><button class="btn" type="button" data-act="backup-close" data-testid="backup-close">إلغاء</button></div>`;
  } else {
    backup = `<div class="row wrap"><button class="btn" type="button" data-act="export-show" data-testid="export-show">تصدير النسخة</button><button class="btn" type="button" data-act="import-show" data-testid="import-show">استيراد نسخة</button></div>`;
  }
  return `<div class="sheet-head"><b>الإعدادات</b><span class="hint">لعبتك تُحفظ تلقائيًا في هذا المتصفح.</span></div>
    <article class="card">
      <div class="card-head"><h3>الصوت</h3><span class="tag">${state.muted ? 'مكتوم' : 'مفعّل'}</span></div>
      <p class="desc">موسيقى هادئة وأصوات خفيفة تُصنع داخل المتصفح.</p>
      <button class="btn" type="button" data-act="mute" data-testid="mute-settings">${state.muted ? 'تشغيل الصوت' : 'كتم الصوت'}</button>
    </article>
    <article class="card">
      <div class="card-head"><h3>حديقتي</h3></div>
      <div class="bonus-list">
        <div class="brow"><span>بدأت الحديقة</span><b>${new Date(state.createdAt).toLocaleDateString('en-GB')}</b></div>
        <div class="brow"><span>بذور زُرعت</span><b>${formatNum(state.stats.planted)}</b></div>
        <div class="brow"><span>محاصيل حُصدت</span><b>${formatNum(state.stats.harvested)}</b></div>
        <div class="brow"><span>عملات من البيع</span><b>${formatNum(state.stats.earned)}</b></div>
        <div class="brow"><span>قطع أرض</span><b>${unlockedPlotCount(state)} من ${PLOT_COUNT}</b></div>
        <div class="brow"><span>ترقيات</span><b>${state.upgrades.length} من ${UPGRADES.length}</b></div>
        <div class="brow"><span>إنجازات</span><b>${unlockedCount(state)} من ${ACHIEVEMENTS.length}</b></div>
      </div>
    </article>
    <article class="card">
      <div class="card-head"><h3>النسخة الاحتياطية</h3><span class="tag">نص</span></div>
      <p class="desc">صدّر نسختك كنص، أو الصق نصًا قديمًا لاستعادته. النسخة التالفة لا تُسقط اللعبة.</p>
      ${backup}
    </article>
    <article class="card">
      <div class="card-head"><h3>كيف تلعب؟</h3></div>
      <ul class="help">
        <li>المس أرضًا فارغة ثم اختر بذرة لتزرعها. البذور تُشترى بالعملات.</li>
        <li>المس نباتًا ناميًا لتسقيه وتزيد نموه قليلًا. الأرض الجافة تكاد توقف النمو.</li>
        <li>المطر يسقي كل الأرض، والشمس تسرّع النمو، والعاصفة تبطئه.</li>
        <li>عندما ينضج النبات (يظهر نجمة صغيرة) المسه ليُحصد، ثم بِع المحصول من السلة.</li>
        <li>اشترِ الترقيات والأرض من المتجر لتكسب أكثر وتفتح أنواعًا جديدة.</li>
        <li>نباتاتك تنمو حتى وأنت بعيد، حتى ${Math.round(m.offlineCapMs / 3_600_000)} ساعات في المرة الواحدة.</li>
      </ul>
      <p class="hint">${SEASON_HINT[seasonAt(now)]} · ${weatherHint(weatherNow(state.seed, now))}</p>
      <p class="hint">لتثبيت اللعبة على هاتفك: من قائمة المتصفح اختر «إضافة إلى الشاشة الرئيسية». بعد أول زيارة تعمل دون إنترنت.</p>
    </article>
    <article class="card danger-card">
      <div class="card-head"><h3>البدء من جديد</h3></div>
      <p class="desc">يمسح هذه الحديقة وكل ما فيها ويعيدك إلى البداية.</p>
      <button class="btn danger" type="button" data-act="reset-ask" data-testid="reset">امسح الحديقة وابدأ من جديد</button>
    </article>`;
}

/** Returns the HTML of the active tab. */
export function tabHtml(ctx: TabContext, now: number): string {
  switch (ctx.tab) {
    case 'upgrades':
      return upgradesTabHtml(ctx);
    case 'land':
      return landTabHtml(ctx);
    case 'basket':
      return basketTabHtml(ctx, now);
    case 'achievements':
      return achievementsTabHtml(ctx);
    case 'settings':
      return settingsTabHtml(ctx);
    case 'seeds':
    default:
      return seedsTabHtml(ctx);
  }
}

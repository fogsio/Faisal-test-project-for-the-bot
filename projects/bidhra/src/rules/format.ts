import { hourOfDay } from './time';

/** Plain Western digits with thousands separators. */
export function formatNum(n: number): string {
  const v = Number.isFinite(n) ? Math.floor(n) : 0;
  return v.toLocaleString('en-US');
}

/** Arabic duration, e.g. "45 ثانية", "3 دقائق و20 ثانية", "6 ساعات و12 دقيقة". */
export function formatDuration(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  if (s < 60) return `${s} ثانية`;
  const m = Math.floor(s / 60);
  const rs = s % 60;
  if (m < 60) {
    const word = m >= 3 && m <= 10 ? 'دقائق' : 'دقيقة';
    return rs ? `${m} ${word} و${rs} ثانية` : `${m} ${word}`;
  }
  const h = Math.floor(m / 60);
  const rm = m % 60;
  const word = h >= 3 && h <= 10 ? 'ساعات' : 'ساعة';
  return rm ? `${h} ${word} و${rm} دقيقة` : `${h} ${word}`;
}

/** Compact duration for cards: "45 ث", "3 د", "2 س". */
export function formatShort(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  if (s < 60) return `${s} ث`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} د`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h} س`;
  return `${Math.floor(h / 24)} يوم`;
}

export function formatClock(now: number): string {
  const h = hourOfDay(now);
  const hh = Math.floor(h);
  const mm = Math.floor((h - hh) * 60);
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

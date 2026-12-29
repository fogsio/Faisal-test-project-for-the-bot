import { MAX_LEVEL } from './content';

const LEVEL_XP_BASE = 120;

/** Total xp needed to reach a level (level 1 needs 0). */
export function xpForLevel(level: number): number {
  if (level <= 1) return 0;
  return Math.round(LEVEL_XP_BASE * Math.pow(level - 1, 1.9));
}

export function levelFromXp(xp: number): number {
  let level = 1;
  while (level < MAX_LEVEL && xp >= xpForLevel(level + 1)) level += 1;
  return level;
}

export interface LevelInfo {
  level: number;
  /** xp gathered inside the current level. */
  into: number;
  /** xp needed to finish the current level (0 at max level). */
  need: number;
  max: boolean;
}

export function levelInfo(xp: number): LevelInfo {
  const level = levelFromXp(xp);
  if (level >= MAX_LEVEL) return { level, into: 0, need: 0, max: true };
  const start = xpForLevel(level);
  const end = xpForLevel(level + 1);
  return { level, into: xp - start, need: end - start, max: false };
}

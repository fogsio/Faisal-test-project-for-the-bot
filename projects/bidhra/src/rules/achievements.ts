import type { GameState } from './types';
import { SEASON_ORDER, START_PLOTS } from './content';
import { levelFromXp } from './progress';

export interface Achievement {
  id: string;
  name: string;
  desc: string;
  /** Target value of progress(state). */
  goal: number;
  /** Coins granted on unlock. */
  reward: number;
  progress(state: GameState): number;
}

const plotsOwned = (st: GameState): number => START_PLOTS + st.stats.plots;

export const ACHIEVEMENTS: Achievement[] = [
  { id: 'firstSeed', name: 'أول بذرة', desc: 'ازرع أول بذرة في الجزيرة.', goal: 1, reward: 10, progress: (st) => st.stats.planted },
  { id: 'greenThumb', name: 'يد خضراء', desc: 'ازرع 25 بذرة.', goal: 25, reward: 40, progress: (st) => st.stats.planted },
  { id: 'firstHarvest', name: 'أول حصاد', desc: 'احصد أول محصول.', goal: 1, reward: 15, progress: (st) => st.stats.harvested },
  { id: 'harvest50', name: 'حصّاد ماهر', desc: 'احصد 50 محصولًا.', goal: 50, reward: 80, progress: (st) => st.stats.harvested },
  { id: 'harvest250', name: 'حصّاد الجزيرة', desc: 'احصد 250 محصولًا.', goal: 250, reward: 300, progress: (st) => st.stats.harvested },
  { id: 'tender', name: 'يد حانية', desc: 'اعتنِ بالنباتات 30 مرة (كل لمسة بعد فترة راحة).', goal: 30, reward: 50, progress: (st) => st.stats.tended },
  { id: 'rich100', name: 'مئة قطعة', desc: 'اكسب 100 عملة من البيع.', goal: 100, reward: 25, progress: (st) => st.stats.earned },
  { id: 'rich1500', name: 'ألف ونصف', desc: 'اكسب 1500 عملة من البيع.', goal: 1500, reward: 150, progress: (st) => st.stats.earned },
  { id: 'rich10000', name: 'كنز الجزيرة', desc: 'اكسب 10000 عملة من البيع.', goal: 10000, reward: 600, progress: (st) => st.stats.earned },
  { id: 'merchant', name: 'تاجر نشيط', desc: 'بِع 40 محصولًا.', goal: 40, reward: 100, progress: (st) => st.stats.sold },
  { id: 'expander', name: 'توسعة', desc: 'امتلك 9 قطع أرض.', goal: 9, reward: 60, progress: plotsOwned },
  { id: 'bigIsland', name: 'جزيرة مزدهرة', desc: 'امتلك 15 قطعة أرض.', goal: 15, reward: 300, progress: plotsOwned },
  { id: 'builder', name: 'بنّاء', desc: 'اشترِ 6 ترقيات.', goal: 6, reward: 100, progress: (st) => st.stats.upgrades },
  { id: 'engineer', name: 'مهندس حدائق', desc: 'اشترِ 16 ترقية.', goal: 16, reward: 500, progress: (st) => st.stats.upgrades },
  { id: 'firstRain', name: 'مطر الرحمة', desc: 'شاهد يومًا ممطرًا على الجزيرة.', goal: 1, reward: 15, progress: (st) => st.stats.weatherSeen.rain },
  { id: 'stormWatcher', name: 'راكب العاصفة', desc: 'شاهد عاصفة على الجزيرة.', goal: 1, reward: 25, progress: (st) => st.stats.weatherSeen.storm },
  { id: 'sunLover', name: 'عاشق الشمس', desc: 'شاهد 3 فترات مشمسة.', goal: 3, reward: 20, progress: (st) => st.stats.weatherSeen.sun },
  { id: 'allSeasons', name: 'كل الفصول', desc: 'عش فصول السنة الأربعة.', goal: 4, reward: 200, progress: (st) => SEASON_ORDER.filter((s) => st.stats.seasonsSeen[s] > 0).length },
  { id: 'beeFriend', name: 'صديق النحل', desc: 'احصد 10 حصادات بمساعدة النحل.', goal: 10, reward: 150, progress: (st) => st.stats.beeHarvests },
  { id: 'collector', name: 'جامع البذور', desc: 'احصد 8 أنواع مختلفة من النباتات.', goal: 8, reward: 200, progress: (st) => Object.keys(st.stats.harvestedBySpecies).length },
  { id: 'gardener', name: 'بستاني محترف', desc: 'اصِل إلى المستوى 6.', goal: 6, reward: 200, progress: (st) => levelFromXp(st.xp) },
  { id: 'legend', name: 'أسطورة بذرة', desc: 'اصِل إلى المستوى 10.', goal: 10, reward: 1000, progress: (st) => levelFromXp(st.xp) },
];

export const ACHIEVEMENTS_BY_ID: Record<string, Achievement> = Object.fromEntries(ACHIEVEMENTS.map((a) => [a.id, a]));

/** Progress clamped to [0, goal] for display. */
export function achievementProgress(state: GameState, achievement: Achievement): number {
  const value = Math.floor(achievement.progress(state));
  return Math.max(0, Math.min(achievement.goal, Number.isFinite(value) ? value : 0));
}

export function unlockedCount(state: GameState): number {
  return ACHIEVEMENTS.filter((a) => state.achievements[a.id] !== undefined).length;
}

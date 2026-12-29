// Pixel art renderer: sky, floating island, soil plots, plants, props and weather.
// Everything is drawn with integer fillRect calls on a small 180x200 canvas that
// the page shows at an integer scale with image-rendering: pixelated.

import type { GameState, Season, WeatherKind } from '../rules/types';
import { SPECIES_BY_ID } from '../rules/content';
import { hourOfDay, isNightAt, seasonAt } from '../rules/time';
import { weatherNow } from '../rules/weather';
import { growthProgress, isRipe, stageIndex } from '../rules/engine';
import { hasUpgrade } from '../rules/modifiers';
import { disc, ellipse, hline, lerp, lit, mixColor, px, rect, rgba, vline } from './pixels';
import type { G, Light } from './pixels';
import { SHAPE_DRAW } from './plants';
import type { PlantDraw } from './plants';

export const VIEW_W = 180;
export const VIEW_H = 200;
export const PLOT_COLS = 6;
export const PLOT_H = 17;
export const PLOT_TOP = 12;

const ROW_W = [23, 21, 19];
const ROW_X0 = [13, 19, 25];
const ROW_Y = [133, 115, 97];
const PLOT_GAP = 3;

export interface PlotRect {
  x: number;
  y: number;
  w: number;
  h: number;
  cx: number;
  cy: number;
  row: number;
  col: number;
}

/** Screen rectangle (logical pixels) of every plot, shared by drawing and tap input. */
export const PLOT_RECTS: PlotRect[] = Array.from({ length: 18 }, (_, i) => {
  const row = Math.floor(i / PLOT_COLS);
  const col = i % PLOT_COLS;
  const w = ROW_W[row];
  const x = ROW_X0[row] + col * (w + PLOT_GAP);
  const y = ROW_Y[row];
  return { x, y, w, h: PLOT_H, cx: x + w / 2, cy: y + PLOT_H / 2, row, col };
});

/** Plot under a logical canvas point, or null. Front rows are checked first. */
export function hitTestPlot(lx: number, ly: number): number | null {
  for (let i = 0; i < PLOT_RECTS.length; i += 1) {
    const r = PLOT_RECTS[i];
    if (lx >= r.x - 1 && lx <= r.x + r.w + 1 && ly >= r.y - 3 && ly <= r.y + r.h) return i;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Decorative randomness
// ---------------------------------------------------------------------------

function hash(i: number): number {
  const n = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return n - Math.floor(n);
}

function roll(seed: number, a: number, b: number): number {
  const n = Math.sin(seed * 12.9898 + a * 78.233 + b * 37.719) * 43758.5453;
  return n - Math.floor(n);
}

// ---------------------------------------------------------------------------
// Time of day, sky and light
// ---------------------------------------------------------------------------

interface SkyKey {
  h: number;
  top: string;
  mid: string;
  bot: string;
  f: number;
  tint: string;
  amt: number;
}

const SKY_KEYS: SkyKey[] = [
  { h: 0, top: '#0a0f2c', mid: '#141d46', bot: '#223263', f: 0.58, tint: '#1b2c66', amt: 0.34 },
  { h: 4.5, top: '#0a0f2c', mid: '#141d46', bot: '#223263', f: 0.58, tint: '#1b2c66', amt: 0.34 },
  { h: 6, top: '#3d3a80', mid: '#e07a86', bot: '#ffc27a', f: 0.84, tint: '#ff9a5a', amt: 0.14 },
  { h: 7.5, top: '#3f8fd6', mid: '#79c2ee', bot: '#cdeefb', f: 0.96, tint: '#ffe9a0', amt: 0.06 },
  { h: 9, top: '#3f8fd6', mid: '#79c2ee', bot: '#cdeefb', f: 1, tint: '#ffffff', amt: 0 },
  { h: 16, top: '#3f8fd6', mid: '#79c2ee', bot: '#cdeefb', f: 1, tint: '#ffffff', amt: 0 },
  { h: 17.6, top: '#4a3a8a', mid: '#e06a7a', bot: '#ffb066', f: 0.9, tint: '#ff8a4a', amt: 0.14 },
  { h: 19, top: '#1b1a4c', mid: '#5a3a7a', bot: '#b05a7a', f: 0.72, tint: '#4a2a6a', amt: 0.28 },
  { h: 20.5, top: '#0a0f2c', mid: '#141d46', bot: '#223263', f: 0.58, tint: '#1b2c66', amt: 0.34 },
  { h: 24, top: '#0a0f2c', mid: '#141d46', bot: '#223263', f: 0.58, tint: '#1b2c66', amt: 0.34 },
];

interface SkyState {
  hour: number;
  top: string;
  mid: string;
  bot: string;
  light: Light;
  nightAmount: number;
}

function skyState(hour: number): SkyState {
  let a = SKY_KEYS[0];
  let b = SKY_KEYS[SKY_KEYS.length - 1];
  for (let i = 0; i < SKY_KEYS.length - 1; i += 1) {
    if (hour >= SKY_KEYS[i].h && hour <= SKY_KEYS[i + 1].h) {
      a = SKY_KEYS[i];
      b = SKY_KEYS[i + 1];
      break;
    }
  }
  const span = b.h - a.h || 1;
  const t = (hour - a.h) / span;
  return {
    hour,
    top: mixColor(a.top, b.top, t),
    mid: mixColor(a.mid, b.mid, t),
    bot: mixColor(a.bot, b.bot, t),
    light: {
      f: lerp(a.f, b.f, t),
      tint: mixColor(a.tint, b.tint, t),
      amt: lerp(a.amt, b.amt, t),
      cache: new Map(),
    },
    nightAmount: Math.max(0, Math.min(1, (0.9 - lerp(a.f, b.f, t)) / 0.32)),
  };
}

function drawSky(g: G, sky: SkyState, t: number, weather: WeatherKind, seed: number): void {
  const bands = 10;
  const h = 120;
  for (let i = 0; i < bands; i += 1) {
    const k = i / (bands - 1);
    const col = k < 0.5 ? mixColor(sky.top, sky.mid, k * 2) : mixColor(sky.mid, sky.bot, (k - 0.5) * 2);
    rect(g, 0, Math.round((i * h) / bands), VIEW_W, Math.ceil(h / bands) + 1, col);
  }
  // Lower sky fades to the horizon colour.
  rect(g, 0, h, VIEW_W, VIEW_H - h, sky.bot);

  // Stars at night.
  if (sky.nightAmount > 0.05) {
    for (let i = 0; i < 70; i += 1) {
      const sx = Math.floor(roll(seed + 11, i, 1) * VIEW_W);
      const sy = Math.floor(roll(seed + 11, i, 2) * 86);
      const tw = 0.55 + 0.45 * Math.sin(t / 700 + i * 1.9);
      const big = roll(seed + 11, i, 3) > 0.86;
      g.fillStyle = `rgba(255,250,225,${(sky.nightAmount * tw * (big ? 1 : 0.75)).toFixed(3)})`;
      g.fillRect(sx, sy, 1, 1);
      if (big) {
        g.fillStyle = `rgba(255,250,225,${(sky.nightAmount * tw * 0.35).toFixed(3)})`;
        g.fillRect(sx - 1, sy, 1, 1);
        g.fillRect(sx + 1, sy, 1, 1);
        g.fillRect(sx, sy - 1, 1, 1);
        g.fillRect(sx, sy + 1, 1, 1);
      }
    }
  }

  // Sun and moon travel on the same arc.
  const sunP = (sky.hour - 5) / 14;
  if (sunP >= 0 && sunP <= 1) {
    const sx = 16 + 148 * sunP;
    const sy = 88 - Math.sin(Math.PI * sunP) * 62;
    const dim = weather === 'rain' || weather === 'storm' || weather === 'mist' ? 0.55 : 1;
    g.fillStyle = rgba('#fff1a8', 0.16 * dim);
    disc(g, sx, sy, 11, rgba('#fff1a8', 0.14 * dim));
    disc(g, sx, sy, 8, rgba('#ffe27a', 0.3 * dim));
    disc(g, sx, sy, 5.5, rgba('#fff3b0', dim));
    disc(g, sx - 1, sy - 1, 3.5, rgba('#fffbe0', dim));
  }
  const moonP = ((sky.hour - 18 + 24) % 24) / 12;
  if (moonP >= 0 && moonP <= 1) {
    const mx = 18 + 144 * moonP;
    const my = 86 - Math.sin(Math.PI * moonP) * 56;
    const a = Math.max(0.25, sky.nightAmount);
    disc(g, mx, my, 8, `rgba(240,240,210,${(0.12 * a).toFixed(3)})`);
    disc(g, mx, my, 5.5, `rgba(246,242,200,${a.toFixed(3)})`);
    disc(g, mx + 2, my - 1, 4.5, sky.top);
    px(g, mx - 2, my + 1, `rgba(210,205,160,${a.toFixed(3)})`);
    px(g, mx - 1, my - 2, `rgba(210,205,160,${a.toFixed(3)})`);
  }

  // Clouds drift slowly; rain and storms bring more of them.
  const clouds = weather === 'clear' || weather === 'sun' ? 3 : 5;
  for (let i = 0; i < clouds; i += 1) {
    const speed = 1.6 + i * 0.35;
    const cx = ((roll(seed, i + 40, 5) * 220 + (t / 1000) * speed) % 230) - 25;
    const cy = 14 + i * 13 + Math.sin(t / 4000 + i) * 1.5;
    const w = 16 + Math.floor(roll(seed, i + 40, 6) * 12);
    const base = weather === 'clear' || weather === 'sun' ? '#ffffff' : '#9aa4c0';
    const top = mixColor(base, sky.mid, 0.22);
    const shade = mixColor(mixColor(base, sky.mid, 0.5), sky.top, 0.18);
    ellipse(g, cx, cy, w / 2, 3.2, shade);
    ellipse(g, cx - w * 0.14, cy - 1.5, w * 0.24, 3.2, top);
    ellipse(g, cx + w * 0.16, cy - 0.8, w * 0.2, 2.6, top);
    ellipse(g, cx, cy + 1.3, w / 2 - 2, 1.8, shade);
  }

  // Far floating islands in the haze.
  drawFarIsland(g, 24 + Math.sin(t / 9000) * 6, 70, 26, mixColor(sky.bot, '#4a6a8a', 0.42));
  drawFarIsland(g, 142 + Math.sin(t / 11000 + 2) * 7, 52, 18, mixColor(sky.bot, '#4a6a8a', 0.34));
  drawFarIsland(g, 110 + Math.sin(t / 13000 + 4) * 5, 82, 13, mixColor(sky.bot, '#4a6a8a', 0.5));

  // Birds on clear days.
  if ((weather === 'clear' || weather === 'sun') && sky.nightAmount < 0.2) {
    for (let i = 0; i < 3; i += 1) {
      const bx = ((t / 1000) * (5 + i * 1.3) + i * 60) % 210 - 15;
      const by = 30 + i * 11 + Math.sin(t / 600 + i * 2) * 4;
      const flap = Math.sin(t / 160 + i) > 0 ? 1 : 0;
      g.fillStyle = 'rgba(40,50,80,0.65)';
      g.fillRect(Math.round(bx), Math.round(by), 1, 1);
      g.fillRect(Math.round(bx) - 1, Math.round(by) - flap, 1, 1);
      g.fillRect(Math.round(bx) + 1, Math.round(by) - flap, 1, 1);
    }
  }
}

function drawFarIsland(g: G, cx: number, cy: number, w: number, color: string): void {
  // Hanging rock.
  for (let y = 0; y < 8; y += 1) {
    const half = Math.max(1, Math.round((w / 2) * (1 - y / 9)));
    rect(g, cx - half, cy + 2 + y, half * 2, 1, color);
  }
  // A pointed chunk under it.
  for (let y = 0; y < 5; y += 1) rect(g, cx - 2 + Math.floor(y / 2), cy + 10 + y, 4 - y, 1, color);
  ellipse(g, cx, cy + 2, w / 2, 3.6, color);
  // Tiny tree.
  vline(g, cx + Math.round(w * 0.16), cy - 5, cy, color);
  disc(g, cx + Math.round(w * 0.16), cy - 6, 2.4, color);
}

// ---------------------------------------------------------------------------
// Main island
// ---------------------------------------------------------------------------

function islandTop(x: number): number {
  const k = (x - 90) / 90;
  if (Math.abs(k) >= 1) return 999;
  return 124 - 49 * Math.sqrt(1 - k * k);
}

/** Lower edge of the grassy top face (the front rim of the island). */
function islandRim(x: number): number {
  const k = (x - 90) / 90;
  if (Math.abs(k) >= 1) return 999;
  return 124 + 49 * Math.sqrt(1 - k * k);
}

/** Lowest point of the rock underside. */
function islandBottom(x: number): number {
  const k = (x - 90) / 92;
  if (Math.abs(k) >= 1) return -1;
  return 124 + 68 * Math.sqrt(1 - k * k);
}

function drawIsland(g: G, c: (hex: string) => string): void {
  const gL = c('#86d958');
  const gM = c('#5fbd47');
  const gD = c('#4ea53f');
  const gS = c('#3b8838');
  const sM = c('#7c4f2e');
  const sD = c('#5a3a24');
  const rL = c('#7c6f90');
  const rM = c('#5d5470');
  const rD = c('#463d5a');
  const rDD = c('#2f2840');

  for (let x = 0; x < VIEW_W; x += 1) {
    const top = islandTop(x);
    const rim = islandRim(x);
    const bot = islandBottom(x);
    if (bot < 0) continue;
    const t0 = Math.max(0, Math.ceil(top));
    const b0 = Math.min(VIEW_H - 1, Math.floor(bot));
    const faceH = Math.max(1, rim - top);
    const wallH = Math.max(1, bot - rim);
    for (let y = t0; y <= b0; y += 1) {
      let col: string;
      if (y <= rim) {
        // Grassy top face: light near the back edge, deeper green near the front.
        const rel = (y - top) / faceH;
        const r = hash(x * 5.3 + y * 1.7);
        if (rel < 0.08) col = gL;
        else if (rel < 0.3) col = r > 0.94 ? gL : gM;
        else if (rel < 0.84) col = r > 0.95 ? gL : r < 0.06 ? gD : gM;
        else col = r > 0.9 ? gS : gD;
        if (y >= rim - 1) col = gS;
      } else {
        // Dirt and rock side wall under the rim.
        const wd = (y - rim) / wallH;
        if (wd < 0.36) {
          col = y % 3 === 2 ? sM : y % 3 === 1 ? sD : sM;
        } else {
          const r = hash(x * 13.7 + y * 3.1);
          col = wd > 0.8 ? rDD : r > 0.86 ? rL : r < 0.22 ? rDD : (y + x) % 9 < 2 ? rD : rM;
        }
      }
      g.fillStyle = col;
      g.fillRect(x, y, 1, 1);
    }
  }

  // Wild grass tufts and tiny flowers on the open top face. Plots and the hut
  // are drawn later, so tufts under them are simply covered.
  for (let i = 0; i < 110; i += 1) {
    const x = Math.floor(roll(21, i, 1) * VIEW_W);
    const top = islandTop(x);
    const rim = islandRim(x);
    if (rim - top < 12) continue;
    const y = Math.floor(top + 4 + roll(21, i, 2) * (rim - top - 8));
    const col = i % 3 === 0 ? gL : i % 3 === 1 ? gM : gD;
    vline(g, x, y - 1, y, col);
    px(g, x + 1, y - 1, col);
    if (i % 9 === 0) px(g, x, y - 2, i % 2 === 0 ? c('#ffe27a') : c('#ff9ac0'));
  }

  // Hanging rock spikes under the island.
  const spikes: [number, number, number][] = [
    [38, 7, 3],
    [62, 11, 4],
    [88, 15, 5],
    [112, 10, 4],
    [138, 6, 3],
  ];
  for (const [sx, len, half] of spikes) {
    const y0 = Math.floor(islandBottom(sx)) - 2;
    for (let y = 0; y < len; y += 1) {
      const hw = Math.max(0, Math.round(half * (1 - y / len)));
      rect(g, sx - hw, y0 + y, hw * 2 + 1, 1, y > len * 0.55 ? rDD : rD);
    }
  }

  // Vines and small hanging roots.
  for (let i = 0; i < 7; i += 1) {
    const vx = 24 + Math.floor(roll(31, i, 1) * 132);
    const vy = Math.floor(islandBottom(vx)) - 6;
    const len = 5 + Math.floor(roll(31, i, 2) * 8);
    const sway = i % 2;
    for (let k = 0; k < len; k += 1) px(g, vx + (k > len / 2 ? sway : 0), vy + k, k % 3 === 0 ? c('#4fa34a') : c('#3b7f3c'));
    px(g, vx + sway, vy + len, c('#8fe05c'));
  }
}

// The island terrain is expensive to compute pixel by pixel, so it is cached
// as an offscreen layer for each lighting state (day, dusk, night...).
const islandCache = new Map<string, HTMLCanvasElement>();

function islandLayer(light: Light): HTMLCanvasElement {
  const key = `${light.f.toFixed(2)}|${light.tint}|${light.amt.toFixed(2)}`;
  const hit = islandCache.get(key);
  if (hit) return hit;
  const layer = document.createElement('canvas');
  layer.width = VIEW_W;
  layer.height = VIEW_H;
  const lg = layer.getContext('2d');
  if (lg) {
    lg.imageSmoothingEnabled = false;
    drawIsland(lg, (hex) => lit(light, hex));
  }
  if (islandCache.size > 40) islandCache.clear();
  islandCache.set(key, layer);
  return layer;
}

// ---------------------------------------------------------------------------
// Props behind the plots
// ---------------------------------------------------------------------------

function drawHut(g: G, c: (hex: string) => string, hour: number): void {
  const x0 = 79;
  const base = 95;
  // Wall.
  rect(g, x0, 82, 22, base - 82, c('#d9b98a'));
  rect(g, x0, 82, 22, 2, c('#b8966a'));
  rect(g, x0 + 18, 84, 4, base - 84, c('#c4a172'));
  for (let i = 0; i < 3; i += 1) px(g, x0 + 3 + i * 6, 88 + (i % 2) * 3, c('#c4a172'));
  // Door.
  rect(g, x0 + 8, 88, 6, base - 88, c('#5f3d24'));
  px(g, x0 + 12, 91, c('#ffd66b'));
  // Roof (stepped triangle).
  for (let i = 0; i <= 11; i += 1) {
    rect(g, x0 - 2 - i, 71 + i, 26 + i * 2, 1, i % 3 === 0 ? c('#8f3c28') : c('#b04a30'));
  }
  rect(g, x0 - 14, 81, 50, 1, c('#7a3222'));
  // Chimney.
  rect(g, x0 + 15, 68, 4, 7, c('#7a4a3a'));
  rect(g, x0 + 14, 67, 6, 2, c('#96a0b4'));
  // Window: lit at night or in storms.
  const litWindow = hour >= 18.5 || hour < 6;
  rect(g, x0 + 2, 86, 4, 4, litWindow ? c('#ffd66b') : c('#3a5a8a'));
  px(g, x0 + 2, 86, litWindow ? c('#fff2b0') : c('#5a86c0'));
  rect(g, x0 + 3, 88, 2, 1, c('#5f3d24'));
}

function drawPond(g: G, c: (hex: string) => string, t: number): void {
  ellipse(g, 68, 92, 7, 2.6, c('#3a7a4a'));
  ellipse(g, 68, 92, 6, 2, c('#3f9fe0'));
  ellipse(g, 67, 91.5, 4, 1.2, c('#74c6f2'));
  const shimmer = Math.sin(t / 500) > 0 ? 1 : -1;
  px(g, 67 + shimmer, 92, c('#d8f3ff'));
  px(g, 71 - shimmer, 91, c('#d8f3ff'));
}

function drawBeehive(g: G, c: (hex: string) => string): void {
  const x = 104;
  rect(g, x, 90, 8, 2, c('#8a6a3a'));
  rect(g, x, 84, 8, 6, c('#e8b84a'));
  rect(g, x, 86, 8, 1, c('#b9862c'));
  rect(g, x, 88, 8, 1, c('#b9862c'));
  rect(g, x + 1, 82, 6, 2, c('#f0c860'));
  rect(g, x + 3, 87, 2, 2, c('#3a2a1a'));
}

function drawMarketStall(g: G, c: (hex: string) => string): void {
  const x = 118;
  // Striped awning.
  for (let i = 0; i < 14; i += 1) rect(g, x + i, 80 + Math.abs(i - 6.5) * 0.0, 1, 5, i % 4 < 2 ? c('#e25a48') : c('#f7ead0'));
  rect(g, x - 1, 79, 16, 1, c('#b8473a'));
  // Poles and counter.
  vline(g, x + 1, 85, 94, c('#8a5a33'));
  vline(g, x + 12, 85, 94, c('#8a5a33'));
  rect(g, x, 89, 14, 6, c('#a5713f'));
  rect(g, x, 89, 14, 1, c('#c98e52'));
  // Goods on the counter.
  px(g, x + 3, 88, c('#e8412f'));
  px(g, x + 5, 88, c('#f0c040'));
  px(g, x + 7, 88, c('#6fd04a'));
  px(g, x + 9, 88, c('#f08a1e'));
  px(g, x + 10, 88, c('#e8412f'));
}

function drawScarecrow(g: G, c: (hex: string) => string, t: number): void {
  const x = 140;
  vline(g, x, 82, 96, c('#8a5a33'));
  hline(g, x - 5, x + 5, 86, c('#8a5a33'));
  rect(g, x - 3, 84, 7, 6, c('#c0503a'));
  px(g, x - 5, 86, c('#e8c890'));
  px(g, x + 5, 86, c('#e8c890'));
  disc(g, x, 81, 2.2, c('#e8c890'));
  px(g, x - 1, 81, c('#3a2a1a'));
  px(g, x + 1, 81, c('#3a2a1a'));
  // Straw hat.
  rect(g, x - 4, 79, 9, 1, c('#d9b24a'));
  rect(g, x - 2, 77, 5, 2, c('#c99a3a'));
  // Fluttering ribbon.
  const flap = Math.sin(t / 180) > 0 ? 1 : 0;
  px(g, x + 4, 86, c('#e8c890'));
  px(g, x + 5, 85 + flap, c('#e8c890'));
}

function drawLanternPole(g: G, c: (hex: string) => string, x: number, baseY: number, glow: number, t: number): void {
  vline(g, x, baseY - 15, baseY, c('#5f4a3a'));
  px(g, x + 1, baseY - 1, c('#4a3a2e'));
  rect(g, x - 2, baseY - 19, 5, 1, c('#5f4a3a'));
  const flicker = 0.86 + 0.14 * Math.sin(t / 130 + x);
  const glass = glow > 0 ? mixColor(c('#7a6a5a'), c('#ffd66b'), Math.min(1, glow * flicker)) : c('#8a7a62');
  rect(g, x - 2, baseY - 18, 4, 4, glass);
  rect(g, x - 1, baseY - 17, 2, 2, glow > 0 ? c('#fff2b0') : c('#c4b48a'));
  if (glow > 0.05) {
    g.fillStyle = rgba('#ffd66b', 0.2 * glow);
    disc(g, x, baseY - 16, 9, rgba('#ffd66b', 0.2 * glow));
    disc(g, x, baseY - 16, 5, rgba('#ffe9a0', 0.3 * glow));
  }
}

function drawGreenhouseGlass(g: G, t: number): void {
  g.fillStyle = 'rgba(170,225,255,0.07)';
  g.fillRect(8, 90, 164, 64);
  g.fillStyle = 'rgba(210,240,255,0.34)';
  g.fillRect(8, 90, 164, 1);
  g.fillRect(8, 153, 164, 1);
  g.fillRect(8, 90, 1, 64);
  g.fillRect(171, 90, 1, 64);
  // Frame ribs and moving glints.
  g.fillStyle = 'rgba(210,240,255,0.16)';
  for (let x = 40; x < 170; x += 33) g.fillRect(x, 91, 1, 62);
  const gx = 16 + ((t / 40) % 180);
  g.fillStyle = 'rgba(255,255,255,0.10)';
  for (let i = 0; i < 14; i += 1) g.fillRect(Math.round(gx - i * 1.4), 92 + i, 1, 2);
  g.fillStyle = 'rgba(255,255,255,0.08)';
  for (let i = 0; i < 10; i += 1) g.fillRect(Math.round(gx - 30 - i * 1.2), 118 + i, 1, 2);
}

// ---------------------------------------------------------------------------
// Plots and plants
// ---------------------------------------------------------------------------

function drawLockedPlot(g: G, c: (hex: string) => string, r: PlotRect, i: number): void {
  // Wild, untilled land: tall grass, a stone and sometimes a small flower.
  const base = r.y + 11;
  for (let k = 0; k < 5; k += 1) {
    const gx = r.x + 2 + Math.floor(roll(77, i, k) * (r.w - 4));
    const gh = 2 + Math.floor(roll(78, i, k) * 3);
    vline(g, gx, base - gh, base, c(k % 2 === 0 ? '#3f8f3a' : '#347d34'));
    px(g, gx + (k % 2), base - gh - 1, c('#79c252'));
  }
  if (roll(79, i, 0) > 0.4) {
    ellipse(g, r.x + r.w * 0.66, base + 1, 2.4, 1.6, c('#8a8496'));
    px(g, r.x + r.w * 0.66 - 1, base, c('#a8a2b4'));
  }
  if (roll(80, i, 0) > 0.55) {
    px(g, r.x + 4, base - 4, c(i % 2 === 0 ? '#ffe27a' : '#ff9ac0'));
    px(g, r.x + 4, base - 3, c('#3b8838'));
  }
}

function drawPlotTile(g: G, c: (hex: string) => string, r: PlotRect, wet: boolean): void {
  const { x, y, w } = r;
  const top = wet ? c('#6d4528') : c('#a06a40');
  const topD = wet ? c('#5b3820') : c('#8c5a35');
  const front = wet ? c('#452a18') : c('#6f4527');
  const frontD = wet ? c('#38200f') : c('#5c3820');
  rect(g, x, y, w, PLOT_TOP, top);
  rect(g, x, y, w, 1, wet ? c('#7d5332') : c('#b57e50'));
  for (let fy = y + 4; fy < y + PLOT_TOP - 1; fy += 4) {
    for (let fx = x + 2 + ((fy / 4) % 2) * 2; fx < x + w - 1; fx += 4) px(g, fx, fy, topD);
  }
  rect(g, x, y + PLOT_TOP, w, PLOT_H - PLOT_TOP, front);
  rect(g, x, y + PLOT_TOP, w, 1, frontD);
  px(g, x + 1, y + PLOT_TOP + 2, frontD);
  px(g, x + w - 2, y + PLOT_TOP + 2, frontD);
}

function drawPlant(g: G, c: (hex: string) => string, plotId: number, base: { x: number; y: number }, state: GameState, t: number): void {
  const plot = state.plots[plotId];
  if (!plot.plant) return;
  const species = SPECIES_BY_ID[plot.plant.speciesId];
  if (!species) return;
  const s = stageIndex(species, plot.plant);
  const ripe = isRipe(species, plot.plant);
  const swayPhase = Math.sin(t / 750 + plotId * 1.7);
  const sway = s >= 1 && swayPhase > 0.65 ? 1 : s >= 1 && swayPhase < -0.65 ? -1 : 0;
  const draw: PlantDraw = {
    g,
    c,
    x: Math.round(base.x) + sway,
    y: Math.round(base.y),
    s,
    last: species.stages - 1,
    ripe,
    pal: species.palette,
    t,
    species,
  };
  // Soft shadow under the plant.
  ellipse(g, base.x, base.y + 1, Math.max(2, 2 + s), 1.2, rgba('#1a1208', 0.22));
  SHAPE_DRAW[species.shape](draw);
  // Ripe sparkle.
  if (ripe) {
    const tw = Math.sin(t / 260 + plotId * 2.1);
    if (tw > 0.2) {
      const sx = base.x + (plotId % 2 === 0 ? 7 : -7);
      const sy = base.y - 13 - (plotId % 3) * 2;
      px(g, sx, sy, c('#fff6b0'));
      px(g, sx - 1, sy, c('#ffe066'));
      px(g, sx + 1, sy, c('#ffe066'));
      px(g, sx, sy - 1, c('#ffe066'));
      px(g, sx, sy + 1, c('#ffe066'));
    }
  }
}

function drawPlotOverlay(g: G, plotId: number, state: GameState, t: number, selected: boolean): void {
  const r = PLOT_RECTS[plotId];
  const plot = state.plots[plotId];
  if (!plot.plant) return;
  const species = SPECIES_BY_ID[plot.plant.speciesId];
  if (!species) return;
  const prog = growthProgress(species, plot.plant);
  const ripe = isRipe(species, plot.plant);

  // Ripeness bar on the front face of the soil.
  const barW = r.w - 4;
  rect(g, r.x + 2, r.y + PLOT_TOP + 2, barW, 2, 'rgba(20,12,8,0.6)');
  rect(g, r.x + 2, r.y + PLOT_TOP + 2, Math.max(1, Math.round(barW * prog)), 2, ripe ? '#ffe066' : '#8fe05a');

  // Water indicator: a small droplet at the top-left corner of the plot.
  const full = plot.plant.water > 0;
  const level = Math.round((plot.plant.water / 100) * 4);
  rect(g, r.x, r.y - 5, 3, 5, 'rgba(15,25,45,0.65)');
  if (level > 0) rect(g, r.x, r.y - level, 3, level, '#4cb8f0');
  if (!full) {
    const blink = Math.sin(t / 220) > 0;
    if (blink) rect(g, r.x, r.y - 1, 3, 1, '#ff5a4a');
  }

  if (selected) {
    const col = ripe ? '#ffe066' : '#ffffff';
    const x0 = r.x - 1;
    const y0 = r.y - 1;
    const x1 = r.x + r.w;
    const y1 = r.y + r.h;
    for (const [cx, cy, dx, dy] of [
      [x0, y0, 1, 1],
      [x1, y0, -1, 1],
      [x0, y1, 1, -1],
      [x1, y1, -1, -1],
    ]) {
      rect(g, cx, cy, dx * 4, dy, col);
      rect(g, cx, cy, dx, dy * 4, col);
    }
  }
}

// ---------------------------------------------------------------------------
// Weather, bugs and particles
// ---------------------------------------------------------------------------

function drawRain(g: G, t: number, heavy: boolean): void {
  const count = heavy ? 110 : 62;
  const len = heavy ? 5 : 3;
  g.fillStyle = heavy ? 'rgba(200,225,255,0.78)' : 'rgba(190,225,255,0.68)';
  for (let i = 0; i < count; i += 1) {
    const bx = roll(501, i, 1) * 220;
    const by = roll(501, i, 2) * 230;
    const speed = (heavy ? 200 : 130) + roll(501, i, 3) * 90;
    const y = (by + (t / 1000) * speed) % 230 - 15;
    const x = ((bx - (t / 1000) * speed * 0.3) % 210 + 210) % 210 - 15;
    for (let k = 0; k < len; k += 1) g.fillRect(Math.round(x - k * 0.4), Math.round(y + k), 1, 1);
  }
}

function drawMist(g: G, t: number): void {
  for (let i = 0; i < 6; i += 1) {
    const y = 96 + i * 11;
    const x = ((roll(601, i, 1) * 240 + (t / 1000) * (5 + i)) % 260) - 60;
    g.fillStyle = `rgba(235,242,255,${0.13 - i * 0.008})`;
    g.fillRect(Math.round(x), y, 80, 5);
    g.fillRect(Math.round(x) + 12, y - 2, 50, 2);
    g.fillRect(Math.round(x) + 20, y + 5, 40, 2);
  }
}

function drawSunRays(g: G, t: number, sunX: number, sunY: number): void {
  for (let i = 0; i < 5; i += 1) {
    const a = 0.06 + 0.03 * Math.sin(t / 900 + i);
    g.fillStyle = `rgba(255,240,170,${a.toFixed(3)})`;
    const len = 44 + i * 6;
    for (let k = 0; k < len; k += 1) {
      const rx = sunX + 5 + i * 5 + k * 1.3;
      const ry = sunY - 2 + k * 0.9;
      if (rx > -3 && rx < VIEW_W && ry > -3 && ry < VIEW_H) g.fillRect(Math.round(rx), Math.round(ry), 2, 2);
    }
  }
}

function drawStormFlash(g: G, t: number): void {
  const phase = t % 5600;
  const chance = roll(701, Math.floor(t / 5600), 1);
  if (chance > 0.45) return;
  if (phase < 90) {
    g.fillStyle = `rgba(235,240,255,${(0.34 * (1 - phase / 90)).toFixed(3)})`;
    g.fillRect(0, 0, VIEW_W, VIEW_H);
  }
  if (phase >= 60 && phase < 80) {
    g.fillStyle = `rgba(235,240,255,${(0.22 * (1 - (phase - 60) / 20)).toFixed(3)})`;
    g.fillRect(0, 0, VIEW_W, VIEW_H);
  }
}

function drawBeesAndBugs(g: G, t: number, hasBees: boolean, night: boolean): void {
  // Butterflies on kind days.
  if (!night) {
    for (let i = 0; i < 3; i += 1) {
      const bx = 40 + i * 48 + Math.sin(t / 1100 + i * 2.1) * 16;
      const by = 112 + Math.sin(t / 700 + i * 1.3) * 10 - i * 3;
      const wing = Math.sin(t / 90 + i) > 0 ? 1 : 0;
      const col = ['#ffe27a', '#ffb0d0', '#bfe6ff'][i];
      px(g, bx, by, '#3a2a2a');
      px(g, bx - 1, by - wing, col);
      px(g, bx + 1, by - wing, col);
    }
  }
  if (hasBees) {
    for (let i = 0; i < 5; i += 1) {
      const bx = 88 + Math.sin(t / 1500 + i * 1.9) * (34 + i * 4);
      const by = 118 + Math.sin(t / 900 + i * 2.7) * 14 - (i % 2) * 20;
      const wing = Math.sin(t / 70 + i) > 0 ? 1 : 0;
      rect(g, Math.round(bx), Math.round(by), 3, 2, '#f2c230');
      px(g, Math.round(bx) + 1, Math.round(by), '#3a2a1a');
      px(g, Math.round(bx), Math.round(by) - wing, 'rgba(235,245,255,0.85)');
    }
  }
  // Fireflies at night.
  if (night) {
    for (let i = 0; i < 7; i += 1) {
      const fx = 30 + roll(801, i, 1) * 120 + Math.sin(t / 1300 + i) * 6;
      const fy = 96 + roll(801, i, 2) * 46 + Math.cos(t / 1100 + i * 2) * 4;
      const a = 0.25 + 0.75 * Math.max(0, Math.sin(t / 380 + i * 1.7));
      g.fillStyle = `rgba(230,255,120,${(a * 0.35).toFixed(3)})`;
      g.fillRect(Math.round(fx) - 1, Math.round(fy) - 1, 3, 3);
      g.fillStyle = `rgba(245,255,170,${a.toFixed(3)})`;
      g.fillRect(Math.round(fx), Math.round(fy), 1, 1);
    }
  }
}

function drawSeasonPetals(g: G, t: number, season: Season, night: boolean): void {
  if (night) return;
  const cols: Record<Season, string[]> = {
    spring: ['#ffc2d6', '#ffe2ee', '#ff9ac0'],
    summer: ['#b8e86a', '#e8f7a0', '#8fd65a'],
    autumn: ['#e8a04a', '#d47a2e', '#f2c05a'],
    winter: ['#eef4ff', '#d8e4f6', '#ffffff'],
  };
  for (let i = 0; i < 7; i += 1) {
    const speed = 9 + i * 2.2;
    const x = ((roll(901, i, 1) * 230 + (t / 1000) * speed) % 230) - 20;
    const y = ((roll(901, i, 2) * 200 + (t / 1000) * (speed * 0.6)) % 210) - 10 + Math.sin(t / 600 + i) * 4;
    px(g, x, y, cols[season][i % 3]);
    if (season === 'winter' || season === 'spring') px(g, x + 1, y + 1, cols[season][(i + 1) % 3]);
  }
}

function applyWeatherTint(g: G, weather: WeatherKind): void {
  if (weather === 'rain') {
    g.fillStyle = 'rgba(18,34,66,0.20)';
    g.fillRect(0, 0, VIEW_W, VIEW_H);
  } else if (weather === 'storm') {
    g.fillStyle = 'rgba(14,22,52,0.36)';
    g.fillRect(0, 0, VIEW_W, VIEW_H);
  } else if (weather === 'sun') {
    g.fillStyle = 'rgba(255,224,130,0.08)';
    g.fillRect(0, 0, VIEW_W, VIEW_H);
  } else if (weather === 'mist') {
    g.fillStyle = 'rgba(226,236,250,0.10)';
    g.fillRect(0, 0, VIEW_W, VIEW_H);
  }
}

// ---------------------------------------------------------------------------
// Scene
// ---------------------------------------------------------------------------

export interface SceneOptions {
  selected: number | null;
}

/**
 * Draws the whole game world for the state at `now`. Pure with respect to the
 * state: it only reads. Animation comes from `now` (time) and `now` only.
 */
export function drawScene(g: G, state: GameState, now: number, opts: SceneOptions): void {
  const t = now;
  const weather = weatherNow(state.seed, now);
  const hour = hourOfDay(now);
  const sky = skyState(hour);
  const seasonKey: Season = seasonAt(now);
  const c = (hex: string): string => lit(sky.light, hex);
  const night = isNightAt(now);
  const lanterns = hasUpgrade(state, 'lanterns');
  const glow = weather === 'storm' || weather === 'rain' || night ? 1 : 0;

  g.imageSmoothingEnabled = false;
  drawSky(g, sky, t, weather, state.seed);
  if (weather === 'sun') {
    const sunP = (hour - 5) / 14;
    const sx = 16 + 148 * Math.max(0, Math.min(1, sunP));
    const sy = 88 - Math.sin(Math.PI * Math.max(0, Math.min(1, sunP))) * 62;
    drawSunRays(g, t, sx, sy);
  }
  drawMist(g, t);
  g.drawImage(islandLayer(sky.light), 0, 0);

  // Props behind the plots.
  drawHut(g, c, hour);
  if (hasUpgrade(state, 'pond')) drawPond(g, c, t);
  if (hasUpgrade(state, 'beehive')) drawBeehive(g, c);
  if (hasUpgrade(state, 'marketStall')) drawMarketStall(g, c);
  if (hasUpgrade(state, 'scarecrow')) drawScarecrow(g, c, t);

  // Plots and plants, back row first so front plants overlap the ones behind.
  const order: number[] = [];
  for (let row = 2; row >= 0; row -= 1) for (let col = 0; col < PLOT_COLS; col += 1) order.push(row * PLOT_COLS + col);
  for (const i of order) {
    const r = PLOT_RECTS[i];
    const plot = state.plots[i];
    if (!plot.unlocked) {
      drawLockedPlot(g, c, r, i);
      continue;
    }
    const wet = !!plot.plant && plot.plant.water > 0;
    drawPlotTile(g, c, r, wet);
  }
  for (const i of order) {
    const plot = state.plots[i];
    if (!plot.unlocked) continue;
    const r = PLOT_RECTS[i];
    drawPlant(g, c, i, { x: r.cx, y: r.y + 10 }, state, t);
  }
  for (const i of order) {
    const plot = state.plots[i];
    if (!plot.unlocked) continue;
    drawPlotOverlay(g, i, state, t, opts.selected === i);
  }

  if (hasUpgrade(state, 'greenhouse')) drawGreenhouseGlass(g, t);
  if (lanterns) {
    drawLanternPole(g, c, 8, 116, glow, t);
    drawLanternPole(g, c, 171, 114, glow, t);
  }
  drawBeesAndBugs(g, t, hasUpgrade(state, 'beehive'), night);
  drawSeasonPetals(g, t, seasonKey, night);

  // Weather on top of the world.
  if (weather === 'rain') drawRain(g, t, false);
  if (weather === 'storm') {
    drawRain(g, t, true);
    drawStormFlash(g, t);
  }
  applyWeatherTint(g, weather);

  // Soft night vignette.
  if (sky.nightAmount > 0.1) {
    g.fillStyle = `rgba(8,12,40,${(0.12 * sky.nightAmount).toFixed(3)})`;
    g.fillRect(0, 0, VIEW_W, VIEW_H);
  }
}

// Plant shapes: one pixel-art drawing routine for each plant family,
// chosen per species stage and ripeness.

import type { Species, SpeciesPalette } from '../rules/types';
import { disc, ellipse, px, rect, vline } from './pixels';
import type { G } from './pixels';

export interface PlantDraw {
  g: G;
  c: (hex: string) => string;
  x: number;
  y: number;
  s: number;
  last: number;
  ripe: boolean;
  pal: SpeciesPalette;
  t: number;
  species: Species;
}

function drawHerb(p: PlantDraw): void {
  const { g, c, x, y, s, last, ripe, pal } = p;
  if (s === 0) {
    vline(g, x, y - 1, y - 1, c(pal.stem));
    px(g, x - 1, y - 2, c(pal.leaf));
    px(g, x + 1, y - 2, c(pal.leaf));
    px(g, x, y - 3, c(pal.leaf2));
    return;
  }
  if (s === 1 || (s === last && !ripe && p.species.stages === 4 && s === 2)) {
    vline(g, x, y - 4, y - 1, c(pal.stem));
    px(g, x - 2, y - 3, c(pal.leaf));
    px(g, x - 3, y - 4, c(pal.leaf2));
    px(g, x + 2, y - 3, c(pal.leaf));
    px(g, x + 3, y - 4, c(pal.leaf2));
    px(g, x - 1, y - 5, c(pal.leaf2));
    px(g, x + 1, y - 5, c(pal.leaf2));
    return;
  }
  // Full bush.
  vline(g, x, y - 6, y - 1, c(pal.stem));
  ellipse(g, x, y - 7, 4.4, 3.2, c(pal.leaf2));
  ellipse(g, x - 0.5, y - 8, 3.4, 2.2, c(pal.leaf));
  px(g, x - 2, y - 9, c(pal.leaf));
  if (ripe) {
    ellipse(g, x - 2, y - 7, 1.2, 1.2, c(pal.fruit));
    ellipse(g, x + 2, y - 6, 1.2, 1.2, c(pal.fruit));
    px(g, x, y - 10, c(pal.fruit));
    px(g, x + 3, y - 8, c(pal.fruit2));
    px(g, x - 3, y - 5, c(pal.fruit2));
  }
}

function drawGrain(p: PlantDraw): void {
  const { g, c, x, y, s, ripe, pal } = p;
  const stalks = [0, -2, 2, -4, 4].slice(0, 1 + s);
  for (let i = 0; i < stalks.length; i += 1) {
    const dx = stalks[i];
    const h = 4 + s * 2 + (i % 2);
    const lean = dx === 0 ? 0 : Math.sign(dx);
    for (let k = 1; k <= h; k += 1) px(g, x + dx + (k > h - 2 ? lean : 0), y - k, c(k > h * 0.55 ? pal.stem : pal.leaf2));
    if (s >= 2) {
      const headX = x + dx + lean;
      rect(g, headX - 1, y - h - 2, 3, 3, c(ripe ? pal.fruit : pal.leaf2));
      px(g, headX, y - h - 3, c(ripe ? pal.fruit2 : pal.leaf));
    } else {
      px(g, x + dx + lean, y - h - 1, c(pal.leaf));
    }
  }
}

function drawRoot(p: PlantDraw): void {
  const { g, c, x, y, s, ripe, pal } = p;
  if (s === 0) {
    px(g, x, y - 1, c(pal.stem));
    px(g, x - 1, y - 2, c(pal.leaf));
    px(g, x + 1, y - 2, c(pal.leaf));
    return;
  }
  const h = 3 + s * 2;
  const dirs = [-2, -1, 0, 1, 2].slice(0, 2 + s);
  for (let i = 0; i < dirs.length; i += 1) {
    const dx = dirs[i];
    for (let k = 1; k <= h; k += 1) {
      const ox = Math.round(dx * (0.35 + (k / h) * 0.65));
      px(g, x + ox, y - k, c(k > h - 2 ? pal.leaf2 : dx % 2 === 0 ? pal.leaf : pal.leaf2));
    }
    px(g, x + dirs[i], y - h - 1, c(pal.leaf));
  }
  if (ripe) {
    rect(g, x - 1, y - 2, 3, 2, c(pal.fruit));
    px(g, x - 1, y - 2, c(pal.fruit2));
    px(g, x, y, c(pal.fruit));
  }
}

function drawFlower(p: PlantDraw): void {
  const { g, c, x, y, s, ripe, pal, species } = p;
  const big = species.id === 'sunflower';
  if (s === 0) {
    px(g, x, y - 1, c(pal.stem));
    px(g, x - 1, y - 2, c(pal.leaf));
    px(g, x + 1, y - 2, c(pal.leaf));
    return;
  }
  const h = big ? 3 + s * 3 : 3 + s * 2;
  vline(g, x, y - h, y - 1, c(pal.stem));
  px(g, x - 2, y - 2, c(pal.leaf));
  px(g, x - 3, y - 3, c(pal.leaf2));
  px(g, x + 2, y - 3, c(pal.leaf));
  px(g, x + 3, y - 4, c(pal.leaf2));
  if (s === 1 || (s === p.last && !ripe && !big)) {
    // Closed bud.
    disc(g, x, y - h - 2, 2, c(pal.leaf2));
    px(g, x, y - h - 4, c(pal.fruit));
    return;
  }
  if (big && s === 2 && !ripe) {
    // Small green bud.
    disc(g, x, y - h - 2, 2.2, c(pal.leaf2));
    px(g, x, y - h - 4, c(pal.leaf));
    return;
  }
  const r = big ? (s >= 3 ? 4 : 3) : 2.2;
  const cy = y - h - (big ? r : 2);
  // Petals around the centre.
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * Math.PI * 2;
    disc(g, x + Math.cos(a) * r, cy + Math.sin(a) * r * 0.9, big ? 1.9 : 1.4, c(pal.fruit));
  }
  if (!ripe && s === p.last) {
    // Last stage but still filling: petals exist, centre is still green.
    disc(g, x, cy, big ? 2.2 : 1.5, c(pal.leaf2));
  } else {
    disc(g, x, cy, big ? 2.2 : 1.4, c(pal.fruit2));
  }
  if (ripe && !big) px(g, x + r + 1, cy - r, c(pal.fruit));
}

function drawBush(p: PlantDraw): void {
  const { g, c, x, y, s, ripe, pal, species } = p;
  if (s === 0) {
    px(g, x, y - 1, c(pal.stem));
    px(g, x - 1, y - 2, c(pal.leaf));
    px(g, x + 1, y - 2, c(pal.leaf));
    px(g, x, y - 3, c(pal.leaf2));
    return;
  }
  const r = s === 1 ? 3 : s === 2 ? 4.5 : 5.5;
  vline(g, x, y - 3, y - 1, c(pal.stem));
  ellipse(g, x, y - 4, r + 0.6, r * 0.72, c(pal.leaf2));
  ellipse(g, x - 0.6, y - 5, r * 0.8, r * 0.5, c(pal.leaf));
  if (s >= 2) {
    px(g, x - r, y - 4, c(pal.leaf));
    px(g, x + r, y - 4, c(pal.leaf));
    px(g, x, y - 5 - Math.round(r * 0.72), c(pal.leaf));
  }
  if (s === p.last && ripe) {
    const berry = species.id === 'strawberry';
    const spots: [number, number][] = [
      [-2.4, -3.4],
      [2.2, -4.4],
      [0, -6],
      [-3.2, -5.2],
      [2.6, -2.2],
    ];
    const n = s >= 3 ? 5 : 3;
    for (let i = 0; i < n; i += 1) {
      const [fx, fy] = spots[i];
      if (berry) {
        rect(g, x + fx - 1, y + fy, 2, 3, c(pal.fruit));
        px(g, x + fx - 1, y + fy, c(pal.fruit2));
        px(g, x + fx, y + fy + 1, c(pal.fruit2));
      } else {
        ellipse(g, x + fx, y + fy, 1.5, 1.4, c(pal.fruit));
        px(g, x + fx - 1, y + fy - 1, c(pal.fruit2));
      }
    }
  } else if (s >= 3) {
    // Green unripe fruitlets.
    px(g, x - 2, y - 4, c(pal.leaf2));
    px(g, x + 2, y - 5, c(pal.leaf2));
  }
}

function drawMelon(p: PlantDraw): void {
  const { g, c, x, y, s, ripe, pal, species } = p;
  if (s === 0) {
    px(g, x, y - 1, c(pal.stem));
    px(g, x - 1, y - 2, c(pal.leaf));
    px(g, x + 1, y - 2, c(pal.leaf));
    return;
  }
  // Sprawling leaves.
  const spread = 3 + s;
  for (let i = -spread; i <= spread; i += 2) {
    px(g, x + i, y - 1, c(pal.stem));
    ellipse(g, x + i, y - 3 - (Math.abs(i) % 3), 2.2, 1.6, c(i % 4 === 0 ? pal.leaf : pal.leaf2));
  }
  if (s === 1) return;
  // A flower bud while growing.
  if (!ripe) {
    if (s === p.last) {
      ellipse(g, x + 3, y - 3, 2, 1.8, c(pal.leaf2));
      px(g, x + 2, y - 5, c(pal.fruit));
    } else {
      px(g, x, y - 5, c(pal.fruit));
      px(g, x - 1, y - 4, c(pal.leaf));
      px(g, x + 1, y - 4, c(pal.leaf));
    }
    return;
  }
  // Ripe fruit sitting on the soil.
  const pumpkin = species.id === 'pumpkin';
  ellipse(g, x + 2, y - 2.5, 4.2, 3.2, c(pal.fruit));
  ellipse(g, x - 1, y - 2.5, 1.6, 2.6, c(pal.fruit));
  if (pumpkin) {
    vline(g, x + 2, y - 5, y - 1, c(pal.fruit2));
    vline(g, x + 4, y - 5, y - 1, c(pal.fruit));
    px(g, x + 1, y - 6, c(pal.leaf2));
    px(g, x + 2, y - 6, c(pal.leaf2));
  } else {
    // Watermelon stripes.
    vline(g, x + 1, y - 5, y - 1, c(pal.fruit2));
    vline(g, x + 3, y - 5, y - 1, c(pal.fruit2));
    px(g, x - 1, y - 4, c(pal.fruit2));
  }
  px(g, x + 1, y - 6, c(pal.leaf2));
  px(g, x + 2, y - 6, c(pal.leaf2));
}

function drawMushroom(p: PlantDraw): void {
  const { g, c, x, y, s, ripe, pal } = p;
  if (s === 0) {
    rect(g, x, y - 2, 1, 2, c(pal.stem));
    px(g, x, y - 3, c(pal.fruit));
    return;
  }
  if (s === 1) {
    rect(g, x, y - 3, 2, 3, c(pal.stem));
    ellipse(g, x + 0.5, y - 4, 2.4, 1.6, c(pal.fruit));
    px(g, x, y - 5, c(pal.fruit2));
    return;
  }
  // Full mushroom.
  rect(g, x - 1, y - 5, 3, 5, c(pal.stem));
  px(g, x - 1, y - 4, c(pal.leaf2));
  ellipse(g, x, y - 6, 4.4, 2.6, c(ripe ? pal.fruit : pal.leaf2));
  ellipse(g, x - 0.5, y - 7, 3, 1.4, c(ripe ? pal.fruit : pal.leaf2));
  if (ripe) {
    px(g, x - 2, y - 7, c(pal.fruit2));
    px(g, x + 1, y - 8, c(pal.fruit2));
    px(g, x + 2, y - 6, c(pal.fruit2));
    px(g, x - 1, y - 6, c(pal.fruit2));
  }
}

function drawCactus(p: PlantDraw): void {
  const { g, c, x, y, s, ripe, pal } = p;
  const w = s >= 3 ? 4 : s >= 2 ? 3 : 2;
  const h = [2, 4, 7, 11][s] ?? 4;
  rect(g, x - Math.floor(w / 2), y - h, w, h, c(pal.leaf2));
  rect(g, x - Math.floor(w / 2), y - h, 1, h, c(pal.leaf));
  px(g, x - Math.floor(w / 2), y - h, c(pal.leaf));
  if (s >= 2) {
    // Left arm.
    rect(g, x - Math.floor(w / 2) - 2, y - Math.round(h * 0.62), 2, 1, c(pal.leaf2));
    rect(g, x - Math.floor(w / 2) - 2, y - Math.round(h * 0.62) - 3, 1, 4, c(pal.leaf2));
    px(g, x - Math.floor(w / 2) - 2, y - Math.round(h * 0.62) - 3, c(pal.leaf));
  }
  if (s >= 3) {
    // Right arm.
    rect(g, x + Math.ceil(w / 2), y - Math.round(h * 0.78), 2, 1, c(pal.leaf2));
    rect(g, x + Math.ceil(w / 2) + 1, y - Math.round(h * 0.78) - 3, 1, 4, c(pal.leaf2));
    // Spines.
    px(g, x - Math.floor(w / 2) - 1, y - 3, c(pal.leaf));
    px(g, x + Math.ceil(w / 2), y - 5, c(pal.leaf));
    px(g, x - Math.floor(w / 2) - 1, y - 8, c(pal.leaf));
  }
  if (s === p.last && ripe) {
    // Pink flower on top.
    rect(g, x - 1, y - h - 2, 2, 2, c(pal.fruit));
    px(g, x - 2, y - h - 1, c(pal.fruit));
    px(g, x + 1, y - h - 1, c(pal.fruit));
    px(g, x - 1, y - h - 3, c(pal.fruit2));
    px(g, x, y - h - 3, c(pal.fruit2));
  }
}

function drawFrond(g: G, c: (hex: string) => string, x0: number, y0: number, dir: number, len: number, lift: number, col: string): void {
  for (let i = 1; i <= len; i += 1) {
    const fx = x0 + dir * i;
    const fy = y0 - Math.round(Math.sin(Math.PI * (i / (len * 1.15)) * 0.9) * lift) + Math.round((i / len) * 1.5);
    px(g, fx, fy, c(col));
    if (i % 2 === 0) px(g, fx, fy + 1, c(col));
  }
}

function drawPalm(p: PlantDraw): void {
  const { g, c, x, y, s, ripe, pal } = p;
  if (s === 0) {
    vline(g, x, y - 3, y - 1, c(pal.stem));
    px(g, x - 1, y - 4, c(pal.leaf));
    px(g, x + 1, y - 4, c(pal.leaf));
    return;
  }
  const h = [0, 7, 12, 18][s] ?? 7;
  // Trunk with rings.
  for (let k = 0; k < h; k += 1) {
    const tx = x + (k > h * 0.5 && s >= 2 ? 1 : 0);
    px(g, tx, y - 1 - k, c(k % 3 === 0 ? pal.leaf2 : pal.stem));
    if (s >= 2) px(g, tx + 1, y - 1 - k, c(k % 3 === 0 ? pal.stem : pal.leaf2));
  }
  const top = y - h;
  const fw = [0, 4, 6, 8][s] ?? 4;
  drawFrond(g, c, x, top, -1, fw, 3, pal.leaf);
  drawFrond(g, c, x, top, 1, fw, 3, pal.leaf2);
  drawFrond(g, c, x, top, -1, Math.max(2, fw - 2), 5, pal.leaf2);
  drawFrond(g, c, x, top, 1, Math.max(2, fw - 2), 5, pal.leaf);
  px(g, x, top - 1, c(pal.leaf));
  if (s === p.last && ripe) {
    // Date clusters under the crown.
    px(g, x - 1, top + 2, c(pal.fruit));
    px(g, x - 2, top + 3, c(pal.fruit));
    px(g, x - 1, top + 4, c(pal.fruit2));
    px(g, x + 2, top + 2, c(pal.fruit));
    px(g, x + 3, top + 3, c(pal.fruit));
    px(g, x + 2, top + 4, c(pal.fruit2));
  }
}

function drawTree(p: PlantDraw): void {
  const { g, c, x, y, s, ripe, pal } = p;
  if (s === 0) {
    vline(g, x, y - 3, y - 1, c(pal.stem));
    px(g, x - 1, y - 3, c(pal.leaf));
    px(g, x + 1, y - 3, c(pal.leaf));
    px(g, x, y - 4, c(pal.leaf2));
    return;
  }
  const h = [0, 6, 10, 14][s] ?? 6;
  for (let k = 0; k < h; k += 1) {
    px(g, x, y - 1 - k, c(pal.stem));
    px(g, x + 1, y - 1 - k, c(pal.leaf2));
  }
  const cy = y - h - 2;
  const r = [0, 3, 5, 6.5][s] ?? 3;
  ellipse(g, x + 0.5, cy, r + 1, r * 0.85, c(pal.leaf2));
  ellipse(g, x - 0.5, cy - 1.4, r, r * 0.62, c(pal.leaf));
  ellipse(g, x + 2.4, cy + 1.2, r * 0.55, r * 0.45, c(pal.leaf));
  if (s === p.last && ripe) {
    const dots: [number, number][] = [
      [-3, -2],
      [2, -4],
      [4, 0],
      [-1, 1],
      [-4, 2],
      [1, -1],
      [3, -2],
    ];
    for (const [dx, dy] of dots) {
      px(g, x + dx, cy + dy, c(pal.fruit));
      px(g, x + dx + 1, cy + dy, c(pal.fruit2));
    }
  }
}

export const SHAPE_DRAW: Record<Species['shape'], (p: PlantDraw) => void> = {
  herb: drawHerb,
  grain: drawGrain,
  root: drawRoot,
  flower: drawFlower,
  bush: drawBush,
  melon: drawMelon,
  mushroom: drawMushroom,
  cactus: drawCactus,
  palm: drawPalm,
  tree: drawTree,
};

// ---------------------------------------------------------------------------
// Plots and plants

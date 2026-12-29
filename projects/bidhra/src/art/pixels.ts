// Small pixel drawing primitives and colour helpers shared by the art modules.

export type G = CanvasRenderingContext2D;

type RGB = [number, number, number];

export function hexToRgb(hex: string): RGB {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex(r: number, g: number, b: number): string {
  const to = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${to(r)}${to(g)}${to(b)}`;
}

export function mixColor(a: string, b: string, t: number): string {
  const [r1, g1, b1] = hexToRgb(a);
  const [r2, g2, b2] = hexToRgb(b);
  return rgbToHex(r1 + (r2 - r1) * t, g1 + (g2 - g1) * t, b1 + (b2 - b1) * t);
}

export interface Light {
  f: number;
  tint: string;
  amt: number;
  cache: Map<string, string>;
}

export function lit(light: Light, hex: string): string {
  const hit = light.cache.get(hex);
  if (hit) return hit;
  const [r, g, b] = hexToRgb(hex);
  const [tr, tg, tb] = hexToRgb(light.tint);
  const out = rgbToHex(
    (r + (tr - r) * light.amt) * light.f,
    (g + (tg - g) * light.amt) * light.f,
    (b + (tb - b) * light.amt) * light.f,
  );
  light.cache.set(hex, out);
  return out;
}

export function rgba(hex: string, a: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * Math.max(0, Math.min(1, t));
}



export function rect(g: G, x: number, y: number, w: number, h: number, color: string): void {
  g.fillStyle = color;
  g.fillRect(Math.round(x), Math.round(y), Math.max(0, Math.round(w)), Math.max(0, Math.round(h)));
}

export function px(g: G, x: number, y: number, color: string): void {
  rect(g, x, y, 1, 1, color);
}

export function ellipse(g: G, cx: number, cy: number, rx: number, ry: number, color: string): void {
  g.fillStyle = color;
  const x0 = Math.round(cx - rx);
  const x1 = Math.round(cx + rx);
  const y0 = Math.round(cy - ry);
  const y1 = Math.round(cy + ry);
  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      const dx = (x - cx) / (rx + 0.01);
      const dy = (y - cy) / (ry + 0.01);
      if (dx * dx + dy * dy <= 1) g.fillRect(x, y, 1, 1);
    }
  }
}

export function disc(g: G, cx: number, cy: number, r: number, color: string): void {
  ellipse(g, cx, cy, r, r, color);
}

export function hline(g: G, x0: number, x1: number, y: number, color: string): void {
  rect(g, Math.min(x0, x1), y, Math.abs(x1 - x0) + 1, 1, color);
}

export function vline(g: G, x: number, y0: number, y1: number, color: string): void {
  rect(g, x, Math.min(y0, y1), 1, Math.abs(y1 - y0) + 1, color);
}

/** Simple deterministic hash for decorative dots. */

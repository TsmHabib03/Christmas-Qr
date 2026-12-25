export interface Palette {
  name: string;
  tint: string;
  deep: string;
  swatch: string;
}

export const TREE_URL =
  'https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20261018_171945_1dc5b1e5-4084-4243-91fa-7685bc18c495.glb';

export const DEFAULT_URL = 'https://yoursite.com';

export const PLINTH = 7; // world size of the tiled plinth
export const TILE_H = 0.34; // tile thickness
export const QUIET = 2; // quiet-zone tiles around the QR
export const TREE_H = 7.2; // target tree height
export const ISO_POLAR_DEG = 57;
export const ISO_YAW = Math.PI * 0.75; // missing finder pattern hides behind the tree

export const PALETTES: Palette[] = [
  { name: 'Sakura', tint: '#f6a6bc', deep: '#b23e5e', swatch: '#f2a7bb' },
  { name: 'Lilac', tint: '#caa2f3', deep: '#6c40ae', swatch: '#a47ee0' },
  { name: 'Rose', tint: '#f2737f', deep: '#a82036', swatch: '#df3a4f' },
  { name: 'Amber', tint: '#f7bd5c', deep: '#94520a', swatch: '#efa834' },
  { name: 'Sky', tint: '#95cbf4', deep: '#1f5aa6', swatch: '#4d98e4' },
  { name: 'Snow', tint: '#fbf4f5', deep: '#664541', swatch: '#f5eef0' },
];

export function rand(a = 0, b = 1): number {
  return a + Math.random() * (b - a);
}

export function clamp01(x: number): number {
  return Math.min(1, Math.max(0, x));
}

export function smooth(x: number): number {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
}

export function easeInOut(x: number): number {
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export function easeOutBack(x: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

export function normalizeUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return DEFAULT_URL;
  return trimmed;
}

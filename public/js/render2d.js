// Draws a sprite's front or back art onto a canvas with the current colors.
import { resolveColor } from './core/palette.js';

export function partHexes(sprite, colors) {
  return sprite.parts.map((p) => resolveColor(colors?.[p.id] || p.color).hex);
}

/**
 * side: 'front' | 'back'. The back is drawn as authored (seen from behind).
 * opts: { scale, pad, highlight (part id), mirror, bg }
 */
export function drawSprite(canvas, sprite, colors, side = 'front', opts = {}) {
  const { scale = 4, pad = 0, highlight = null, mirror = false, bg = null } = opts;
  const rows = side === 'back' && sprite.back?.length ? sprite.back : sprite.front;
  const w = sprite.width, h = sprite.height;
  canvas.width = (w + pad * 2) * scale;
  canvas.height = (h + pad * 2) * scale;
  const g = canvas.getContext('2d');
  g.imageSmoothingEnabled = false;
  g.clearRect(0, 0, canvas.width, canvas.height);
  if (bg) { g.fillStyle = bg; g.fillRect(0, 0, canvas.width, canvas.height); }
  const keyIndex = new Map(sprite.parts.map((p, i) => [p.key, i]));
  const hexes = partHexes(sprite, colors);
  const hiIdx = highlight ? sprite.parts.findIndex((p) => p.id === highlight) : -1;
  for (let y = 0; y < h; y++) {
    const row = rows[y] || '';
    for (let x = 0; x < w; x++) {
      const idx = keyIndex.get(row[x]);
      if (idx === undefined) continue;
      const dx = mirror ? w - 1 - x : x;
      g.fillStyle = hexes[idx];
      if (hiIdx >= 0 && idx !== hiIdx) g.globalAlpha = 0.35;
      g.fillRect((dx + pad) * scale, (y + pad) * scale, scale, scale);
      g.globalAlpha = 1;
    }
  }
  return canvas;
}

export function spriteHeightPx(sprite) {
  let top = -1, bottom = -1;
  const rows = sprite.front;
  for (let y = 0; y < sprite.height; y++) {
    if (/[^. ]/.test(rows[y] || '')) { if (top < 0) top = y; bottom = y; }
  }
  return top < 0 ? 0 : bottom - top + 1;
}

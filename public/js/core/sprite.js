// Sprite data helpers: parse the front/back pixel grids into part-index maps,
// fix pixel connectivity so everything prints as one solid piece, and compute
// how far each pixel is lifted off the core.

export const EMPTY = -1;

export function partIndexMap(sprite) {
  const byKey = new Map();
  sprite.parts.forEach((p, i) => byKey.set(p.key, i));
  return byKey;
}

export function outlineIndex(sprite) {
  const i = sprite.parts.findIndex((p) => p.id === 'outline');
  return i < 0 ? 0 : i;
}

// Returns { w, h, front: Int16Array, back: Int16Array } where back is already
// mirrored into front-view coordinates (back art is authored as seen from behind).
export function parseGrids(sprite, { mirror = false } = {}) {
  const w = sprite.width;
  const h = sprite.height;
  const byKey = partIndexMap(sprite);
  const read = (rows, flip) => {
    const out = new Int16Array(w * h).fill(EMPTY);
    for (let y = 0; y < h; y++) {
      const row = rows?.[y] || '';
      for (let x = 0; x < w; x++) {
        const ch = row[x];
        if (ch === undefined || ch === '.' || ch === ' ') continue;
        const idx = byKey.get(ch);
        if (idx === undefined) continue;
        out[y * w + (flip ? w - 1 - x : x)] = idx;
      }
    }
    return out;
  };
  let front = read(sprite.front, false);
  let back = read(sprite.back && sprite.back.length ? sprite.back : sprite.front, !!(sprite.back && sprite.back.length));
  if (mirror) {
    const flipH = (g) => {
      const o = new Int16Array(w * h);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) o[y * w + x] = g[y * w + (w - 1 - x)];
      return o;
    };
    front = flipH(front);
    back = flipH(back);
  }
  return { w, h, front, back };
}

const LIFT_KEYS = '0123456789';
function readLiftGrid(rows, w, h, flip) {
  if (!rows || !rows.length) return null;
  const out = new Int8Array(w * h).fill(-1);
  for (let y = 0; y < h; y++) {
    const row = rows[y] || '';
    for (let x = 0; x < w; x++) {
      const v = LIFT_KEYS.indexOf(row[x]);
      if (v >= 0) out[y * w + (flip ? w - 1 - x : x)] = v;
    }
  }
  return out;
}

// Make the silhouette 4-connected: pixels touching only at a corner would print
// as a fragile hinge (and make non-manifold geometry). Fill the lower of the two
// empty cells with outline so the joint is supported from below.
export function fixConnectivity(grids, outlineIdx) {
  const { w, h, front, back } = grids;
  const filled = (x, y) => x >= 0 && y >= 0 && x < w && y < h && (front[y * w + x] !== EMPTY || back[y * w + x] !== EMPTY);
  const fill = (x, y) => {
    const i = y * w + x;
    if (front[i] === EMPTY) front[i] = outlineIdx;
    if (back[i] === EMPTY) back[i] = outlineIdx;
  };
  let added = 0;
  for (let pass = 0; pass < 4; pass++) {
    let changed = false;
    for (let y = 0; y < h - 1; y++) {
      for (let x = 0; x < w - 1; x++) {
        const a = filled(x, y), b = filled(x + 1, y), c = filled(x, y + 1), d = filled(x + 1, y + 1);
        if (a && d && !b && !c) { fill(x, y + 1); changed = true; added++; }
        else if (b && c && !a && !d) { fill(x + 1, y + 1); changed = true; added++; }
      }
    }
    // Also fill sprite-side mismatches: a pixel present on one side only gets outline on the other.
    for (let i = 0; i < w * h; i++) {
      if (front[i] === EMPTY && back[i] !== EMPTY) front[i] = outlineIdx;
      if (back[i] === EMPTY && front[i] !== EMPTY) back[i] = outlineIdx;
    }
    if (!changed) break;
  }
  return added;
}

// Printable silhouette: when the mini prints standing up, every pixel needs
// something under it (straight below or at 45°), otherwise it starts in mid
// air. Hanging hands, sword guards, hat brims... get a 45° staircase of
// outline pixels down to the nearest solid part - the same dark "web" that
// pixel minis use between arms and body.
export function fillSupports(grids, outlineIdx) {
  const { w, h, front, back } = grids;
  const filled = (x, y) => x >= 0 && x < w && y >= 0 && y < h && front[y * w + x] !== EMPTY;
  const set = (x, y) => {
    if (x < 0 || x >= w || y < 0 || y >= h || filled(x, y)) return 0;
    front[y * w + x] = outlineIdx;
    back[y * w + x] = outlineIdx;
    return 1;
  };
  let bottom = -1;
  for (let y = h - 1; y >= 0 && bottom < 0; y--) for (let x = 0; x < w; x++) if (filled(x, y)) { bottom = y; break; }
  let cx = 0, n = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (filled(x, y)) { cx += x; n++; }
  cx = n ? cx / n : w / 2;
  let added = 0;
  for (let y = 0; y < bottom; y++) {
    for (let x = 0; x < w; x++) {
      if (!filled(x, y) || filled(x, y + 1) || filled(x - 1, y + 1) || filled(x + 1, y + 1)) continue;
      // Head toward the nearest solid pixel in the row below (or the figure's centre).
      let dir = 0;
      for (let d = 2; d < w && !dir; d++) {
        const l = filled(x - d, y + 1), r = filled(x + d, y + 1);
        if (l && r) dir = x < cx ? 1 : -1;
        else if (l) dir = -1;
        else if (r) dir = 1;
      }
      if (!dir) dir = x < cx ? 1 : -1;
      added += set(x + dir, y) + set(x + dir, y + 1);
    }
  }
  return added;
}

// Per-pixel lift (extra layers forward) for one side. Parts carry a lift value;
// outline pixels take the max lift of their 8 neighbours so a raised shield
// keeps its rim. An explicit lift grid in the sprite overrides everything.
export function computeLift(sprite, grid, w, h, side, outlineIdx, explicit) {
  const key = side === 'front' ? 'liftFront' : 'liftBack';
  const partLift = sprite.parts.map((p) => Math.max(0, Math.min(6, p[key] | 0)));
  const lift = new Int8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const p = grid[i];
    if (p !== EMPTY && p !== outlineIdx) lift[i] = partLift[p];
  }
  const out = lift.slice();
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (grid[i] !== outlineIdx) continue;
      let m = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const j = ny * w + nx;
          if (grid[j] !== EMPTY && grid[j] !== outlineIdx) m = Math.max(m, lift[j]);
        }
      }
      out[i] = m;
    }
  }
  if (explicit) for (let i = 0; i < w * h; i++) if (explicit[i] >= 0) out[i] = explicit[i];
  return out;
}

export function liftGrids(sprite, grids, outlineIdx, mirror) {
  const { w, h } = grids;
  const flipBack = !!(sprite.back && sprite.back.length);
  let ef = readLiftGrid(sprite.frontLift, w, h, false);
  let eb = readLiftGrid(sprite.backLift, w, h, flipBack);
  if (mirror) {
    const flipH = (g) => {
      if (!g) return g;
      const o = new Int8Array(w * h);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) o[y * w + x] = g[y * w + (w - 1 - x)];
      return o;
    };
    ef = flipH(ef);
    eb = flipH(eb);
  }
  return {
    front: computeLift(sprite, grids.front, w, h, 'front', outlineIdx, ef),
    back: computeLift(sprite, grids.back, w, h, 'back', outlineIdx, eb),
  };
}

// Printability: pixels with nothing under them (straight or 45° diagonal) are
// horizontal overhangs when the mini is printed standing up.
export function findOverhangs(grids) {
  const { w, h, front, back } = grids;
  const filled = (x, y) => x >= 0 && x < w && y >= 0 && y < h && (front[y * w + x] !== EMPTY || back[y * w + x] !== EMPTY);
  let bottom = -1;
  for (let y = h - 1; y >= 0 && bottom < 0; y--) for (let x = 0; x < w; x++) if (filled(x, y)) { bottom = y; break; }
  const bad = [];
  for (let y = 0; y < bottom; y++) {
    for (let x = 0; x < w; x++) {
      if (!filled(x, y)) continue;
      if (filled(x, y + 1) || filled(x - 1, y + 1) || filled(x + 1, y + 1)) continue;
      bad.push([x, y]);
    }
  }
  return bad;
}

export function spriteBounds(grids) {
  const { w, h, front, back } = grids;
  let minX = w, maxX = -1, minY = h, maxY = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (front[i] === EMPTY && back[i] === EMPTY) continue;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return { minX, maxX, minY, maxY, empty: maxX < 0 };
}

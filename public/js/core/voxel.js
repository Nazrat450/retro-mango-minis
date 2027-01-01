// Turns a sprite (front + back art) into a voxel figure:
//   back relief | core slab (outline color) | front relief
// Colored pixels stand proud of the core by `reliefVoxels`; outline pixels are
// recessed (or flush). Parts with a lift value step further forward (a shield
// held out in front, a cloak hanging off the back).
import { EMPTY, parseGrids, outlineIndex, fixConnectivity, fillSupports, liftGrids, findOverhangs, spriteBounds } from './sprite.js';
import { pixelMmFor } from './sizes.js';

export const DEFAULT_BUILD = {
  size: 'medium',
  scalePct: 100,
  mirror: false,
  coreVoxels: 4, // core slab thickness in voxels
  reliefVoxels: 1, // how far colored pixels stand out on the front
  backReliefVoxels: 0, // 0 = flat, flush-painted back (prints cleanest)
  outlineMode: 'recessed', // 'recessed' | 'flush'
  lifts: true, // honour per-part lifts on the front (shields step forward)
  backLifts: false, // per-part lifts on the back (capes) - off keeps the back flat
  colorDepth: 1, // voxels of color behind each surface pixel
  depthRatio: 1, // voxel depth relative to pixel width
  autoSupport: true, // fill overhangs with outline so it prints standing without supports
  tab: true, // peg under the feet when printing the stand separately
  tabMm: 2.4, // peg depth: 3 px rows into the stand's slot
};

export function buildVoxels(sprite, opts = {}) {
  const o = { ...DEFAULT_BUILD, ...opts };
  const grids = parseGrids(sprite, { mirror: o.mirror });
  const outline = outlineIndex(sprite);
  let patched = fixConnectivity(grids, outline);
  if (o.autoSupport) {
    for (let pass = 0; pass < 4; pass++) {
      const n = fillSupports(grids, outline) + fixConnectivity(grids, outline);
      patched += n;
      if (!n) break;
    }
  }
  const lifts = liftGrids(sprite, grids, outline, o.mirror);
  if (!o.lifts) lifts.front.fill(0);
  if (!o.backLifts) lifts.back.fill(0);
  const { w, h, front, back } = grids;
  const bounds = spriteBounds(grids);
  if (bounds.empty) return null;

  const relief = Math.max(0, o.reliefVoxels | 0);
  const T = Math.max(1, o.coreVoxels | 0);
  const backRelief = Math.max(0, o.backReliefVoxels | 0);
  const reliefOf = (p) => (p === outline ? (o.outlineMode === 'flush' ? relief : 0) : relief);
  const backReliefOf = (p) => (p === outline ? (o.outlineMode === 'flush' ? backRelief : 0) : backRelief);

  // Extension lengths per pixel.
  const extF = new Int8Array(w * h);
  const extB = new Int8Array(w * h);
  let EF = 0, EB = 0;
  for (let i = 0; i < w * h; i++) {
    if (front[i] === EMPTY) continue;
    extF[i] = reliefOf(front[i]) + lifts.front[i];
    extB[i] = backReliefOf(back[i]) + lifts.back[i];
    EF = Math.max(EF, extF[i]);
    EB = Math.max(EB, extB[i]);
  }

  // decorations pass the figure's pixel size so both share one pixel grid
  const pixelMm = o.pixelMm || pixelMmFor(o.size, sprite.size || 'medium', o.scalePct);
  const depthMm = pixelMm * o.depthRatio;
  const tabRows = o.tab ? Math.max(2, Math.round(o.tabMm / pixelMm)) : 0;

  // Grid: X = sprite column, Y = up (tab rows first, then sprite rows bottom->top), Z = back->front.
  const nx = w;
  const spriteRows = bounds.maxY - bounds.minY + 1;
  const ny = spriteRows + tabRows;
  const nz = EB + T + EF;
  const cells = new Uint8Array(nx * ny * nz); // part index + 1, 0 = empty
  const at = (x, y, z) => (y * nz + z) * nx + x;
  const coreLo = EB, coreHi = EB + T; // [coreLo, coreHi)
  const cd = Math.max(1, o.colorDepth | 0);

  for (let row = bounds.minY; row <= bounds.maxY; row++) {
    const gy = tabRows + (bounds.maxY - row);
    for (let x = 0; x < w; x++) {
      const i = row * w + x;
      const pf = front[i];
      if (pf === EMPTY) continue;
      const pb = back[i];
      const zLo = coreLo - extB[i];
      const zHi = coreHi + extF[i]; // exclusive
      const half = (zHi - zLo) >> 1;
      for (let z = zLo; z < zHi; z++) {
        let part = outline;
        if (pf !== outline && z >= zHi - Math.min(cd, half)) part = pf;
        else if (pb !== outline && z < zLo + Math.min(cd, half)) part = pb;
        cells[at(x, gy, z)] = part + 1;
      }
    }
  }

  // Tab: solid core-depth peg under the bottom two rows' footprint.
  let tab = null;
  if (tabRows) {
    let tMin = w, tMax = -1;
    for (let row = bounds.maxY; row >= Math.max(bounds.minY, bounds.maxY - 1); row--) {
      for (let x = 0; x < w; x++) if (front[row * w + x] !== EMPTY) { tMin = Math.min(tMin, x); tMax = Math.max(tMax, x); }
    }
    // Stay inside the stand (staffs and spears often touch the floor) ...
    const halfPx = Math.floor((o.tabMaxHalfMm || 9.6) / pixelMm);
    tMin = Math.max(tMin, Math.floor(w / 2) - halfPx);
    tMax = Math.min(tMax, Math.ceil(w / 2) + halfPx - 1);
    // ... and keep it at least 4 px wide under the feet.
    while (tMax - tMin + 1 < 4) { if (tMin > 0) tMin--; if (tMax - tMin + 1 < 4 && tMax < w - 1) tMax++; }
    for (let gy = 0; gy < tabRows; gy++)
      for (let x = tMin; x <= tMax; x++)
        for (let z = coreLo; z < coreHi; z++) cells[at(x, gy, z)] = outline + 1;
    tab = { x0: tMin, x1: tMax + 1, z0: coreLo, z1: coreHi, rows: tabRows };
  }

  // World transform (mm, printer coords: X right, Y back, Z up). Canvas centre
  // on X=0, core centre on Y=0, sprite feet on Z=0 (tab hangs below).
  const originX = -(w / 2) * pixelMm;
  const coreCenter = (coreLo + coreHi) / 2;
  const toWorld = (gx, gy, gz) => [originX + gx * pixelMm, -(gz - coreCenter) * depthMm, (gy - tabRows) * pixelMm];

  // Which parts are actually used (for UI / export).
  const used = new Set();
  for (let i = 0; i < cells.length; i++) if (cells[i]) used.add(cells[i] - 1);

  return {
    sprite, opts: o, nx, ny, nz, cells, at, toWorld,
    pixelMm, depthMm, tab, tabRows, outline, used,
    patchedPixels: patched,
    overhangs: findOverhangs(grids),
    grids, lifts,
    dims: {
      widthMm: (bounds.maxX - bounds.minX + 1) * pixelMm,
      heightMm: spriteRows * pixelMm,
      depthMm: nz * depthMm,
      minXmm: originX + bounds.minX * pixelMm,
      maxXmm: originX + (bounds.maxX + 1) * pixelMm,
      frontMm: -(nz - coreCenter) * depthMm,
      backMm: coreCenter * depthMm,
      coreFrontMm: -(coreHi - coreCenter) * depthMm,
      coreBackMm: -(coreLo - coreCenter) * depthMm,
      tabX0: tab ? originX + tab.x0 * pixelMm : 0,
      tabX1: tab ? originX + tab.x1 * pixelMm : 0,
      tabHeightMm: tabRows * pixelMm,
    },
  };
}

// Round stand builder. The base is a stack of prisms (tiers) with optional
// holes (a magnet pocket from below, a slot for the figure's tab from above),
// emitted as one welded, watertight mesh.
import { ShapeUtils, Vector2 } from '../../vendor/three.module.js';

const signedArea = (pts) => {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
};
const ccw = (pts) => (signedArea(pts) < 0 ? pts.slice().reverse() : pts);

export function circlePoly(d, segments = 128, cx = 0, cy = 0) {
  const r = d / 2;
  const pts = [];
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return pts;
}

// Pixel-stepped circle on a `step` grid (the chunky 8-bit look).
// `erode` shrinks the pixel set by whole pixels (8-neighbour erosion), so an
// eroded tier never shares an edge or corner with the tier below it.
export function pixelCirclePoly(d, step, erode = 0) {
  const n = Math.max(2, Math.round(d / step));
  const half = (n * step) / 2;
  const r2 = (n / 2) * (n / 2);
  let counts = [];
  for (let j = 0; j < n; j++) {
    const cy = j + 0.5 - n / 2;
    let count = 0;
    for (let i = 0; i < n / 2; i++) {
      const cx = i + 0.5;
      if (cx * cx + cy * cy <= r2 + 0.25) count = i + 1;
    }
    counts.push(count);
  }
  for (let e = 0; e < erode; e++) {
    counts = counts.map((c, j) => Math.max(0, Math.min(c, counts[j - 1] ?? 0, counts[j + 1] ?? 0) - 1));
  }
  const rows = [];
  counts.forEach((count, j) => {
    if (count > 0) rows.push({ y0: -half + j * step, y1: -half + (j + 1) * step, hw: count * step });
  });
  const pts = [];
  for (const r of rows) { pts.push([r.hw, r.y0]); pts.push([r.hw, r.y1]); }
  for (let k = rows.length - 1; k >= 0; k--) { const r = rows[k]; pts.push([-r.hw, r.y1]); pts.push([-r.hw, r.y0]); }
  return simplify(pts);
}

export function rectPoly(x0, y0, x1, y1) {
  return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
}

function simplify(pts) {
  const out = [];
  for (const p of pts) {
    const last = out[out.length - 1];
    if (last && Math.abs(last[0] - p[0]) < 1e-9 && Math.abs(last[1] - p[1]) < 1e-9) continue;
    out.push(p);
  }
  if (out.length > 1) {
    const a = out[0], b = out[out.length - 1];
    if (Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9) out.pop();
  }
  // drop collinear points
  let changed = true;
  let res = out;
  while (changed) {
    changed = false;
    const next = [];
    for (let i = 0; i < res.length; i++) {
      const p = res[(i - 1 + res.length) % res.length], c = res[i], n = res[(i + 1) % res.length];
      const cross = (c[0] - p[0]) * (n[1] - c[1]) - (c[1] - p[1]) * (n[0] - c[0]);
      if (Math.abs(cross) < 1e-12) { changed = true; continue; }
      next.push(c);
    }
    res = next;
  }
  return res;
}

/**
 * tiers: [{ poly, z0, z1 }] bottom->top, each poly inside the one below.
 * holes: [{ poly, z0, z1 }] fully inside every tier they cut through.
 */
export function prismStack(tiers, holes = []) {
  tiers = tiers.map((t) => ({ ...t, poly: ccw(t.poly) }));
  holes = holes.map((h) => ({ ...h, poly: ccw(h.poly) }));
  const levels = [...new Set([...tiers.flatMap((t) => [t.z0, t.z1]), ...holes.flatMap((h) => [h.z0, h.z1])].map((z) => +z.toFixed(6)))].sort((a, b) => a - b);
  const pos = [];
  const idx = [];
  const vmap = new Map();
  const v = (x, y, z) => {
    const key = `${x.toFixed(5)},${y.toFixed(5)},${z.toFixed(5)}`;
    let i = vmap.get(key);
    if (i === undefined) { i = pos.length / 3; pos.push(x, y, z); vmap.set(key, i); }
    return i;
  };
  const tierAt = (z0, z1) => tiers.find((t) => t.z0 <= z0 + 1e-9 && t.z1 >= z1 - 1e-9);
  const holesAt = (z0, z1) => holes.filter((h) => h.z0 <= z0 + 1e-9 && h.z1 >= z1 - 1e-9);

  const wall = (poly, z0, z1, inward) => {
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      const a0 = v(a[0], a[1], z0), b0 = v(b[0], b[1], z0), b1 = v(b[0], b[1], z1), a1 = v(a[0], a[1], z1);
      if (!inward) idx.push(a0, b0, b1, a0, b1, a1);
      else idx.push(a0, b1, b0, a0, a1, b1);
    }
  };
  const cap = (outer, inner, z, up) => {
    const contour = outer.map((p) => new Vector2(p[0], p[1]));
    const holePts = inner.map((h) => h.map((p) => new Vector2(p[0], p[1])));
    const all = [...outer, ...inner.flat()];
    const tris = ShapeUtils.triangulateShape(contour, holePts);
    for (const [a, b, c] of tris) {
      const pa = all[a], pb = all[b], pc = all[c];
      const nz = (pb[0] - pa[0]) * (pc[1] - pa[1]) - (pb[1] - pa[1]) * (pc[0] - pa[0]);
      const ia = v(pa[0], pa[1], z), ib = v(pb[0], pb[1], z), ic = v(pc[0], pc[1], z);
      if ((nz > 0) === up) idx.push(ia, ib, ic);
      else idx.push(ia, ic, ib);
    }
  };

  for (let k = 0; k < levels.length; k++) {
    const z = levels[k];
    const below = k > 0 ? { tier: tierAt(levels[k - 1], z), holes: holesAt(levels[k - 1], z) } : null;
    const above = k < levels.length - 1 ? { tier: tierAt(z, levels[k + 1]), holes: holesAt(z, levels[k + 1]) } : null;
    if (!below && above) cap(above.tier.poly, above.holes.map((h) => h.poly), z, false);
    else if (below && !above) cap(below.tier.poly, below.holes.map((h) => h.poly), z, true);
    else if (below && above) {
      if (below.tier !== above.tier) cap(below.tier.poly, [above.tier.poly], z, true);
      for (const h of below.holes) if (!above.holes.includes(h)) cap(h.poly, [], z, false); // pocket ceiling
      for (const h of above.holes) if (!below.holes.includes(h)) cap(h.poly, [], z, true); // slot floor
    }
    if (above) {
      wall(above.tier.poly, z, levels[k + 1], false);
      for (const h of above.holes) wall(h.poly, z, levels[k + 1], true);
    }
  }
  return { positions: new Float32Array(pos), indices: new Uint32Array(idx), triCount: idx.length / 3 };
}

export const DEFAULT_BASE = {
  style: 'stepped', // 'stepped' | 'smooth' | 'none'
  heightMm: null, // null = size default
  magnet: false,
  magnetMode: 'sealed', // 'sealed' = closed pocket, pause the print and drop the magnet in | 'open' = glue in from below
  magnetDiameter: 8.3, // 8 x 3 mm disc magnets + 0.15 mm per side
  magnetDepth: 3.2, // 3 mm magnet + 0.2 mm so the roof clears it
  magnetFloor: 0.4, // sealed: solid layers under the magnet
  magnetRoof: 0.8, // sealed: solid layers printed over the magnet
  layerMm: 0.2, // pocket heights snap to this so the pause lands exactly on a layer
  clearance: 0.1, // per side, for the peg slot: snug press fit, still removable
};

const snapUp = (z, step) => Math.ceil(z / step - 1e-6) * step;

/**
 * Build the stand.
 * @param diameterMm base diameter
 * @param heightMm   total base height
 * @param o          DEFAULT_BASE options
 * @param slot       null, or { x0, x1, y0, y1, depth } (a peg footprint, before clearance), or a list of
 *                   them: the figure's slot plus one per base decoration
 * Returns the mesh plus heightMm and, for a sealed magnet, pauseZ: the print_z of the
 * first layer that covers the pocket (pause before it, drop the magnet in, resume).
 */
export function buildBase(diameterMm, heightMm, o = DEFAULT_BASE, slot = null) {
  const step = 0.8;
  const L = o.layerMm || 0.2;
  let h = heightMm;
  const slots = (Array.isArray(slot) ? slot : [slot]).filter(Boolean);
  const slotDepth = slots.length ? snapUp(Math.max(...slots.map((s) => s.depth)) + 0.2, L) : 0;
  const sealed = o.magnet && o.magnetMode !== 'open';
  const magDepth = o.magnet ? snapUp(o.magnetDepth, L) : 0;
  const floor = sealed ? snapUp(o.magnetFloor ?? 0.4, L) : 0;
  const pocketTop = floor + magDepth;
  const roof = sealed ? snapUp(o.magnetRoof ?? 0.8, L) : 0.8;
  // Peg slot sits above the pocket, separated by the roof (or 0.8 mm of floor without a magnet).
  h = Math.max(h, (o.magnet ? pocketTop + roof : 0.8) + slotDepth);
  h = snapUp(h, L);

  const lower = snapUp(h / 2, L);
  let tiers;
  if (o.style === 'smooth') {
    tiers = [
      { poly: circlePoly(diameterMm, 128), z0: 0, z1: lower },
      { poly: circlePoly(diameterMm - 1.2, 128), z0: lower, z1: h },
    ];
  } else {
    tiers = [
      { poly: pixelCirclePoly(diameterMm, step), z0: 0, z1: lower },
      { poly: pixelCirclePoly(diameterMm, step, 1), z0: lower, z1: h },
    ];
  }
  const holes = [];
  if (o.magnet) holes.push({ poly: circlePoly(o.magnetDiameter, 48), z0: floor, z1: pocketTop });
  const c = o.clearance;
  // Slots in a row share edge lines, and the cap triangulation fills the strip between collinear hole
  // edges with zero-area triangles (an open mesh). A few microns per slot breaks the tie; the fit is
  // set by the 0.1 mm clearance, so this is invisible.
  slots.forEach((s, k) => {
    const e = k * 0.003;
    // a turned decoration peg arrives as a polygon that already includes the clearance
    const poly = s.poly ? s.poly.map(([x, y]) => [x + e, y + e]) : rectPoly(s.x0 - c + e, s.y0 - c + e, s.x1 + c + e, s.y1 + c + e);
    holes.push({ poly, z0: h - slotDepth, z1: h });
  });
  const mesh = prismStack(tiers, holes);
  mesh.heightMm = h;
  mesh.pauseZ = sealed ? +(pocketTop + L).toFixed(3) : null;
  mesh.magnetTopZ = o.magnet ? +pocketTop.toFixed(3) : null;
  return mesh;
}

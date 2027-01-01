// "My spools": the 4 filaments loaded in the printer.
// - matchPlan: can this mini print with those spools? Every colour it uses must be close to one of them
//   (shades of orange all count as the loaded orange). Returns a slot plan on the spools, or null.
// - previewPlan: recolour any mini with the spools, keeping its light/dark structure (darkest part on the
//   darkest spool, and so on), so a whole library can be judged in one set of colours.
import { resolveColor, hexToRgb } from './core/palette.js';
import { slotPlan, BASE_KEY } from './core/mini.js';

const labCache = new Map();
export function lab(hex) {
  if (labCache.has(hex)) return labCache.get(hex);
  const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const [r, g, b] = hexToRgb(hex).map(lin);
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const X = f((r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047);
  const Y = f(r * 0.2126 + g * 0.7152 + b * 0.0722);
  const Z = f((r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883);
  const out = [116 * Y - 16, 500 * (X - Y), 200 * (Y - Z)];
  labCache.set(hex, out);
  return out;
}
export const deltaE = (a, b) => { const p = lab(a), q = lab(b); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };

// how far apart two colours may be and still count as "the same spool"
export const TOLERANCES = [
  { id: 'tight', label: 'Tight', de: 14, hint: 'near-exact colours only' },
  { id: 'normal', label: 'Normal', de: 24, hint: 'shades of a colour count as that colour' },
  { id: 'loose', label: 'Loose', de: 30, hint: 'anything in the same colour family' },
];

const hexOf = (ref) => resolveColor(ref).hex;

// slots a theme actually prints with (a plan can carry unused slots)
function usedSlots(plan) {
  return [...new Set(Object.values(plan.assign))].filter((i) => plan.slots[i]);
}

function planOnSpools(plan, spools, map) {
  const assign = {};
  for (const [k, i] of Object.entries(plan.assign)) assign[k] = map[i] ?? 0;
  return { slots: spools.slice(), assign };
}

/** Does the mini already come in the loaded colours? Each of its own colours (first theme) must sit
 *  within `maxDe` of a different spool, so no two of its colours share one. Returns its own colours
 *  moved onto the slots holding the matching spools (it is not recoloured), or null. */
export function matchPlan(sprite, spools, maxDe) {
  const sp = spools.map(hexOf);
  const themeId = sprite.themes?.[0]?.id ?? null;
  const plan = slotPlan(sprite, 4, themeId);
  const used = usedSlots(plan);
  if (used.length > sp.length) return null;
  const d = used.map((i) => sp.map((s) => deltaE(hexOf(plan.slots[i]), s)));
  let best = null;
  for (const perm of arrangements(sp.length, used.length)) {
    let worst = 0, sum = 0;
    perm.forEach((j, n) => { worst = Math.max(worst, d[n][j]); sum += d[n][j]; });
    if (worst <= maxDe && (!best || worst < best.worst || (worst === best.worst && sum < best.sum))) best = { worst, sum, perm };
  }
  if (!best) return null;
  // a slot the mini doesn't use keeps the spool that is loaded there
  const slots = spools.slice();
  const map = {};
  used.forEach((i, n) => { slots[best.perm[n]] = plan.slots[i]; map[i] = best.perm[n]; });
  const assign = {};
  for (const [k, i] of Object.entries(plan.assign)) assign[k] = map[i] ?? 0;
  return { worst: best.worst, themeId, plan: { slots, assign } };
}

// permutations of k items out of n
function* arrangements(n, k, used = [], out = []) {
  if (out.length === k) { yield out.slice(); return; }
  for (let i = 0; i < n; i++) {
    if (used[i]) continue;
    used[i] = true; out.push(i);
    yield* arrangements(n, k, used, out);
    used[i] = false; out.pop();
  }
}

/** Every way to put the mini's colours onto the spools (each colour on its own spool), best fit first:
 *  lightness order matters most, then hue. The first one is the preview; the rest are what the
 *  rearrange button cycles through. */
export function spoolArrangements(sprite, spools, themeId = null) {
  const plan = slotPlan(sprite, 4, themeId ?? sprite.themes?.[0]?.id ?? null);
  const used = usedSlots(plan);
  const sp = spools.map((r) => lab(hexOf(r)));
  const src = used.map((i) => lab(hexOf(plan.slots[i])));
  const cost = (a, b) => 2.2 * Math.abs(a[0] - b[0]) + Math.hypot(a[1] - b[1], a[2] - b[2]) * 0.6;
  // the outline (the dark frame around everything) always stays on the darkest spool
  const outlineAt = used.indexOf(plan.assign.outline ?? 0);
  const darkest = sp.reduce((best, c, j) => (c[0] < sp[best][0] ? j : best), 0);
  const all = [];
  for (const perm of arrangements(sp.length, Math.min(used.length, sp.length))) {
    if (outlineAt >= 0 && perm[outlineAt] !== darkest) continue;
    let c = 0;
    perm.forEach((j, n) => { c += cost(src[n], sp[j]); });
    all.push({ c, perm });
  }
  all.sort((a, b) => a.c - b.c);
  return all.map(({ perm }) => {
    const map = {};
    used.forEach((i, n) => { map[i] = perm[n] ?? 0; });
    return planOnSpools(plan, spools, map);
  });
}

/** The mini's default theme recoloured onto the spools (the best arrangement). */
export function previewPlan(sprite, spools, themeId = null) {
  return spoolArrangements(sprite, spools, themeId)[0];
}

export { BASE_KEY };

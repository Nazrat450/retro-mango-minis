import { PIXELLAB_DECOR } from './decor-pixellab.js';

// Base decorations: little sprites (mushrooms, ...) that stand on the stand around the figure.
// They are built exactly like figures (front + back art, pixel relief) at the figure's pixel size,
// and they print on the figure's filaments: each decoration part points at one of the loaded slots.
//
// Five places on the stand: two in front of the figure and three behind it.

export const DECOR_SLOTS = [
  { id: 'bl', label: 'Back left', row: 'back', side: -1 },
  { id: 'bc', label: 'Back centre', row: 'back', side: 0 },
  { id: 'br', label: 'Back right', row: 'back', side: 1 },
  { id: 'fl', label: 'Front left', row: 'front', side: -1 },
  { id: 'fr', label: 'Front right', row: 'front', side: 1 },
];
export const MAX_DECOR = DECOR_SLOTS.length;
// How far the pieces stand from the figure (mm between the figure's pixels and theirs).
export const DECOR_GAPS = [
  { id: 'close', label: 'Close', mm: 0.8 },
  { id: 'normal', label: 'Normal', mm: 2.4 },
  { id: 'wide', label: 'Wide', mm: 4.8 },
];
export const DEFAULT_DECOR_GAP = 2.4;
// Decorations use smaller pixels than the figure (0.6 mm on a 0.8 mm mini, like the Small setting)
// so a 14 px mushroom stays little, and a 3-pixel body: 2.4 mm deep with a 1.8 mm peg, colours
// still standing proud.
export const DECOR_PIXEL_SCALE = 0.75;
export const DECOR_CORE_VOXELS = 3;
export const DEFAULT_DECOR_FILS = ['charcoal', 'scarlet', 'snow-white', 'bone-white'];

// A chunky mushroom: big round red cap with large white spots on a short cream stem, no face.
// Generated with PixelLab (create-image-pixen 16x16, aseprite/pixellab/mushroom-s1) and mapped to
// 4 filaments; the back is the mirrored front (a mushroom looks the same from behind).
const MUSHROOM = {
  id: 'mushroom',
  name: 'Mushroom',
  size: 'medium',
  width: 14,
  height: 14,
  parts: [
    { id: 'outline', key: '#', label: 'Outline', color: 'charcoal' },
    { id: 'cap', key: 'a', label: 'Cap', color: 'scarlet' },
    { id: 'spots', key: 'b', label: 'Spots', color: 'snow-white' },
    { id: 'stem', key: 'c', label: 'Stem', color: 'bone-white' },
  ],
  front: [
    '.....####.....',
    '...##abba##...',
    '..#aabbbaaa#..',
    '.#baaaaaaaab#.',
    '.#aabbaaaaaa#.',
    '#aabbbbaabbaa#',
    '#aabbbbaabbba#',
    '#aaabbaaaabaa#',
    '.#aaaaaaaaaa#.',
    '..###cccc###..',
    '....#cccc#....',
    '....#cccc#....',
    '....#cccc#....',
    '.....####.....',
  ],
  back: [
    '.....####.....',
    '...##abba##...',
    '..#aaabbbaa#..',
    '.#baaaaaaaab#.',
    '.#aaaaaabbaa#.',
    '#aabbaabbbbaa#',
    '#abbbaabbbbaa#',
    '#aabaaaabbaaa#',
    '.#aaaaaaaaaa#.',
    '..###cccc###..',
    '....#cccc#....',
    '....#cccc#....',
    '....#cccc#....',
    '.....####.....',
  ],
};

// A jar of pickles with a gold lid and a crowned label (Pickle-man's). Generated with PixelLab
// (create-image-pixen 16x16, aseprite/pixellab/pickle-jar-s2), mapped to 4 filaments; from behind
// there is no label, just pickles through the glass.
const PICKLE_JAR = {
  id: 'pickle-jar',
  name: 'Pickle jar',
  size: 'medium',
  width: 10,
  height: 14,
  parts: [
    { id: 'outline', key: '#', label: 'Outline & label frame', color: 'charcoal' },
    { id: 'pickles', key: 'a', label: 'Pickles', color: 'grass' },
    { id: 'lid', key: 'b', label: 'Lid & crown', color: 'gold' },
    { id: 'glass', key: 'c', label: 'Glass shine & label', color: 'snow-white' },
  ],
  front: [
    '..######..',
    '.#bbbbbb#.',
    '#bbbbbbbb#',
    '.#bbbbbb#.',
    '.caaccaac.',
    '#caaaaaac#',
    '#aaa##aaa#',
    '#a##bb##a#',
    '#a#cbbc#a#',
    '#a#cccc#a#',
    '#aa####aa#',
    '#aaaaaaaa#',
    '.#aaccaa#.',
    '..######..',
  ],
  back: [
    '..######..',
    '.#bbbbbb#.',
    '#bbbbbbbb#',
    '.#bbbbbb#.',
    '.caaccaac.',
    '#caaaaaac#',
    '#aaaaaaaa#',
    '#aaaaaaca#',
    '#aaaaaaaa#',
    '#aaaaaaaa#',
    '#aaaaaaaa#',
    '#aaaaaaaa#',
    '.#aaccaa#.',
    '..######..',
  ],
};

// the rest come from tools/art/decor_build.py (PixelLab images mapped to 4 filaments each)
export const DECOR = [MUSHROOM, PICKLE_JAR, ...PIXELLAB_DECOR];
export const decorById = (id) => DECOR.find((d) => d.id === id) || null;

// Which loaded filament each decoration part prints with, by default: the nearest colour.
export function defaultDecorAssign(sprite, slots, nearest) {
  const assign = {};
  for (const p of sprite.parts) assign[p.id] = p.id === 'outline' ? 0 : nearest(p.color, slots);
  return assign;
}

// Rough direction of each place round the figure, in degrees (0 = right, 90 = straight behind).
const SLOT_ANGLE = { bl: 138, bc: 92, br: 42, fl: 232, fr: 308 };

// Small seeded random numbers, so a layout looks the same every time until you shuffle it.
function rng(seed, key) {
  let h = 2166136261 ^ seed;
  for (const ch of key) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

// A piece's footprint on the stand: its (unrotated) box grown by m, turned by rot, moved to x, y.
export function footprint(dims, x, y, rot, m = 0) {
  const c = Math.cos(rot), s = Math.sin(rot);
  return [[dims.minXmm - m, dims.frontMm - m], [dims.maxXmm + m, dims.frontMm - m], [dims.maxXmm + m, dims.backMm + m], [dims.minXmm - m, dims.backMm + m]]
    .map(([px, py]) => [x + px * c - py * s, y + px * s + py * c]);
}

// Do two convex polygons overlap? (separating axis test)
function overlap(a, b) {
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i], q = poly[(i + 1) % poly.length];
      const nx = q[1] - p[1], ny = p[0] - q[0];
      let aMin = Infinity, aMax = -Infinity, bMin = Infinity, bMax = -Infinity;
      for (const v of a) { const d = v[0] * nx + v[1] * ny; aMin = Math.min(aMin, d); aMax = Math.max(aMax, d); }
      for (const v of b) { const d = v[0] * nx + v[1] * ny; bMin = Math.min(bMin, d); bMax = Math.max(bMax, d); }
      if (aMax <= bMin || bMax <= aMin) return false;
    }
  }
  return true;
}

/**
 * Where each decoration stands, scattered round the figure (figure core centred on 0,0; Y = back).
 * foot: the figure's footprint near the ground { minX, maxX, front, back } in mm; items: [{ slot, dims }]
 * with each piece's vox.dims; gap: mm kept clear round the figure; seed: which scatter.
 * Each piece gets a jittered direction, a slight turn and a little extra distance, then walks out
 * from the figure until it touches neither the figure nor a piece already placed.
 * Returns { pos: { [slot]: { x, y, rot } }, diameter } (diameter 0 = no decorations).
 */
export function layoutDecor(foot, items, gap = DEFAULT_DECOR_GAP, seed = 1) {
  const pos = {};
  const figPoly = [[foot.minX - gap, foot.front - gap], [foot.maxX + gap, foot.front - gap], [foot.maxX + gap, foot.back + gap], [foot.minX - gap, foot.back + gap]];
  const placed = [];
  const order = ['bc', 'bl', 'br', 'fl', 'fr'];
  for (const it of [...items].sort((a, b) => order.indexOf(a.slot) - order.indexOf(b.slot))) {
    const r = rng(seed, it.slot);
    const ang = ((SLOT_ANGLE[it.slot] ?? 90) + (r() - 0.5) * 30) * Math.PI / 180;
    const rot = (r() - 0.5) * 0.8; // up to about 23 degrees either way
    const extra = r() * Math.max(1.2, gap); // some sit a little further out than others
    const dx = Math.cos(ang), dy = Math.sin(ang);
    let x = 0, y = 0, clearAt = null;
    for (let d = 0; d < 200; d += 0.4) {
      x = dx * d; y = dy * d;
      const poly = footprint(it.dims, x, y, rot, 0.4);
      if (clearAt === null) {
        if (overlap(poly, figPoly)) continue;
        clearAt = d;
        d += extra - 0.4; // step out the extra distance, then check the other pieces again
        continue;
      }
      if (!placed.some((q) => overlap(poly, q))) break;
    }
    pos[it.slot] = { x, y, rot };
    placed.push(footprint(it.dims, x, y, rot, 0.4));
  }
  let reach = 0;
  for (const it of items) {
    const p = pos[it.slot];
    for (const [x, y] of footprint(it.dims, p.x, p.y, p.rot)) reach = Math.max(reach, Math.hypot(x, y));
  }
  // room for the stepped rim (the top tier is one 0.8 mm pixel smaller) plus a pixel of margin,
  // rounded up to whole 1.6 mm steps so the pixel circle stays symmetric
  const diameter = reach ? Math.ceil((2 * (reach + 1.6)) / 1.6) * 1.6 : 0;
  return { pos, diameter };
}

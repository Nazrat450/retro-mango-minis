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

// A toadstool: round cap with spots, pale stem, no face. Cap edges step in one pixel per row so
// it prints standing without supports. Back art is drawn as seen from behind.
const MUSHROOM = {
  id: 'mushroom',
  name: 'Mushroom',
  size: 'medium',
  width: 10,
  height: 10,
  parts: [
    { id: 'outline', key: '#', label: 'Outline', color: 'charcoal' },
    { id: 'cap', key: 'a', label: 'Cap', color: 'scarlet' },
    { id: 'spots', key: 'b', label: 'Spots', color: 'snow-white' },
    { id: 'stem', key: 'c', label: 'Stem', color: 'bone-white' },
  ],
  front: [
    '...####...',
    '.##aabb##.',
    '#abbaaaab#',
    '#abbaabba#',
    '#aaaaabba#',
    '#abbaaaaa#',
    '.########.',
    '..#cccc#..',
    '..#cccc#..',
    '..######..',
  ],
  back: [
    '...####...',
    '.##bbaa##.',
    '#baaaabba#',
    '#abbaabba#',
    '#abbaaaaa#',
    '#aaaabbaa#',
    '.########.',
    '..#cccc#..',
    '..#cccc#..',
    '..######..',
  ],
};

export const DECOR = [MUSHROOM];
export const decorById = (id) => DECOR.find((d) => d.id === id) || null;

// Which loaded filament each decoration part prints with, by default: the nearest colour.
export function defaultDecorAssign(sprite, slots, nearest) {
  const assign = {};
  for (const p of sprite.parts) assign[p.id] = p.id === 'outline' ? 0 : nearest(p.color, slots);
  return assign;
}

/**
 * Where each decoration stands, in mm around the figure (figure core centred on 0,0; Y = back).
 * fig: figure vox.dims; items: [{ slot, dims }] with each decoration's vox.dims.
 * Returns { [slot]: { x, y } } and the stand diameter the layout needs (0 = no decorations).
 */
export function layoutDecor(fig, items, gap = 0.8) {
  const pos = {};
  const bySlot = Object.fromEntries(items.map((it) => [it.slot, it]));
  const figHalf = Math.max(Math.abs(fig.minXmm), Math.abs(fig.maxXmm));
  for (const row of ['front', 'back']) {
    const [l, c, r] = row === 'front' ? [bySlot.fl, null, bySlot.fr] : [bySlot.bl, bySlot.bc, bySlot.br];
    // front row stands clear of the figure's most forward pixel, back row clear of its back
    const y = (it) => (row === 'front' ? fig.frontMm - gap - it.dims.backMm : fig.backMm + gap - it.dims.frontMm);
    if (c) pos.bc = { x: 0, y: y(c) };
    // side pieces sit out beside the feet (about two thirds of the figure's half-width), never touching the centre piece
    const spread = figHalf * 0.65;
    if (l) {
      const x = c ? c.dims.minXmm - gap - l.dims.maxXmm : Math.min(-spread, -gap / 2 - l.dims.maxXmm);
      pos[row === 'front' ? 'fl' : 'bl'] = { x, y: y(l) };
    }
    if (r) {
      const x = c ? c.dims.maxXmm + gap - r.dims.minXmm : Math.max(spread, gap / 2 - r.dims.minXmm);
      pos[row === 'front' ? 'fr' : 'br'] = { x, y: y(r) };
    }
  }
  let reach = 0;
  for (const it of items) {
    const p = pos[it.slot];
    if (!p) continue;
    for (const x of [p.x + it.dims.minXmm, p.x + it.dims.maxXmm])
      for (const yy of [p.y + it.dims.frontMm, p.y + it.dims.backMm]) reach = Math.max(reach, Math.hypot(x, yy));
  }
  // room for the stepped rim (the top tier is one 0.8 mm pixel smaller) plus a pixel of margin,
  // rounded up to whole 1.6 mm steps so the pixel circle stays symmetric
  const diameter = reach ? Math.ceil((2 * (reach + 1.6)) / 1.6) * 1.6 : 0;
  return { pos, diameter };
}

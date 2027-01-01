// Assembles a printable mini (figure + stand) from a sprite, build options and
// a color assignment, and produces the meshes for preview and export.
import { buildVoxels, DEFAULT_BUILD } from './voxel.js';
import { meshVoxels, mergeMeshes, translateMesh, layFlatOnBack } from './mesher.js';
import { buildBase, DEFAULT_BASE } from './base.js';
import { sizeById } from './sizes.js';
import { decorById, layoutDecor, footprint, DECOR_CORE_VOXELS, DECOR_PIXEL_SCALE, DEFAULT_DECOR_GAP } from './decor.js';
import { EMPTY } from './sprite.js';

// Turn a mesh about the vertical axis (decorations stand slightly turned on the stand).
function rotateMeshZ(mesh, a) {
  if (!a) return mesh;
  const c = Math.cos(a), s = Math.sin(a);
  const p = mesh.positions.slice();
  for (let i = 0; i < p.length; i += 3) { const x = p[i], y = p[i + 1]; p[i] = x * c - y * s; p[i + 1] = x * s + y * c; }
  return { ...mesh, positions: p };
}

// The figure's footprint near the ground (the rows up to heightMm above its feet), so pieces can tuck
// in under arms and shields without touching the legs.
function groundFootprint(vox, heightMm) {
  const { w, front } = vox.grids;
  const rows = [];
  for (let i = 0; i < front.length; i++) if (front[i] !== EMPTY) rows.push(Math.floor(i / w));
  const bottom = Math.max(...rows);
  const n = Math.ceil(heightMm / vox.pixelMm) + 1;
  let minX = w, maxX = -1;
  for (let y = bottom; y > bottom - n && y >= 0; y--) for (let x = 0; x < w; x++) if (front[y * w + x] !== EMPTY) { minX = Math.min(minX, x); maxX = Math.max(maxX, x + 1); }
  const originX = -(w / 2) * vox.pixelMm;
  return { minX: originX + minX * vox.pixelMm, maxX: originX + maxX * vox.pixelMm, front: vox.dims.frontMm, back: vox.dims.backMm };
}
import { resolveColor, colorDistance } from './palette.js';
import { toBinaryStl } from './stl.js';
import { build3mf } from './threemf.js';
import { makeZip } from './zip.js';

export const BASE_KEY = 'base';

export function defaultColors(sprite, themeId) {
  const colors = {};
  for (const p of sprite.parts) colors[p.id] = p.color;
  colors[BASE_KEY] = sprite.baseColor || colors.outline || 'charcoal';
  const theme = themeId && sprite.themes?.find((t) => t.id === themeId);
  if (theme) Object.assign(colors, theme.colors);
  return colors;
}

// ---------------------------------------------------------------- filament slots
// A sprite is coloured through N loaded filaments ("slots"): every part points
// at a slot, so a mini can never use more colours than the printer holds.
const SLOT_FILLERS = ['snow-white', 'scarlet', 'gold', 'sky-blue', 'grass', 'purple', 'orange', 'jet-black'];

/** Default { slots: [colorRef x n], assign: { partId|base: slotIndex } } for a sprite. */
export function slotPlan(sprite, n = 4, themeId = null) {
  let slots, assign = {};
  const theme = themeId && sprite.themes?.find((t) => t.id === themeId);
  if (sprite.slots) {
    slots = (theme?.slots || sprite.slots).slice();
    for (const p of sprite.parts) assign[p.id] = theme?.assign?.[p.id] ?? p.slot ?? 0;
    assign[BASE_KEY] = theme?.assign?.[BASE_KEY] ?? sprite.baseSlot ?? 0;
  } else {
    // Older / imported sprites: derive slots from the part colours, most used first.
    const colors = defaultColors(sprite, themeId);
    const order = [];
    const add = (ref) => { const hex = resolveColor(ref).hex; if (!order.some((o) => resolveColor(o).hex === hex)) order.push(ref); };
    add(colors.outline || 'charcoal');
    for (const p of sprite.parts) add(colors[p.id]);
    add(colors[BASE_KEY]);
    slots = order.slice(0, n);
    const nearest = (ref) => {
      const hex = resolveColor(ref).hex;
      let best = 0, bd = Infinity;
      slots.forEach((s, i) => { const d = colorDistance(resolveColor(s).hex, hex); if (d < bd) { bd = d; best = i; } });
      return best;
    };
    for (const p of sprite.parts) assign[p.id] = nearest(colors[p.id]);
    assign[BASE_KEY] = nearest(colors[BASE_KEY]);
  }
  return fitSlots({ slots, assign }, n);
}

/** Resize a slot plan to n slots (parts on removed slots move to the nearest colour). */
export function fitSlots(plan, n) {
  const slots = plan.slots.slice(0, n);
  let f = 0;
  while (slots.length < n) slots.push(SLOT_FILLERS[f++ % SLOT_FILLERS.length]);
  const assign = { ...plan.assign };
  for (const [k, i] of Object.entries(assign)) {
    if (i < n) continue;
    const hex = resolveColor(plan.slots[i] || 'charcoal').hex;
    let best = 0, bd = Infinity;
    slots.forEach((s, j) => { const d = colorDistance(resolveColor(s).hex, hex); if (d < bd) { bd = d; best = j; } });
    assign[k] = best;
  }
  return { slots, assign };
}

export function colorsFromSlots(sprite, slots, assign) {
  const colors = {};
  for (const p of sprite.parts) colors[p.id] = slots[assign[p.id] ?? 0] || 'charcoal';
  colors[BASE_KEY] = slots[assign[BASE_KEY] ?? 0] || 'charcoal';
  return colors;
}

/**
 * config: { sprite, colors, build: {...DEFAULT_BUILD}, base: {...DEFAULT_BASE, style, decor}, separate, slots }
 * base.decor: [{ slot: 'fl'|'fr'|'bl'|'bc'|'br', id, mirror, fils: [4 refs], assign: { partId: index into fils } }]
 * - little pieces standing on the stand, each with its own filaments; they print as their own job(s)
 * and clip into slots in the stand. base.decorGap: mm between the figure and the pieces.
 * decorSlots: fallback filaments for pieces saved before they had their own.
 */
export function assembleMini(config) {
  const { sprite } = config;
  let colors = config.colors;
  const separate = !!config.separate;
  const build = { ...DEFAULT_BUILD, ...config.build, tab: separate && (config.build?.tab ?? true) };
  const baseOpts = { ...DEFAULT_BASE, ...config.base };
  const size = sizeById(build.size);
  build.tabMaxHalfMm = size.baseMm / 2 - 3.2;
  const vox = buildVoxels(sprite, build);
  if (!vox) return null;

  const hasBase = baseOpts.style !== 'none';
  // Base decorations: built like figures on the figure's pixel grid, always with a peg (they print
  // separately and clip in), placed round the figure; the stand grows when they need the room.
  const decor = hasBase ? (baseOpts.decor || []).flatMap((d) => {
    const spr = decorById(d.id);
    const dv = spr && buildVoxels(spr, { ...build, pixelMm: vox.pixelMm * DECOR_PIXEL_SCALE, mirror: !!d.mirror, tab: true, tabMaxHalfMm: 99, backLifts: false, autoSupport: false, // they always print lying flat
      coreVoxels: DECOR_CORE_VOXELS, reliefVoxels: Math.max(1, build.reliefVoxels | 0) });
    return dv ? [{ ...d, sprite: spr, vox: dv }] : [];
  }) : [];
  const tallest = Math.max(0, ...decor.map((x) => x.vox.dims.heightMm));
  const layout = decor.length
    ? layoutDecor(groundFootprint(vox, tallest), decor.map((x) => ({ slot: x.slot, dims: x.vox.dims })), baseOpts.decorGap ?? DEFAULT_DECOR_GAP, baseOpts.decorSeed ?? 1)
    : { pos: {}, diameter: 0 };
  for (const x of decor) x.at = layout.pos[x.slot] || { x: 0, y: 0, rot: 0 };
  const baseMm = Math.max(size.baseMm, layout.diameter);
  let base = null;
  let baseTop = 0;
  if (hasBase) {
    const slots = [];
    if (separate && vox.tab) slots.push({ x0: vox.dims.tabX0, x1: vox.dims.tabX1, y0: vox.dims.coreFrontMm, y1: vox.dims.coreBackMm, depth: vox.dims.tabHeightMm });
    for (const x of decor) {
      const d = x.vox.dims;
      // the peg's slot, turned with the piece (clearance included)
      const peg = { minXmm: d.tabX0, maxXmm: d.tabX1, frontMm: d.coreFrontMm, backMm: d.coreBackMm };
      slots.push({ poly: footprint(peg, x.at.x, x.at.y, x.at.rot, baseOpts.clearance), depth: d.tabHeightMm });
    }
    base = buildBase(baseMm, baseOpts.heightMm || size.baseHeightMm, baseOpts, slots);
    baseTop = base.heightMm;
  }

  const partColor = (idx) => resolveColor(colors[sprite.parts[idx].id] || sprite.parts[idx].color);
  let slotRefs = config.decorSlots || [];
  // a decoration part's colour: the decoration filament it points at (or its own colour without any)
  const decorColor = (x, idx) => {
    const p = x.sprite.parts[idx];
    const fils = x.fils?.length ? x.fils : slotRefs;
    const ref = fils.length ? fils[x.assign?.[p.id] ?? 0] ?? fils[0] : p.color;
    return resolveColor(ref);
  };
  const layFlat = separate && config.layFlat !== false;
  return {
    sprite, vox, base, baseTop, separate, hasBase, size, layFlat, decor, baseMm,
    colors,
    partColor,
    decorColor,
    baseColor: resolveColor(colors[BASE_KEY]),
    // Recolor without rebuilding any geometry.
    setColors(next, decorSlots) {
      colors = next;
      this.colors = next;
      this.baseColor = resolveColor(next[BASE_KEY]);
      if (decorSlots) slotRefs = decorSlots;
    },
    // Colours the decorations print in (their own job, so they are not part of the mini's filaments).
    decorHexes(onlySlot = null) {
      const list = [];
      for (const x of decor) if (!onlySlot || x.slot === onlySlot) for (const idx of [...x.vox.used].sort((a, b) => a - b)) { const h = decorColor(x, idx).hex; if (!list.includes(h)) list.push(h); }
      return list;
    },
    // Preview meshes for the decorations, standing in their slots (pegs hidden inside the stand).
    decorParts() {
      return decor.flatMap((x) => [...x.vox.used].sort((a, b) => a - b).map((idx) => ({
        key: `decor:${x.slot}:${x.sprite.parts[idx].id}`,
        slot: x.slot,
        hex: decorColor(x, idx).hex,
        mesh: translateMesh(rotateMeshZ(meshVoxels(x.vox, (p) => p === idx), x.at.rot), x.at.x, x.at.y, baseTop),
      })));
    },
    // Preview meshes: one per used part, figure standing on the base.
    previewParts() {
      return [...vox.used].sort((a, b) => a - b).map((idx) => ({
        partIndex: idx,
        partId: sprite.parts[idx].id,
        mesh: translateMesh(meshVoxels(vox, (p) => p === idx), 0, 0, baseTop),
      }));
    },
    // Visible pixel area per printed colour (front + back art + stand), used to
    // decide which colours keep their own filament slot.
    colorAreas() {
      const areas = {};
      const { front, back } = vox.grids;
      const boost = { skin: 5, eyes: 2 }; // faces read first, keep their colour if we can
      for (const g of [front, back]) for (const p of g) if (p >= 0) {
        const hex = partColor(p).hex;
        areas[hex] = (areas[hex] || 0) + (boost[sprite.parts[p].role] || 1);
      }
      if (hasBase) {
        const hex = resolveColor(colors[BASE_KEY]).hex;
        areas[hex] = (areas[hex] || 0) + Math.round((Math.PI * baseMm * baseMm) / 4 / (0.8 * 0.8) / 2);
      }
      return areas;
    },
    // Distinct printed colors (hex) in a stable order: outline first, base last.
    usedHexes() {
      const list = [];
      const add = (hex) => { if (!list.includes(hex)) list.push(hex); };
      add(partColor(vox.outline).hex);
      for (const idx of [...vox.used].sort((a, b) => a - b)) add(partColor(idx).hex);
      if (hasBase) add(resolveColor(colors[BASE_KEY]).hex);
      return list;
    },
  };
}

/**
 * Map every distinct color to a filament slot (1..maxSlots). Colors beyond the
 * number of slots are merged into their nearest neighbour.
 * overrides: { [hex]: slot }
 */
export function planFilaments(hexes, { maxSlots = 4, overrides = {}, autoMerge = true, weights = {} } = {}) {
  const unique = [...new Set(hexes)];
  const slotOf = {};
  const merged = [];
  const keep = unique.slice();
  const weight = (hex) => weights[hex] ?? 1;
  if (autoMerge && keep.length > maxSlots) {
    // Drop the colour that costs least to lose (small area x close to another
    // colour) until it fits; the first colour (outline) is always kept.
    const area = Object.fromEntries(keep.map((h) => [h, weight(h)]));
    while (keep.length > maxSlots) {
      let best = null;
      for (let i = 1; i < keep.length; i++) {
        let near = null;
        for (let j = 0; j < keep.length; j++) {
          if (i === j) continue;
          const d = colorDistance(keep[i], keep[j]);
          if (!near || d < near.d) near = { j, d };
        }
        const cost = area[keep[i]] * (near.d + 1);
        if (!best || cost < best.cost) best = { i, into: keep[near.j], cost };
      }
      const from = keep[best.i];
      merged.push({ from, into: best.into });
      area[best.into] += area[from];
      keep.splice(best.i, 1);
      for (const k of Object.keys(slotOf)) if (slotOf[k] === from) slotOf[k] = best.into;
      slotOf[from] = best.into;
    }
  }
  const slots = keep.map((hex) => ({ hex, slot: overrides[hex] || 0 }));
  const taken = new Set(slots.filter((s) => s.slot).map((s) => s.slot));
  let next = 1;
  for (const s of slots) {
    if (s.slot) continue;
    while (taken.has(next)) next++;
    s.slot = next;
    taken.add(next);
  }
  const map = {};
  for (const s of slots) map[s.hex] = s.slot;
  for (const hex of unique) if (!map[hex]) map[hex] = map[slotOf[hex]];
  const count = Math.max(...slots.map((s) => s.slot), 1);
  const filaments = Array.from({ length: count }, (_, i) => {
    const s = slots.find((x) => x.slot === i + 1);
    const hex = s ? s.hex : '#ffffff';
    return { slot: i + 1, hex, name: resolveColor(hex).name, unused: !s };
  });
  return { map, filaments, merged, overLimit: unique.length > maxSlots };
}

// Per-slot meshes of one mini, in final world placement (decorations on decorPlan, their own filaments).
function slotMeshes(mini, plan, decorPlan = plan) {
  const { vox, sprite } = mini;
  const slotOfPart = (idx) => plan.map[mini.partColor(idx).hex];
  const slots = new Set([...vox.used].map(slotOfPart));
  const orient = (mesh) => (mini.layFlat ? layFlatOnBack(mesh) : mesh);
  const figure = [...slots].sort((a, b) => a - b).map((slot) => ({
    slot,
    mesh: orient(meshVoxels(vox, (p) => vox.used.has(p) && slotOfPart(p) === slot)),
    names: [...vox.used].filter((p) => slotOfPart(p) === slot).map((p) => sprite.parts[p].label || sprite.parts[p].id),
  }));
  const base = mini.hasBase ? { slot: plan.map[mini.baseColor.hex], mesh: mini.base } : null;
  // decorations print on their own, lying on their backs like a flat figure, peg included
  const decor = mini.decor.map((x) => {
    const slotOf = (idx) => decorPlan.map[mini.decorColor(x, idx).hex];
    const used = [...x.vox.used];
    return {
      slot: x.slot,
      name: `${x.sprite.name}${x.mirror ? ' (mirrored)' : ''}`,
      parts: [...new Set(used.map(slotOf))].sort((a, b) => a - b).map((slot) => ({
        slot,
        mesh: layFlatOnBack(meshVoxels(x.vox, (p) => x.vox.used.has(p) && slotOf(p) === slot)),
        names: used.filter((p) => slotOf(p) === slot).map((p) => x.sprite.parts[p].label),
      })),
    };
  });
  return { figure, base, decor };
}

const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** minis: assembled minis; returns Uint8Array of a .3mf */
/**
 * only: 'all' (one plate), 'figure' (figures, plus one-piece minis) or 'stand' (stands of
 * separately printed minis) - so figure and stand can be sliced and printed as two jobs -
 * or 'decor': the base decorations, a job of their own on their own filaments (pass their plan),
 * or 'everything': figure, stand and decorations on one plate (pass a plan that covers all of them).
 */
export function export3mf(minis, plan, { template, thumbnailPng, colored = true, only = 'all', decorSlot = null } = {}) {
  const objects = [];
  const wantFig = only !== 'stand' && only !== 'decor', wantStand = only !== 'figure' && only !== 'decor';
  for (const mini of minis) {
    const name = mini.sprite.name;
    const { figure, base, decor } = slotMeshes(mini, plan);
    // all of the decorations, or just the one at decorSlot
    const addDecor = () => decor.forEach((d, i) => (decorSlot && d.slot !== decorSlot) || objects.push({
      name: `${name} decoration ${i + 1} - ${d.name}`,
      parts: colored
        ? d.parts.map((p) => ({ name: `${d.name} - ${plan.filaments[p.slot - 1].name} (${p.names.join(', ')})`, mesh: p.mesh, slot: p.slot }))
        : [{ name: d.name, mesh: mergeMeshes(d.parts.map((p) => p.mesh)), slot: 1 }],
    }));
    if (only === 'decor') { addDecor(); continue; }
    const figParts = colored
      ? figure.map((f) => ({ name: `${name} - ${plan.filaments[f.slot - 1].name} (${f.names.join(', ')})`, mesh: f.mesh, slot: f.slot }))
      : [{ name, mesh: mini.layFlat ? layFlatOnBack(meshVoxels(mini.vox, (p) => mini.vox.used.has(p))) : meshVoxels(mini.vox, (p) => mini.vox.used.has(p)), slot: 1 }];
    const baseSlot = colored && base ? base.slot : 1;
    if (mini.separate || !base) {
      if (wantFig) objects.push({ name: `${name} figure`, parts: figParts });
      if (base && wantStand) objects.push({ name: `${name} stand`, parts: [{ name: `${name} stand`, mesh: base.mesh, slot: baseSlot }] });
    } else if (wantFig) {
      objects.push({
        name,
        parts: [
          ...figParts.map((p) => ({ ...p, mesh: translateMesh(p.mesh, 0, 0, mini.baseTop) })),
          { name: `${name} - base`, mesh: base.mesh, slot: baseSlot },
        ],
      });
    }
    if (only === 'everything') addDecor();
  }
  const filaments = colored ? plan.filaments : [plan.filaments[0] || { hex: '#d9d0bc', name: 'Filament' }];
  // Sealed magnet pockets: pause before the first layer that roofs them over.
  if (!objects.length) throw new Error(only === 'stand' ? 'No separate stand to export' : only === 'decor' ? 'No decorations on the stand' : 'Nothing to export');
  const pauses = only === 'figure' || only === 'decor' ? [] : [...new Set(minis.filter((m) => only === 'all' || only === 'everything' || m.separate).map((m) => m.base?.pauseZ).filter(Boolean))].sort((a, b) => a - b);
  return build3mf(objects, filaments, { template, thumbnailPng, pauses, title: `${minis.map((m) => m.sprite.name).join(', ')}${only === 'all' ? '' : ` (${only === 'decor' ? 'decorations' : only === 'everything' ? 'figure, stand and decorations' : only})`}` });
}

/** One plain STL: the whole mini (or figure/base only). */
export function exportStl(mini, which = 'all') {
  const fig = meshVoxels(mini.vox, (p) => mini.vox.used.has(p));
  const meshes = [];
  if (which === 'all') {
    meshes.push(translateMesh(fig, 0, 0, mini.baseTop));
    if (mini.hasBase) meshes.push(mini.base);
  } else if (which === 'figure') meshes.push(mini.layFlat ? layFlatOnBack(fig) : fig);
  else if (which === 'base' && mini.hasBase) meshes.push(mini.base);
  return toBinaryStl(mergeMeshes(meshes), mini.sprite.name);
}

/** ZIP of per-color STLs (shared origin, so they load back as one multi-part object). */
export function exportStlZip(minis, plan, decorPlan = null) {
  const files = [];
  const readme = [
    'Retro Mango Minis - multi-color STL set',
    '',
    'Every STL in a folder shares the same origin.',
    'In Anycubic Slicer Next (or Orca/Bambu/Prusa): select ALL the STLs of one mini and drag them',
    'in together, then answer YES to "Load these files as a single object with multiple parts?".',
    'Then set each part\'s filament to the slot shown in its file name.',
    '',
    'Filament slots:',
    ...plan.filaments.map((f) => `  Slot ${f.slot}: ${f.name} ${f.hex}`),
    '',
  ];
  const pauses = [...new Set(minis.map((m) => m.base?.pauseZ).filter(Boolean))].sort((a, b) => a - b);
  if (pauses.length) {
    readme.push(
      'Magnets (sealed pocket):',
      `  Add a pause at layer Z = ${pauses.join(' / ')} mm (right-click the layer slider > Add pause).`,
      '  When the printer pauses, drop a magnet into each pocket and resume - the next layers seal it in.',
      '  (The 3MF export already contains this pause.)',
      '',
    );
  }
  minis.forEach((mini, i) => {
    const dir = `${String(i + 1).padStart(2, '0')}-${slug(mini.sprite.name)}`;
    const { figure, base, decor } = slotMeshes(mini, plan, decorPlan || plan);
    const z = mini.separate ? 0 : mini.baseTop;
    decor.forEach((d, n) => {
      for (const p of d.parts) {
        const fil = (decorPlan || plan).filaments[p.slot - 1];
        files.push({ name: `${dir}/decoration-${n + 1}-${slug(d.name)}/slot${p.slot}-${slug(fil.name)}.stl`, data: toBinaryStl(p.mesh, `${d.name} slot ${p.slot}`) });
      }
    });
    for (const f of figure) {
      const fil = plan.filaments[f.slot - 1];
      files.push({ name: `${dir}/${mini.separate ? 'figure/' : ''}slot${f.slot}-${slug(fil.name)}.stl`, data: toBinaryStl(translateMesh(f.mesh, 0, 0, z), `${mini.sprite.name} slot ${f.slot}`) });
    }
    if (base) {
      const fil = plan.filaments[base.slot - 1];
      files.push({ name: `${dir}/${mini.separate ? 'base/' : ''}slot${base.slot}-${slug(fil.name)}-base.stl`, data: toBinaryStl(base.mesh, `${mini.sprite.name} base`) });
    }
    files.push({ name: `${dir}/single-color/${slug(mini.sprite.name)}-${mini.separate ? 'figure' : 'complete'}.stl`, data: exportStl(mini, mini.separate ? 'figure' : 'all') });
    if (mini.separate && mini.hasBase) files.push({ name: `${dir}/single-color/${slug(mini.sprite.name)}-base.stl`, data: exportStl(mini, 'base') });
  });
  files.push({ name: 'README.txt', data: readme.join('\r\n') });
  return makeZip(files);
}

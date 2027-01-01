import { Viewer } from './viewer.js';
import { drawSprite, spriteHeightPx } from './render2d.js';
import { FILAMENTS, resolveColor, setCustomFilaments, getCustomFilaments, colorDistance } from './core/palette.js';
import { SIZES, sizeById } from './core/sizes.js';
import { PhotoMode } from './photo.js';
import { assembleMini, defaultColors, planFilaments, export3mf, exportStl, exportStlZip, BASE_KEY, slotPlan, fitSlots, colorsFromSlots } from './core/mini.js';
import { makeZip } from './core/zip.js';
import { matchPlan, spoolArrangements, TOLERANCES } from './spools.js';
import { ico, loadIcons, initTooltips } from './ui.js';
import { DECOR, DECOR_SLOTS, MAX_DECOR, DECOR_GAPS, DEFAULT_DECOR_GAP, DEFAULT_DECOR_FILS, decorById } from './core/decor.js';

loadIcons();
initTooltips();

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const LS_KEY = 'rmm.prefs.v1';

const state = {
  sprites: [],
  spriteId: null,
  colors: {}, // derived: part -> colour, from slotColors + assign
  slotColors: [], // the loaded filaments (T1..Tn)
  assign: {}, // part id / base -> slot index
  designs: [], // saved colour designs (server, or this browser when hosted)
  designId: null,
  server: false, // local server (start.bat) reachable; false on a static host like GitHub Pages
  themeId: null,
  step: 'mini',
  build: { size: 'medium', scalePct: 100, mirror: false, coreVoxels: 4, reliefVoxels: 1, backReliefVoxels: 0, backLifts: false, colorDepth: 1, outlineMode: 'recessed', lifts: true },
  base: { style: 'stepped', magnet: false, magnetMode: 'sealed', magnetDiameter: 8.3, magnetDepth: 3.2, clearance: 0.1, decor: [],
    decorGap: DEFAULT_DECOR_GAP, // mm between the figure and its decorations
    decorSeed: 1, // which scatter of the decorations round the figure
    decorSlots: DEFAULT_DECOR_FILS.slice() }, // only for decorations saved before each had its own filaments
  decorSlot: null,
  decorPick: null, // which decoration filament's colour picker is open // base decoration place being edited in the Decorate base panel
  stepBeforeBase: 'print',
  separate: false,
  layFlat: true,
  maxSlots: 4,
  slotOverrides: {},
  queue: [],
  exportPlate: false,
  filters: { types: [], sizes: [], races: [], classes: [] }, // empty = everything
  sort: 'type',
  search: '',
  view: 'grid', // sidebar list: 'grid' tiles or 'list' rows
  tab: 'library', // 'library' = the shared catalog, 'mine' = sprites drawn / uploaded here
  spools: ['charcoal', 'snow-white', 'orange', 'royal-blue'], // the 4 filaments loaded in the printer
  spoolMatch: false, // mode 1: only show minis that print with those spools
  spoolPreview: false, // mode 2: show every mini recoloured with those spools
  spoolTol: 'normal',
  spoolPick: null, // which spool's colour picker is open
  spoolOpen: true, // My printer card expanded
  fold: { types: false, sizes: false }, // folded filter sections
  spoolVariant: {}, // mini id -> which spool arrangement the rearrange button is on (0 = best)
  moreFilters: false, // race / class section open in the sidebar
  selectedPart: null,
  paintSlot: null,
  pickMode: false,
  table: true,
  die: false,
  previewPrinted: true,
  spin: false,
  explode: false,
};
let mini = null;
let template = null;
const history = { undo: [], redo: [] };

// ---------------------------------------------------------------- persistence
function loadPrefs() {
  try {
    const p = JSON.parse(localStorage.getItem(LS_KEY) || '{}');
    for (const k of ['separate', 'layFlat', 'maxSlots', 'table', 'die', 'queue', 'view', 'spoolMatch', 'spoolPreview', 'spoolTol', 'spoolVariant', 'spoolOpen', 'fold']) if (k in p) state[k] = p[k];
    if (Array.isArray(p.printerSpools) && p.printerSpools.length === 4) state.spools = p.printerSpools;
    if (p.base) {
      // Old defaults (6x2 mm open pocket, 0.15 mm peg fit) -> 8x3 mm sealed magnets, snug peg.
      if (p.base.magnetDiameter === 6.2 && p.base.magnetDepth === 2.2) Object.assign(p.base, { magnetDiameter: 8.3, magnetDepth: 3.2 });
      if (p.base.clearance === 0.15) p.base.clearance = 0.1;
      Object.assign(state.base, p.base);
    }
    if (p.build) Object.assign(state.build, { ...p.build, size: state.build.size, mirror: false, scalePct: 100 });
    setCustomFilaments(p.spools || []);
  } catch { /* first run */ }
}
function savePrefs() {
  const { build, base, separate, layFlat, maxSlots, table, die, queue, view, spools, spoolMatch, spoolPreview, spoolTol, spoolVariant, spoolOpen, fold } = state;
  try {
    localStorage.setItem(LS_KEY, JSON.stringify({ build, base, separate, layFlat, maxSlots, table, die, queue, view, spools: getCustomFilaments(),
      printerSpools: spools, spoolMatch, spoolPreview, spoolTol, spoolVariant, spoolOpen, fold }));
  } catch { /* storage full / private mode */ }
}

const sprite = () => state.sprites.find((s) => s.id === state.spriteId);

// ---------------------------------------------------------------- URL state
function writeUrl() {
  const s = sprite();
  if (!s) return;
  const q = new URLSearchParams();
  q.set('model', s.id);
  if (state.build.size !== (s.size || 'medium')) q.set('size', state.build.size);
  if (state.build.mirror) q.set('mirror', '1');
  if (state.separate) q.set('separate', '1');
  q.set('slots', state.slotColors.join(','));
  q.set('a', [...s.parts.map((p) => state.assign[p.id] ?? 0), state.assign[BASE_KEY] ?? 0].map((i) => i.toString(36)).join(''));
  if (decorList().length) q.set('d', encodeDecor());
  if (decorList().length && (state.base.decorGap ?? DEFAULT_DECOR_GAP) !== DEFAULT_DECOR_GAP) q.set('dg', String(state.base.decorGap));
  if (decorList().length && (state.base.decorSeed ?? 1) !== 1) q.set('dp', String(state.base.decorSeed));
  q.set('step', state.step === 'base' ? state.stepBeforeBase : state.step);
  window.history.replaceState(null, '', `?${q.toString()}`);
}
function readUrl() {
  const q = new URLSearchParams(location.search);
  return Object.fromEntries(q.entries());
}

// ---------------------------------------------------------------- toast
let toastTimer;
function toast(msg, error = false, ms = 3200) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.toggle('error', error);
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

// ---------------------------------------------------------------- viewer
const viewer = new Viewer($('#viewer'));
window.__rmm = { viewer }; // handy for debugging in the console
viewer.onPick = (partId, e) => onModelPick(partId, e);
viewer.onHover = (partId) => {
  const s = sprite();
  const label = partId === 'base' ? 'Stand' : s?.parts.find((p) => p.id === partId)?.label;
  const key = partId === 'base' ? BASE_KEY : partId;
  $('#hover-hint').textContent = label ? `${label} · T${(state.assign[key] ?? 0) + 1} ${resolveColor(state.colors[key]).name}` : state.pickMode ? (state.paintSlot !== null ? 'Click parts to give them the picked filament · Esc to stop' : 'Click a part to pick its filament') : 'Click the mini to color it';
  $$('.part').forEach((el) => el.classList.toggle('hover', el.dataset.part === partId));
};

function rebuild({ keepCamera = false } = {}) {
  const s = sprite();
  if (!s) return;
  mini = assembleMini({ sprite: s, colors: state.colors, build: state.build, base: state.base, separate: state.separate, layFlat: state.layFlat, decorSlots: state.base.decorSlots });
  viewer.explode = state.explode ? (state.separate ? 14 : 8) : 0;
  viewer.setMini(mini, { keepCamera });
  viewer.setSelected(state.selectedPart);
  viewer.highlightDecor(state.step === 'base' ? state.decorSlot : null);
  pushViewerColors();
  renderSizeCard();
  renderPrintability();
  renderSlots();
}

function applyColors() {
  const s = sprite();
  if (!s || !mini) return;
  if (mini.sprite === s) mini.setColors(state.colors, state.base.decorSlots);
  else mini = assembleMini({ sprite: s, colors: state.colors, build: state.build, base: state.base, separate: state.separate, layFlat: state.layFlat, decorSlots: state.base.decorSlots });
  pushViewerColors();
  renderParts();
  renderThemes();
  renderDesigns();
  renderArt();
  renderSlots();
  refreshActiveThumb();
  writeUrlSoon();
}

function syncColors() {
  const s = sprite();
  if (s) state.colors = colorsFromSlots(s, state.slotColors, state.assign);
}

function setPlan(plan, { record = true, themeId = null, designId = null } = {}) {
  if (record) pushHistory();
  const fitted = fitSlots(plan, state.maxSlots);
  state.slotColors = fitted.slots;
  state.assign = fitted.assign;
  state.themeId = themeId;
  state.designId = designId;
  syncColors();
}

// Give a part (or the stand) one of the loaded filaments.
function assignPart(partId, slot) {
  const key = partId === 'base' ? BASE_KEY : partId;
  if (state.assign[key] === slot) return;
  pushHistory();
  state.assign[key] = slot;
  state.themeId = null;
  state.designId = null;
  syncColors();
  applyColors();
}

// Change the colour of a loaded filament: every part on that slot follows.
function setSlotColor(slot, ref) {
  if (state.slotColors[slot] === ref) return;
  pushHistory();
  state.slotColors[slot] = ref;
  state.themeId = null;
  state.designId = null;
  syncColors();
  applyColors();
}

function snapshotColors() { return JSON.stringify({ s: state.slotColors, a: state.assign }); }
function restoreColors(json) {
  const v = JSON.parse(json);
  state.slotColors = v.s;
  state.assign = v.a;
  state.themeId = null;
  state.designId = null;
  syncColors();
}
function pushHistory() {
  history.undo.push(snapshotColors());
  if (history.undo.length > 200) history.undo.shift();
  history.redo.length = 0;
  updateUndoButtons();
}
function undo() {
  if (!history.undo.length) return;
  history.redo.push(snapshotColors());
  restoreColors(history.undo.pop());
  applyColors();
  updateUndoButtons();
}
function redo() {
  if (!history.redo.length) return;
  history.undo.push(snapshotColors());
  restoreColors(history.redo.pop());
  applyColors();
  updateUndoButtons();
}
function updateUndoButtons() {
  $('#t-undo').disabled = !history.undo.length;
  $('#t-redo').disabled = !history.redo.length;
}

// ---------------------------------------------------------------- sprite selection
function defaultThemeId(s) { return s.themes?.[0]?.id || null; }

function selectSprite(id, { plan = null, keepSize = false } = {}) {
  const s = state.sprites.find((x) => x.id === id) || state.sprites[0];
  if (!s) return;
  state.spriteId = s.id;
  if (!plan) plan = spoolPlanFor(s);                 // spool modes: open it in the loaded filaments
  if (plan) setPlan(plan, { record: false });
  else setPlan(slotPlan(s, state.maxSlots, defaultThemeId(s)), { record: false, themeId: defaultThemeId(s) });
  if (!keepSize) state.build.size = s.size || 'medium';
  state.build.mirror = false;
  state.build.scalePct = 100;
  state.selectedPart = null;
  history.undo.length = 0;
  history.redo.length = 0;
  updateUndoButtons();
  closePopover();
  rebuild();
  renderAll();
  writeUrl();
}

function cycleSprite(dir) {
  const list = filteredSprites();
  if (!list.length) return;
  const i = list.findIndex((s) => s.id === state.spriteId);
  selectSprite(list[(i + dir + list.length) % list.length].id);
}

// ---------------------------------------------------------------- rendering: sidebar
// Heroes (player characters) vs monsters, which carry their creature type as `category`.
const categoryOf = (s) => (s.source === 'custom' ? 'My designs' : s.category || 'Heroes');
const SIZE_ORDER = SIZES.map((z) => z.id);
// Facets shared by the sidebar and the full-screen library: each is a list of picked values (empty = any).
const FACETS = [
  { key: 'types', label: 'Type', of: categoryOf },
  { key: 'sizes', label: 'Size', of: (s) => s.size || 'medium', name: (v) => sizeById(v).label },
  { key: 'races', label: 'Race', of: (s) => (categoryOf(s) === 'Heroes' ? s.race : null) },
  { key: 'classes', label: 'Class', of: (s) => (categoryOf(s) === 'Heroes' ? s.class : null) },
];
const facetName = (f, v) => (f.name ? f.name(v) : v);

// ---------------------------------------------------------------- my spools (two opt-in modes)
let spoolCache = { key: '', match: new Map(), preview: new Map() };
function spoolCaches() {
  const key = `${state.spools.join()}|${state.spoolTol}`;
  if (spoolCache.key !== key) spoolCache = { key, match: new Map(), preview: new Map() };
  return spoolCache;
}
const tolDe = () => (TOLERANCES.find((t) => t.id === state.spoolTol) || TOLERANCES[1]).de;
function spoolMatchOf(s) {
  const c = spoolCaches().match;
  if (!c.has(s.id)) c.set(s.id, matchPlan(s, state.spools, tolDe()));
  return c.get(s.id);
}
function spoolArrangementsOf(s) {
  const c = spoolCaches().preview;
  if (!c.has(s.id)) c.set(s.id, spoolArrangements(s, state.spools, defaultThemeId(s)));
  return c.get(s.id);
}
// how many colour arrangements the rearrange button cycles through (preview only: match mode keeps
// each mini in its own colours, so there is nothing to rearrange)
function spoolVariants(s) {
  return state.spoolPreview ? spoolArrangementsOf(s).length : 1;
}
// the plan a spool mode shows a mini in (preview recolours it; match keeps its own colours, on the
// slots that hold the matching spools)
function spoolPlanFor(s) {
  const v = state.spoolVariant[s.id] || 0;
  const list = () => spoolArrangementsOf(s);
  if (state.spoolPreview) return list()[v % list().length];
  if (state.spoolMatch) return spoolMatchOf(s)?.plan || null;
  return null;
}
// the rearrange button: next (or previous) way of putting the spools on the mini's parts
function cycleSpools(id, dir = 1) {
  const s = state.sprites.find((x) => x.id === id);
  if (!s) return;
  const n = spoolVariants(s);
  const v = ((state.spoolVariant[id] || 0) + dir + n) % n;
  if (v) state.spoolVariant[id] = v;
  else delete state.spoolVariant[id];
  const plan = spoolPlanFor(s);
  if (id === state.spriteId && plan) { setPlan(plan); applyColors(); }
  const q = state.queue.find((x) => x.spriteId === id);
  if (q && plan) Object.assign(q, { colors: colorsFromSlots(s, plan.slots, plan.assign), slots: [...plan.slots], assign: { ...plan.assign } });
  savePrefs();
  if (q) renderQueue();
  document.querySelectorAll(`canvas[data-id="${id}"]`).forEach((c) => {
    if (c.closest('.mini-item, .lib-card')) { drawSprite(c, s, thumbColors(s), 'front', { scale: 3 }); c.classList.add('drawn'); }
  });
  document.querySelectorAll(`[data-cycle="${id}"]`).forEach((b) => { b.title = cycleTitle(s); b.dataset.n = `${v + 1}/${n}`; });
}
// rearrange every mini in the current list at once (dir 0 = back to the best fit)
function cycleAll(dir = 1) {
  for (const s of filteredSprites()) {
    if (state.spoolMatch && !state.spoolPreview && !spoolMatchOf(s)) continue;
    const n = spoolVariants(s);
    const v = dir ? ((state.spoolVariant[s.id] || 0) + dir + n) % n : 0;
    if (v) state.spoolVariant[s.id] = v;
    else delete state.spoolVariant[s.id];
  }
  for (const q of state.queue) {
    const s = state.sprites.find((x) => x.id === q.spriteId);
    const plan = s && spoolPlanFor(s);
    if (plan) Object.assign(q, { colors: colorsFromSlots(s, plan.slots, plan.assign), slots: [...plan.slots], assign: { ...plan.assign } });
  }
  const cur = sprite();
  const plan = cur && spoolPlanFor(cur);
  if (plan) { setPlan(plan); applyColors(); }
  savePrefs();
  renderQueue();
  renderList();
  if (!$('#library').classList.contains('hidden')) renderLibrary();
  toast(dir ? 'Rearranged every mini in the list' : 'Back to the best fit for every mini');
}
const cycleTitle = (s) => `Rearrange which spool goes on which part (${(state.spoolVariant[s.id] || 0) + 1} of ${spoolVariants(s)}) - right-click to go back`;
// colours for a thumbnail: the mini being edited, else the active spool mode, else its default theme
function thumbColors(s) {
  if (s.id === state.spriteId) return state.colors;
  const sp = spoolPlanFor(s);
  if (sp) return colorsFromSlots(s, sp.slots, sp.assign);
  const plan = slotPlan(s, state.maxSlots, defaultThemeId(s));
  return colorsFromSlots(s, plan.slots, plan.assign);
}
const spoolMode = () => state.spoolMatch || state.spoolPreview;
const onPlate = (id) => state.queue.some((q) => q.spriteId === id);
function togglePlate(id) {
  const s = state.sprites.find((x) => x.id === id);
  if (!s) return;
  const i = state.queue.findIndex((q) => q.spriteId === id);
  if (i >= 0) state.queue.splice(i, 1);
  else {
    const plan = spoolPlanFor(s) || slotPlan(s, state.maxSlots, defaultThemeId(s));
    state.queue.push({ spriteId: id, colors: colorsFromSlots(s, plan.slots, plan.assign), slots: [...plan.slots], assign: { ...plan.assign },
      build: { ...state.build, size: s.size || 'medium', mirror: false, scalePct: 100 }, base: { ...state.base }, separate: state.separate, layFlat: state.layFlat });
  }
  state.exportPlate = state.queue.length > 0;
  savePrefs();
  renderQueue();
  renderPrintPanel();
  document.querySelectorAll(`[data-plate="${id}"]`).forEach((b) => b.classList.toggle('on', i < 0));
  renderSpools();
  toast(i >= 0 ? `${s.name} taken off the plate` : `${s.name} added to the plate (${state.queue.length})`);
}
const plateTick = (id) => {
  if (!spoolMode()) return '';
  const s = state.sprites.find((x) => x.id === id);
  const cyc = s && state.spoolPreview
    ? `<span class="spool-cycle" data-cycle="${id}" role="button" data-n="${(state.spoolVariant[id] || 0) + 1}/${spoolVariants(s)}" title="${esc(cycleTitle(s))}">${ico('shuffle')}</span>` : '';
  return `<span class="plate-tick ${onPlate(id) ? 'on' : ''}" data-plate="${id}" role="button" title="Add to or remove from the print plate">${ico('plus', 'i-off')}${ico('check', 'i-on')}</span>${cyc}`;
};

function renderSpools() {
  const el = $('#spool-card');
  if (!el) return;
  const sw = state.spools.map((ref, i) => {
    const c = resolveColor(ref);
    return `<button class="spool ${state.spoolPick === i ? 'open' : ''}" data-spool-slot="${i}" title="Slot ${i + 1}: ${esc(c.name)} - click to change">
      <i style="background:${c.hex}"></i><b>T${i + 1}</b><small>${esc(c.name)}</small></button>`;
  }).join('');
  const picker = state.spoolPick === null ? '' : `<div class="spool-picker">
      <div class="spool-swatches">${[...FILAMENTS, ...getCustomFilaments()].map((f) => `<button class="swatch ${resolveColor(state.spools[state.spoolPick]).hex === f.hex ? 'active' : ''}" data-set-spool="${f.id}" style="background:${f.hex}" title="${esc(f.name)}"></button>`).join('')}</div>
      <label class="spool-custom">Exact colour <input type="color" data-spool-custom value="${resolveColor(state.spools[state.spoolPick]).hex}" /></label>
    </div>`;
  const matchCount = state.spoolMatch ? state.sprites.filter((x) => spoolMatchOf(x)).length : 0;
  const plate = state.queue.length;
  el.classList.toggle('folded', !state.spoolOpen);
  if (!state.spoolOpen) {
    el.innerHTML = `<button class="spool-head fold-head" data-spool-toggle aria-expanded="false" title="Show My printer">
      <h3>My printer</h3><span class="mini-sw">${state.spools.map((r) => `<i style="background:${resolveColor(r).hex}"></i>`).join('')}</span>
      ${state.spoolMatch ? '<span class="mode-pill">Match</span>' : ''}${state.spoolPreview ? '<span class="mode-pill">Preview</span>' : ''}${ico('chevron-right', 'chev-ico')}</button>`;
    return;
  }
  el.innerHTML = `
    <button class="spool-head fold-head" data-spool-toggle aria-expanded="true" title="Hide My printer">${ico('printer', 'head-ico')}<h3>My printer</h3><span class="hint">the 4 filaments loaded now</span>${ico('chevron-right', 'chev-ico open')}</button>
    <div class="spools">${sw}</div>
    ${picker}
    <div class="spool-modes">
      <button class="mode-btn ${state.spoolMatch ? 'on' : ''}" data-spool-mode="match" title="Only show minis that already come in these 4 colours (they keep their own colours)">
        <b>${ico('filter')}Match spools</b><small>${state.spoolMatch ? `${matchCount} minis already in these colours` : 'only show minis that use these colours'}</small></button>
      <button class="mode-btn ${state.spoolPreview ? 'on' : ''}" data-spool-mode="preview" title="Show every mini recoloured with these 4 spools">
        <b>${ico('eye')}Preview spools</b><small>${state.spoolPreview ? 'every mini shown in these 4' : 'recolour every mini with these 4'}</small></button>
    </div>
    ${state.spoolMatch ? `<div class="seg small tol-seg">${TOLERANCES.map((t) => `<button class="${state.spoolTol === t.id ? 'active' : ''}" data-spool-tol="${t.id}" title="${t.hint}">${t.label}</button>`).join('')}</div>
      <p class="hint">${(TOLERANCES.find((t) => t.id === state.spoolTol) || TOLERANCES[1]).hint}</p>` : ''}
    ${state.spoolPreview ? `<div class="cycle-bar"><button class="btn small icon-text" data-cycle-all="1" title="Every mini in the list moves to its next colour arrangement (right-click goes back)">${ico('shuffle')}<span>Rearrange all</span></button><button class="btn small icon-text ghost" data-cycle-all="0" title="Every mini back to its best fit">${ico('rotate-ccw')}<span>Reset</span></button></div>` : ''}
    ${spoolMode() ? `<div class="plate-bar"><span>Tick minis to batch them: <b>${plate}</b> on the plate</span>${plate ? `<button class="btn small icon-text" data-goto-print title="Go to the print step with the plate selected">${ico('printer')}<span>Print plate</span></button>` : ''}</div>` : ''}`;
}
function spoolsChanged() {
  savePrefs();
  renderSpools();
  refreshFilters();
}

function matches(s, skip = null) {
  if ((state.tab === 'mine') !== (s.source === 'custom')) return false;
  if (state.spoolMatch && !spoolMatchOf(s)) return false;
  for (const f of FACETS) {
    const picked = state.filters[f.key];
    if (f.key !== skip && picked.length && !picked.includes(f.of(s))) return false;
  }
  const q = state.search.trim().toLowerCase();
  return !q || [s.name, s.race, s.class, s.category, s.size, ...(s.tags || [])].join(' ').toLowerCase().includes(q);
}

function sortSprites(list) {
  const bySize = (s) => SIZE_ORDER.indexOf(s.size || 'medium');
  if (state.sort === 'name') return [...list].sort((a, b) => a.name.localeCompare(b.name));
  if (state.sort === 'size-asc') return [...list].sort((a, b) => bySize(a) - bySize(b) || a.name.localeCompare(b.name));
  if (state.sort === 'size-desc') return [...list].sort((a, b) => bySize(b) - bySize(a) || a.name.localeCompare(b.name));
  return list; // 'type': the load order (heroes first, then creature types A-Z)
}

const filteredSprites = () => sortSprites(state.sprites.filter((s) => matches(s)));
const activeFilterCount = () => FACETS.reduce((n, f) => n + state.filters[f.key].length, 0);

// Values of one facet with how many minis each would show, given every *other* active filter.
function facetValues(f) {
  const counts = new Map();
  for (const s of state.sprites) {
    const v = f.of(s);
    if (v == null || !matches(s, f.key)) continue;
    counts.set(v, (counts.get(v) || 0) + 1);
  }
  for (const v of state.filters[f.key]) if (!counts.has(v)) counts.set(v, 0);
  const order = f.key === 'sizes' ? (a, b) => SIZE_ORDER.indexOf(a) - SIZE_ORDER.indexOf(b)
    : f.key === 'types' ? (a, b) => (a === 'Heroes' ? -1 : b === 'Heroes' ? 1 : a.localeCompare(b))
      : (a, b) => a.localeCompare(b);
  return [...counts.entries()].sort((a, b) => order(a[0], b[0]));
}

function toggleFilter(key, value) {
  const list = state.filters[key];
  const i = list.indexOf(value);
  if (i >= 0) list.splice(i, 1);
  else list.push(value);
  refreshFilters();
}
function clearFilters() {
  for (const f of FACETS) state.filters[f.key] = [];
  state.search = '';
  $('#search').value = '';
  $('#lib-search').value = '';
  refreshFilters();
}
function refreshFilters() {
  renderFilters();
  renderList();
  if (!$('#library').classList.contains('hidden')) renderLibrary();
}

// Sidebar: type chips, size chips, race / class (folded away), active filters, sort, view and the library.
const SIZE_SHORT = { tiny: 'T', small: 'S', medium: 'M', large: 'L', huge: 'H', gargantuan: 'G' };
function chipRow(f, values, { short = false } = {}) {
  return values.map(([v, n]) => `<button class="chip ${state.filters[f.key].includes(v) ? 'active' : ''} ${n ? '' : 'empty'}" data-facet="${f.key}" data-v="${esc(v)}" title="${esc(facetName(f, v))} (${n})">${short ? `<b>${SIZE_SHORT[v] || esc(v)}</b>` : esc(facetName(f, v))}<i>${n}</i></button>`).join('');
}
function renderTabs() {
  const mine = state.sprites.filter((s) => s.source === 'custom').length;
  $$('#lib-tabs [data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === state.tab));
  $('#tab-lib-n').textContent = state.sprites.length - mine;
  $('#tab-mine-n').textContent = mine;
  $('#mine-actions').classList.toggle('hidden', state.tab !== 'mine');
}
function setTab(tab) {
  if (state.tab === tab) return;
  state.tab = tab;
  renderTabs();
  refreshFilters();
}
function renderFilters() {
  renderTabs();
  const shown = state.sprites.filter((s) => matches(s)).length;
  const total = state.sprites.length;
  const el = $('#filters');
  const [types, sizes, races, classes] = FACETS;
  const heroFacets = state.filters.races.length + state.filters.classes.length;
  const tags = FACETS.flatMap((f) => state.filters[f.key].map((v) => `<button class="tag" data-untag="${f.key}" data-v="${esc(v)}" title="Remove this filter">${esc(facetName(f, v))}${ico('x')}</button>`));
  if (state.spoolMatch) tags.unshift(`<button class="tag spool-tag" data-spool-off title="Stop matching my spools">My spools${ico('x')}</button>`);
  const moreValues = [races, classes].map((f) => [f, facetValues(f)]).filter(([, v]) => v.length);
  const label = (f) => `<div class="filter-label"><span>${f.label}</span>${state.filters[f.key].length ? `<button class="link" data-clear-facet="${f.key}">clear</button>` : ''}</div>`;
  // Type and Size fold away: the heading toggles them, and shows how many are picked while folded
  const foldLabel = (f) => {
    const n = state.filters[f.key].length, folded = state.fold?.[f.key];
    return `<div class="filter-label"><button class="fold-btn" data-fold="${f.key}" aria-expanded="${!folded}" title="${folded ? 'Show' : 'Hide'} ${f.label.toLowerCase()} filters">${ico('chevron-right', `chev-ico ${folded ? '' : 'open'}`)}<span>${f.label}</span>${folded && n ? ` <span class="count-dot">${n}</span>` : ''}</button>${n ? `<button class="link" data-clear-facet="${f.key}">clear</button>` : ''}</div>`;
  };
  const sortOpt = (v, t) => `<option value="${v}" ${state.sort === v ? 'selected' : ''}>${t}</option>`;
  el.innerHTML = `
    ${foldLabel(types)}
    ${state.fold?.types ? '' : `<div class="chip-row wrap type-row">${chipRow(types, facetValues(types))}</div>`}
    ${foldLabel(sizes)}
    ${state.fold?.sizes ? '' : `<div class="chip-row size-row">${chipRow(sizes, facetValues(sizes), { short: true })}</div>`}
    ${moreValues.length ? `<details class="more-filters" ${state.moreFilters || heroFacets ? 'open' : ''}>
      <summary title="Filter heroes by race and class">${ico('chevron-right', 'chev-ico')}<span>Race and class</span>${heroFacets ? ` <span class="count-dot">${heroFacets}</span>` : ''}</summary>
      ${moreValues.map(([f, v]) => `${label(f)}<div class="chip-row wrap">${chipRow(f, v)}</div>`).join('')}
    </details>` : ''}
    ${tags.length ? `<div class="tags">${tags.join('')}<button class="tag clear" data-clear-filters>Clear all</button></div>` : ''}
    <div class="list-bar">
      <span class="result-count"><b>${shown}</b> ${shown === total ? 'minis' : `of ${total}`}</span>
      <select data-sort title="Sort">${sortOpt('type', 'By type')}${sortOpt('name', 'A–Z')}${sortOpt('size-asc', 'Smallest')}${sortOpt('size-desc', 'Biggest')}</select>
      <div class="view-toggle" role="group" aria-label="View">
        <button class="${state.view === 'grid' ? 'on' : ''}" data-view-mode="grid" title="Show as tiles" aria-label="Tiles">${ico('layout-grid')}</button>
        <button class="${state.view === 'list' ? 'on' : ''}" data-view-mode="list" title="Show as a list" aria-label="List">${ico('list')}</button>
      </div>
    </div>`;
  $('#search-count').textContent = state.search ? `${shown}` : '';
  $('#search-clear').classList.toggle('hidden', !state.search);
}

// ---------------------------------------------------------------- library (full screen)
const libObserver = new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    libObserver.unobserve(e.target);
    const s = state.sprites.find((x) => x.id === e.target.dataset.id);
    if (!s) continue;
    drawSprite(e.target, s, thumbColors(s), 'front', { scale: 3 });
    e.target.classList.add('drawn');
  }
}, { rootMargin: '400px' });

// ---------------------------------------------------------------- photo mode
let photo = null;
function openPhoto(locationId) {
  if (!photo) {
    photo = new PhotoMode($('#photo'), {
      sprites: () => state.sprites,
      categoryOf,
      drawThumb: (c, s) => drawSprite(c, s, thumbColors(s), 'front', { scale: 2 }),
      makeMini: (id) => {
        const s = state.sprites.find((x) => x.id === id);
        if (!s) return null;
        const colors = thumbColors(s);
        return assembleMini({ sprite: s, colors, build: { ...state.build, size: s.size || 'medium', mirror: false, scalePct: 100 }, base: { ...state.base, decor: [] }, separate: false, layFlat: false });
      },
    });
  }
  if (locationId) photo.setLocation(locationId);
  photo.show(state.spriteId);
}

function openLibrary() {
  $('#library').classList.remove('hidden');
  document.body.classList.add('lib-open');
  $('#lib-search').value = state.search;
  $('#lib-sort').value = state.sort;
  renderLibrary();
  $('#lib-search').focus();
}
function closeLibrary() {
  $('#library').classList.add('hidden');
  document.body.classList.remove('lib-open');
  document.querySelector(`.mini-item[data-id="${state.spriteId}"]`)?.scrollIntoView({ block: 'nearest' });
}

function renderLibrary() {
  const list = filteredSprites();
  $('#lib-count').textContent = list.length === state.sprites.length ? `${list.length} minis` : `${list.length} of ${state.sprites.length} minis`;
  const facets = $('#lib-facets');
  const scroll = facets.scrollTop;
  facets.innerHTML = FACETS.map((f) => {
    const values = facetValues(f);
    if (!values.length) return '';
    const n = state.filters[f.key].length;
    return `<div class="facet"><div class="facet-head"><h3>${f.label}${n ? ` <span class="count-dot">${n}</span>` : ''}</h3>${n ? `<button class="link" data-clear-facet="${f.key}">clear</button>` : ''}</div>
      <div class="facet-chips">${values.map(([v, c]) => `<button class="chip ${state.filters[f.key].includes(v) ? 'active' : ''} ${c ? '' : 'empty'}" data-facet="${f.key}" data-v="${esc(v)}">${esc(facetName(f, v))}<i>${c}</i></button>`).join('')}</div></div>`;
  }).join('');
  facets.scrollTop = scroll;
  const tags = FACETS.flatMap((f) => state.filters[f.key].map((v) => `<button class="tag" data-untag="${f.key}" data-v="${esc(v)}" title="Remove this filter">${esc(facetName(f, v))}${ico('x')}</button>`));
  if (state.search) tags.unshift(`<button class="tag" data-clear-search title="Clear search">“${esc(state.search)}”${ico('x')}</button>`);
  if (state.spoolMatch) tags.unshift(`<button class="tag spool-tag" data-spool-off title="Stop matching my spools">Prints with my spools${ico('x')}</button>`);
  if (state.spoolPreview) tags.unshift('<span class="tag spool-tag static">Shown in my spools</span>');
  $('#lib-active').innerHTML = `<span class="result-count"><b>${list.length}</b> ${list.length === state.sprites.length ? 'minis' : `of ${state.sprites.length} minis`}</span>${tags.join('')}${tags.length ? '<button class="tag clear" data-clear-filters>Clear all</button>' : '<span class="hint">Pick filters on the left to narrow it down</span>'}`;
  const grid = $('#lib-grid');
  grid.innerHTML = '';
  if (!list.length) {
    grid.innerHTML = '<p class="hint lib-empty">No minis match these filters.</p>';
    return;
  }
  const frag = document.createDocumentFragment();
  let lastGroup = null;
  for (const s of list) {
    const g = categoryOf(s) === 'Heroes' ? 'Heroes' : categoryOf(s);
    if (state.sort === 'type' && g !== lastGroup) {
      lastGroup = g;
      const h = document.createElement('h3');
      h.className = 'lib-group';
      h.innerHTML = `${esc(g)} <span class="n">${list.filter((x) => categoryOf(x) === g).length}</span>`;
      frag.appendChild(h);
    }
    const card = document.createElement('button');
    card.className = `lib-card ${s.id === state.spriteId ? 'active' : ''}`;
    card.dataset.pick = s.id;
    const c = document.createElement('canvas');
    c.dataset.id = s.id;
    libObserver.observe(c);
    const size = sizeById(s.size || 'medium');
    card.appendChild(c);
    card.insertAdjacentHTML('beforeend', `<b>${esc(s.name)}</b><small>${esc([s.race || s.category, s.class].filter(Boolean).join(', ') || 'Mini')}</small>${size.id !== 'medium' ? `<span class="badge small-size">${size.label}</span>` : ''}${plateTick(s.id)}`);
    frag.appendChild(card);
  }
  grid.appendChild(frag);
}

// List thumbnails are drawn when they scroll into view (there can be hundreds of minis).
const thumbObserver = new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    thumbObserver.unobserve(e.target);
    const s = state.sprites.find((x) => x.id === e.target.dataset.id);
    if (!s) continue;
    drawSprite(e.target, s, thumbColors(s), 'front', { scale: 3 });
    e.target.classList.add('drawn');
  }
}, { rootMargin: '300px' });

function renderList() {
  const list = filteredSprites();
  const groups = new Map();
  for (const s of list) {
    const g = state.sort !== 'type' ? 'Results' : s.source === 'custom' ? 'Your sprites' : s.category || s.race || 'Other';
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(s);
  }
  const el = $('#mini-list');
  el.classList.toggle('grid', state.view === 'grid');
  el.innerHTML = '';
  if (!list.length) {
    el.innerHTML = state.tab === 'mine' && !state.sprites.some((s) => s.source === 'custom')
      ? `<div class="empty-state"><b>No designs yet</b><p class="hint">Draw a mini from scratch or upload a pixel-art PNG.</p><div class="btn-row center"><button class="btn small mango icon-text" data-new-sprite>${ico('plus')}<span>Draw</span></button><button class="btn small icon-text" data-upload-sprite>${ico('upload')}<span>Upload PNG</span></button></div></div>`
      : state.spoolMatch && !state.spoolPreview
        ? '<div class="empty-state"><b>No minis come in these colours</b><p class="hint">None of them already use your 4 spools. Try Loose, change a spool, or use Preview spools to recolour minis with them.</p><button class="btn small" data-clear-filters>Clear filters</button></div>'
        : '<div class="empty-state"><b>No minis match</b><p class="hint">Try fewer filters or another word.</p><button class="btn small" data-clear-filters>Clear filters</button></div>';
  }
  for (const [g, items] of groups) {
    const lab = document.createElement('div');
    lab.className = 'group-label';
    lab.textContent = g;
    el.appendChild(lab);
    for (const s of items) {
      const b = document.createElement('button');
      b.className = `mini-item ${s.id === state.spriteId ? 'active' : ''}`;
      b.dataset.id = s.id;
      const c = document.createElement('canvas');
      c.dataset.id = s.id;
      thumbObserver.observe(c);
      const size = sizeById(s.size || 'medium');
      b.appendChild(c);
      b.insertAdjacentHTML('beforeend', `<div class="meta"><b>${esc(s.name)}</b><small>${esc([s.race || s.category, s.class].filter(Boolean).join(', '))}</small></div>
        ${s.source === 'custom' ? '<span class="badge custom">Yours</span>' : ''}${size.id !== 'medium' ? `<span class="badge small-size">${size.label}</span>` : ''}${plateTick(s.id)}`);
      el.appendChild(b);
    }
  }
}

// Only the selected mini's thumbnail changes when recoloring.
function refreshActiveThumb() {
  const c = document.querySelector(`.mini-item[data-id="${state.spriteId}"] canvas`);
  if (c) { drawSprite(c, sprite(), state.colors, 'front', { scale: 3 }); c.classList.add('drawn'); }
}

let urlTimer;
function writeUrlSoon() {
  clearTimeout(urlTimer);
  urlTimer = setTimeout(writeUrl, 250);
}

function renderThemes() {
  const s = sprite();
  const el = $('#themes');
  const themes = s?.themes || [];
  el.innerHTML = themes.map((t) => {
    const plan = slotPlan(s, state.maxSlots, t.id);
    return `<button class="theme ${state.themeId === t.id ? 'active' : ''}" data-theme="${t.id}"><b>${esc(t.name)}</b><span class="dots">${plan.slots.map((c) => `<i style="background:${resolveColor(c).hex}"></i>`).join('')}</span></button>`;
  }).join('') || '<p class="hint">No preset themes for this sprite.</p>';
}

function slotUsers(slot) {
  const s = sprite();
  if (!s || !mini || mini.sprite !== s) return []; // mini not rebuilt yet for this sprite
  const used = new Set([...mini.vox.used].map((i) => s.parts[i].id));
  const out = s.parts.filter((p) => used.has(p.id) && (state.assign[p.id] ?? 0) === slot).map((p) => p.label || p.id);
  if (mini.hasBase && (state.assign[BASE_KEY] ?? 0) === slot) out.push('Stand');
  return out;
}

function renderSlotBar() {
  const bar = $('#slotbar');
  bar.innerHTML = state.slotColors.map((ref, i) => {
    const c = resolveColor(ref);
    const n = slotUsers(i).length;
    return `<button class="slotbtn ${popMode === 'slot' && popSlot === i ? 'active' : ''}" data-slot="${i}" title="T${i + 1}: ${esc(c.name)} - ${n} part${n === 1 ? '' : 's'}">
      <span class="big-sw" style="background:${c.hex}"></span><b>T${i + 1}</b><small>${esc(c.name)}</small></button>`;
  }).join('');
  const used = new Set(Object.entries(state.assign).filter(([k]) => k === BASE_KEY || sprite()?.parts.some((p) => p.id === k)).map(([, v]) => v)).size;
  $('#color-count').textContent = `${used} of ${state.maxSlots} slots used`;
}

function renderDesigns() {
  const s = sprite();
  const mine = state.designs.filter((d) => d.spriteId === s?.id);
  $('#designs').innerHTML = mine.length
    ? mine.map((d) => `<div class="design ${state.designId === d.id ? 'active' : ''}" data-design="${d.id}"><span class="dots">${d.slots.slice(0, state.maxSlots).map((c) => `<i style="background:${resolveColor(c).hex}"></i>`).join('')}</span><span>${esc(d.name)}</span><button class="x" data-del-design="${d.id}" title="Delete these saved colours" aria-label="Delete">${ico('trash-2')}</button></div>`).join('')
    : '<p class="hint">Change the colours, then press Save to keep them here. Reset brings back the originals.</p>';
}

function renderParts() {
  const s = sprite();
  if (!s || !mini) return;
  const used = new Set([...mini.vox.used].map((i) => s.parts[i].id));
  const chips = (key) => state.slotColors.map((ref, i) => `<i class="chip-sw ${(state.assign[key] ?? 0) === i ? 'on' : ''}" data-chip="${i}" title="T${i + 1} ${esc(resolveColor(ref).name)}" style="background:${resolveColor(ref).hex}"></i>`).join('');
  const rows = [];
  let lastGroup = null;
  for (const p of s.parts) {
    if (!used.has(p.id)) continue;
    if (p.group && p.group !== lastGroup) { rows.push(`<div class="part-group">${esc(p.group)}</div>`); lastGroup = p.group; }
    const c = resolveColor(state.colors[p.id]);
    rows.push(`<div class="part ${state.selectedPart === p.id ? 'active' : ''}" data-part="${p.id}" role="button" tabindex="0">
      <span class="sw" style="background:${c.hex}"></span><b>${esc(p.label || p.id)}</b><span class="chips">${chips(p.id)}</span></div>`);
  }
  if (mini.hasBase) {
    const c = resolveColor(state.colors[BASE_KEY]);
    rows.push(`<div class="part-group">Stand</div><div class="part ${state.selectedPart === 'base' ? 'active' : ''}" data-part="base" role="button" tabindex="0">
      <span class="sw" style="background:${c.hex}"></span><b>Base</b><span class="chips">${chips(BASE_KEY)}</span></div>`);
  }
  $('#parts').innerHTML = rows.join('');
  renderSlotBar();
}

function renderArt() {
  const s = sprite();
  if (!s) return;
  const hl = state.selectedPart && state.selectedPart !== 'base' ? state.selectedPart : null;
  drawSprite($('#art-front'), s, state.colors, 'front', { scale: 4, mirror: state.build.mirror, highlight: hl });
  drawSprite($('#art-back'), s, state.colors, 'back', { scale: 4, mirror: state.build.mirror, highlight: hl });
}

function renderSizeCard() {
  if (!mini) return;
  const d = mini.vox.dims;
  const total = d.heightMm + (mini.hasBase ? mini.baseTop : 0);
  $('#size-card').innerHTML = `<div class="cls">${mini.size.label} base</div>
    <div class="big">${mini.hasBase ? `Ø ${fmt(mini.baseMm)} mm` : 'No base'}</div>
    <div class="big">${fmt(d.heightMm)} mm tall</div>
    <small>${fmt(mini.vox.pixelMm, 2)} mm / pixel</small>
    <small>${fmt(total)} mm tall with stand</small>`;
  const s = sprite();
  $('#mini-name').textContent = s.name;
  $('#mini-sub').textContent = [s.race || s.category, s.class, mini.size.label].filter(Boolean).join(', ');
}

function renderSizeSeg() {
  $('#size-seg').innerHTML = SIZES.map((z) => `<button data-v="${z.id}" class="${state.build.size === z.id ? 'active accent' : ''}" title="${z.note}">${z.label}<small>Ø${fmt(z.baseMm)}</small></button>`).join('');
}

function currentPlan(minis = mini ? [mini] : []) {
  const hexes = minis.flatMap((m) => m.usedHexes());
  const weights = {};
  for (const m of minis) for (const [hex, n] of Object.entries(m.colorAreas())) weights[hex] = (weights[hex] || 0) + n;
  const overrides = {};
  if (minis.length === 1 && (minis[0] === mini || minis[0].onScreen)) state.slotColors.forEach((ref, i) => { overrides[resolveColor(ref).hex] = i + 1; });
  return planFilaments(hexes, { maxSlots: state.maxSlots, overrides, weights });
}

// What the viewer shows: the chosen colours, or (when colours were merged to
// fit the printer's slots) exactly what will come out of the printer.
function displayHex(hex, plan) {
  if (!state.previewPrinted || !plan.merged.length) return hex;
  return plan.filaments[plan.map[hex] - 1]?.hex || hex;
}

function pushViewerColors() {
  const s = sprite();
  if (!s || !mini) return;
  const plan = currentPlan();
  const partHex = {};
  for (const p of s.parts) partHex[p.id] = displayHex(resolveColor(state.colors[p.id]).hex, plan);
  const decorHex = {};
  for (const x of mini.decor) for (const idx of x.vox.used) decorHex[`decor:${x.slot}:${x.sprite.parts[idx].id}`] = mini.decorColor(x, idx).hex;
  viewer.setColors(partHex, displayHex(resolveColor(state.colors[BASE_KEY]).hex, plan), decorHex);
}

function renderSlots() {
  if (!mini) return;
  const minis = state.exportPlate && state.queue.length ? exportMinis() : [mini];
  const plan = currentPlan(minis);
  let html;
  if (minis.length === 1) {
    html = state.slotColors.map((ref, i) => {
      const c = resolveColor(ref);
      const users = slotUsers(i);
      return `<div class="slot"><span class="n">${i + 1}</span><span class="sw" style="background:${users.length ? c.hex : 'transparent'}"></span>
        <div class="info"><b>${users.length ? esc(c.name) : `${esc(c.name)} (unused)`}</b><small>${esc(users.join(', ') || '—')}</small></div></div>`;
    }).join('');
    html += '<p class="hint">Change filaments in step 2 (Colors). Load your ACE slots in this order.</p>';
  } else {
    html = plan.filaments.map((f) => `<div class="slot"><span class="n">${f.slot}</span><span class="sw" style="background:${f.unused ? 'transparent' : f.hex}"></span><div class="info"><b>${f.unused ? 'Empty' : esc(f.name)}</b><small>plate</small></div></div>`).join('');
    if (plan.merged.length) html += `<div class="merge-note">The minis on this plate use more than ${state.maxSlots} colors together, so these print in the nearest loaded color: ${plan.merged.map((m) => `${esc(resolveColor(m.from).name)} → ${esc(resolveColor(m.into).name)}`).join(', ')}.</div>`;
  }
  $('#slots').innerHTML = html;
}

function renderPrintability() {
  if (!mini) return;
  const el = $('#printability');
  const issues = [];
  if (mini.vox.overhangs.length) issues.push(`${mini.vox.overhangs.length} pixel${mini.vox.overhangs.length > 1 ? 's' : ''} hang in mid-air when printed standing (consider supports, or edit the sprite)`);
  if (mini.vox.pixelMm < 0.6) issues.push('Pixels under 0.6 mm are below what a 0.4 mm nozzle draws crisply');
  const d = mini.vox.dims;
  const ok = !issues.length;
  el.className = `printability ${ok ? '' : 'warn'}`;
  el.innerHTML = ok
    ? `✓ Prints standing up without supports. ${fmt(d.widthMm)} × ${fmt(d.depthMm)} × ${fmt(d.heightMm)} mm figure.`
    : `⚠ ${issues.join('<br>⚠ ')}`;
}

function renderPrintPanel() {
  renderSizeSeg();
  $('#scale').value = state.build.scalePct;
  $('#scale-out').textContent = `${state.build.scalePct}%`;
  $$('#base-style button').forEach((b) => b.classList.toggle('active', b.dataset.v === state.base.style));
  $$('#print-mode button').forEach((b) => b.classList.toggle('active', (b.dataset.v === 'separate') === state.separate));
  $('#separate-hint').classList.toggle('hidden', !state.separate);
  const twoJobs = printsSeparately();
  $('#open-slicer-label').textContent = twoJobs ? 'Open figure in Anycubic Slicer' : 'Open in Anycubic Slicer';
  $('#btn-open-slicer-stand').classList.toggle('hidden', !twoJobs);
  if (state.step === 'print') $('#btn-next-step').textContent = twoJobs ? 'Open figure in Anycubic Slicer' : 'Open in Anycubic Slicer';
  $('[data-export="3mf"]').classList.toggle('hidden', twoJobs);
  $('[data-export="3mf-figure"]').classList.toggle('hidden', !twoJobs);
  $('[data-export="3mf-stand"]').classList.toggle('hidden', !twoJobs);
  const sealed = state.base.magnet && state.base.magnetMode !== 'open';
  const standNote = sealed ? 'Its own print job · magnet pause included' : 'Its own print job';
  $('#open-stand-note').textContent = standNote;
  $('#dl-stand-note').textContent = `Kobra 3 project, ${standNote.toLowerCase()}`;
  // combo: every figure beside its own stand on one plate, one job (the magnet pause covers the whole plate)
  const src = comboSources();
  const combo = src.some((m) => m.base?.style !== 'none') && (state.separate || state.queue.length > 0);
  const comboSealed = src.some((m) => m.base?.style !== 'none' && m.base?.magnet && m.base?.magnetMode !== 'open');
  $('#btn-open-slicer-combo').classList.toggle('hidden', !combo);
  $('[data-export="3mf-combo"]').classList.toggle('hidden', !combo);
  $('#btn-open-slicer-combo span').textContent = state.queue.length ? `Open whole plate: ${src.length} figure${src.length > 1 ? 's' : ''} + stands` : 'Open figure + stand together';
  $('#open-combo-note').textContent = comboSealed ? 'One plate · pauses for the magnets' : 'One plate, one print job';
  $('#dl-combo-note').textContent = `${state.queue.length ? `Every mini on the plate` : 'Kobra 3 project'}, one plate${comboSealed ? ', magnet pause' : ''}`;
  $('#lay-flat-row').classList.toggle('hidden', !state.separate);
  $('.decor-open').classList.toggle('hidden', state.base.style === 'none');
  $('#btn-open-slicer-decor').classList.toggle('hidden', !hasDecor());
  $('#btn-open-slicer-everything').classList.toggle('hidden', !hasDecor());
  $('[data-export="3mf-everything"]').classList.toggle('hidden', !hasDecor());
  if (hasDecor() && mini && !state.queue.length) {
    const n = new Set([...mini.usedHexes(), ...mini.decorHexes()]).size;
    $('#open-everything-note').textContent = n > state.maxSlots ? `One plate · ${n} colours together, so some merge` : `One plate · fits your ${state.maxSlots} filaments`;
  } else $('#open-everything-note').textContent = 'Every mini on the plate with its stand and decorations';
  $('[data-export="3mf-decor"]').classList.toggle('hidden', !hasDecor());
  renderDecorJobs();
  $('#decor-open-label').textContent = decorList().length ? `Decorate the base (${decorList().length} of ${MAX_DECOR})` : 'Decorate the base';
  $('#flat-tip').classList.toggle('hidden', state.separate && state.layFlat);
  $('#lay-flat').checked = state.layFlat;
  $$('#back-mode button').forEach((b) => b.classList.toggle('active', (b.dataset.v === 'raised') === (state.build.backReliefVoxels > 0)));
  $('#magnet').checked = state.base.magnet;
  $('#magnet-fields').classList.toggle('hidden', !state.base.magnet);
  $('#magnet-d').value = state.base.magnetDiameter;
  $('#magnet-h').value = state.base.magnetDepth;
  $$('#magnet-mode button').forEach((b) => b.classList.toggle('active', b.dataset.v === (state.base.magnetMode || 'sealed')));
  const pz = mini?.base?.pauseZ;
  $('#magnet-hint').innerHTML = !state.base.magnet ? ''
    : pz ? `⏸ Pause at <b>Z ${fmt(pz, 1)} mm</b> (already set in the 3MF), drop the magnet in, resume. Stand ${fmt(mini.baseTop, 1)} mm tall.`
    : 'Pocket opens underneath: glue the magnet in after printing.';
  $('#core').value = state.build.coreVoxels;
  $('#core-out').textContent = `${fmt(state.build.coreVoxels * (mini?.vox.depthMm || 0.8))} mm`;
  $('#relief').value = state.build.reliefVoxels;
  $('#relief-out').textContent = `${fmt(state.build.reliefVoxels * (mini?.vox.depthMm || 0.8))} mm`;
  $('#color-depth').value = state.build.colorDepth;
  $('#color-depth-out').textContent = `${state.build.colorDepth} px`;
  $$('#outline-mode button').forEach((b) => b.classList.toggle('active', b.dataset.v === state.build.outlineMode));
  $('#lifts').checked = state.build.lifts;
  $('#clearance').value = state.base.clearance;
  $('#clearance-out').textContent = `${fmt(state.base.clearance, 2)} mm`;
  $('#slots-count').value = String(state.maxSlots);
  $('#export-plate').checked = state.exportPlate;
  renderQueue();
}

function renderQueue() {
  const el = $('#queue');
  if (!state.queue.length) { el.innerHTML = '<div class="queue-empty">Plate is empty - exports use the current mini.</div>'; return; }
  el.innerHTML = '';
  state.queue.forEach((q, i) => {
    const s = state.sprites.find((x) => x.id === q.spriteId);
    if (!s) return;
    const row = document.createElement('div');
    row.className = 'queue-item';
    const c = document.createElement('canvas');
    drawSprite(c, s, q.colors, 'front', { scale: 1 });
    row.appendChild(c);
    row.insertAdjacentHTML('beforeend', `<span>${esc(s.name)} <small class="muted">${sizeById(q.build.size).label}${q.separate ? ', two pieces' : ''}</small></span><button data-load="${i}" title="Open this mini with its plate settings" aria-label="Open">${ico('pencil')}</button><button data-del="${i}" title="Take it off the plate" aria-label="Remove">${ico('trash-2')}</button>`);
    el.appendChild(row);
  });
}

function renderSteps() {
  $$('.step').forEach((b) => b.classList.toggle('active', b.dataset.step === state.step));
  $$('.panel').forEach((p) => p.classList.toggle('active', p.dataset.panel === state.step));
  const next = { mini: 'Next: paint it', colors: 'Next: print it', print: printsSeparately() ? 'Open figure in Anycubic Slicer' : 'Open in Anycubic Slicer', base: 'Done decorating' };
  $('#btn-next-step').textContent = next[state.step];
  if (state.step === 'base') renderDecor();
  else viewer.highlightDecor(null);
}

function renderTools() {
  $('#t-table').classList.toggle('on', state.table);
  $('#t-die').classList.toggle('on', state.die);
  $('#t-spin').classList.toggle('on', state.spin);
  $('#t-explode').classList.toggle('on', state.explode);
  $('#t-mirror').classList.toggle('on', state.build.mirror);
  $('#t-pick').classList.toggle('on', state.pickMode);
  $('#t-pick i').style.background = state.pickMode && state.paintSlot !== null ? resolveColor(state.slotColors[state.paintSlot]).hex : '';
  viewer.setTable(state.table);
  viewer.setDie(state.die);
  viewer.turntable = state.spin;
}

function renderAll() {
  renderSteps();
  renderSpools();
  renderFilters();
  renderList();
  renderThemes();
  renderDesigns();
  renderParts();
  renderArt();
  renderPrintPanel();
  renderTools();
  renderSizeCard();
  renderSlots();
}

// ---------------------------------------------------------------- color popover
let popPart = null;
let popSlot = null;
let popMode = null; // 'part' | 'slot'

function openPopover(partId) {
  popMode = 'part';
  popPart = partId;
  const key = partId === 'base' ? BASE_KEY : partId;
  popSlot = state.assign[key] ?? 0;
  state.selectedPart = partId;
  viewer.setSelected(partId);
  fillPopover();
}

function openSlotPopover(slot) {
  popMode = 'slot';
  popPart = null;
  popSlot = slot;
  state.selectedPart = null;
  viewer.setSelected(null);
  fillPopover();
}

function fillPopover() {
  const s = sprite();
  const cur = resolveColor(state.slotColors[popSlot]);
  const others = slotUsers(popSlot);
  if (popMode === 'part') {
    const label = popPart === 'base' ? 'Stand' : s.parts.find((p) => p.id === popPart)?.label || popPart;
    $('#pop-title').innerHTML = `${esc(label)} <small>T${popSlot + 1}, ${esc(cur.name)}</small>`;
    $('#pop-slots-wrap').classList.remove('hidden');
    $('#pop-slots').innerHTML = state.slotColors.map((ref, i) => `<button class="${i === popSlot ? 'on' : ''}" data-pick-slot="${i}"><i style="background:${resolveColor(ref).hex}"></i>T${i + 1}</button>`).join('');
  } else {
    $('#pop-title').innerHTML = `Filament T${popSlot + 1} <small>${esc(cur.name)}</small>`;
    $('#pop-slots-wrap').classList.add('hidden');
  }
  $('#pop-change-title').textContent = `Change T${popSlot + 1} (${cur.name})`;
  $('#pop-change-hint').textContent = others.length ? `Also changes: ${others.join(', ')}` : 'Nothing uses this filament yet.';
  const sw = (c) => `<button class="swatch ${c.hex === cur.hex ? 'active' : ''}" data-color="${c.id}" title="${esc(c.name)}" style="background:${c.hex}"></button>`;
  $('#pop-palette').innerHTML = FILAMENTS.map(sw).join('');
  const spools = getCustomFilaments();
  $('#pop-spools-wrap').classList.toggle('hidden', !spools.length);
  $('#pop-spools').innerHTML = spools.map(sw).join('');
  $('#pop-custom').value = cur.hex;
  const pop = $('#color-pop');
  pop.classList.remove('hidden');
  const stage = $('#stage').getBoundingClientRect();
  const h = pop.offsetHeight;
  pop.style.left = `${Math.max(60, stage.width - pop.offsetWidth - 180)}px`;
  pop.style.top = `${Math.max(64, Math.min(stage.height - h - 12, stage.height / 2 - h / 2))}px`;
  renderParts();
  renderArt();
}

function closePopover() {
  $('#color-pop').classList.add('hidden');
  popPart = null;
  popMode = null;
  popSlot = null;
  if ($('#slotbar')) renderSlotBar();
}

function onModelPick(partId) {
  if (partId?.startsWith('decor:')) return pickDecor(partId);
  if (state.pickMode) {
    if (!partId) return;
    const key = partId === 'base' ? BASE_KEY : partId;
    if (state.paintSlot === null) {
      state.paintSlot = state.assign[key] ?? 0;
      toast(`Picked T${state.paintSlot + 1} ${resolveColor(state.slotColors[state.paintSlot]).name} - click parts to use it`);
    } else {
      assignPart(partId, state.paintSlot);
    }
    renderTools();
    return;
  }
  if (!partId) { closePopover(); state.selectedPart = null; viewer.setSelected(null); renderParts(); renderArt(); return; }
  if (state.step === 'mini') { state.step = 'colors'; renderSteps(); writeUrl(); }
  openPopover(partId);
}

// ---------------------------------------------------------------- base decorations
// Little pieces (mushrooms, ...) on the stand round the figure: up to five places, two in front and
// three behind. They print as a job of their own, on their own 4 filaments, and clip into slots in
// the stand.
const decorList = () => state.base.decor || [];
// Every decoration starts in its own default colours (its parts' colours on T1-T4, part n on Tn) and
// keeps them until you change them; pieces saved before they had their own filaments fall back to the
// old shared set.
function decorDefaults(spr) {
  const fils = spr.parts.map((p) => p.color).slice(0, 4);
  while (fils.length < 4) fils.push(fils[0]);
  return { fils, assign: Object.fromEntries(spr.parts.map((p, i) => [p.id, Math.min(i, 3)])) };
}
const decorFils = (d = decorList().find((x) => x.slot === state.decorSlot)) =>
  (d?.fils?.length ? d.fils : state.base.decorSlots?.length ? state.base.decorSlots.slice(0, 4) : decorDefaults(decorById(d?.id) || DECOR[0]).fils);
const slotIndexOf = (i) => (i < 4 ? i : 0);
const decorColors = (d) => {
  const spr = decorById(d.id);
  const fils = decorFils(d);
  return Object.fromEntries(spr.parts.map((p) => [p.id, fils[slotIndexOf(d.assign?.[p.id] ?? 0)] || fils[0]]));
};

// Ways to put the decoration filaments on a piece's parts (outline on T1), closest to the piece's own
// colours first. Each new piece takes the next one, so a row of mushrooms comes out in different colours.
function decorVariants(spr, fils = decorDefaults(spr).fils) {
  const outline = 0;
  const parts = spr.parts.filter((p) => p.id !== 'outline');
  const others = fils.map((_, i) => i).filter((i) => i !== outline);
  const out = [];
  const walk = (pick) => {
    if (pick.length === parts.length) { out.push(pick.slice()); return; }
    // each part on its own filament while there are enough of them
    const free = others.filter((i) => !pick.includes(i));
    for (const i of free.length ? free : others) { pick.push(i); walk(pick); pick.pop(); }
  };
  if (others.length) walk([]);
  else out.push(parts.map(() => outline));
  const cost = (v) => v.reduce((c, i, n) => c + colorDistance(resolveColor(fils[i]).hex, resolveColor(parts[n].color).hex), 0);
  const seen = new Set();
  return out.filter((v) => { const k = v.join(); if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((a, b) => cost(a) - cost(b))
    .map((v) => ({ outline, ...Object.fromEntries(parts.map((p, n) => [p.id, v[n]])) }));
}

function setDecor(list) {
  const before = mini?.baseMm;
  state.base.decor = list;
  savePrefs();
  rebuild({ keepCamera: true });
  if (mini && mini.baseMm !== before) viewer.frame();
  renderDecor();
  renderPrintPanel();
  writeUrlSoon();
}

function addDecor(slot, id) {
  const spr = decorById(id);
  if (!spr || !slot) return;
  const { fils, assign } = decorDefaults(spr);
  setDecor([...decorList().filter((d) => d.slot !== slot), { slot, id, mirror: false, fils, assign }]);
}

function updateDecor(slot, patch) {
  setDecor(decorList().map((d) => (d.slot === slot ? { ...d, ...patch } : d)));
}

function openDecor(slot = null) {
  if (state.base.style === 'none') { state.base.style = 'stepped'; toast('Decorations need a stand, so the pixel stand is back on'); rebuild({ keepCamera: true }); }
  if (state.step !== 'base') state.stepBeforeBase = state.step;
  state.step = 'base';
  state.decorSlot = slot || state.decorSlot || DECOR_SLOTS.find((z) => !decorList().some((d) => d.slot === z.id))?.id || DECOR_SLOTS[0].id;
  closePopover();
  renderSteps();
  $('#sidebar').scrollTop = 0;
}

function closeDecor() {
  state.step = state.stepBeforeBase || 'print';
  renderSteps();
  renderPrintPanel();
  writeUrl();
}

function pickDecor(key) {
  const [, slot, partId] = key.split(':');
  const d = decorList().find((x) => x.slot === slot);
  if (state.pickMode && d) {
    // the eyedropper works on decorations too
    if (state.paintSlot === null) {
      state.paintSlot = slotIndexOf(d.assign?.[partId] ?? 0);
      toast(`Picked decoration T${state.paintSlot + 1} ${resolveColor(decorFils(d)[state.paintSlot]).name} - click parts to use it`);
    } else updateDecor(slot, { assign: { ...d.assign, [partId]: slotIndexOf(state.paintSlot) } });
    renderTools();
    return;
  }
  openDecor(slot);
}

function renderDecor() {
  const el = $('#decor-body');
  if (!el || state.step !== 'base') return;
  const list = decorList();
  const at = (id) => list.find((d) => d.slot === id);
  const sel = state.decorSlot;
  const slotBtn = (z) => {
    const d = at(z.id);
    const name = d ? decorById(d.id)?.name : null;
    return `<button class="decor-slot ${sel === z.id ? 'on' : ''} ${d ? 'filled' : ''}" data-decor-slot="${z.id}" title="${z.label}${name ? `: ${esc(name)}` : ' (empty)'}">`
      + `${d ? `<canvas data-decor-thumb="${z.id}"></canvas>` : ico('plus')}<small>${z.label}</small></button>`;
  };
  const back = DECOR_SLOTS.filter((z) => z.row === 'back');
  const front = DECOR_SLOTS.filter((z) => z.row === 'front');
  const d = at(sel);
  const z = DECOR_SLOTS.find((x) => x.id === sel);
  let edit;
  if (!z) edit = '<p class="hint">Pick a place on the stand above.</p>';
  else if (!d) {
    edit = `<div class="sec-head"><h3>Add to ${z.label.toLowerCase()}</h3></div>
      <div class="decor-picks">${DECOR.map((x) => `<button class="decor-pick" data-decor-add="${x.id}" title="Put a ${x.name.toLowerCase()} here"><canvas data-decor-pick="${x.id}"></canvas><b>${esc(x.name)}</b></button>`).join('')}</div>`;
  } else {
    const spr = decorById(d.id);
    const rows = spr.parts.map((p) => {
      const cur = slotIndexOf(d.assign?.[p.id] ?? 0);
      const chips = decorFils(d).map((ref, i) => {
        const c = resolveColor(ref);
        return `<button class="chip-sw ${i === cur ? 'on' : ''}" data-decor-part="${p.id}" data-decor-to="${i}" style="background:${c.hex}" title="Print the ${esc(p.label.toLowerCase())} in T${i + 1} ${esc(c.name)}" aria-label="T${i + 1} ${esc(c.name)}"></button>`;
      }).join('');
      return `<div class="part decor-part"><span class="sw" style="background:${resolveColor(decorFils(d)[cur]).hex}"></span><b>${esc(p.label)}</b><span class="chips">${chips}</span></div>`;
    }).join('');
    edit = `<div class="sec-head"><h3>${esc(spr.name)} · ${z.label.toLowerCase()}</h3></div>
      <div class="parts">${rows}</div>
      <div class="sec-head"><h3>This ${esc(spr.name.toLowerCase())}'s filaments</h3><button class="btn small icon-text" data-decor-act="match" title="Load the same 4 filaments as the mini">${ico('copy')}<span>Same as the mini</span></button></div>
      <div class="slotbar">${decorFils(d).map((ref, i) => { const c = resolveColor(ref); return `<button class="slotbtn ${state.decorPick === i ? 'active' : ''}" data-decor-fil="${i}" title="T${i + 1}: ${esc(c.name)} - click to change"><span class="big-sw" style="background:${c.hex}"></span><b>T${i + 1}</b><small>${esc(c.name)}</small></button>`; }).join('')}</div>
      ${state.decorPick !== null ? `<div class="spool-picker"><div class="spool-swatches">${[...FILAMENTS, ...getCustomFilaments()].map((f) => `<button class="swatch ${resolveColor(decorFils(d)[state.decorPick]).hex === f.hex ? 'active' : ''}" data-decor-set="${f.id}" style="background:${f.hex}" title="${esc(f.name)}"></button>`).join('')}</div></div>` : ''}
      <p class="hint">Each decoration has its own 4 filaments and can print on its own, so every piece can be a different set of colours.</p>
      ${list.length > 1 ? `<button class="btn small icon-text" data-decor-act="copyall" title="Give every decoration these 4 filaments">${ico('copy')}<span>Use these filaments on every decoration</span></button>` : ''}
      <div class="btn-row">
        <button class="btn small icon-text" data-decor-act="reset" title="Back to this piece's own colours">${ico('rotate-ccw')}<span>Default colours</span></button>
        <button class="btn small icon-text" data-decor-act="shuffle" title="Try the next colour arrangement">${ico('shuffle')}<span>Shuffle colours</span></button>
        <button class="btn small icon-text ${d.mirror ? 'on' : ''}" data-decor-act="mirror" title="Flip it left/right">${ico('flip-horizontal-2')}<span>Mirror</span></button>
        <button class="btn small icon-text" data-decor-act="remove" title="Take it off the stand">${ico('trash-2')}<span>Remove</span></button>
      </div>`;
  }
  const grew = mini && mini.baseMm > mini.size.baseMm + 0.01;
  el.innerHTML = `<div class="decor-map" role="group" aria-label="Places on the stand">
      <div class="decor-row">${back.map(slotBtn).join('')}</div>
      <div class="decor-fig"><canvas id="decor-fig" title="Your mini"></canvas></div>
      <div class="decor-row front">${front.map(slotBtn).join('')}</div>
    </div>
    <div class="decor-size"><b>${list.length}</b> of ${MAX_DECOR} places used · stand Ø <b>${fmt(mini?.baseMm || 0)} mm</b>${grew ? ` <span class="muted">(grew from ${fmt(mini.size.baseMm)} mm to fit)</span>` : ''}</div>
    ${edit}
    <div class="sec-head"><h3>Placement</h3><button class="btn small icon-text" data-decor-act="scatter" title="Scatter the pieces differently round the figure">${ico('dices')}<span>Shuffle placement</span></button></div>
    <div class="seg small">${DECOR_GAPS.map((g) => `<button class="${(state.base.decorGap ?? DEFAULT_DECOR_GAP) === g.mm ? 'active' : ''}" data-decor-gap="${g.mm}" title="${fmt(g.mm)} mm between the figure and the pieces">${g.label}</button>`).join('')}</div>
    <div class="btn-row">
      ${list.length < MAX_DECOR ? `<button class="btn small icon-text" data-decor-act="fill" title="Put this piece (or a mushroom) on every empty place, in its default colours">${ico('plus')}<span>Fill every place</span></button>` : ''}
      ${list.length ? `<button class="btn small icon-text ghost" data-decor-act="clear" title="Take every decoration off">${ico('x')}<span>Clear all</span></button>` : ''}
    </div>
    <p class="hint tip-box">Decorations print lying flat with a peg and clip into slots in the stand. In the Print step, open them all together or each one on its own.</p>`;
  const s = sprite();
  if (s) drawSprite($('#decor-fig', el), s, state.colors, 'front', { scale: 2, mirror: state.build.mirror });
  $$('[data-decor-thumb]', el).forEach((c) => { const x = at(c.dataset.decorThumb); drawSprite(c, decorById(x.id), decorColors(x), 'front', { scale: 3, mirror: x.mirror }); });
  $$('[data-decor-pick]', el).forEach((c) => {
    const spr = decorById(c.dataset.decorPick);
    drawSprite(c, spr, decorColors({ id: spr.id, ...decorDefaults(spr) }), 'front', { scale: 4 });
  });
  viewer.highlightDecor(sel);
}

function onDecorClick(e) {
  const slotBtn = e.target.closest('[data-decor-slot]');
  if (slotBtn) { state.decorSlot = slotBtn.dataset.decorSlot; return renderDecor(); }
  const add = e.target.closest('[data-decor-add]');
  if (add) return addDecor(state.decorSlot, add.dataset.decorAdd);
  const gap = e.target.closest('[data-decor-gap]');
  if (gap) { state.base.decorGap = +gap.dataset.decorGap; return setDecor(decorList().slice()); }
  if (e.target.closest('[data-decor-act="scatter"]')) { state.base.decorSeed = 1 + Math.floor(Math.random() * 99999); return setDecor(decorList().slice()); }
  const d = decorList().find((x) => x.slot === state.decorSlot);
  const fil = e.target.closest('[data-decor-fil]');
  if (fil) { state.decorPick = state.decorPick === +fil.dataset.decorFil ? null : +fil.dataset.decorFil; return renderDecor(); }
  const set = e.target.closest('[data-decor-set]');
  if (set && state.decorPick !== null && d) {
    const fils = decorFils(d).slice();
    fils[state.decorPick] = set.dataset.decorSet;
    state.decorPick = null;
    return updateDecor(d.slot, { fils });
  }
  const part = e.target.closest('[data-decor-part]');
  if (part && d) return updateDecor(d.slot, { assign: { ...d.assign, [part.dataset.decorPart]: +part.dataset.decorTo } });
  const act = e.target.closest('[data-decor-act]')?.dataset.decorAct;
  if (!act) return;
  if (act === 'fill') {
    const list = decorList().slice();
    const spr = decorById(d?.id || DECOR[0].id);
    for (const z of DECOR_SLOTS) if (!list.some((x) => x.slot === z.id)) list.push({ slot: z.id, id: spr.id, mirror: list.length % 2 === 1, ...decorDefaults(spr) });
    return setDecor(list);
  }
  if (act === 'clear') return setDecor([]);
  if (!d) return;
  if (act === 'match') {
    const fils = state.slotColors.slice(0, 4);
    while (fils.length < 4) fils.push(state.slotColors[0]);
    return updateDecor(d.slot, { fils });
  }
  if (act === 'reset') return updateDecor(d.slot, decorDefaults(decorById(d.id)));
  if (act === 'copyall') return setDecor(decorList().map((x) => ({ ...x, fils: decorFils(d).slice() })));
  if (act === 'remove') return setDecor(decorList().filter((x) => x.slot !== d.slot));
  if (act === 'mirror') return updateDecor(d.slot, { mirror: !d.mirror });
  if (act === 'shuffle') {
    const vars = decorVariants(decorById(d.id), decorFils(d));
    const i = vars.findIndex((v) => Object.keys(v).every((k) => v[k] === d.assign?.[k]));
    return updateDecor(d.slot, { assign: vars[(i + 1) % vars.length] });
  }
}

// Share links carry the decorations: place.id.assign (base 36 per part).flags (m = mirrored).filaments,
// one piece per ~ (older links had no filaments: they come from the ds list or the defaults)
function encodeDecor() {
  return decorList().map((d) => {
    const spr = decorById(d.id);
    return `${d.slot}.${d.id}.${spr.parts.map((p) => (d.assign?.[p.id] ?? 0).toString(36)).join('')}.${d.mirror ? 'm' : ''}.${decorFils(d).join(',')}`;
  }).join('~');
}
function decodeDecor(str, fallbackFils = null) {
  return String(str || '').split('~').filter(Boolean).flatMap((t) => {
    const [slot, id, a = '', m, f] = t.split('.');
    const spr = decorById(id);
    if (!spr || !DECOR_SLOTS.some((z) => z.id === slot)) return [];
    const fils = f ? f.split(',').filter(Boolean).slice(0, 4) : (fallbackFils || DEFAULT_DECOR_FILS).slice(0, 4);
    return [{ slot, id, mirror: m === 'm', fils, assign: Object.fromEntries(spr.parts.map((p, i) => [p.id, parseInt(a[i] || '0', 36) || 0])) }];
  });
}

// ---------------------------------------------------------------- exports
async function loadTemplate() {
  if (!template) template = await fetch('templates/kobra3-project-settings.json').then((r) => r.json());
  return template;
}

function exportMinis() {
  if (state.exportPlate && state.queue.length) {
    return state.queue.map((q) => {
      const s = state.sprites.find((x) => x.id === q.spriteId);
      return s && assembleMini({ sprite: s, colors: q.colors, build: q.build, base: q.base, separate: q.separate, layFlat: q.layFlat, decorSlots: q.base?.decorSlots });
    }).filter(Boolean);
  }
  return [mini];
}

const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
function exportName(minis) {
  return minis.length > 1 ? `retro-mango-plate-${minis.length}-minis` : `${slug(minis[0].sprite.name)}-${minis[0].size.id}${minis[0].separate ? '-separate' : ''}`;
}

function download(bytes, filename, type = 'application/octet-stream') {
  const blob = new Blob([bytes], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
}

// Figure and stand are separate print jobs whenever a mini is printed in two pieces.
function printsSeparately() {
  return state.exportPlate && state.queue.length ? state.queue.some((q) => q.separate) : state.separate;
}

// The combo plate: every mini on the plate (or the one on screen when the plate is empty), each as a
// figure beside its own stand. Minis queued in one piece are split too and print lying flat.
function comboSources() {
  if (state.queue.length) return state.queue.map((q) => ({ ...q, sprite: state.sprites.find((x) => x.id === q.spriteId) })).filter((q) => q.sprite);
  return [{ sprite: sprite(), colors: state.colors, build: state.build, base: state.base, separate: state.separate, layFlat: state.layFlat, onScreen: true }];
}
function comboMinis() {
  return comboSources().map((q) => {
    if (q.onScreen && q.separate) return mini;
    const m = assembleMini({ sprite: q.sprite, colors: q.colors, build: q.build, base: q.base, separate: true, layFlat: q.separate ? q.layFlat : true, decorSlots: q.base?.decorSlots });
    if (q.onScreen) m.onScreen = true;
    return m;
  });
}

// The decorations' filaments for a job: one piece keeps its own 4 in order; together they share a
// plan (colours beyond the printer's slots merge into the nearest, like a plate of minis).
function decorPlanFor(minis, onlySlot = null) {
  const overrides = {};
  const items = minis.length === 1 ? decorList().filter((d) => !onlySlot || d.slot === onlySlot) : [];
  const same = items.length && items.every((d) => decorFils(d).join() === decorFils(items[0]).join());
  if (same) decorFils(items[0]).forEach((ref, i) => { const h = resolveColor(ref).hex; if (!overrides[h]) overrides[h] = i + 1; });
  return planFilaments(minis.flatMap((m) => m.decorHexes(onlySlot)), { maxSlots: state.maxSlots, overrides });
}
// Print step: every decoration together (one job), or each one as its own job with its own filaments.
function renderDecorJobs() {
  const el = $('#decor-jobs');
  const plate = state.exportPlate && state.queue.length;
  const list = plate || state.base.style === 'none' ? [] : decorList();
  const hexes = new Set(list.flatMap((d) => Object.values(decorColors(d)).map((r) => resolveColor(r).hex)));
  $('#btn-open-slicer-decor span').textContent = list.length > 1 ? 'Open all decorations together' : 'Open decorations in Anycubic Slicer';
  $('#open-decor-note').textContent = plate ? 'Every decoration on the plate, one job'
    : hexes.size > state.maxSlots ? `One job · together they use ${hexes.size} colours, so some merge` : `One job · ${hexes.size} colour${hexes.size === 1 ? '' : 's'}`;
  if (list.length < 2) { el.innerHTML = ''; return; }
  el.innerHTML = `<p class="hint">Or print them one at a time, each with its own filaments:</p>` + list.map((d) => {
    const cols = [...new Set(Object.values(decorColors(d)))].map((r) => resolveColor(r));
    return `<div class="decor-job"><canvas data-dj="${d.slot}"></canvas>
      <div class="info"><b>${esc(decorLabel(d.slot))}</b><span class="mini-sw">${cols.map((c) => `<i style="background:${c.hex}" title="${esc(c.name)}"></i>`).join('')}</span></div>
      <button class="btn small" data-decor-open="${d.slot}" title="Open just this one in Anycubic Slicer">${ico('printer')}<span>Open</span></button>
      <button class="btn small icon" data-decor-dl="${d.slot}" title="Download just this one as a 3MF" aria-label="Download">${ico('download')}</button></div>`;
  }).join('');
  $$('[data-dj]', el).forEach((c) => { const d = list.find((x) => x.slot === c.dataset.dj); drawSprite(c, decorById(d.id), decorColors(d), 'front', { scale: 3, mirror: d.mirror }); });
}
// One plate with everything: every mini on the plate (or the one on screen) as figure + stand, plus all
// their decorations. The mini's filaments lead; decoration colours that don't fit merge into the nearest.
function everythingPlan(minis) {
  const hexes = [...minis.flatMap((m) => m.usedHexes()), ...minis.flatMap((m) => m.decorHexes())];
  const weights = {};
  for (const m of minis) for (const [hex, n] of Object.entries(m.colorAreas())) weights[hex] = (weights[hex] || 0) + n;
  for (const h of minis.flatMap((m) => m.decorHexes())) weights[h] = (weights[h] || 0) + 20;
  const overrides = {};
  if (!state.queue.length) state.slotColors.forEach((ref, i) => { overrides[resolveColor(ref).hex] = i + 1; });
  return planFilaments(hexes, { maxSlots: state.maxSlots, overrides, weights });
}
const hasDecor = () => (state.exportPlate && state.queue.length ? state.queue.some((q) => q.base?.decor?.length && q.base.style !== 'none') : decorList().length > 0 && state.base.style !== 'none');

async function build3mfBytes(kind = '3mf', only = 'all', minis = exportMinis(), decorSlot = null) {
  const plan = only === 'decor' ? decorPlanFor(minis, decorSlot) : only === 'everything' ? everythingPlan(minis) : currentPlan(minis);
  const thumb = await viewer.snapshot(512).catch(() => null);
  const tpl = kind === '3mf' ? await loadTemplate() : null;
  return { bytes: export3mf(minis, plan, { template: tpl, thumbnailPng: thumb, colored: state.maxSlots > 1, only, decorSlot }), minis, plan };
}
const decorLabel = (slot) => `${decorById(decorList().find((d) => d.slot === slot)?.id)?.name || 'Decoration'} (${(DECOR_SLOTS.find((z) => z.id === slot)?.label || slot).toLowerCase()})`;

async function doExport(kind, decorSlot = null) {
  if (!mini) return;
  try {
    const minis = decorSlot ? [mini] : exportMinis();
    const name = exportName(minis);
    if (kind === '3mf-everything') {
      const all = comboMinis();
      const { bytes } = await build3mfBytes('3mf', 'everything', all);
      download(bytes, `${exportName(all)}-everything.3mf`, 'model/3mf');
    } else if (kind === '3mf-decor') {
      const { bytes } = await build3mfBytes('3mf', 'decor', minis, decorSlot);
      download(bytes, `${name}-${decorSlot ? `decoration-${decorSlot}` : 'decorations'}.3mf`, 'model/3mf');
    } else if (kind === '3mf-combo') {
      const combo = comboMinis();
      const { bytes } = await build3mfBytes('3mf', 'all', combo);
      download(bytes, `${exportName(combo)}-combo.3mf`, 'model/3mf');
    } else if (kind === '3mf-figure' || kind === '3mf-stand') {
      const only = kind === '3mf-figure' ? 'figure' : 'stand';
      const { bytes } = await build3mfBytes('3mf', only);
      download(bytes, `${name}-${only}.3mf`, 'model/3mf');
    } else if (kind === '3mf' || kind === '3mf-plain') {
      const { bytes } = await build3mfBytes(kind);
      download(bytes, `${name}${kind === '3mf-plain' ? '-geometry' : ''}.3mf`, 'model/3mf');
    } else if (kind === 'stl-zip') {
      download(exportStlZip(minis, currentPlan(minis), decorPlanFor(minis)), `${name}-stl-set.zip`, 'application/zip');
    } else {
      const which = kind === 'stl-figure' ? 'figure' : kind === 'stl-base' ? 'base' : 'all';
      if (which === 'base' && minis.every((m) => !m.hasBase)) return toast('This mini has no base - pick a stand style first.', true);
      if (minis.length === 1) {
        download(exportStl(minis[0], which), `${name}${which === 'all' ? '' : `-${which}`}.stl`, 'model/stl');
      } else {
        download(makeZip(minis.map((m, i) => ({ name: `${String(i + 1).padStart(2, '0')}-${slug(m.sprite.name)}-${which}.stl`, data: exportStl(m, which) }))), `${name}-${which}-stls.zip`, 'application/zip');
      }
    }
    toast('Export ready ✓');
  } catch (e) {
    console.error(e);
    toast(`Export failed: ${e.message}`, true);
  }
}

async function openInSlicer(which = 'auto', decorSlot = null) {
  if (!mini) return;
  const combo = which === 'combo';
  const every = which === 'everything';
  const only = which === 'stand' ? 'stand' : which === 'decor' ? 'decor' : every ? 'everything' : combo ? 'all' : printsSeparately() ? 'figure' : 'all';
  if (!state.server) {
    // Static hosting: no local server to launch the slicer, so hand over the 3MF instead.
    await doExport(every ? '3mf-everything' : combo ? '3mf-combo' : only === 'all' ? '3mf' : `3mf-${only}`, decorSlot);
    toast('Downloaded - open the .3mf in Anycubic Slicer Next', false, 5000);
    return;
  }
  const btn = decorSlot ? $(`[data-decor-open="${decorSlot}"]`) : every ? $('#btn-open-slicer-everything') : $(combo ? '#btn-open-slicer-combo' : only === 'decor' ? '#btn-open-slicer-decor' : only === 'stand' ? '#btn-open-slicer-stand' : '#btn-open-slicer');
  btn.disabled = true;
  try {
    const { bytes, minis } = await build3mfBytes('3mf', only, combo || every ? comboMinis() : decorSlot ? [mini] : exportMinis(), decorSlot);
    const name = `${exportName(minis)}${every ? '-everything' : combo ? '-combo' : only === 'decor' ? (decorSlot ? `-decoration-${decorSlot}` : '-decorations') : only === 'all' ? '' : `-${only}`}`;
    const res = await fetch(`api/open-in-slicer?name=${encodeURIComponent(name)}`, { method: 'POST', body: bytes, headers: { 'Content-Type': 'application/octet-stream' } });
    const j = await res.json();
    if (j.ok) toast(every ? 'Opening the figure, stand and decorations on one plate in Anycubic Slicer Next…' : combo ? `Opening ${minis.length > 1 ? `${minis.length} figures and their stands` : 'figure + stand'} on one plate in Anycubic Slicer Next…${minis.some((m) => m.base?.pauseZ) ? ' it pauses for the magnet.' : ''}`
      : only === 'decor' ? (decorSlot ? `Opening the ${decorLabel(decorSlot).toLowerCase()} in Anycubic Slicer Next… (its own job)` : 'Opening every decoration together in Anycubic Slicer Next…')
      : only === 'stand' ? 'Opening the stand in Anycubic Slicer Next… (its own print job)'
      : only === 'figure' ? 'Opening the figure in Anycubic Slicer Next… print the stand as a second job.'
      : 'Opening in Anycubic Slicer Next… (Kobra 3 Combo, colors on ACE slots)', false, 5000);
    else toast(`${j.error || 'Could not launch the slicer.'} Saved to ${j.saved || 'exports'}`, true, 7000);
  } catch (e) {
    toast(`Could not reach the local server (${e.message}). Is start.bat running?`, true, 6000);
  } finally {
    btn.disabled = false;
  }
}

// ---------------------------------------------------------------- helpers
function esc(s) { return String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]); }
function fmt(n, d = 1) { return Number(n).toFixed(d).replace(/\.0+$/, '').replace(/(\.\d*?)0+$/, '$1'); }

function surpriseColors() {
  const pick = (fams) => { const l = FILAMENTS.filter((f) => fams.includes(f.family)); return l[Math.floor(Math.random() * l.length)].id; };
  const s = sprite();
  const plan = slotPlan(s, state.maxSlots, defaultThemeId(s));
  // keep the roles of each slot: dark outline, skin, a main colour, a light accent
  const skinSlot = plan.assign[s.parts.find((p) => p.role === 'skin')?.id] ?? 1;
  const slots = plan.slots.map((ref, i) => {
    if (i === 0) return pick(['Neutral', 'Earth']).replace(/snow-white|bone-white|ash-gray|sand|latte/, 'charcoal');
    if (i === skinSlot) return pick(['Skin']);
    return pick(i % 2 ? ['Metal', 'Neutral', 'Warm'] : ['Warm', 'Cool', 'Green']);
  });
  setPlan({ slots, assign: plan.assign });
  applyColors();
}

// ---------------------------------------------------------------- events
function bind() {
  $('#steps').addEventListener('click', (e) => {
    const b = e.target.closest('[data-step]');
    if (!b) return;
    state.step = b.dataset.step;
    closePopover();
    renderSteps();
    writeUrl();
  });
  $('#btn-next-step').addEventListener('click', () => {
    if (state.step === 'base') return closeDecor();
    if (state.step === 'mini') state.step = 'colors';
    else if (state.step === 'colors') state.step = 'print';
    else return openInSlicer();
    closePopover();
    renderSteps();
    writeUrl();
  });
  $('#search').addEventListener('input', (e) => { state.search = e.target.value; renderFilters(); renderList(); });
  $('#search-clear').addEventListener('click', () => { state.search = ''; $('#search').value = ''; $('#lib-search').value = ''; refreshFilters(); $('#search').focus(); });
  // filters: sidebar summary + full-screen library share the same state
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-open-library]')) return openLibrary();
    if (e.target.closest('[data-clear-filters]')) return clearFilters();
    const un = e.target.closest('[data-untag]');
    if (un) return toggleFilter(un.dataset.untag, un.dataset.v);
    const fc = e.target.closest('[data-facet]');
    if (fc) return toggleFilter(fc.dataset.facet, fc.dataset.v);
    const cf = e.target.closest('[data-clear-facet]');
    if (cf) { e.preventDefault(); state.filters[cf.dataset.clearFacet] = []; return refreshFilters(); }
    const fb = e.target.closest('[data-fold]');
    if (fb) { state.fold = { ...state.fold, [fb.dataset.fold]: !state.fold?.[fb.dataset.fold] }; savePrefs(); renderFilters(); return; }
    const vm = e.target.closest('[data-view-mode]');
    if (vm) { state.view = vm.dataset.viewMode; savePrefs(); renderFilters(); renderList(); return; }
    if (e.target.closest('[data-spool-off]')) { state.spoolMatch = false; spoolsChanged(); return; }
    if (e.target.closest('[data-clear-search]')) { state.search = ''; $('#search').value = ''; $('#lib-search').value = ''; refreshFilters(); }
  });
  $('#spool-card').addEventListener('click', (e) => {
    if (e.target.closest('[data-spool-toggle]')) { state.spoolOpen = !state.spoolOpen; state.spoolPick = null; savePrefs(); renderSpools(); return; }
    const slot = e.target.closest('[data-spool-slot]');
    if (slot) { const i = +slot.dataset.spoolSlot; state.spoolPick = state.spoolPick === i ? null : i; renderSpools(); return; }
    const set = e.target.closest('[data-set-spool]');
    if (set && state.spoolPick !== null) { state.spools[state.spoolPick] = set.dataset.setSpool; state.spoolPick = null; return spoolsChanged(); }
    const mode = e.target.closest('[data-spool-mode]');
    if (mode) {
      if (mode.dataset.spoolMode === 'match') state.spoolMatch = !state.spoolMatch;
      else state.spoolPreview = !state.spoolPreview;
      state.spoolPick = null;
      return spoolsChanged();
    }
    const tol = e.target.closest('[data-spool-tol]');
    if (tol) { state.spoolTol = tol.dataset.spoolTol; return spoolsChanged(); }
    const ca = e.target.closest('[data-cycle-all]');
    if (ca) { cycleAll(+ca.dataset.cycleAll); return; }
    if (e.target.closest('[data-goto-print]')) { state.step = 'print'; state.exportPlate = true; renderSteps(); renderPrintPanel(); writeUrl(); }
  });
  $('#spool-card').addEventListener('contextmenu', (e) => {
    if (e.target.closest('[data-cycle-all="1"]')) { e.preventDefault(); cycleAll(-1); }
  });
  $('#spool-card').addEventListener('change', (e) => {
    if (e.target.matches('[data-spool-custom]') && state.spoolPick !== null) { state.spools[state.spoolPick] = e.target.value; state.spoolPick = null; spoolsChanged(); }
  });
  $('#filters').addEventListener('toggle', (e) => { if (e.target.matches('.more-filters')) state.moreFilters = e.target.open; }, true);
  $('#filters').addEventListener('change', (e) => {
    if (e.target.matches('[data-sort]')) { state.sort = e.target.value; $('#lib-sort').value = state.sort; refreshFilters(); return; }
    const sel = e.target.closest('[data-quick]');
    if (!sel) return;
    state.filters[sel.dataset.quick] = sel.value ? [sel.value] : [];
    refreshFilters();
  });
  $('#lib-search').addEventListener('input', (e) => {
    state.search = e.target.value;
    $('#search').value = state.search;
    renderLibrary();
    renderFilters();
    renderList();
  });
  $('#lib-sort').addEventListener('change', (e) => { state.sort = e.target.value; renderLibrary(); renderFilters(); renderList(); });
  $('#lib-close').addEventListener('click', closeLibrary);
  $('#btn-photo').addEventListener('click', openPhoto);
  for (const el of [$('#lib-grid'), $('#mini-list')]) {
    el.addEventListener('click', (e) => {
      const c = e.target.closest('[data-cycle]');
      if (c) { e.stopImmediatePropagation(); cycleSpools(c.dataset.cycle, 1); }
    }, true);
    el.addEventListener('contextmenu', (e) => {
      const c = e.target.closest('[data-cycle]');
      if (c) { e.preventDefault(); cycleSpools(c.dataset.cycle, -1); }
    });
  }
  $('#lib-grid').addEventListener('click', (e) => {
    const tick = e.target.closest('[data-plate]');
    if (tick) { e.stopPropagation(); togglePlate(tick.dataset.plate); return; }
    const card = e.target.closest('[data-pick]');
    if (!card) return;
    selectSprite(card.dataset.pick);
    closeLibrary();
  });
  $('#mini-list').addEventListener('click', (e) => {
    const tick = e.target.closest('[data-plate]');
    if (tick) { e.stopPropagation(); togglePlate(tick.dataset.plate); return; }
    const b = e.target.closest('[data-id]');
    if (b) selectSprite(b.dataset.id);
  });
  // double-clicking the small tile buttons (rearrange / plate tick) must not open the next step
  document.addEventListener('dblclick', (e) => {
    if (e.target.closest('[data-cycle], [data-plate], [data-cycle-all]')) { e.preventDefault(); e.stopPropagation(); }
  }, true);
  $('#mini-list').addEventListener('dblclick', (e) => {
    const b = e.target.closest('[data-id]');
    if (b) { state.step = 'colors'; renderSteps(); }
  });
  $('#prev-mini').addEventListener('click', () => cycleSprite(-1));
  $('#next-mini').addEventListener('click', () => cycleSprite(1));

  $('#themes').addEventListener('click', (e) => {
    const b = e.target.closest('[data-theme]');
    if (!b) return;
    setPlan(slotPlan(sprite(), state.maxSlots, b.dataset.theme), { themeId: b.dataset.theme });
    applyColors();
  });
  $('#slotbar').addEventListener('click', (e) => {
    const b = e.target.closest('[data-slot]');
    if (b) openSlotPopover(+b.dataset.slot);
  });
  $('#parts').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-chip]');
    const row = e.target.closest('[data-part]');
    if (!row) return;
    if (chip) { assignPart(row.dataset.part, +chip.dataset.chip); if (popMode === 'part' && popPart === row.dataset.part) openPopover(row.dataset.part); return; }
    openPopover(row.dataset.part);
  });
  $('#parts').addEventListener('mouseover', (e) => {
    const b = e.target.closest('[data-part]');
    renderArtHighlight(b?.dataset.part);
  });
  $('#parts').addEventListener('mouseleave', () => renderArtHighlight(null));
  $('#btn-reset-colors').addEventListener('click', () => {
    const s = sprite();
    setPlan(slotPlan(s, state.maxSlots, defaultThemeId(s)), { themeId: defaultThemeId(s) });
    applyColors();
    toast('Back to the original colors');
  });
  $('#btn-random-colors').addEventListener('click', surpriseColors);
  $('#btn-save-design').addEventListener('click', () => {
    $('#save-design-row').classList.toggle('hidden');
    $('#design-name').value = `${sprite().name.split(' ').pop()} design ${state.designs.filter((d) => d.spriteId === state.spriteId).length + 1}`;
    $('#design-name').select();
  });
  const saveDesign = async () => {
    const name = $('#design-name').value.trim() || 'My design';
    const body = { spriteId: state.spriteId, name, slots: state.slotColors, assign: state.assign };
    let d = { id: Date.now().toString(36), ...body };
    if (state.server) {
      const res = await fetch('api/designs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
      if (!res?.ok) { toast('Could not save - is the server running?', true); return; }
      d = await res.json();
    }
    state.designs.push(d);
    if (!state.server) localDesigns(state.designs);
    state.designId = d.id;
    state.themeId = null;
    $('#save-design-row').classList.add('hidden');
    renderDesigns();
    renderThemes();
    toast(`Saved "${name}"`);
  };
  $('#btn-save-design-ok').addEventListener('click', saveDesign);
  $('#design-name').addEventListener('keydown', (e) => { if (e.key === 'Enter') saveDesign(); if (e.key === 'Escape') $('#save-design-row').classList.add('hidden'); });
  $('#designs').addEventListener('click', async (e) => {
    const del = e.target.closest('[data-del-design]');
    if (del) {
      e.stopPropagation();
      if (state.server) await fetch(`api/designs/${del.dataset.delDesign}`, { method: 'DELETE' }).catch(() => null);
      state.designs = state.designs.filter((d) => d.id !== del.dataset.delDesign);
      if (!state.server) localDesigns(state.designs);
      renderDesigns();
      return;
    }
    const row = e.target.closest('[data-design]');
    if (!row) return;
    const d = state.designs.find((x) => x.id === row.dataset.design);
    if (!d) return;
    setPlan({ slots: d.slots, assign: { ...slotPlan(sprite(), state.maxSlots).assign, ...d.assign } }, { designId: d.id });
    applyColors();
  });

  // popover
  $('#pop-close').addEventListener('click', closePopover);
  $('#color-pop').addEventListener('click', (e) => {
    const ps = e.target.closest('[data-pick-slot]');
    if (ps && popPart) { assignPart(popPart, +ps.dataset.pickSlot); openPopover(popPart); return; }
    const sw = e.target.closest('[data-color]');
    if (!sw || popSlot === null) return;
    setSlotColor(popSlot, sw.dataset.color);
    fillPopover();
  });
  $('#pop-apply-custom').addEventListener('click', () => {
    if (popSlot === null) return;
    setSlotColor(popSlot, $('#pop-custom').value);
    fillPopover();
  });
  $('#pop-save-spool').addEventListener('click', () => {
    const hex = $('#pop-custom').value.toLowerCase();
    const name = $('#pop-custom-name').value.trim() || `Spool ${hex.toUpperCase()}`;
    const list = getCustomFilaments().filter((f) => f.hex !== hex);
    const id = `spool-${hex.slice(1)}`;
    list.push({ id, name, hex, family: 'Mine' });
    setCustomFilaments(list);
    savePrefs();
    if (popSlot !== null) { setSlotColor(popSlot, id); fillPopover(); }
    toast(`Saved "${name}" to My spools`);
  });

  // stage tools
  $('#t-mirror').addEventListener('click', () => { state.build.mirror = !state.build.mirror; rebuild({ keepCamera: true }); renderArt(); renderTools(); writeUrl(); });
  $('#t-pick').addEventListener('click', () => { state.pickMode = !state.pickMode; state.paintSlot = null; closePopover(); renderTools(); viewer.onHover(null); });
  $('#t-undo').addEventListener('click', undo);
  $('#t-redo').addEventListener('click', redo);
  $('#t-focus').addEventListener('click', () => { document.body.classList.toggle('focus'); $('#t-focus').classList.toggle('on'); });
  $('#t-center').addEventListener('click', () => viewer.frame());
  $('#t-table').addEventListener('click', () => { state.table = !state.table; renderTools(); savePrefs(); });
  $('#t-die').addEventListener('click', () => { state.die = !state.die; renderTools(); savePrefs(); });
  $('#t-spin').addEventListener('click', () => { state.spin = !state.spin; renderTools(); });
  $('#t-torch').addEventListener('click', () => { state.torch = !state.torch; viewer.setTorch(state.torch); $('#t-torch').classList.toggle('on', state.torch); });
  $('#t-explode').addEventListener('click', () => { state.explode = !state.explode; viewer.setExplode(state.explode ? (state.separate ? 14 : 8) : 0); renderTools(); });
  $('#viewdots').addEventListener('click', (e) => { const b = e.target.closest('[data-view]'); if (b) { state.spin = false; renderTools(); viewer.view(b.dataset.view); } });
  $('#art-card').addEventListener('click', (e) => {
    const fig = e.target.closest('figure');
    if (!fig) return;
    state.spin = false;
    renderTools();
    viewer.view(fig.querySelector('#art-back') ? 'back' : 'front');
  });

  // print panel
  $('#size-seg').addEventListener('click', (e) => {
    const b = e.target.closest('[data-v]');
    if (!b) return;
    state.build.size = b.dataset.v;
    rebuild();
    renderPrintPanel();
    writeUrl();
  });
  $('#scale').addEventListener('input', (e) => { state.build.scalePct = +e.target.value; $('#scale-out').textContent = `${state.build.scalePct}%`; rebuildSoon(); });
  $('#base-style').addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (!b) return; state.base.style = b.dataset.v; changed(); });
  $('#print-mode').addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (!b) return; state.separate = b.dataset.v === 'separate'; if (state.separate) state.explode = true; changed(); renderTools(); writeUrl(); });
  $('#magnet').addEventListener('change', (e) => { state.base.magnet = e.target.checked; changed(); });
  $('#magnet-d').addEventListener('change', (e) => { state.base.magnetDiameter = Math.max(2, Math.min(20, +e.target.value || 8.3)); changed(); });
  $('#magnet-h').addEventListener('change', (e) => { state.base.magnetDepth = Math.max(0.6, Math.min(6, +e.target.value || 3.2)); changed(); });
  $$('#magnet-mode button').forEach((b) => b.addEventListener('click', () => { state.base.magnetMode = b.dataset.v; changed(); }));
  $('#core').addEventListener('input', (e) => { state.build.coreVoxels = +e.target.value; changed(true); });
  $('#relief').addEventListener('input', (e) => { state.build.reliefVoxels = +e.target.value; changed(true); });
  $('#color-depth').addEventListener('input', (e) => { state.build.colorDepth = +e.target.value; changed(true); });
  $('#outline-mode').addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (!b) return; state.build.outlineMode = b.dataset.v; changed(true); });
  $('#lifts').addEventListener('change', (e) => { state.build.lifts = e.target.checked; changed(true); });
  $('#lay-flat').addEventListener('change', (e) => { state.layFlat = e.target.checked; changed(true); });
  $('#back-mode').addEventListener('click', (e) => {
    const b = e.target.closest('[data-v]');
    if (!b) return;
    const raised = b.dataset.v === 'raised';
    state.build.backReliefVoxels = raised ? 1 : 0;
    state.build.backLifts = raised;
    changed(true);
  });
  $('#clearance').addEventListener('input', (e) => { state.base.clearance = +e.target.value; changed(true); });
  $('#slots-count').addEventListener('change', (e) => {
    state.maxSlots = +e.target.value;
    setPlan({ slots: state.slotColors, assign: state.assign }, { record: false, themeId: state.themeId });
    savePrefs();
    applyColors();
  });
  $('#btn-queue-add').addEventListener('click', () => {
    state.queue.push({ spriteId: state.spriteId, colors: { ...state.colors }, slots: [...state.slotColors], assign: { ...state.assign }, build: { ...state.build }, base: { ...state.base }, separate: state.separate, layFlat: state.layFlat });
    state.exportPlate = true;
    savePrefs();
    renderPrintPanel();
    toast(`${sprite().name} added to the plate (${state.queue.length})`);
  });
  $('#queue').addEventListener('click', (e) => {
    const del = e.target.closest('[data-del]');
    const load = e.target.closest('[data-load]');
    if (del) { state.queue.splice(+del.dataset.del, 1); if (!state.queue.length) state.exportPlate = false; savePrefs(); renderQueue(); renderPrintPanel(); }
    if (load) {
      const q = state.queue[+load.dataset.load];
      Object.assign(state.build, q.build);
      Object.assign(state.base, q.base);
      state.separate = q.separate;
      selectSprite(q.spriteId, { plan: q.slots ? { slots: q.slots, assign: q.assign } : null, keepSize: true });
    }
  });
  $('#export-plate').addEventListener('change', (e) => { state.exportPlate = e.target.checked; renderSlots(); renderPrintPanel(); });
  $$('[data-export]').forEach((b) => b.addEventListener('click', () => doExport(b.dataset.export)));
  $('#btn-open-slicer').addEventListener('click', () => openInSlicer());
  $('#btn-open-slicer-stand').addEventListener('click', () => openInSlicer('stand'));
  $('#btn-open-slicer-combo').addEventListener('click', () => openInSlicer('combo'));
  $('#btn-open-slicer-decor').addEventListener('click', () => openInSlicer('decor'));
  $('#btn-open-slicer-everything').addEventListener('click', () => openInSlicer('everything'));
  $('#decor-jobs').addEventListener('click', (e) => {
    const o = e.target.closest('[data-decor-open]');
    if (o) return openInSlicer('decor', o.dataset.decorOpen);
    const dl = e.target.closest('[data-decor-dl]');
    if (dl) doExport('3mf-decor', dl.dataset.decorDl);
  });
  document.addEventListener('click', (e) => { if (e.target.closest('[data-open-decor]')) openDecor(); });
  $('#btn-decor-done').addEventListener('click', () => closeDecor());
  $('#decor-body').addEventListener('click', onDecorClick);
  $('#btn-open-folder').addEventListener('click', () => fetch('api/open-folder', { method: 'POST' }).then(() => toast('Opened the exports folder')).catch(() => toast('Server not reachable', true)));

  $('#btn-share').addEventListener('click', async () => {
    writeUrl();
    try { await navigator.clipboard.writeText(location.href); toast('Link copied - it rebuilds this exact mini'); } catch { toast(location.href); }
  });
  $('#btn-workshop').addEventListener('click', () => openWorkshop(sprite()));
  $('#btn-new-sprite').addEventListener('click', () => openWorkshop(null));
  $('#lib-tabs').addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) setTab(b.dataset.tab); });
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-new-sprite]')) openWorkshop(null);
    else if (e.target.closest('[data-upload-sprite]')) openWorkshop(null, { upload: true });
  });

  window.addEventListener('keydown', (e) => {
    if (photo?.open) return;                         // photo mode has its own keys
    if (!$('#library').classList.contains('hidden')) {
      if (e.key === 'Escape') closeLibrary();
      else if (e.key === '/' && !e.target?.matches?.('input, textarea, select')) { e.preventDefault(); $('#lib-search').focus(); }
      return;                                        // the library owns the keyboard while open
    }
    if (e.target?.matches?.('input, textarea, select') || !$('#workshop').classList.contains('hidden')) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
    else if (e.key === 'Escape') { closePopover(); if (state.pickMode) { state.pickMode = false; state.paintSlot = null; renderTools(); } document.body.classList.remove('focus'); $('#t-focus').classList.remove('on'); }
    else if (e.key === '/') { e.preventDefault(); if (state.step !== 'mini') { state.step = 'mini'; renderSteps(); } $('#search').focus(); }
    else if (e.key === 'ArrowRight' && state.step === 'mini') cycleSprite(1);
    else if (e.key === 'ArrowLeft' && state.step === 'mini') cycleSprite(-1);
    else if (e.key.toLowerCase() === 'f') $('#t-focus').click();
  });
}

function renderArtHighlight(partId) {
  const s = sprite();
  if (!s) return;
  const hl = partId && partId !== 'base' ? partId : state.selectedPart !== 'base' ? state.selectedPart : null;
  drawSprite($('#art-front'), s, state.colors, 'front', { scale: 4, mirror: state.build.mirror, highlight: hl });
  drawSprite($('#art-back'), s, state.colors, 'back', { scale: 4, mirror: state.build.mirror, highlight: hl });
}

let rebuildTimer;
function rebuildSoon() {
  clearTimeout(rebuildTimer);
  rebuildTimer = setTimeout(() => { rebuild({ keepCamera: true }); renderPrintPanel(); }, 60);
}
function changed(keepCamera = false) {
  savePrefs();
  rebuild({ keepCamera });
  renderPrintPanel();
  renderParts();
}

// ---------------------------------------------------------------- workshop
// Where Workshop sprites go: the local app's custom folder, or (on the website) this browser only.
// Either way the shared library is never changed: library ids can't be reused, and only your own
// sprites can be deleted.
const MY_SPRITES_KEY = 'rmm.mysprites.v1';
function mySprites(list) {
  try {
    if (list) localStorage.setItem(MY_SPRITES_KEY, JSON.stringify(list));
    return JSON.parse(localStorage.getItem(MY_SPRITES_KEY) || '[]');
  } catch (e) {
    if (list) throw e;
    return [];
  }
}
const spriteStore = {
  async save(sprite) {
    if (state.server) {
      const res = await fetch('api/sprites', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(sprite) }).catch(() => null);
      const j = res ? await res.json().catch(() => ({})) : { error: 'The local app is not running' };
      return res?.ok ? { ok: true, id: j.id } : { ok: false, error: j.error || 'Save failed' };
    }
    const id = String(sprite.id || sprite.name || 'my-sprite').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'my-sprite';
    if (state.sprites.some((s) => s.id === id && s.source !== 'custom')) return { ok: false, error: 'That name belongs to a library mini - pick another name' };
    const list = mySprites().filter((s) => s.id !== id);
    list.push({ ...sprite, id, source: undefined });
    try { mySprites(list); } catch { return { ok: false, error: 'Your browser storage is full - delete a sprite or use Download' }; }
    return { ok: true, id };
  },
  async remove(id) {
    if (state.server) {
      const res = await fetch(`api/sprites/${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => null);
      return !!res?.ok;
    }
    try { mySprites(mySprites().filter((s) => s.id !== id)); } catch { return false; }
    return true;
  },
};

async function openWorkshop(base, { upload = false } = {}) {
  const { openWorkshop: open } = await import('./editor.js');
  open({
    sprite: base,
    sprites: state.sprites,
    store: spriteStore,
    local: !state.server,
    onSaved: async (saved) => {
      await loadSprites();
      state.tab = 'mine';
      selectSprite(saved.id);
      toast(state.server ? `Saved "${saved.name}" to your library` : `Saved "${saved.name}" to My designs (this browser only)`);
    },
    onDeleted: async () => {
      await loadSprites();
      selectSprite((filteredSprites()[0] || state.sprites[0])?.id);
    },
  });
  if (upload) setTimeout(() => document.querySelector('#workshop [data-import="front"]')?.click(), 60);
}

async function loadSprites() {
  const res = await fetch('api/sprites').catch(() => null);
  let list = res && res.ok ? await res.json() : null;
  if (!list) {
    // Opened without the server (e.g. GitHub Pages): one bundle of every base sprite, else the index.
    // no-cache: always ask the host whether the sprites changed (a cheap 304 when they didn't), so a
    // browser never keeps showing an old drawing after a deploy
    const fresh = { cache: 'no-cache' };
    list = await fetch('sprites/all.json', fresh).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (!list) {
      const idx = await fetch('sprites/index.json', fresh).then((r) => r.json()).catch(() => []);
      list = await Promise.all(idx.map((f) => fetch(`sprites/base/${f}`, fresh).then((r) => r.json())));
    }
    list = list.map((s) => ({ ...s, source: 'base' }));
    // sprites drawn / uploaded in this browser (never part of the shared catalog)
    const ids = new Set(list.map((s) => s.id));
    list = list.concat(mySprites().filter((s) => s?.id && !ids.has(s.id)).map((s) => ({ ...s, source: 'custom' })));
  }
  const order = ['Human', 'Elf', 'Dwarf', 'Halfling'];
  const rank = (s) => (s.source === 'custom' ? 2 : s.category ? 1 : 0);
  list.sort((a, b) => rank(a) - rank(b) || (a.category || '').localeCompare(b.category || '') || (order.indexOf(a.race) + 1 || 99) - (order.indexOf(b.race) + 1 || 99) || (a.order ?? 50) - (b.order ?? 50) || a.name.localeCompare(b.name));
  state.sprites = list;
}

// ---------------------------------------------------------------- boot
async function boot() {
  const wantLibrary = location.hash === '#library'; // read before writeUrl() rewrites the address
  const wantPhoto = (location.hash.match(/^#photo(?:=([a-z]+))?$/) || [])[0] ? (location.hash.split('=')[1] || 'tavern') : null;
  const logo = $('#logo-mango');
  if (logo) {
    const img = new Image();
    img.onload = () => logo.getContext('2d').drawImage(img, 0, 0, 16, 16);
    img.src = 'favicon.svg';
  }
  loadPrefs();
  bind();
  const slicer = await fetch('api/slicer').then((r) => (r.ok ? r.json() : null)).catch(() => null);
  state.server = !!slicer;
  await loadSprites();
  state.designs = state.server ? await fetch('api/designs').then((r) => (r.ok ? r.json() : [])).catch(() => []) : localDesigns();
  const q = readUrl();
  const s = state.sprites.find((x) => x.id === q.model) || state.sprites[0];
  if (!s) { toast('No sprites found', true); return; }
  let plan = null;
  if (q.model === s.id && q.slots) {
    const def = slotPlan(s, state.maxSlots, defaultThemeId(s));
    const slots = q.slots.split(',').filter(Boolean);
    const assign = { ...def.assign };
    if (q.a) [...s.parts.map((p) => p.id), BASE_KEY].forEach((k, i) => { if (q.a[i] !== undefined) assign[k] = parseInt(q.a[i], 36); });
    plan = { slots, assign };
  }
  if (['mini', 'colors', 'print'].includes(q.step)) state.step = q.step;
  // a shared link brings its own decorations (or none)
  if (q.model) state.base.decor = decodeDecor(q.d, q.ds ? q.ds.split(',') : null);
  if (q.dg) state.base.decorGap = +q.dg || DEFAULT_DECOR_GAP;
  if (q.model) state.base.decorSeed = +q.dp || 1;
  if (q.separate === '1') state.separate = true;
  selectSprite(s.id, { plan });
  if (q.size && sizeById(q.size).id === q.size) { state.build.size = q.size; }
  if (q.mirror === '1') state.build.mirror = true;
  if (q.size || q.mirror) { rebuild(); renderAll(); }
  if (plan) {
    const match = s.themes?.find((t) => { const p = slotPlan(s, state.maxSlots, t.id); return p.slots.join() === state.slotColors.join() && JSON.stringify(p.assign) === JSON.stringify(state.assign); });
    state.themeId = match?.id || null;
  }
  renderThemes();
  if (wantLibrary) openLibrary();
  if (wantPhoto) openPhoto(wantPhoto);
  // Warn early if the slicer can't be found; when hosted, the button downloads the 3MF instead.
  if (!state.server) {
    $('#btn-open-slicer small').textContent = 'Downloads the 3MF - open it in Anycubic Slicer Next';
    $('#btn-open-folder').classList.add('hidden');
  } else if (!slicer.found) {
    $('#btn-open-slicer small').textContent = 'Slicer not found - set slicerPath in config.json';
  }
}

// Saved designs in this browser, for when there is no local server (e.g. GitHub Pages).
function localDesigns(list) {
  const key = 'rmm.designs.v1';
  try {
    if (list) localStorage.setItem(key, JSON.stringify(list));
    return JSON.parse(localStorage.getItem(key) || '[]');
  } catch {
    return list || [];
  }
}

boot();

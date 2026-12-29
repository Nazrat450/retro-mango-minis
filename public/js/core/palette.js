// Filament palette. Hex values approximate common matte/basic PLA spools so the
// preview looks like the printed result. Users can add their own spools in the UI.
export const FILAMENTS = [
  // Neutrals
  { id: 'snow-white', name: 'Snow White', hex: '#f4f4f1', family: 'Neutral' },
  { id: 'bone-white', name: 'Bone White', hex: '#d9d0bc', family: 'Neutral' },
  { id: 'ash-gray', name: 'Ash Gray', hex: '#9c9fa3', family: 'Neutral' },
  { id: 'stone-gray', name: 'Stone Gray', hex: '#6d7074', family: 'Neutral' },
  { id: 'slate', name: 'Slate', hex: '#45494f', family: 'Neutral' },
  { id: 'charcoal', name: 'Charcoal', hex: '#232325', family: 'Neutral' },
  { id: 'jet-black', name: 'Jet Black', hex: '#111112', family: 'Neutral' },
  // Skin & earth
  { id: 'porcelain', name: 'Porcelain Skin', hex: '#f1d3bd', family: 'Skin' },
  { id: 'peach', name: 'Peach Skin', hex: '#e8b48f', family: 'Skin' },
  { id: 'tan', name: 'Tan Skin', hex: '#c68a5d', family: 'Skin' },
  { id: 'umber', name: 'Umber Skin', hex: '#8a5a3c', family: 'Skin' },
  { id: 'deep-brown', name: 'Deep Brown Skin', hex: '#5a3826', family: 'Skin' },
  { id: 'sand', name: 'Sand', hex: '#d6bd8c', family: 'Earth' },
  { id: 'latte', name: 'Latte Brown', hex: '#a9825d', family: 'Earth' },
  { id: 'leather', name: 'Leather Brown', hex: '#7a5135', family: 'Earth' },
  { id: 'dark-brown', name: 'Dark Brown', hex: '#4f3426', family: 'Earth' },
  { id: 'chocolate', name: 'Chocolate', hex: '#3a271e', family: 'Earth' },
  { id: 'terracotta', name: 'Terracotta', hex: '#b4573a', family: 'Earth' },
  // Metals
  { id: 'silver', name: 'Silver', hex: '#b9bec4', family: 'Metal' },
  { id: 'steel', name: 'Steel Blue Gray', hex: '#7e8a96', family: 'Metal' },
  { id: 'gold', name: 'Gold', hex: '#d4a63a', family: 'Metal' },
  { id: 'bronze', name: 'Bronze', hex: '#a8713a', family: 'Metal' },
  { id: 'copper', name: 'Copper', hex: '#b8673f', family: 'Metal' },
  // Reds & warm
  { id: 'scarlet', name: 'Scarlet Red', hex: '#d0312d', family: 'Warm' },
  { id: 'crimson', name: 'Crimson', hex: '#9b1f2a', family: 'Warm' },
  { id: 'wine', name: 'Wine', hex: '#5e1a26', family: 'Warm' },
  { id: 'orange', name: 'Mandarin Orange', hex: '#ec7a2c', family: 'Warm' },
  { id: 'amber', name: 'Amber', hex: '#e9a23b', family: 'Warm' },
  { id: 'lemon', name: 'Lemon Yellow', hex: '#f2d43c', family: 'Warm' },
  { id: 'pink', name: 'Sakura Pink', hex: '#e9a1b8', family: 'Warm' },
  { id: 'magenta', name: 'Magenta', hex: '#b5326f', family: 'Warm' },
  // Greens
  { id: 'lime', name: 'Lime Green', hex: '#9fcf4a', family: 'Green' },
  { id: 'grass', name: 'Grass Green', hex: '#3fa34d', family: 'Green' },
  { id: 'forest', name: 'Forest Green', hex: '#2c5e3a', family: 'Green' },
  { id: 'olive', name: 'Olive', hex: '#6b6b35', family: 'Green' },
  { id: 'moss', name: 'Moss', hex: '#4f5a2e', family: 'Green' },
  { id: 'teal', name: 'Teal', hex: '#1f7f7a', family: 'Green' },
  // Blues & purples
  { id: 'ice-blue', name: 'Ice Blue', hex: '#a6d8e8', family: 'Cool' },
  { id: 'sky-blue', name: 'Sky Blue', hex: '#4fa9e0', family: 'Cool' },
  { id: 'royal-blue', name: 'Royal Blue', hex: '#2156b3', family: 'Cool' },
  { id: 'navy', name: 'Navy', hex: '#1c2c55', family: 'Cool' },
  { id: 'lavender', name: 'Lavender', hex: '#a995d6', family: 'Cool' },
  { id: 'purple', name: 'Royal Purple', hex: '#5d3592', family: 'Cool' },
  { id: 'plum', name: 'Plum', hex: '#6e2a5a', family: 'Cool' },
];

const byId = new Map(FILAMENTS.map((f) => [f.id, f]));
let customFilaments = [];

export function setCustomFilaments(list) {
  customFilaments = list || [];
}
export function getCustomFilaments() {
  return customFilaments;
}

// A color reference is either a palette id ("charcoal") or a raw hex ("#aabbcc").
export function resolveColor(ref) {
  if (!ref) return { id: 'charcoal', name: 'Charcoal', hex: '#232325' };
  if (byId.has(ref)) return byId.get(ref);
  const custom = customFilaments.find((f) => f.id === ref);
  if (custom) return custom;
  if (/^#?[0-9a-f]{6}$/i.test(ref)) {
    const hex = ref.startsWith('#') ? ref.toLowerCase() : `#${ref.toLowerCase()}`;
    const named = FILAMENTS.find((f) => f.hex === hex) || customFilaments.find((f) => f.hex === hex);
    return named || { id: hex, name: hex.toUpperCase(), hex };
  }
  return { id: ref, name: ref, hex: '#ff00ff' };
}

export function hexToRgb(hex) {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

// Perceptual-ish distance used when merging colors down to the available slots.
export function colorDistance(a, b) {
  const [r1, g1, b1] = hexToRgb(a);
  const [r2, g2, b2] = hexToRgb(b);
  const rm = (r1 + r2) / 2;
  const dr = r1 - r2, dg = g1 - g2, db = b1 - b2;
  return Math.sqrt((2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db);
}

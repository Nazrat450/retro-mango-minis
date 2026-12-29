// Size classes. Pixel pitch matches the classic tabletop pixel-mini standard:
// 0.8 mm per pixel, so a 32 px wide base is 25.6 mm (a 1" grid square) and a
// 47 px tall human stands 37.6 mm. Bigger classes scale the pixel pitch so a
// regular sprite fills the bigger base (same as 64/96/128 px bases).
//
// `ratio` is relative to Medium. A sprite is drawn for a "native" size class
// (halflings are drawn short, as Small); printing it at its native class uses
// exactly 0.8 mm per pixel, other classes scale from there.
export const NATIVE_PIXEL_MM = 0.8;

export const SIZES = [
  { id: 'tiny', label: 'Tiny', short: 'T', ratio: 0.5, baseMm: 25.6, baseHeightMm: 3.2, note: '1" square' },
  { id: 'small', label: 'Small', short: 'S', ratio: 0.75, baseMm: 25.6, baseHeightMm: 3.2, note: '1" square' },
  { id: 'medium', label: 'Medium', short: 'M', ratio: 1, baseMm: 25.6, baseHeightMm: 3.2, note: '1" square' },
  { id: 'large', label: 'Large', short: 'L', ratio: 2, baseMm: 51.2, baseHeightMm: 4.0, note: '2" square' },
  { id: 'huge', label: 'Huge', short: 'H', ratio: 3, baseMm: 76.8, baseHeightMm: 4.8, note: '3" square' },
  { id: 'gargantuan', label: 'Gargantuan', short: 'G', ratio: 4, baseMm: 102.4, baseHeightMm: 5.6, note: '4" square' },
];

export const sizeById = (id) => SIZES.find((s) => s.id === id) || SIZES[1];

export function pixelMmFor(sizeId, nativeSizeId = 'medium', scalePct = 100) {
  const target = sizeById(sizeId);
  const native = sizeById(nativeSizeId);
  return NATIVE_PIXEL_MM * (target.ratio / native.ratio) * (scalePct / 100);
}

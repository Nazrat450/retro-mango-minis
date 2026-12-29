# Retro Mango Minis – sprite style guide

Every base sprite follows these rules so the set looks like one family.

## Canvas & scale
- Canvas is **32 px wide** (one 25.6 mm base at 0.8 mm/px).
- Medium humanoids (human, elf): **46–50 px tall** (37–40 mm). Dwarves ~38 px. Halflings ~32 px (drawn as *small*).
- Creatures/babies drawn as *small* (e.g. Inmate #45): ~38 px incl. horns, head about half the height.
- Art is generated with PixelLab (`tools/pixellab.py`), mapped to the 4 filaments with `tools/art/pixellab_import.py`, and cleaned up in Aseprite (`aseprite/work/<id>.aseprite`).
- Feet sit on the bottom rows; keep the figure centred on the seam between x15 | x16.

## Anatomy (medium)
- Head block **10–12 px wide including outline**; face skin **6 px** wide.
- **Eyes are 2 px each: outer eye-white + inner iris**, separated by 2 skin px (`W E s s E W`). No mouth.
- Hair or hood always frames the face (top + both sides).
- No neck: the head sits on the collar/shoulder line.
- Shoulders 18–20 px wide, torso 10–12 px, arms 3–4 px (incl. outline), hands 2×2 skin at hip height.
- Legs 4–5 px each with a 1–2 px gap; boots 3–4 rows, 1 px wider than the leg.

## Four filaments
The printer has 4 colour slots, so every sprite is designed for exactly 4:
`slots: [dark/outline, skin, main colour, light accent]`. Each part sets `slot` (0-3).
- Eyes: eye-white on the light slot, iris on the dark slot (white outside, dark inside, on a mid-tone skin).
- Never put a big area on the same slot as the skin unless it is meant to read as skin (tunics on skin read as bare chests).
- Avoid symmetric blobs of a contrasting colour on the chest.
- Themes are just other 4-colour palettes (`themes: [{ id, name, slots }]`).
- Shadow parts (`*_dark`) default to the same slot; users can move them to another filament.

## Line & colour
- 1 px dark **outline** around the whole silhouette. Inside, use 1 px dark gaps only where two regions would otherwise merge (arm vs. torso, belt vs. tunic, folds).
- Prefer **coloured trim lines** (gold, leather) to describe shapes – collars, hems, straps, sleeve cuffs.
- Flat colours per part, no shading ramps (every part is a filament).
- Shared part ids where it makes sense: `outline, skin, eye_white, eye_color, hair, ...` so themes read the same across minis.

## Printability
- Weapons vertical or at 45°; nothing should start in mid-air (the build adds a dark 45° web where needed, keep it small).
- Shields / books may use `liftFront: 1` to stand one layer proud. The back is flat.

## Back view
- Same silhouette, mirrored. Show the back of the hair/hood, capes, quivers, packs, shield backs.
- Items held in the right hand appear on the viewer's right from behind.

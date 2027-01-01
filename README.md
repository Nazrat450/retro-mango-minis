# Retro Mango Minis

Turn 2D pixel-art sprites into printable 3D tabletop minis. Recolor every part, preview the mini in 3D, then send it straight to **Anycubic Slicer Next** with every color already on its own ACE Pro slot.

![The eight base minis, front and back](docs/minis-front-back.png)

| Pick a mini | Color it (4 filaments) | Print it |
|---|---|---|
| ![Pick a mini](docs/screenshots/1-pick-a-mini.png) | ![Colors step](docs/screenshots/2-colors.png) | ![Print step](docs/screenshots/3-print.png) |

**Try it online:** https://nazrat450.github.io/retro-mango-minis/
The online version runs entirely in your browser. "Open in Anycubic Slicer" downloads the 3MF for you to open yourself, and saved designs stay in that browser. Run it locally (below) to launch the slicer directly and save custom sprites.

## Start / stop

| | |
|---|---|
| **start.bat** | Starts the local server and opens http://localhost:5317 in your browser (if it's already running it just opens the page). |
| **stop.bat** | Stops the server. |

You only need [Node.js](https://nodejs.org). There's nothing to install: three.js and the fonts are bundled, so it works offline.

## Making a mini

1. **Mini**: pick one of the base sprites (Human Fighter, Elf Wizard, Elf Ranger, Dwarf Cleric, Halfling Rogue, Rove-R, Inmate #45, Log, Lana, Horse Puncher, Luther, Percefanie) or one of your own.
2. **Colors** – your printer holds **4 filaments**, so every mini is colored with exactly 4:
   - **Your filaments (T1–T4)**: click one to change its color – every part on that filament follows. These are the spools you load into the ACE Pro, in order.
   - **Parts**: click a part (in the list or on the 3D mini) and pick which of the 4 filaments it prints in; the little chips next to each part do the same in one click.
   - **Themes**: ready-made 4-color palettes for each mini. **My designs**: save your own and re-apply them any time. **Reset to default** always brings back the original colors.
3. **Print**: choose the size, the stand, and how you want to print it, then either:
   - **Open in Anycubic Slicer**: saves the 3MF to `exports\` and opens it in Anycubic Slicer Next as a Kobra 3 / ACE Pro project. Filament colors and part-to-slot assignments are already set, so you can slice right away.
   - **Open whole plate: N figures + stands** (or **Open figure + stand together** with an empty plate in two pieces): every mini on the plate as a figure beside its own stand, all on one plate as a single print job. Minis queued in one piece are split too and print lying flat. With a sealed magnet the pause is already in the 3MF: it stops at the pocket's roof, you drop the magnet in, and it carries on with both.
   - **Downloads**:
     - 3MF colored (Kobra 3 project)
     - 3MF geometry-only (any Orca/Bambu/Prusa-style slicer)
     - Per-color STL set (ZIP)
     - Single STL with no colors
     - 3MF figure + stand on one plate (two pieces)
     - Figure-only STL
     - Stand-only STL

### Stage tools
| Tool | What it does |
|---|---|
| Mirror | Flips the mini left/right. |
| Pick | Takes a color from the mini, then paints it onto other parts. |
| Undo / Redo | Also on Ctrl+Z / Ctrl+Y. |
| Focus | Hides the panels (or press F). |
| Center | Re-centers the camera. |
| On table | Shows a table with 1-inch squares. |
| d20 | Shows a 20 mm die for scale. |
| Spin | Turntable. |
| Torch | Flickering dungeon lighting. |
| Explode | Lifts the figure off its stand. |
| Front / Side / Back / Top | Camera presets. |

**Share** copies a link that rebuilds the exact mini, colors included.

### Decorate the base
**Print → Decorate the base** (or click a decoration on the 3D mini) opens a live editor for little pieces on the stand, with 22 pieces made with PixelLab (mushroom, pickle jar, rock, grass tuft, flowers, tree stump, treasure chest, candle, lantern, potion, gold coins, barrel, crate, crystals, spell book, campfire, sword in the ground, signpost, pumpkin, bones, cauldron, bush):
- **Five places**: back left, back centre, back right, front left, front right. Pick a place, then a piece; **Fill every place** puts a mushroom on each one.
- Pieces are **scattered** round the figure (each at its own angle, distance and slight turn) and never touch the figure or each other. **Shuffle placement** tries another scatter; **Close / Normal / Wide** sets how far they stand from the figure.
- Each piece has front and back art and pixel relief like a figure, at 0.75x the figure's pixel size with a 3-pixel body, so it stays small (the mushroom is 8.4 mm on a medium mini) while its colours still stand proud.
- **Every piece has its own 4 filaments** and starts in its own default colours, which it keeps until you change them (T1-T4 in the editor; **Default colours** puts them back, **Same as the mini** loads the mini's 4, **Use these filaments on every decoration** copies them). **Shuffle colours**, **Mirror** and the per-part chips change how it looks.
- They print lying flat with a peg and clip into matching (turned) slots in the stand, in one-piece and two-piece mode. The stand grows when the pieces need more room.
- In the Print step: **Open everything together** puts the figure, its stand and the decorations on one plate (colours beyond your slots merge into the nearest; use *Same as the mini* to keep it to 4), **Open all decorations together** (one job; colours beyond your slots merge) or **one at a time**, each piece as its own job with its own filaments (Open / download per piece). **3MF, decorations** downloads them all together.

### Plate
Use **Add this mini to plate** to queue several minis (each keeps its own colors and settings), then tick **Export whole plate** to export them together on one 3MF plate.

## Sizes

Pixel scale follows the standard for pixel minis: **0.8 mm per pixel**, so a 32 px base is 25.6 mm (one 1" grid square).

| Size | Base | Pixel |
|---|---|---|
| Small | Ø 25.6 mm | 0.6 mm (0.8 mm for sprites drawn small, like the halfling) |
| Medium | Ø 25.6 mm | 0.8 mm |
| Large | Ø 51.2 mm | 1.6 mm |
| Huge | Ø 76.8 mm | 2.4 mm |
| Gargantuan | Ø 102.4 mm | 3.2 mm |

**Fine scale** nudges a figure by ±30% without changing its base. The size card on the right always shows the real dimensions.

## How the 3D build works

- The silhouette is a solid **core** in the outline color. Colored pixels stand **0.8 mm proud** of it, and outline pixels sit recessed, which is what gives the pixel-relief look.
- Parts with a *front lift* (shields, the wizard's crystal) step one more layer forward.
- **The back is flat by default** and painted with its own back art, which prints cleanest. *Relief & fit → Back raised* gives you a relief back instead.
- **Printable silhouette**: anything that would start in mid-air when printed standing (a hanging hand, a sword guard, a hat brim) gets a small dark 45° web down to the body. Minis print standing up with **no supports**.
- Meshes are watertight and 2-manifold. Each color is its own closed part.

### Printing tips (Kobra 3 Combo, 0.4 nozzle)
- **One piece**: prints standing on the stand at 0.2 mm layers, with no supports.
- **Figure + stand separately**: the figure gets a peg and the stand gets a matching slot (*Peg fit* sets the clearance; 0.15 mm per side is the default).
  - With **lying on its back** ticked (the default), the figure prints flat. That's the strongest option and needs no supports.
- **Magnet pocket**: 6×2 mm magnets by default (6.2 mm diameter, 2.2 mm deep, under the stand).
- **Colors**: a mini never uses more filaments than your slot setting (4 for the ACE Pro; switch to *2× ACE Pro* or *Single color* under *Filament slots*). If you queue several minis on one plate and together they use more than 4 colors, the closest ones are merged and listed.
- **Print time**: a multi-color mini printed standing changes color on almost every layer (hours of swaps). Printing **figure + stand separately** lays the figure flat so the colors sit in a few top layers - far faster.

## Your own sprites (Sprite Workshop)

**✎ Sprite Workshop** opens a pixel editor for the front and back with a live 3D preview:
- Tools: pencil, eraser, fill, line, picker, mirror drawing, and a ghost of the other side.
- **Match silhouette** fixes the back's outline to match the front; **Back = front** starts the back as a mirrored copy.
- Parts: each part is a recolorable filament, with its own name, default color and front lift.
- **Import PNG** turns each color into a part, and the darkest color becomes the outline.
- **Save to library** stores the sprite in `public\sprites\custom\`. Remixing a base sprite saves a copy, so the originals stay untouched.

### Aseprite
Every sprite is also available as a layered Aseprite file in `aseprite\`: frame 1 is the front, frame 2 the back, and there's one layer per part named `part [key]`.

```bat
node tools\aseprite.mjs export            :: all sprites -> aseprite\*.aseprite (+ previews)
node tools\aseprite.mjs import elf-wizard :: after editing in Aseprite, pull the pixels back in
```

The base sprites are authored in `tools\art\*.py` following `tools\art\STYLE.md`. Rebuild them with `python tools\art\build.py`.

## Settings
If Anycubic Slicer Next isn't found automatically, create `config.json` next to `start.bat`:
```json
{ "slicerPath": "E:\\AnycubicSlicerNext\\AnycubicSlicerNext.exe" }
```

To change the 3MF printer profile, edit `public\templates\kobra3-project-settings.json`. It holds the settings from a Kobra 3 project (0.2 mm layers, prime tower, supports off).

## Checks
`node tools\check-decor.mjs` checks decorated stands (0, 2 and 5 mushrooms, one and two pieces) are watertight and export. `node tools\check-meshes.mjs` builds every sprite in every stand/print mode and verifies the meshes are watertight and manifold. It also writes sample 3MF, STL and ZIP files to `logs\check\`.

## Sprite pipeline (for contributors)

1. `python tools/pixellab.py character aseprite/pixellab/<id> "<description>" --size 56 --width 40 --view side`
   generates a character with [PixelLab](https://www.pixellab.ai) (front = south view, back = north view).
   `python tools/pixellab.py image <dir> "<description>" --size 16` makes one small image (base decorations, 1 generation).
   Put your own API token in a file named `.pixellab-token` in the project root (it is gitignored) or set
   `PIXELLAB_TOKEN`. Never commit it.
2. `python tools/art/pixellab_import.py <id> <4 filament hexes>` maps the art to the 4 filament colours.
3. Clean up in Aseprite (`aseprite/work/<id>.aseprite`, frame 1 front, frame 2 back), then
   `node tools/aseprite.mjs dump <id>` and `python tools/art/build.py <module>`.
4. `node tools/check-meshes.mjs` checks every mini is watertight, 4 colours and support-free.

### Bestiary (monsters and heroes in bulk)

`tools/art/bestiary_list.py` lists every creature to make (Monster Manual size and type, front or side view).
`python tools/bestiary_run.py gen` generates them with PixelLab, `import` maps each one to its best 4 filaments
(`tools/art/auto_import.py`), `sheet` renders review sheets, `reject` / `regen` redo bad ones, and `approve`
writes `tools/art/bestiary.json`, which `tools/art/build.py` builds into the app.

## Credits

This work includes material taken from the System Reference Document 5.1 ("SRD 5.1") by Wizards of the Coast
LLC, available at https://dnd.wizards.com/resources/systems-reference-document. The SRD 5.1 is licensed under the
Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.
Monster names and sizes come from the SRD; all sprite art is generated for this project.

Interface icons are from [Lucide](https://lucide.dev) (ISC licence, see `public/vendor/lucide-LICENSE.txt`).

-- Builds a layered .aseprite file from a Retro Mango Minis sprite JSON.
-- Frame 1 = Front, Frame 2 = Back (as seen from behind). One layer per part,
-- painted in the part's default color, so you can edit each part on its own.
--
-- Params: in=<sprite.json> out=<file.aseprite> png=<preview.png> scale=<n>
local p = app.params
local f = assert(io.open(p["in"], "rb"))
local src = f:read("a")
f:close()
local data = json.decode(src)

local W, H = data.width, data.height
local spr = Sprite(W, H, ColorMode.RGB)
spr.filename = p.out
app.transaction(function()
  spr:newFrame()
  spr.frames[1].duration = 1.0
  spr.frames[2].duration = 1.0
  local tagF = spr:newTag(1, 1); tagF.name = "Front"
  local tagB = spr:newTag(2, 2); tagB.name = "Back"

  local base = spr.layers[1]
  local function hexColor(h)
    h = h:gsub("#", "")
    return Color{ r = tonumber(h:sub(1, 2), 16), g = tonumber(h:sub(3, 4), 16), b = tonumber(h:sub(5, 6), 16), a = 255 }
  end

  -- palette hex values are passed in data.previewHex (written by the build script)
  local hexOf = data.previewHex or {}
  for i = #data.parts, 1, -1 do
    local part = data.parts[i]
    local layer = (i == #data.parts) and base or spr:newLayer()
    layer.name = part.id .. " [" .. part.key .. "]"
    layer.stackIndex = #data.parts - i + 1
    local color = hexColor(hexOf[part.id] or "#ff00ff")
    for fr = 1, 2 do
      local rows = (fr == 1) and data.front or ((data.back and #data.back > 0) and data.back or data.front)
      local img = Image(W, H, ColorMode.RGB)
      local any = false
      for y = 1, H do
        local row = rows[y] or ""
        for x = 1, W do
          if row:sub(x, x) == part.key then
            img:drawPixel(x - 1, y - 1, color)
            any = true
          end
        end
      end
      if any then spr:newCel(layer, fr, img, Point(0, 0)) end
    end
  end
end)

spr:saveAs(p.out)

if p.png and p.png ~= "" then
  local scale = tonumber(p.scale or "8")
  -- Side-by-side preview sheet (front | back) on a dark background.
  local sheet = Image(W * 2 + 3, H + 2, ColorMode.RGB)
  sheet:clear(Color{ r = 40, g = 36, b = 48, a = 255 })
  for fr = 1, 2 do
    local flat = Image(W, H, ColorMode.RGB)
    flat:drawSprite(spr, fr)
    sheet:drawImage(flat, Point(1 + (fr - 1) * (W + 1), 1))
  end
  sheet:resize(sheet.width * scale, sheet.height * scale)
  sheet:saveAs(p.png)
end
spr:close()

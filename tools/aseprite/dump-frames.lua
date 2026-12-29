-- Dump every frame of a sprite as rows of hex colours (flattened, visible layers).
-- Params: in=<file.aseprite> out=<pixels.json>
local p = app.params
local spr = app.open(p["in"])
assert(spr, "Could not open " .. p["in"])
local out = { width = spr.width, height = spr.height, frames = {} }
for fi = 1, #spr.frames do
  local img = Image(spr.width, spr.height, ColorMode.RGB)
  img:drawSprite(spr, fi)
  local rows = {}
  for y = 0, spr.height - 1 do
    local row = {}
    for x = 0, spr.width - 1 do
      local c = img:getPixel(x, y)
      if app.pixelColor.rgbaA(c) < 128 then
        row[#row + 1] = "."
      else
        row[#row + 1] = string.format("%02x%02x%02x", app.pixelColor.rgbaR(c), app.pixelColor.rgbaG(c), app.pixelColor.rgbaB(c))
      end
    end
    rows[#rows + 1] = table.concat(row, ",")
  end
  out.frames[fi] = rows
end
local f = assert(io.open(p.out, "wb"))
f:write(json.encode(out))
f:close()
spr:close()

-- Reads a layered .aseprite (made by json-to-aseprite.lua, then edited in
-- Aseprite) back into sprite rows. Each layer is a part; its key is the
-- character in [brackets] in the layer name. Frame 1 = Front, Frame 2 = Back.
-- Params: in=<file.aseprite> out=<rows.json>
local p = app.params
local spr = app.open(p["in"])
assert(spr, "Could not open " .. p["in"])
local W, H = spr.width, spr.height

local function rowsFor(frameNo)
  local grid = {}
  for y = 1, H do grid[y] = {} for x = 1, W do grid[y][x] = "." end end
  -- bottom layer first so upper layers win
  for _, layer in ipairs(spr.layers) do
    local key = layer.name:match("%[(.)%]")
    if key and layer.isVisible then
      local cel = layer:cel(frameNo)
      if cel then
        local img, pos = cel.image, cel.position
        for it in img:pixels() do
          local a = app.pixelColor.rgbaA(it())
          if a > 0 then
            local x, y = it.x + pos.x + 1, it.y + pos.y + 1
            if x >= 1 and y >= 1 and x <= W and y <= H then grid[y][x] = key end
          end
        end
      end
    end
  end
  local rows = {}
  for y = 1, H do rows[y] = table.concat(grid[y]) end
  return rows
end

local out = { width = W, height = H, front = rowsFor(1), back = (#spr.frames >= 2) and rowsFor(2) or {} }
local f = assert(io.open(p.out, "wb"))
f:write(json.encode(out))
f:close()
spr:close()

# Large colour textures, shrunk in light

## Why

A picture over 2048 pixels across is shrunk to fit when it is opened, by GD, which averages the
stored sRGB numbers. #491 made the smaller copies average light, as WebGL does, but left this
first step. Fine detail in such a picture still comes out dark: small print at 203 of 255 where
its light is 228, black and white lines at 128 where it is 188. Photographs don't change: their
neighbouring pixels are more alike. Ten photographed materials at 4096 (wood, brick, gravel,
bark and so on) gain 0.15 to 0.75 of a level on average, and denim 2.9.

## Measured (4096 by 4096, halved)

| | No JIT | JIT, as in Nextcloud's Docker image |
|---|---|---|
| GD, as numbers | 0.14 to 0.39 s | 0.19 s |
| PHP, in light, print | 0.78 s | 0.24 s |
| PHP, in light, stripes | 1.10 s | 0.38 s |

A thumbnail has 4 seconds in all, and a GLB may have several such pictures.

## Approaches

1. **Halve in light only a picture that needs it, while there is time (chosen).** 4096 blocks of
   2 by 2, spread over the picture, are compared both ways in about 4 ms.
2. Always halve in light. Photographs, which most large textures are, would pay for nothing.
3. Square the picture with GD's multiply effect, shrink that, and take the root. Within 9 levels,
   but with the copies it needs about as slow as doing it exactly, and dark colours need the
   numbers beside it.

## Design

- `Texture::open(..., bool $light)` and `TexturePace::open(..., bool $light)`: whether the picture
  is a colour. `GlbReader` says so for base colour and emissive textures, `ModelDrawingService`
  for `map_Kd`. A picture a GLB uses both as a colour and as data is opened again as data only when it was halved in light as it was opened.
- One of 2049 to 4096 across, halved to fit, is halved in light when the blocks gain 2 levels
  or more on average. Counting the blocks that differ instead took nine of the ten photographs
  for print, and they used up the time of the print after them. A small label on a large plain
  picture is missed so, and stays as it was. Larger ones, shrunk by 3 or more, still go by GD: at 8192 even the
  JIT takes over a second.
- All of them may take half the 30% of the time that halving in light may take, and each half
  of 30% of the time left. Given all of it, three large pictures of print left no time for the
  smaller copies of any, and came out as dark as before for half a second more.
- Once 128 rows are done, one that won't be ready in time is given up, and no other is begun. So
  a server without the JIT loses about a tenth of a second on one of 4096 by 4096, and shrinks
  it as numbers, as before. One of 2560 or 3072 it has the time for.
- After the first, one is begun only when at the pace so far there is time for it. With the
  JIT that is one large picture of print a thumbnail, sometimes two.
- The time it takes is not counted in the pace at which pictures are opened, or the next ones
  would be refused.
- Four pixels alike are copied, not mixed: a third faster on print.

## Tests

- `TexturePaceTest`: large stripes are half the light as a colour, half the number as data, and
  half the number when there is no time; a picture without fine detail is not halved in light.
- `GlbReaderTest`: a picture is opened once for all its uses, unless it was halved in light.
- `GlbReaderTest`, `ModelDrawingServiceTest`: a cube with large stripes looks like one with their
  light's grey.

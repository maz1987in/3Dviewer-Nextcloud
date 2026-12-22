# Finely patterned textures without moiré

## Why

A cube with fine black and white stripes comes out of the server with strong arcs across its
front that are not in the texture, and with a hard edge where the arcs stop and plain grey
begins. The browser's thumbnail of it has fainter arcs and no edge. Fabric, grilles, brick and
small print have the same trouble.

There are two causes:

1. **One smaller copy a place.** `Texture` reads the copy whose pixels are closest in size to
   the thumbnail's, so where the closest changes from one copy to the next, the look jumps. A
   graphics card with three's default filter blends the two copies on either side.
2. **Copies chosen for another picture's pixels.** They are chosen as sharp as the browser's
   512 pixels need, but the server reads one place for each of its 384. Detail a 512 picture
   can hold, a 384 one cannot, and it comes back as moiré.

## Measured

The approaches were tried out on 28 cubes (stripes and checks of 1 to 6 pixels in textures of 384 to 1024, small print, a
photo-like picture, plain white), then the stripes turned by 20 to 160 degrees, each against
the browser's thumbnail brought to 384. Contrast is the standard deviation of the pixels of the
front, whose own shading is divided out; moiré is that of blocks of 6 by 6 of them.

| What is read for a pixel | Off the browser's | Moiré | Contrast | Turned 135° | Drawing |
|---|---|---|---|---|---|
| the browser's thumbnail | 0 | 5.4 | 35.6 | 20 | |
| the closest copy (before) | 18.4 | 6.7 | 44.3 | 59 | 1 |
| two copies blended | 15.9 | 5.9 | 40.6 | | 1.3 |
| **two blended, chosen for 384 pixels** | 14.7 | 4.6 | 28.7 | 21 | 1.3 (1.2 as built) |
| two blended, at two places | 13.6 | 4.8 | 31.2 | 44 | 1.7 |
| two blended, at four places | 13.2 | 4.5 | 27.7 | 19 | 2.4 |

## Approaches

1. **Blend the two copies, and choose them for the server's own pixels (chosen).** Steady
   whichever way the pattern runs, less moiré than the browser's, and the least time.
2. Keep the browser's copies and read two places a pixel. Closer to the browser on straight
   patterns, but a pattern that runs along the line between the two places keeps its moiré.
3. The same at four places. The closest, by a little, for the most time. The drawing has 4
   seconds, and a material may have five textures.

## Design

- `Sampler::$blendsSmaller`: whether the filter blends two copies (`NEAREST_MIPMAP_LINEAR` and
  `LINEAR_MIPMAP_LINEAR`, three's default). With the others the closest is read, as before.
- `Texture::at()` and `alpha()` read the one or two copies and add them up by their shares.
- `MeshRenderer` gives `Facet::look()` the server's own pixel for textures. The spread of a
  highlight on a curve still goes by the browser's pixel (`BROWSER_PIXEL`).
- A mask still goes by the browser's pixel: from a smaller copy, thin leaves and wires would
  fall below the cutoff that the browser shows. So does the colour of such a material: a
  smaller copy mixes in more of the clear pixels, which many programs save as black. Wires two
  pixels wide came out at 106 so, against the browser's 118, and now at 117.
- Smaller copies are now needed from one texture pixel to a thumbnail pixel, not two, so a
  model with many large textures keeps more of them. Running out of memory can't be caught:
  a GLB with 20 different textures of 2048 did at 512 MB, before this too where they
  were seen small enough. A copy is made only while
  `Memory::has()` the room for it; without, the place is read from the larger copy.

The price is some contrast in stripes a few pixels wide, where the browser keeps more: 6 pixels
wide in a texture of 512 they have 72, against its 94 (111 before), and are further from its
thumbnail than before (28 against 23). On average over the cubes it is nearer.

## Tests

- `TextureTest`: half-way between two copies a place is half of each; a filter that doesn't
  blend reads one; alpha is blended too.
- `TextureTest`: with little memory left a place is read from the copies there are.
- `GlbReaderTest`: thin wires of a mask cover as much as in the browser, as light.
- `ObjTexturesTest`: the front of the stripes cube has no more contrast than the browser's,
  straight and turned; wider stripes are still seen.
- The tests that compare GLB and OBJ thumbnails with the browser's colours hold.

## Not in scope

Pictures over 2048 across are still shrunk by GD as numbers first.

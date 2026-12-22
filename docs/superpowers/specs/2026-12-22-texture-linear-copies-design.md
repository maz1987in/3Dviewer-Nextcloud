# Colour textures seen small, mixed in light

## Why

A texture seen smaller than its pixels is read from a smaller copy, as a graphics card reads
its mipmaps. `Texture` makes those copies with GD's `imagescale(..., IMG_BOX)`, which averages
the stored sRGB numbers. WebGL makes the mipmaps of an sRGB texture, which three uses for every
colour texture, by averaging in linear light. Where a texture's detail is finer than the
thumbnail's pixels, the server's thumbnail comes out darker than the browser's. Black and white
stripes two pixels wide on the top of an OBJ cube came out at 113 on the server and 167 in
the browser. GLB and OBJ thumbnails both have it. In a thumbnail most textures are seen smaller than
their pixels, so fine detail is common: text on labels, fabric, grilles, wood grain.

## What the browser does

- three marks base colour and emissive textures sRGB (`SRGBColorSpace`), and WebGL 2 stores
  them as `SRGB8_ALPHA8`. `generateMipmap` decodes, averages and encodes again, so each mipmap
  pixel is the mean light of the pixels under it. Alpha is averaged as a number.
- Data textures (roughness and metalness, normal, occlusion) are linear, so their mipmaps
  are the mean of the numbers.

## Approaches

1. **Halve colour copies in PHP, in linear light, and store them in sRGB (chosen).** Each
   output pixel is the mean of the linear light of the 2 by 2 under it, encoded back to sRGB.
   That keeps 8-bit sRGB's precision in the darks. Measured: 0.27 s to halve 2048 by 2048
   without the JIT, 0.10 s with it; each level after is a quarter of that. It is done only
   when a colour texture is seen small enough to need a copy.
2. Convert to linear with `imagegammacorrect`, then halve with GD. It is fast, but 8 bits of
   linear light leave almost no steps in the darks: sRGB values below about 20 become 0 or 20,
   and smooth dark textures change. Rejected.
3. Store linear levels in 16 bits, split across two GD images. A rounded high byte costs the
   same as 8-bit linear wherever the pixels differ. Rejected.

## Design

- `Texture` keeps two sets of smaller copies, made when first asked for.
  - The present one serves data textures and alpha.
  - The new one, in light, serves colour textures; level 0 is shared.
  - Each level of light is made from the one before, by `halvedInLight()`: a pixel's red,
    green and blue are decoded with the exact sRGB curve, averaged, and encoded through a
    4096-step table. Alpha is averaged as a number.
  - For an odd size, the last column or row is left out, as `imagescale` to half does.
- `Texture::at(..., bool $light = false)` and `TextureMap::at(..., bool $light = false)`.
  MeshRenderer passes `true` for base colour and emissive textures.
- Halving in light is slower than GD: four colour textures of 2048 by 2048 on an OBJ took
  the drawing from 0.3 to 1.3 seconds of its 4. A GLB has no cap on its textures, and a
  thumbnail that runs out of time is left to the browser. So `TexturePace` paces it: the
  copies of a thumbnail's textures may be halved in light in at most 30% of the time left
  when it begins, and each in at most 30% of the time left when it is halved, at the pace
  of those halved before, or at first 2e-7 seconds a pixel, about four times this Mac's
  without the JIT. A halving still going past its time is stopped. Beyond that, they are
  halved by GD as numbers, as before: a little darker, but drawn.
- A mask reads the light copies of its colour texture: their alpha is mixed as a number, as
  WebGL mixes an sRGB texture's, so a masked texture keeps one set of copies, not two.
- Unchanged: a picture larger than 2048 across is still shrunk to fit by GD, once, for both
  sets. That copy is shared with data textures, which must not be mixed in light. Fine
  detail in such a picture still comes out a little darker.

## Tests

- `TextureTest`:
  - black and white stripes seen small read as half the light when read as colour, and as
    half the number when read as data;
  - a smooth dark picture reads the same, seen small or not;
  - an odd-sized picture halves without reading past its edge.
- `TexturePaceTest`: with a minute left, stripes seen small read as half the light; with
  half a second, a picture of a million pixels is halved as numbers; so it is with 0.2
  seconds left of a second; and a halving thought to take no time is stopped when it runs
  over.
- `ObjTexturesTest`: the stripes cube's top matches the browser's 167.

## Not in scope

On the same cube's front, the stripes are about one texel of the first smaller copy to a
pixel, and the server reads one place a pixel, so they come out as moiré whatever the copies
are. The 74 that #490 gave as the darkening was one point of that moiré. Reading more places
a pixel where a texture is that fine is a change of its own.

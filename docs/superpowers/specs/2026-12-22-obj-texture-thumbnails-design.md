# Server thumbnails of OBJ models with textures

## Why

#489 drew an OBJ in the colours of its MTL file on the server, but left every library with a
texture (`map_Kd`) to the browser. Most OBJ files exported with materials have one, so their
thumbnails still wait for someone to open the folder in a browser, and a folder of them
never gets thumbnails if nobody does. The server already draws GLB textures with GD
(`Texture`, `TextureMap`, `Maps`), so OBJ textures can use the same code.

## What the browser does (the reference)

`parseMtlManually` in `src/loaders/types/obj.js`, the loader's texture code, and three's
OBJLoader:

- `map_Kd` sets `_mapPath` to the rest of the line, its words joined by single spaces. The
  texture loader looks for that name among the fetched companions: first the whole name, then
  the part after the last `/` or `\` (and its percent-decoded form), in any case. The
  companions are fetched by `parseMtlTexturePaths`, which takes the last word of a map
  with options and keeps runs of spaces. A map with options, `map_Kd -s 1 1 1 t.png`, is
  therefore fetched but never found: it is drawn untextured (measured).
- A material with a `map_Kd` is drawn white unless its `Kd` is near black
  (0 < luminance ≤ 0.05). The texture is multiplied by that colour.
- The texture is sRGB, flipped as WebGL flips an `<img>` (v = 0 is the bottom of the
  picture), repeated past its edges, linear with mipmaps. Its alpha is ignored: the
  material is not transparent (measured, the see-through case is solid).
- `.tif`, `.tiff`, `.tga` and `.dds` are skipped and draw white.
- Bump and specular maps (`map_Bump`, `bump`, `map_bump`, `map_Ks`, `map_Ns`) load only
  when some material has a `map_Kd` line. As with `map_Kd`, one with options is never
  found. Other maps (`map_Ka`, `map_d`, `disp`, `refl`, …) are ignored.
- OBJLoader: `vt u v` is read with `parseFloat`. A face corner's texture index is the
  part between its first and second `/`, read with `parseInt`, from 1 or back from the
  latest. A face whose first corner has none gets (0, 0) at every corner. A missing or
  out-of-range index elsewhere gives NaN.
- Where the texture is found: relative to the MTL's folder (`normaliseRef`). Signed in,
  a path with a folder goes through `PathLocator`. A bare name takes the first match in
  the folder listing, in any case. On a share, `ModelDependencyResolver::resolve` and
  `PathLocator` handle both. If the lookup fails, the browser also looks in subfolders and
  the usual texture folders.

## Approaches

1. **Load the texture in the service and pass it to MtlReader through a closure (chosen).**
   MtlReader stays free of file access and testable with a fake loader. The service
   resolves the file through `ModelDependencyResolver` and opens it with GD, paced against
   the drawing deadline as GLB textures are.
2. Return the texture names from MtlReader and attach the textures afterwards. That needs
   a second structure to carry the names and to rebuild the surfaces. More moving parts,
   for the same result.
3. Also look in subfolders and the usual texture folders, as the browser does when the
   lookup fails. That would need directory listings for every thumbnail. Those models stay
   with the browser for now.

## Design

- **MtlReader::read($text, ?Closure $texture = null)**
  - `$texture(string $reference): ?TextureMap`.
  - Without a closure, a `map_Kd` is refused, as now.
  - With one, each material's last `map_Kd`, if not empty, is passed. Null from the closure
    refuses the library.
  - The textured-`Kd` rule turns the colour white.
  - The surface is `Surface::phong(..., maps: new Maps($map))`.
- **Map values refused:** a `map_Kd` value that
  - starts with `-` (options),
  - holds `%` or `:`,
  - holds a run of blanks other than one space,
  - or shares the name after its last folder with another, different `map_Kd` in the
    library (the browser would find one file for both).
- **Bump and specular maps.** When no material has a `map_Kd` line, they are ignored, as
  the browser ignores them. Otherwise one that is empty or has options (and no folder in
  the value) is ignored, and any other is refused.
- **ObjReader.**
  - When a material has a texture, it reads `vt` and records each corner's place on the
    texture, in two new heap strings.
  - A heap also records whether any of its corners lacked a valid place: a missing, empty
    or out-of-range index, or a `vt` that is not two finite numbers.
  - A textured material with such a corner is refused. An untextured part has no places.
- **TextureMap.** `Sampler()` with repeat and linear mipmaps, set 0, and the transform
  `[1, 0, 0, 0, -1, 1]`, so v runs up the picture.
- **ModelDependencyResolver::libraryTexture(File $model, File $library, string $reference): ?File**
  - The reference is normalised relative to the library's folder within the model's.
  - It is located with `PathLocator`, and must be a file with extension png, jpg, jpeg or
    webp, of at most 32 MiB, on the model's own storage and mount (the thumbnail is shared).
  - A bare name in a folder holding two names that differ only in case is refused, because
    the browser's listing might pick the other one.
- **TexturePace.** It is taken out of `GlbTextures` and paces opening against the deadline.
  MtlReader opens each reference once, and two references can't name one file, as they
  would share the name after their folder, so no cache is needed.
- Anything not found or not opened leaves the thumbnail to the browser.

## After review

- The thumbnail fetches every map line's picture in file order, and takes the first of a
  name. A `map_Kd` is refused unless the first map line naming its file name is its own.
- OBJ textures keep at most 16,777,216 pixels in all, and the memory check is repeated
  after they are opened, with room for their smaller copies.
- A textured OBJ with a lone CR, NUL, form feed, or a space or line end outside ASCII is
  refused: JavaScript and PHP would count its `vt` lines differently.
- A library in a folder named `0` is looked up there, not beside the model.

## Not in scope

- Textures the browser finds only in subfolders or the usual texture folders.
- Bump and specular maps that do load (refused).
- Animated or Exif-turned pictures (Texture refuses them already).
- A pattern much finer than the thumbnail's pixels comes out darker than in the browser.
  `Texture` averages its smaller copies in sRGB (GD's `imagescale`), while WebGL averages
  an sRGB texture in linear light: black and white stripes two pixels wide come out at
  74 on the server and 128 in the browser. GLB textures share the code and the difference.
  Fixing it is a change to `Texture` of its own.

# Server-drawn thumbnails of OBJ models with materials

## Why

The server draws thumbnails of OBJ files without a material library (`ObjReader`). Most exporters write an MTL beside every OBJ: Blender, Fusion 360, SketchUp, Rhino, MeshLab and CAD programs do. Those OBJs are left to the browser. So they have no thumbnail in Files, in the mobile apps or on a public link until someone with edit rights opens their folder in a browser.

## Goals

- An OBJ whose MTL gives plain colours gets the thumbnail the browser would draw: the same colours, highlights and sides.
- Nothing is drawn differently from the browser. A thumbnail is kept until the OBJ changes, so a wrong one would stand in the browser's way.

## Non-goals

- Textures (`map_Kd`), bump and specular maps. They are left to the browser for now; a later step can read PNG and JPEG with GD, as GLB does.
- Transparency.

## Anti-goals

- Reading a file the preview's reader can't. The MTL is found from the OBJ as the reader sees it, through `ModelDependencyResolver`, which already limits companions to what the model declares.
- A thumbnail drawn without the MTL when the browser would draw it with one.

## What the browser does

Measured in the thumbnail worker, and read from `src/loaders/types/obj.js` and three 0.188's `OBJLoader`.

- **Which library:** the first `mtllib` line, the whole rest of the line (`findMtlReference`), matched among the companions by its name.
- **Which parser:** three's `MTLLoader.parse()` creates its materials only when asked, so the loader always finds none and falls back to `parseMtlManually` (see the MTL zero colours fix). So the app's parser is what draws every OBJ:
  - Each material is a `MeshPhongMaterial`, white, drawn from both sides (`DoubleSide`), with three's default specular 0x111111 and shininess 30.
  - `Kd` and `Ks` are linear colours as written (since the MTL zero colours fix). Green and blue that are not given are the red; a line with no number is 1 (Kd) or 0 (Ks). A decimal comma is read as a point.
  - `Ns` is the shininess, 30 when it is 0 or no number, read as `parseFloat` reads it (`Ns 96,07` is 96).
  - `d` below 1, or `Tr` above 0, makes it transparent.
  - `map_Kd`, `map_Bump`, `bump`, `map_bump`, `map_Ks` and `map_Ns` are textures. Every other keyword (`Ka`, `Ke`, `Ni`, `illum`, `map_d`, `refl`, …) is ignored.
  - Commands are case-sensitive.
- **Which material a face gets:** OBJLoader's `usemtl` (followed by a space; the name is the rest of the line), measured in the worker:
  - Faces before an object's first `usemtl` are in that material.
  - An object that names none is in the library's first.
  - The first `o` or `g` names the object already begun. After that, each begins an object, which takes the one before's last material unless that had no name.
  - An empty name, or one the library lacks, is the library's first material. "First" is in the order a JavaScript object lists its keys: names that are array indices first, in ascending order.
  - A name the library lacks that every JavaScript object has (`constructor`) finds that property, which is no material.
- **A material from an MTL** ignores `s off` (no flat shading) and the vertex colours.
- **No MTL found:** the defaults, as an OBJ without `mtllib` is drawn (what `ObjReader` does today).

## Approach

The approaches considered:

- **Read the MTL on the server and draw it with `MeshRenderer` (chosen).** It is the same pipeline as GLB, and the server already resolves companions safely.
- **Convert the OBJ+MTL in the browser only.** That is today's state, which is the problem.

The parts:

- **`ModelDependencyResolver::materialLibrary(File $obj, string $head): ?File`:** the MTL that the first `mtllib` followed by a space names (the rest of the line), normalised and found as `/dep/` finds it (`normalise`, `readableSibling`, which recovers a difference in case). It is null in these cases:
  - there is none;
  - it isn't an `.mtl` file;
  - it is larger than 1 MB;
  - the OBJ's keyword is in capitals, or a line with it has bytes outside ASCII. The browser takes the first `mtllib` in any case but fetches only lowercase ones, and JavaScript trims a byte-order mark and spaces outside ASCII;
  - it is on another storage or mount than the OBJ. Some mounts wrap another's storage and report its id. A thumbnail is stored for the file and every user sees it, and an OBJ shared on its own sits, for the person it was shared with, beside files of theirs.
- **`MtlReader`:** parses an MTL as `parseMtlManually` does, into `Surface::phong` materials with a colour, a specular colour and a shininess, drawn from both sides, ordered as JavaScript lists them. It refuses (null) an MTL:
  - with no material;
  - with a transparent material;
  - with a map the browser loads (an empty one loads nothing);
  - with a negative or endless shininess;
  - with a material called `__proto__`;
  - with bytes outside ASCII other than in comments, where JavaScript's spaces and decoding differ from PHP's.
- **`ObjReader`:**
  - takes the materials, and accepts an OBJ with `mtllib` (whatever its case) only when it has them;
  - assigns each face its material by the rules above, one part per material and kind of normal;
  - ignores vertex colours and `s off` with materials;
  - refuses a `usemtl` name outside ASCII, or one of JavaScript's object properties that the library lacks.
- **`ModelDrawingService`:** for an OBJ whose head names a library, finds the MTL (at most 1 MB) and hands it to the reader. No MTL found → null, so the browser draws it.
- **`Surface::phong`** gains a specular colour and a shininess, defaulting to three's. `MeshRenderer`'s Phong term uses them instead of its constants.

## Left to the builder

- **Changes to the MTL:** a changed MTL doesn't change the OBJ's ETag, so the thumbnail stays as it was, as the browser's does.

## Measured

Against the browser's worker thumbnails of the same cubes (512 px against 384, matched by position):
- Inside the faces, the mean difference is about 0.1 levels of 255, and 1.3 for a shiny material (`Ks 1`, `Ns 10`). 95% of pixels are within 0 to 6.
- A shiny sphere's highlight is within 14 levels.
- The larger maximums are on edges between faces, where the two sizes sample different sides.
- three's Fresnel term for Phong is left out, as it was: at the thumbnail's light and view it changes nothing visible.

## Testing

- `MtlReaderTest`: every rule above, each refusal.
- `ObjReaderTest`: colours from an MTL in the browser's measured values; material assignment; both sides drawn; vertex colours and `s off` ignored with an MTL.
- `ModelDrawingServiceTest`: an OBJ whose MTL can't be found is left to the browser.
- The resolver's test, for `materialLibrary`.
- Measured against the browser's thumbnail of the same cubes, whole image, not only three points.

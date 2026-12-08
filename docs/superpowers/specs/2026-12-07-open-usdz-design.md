# Open USDZ models — design

Date: 2026-12-07. Status: decided (autopilot; every call below is the builder's own).

## Why

USDZ is how a phone saves a 3D capture. Apple's Object Capture, Polycam, Scaniverse and
Reality Composer write it, and so do Blender, Cinema 4D and Substance for AR. Apple uses it
for AR Quick Look. The viewer already exports USDZ and hands it to AR Quick Look. But a
USDZ uploaded to Nextcloud is an unknown file that cannot be opened, has no thumbnail and
does not show in the 3D views.

three.js r187, which the app ships, reads USDZ in both of USD's encodings: text (USDA) and
binary (USDC, which is what phones write). It also reads the stage's unit and up axis,
textures, skinned meshes and animations.

## Goals

- A `.usdz` file opens in the viewer wherever a model opens: Files, the app's page, public
  links and embeds. It opens with its textures, upright and at its real size.
- It gets a thumbnail and a 3D tab in Files, and a card in link previews, like any mesh.
- It works with the mesh tools: Parts lists its prims by name, and measurements, Print
  check, Compare, Export, View in AR and Send to slicer work on it.
- An animated USDZ plays with the animation controls.

## Non-goals

- Loose `.usd`, `.usda` and `.usdc` files. They usually name other layers and textures
  beside them, which makes them a multi-file format. They are left for later.
- A choice of variant. The file's default variant is drawn.
- The attributes a prim carries (`customData`, `userProperties`) in Parts.
- Handing a USDZ model to AR Quick Look as it is. View in AR exports the scene, as it does
  for every model.

## Anti-goals

- A request for anything the file names outside itself. A texture path that is not in the
  package is not fetched from the server or from anywhere else, as for glTF.
- A model 100 times too large. A stage that does not say how long its unit is is in
  centimetres: USD's fallback, and what AR Quick Look draws.

## Decisions

- **Type:** `model/vnd.usdz+zip`, IANA's registration, for `usdz` only. It is registered
  in every list the parity check keeps in step: `SupportedFormats` (both maps),
  `mimetypemapping.json`, `viewer-config.js`, the loader registry and the viewer's MIME
  list. The icon is a USDZ file icon in the style of the others.
- **Loader:** `src/loaders/types/usdz.js` runs three's `USDLoader` with a
  `companionLoadingManager()` and no companions. Any texture URL that is not a `blob:` or
  `data:` URL becomes the placeholder that requests nothing.
- **Textures:** the loader hands the model over once every texture has settled: the
  root's, which `USDLoader`'s `onLoad` waits for, and those of the layers it references,
  which have composers of their own. A texture that fails is left out (three
  warns), and the model still opens.
- **Unit:** the scene is in metres. three scales the root by the stage's `metersPerUnit`
  when it is authored. When it is not, or is not a length above 0, the loader scales by
  0.01. The value used is recorded on the root as `userData.usdMetersPerUnit`, the file's
  unit, and as `userData.viewerScale`, which the unit code divides back out as it does
  for FBX. So measurements, the 3D tab and Align read a centimetre stage in centimetres
  and a metre stage in metres. It is not a unit the user picks.
- **Telling unauthored from 1:** three's `USDComposer.compose` is wrapped once to record,
  for the group it returns, the root layer's `metersPerUnit` as authored (in a `WeakMap`,
  so nothing shows in Parts). A unit test on a stage without it pins this to three's
  internals, so an upgrade that breaks it fails the test.
- **Whole-number vectors:** OpenUSD writes a vector whose components are all whole
  numbers from -128 to 127 into the value itself, a signed byte each. three r187 reads
  this for float and int vectors, but not for `double2/3/4` and `half3/4`. A
  `translate (0, 0, 4)` then reached the composer as a number, and the file failed to
  open. The loader teaches three's `USDCParser` those five types, once, as it wraps the
  composer.
- **Up:** a stage whose `upAxis` is `Z` is turned to Y-up by three, on the root, as the DAE
  loader turns a Collada scene.
- **Animations:** the root's `animations` are handed over as the glTF and DAE loaders hand
  theirs, when there are any.
- **Empty:** a file with nothing to draw fails as "No geometry found in the USDZ file", as
  AMF does.
- **Thumbnails:** the background worker runs the same loader. Its patched `ImageLoader`
  decodes the package's `blob:` textures, and its resource guard refuses anything else.

## Left to the builder

- The fixtures. They are written with the OpenUSD library (`usd-core`): a binary (USDC)
  package with a texture, in centimetres, Z-up, and with two named prims. Text stages for
  the edge cases are zipped in the tests.

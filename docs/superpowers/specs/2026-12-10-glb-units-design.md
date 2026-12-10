# GLB export in metres

## Intent

glTF is in metres by specification. The viewer's scene unit is whatever the model was
loaded in: millimetres for an STL, OBJ or CAD file, inches when that unit was chosen,
metres for a glTF. `exportAsGLB` wrote scene units as they were, so a 20 mm STL part became
a GLB 20 metres long in Blender, a game engine or the viewer itself. 3MF and USDZ already
convert, using the `millimetresPerUnit` every exporter is handed from `utils/sourceUnits.js`.

## Goals

- A GLB holds the model at its real size, in metres, for every format and chosen unit.
- A model opened from a glTF is written as it came: no extra node, no rescale.
- The model in the viewer is never moved or scaled to write it.

## Non-goals

- OBJ, STL and PLY record no unit; they stay in scene units.

## Approaches

1. **Wrap in a scaling group (chosen).** The way `buildUsdz` writes metres: a group named
   "Model" with scale `millimetresPerUnit / 1000`, with the model listed as its child for
   the exporter only. Nothing in the scene changes, and an asynchronous parse cannot catch
   the scene mid-change. The group moves from `usdz.js` into a shared `inMetres`, used by both.
2. **Scale the model in place while writing** (`withMillimetres`, as Send to Slicer does).
   It changes the scene, and GLTFExporter's parse is asynchronous, so a frame could draw
   the model a thousandth of its size. Rejected.
3. **Scale the written buffers.** Rewrites every position accessor; much more code for the
   same file. Rejected.

## Decisions

- `exportAsGLB` takes `millimetresPerUnit` with a default of 1, as `exportAs3MF` and
  `exportAsUSDZ` do. ThreeViewer passes the model's; Export each part already passed it.
- A scene already in metres, or a factor that is not a positive number, gets no group.

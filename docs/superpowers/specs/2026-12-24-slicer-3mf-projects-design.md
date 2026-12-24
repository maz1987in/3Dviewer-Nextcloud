# Slicer projects in 3MF: filament colours, painted faces, no helper shapes

## Why

Bambu Studio, OrcaSlicer and PrusaSlicer save their projects as 3MF. The mesh is standard 3MF, but which filament each part prints in, which faces are painted and which volumes are only helpers (modifiers, support blockers, negative parts) is in the slicer's own files and attributes. three's `ThreeMFLoader` reads none of it, so a multicolour project opens plain white, with its helper volumes as solid blocks over the model.

## Goals

- A part is drawn in the colour of the filament it prints in.
- Faces painted with the multi-material brush are drawn in the filament they are painted with, also where a stroke covers only some of a triangle.
- Volumes that are not printed as parts are left out: of the picture, and so of the size, the statistics, Print check and exports.
- Parts have the names the slicer shows.

## What the slicers write

Taken from the slicers' source (BambuStudio `bbs_3mf.cpp`, PrusaSlicer `3mf.cpp`, both `TriangleSelector.cpp`), not from files saved by them: none could be fetched for this work, so the fixtures are written by hand to the same conventions.

- **Bambu Studio, OrcaSlicer and their forks.** An object on the plate is made of components, one a volume. The meshes are often in model parts of their own, which `p:path` names.
  - `Metadata/model_settings.config`, XML: `<object id>` is the object on the plate, `<part id subtype>` a volume, whose id is its component's `objectid`. The subtypes are `normal_part`, `negative_part`, `modifier_part`, `support_enforcer` and `support_blocker`. `<metadata key="extruder" value="2"/>` is the filament, counted from 1.
  - `Metadata/project_settings.config`, JSON: `filament_colour` is a list of `#RRGGBB` or `#RRGGBBAA`.
  - `paint_color` on a `<triangle>`.
- **PrusaSlicer.** An object is one mesh, in the root model, that holds all its volumes one after another.
  - `Metadata/Slic3r_PE_model.config`, XML: `<object id>` with `<volume firstid lastid>`, a run of triangles, whose `volume_type` is `ModelPart`, `NegativeVolume`, `ParameterModifier`, `SupportEnforcer` or `SupportBlocker` (`modifier` = 1 in older files).
  - `Metadata/Slic3r_PE.config`, lines of `; key = value`: `extruder_colour` and `filament_colour`, lists divided by `;`. The extruder's colour is used where it is set, else the filament's, as the slicer does.
  - `slic3rpe:mmu_segmentation` on a `<triangle>`.
- **Both.** A volume's own extruder comes before its object's; 0 or none means the object's, and then the first. An extruder past the last colour is drawn in the first colour.
- **Painted triangles.** The code is a string of hexadecimal digits read from its last to its first. A digit's low two bits are how many sides are split. With none split it is a face: the high two bits are its filament (0 is the volume's own), and 3 means the next digit plus 3. Otherwise the high two bits are the corner the split starts from, and the pieces follow, the last one first.

## Choices

- **After three has built the scene, not instead of it.** The slicer's structure is read from the model parts' text and walked beside three's tree, which has the same shape. Where the two don't agree, the model stays as three made it. The text is read only for a file that has one of the slicer files.
- **The slicer's own word on a helper.** Only its settings leave a volume out. `type="other"` alone does not, as the 3MF specification allows it for anything.
- **Never an empty model.** With nothing but helpers in the file, all are shown.
- **Standard colours first.** An object with a 3MF colour group, base material or texture keeps it.
- **Left out rather than hidden.** A hidden volume would still count in the size, the statistics and Print check.
- **One mesh a part, one group of triangles a colour**, as STEP parts with painted faces are. Print check and Parts see the part whole.
- **Split triangles are split, and their neighbours with them.** A stroke cuts a triangle at the middles of its sides. Drawn just so, the triangle beside it has a corner in the middle of its side, which Print check would call a hole. So each triangle with such a corner on a side is cut there as well, and a closed mesh stays closed. Past 1,500,000 triangles in a part, each triangle is drawn whole, in the filament that covers most of it.
- **Dark filaments are lifted**, black to a dark grey (`#5a5a5a`). The colour alone would hide the shape: a black surface takes no light. The lift gets smaller up to `#808080`, where it ends, so black and dark grey in one project stay apart.
- **Damaged or unknown codes** are drawn in the part's own filament.
- **The server leaves these files to the browser.** Nearly all carry the slicer's own picture, which is used first, so a second reader of the slicers' settings in PHP would serve few files and could only drift from this one.

## What changes for existing files

- A project with one filament is drawn in that filament's colour instead of white.
- Size, volume, triangle counts, Print check and exports no longer include helper volumes. A painted part has more triangles than the file.

## Out of scope

- Cutting negative parts out of the model.
- Colours by height (layer ranges, filament changes at a layer), seam and support painting, fuzzy skin.
- Showing which filament a part has, and showing helpers on request.
- Writing colours in the 3MF export.

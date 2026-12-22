# Line types in DXF drawings

## Why

A DXF line can have a line type: dashed for hidden edges, long and short dashes for centre lines, dots, and so on. Mechanical and architectural drawings lean on them; a hidden edge drawn solid reads as a visible one, and a centre line drawn solid looks like an edge. The viewer draws every line solid, and the README says so.

## Goals

- Lines drawn in their line type's pattern of dashes, gaps and dots, in the viewer and in thumbnails.
- The pattern resolved as CAD programs resolve it: the entity's own line type, BYLAYER (the layer's), BYBLOCK (the inserting block's), scaled by the entity's line type scale and the drawing's `$LTSCALE`.
- Measuring, snapping, the segment count and every other use of the geometry unchanged: a dashed line is still one line.

## Non-goals

- Shapes and text inside complex line types (a fence line's crosses, a gas line's "GAS"). Their dashes and gaps are drawn, the shapes are not.
- Paper-space scaling of patterns in viewports (`PSLTSCALE`).
- Line weights.
- Dashes in a render mode with materials of its own (Clay, X-ray), and in exports of geometry.

## Anti-goals

- A pattern so fine at the current zoom that it shimmers or turns a line grey: below a few pixels per repeat the line is drawn solid, as CAD programs do.
- A line breaking into separate pieces that snapping or measuring would treat as ends.
- A line type the file names but does not define, or defines without a pattern, making the line vanish: it is drawn solid.

## Approaches

1. **Line type in dxf-viewer's batches, dashes in a shader (chosen).** dxf-viewer batches geometry by layer, colour and line type, but its `_GetLineType` returns 0 for everything ("XXX lookup"), and flattening a block drops the line type. A subclass fills both in. The primitives are read one batch at a time, so each carries its batch's line type. The lines of a line type get a distance along each polyline, and a material that discards the gaps.
2. **Cut the lines into dashes.** Simple to draw, but each dash is a line of its own: snapping finds its ends, the segment count multiplies, and a zoomed-out drawing has millions of dashes.
3. **Ask upstream for line types.** The right home in the long run, but the viewer would wait for it.

## Design

- **Resolving** (`src/drawings/lineTypes.js`, `LineTypeScene extends DxfScene`). `_GetLineType` gives a key: null for continuous; otherwise the line type's name and the entity's scale. BYLAYER takes the layer's line type, from the LAYER table. In a block definition, an entity whose layer comes from the INSERT keeps BYLAYER, and BYBLOCK stays BYBLOCK; both are resolved when the block is placed. Outside a block, BYBLOCK is continuous. A name the LTYPE table lacks, CONTINUOUS, and a pattern of no length are continuous.
- **Blocks.** A block placed once is flattened into the drawing's batches (`_FlattenBatch`, overridden to resolve the key against the INSERT's). A block placed many times stays a definition plus instances; the reader resolves each definition batch's key against the instance batch placing it. Nested blocks resolve BYBLOCK to the outermost INSERT, as dxf-viewer does for colours.
- **Reading** (`readLineTypedPrimitives`). For each batch, a `SceneReader` over that batch alone (with the definition batches of the block it places, one at a time) yields its primitives, tagged with the batch's resolved key. `SceneReader` itself yields no line type.
- **Patterns.** `readDxf` returns `lineTypes`: for each key, the pattern in drawing units, its elements multiplied by `$LTSCALE` and the entity's scale. Positive is a dash, negative a gap, zero a dot.
- **Drawing** (`buildDrawing.js`, `dashedLines.js`). Lines are grouped by layer, colour and line type. A group with a pattern gets a `lineDistance` attribute that runs along each polyline from its start, and a `LineDashedMaterial` whose dash test is replaced (`onBeforeCompile`) by the pattern: a fragment is kept when its distance, modulo the period, falls in a dash. A dot or dash shorter than a pixel is drawn a pixel long. A period shorter than three pixels draws the line solid. The material keeps `color`, so the colour still follows the background.

## Testing

- `readDxf`: an entity's own line type, BYLAYER, BYBLOCK in a block placed once and in one placed many times, `$LTSCALE` and the entity's scale, CONTINUOUS and an unknown name.
- `buildDrawing`: a dashed group's distances run along each polyline; a continuous group is unchanged.
- The pattern test, as JavaScript the shader mirrors.
- Playwright: a dashed line in the viewer has gaps where the pattern puts them, and a continuous one has none.

## After review

A fresh review found one critical fault and three important ones, all fixed with tests that failed first:

- **Keys are numbers.** String keys compared equal to the 0 dxf-viewer gives its own dimension, hatch and face-edge lines, so batches merged: dimension lines came out dashed, or a dashed line solid, by the order of the file. Keys are now whole numbers interned per scene.
- **Layer 0 in blocks.** A block's BYLAYER line on layer 0 takes the line type of the layer the INSERT is on, as CAD draws it, not layer 0's.
- **One reader.** A SceneReader per batch indexed every layer each time (3000 layers: 361 ms against 4 ms); one reader is now handed each batch.
- **INSERT scale.** A placed block's patterns scale with the INSERT, per instance.

Also fixed: a pattern of gaps only is drawn solid instead of vanishing, and a test pins the shader patch. Deferred: a nested INSERT's own line type for BYBLOCK content (the outermost INSERT's is used, as for colours) and the inner INSERT's layer for its layer-0 content; patterns restarting at each vertex of short polylines but running through the corners of long ones (AutoCAD restarts at each vertex unless PLINEGEN is set) and at 64K-vertex chunk boundaries.

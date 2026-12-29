# Drawings: what lies on top of what

## Problem

A DXF or DWG is painted layer by layer: every fill, then every line. Text is made of filled letters, so a fill on one layer can hide the text on another, and which of the two wins depends on the layers' names. A fill never covers a line, even where the drawing has it on top. Masks (WIPEOUT), which clear what is under them, are left out without a word.

## What it does

Things are painted in the drawing's order: as they come in the file, or as its SORTENTSTABLE says when somebody used "Bring to front" in the CAD program. This goes for what is in a block too.

- A mask is painted in the colour of the background. Without a background (a thumbnail) it clears what is under it.
- The outline of a fill stays visible. Files without an order table often have the outline first and its fill after it, which would cover half of the line. The outline is moved to just after its fill: a line, polyline, arc or circle whose corners are all corners of the fill.
- The arrowheads and text of a dimension are not fills. Neither are 3D faces, of which CAD draws the edges.
- A fill that is see-through in the CAD program (its own transparency or its layer's) is see-through here, or it would now hide the plan under it.

## How

Splitting the drawing into one object per entity would be exact and far too slow. Only a fill over something of another colour needs an order, so each entity gets a **level**:

- a fill goes one level above whatever of another colour it lies on;
- a line, text or point goes on the level of the highest fill below it.

Within a level: fills, text, lines, points, as before. What overlaps is found with a grid of cells laid over the drawing. The grid can only find too much, and that costs a level, not a wrong picture. Most drawings stay on a few levels, and one without fills on a single one, with the same objects as before.

- `drawOrder.js`: the order table, and the order of entities.
- `levels.js`: the grid.
- `drawingScene.js`: gives each batch of dxf-viewer its level, as part of its key. A block has levels of its own, added to the level it is placed on.
- `buildDrawing.js`: an object per layer, colour, line type and level, `renderOrder` from its level.

An object on a further level is a child of the first one of its kind. It has no row in Parts and no number: links know parts by number, so a link made before this still hides what it hid. Masks have neither as well, and go with their layer. The tint on a chosen part is painted on each of its levels.

The grid gets coarser when a drawing has thousands of fills as large as itself, so that finding the levels takes a second or two at most.

## Limits

- At most 64 levels. Beyond them things are painted as before: fills, text, lines.
- A layer with nothing but masks has no row in Parts, so they can't be switched off there.
- Transparency of lines and text is not read: they are solid. A fill in a block in a block that takes its transparency from where it is placed takes it from the outermost one, as it does its layer.
- Text with a background of its own (MTEXT's "background mask") gets none.
- Lines don't cover each other in order; they are a pixel wide.
- Models in space are not affected: there depth decides.

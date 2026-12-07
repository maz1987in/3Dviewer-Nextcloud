# Export only the parts chosen

**Status:** built on autopilot; every decision below is my call, recorded here with no review conversation
**Date:** 2026-12-07

## Why

Export can write only the parts showing (`2026-12-05-export-shown-parts-design.md`). Its
non-goals left out "exporting the chosen part rather than the shown ones", and Parts can now
choose several parts (`2026-12-05-parts-multi-select-design.md`, Select all in
`2026-12-07-parts-select-all-design.md`). Pulling three bolts out of an assembly today means
isolating them first, which changes the view, and putting the view back afterwards. Choosing
them is what someone already did to look at them: Ctrl-click the three, or filter "bolt" and
press Ctrl+A, then export them.

## Behaviour

- **A switch "Only the parts chosen"** in the Export section, under "Only the parts showing",
  while Parts has one or more parts chosen, for any format but ZIP. Off by default.
- **Ticked**, Export, Save … next to the model and Send to Slicer write the parts chosen, with
  everything inside them, placed where they are in the model. A row above a chosen part is
  kept as the node that places it; a mesh above a chosen part, which is not chosen itself,
  is written without its own geometry. Everything else is left out.
- **Both switches ticked:** the parts chosen that are showing.
- **Only the chosen switch:** the parts chosen as the whole model would write them, with the
  parts inside them that Parts hides, as an export of the whole model writes those.
- **Nothing left** that the format can hold: no file, and the existing toast ("This model has
  no surfaces to save as {format}.").
- The choice is read when the export starts: choosing other parts while it runs changes
  nothing in it.

## Non-goals

- Remembering the switch between models or sessions: panel state, as the other switch.
- A changed file name for a partial export.
- Exporting the chosen parts each to a file of its own. Done in
  `2026-12-07-export-each-part-design.md`.

## Anti-goals

- The model on screen, a thumbnail or the statistics seeing parts missing while an export
  runs: the same rule as for the parts showing.
- A part outside the choice ending up in the file.

## Approaches

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | Generalise the plan of the parts showing: `planExport(root, { shown, chosen })` lists what to leave out and which meshes to stand in for, and `exportScope({ shown, chosen })` gives the four calls the exports already make (`planShownOnly`, `withPlan`, `withShownOnly`, `copyShown`) bound to that plan. The exports take the scope where they took the module. | One rule for leaving parts out, used by every format and Send to Slicer, and the code that calls it barely changes. |
| B | Isolate the chosen parts for the export, as the switch of the parts showing would then write them. | The screen changes during the export, and an isolation the person had is lost or has to be put back. |
| C | A separate path per format for the chosen parts. | Six formats and the slicer twice over. |

## Decisions (my calls)

| Question | Decision |
|---|---|
| What the choice is | The chosen rows' outermost nodes (`record.head`), from `usePartsTree.chosenNodes()`. A row inside another chosen row adds nothing. |
| A node above a chosen one | Kept. If it draws something of its own (a mesh, a line, points), it is swapped for a plain node for the export, as a mesh isolated around is. |
| Threading | A `chosen` option beside `shownOnly` in each export function, `handleExport`, `onExportModel`, Send to Slicer (`slicerChosen` in App, the `chosenParts` prop of SlicerModal) and `sendsFileAsIs` (a choice is never the file as it is). The panel emits `chosenOnly`; App and the viewer turn it into nodes from the Parts API. |
| Offered | `offersChosenOnly(chosen, format)` in `shownOnlyOffer.js`: `chosen.count > 0` and not ZIP. |

## Testing

- `shownForExport.test.js`: a chosen part with its insides and the nodes above it; a mesh
  above a chosen part stands in; siblings and the rest left out; both rules at once; the scope
  bound to a choice; nothing chosen left as it was.
- `shownOnlyExport.test.js` (useExport): STL, PLY and GLB with `chosen` write only the chosen
  part; `NothingToExportError` for a choice with no surface.
- `slicerExport.test.js`: a choice is never sent as the file.
- `exportControls.test.js`: the switch is offered while parts are chosen, not for ZIP, and its
  value reaches the export, the save and Send to Slicer.
- `usePartsTree.test.js`: `chosenNodes()`.
- Browser (`parts-list.spec.ts`): choose two parts of an assembly, tick the switch, export STL,
  and the file holds the two parts' triangles only.

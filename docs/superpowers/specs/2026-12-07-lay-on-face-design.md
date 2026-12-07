# Lay a model on a face

**Status:** built on autopilot; every decision below is my call, recorded here with no review conversation
**Date:** 2026-12-07

## Why

Print check (`2026-10-28-viewer-tools-design.md`) says whether a model fits a printer and
shades where it overhangs. It left out "turning the model to a better print orientation". A
model is often exported lying the wrong way for printing: a bracket on its side, a part drawn
upright that prints best on its flat back. Today the only way to try another side is the
transform gizmo's rotate handles, by eye, until a face looks level. Slicers have "Place on
face" for this: click a flat face, and the model turns so that face lies on the bed. With it in
Print check, someone can try each side and watch the overhang share and the fit change, before
sending the model to a slicer or exporting it.

## Behaviour

- **A Lay on a face button** in Print check, under the overhang angle, for a mesh (not G-code).
  Pressing it asks for a face: a note says "Click a face of the model to lay it on the bed", and
  the button stays pressed. Pressing it again stops asking.
- **Clicking a face** of the model turns the model so that face points straight down onto the
  bed, about the middle of the model, and keeps its lowest point where it was, so it still
  stands on the same floor. Print check measures again: the fit, the overhang share and its
  shading, and the filament estimate follow, as they do for a move with the gizmo. Asking ends
  after one face. A click on empty space does nothing and keeps asking.
- **Undo** appears after a lay and puts the model back as it was before it, one lay at a time.
- **What follows the turn.** It is the same kind of placing as the gizmo's: Export writes it,
  and so does Send to slicer. A thumbnail does not, and the gizmo's Reset turns the model back
  to how it loaded.
- **Ending.** Closing Print check, or another model, stops asking and forgets the undo steps.
  The model keeps the way it was laid.
- While asking for a face, a click on the model does nothing else: no part is chosen in Parts,
  and no measurement or note is placed.

## Non-goals

- **Choosing the best side automatically** (least overhang, least support). Lay on a face lets
  the person try sides and read the share, which is what slicers' automatic orientation also
  trades against things Print check does not know: the surface finish wanted, bridges. Done for
  the least overhang in `2026-12-07-best-side-design.md`: Lay on the best side tries the model's
  larger flat sides and lays it on the one that overhangs least.
- **Laying on a curved surface's average plane**, or on three points. The clicked triangle's own
  plane is used: on a flat face every triangle shares it.
- **Moving the model on the bed**, or several copies.

## Anti-goals

- A turn that sinks the model below the floor it stood on, or lifts it off it.
- A click meant for the face that also chooses a part, or places a measurement point.
- Undo steps that outlive the model they were for.

## Approaches

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | Turn the model's root, as the gizmo does, recorded as the gizmo's placing (`MOVED_BY.gizmo`). | Export, Send to slicer, the gizmo's Reset and thumbnails already treat it right. Print check sees a moved model and measures again. |
| B | Turn only the view (the camera's up) and the bed. | Nothing to undo in the model, but Export and the slicer would still get the old orientation, which is the point of choosing one. |
| C | Turn a copy for Print check only. | The viewer and the check disagree about how the model lies; two models in memory. |

## Decisions (my calls)

| Question | Decision |
|---|---|
| Where the turn is worked out | `printCheck/layOnFace.js`: `layOnFace(root, normal, up)` turns `root` so the world direction `normal` points along `-up`. It turns about the middle of the model's box and moves it along `up` so its lowest point is where it was, both measured from its vertices with the parts together (`modelExtentMm`). It returns the transform it replaced. One pass over the vertices before the turn and one after, on a click only: about 20 ms for a million vertices. |
| The turn | The shortest one (`Quaternion.setFromUnitVectors(normal, -up)`), applied in the world before the root's own, and then put back into its parent's space. A face already down is left as it is. A face pointing straight up is turned over about the bed's width axis. |
| The face's direction | The hit triangle's normal (`hit.face.normal`) by the mesh's normal matrix, so a scaled or exploded part gives its real direction. |
| The bed's up | Print check's own axes (`bedAxes(up)`), so Z up lays on the Z-up bed. |
| Placing recorded | `rememberOwnTransform(root, MOVED_BY.gizmo)` before the first turn, as the gizmo does before it first moves the model. |
| The click | `usePrintCheck.laying` (a ref) and `layAt(event, camera)`. `ThreeViewer.onCanvasClick` hands the click to it first while laying, and to nothing else. Its raycast goes over the model's meshes and leaves out overlays and helpers. |
| Undo | A list of the transforms replaced, in `usePrintCheck`, emptied when Print check closes or tears down, and when the model is moved from where the last lay or undo left it (a gizmo move or Reset would otherwise be thrown away by putting a step back). `undoLay()` puts the last one back. |
| A face wound the wrong way | Its normal is turned toward the camera before laying, since double-sided models are hit from behind their winding. |
| Other tools | Turning on Measure, Notes, the gizmo or the stats' pick stops asking. |
| The card | A toggle (`aria-pressed`) labelled "Lay on a face", a note while it asks, and an Undo button while there is something to undo, all under the overhang angle. Events `layFace` and `undoLay` (camelCase, as the linter asks of new events; the card's older ones are kebab-case). |

## Testing

- `layOnFace.test.js`:
  - a box turned at an angle, laid on a face: that face points down, its lowest point and the
    middle of its box (across the bed) are where they were;
  - a face already down changes nothing, and one pointing up is turned over;
  - Z up;
  - a root under a moved and turned parent, and a root with a non-uniform scale;
  - the transform returned puts it back.
- `usePrintCheck` (`printCheckLay.test.js`):
  - `setLaying(true)`, then a click on a face lays the model and ends asking;
  - a click on nothing keeps asking;
  - Undo puts it back;
  - closing forgets the undo steps and stops asking;
  - the model's own transform is recorded for the gizmo.
- `printCheckCard.test.js`: the toggle, the note and Undo, and their events.
- `ThreeViewer` source test: while laying, a click goes to Print check and to nothing else.
- Browser: a model lying on its side, Print check open, Lay on a face, a click on its flat back.
  The overhang share changes, the model's lowest point stays put, and Undo turns it back.

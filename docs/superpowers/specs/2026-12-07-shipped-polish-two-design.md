# Shipped polish, two

**Status:** built on autopilot; every decision below is my call, recorded here with no review conversation
**Date:** 2026-12-07

## Why

The reviews of the features shipped today deferred some faults as minor. Four of them show or do
the wrong thing on screen, and are fixed before the features reach a release.

## Behaviour

1. **A click through the cut.** With the cross-section on, a click to measure, place a note,
   choose a part in the model or lay the model on a face lands on the first surface drawn, never
   on the part the cut takes away. Released for measurement, notes and Parts, so a Fixed entry.
2. **A far size that leaves nothing to colour.** For a scan against a mesh, with the far size at or
   under the smallest change coloured, every point kept is within that change: the key says
   "Nothing can be coloured: points further than {far} are left out, and only changes over {size}
   are coloured".
3. **Compare started while a link looks for its file.** The link opens no comparison of its own and
   leaves the reader's alone.
4. **A link's choice or comparison that fails** is logged rather than left an unhandled rejection.

## Decisions (my calls)

| Question | Decision |
|---|---|
| Where picking learns the cut | `utils/cutPlanes.js`: `useClippingPlane.init` gives it a reader of the renderer's own `clippingPlanes` (moved in place, so always the cut drawn); `dispose` clears it only if it is still its own. The composables that pick have no renderer, and one full viewer per page has a cross-section. |
| Which hit | `raycastHit` returns the first intersection on the kept side of every plane (three.js clips a fragment on the negative side of any global plane); a scan's hit is tested by its point. |
| A face laid through the cut | `raycastHit` marks a hit reached past what the cut took away (`throughCut`); `layAt` does not turn its normal toward the eye, since a ray reaches the inside of a closed solid only through the cut, and that inside is the wall clicked. |
| A link's lookup that fails | While the link has not entered comparison mode itself, a failure with the reader comparing, or another model open, counts as stopped; `fail` leaves comparison mode only when the link entered it (`entered`). |
| Equal sizes | The smallest change has been through the model's unit and back: the note allows a rounding (`1e-9` of it). |
| The note's place | In the key's live region, after the count of points left out, only once measured. |

## Deferred, unchanged

- Save offered to a read-only user after a failed ask (the server refuses and says so).
- `slicerChosen` holding the nodes chosen until the next dialog.
- The hover readings of Changes and of the thickness shading, and the statistics' pick, still read what the cut takes away. *(Done: they take the first hit drawn through `modelScaleUtils.firstDrawn`, as clicks do.)*

## Testing

- `raycastCut.test.js`: no cut, a plane cut, a box, and a cut moved after it was given.
- `useClippingPlaneCut.test.js`: the cut read while on, none while off or once disposed, and an old
  viewer's dispose leaving a newer one's cut.
- `versionChangesKey.test.js`: the note at and under, and none over, with none, or while measuring.
- `comparisonInViewLinkWiring.test.js`: `notComparing` before each toggle; the two `.catch`es.

# Show the points left out, in Changes between a scan and a mesh

**Status:** built on autopilot; every decision below is my call, recorded here with no review conversation
**Date:** 2026-12-07

## Why

Changes between a scan and a mesh can leave out the points further than a size typed
(`2026-12-07-scan-far-points-design.md`): the bench the part sat on, a hand, a clamp. The key
counts them ("1,204 points further than 20.0 mm left out"), but they are drawn as the scan's own
points are, like every point that matches the mesh. Which ones went is not shown. A size a little
too small leaves out a real change on the part as well as the bench, and the count alone does not
say so. That spec left this out on purpose ("Showing the left-out points in another colour"); this
is it.

## Behaviour

- **Each point left out is drawn grey**, over the scan, as the changes are drawn over it: the
  bench grey under the part, the part in its own colours and the changes'. With an open mesh and
  the scan compared, the points left out are drawn grey over the mesh, where the changes are.
- **The key's count has a grey swatch**, as added and removed have theirs: "▪ 1,204 points further
  than 20.0 mm left out".
- **With nothing coloured besides them** ("Nothing changed by more than 0.150 mm, besides the
  points left out"), they are still drawn, so the reader sees what was set aside.
- **Pointing at one reads nothing**, as before.
- Emptied, the size leaves none out and nothing is grey; clearing Changes takes the grey with the
  colours.

## Non-goals

- A switch to hide the grey: the size field already brings the points back, emptied.
- Hiding the left-out points altogether: a reader checking the size needs to see them.
- Grey for points under the smallest change: they match the mesh, and stay the scan's own.

## Anti-goals

- A grey that reads as a change. Grey is neither orange nor purple for any colour vision, and the
  key names it.
- The grey in an export, a thumbnail or the Parts list: it is a viewer overlay, as the colours are.

## Approaches

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | The measure returns the left-out points' positions (`far.positions`); the overlay draws them as a third cloud, grey, beside added and removed. | One more buffer back from the worker, the size of the points left out; drawn as the colours are, so it follows the scan, its cut and its point size for free. |
| B | Tint the scan's own points left out. | Writes into the scan's colours, which an export or thumbnail then sees, and has to be undone. |
| C | Dim everything but the points left out. | Hides the changes, the thing Changes is for. |

## Decisions (my calls)

| Question | Decision |
|---|---|
| The result | `measureSurfaceChanges` gives `far: { positions: Float32Array }`, the points left out, in order; empty with none. The worker transfers its buffer with the others. |
| The colour | `LEFT_OUT_COLOR = 0x77767b` in `changeColours.js` (the dark grey of the palette orange `#e66100` is from), at `STRONGEST`. |
| The overlay | `createCloudChangesOverlay` adds the points left out as a third `THREE.Points`, after added and removed, named `tdv-scan-changes-left-out`: one material colour and positions alone. The pointer reads only the coloured clouds, so a grey point reads nothing and never hides a colour's reading, and a scan that is mostly bench costs the pointer nothing. |
| Drawn | `useVersionChanges.showPointChanges` draws the overlay when anything is coloured or any point is left out, and follows the pointer only while something is coloured. |
| The key | `VersionChangesKey`'s count line gets `diff-swatch diff-swatch-left-out` (`#77767b`). |

## Testing

- `versionChanges.test.js`: `far.positions` holds the points left out, in order; none with no size.
- `printCheckWorker.test.js`: the points left out come back, their buffer transferred.
- `cloudChangesOverlay.test.js`: a third cloud, grey at full strength, positions alone; only it
  with nothing else coloured; none with none left out.
- `scanChanges.test.js`: with only points left out the overlay is still drawn and the pointer not
  followed; pointing at one reads nothing; one nearer the eye does not hide a colour's reading.
- `versionChangesKey.test.js`: the count line has the grey swatch.
- Browser (`version-comparison.spec.ts`): the bench's four points, left out, are drawn grey.

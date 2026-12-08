# Leave out points far from the mesh, in Changes between a scan and a mesh

**Status:** built on autopilot; every decision below is my call, recorded here with no review conversation
**Date:** 2026-12-07

## Why

Changes between a scan and a mesh (`2026-12-07-scan-mesh-changes-design.md`) colours each point of
the scan by its distance from the mesh's surface. A scan of a made part holds more than the part:
the bench it sat on, the turntable, a hand or a clamp. Their points are tens of millimetres off the
mesh and are coloured as added at full strength. The key's "Added, up to 84.0 mm" is then the
bench, not the part, and a reader has to look past an orange floor to the part on it. That spec
left this out on purpose; this is it.

## Behaviour

- While Changes compares a scan with a mesh, the key has a second field under the smallest change:
  **Leave out points further than [ ] mm**, in the key's unit. It is empty at first: nothing is
  left out, as now.
- Typed and confirmed (Enter, or leaving the field), Changes measures again. A point further from
  the mesh's surface than that, on either side, is not coloured, and counts for neither the largest
  added nor the largest removed, nor the colour range.
- The key says how many were left out: "1,204 points further than 20.0 mm left out". With nothing
  coloured besides them: "Nothing changed by more than 0.150 mm, besides the points left out".
- Emptied, 0 or less: nothing is left out again. Text the browser cannot read as a number asks for
  nothing, as the smallest change's field does.
- The size is kept while the same two models are compared, as the smallest change is, and goes for
  another comparison or model.
- A left-out point of an open scan is drawn plain, as a point under the smallest change is; one of
  a compared scan is not drawn over the open mesh. Pointing at it reads nothing. (Since
  `2026-12-07-show-left-out-points-design.md`, both are drawn grey.)

## Non-goals

- Finding the bench by itself (a plane fitted to the scan, points outside the mesh's box). A wrong
  guess hides the part's own changes; a size typed is the user's.
- The same for two scans or two meshes. Two scans of a part on the same bench both hold the bench,
  and the far points are what was really added. Two meshes have no stray points.
- Showing the left-out points in another colour. (Done: `2026-12-07-show-left-out-points-design.md`.)

## Anti-goals

- Points left out without saying so: the key always gives the count while any are.
- A size that changes what the smallest change does.

## Approaches

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | A typed size, measured in the worker with the rest (`farMm` in `measureSurfaceChanges`). | One more field; exact, and the count is known. |
| B | Fit the bench's plane and leave it out. | No field, but a part with a large flat face is half left out. |
| C | Leave out points outside the mesh's box grown by a margin. | Misses the bench right under the part, and a margin is a guess. |

## Decisions (my calls)

| Question | Decision |
|---|---|
| Where | `measureSurfaceChanges(..., { farMm })` gives `leftOut`. The worker's `surfaceChanges` job and the client pass `farMm`. `useVersionChanges.run(..., { toleranceMm, farMm })` keeps it per run, and its state carries `scanMesh`, `farMm` (in use, or null) and `leftOut`. |
| Unit | `farMm` in millimetres, as the tolerance, read by `chosenTolerance` (positive and finite, or null). |
| The field | In `VersionChangesKey`, shown while `state.scanMesh`, with the smallest change's handling (a draft kept while measuring, `badInput` asks for nothing). Emits `setFar`. |
| The viewer | `changesFarMm` beside `changesToleranceMm`, handled by `setChangesFar` as `setChangesTolerance` is, and reset by the same watch. |

## Testing

- `versionChanges.test.js`: points past `farMm` are left out and counted on both sides; the largest
  changes and the range leave them out; none given leaves none out.
- Worker and client tests pass `farMm` through.
- `useVersionChanges`/`scanChanges` tests: the state says `scanMesh`, `farMm` and `leftOut`.
- `versionChangesKey.test.js`: the field shows only for a scan against a mesh; a size typed emits
  `setFar` in millimetres, empty emits null; the count is said.
- `changesToleranceWiring.test.js`: the viewer passes `farMm` and wires `setFar`.
- Browser: a scan against a mesh, a size typed, and the key gives the count left out.

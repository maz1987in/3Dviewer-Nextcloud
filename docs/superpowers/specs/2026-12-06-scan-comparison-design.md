# Comparing scans

**Status:** built on autopilot; every decision below is my call, recorded here with no review conversation
**Date:** 2026-12-06

## Why

Scans gained their own viewer in `2026-10-28-views-units-embed-scans-design.md`, which left
one thing out: "Comparing scans: Compare and version comparison stay off for point clouds and
splats. Comparing scans may come later as its own feature." The tools panel says so: under a
scan's controls, Comparison is listed with "Comparing scans isn't available yet."

A scan is the file most often made again of the same thing. A site is surveyed every week, a
part is rescanned after machining, a room is scanned before and after the works. Nextcloud
keeps each upload as a version. Someone looking at this week's survey wants last week's beside
it or over it, to see what moved. The mesh comparison already does this. On a scan it would
load the earlier version but show no ghost, a table of zeros, and two clouds out of line,
because each scan is centred on its own origin and the earlier one is never turned upright.

## Behaviour

- **Turned on for scans.** For a scan (LAS, LAZ, E57, PCD, XYZ, a point-cloud PLY),
  Comparison and "Compare with earlier version" are available as they are for a mesh. The note
  that comparing scans isn't available goes.
- **Side by side.** The earlier version, or the scan picked, stands beside the open one, turned
  the same way up.
- **Overlay.** Offered, as for meshes, only for an earlier version. The earlier version is drawn over the open one in its own place: points in the
  same place in both files land on each other. It is drawn as a ghost, all its points in the
  comparison blue, half see-through, at its own point size.
- **The table.** It lists the points in each file and their difference, and the bounding box and
  its diagonal, as now. Vertices, Faces and Meshes are listed only when either model has meshes.
- **Changes is not offered for a scan.** Colouring the points that moved needs a nearest-point
  search between two clouds, which is its own feature.
- **A scan against a mesh.** Comparing a scan with a mesh picked from the files, or the reverse,
  works side by side, and the table shows both kinds of row. In Overlay (a PLY version that is a
  mesh against one that is a scan) each is placed in its file's coordinates.
- **Turning while compared.** Turning the open scan turns the scan compared with it, and the two
  are laid out again (found in review).
- **An earlier version too large to read** (past the 2 GB a scan may be) is refused before it
  is downloaded, with the toast an unreadable version gets now.

## Non-goals

- **Splats.** A splat's points are packed on the GPU by Spark. There is no geometry to ghost
  or measure, so Comparison stays off for them, with its note.
- **Colouring what changed between two scans** (cloud-to-cloud distance). That is the next
  follow-up. Done: `2026-12-06-scan-changes-design.md`.
- **Aligning two scans whose coordinates differ** (registration, ICP). Two files are compared
  in the coordinates they were written in, as meshes are. Done:
  `2026-12-06-align-comparison-design.md`.

## Anti-goals

- A ghost that sits beside the open scan rather than on it, for two versions of one survey.
- A comparison that leaves a tab without memory. The open scan may already hold the device's
  point budget (20 million on a desktop).
- A cancelled comparison whose worker goes on reading.

## Approaches

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | Make the comparison code see points: align by the scans' origins, ghost points with a points material, count points in the table, and read the comparison scan with a smaller budget. | Uses everything comparison already has: the version list, side by side, Overlay, units and the table. Each place that assumed meshes gets a points branch. |
| B | A separate scan comparison with its own panel. | A second copy of the version picker, layout and table, for the same task. |
| C | Turn the gate off and nothing else. | Loads, but shows the faults listed under Why. |

## Decisions (my calls)

| Question | Decision |
|---|---|
| Point budget of the comparison scan | A quarter of the device's budget (5 M on a desktop, 1 M on a tablet, 500 k on a phone). The loader is given `pointBudget` in its context, which the scan loader uses instead of the device budget. Two full-budget clouds would double the memory a scan already takes, and an even quarter of the points still shows the scan's shape. |
| Fetching an earlier version of a scan | As a Blob (`fetchVersion` with `responseType: 'blob'`), so the browser may keep it on disk as it does the open scan, and the scan reader takes it a window at a time. A version whose listed size is over the 2 GB scan ceiling is refused before the download. This applies to the scan extensions and to PLY, which may be a scan. |
| Cancelling | The version load's AbortController is passed to the loader, so the worker reading the scan is stopped. Today it is only thrown away once it finishes. |
| Which way up | A comparison scan is turned the way the open scan is turned when the open model is a scan. Otherwise it takes its own up (its format's default). Height colours are written again for that up. |
| Alignment in Overlay | Each scan is stored relative to its `origin` (`userData.tdvPointCloud.origin`), and a mesh relative to [0, 0, 0]. Overlay gives the comparison root the open root's world matrix, then moves it within that space by the comparison's origin minus the open one's. That is before the up turn, so the shift is in the file's coordinates. |
| The ghost | A `PointsMaterial`: the comparison blue, `GHOST_OPACITY`, `depthWrite: false`, no vertex colours, and the comparison scan's own point size, without size attenuation. It is shown through the same stand-in bookkeeping as the mesh ghost, and turning Overlay off gives the scan its own material back. |
| The table's points | The points in the file (`tdvPointCloud.total`), not those drawn, since the two are thinned to different budgets. Points without that record count as many as they draw. |
| The file picker | Lists the scan types (`application/vnd.las`, `application/vnd.laszip`, `model/e57`, `application/x-pcd`, `application/x-xyz-pointcloud`) and `model/ply`, the PLY type the app registers. The picker asked for `model/x-ply`, which no file has. |

## Testing

- Unit:
  - The off-tools lists: a scan no longer has `compare` off, and a splat still does. The note
    lists stay in step.
  - The scan loader uses a `pointBudget` from its context.
  - `fetchVersion` passes a `responseType`.
  - Comparison of scans (`comparisonScans.test.js`):
    - a scan version is fetched as a Blob and loaded with a quarter budget and the abort
      signal;
    - one over the ceiling is refused without a download;
    - the comparison scan is turned the open scan's way;
    - Overlay puts the points of two scans with different origins on each other, and a mesh
      on a scan;
    - the ghost is a points material at the scan's size, and Overlay off restores the own one;
    - the table counts points in the file.
- Browser: open a LAS, compare it with an earlier version, and see:
  - the table with a Points row and no Faces;
  - Overlay on and off;
  - no Changes button.

  The scan specs no longer expect Comparison to be off for a scan.

# Changes between two scans

**Status:** built on autopilot; every decision below is my call, recorded here with no review conversation
**Date:** 2026-12-06

## Why

Comparing scans (`2026-12-06-scan-comparison-design.md`) lays an earlier survey beside or under
this one, but left Changes off: "Colouring what changes between two scans (cloud-to-cloud
distance). That is the next follow-up." For a mesh, Changes colours the open model orange where
material was added and purple where it was taken away. For two surveys of a site the question is
the same: what is new since last week, and what is gone. A ghost of blue points shows it only to
someone who looks closely. Colours show it at a glance, and the largest change can be read off
the key.

## Behaviour

- **Offered when both are scans.** Changes appears beside Overlay when the open file and the
  earlier version are both scans, as it does when both are meshes. A scan against a mesh (a PLY
  version of the other kind) still has no Changes.
- **Added, in orange.** A point of the open scan with no point of the earlier one near it is
  coloured orange: something is there now that was not. The further the nearest earlier point,
  the stronger the colour.
- **Removed, in purple.** A point of the earlier scan with no point of the open one near it is
  drawn in purple, where it was, on the open scan: something was there that is gone. These points
  are drawn whatever the layout, side by side or Overlay, as the mesh colours are.
- **Not coloured.** Points within the tolerance of the other scan. The tolerance is three times
  the spacing of the sparser scan's points, and never under 0.01 mm, since two scans of an
  unchanged wall never sample it at the same points (a randomly thinned scan has no point within
  twice its spacing of 1 place in 16, and within three times of 1 in 500). Where the other scan
  is sparser, as far from the scanner, a point has to be further still: three times that scan's
  spacing where its nearest point is. The key says the smallest tolerance (found in review: one
  spacing for the whole cloud coloured the sparse edges of an unchanged site). The mesh
  tolerance, a share of the diagonal, is not used: one stray return a kilometre off would raise
  it past any real change (found in review).
- **The key.** As for meshes: "Added, up to …", "Removed, up to …", "Nothing changed by more than
  …", and the change under the pointer when the pointer is on a coloured point.
- **Progress and stopping.** The button shows the percentage, and pressing it again stops the
  measurement, as for meshes.

## Non-goals

- **Signed distances along the surface** (M3C2, or distances to a mesh made from the earlier
  scan). Two clouds have no surface to be inside or outside of; added and removed come from
  measuring both ways.
- **A scan against a mesh.** The distance from each point to the mesh's surface is a different
  measure, with its own sign. Not offered. Done: `2026-12-07-scan-mesh-changes-design.md`.
- **Aligning the two scans** (registration). They are measured where Overlay puts them, in the
  coordinates their files were written in.
- **Telling a change from a part scanned only once.** Where one scan reaches further than the
  other (the scanner stood elsewhere), those points are coloured as added or removed. The key
  cannot know why there is nothing near them.

## Anti-goals

- A page that freezes while it measures: the search runs in a worker.
- A few far points washing out every other colour: a survey that reaches 50 m further than last
  week's must not leave a 5 cm settlement too faint to see.
- Colours that stay on a scan once they no longer mean anything (another version, leaving
  comparison), or that lose their place when the scan is turned.

## Approaches

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | A k-d tree of each scan in the print-check worker. Each open point is measured to its nearest earlier point (added), and each earlier point to its nearest open point (removed). Only the coloured points are sent back, drawn as two small point clouds over the open scan. | Exact distances, and both directions. Each scan is put in a tree, the larger taking a few seconds at 20 million points. What is drawn is only what changed. |
| B | A uniform grid with a search radius. | Faster to build, but a point with nothing near it searches every cell within the radius. A capped radius would leave "more than X" for every new building. |
| C | One direction only: open points coloured by their distance to the earlier scan. | Half the work, but anything taken away is never seen: a demolished wall leaves no open points to colour. |

## Decisions (my calls)

| Question | Decision |
|---|---|
| Space measured in | The open scan's root's own space (its file coordinates less its origin). An earlier point is placed there as Overlay places it: shifted by its origin less the open one's. Distances are turned into scene units by the open root's scale, and shown in millimetres through `mmPerUnit` as for meshes. |
| The tree | A balanced k-d tree, split at the median of the longest axis, with up to 16 points a leaf. The points are copied in the tree's order, so a leaf's points are read one after another. Nearest is found exactly, nearer side first, and a side is pruned by its splitting plane. |
| Spacing | The median distance from a point to its nearest other point in each scan, over at most 2,048 evenly spread points. Duplicates (distance 0) are passed over. The tolerance is `max(0.01 mm, 3 × the larger spacing)`, and a point is coloured only when it is also further than 3 × the other scan's local spacing (its nearest point's nearest other point). The key's "up to" is the furthest point coloured. |
| Duplicates | A tree node whose points all lie at one place is searched as one point (found in review: a pile of empty returns at 0, 0, 0 was searched point by point on every query). |
| Strength | As for meshes, from the faintest (0.35) to the strongest (0.85), from the tolerance to the range. The range is the larger of 4 tolerances and the 95th percentile of the distances coloured, so the furthest 5 % show at full strength without washing out the rest. The key's "up to" is still the largest. |
| Drawing | Two `THREE.Points` in a group in the scene, the open root's world matrix copied to it every frame (`sync`), so the colours follow a turn or the transform gizmo. `PointsMaterial` with per-point RGBA colours, one pixel larger than the scan's points, `depthWrite: false`, drawn after the scan. The scan's clipping planes are copied. The group is hidden while the open scan is. |
| Under the pointer | The coloured points are raycast with a threshold of 6 pixels at the open scan's distance, at most once a frame. The change under the pointer is that point's distance: positive when added, negative when removed. |
| Where it runs | A `cloudChanges` job in the print-check worker, which the mesh Changes already uses: one worker, one client, the same cancelling (the worker is ended). The k-d tree does not need three-mesh-bvh, but that is already in this worker. |
| Progress | Building each tree counts as a quarter of its points, and measuring each point as one. |
| Memory | Both scans are copied once to the worker and transferred, not cloned again. The colours sent back hold only the points coloured. |

## Testing

- Unit:
  - `pointTree.test.js`: the nearest point and its distance, against a brute-force search over
    random clouds; `nearestOther` passes over the point itself; an empty cloud gives Infinity.
  - `cloudChanges.test.js`:
    - an unchanged cloud sampled differently is not coloured;
    - a block of new points is added with the right distance;
    - points taken away are removed, placed where they were;
    - the tolerance follows the spacing;
    - the range is the 95th percentile;
    - progress reaches the total.
  - `useVersionChanges` for scans:
    - the earlier scan is placed by its origin;
    - the overlay follows the open root's matrix and visibility;
    - the key's state is in millimetres;
    - `clear` takes the overlay away;
    - a scan against a mesh is not measured.
- Browser: a LAS against an earlier version with points moved. Changes is offered, its key
  shows added and removed, the coloured points are in the scene, and pressing again takes them
  away.

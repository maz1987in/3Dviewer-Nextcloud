# Changes between a scan and a mesh

**Status:** built on autopilot; every decision below is my call, recorded here with no review conversation
**Date:** 2026-12-07

## Why

Align (`2026-12-06-align-comparison-design.md`) was built for "anyone comparing what was made
with what was designed": a scan of a machined part against its CAD export. It lays the scan on
the CAD model, but Changes is still off for that pair. Scan changes
(`2026-12-06-scan-changes-design.md`) left it out: "A scan against a mesh. The distance from each
point to the mesh's surface is a different measure, with its own sign. Not offered." So the one
pair Align was made for gets a blue ghost and a median, and no colours showing where the part
is over or under its design.

That measure is the one inspection software calls a deviation map: each scanned point coloured
by how far it is from the design's surface, on one side or the other.

## Behaviour

- **Offered for a scan against a mesh**, wherever Changes is offered now: against an earlier
  version, or against another file once it is aligned. Either may be the open one. A model that
  holds both points and meshes still has no Changes.
- **Each point of the scan is measured to the mesh's surface**, along the shortest way, with a
  sign from the side of the surface it is on. The sign means what it means for two meshes: what
  the open model has that the compared one does not.
  - **The scan is open** (a scan of the part, compared with its CAD file): a point outside the
    mesh is **added**, orange: the part has material the design does not. A point inside is
    **removed**, purple: the design has material the part lacks.
  - **The mesh is open** (the CAD file, compared with a scan): the other way round. A scanned
    point outside the open mesh is removed: the open model lacks what was scanned there.
- **The colours are on the scan's points**, the only thing here with a value at each place, drawn
  where Overlay puts them on the open model. With the scan open they lie on its points. With the
  mesh open they are the compared scan's points, placed on the open mesh, in either layout, as an
  earlier scan's removed points are.
- **Not coloured:** points within the tolerance of the surface. It is the mesh Changes' tolerance,
  0.05 % of the mesh's diagonal and never under 0.01 mm: the CAD model is what the measure is
  taken against, and a scan's own extent (a turntable, a stray return) would move a tolerance
  taken from it.
- **The key** is the one Changes shows now: "Added, up to …", "Removed, up to …", "Nothing changed
  by more than …", and the change under the pointer when the pointer is on a coloured point.
- **Progress and stopping** as for the other Changes: a percentage on the button, and pressing it
  again stops the measurement.

## Non-goals

- **A setting for the tolerance or the colours**, as for the other Changes. The tolerance is done
  in `2026-12-07-changes-tolerance-design.md`; the colours stay as they are.
- **Colouring the mesh.** A CAD export's flat face is two triangles; colours at their four corners
  would be spread over the whole face. The scan's points carry the measure where it was taken.
- **Leaving out points far from the mesh** (the bench the part sat on, a hand holding it). They
  are coloured as added at full strength; the range is taken so they do not fade the rest. Done
  in `2026-12-07-scan-far-points-design.md`, with a distance typed in the key.
- **Several scans or several meshes merged.** One model each side, as now.

## Anti-goals

- A page that freezes while it measures: the search runs in the print-check worker.
- Colours with the wrong sign when the mesh is the open model.
- Colours that stay once they no longer mean anything (another model, the alignment taken away,
  leaving comparison), or that lose their place when the scan is turned or the model moved.

## Approaches

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | Each scan point measured to the mesh's surface with the bounding volume hierarchy and the facing rule the mesh Changes already uses, in the print-check worker. Only the points outside the tolerance come back, as added and removed, in the shape the scan Changes returns, and are drawn by its overlay. | Reuses the signed distance that is already right at edges and corners, and the scan colours, key and pointer reading. A point costs a few microseconds: a scan of 5 million points takes some seconds. |
| B | Colour the mesh: each vertex measured to its nearest scanned point. | A CAD mesh has few vertices; a face's colour would be interpolated from its corners. A point cloud gives no side to be on, so the sign would have to come from the mesh's own normal. |
| C | Make a surface from the scan (Poisson), then use the mesh Changes. | A large dependency and minutes of work for a survey, and the made surface smooths away what is being looked for. |

## Decisions (my calls)

| Question | Decision |
|---|---|
| Which pairs | Changes is offered when both models are meshes, both are scans, or one holds only points and the other only meshes; in each case only for a version or an aligned file, as now. The rule moves out of the template into `compare/changesOffered.js`, so it is tested. |
| Space measured in | The open root's own space, as for two scans. The compared root is put there as Overlay puts it: by Align's placing, or by its origin less the open one's. A mesh is measured with its parts together when the view has them exploded. |
| The measure | `measureSurfaceChanges(points, surfaces, { millimetresPerUnit, sign })` in `compare/versionChanges.js`, sharing the signed distance with `measureChanges`: the nearest point on the surface, the triangle's normal inside it, and the corners' angle-weighted normals blended on an edge or at a corner. `sign` is 1 when the scan is open and -1 when the mesh is. |
| Tolerance | `changeTolerance` of the mesh's diagonal in that space, with millimetres per unit of it. |
| Range | As for two scans: the larger of 4 tolerances and the 95th percentile of the changes coloured. The two share one function. |
| Largest | Each change is sorted as it is stored (32 bits), so a point at the tolerance is coloured or not once (found in review). The furthest point coloured each way, 0 with none. Infinity each way the points are coloured when the mesh has no triangles. |
| Points sent | The scan's drawn points, with the matrix into the measured space, moved in the worker, as for two scans. The mesh's parts are moved on the page, as for two meshes. |
| Drawing | The scan Changes' overlay (`cloudChangesOverlay.js`): added and removed clouds in a group following the open root's world matrix, one pixel larger than the scan's points. Clipping planes are the open model's: the scan's, or the open mesh's first material's. |
| Under the pointer | As for two scans, with the pointer's 6 pixels measured at the coloured points' centre rather than the open scan's, since the open model may be the mesh. The threshold is divided by the open root's scale, which three.js leaves out, so a mesh its loader rescaled still reads (found in review). |
| Where it runs | A `surfaceChanges` job in the print-check worker, beside `changes` and `cloudChanges`. |

## Testing

- Unit:
  - `changesOffered.test.js`: both meshes, both scans, and a scan against a mesh either way are
    offered for a version or when aligned. A model holding both points and meshes is not offered,
    and neither is another file that is not aligned.
  - `versionChanges.test.js` (`measureSurfaceChanges`):
    - points on a cube's faces are not coloured;
    - points outside are added and inside removed, at their distance;
    - `sign: -1` turns them round;
    - points off a corner and an edge get the outside sign;
    - the tolerance follows the mesh's diagonal, not the points';
    - the range is the 95th percentile;
    - no triangles gives Infinity;
    - progress reaches the total.
  - `useVersionChanges` for a scan and a mesh:
    - an open scan against a compared mesh measures the scan's points with sign 1, and the
      mesh's parts placed in the open root's space by the placing;
    - an open mesh against a compared scan measures the scan's points with sign -1, moved by
      the placing, and the mesh in the open root's space;
    - the overlay is drawn and the key's state is in millimetres;
    - a model holding both kinds is not measured.
- Browser: a PLY scan of a bracket's base with a bump and a dent, against an earlier version
  that is the bracket as a mesh (a version needs no Align, so the colours are exact). The key
  shows added and removed, the bump's points are coloured +2 mm and the dent's -1 mm, and
  pressing again takes them away.

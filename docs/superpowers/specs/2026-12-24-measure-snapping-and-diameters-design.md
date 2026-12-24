# Measuring snaps to corners and edges, and reads diameters

## Intent

On an STL, STEP or GLB a measurement runs between two approximate clicks: a 20 mm edge reads
19.6 mm. Drawings and scans already pick what was drawn; a surface gives the raw point under the
pointer. And there is no way to read the size of a hole, or the distance between two holes, which
is what a machined or printed part is mostly asked for.

## Goals

- A measuring point near a corner or an edge of a surface is on it, exactly. What will be picked
  is shown under the pointer before the click. A tap on a touch screen snaps as a click does.
- A free point stays possible.
- A Diameter type: one click on the wall or the rim of a round hole or shaft gives its diameter
  and centre. The centre can then be picked as a point of a distance or an angle.
- A click costs little more on a model of a million triangles than it does today, and moving the
  pointer over one does not stutter.

## Snapping

- **What counts as an edge.** Tessellation covers flat faces and cylinders with vertices and lines
  that are no corners. An edge is one whose faces meet at more than 35°, or that has one face; a
  corner is where three such edges meet, or two that turn by more than 35°. The rim of a hole is an
  edge all the way round, with no corners on it.
- **Reach.** Corners within 10 px, edges within 6 px, as in drawings; 16 and 10 for a finger. A
  corner wins over an edge that is nearer, as in drawings. A click just outside the outline of a
  part reaches its corner as well: half the clicks at a corner land there.
- **No index of the mesh.** One pass over the triangles keeps those that reach into the few pixels
  round the pointer (four plane tests in the mesh's own space, no allocation), and only those are
  joined into a small patch, where the angles are worked out. Everything that could hide a corner
  within reach is in the patch too, so whether it can be seen is found there, without another ray.
  A patch of more than 6,000 triangles is finer than a pointer can tell apart: no snapping.
- **What is not drawn is not picked.** Hidden parts, what the cross-section cuts away, and corners
  behind a surface are left out.
- **The marker.** A square on a corner, a dot on an edge, a ring on a centre, in the measuring
  colour. It is looked for at most once a frame; where a look takes longer than 8 ms, once the
  pointer rests.
- **Free point: Shift.** Alt+click is taken by some Linux window managers and Ctrl+click opens the
  context menu on a Mac. A finger has no Shift, and sees no marker before it taps: on a device with
  a touch screen the panel has a box, "Snap to corners and edges", to turn snapping off.
- **Notes do not snap.** A note is about a place on a surface, and its marker beside an edge is
  often meant.

## Diameter

- **Rim.** Near an edge, the edge is followed both ways while it stays on one circle. A chamfer's
  rims bend too little to be edges elsewhere: where neither an edge nor a wall is round, lines that
  bend by more than 20° are tried, if one side of them is flat across the axis or straight along it.
  The lines a rounding is cut into are neither.
- **Wall.** Otherwise the triangle clicked and a neighbour that turns from it give an axis and a
  circle; the wall grows over the neighbours that lie on it, and the circle is fitted again as it
  grows. The centre is put at the end of the wall nearer the viewer, so the centres of two holes in
  one plate are in one plane. A ball is found as well: the band of it that was clicked is nearly a
  wall, so where the points fit a ball much better than the wall, it is the ball's diameter.
- **Reach of the search.** Triangles are gathered in a box round the click that doubles until it
  holds the whole feature, or 60,000 triangles. Those give the diameter and the axis of a wall that
  is finer still; one more pass over the mesh, joining nothing, then finds where it ends.
- **Refusal.** Fewer than four sides, under 60° of arc, or a point more than 0.2% of the radius
  off the circle: the panel says nothing round was found, and nothing is recorded. A polygon of up to
  seven sides (a hexagon socket) is not round.
- **Files that round.** A compressed glTF keeps 11 to 14 bits of a number, which puts the corners of
  a small hole further off than that. Where all the numbers of the points are whole steps apart, one
  step is allowed besides, up to 3% of the radius. The sides that differ least from a straight line
  are lost first: a small hole cut into very many is still refused.
- **Drawings.** A DXF's circle is a run of segments: the run clicked is followed, and
  `curvesInRun` tells whether it is a curve.
- **Saving.** A shared note of its own type, `diameter`: three points on the circle, the first two
  opposite each other, so the centre is halfway between them and the third gives the plane. Its own
  type for the reason angles have one: a viewer that does not know it skips it, rather than draw a
  distance. In the JSON file it goes under `diameters`. Notes saved so far are untouched.

## Out of scope

- The marker under the pointer in drawings and scans, which pick as before.
- Snapping on models with bones or shape keys, whose drawn place is worked out on the graphics card.
- Exact CAD faces: OCCT's face list carries no surface type, so a cylinder has to be fitted anyway.
- Radii, tolerances, and depths of holes.

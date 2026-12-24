# Edges: a part's own outlines over its shading

## Why

In a grey CAD part, faces at similar angles run into one another, so a pocket, a step or a
chamfer is hard to see. CAD programs draw the outline of each face over the shading. Here the
only lines were Wireframe's, which replace the surface with every triangle of the mesh.

## What people get

- An **Edges** switch under Wireframe in the tools panel. It goes with any shading.
- On from the start for STEP, IGES, BREP and FreeCAD files, off for everything else. The two
  are remembered apart: turning Edges off for CAD does not depend on, or change, what an STL
  opens with.
- The light viewer (Files, public links, embeds) draws them for the same CAD files. It has no
  shading controls, so it has no switch, and follows the full viewer's for CAD files in the same
  browser.
- A view link carries them (`b`), and a bookmark does. A link shows edges without making them
  the reader's own choice, as with Wireframe; so does a bookmark, since bookmarks are kept for
  every file together and one saved on a STEP should not turn edges on for each STL.

## Which lines

- **CAD**: OCCT says which triangles belong to which face (`brep_faces`), so the lines are the
  borders between faces, however flat they meet. A round hole has its rims, and a line down
  its side only where the file splits it into halves. `loaders/brepFaces.js` keeps the face of each vertex: OCCT gives every face vertices of
  its own, so this holds however the triangles are put in order (they are sorted by colour).
- **Everything else**: where two triangles meet at more than 30 degrees, and where one has no
  neighbour. three's `EdgesGeometry` does the same with a string per vertex, which takes seconds
  on a large mesh, and calls every edge of a triangle wound the wrong way a sharp one. This reuses
  Print check's vertex weld (`printCheck/meshWeld.js`) and one hash over typed arrays.

The result is an index into the mesh's own vertices: two numbers an edge, no copy of a position.

## How they are drawn

One `LineSegments` for each mesh, in a group in the scene and **not under the model**, as the
part tint, Print check's colours and Compare's changes are. So export, statistics, Print check,
Parts, thumbnails, picking and measuring, which all read the model, need no exception for them.

Each shares with its mesh:

- the world matrix (the same object), so it is on the part in Exploded view, under the gizmo,
  laid on a face, in an animation and in a comparison, with nothing to keep in step;
- the vertices, and with them the bones, morph targets and copies of a skinned, morphed or
  instanced mesh;
- its visibility, looked up as each frame is drawn, and its layers, which Isolate uses to leave
  out a mesh around the isolated part, so hide and isolate count.

The cross-section cuts what the renderer draws, lines included.

A line lies in the surface it outlines, and would flicker in it. The lines are drawn a
thousandth of the way nearer to the camera, along the line of sight, so they stay where they are
on the screen. Moving the surface back instead (`polygonOffset`) would change the model's
materials.

Dark lines on a light part and light ones on a dark part, by the colour most of the part has and
how much light there is (`edges/surfaceTone.js`). A grey part in a dim preset shows nearly black,
where dark lines are lost.

Compare draws them on both models, except on the see-through ghost of Overlay, which is there to
be looked through.

## When

In idle time after the model shows. Small models are worked out on the page, larger ones in a
worker of their own (`edges/edges.worker.js`), so the page answers meanwhile. Past
2,000,000 triangles or 4,000 meshes (500,000 and 1,000 in the light viewer) no edges are drawn,
the switch shows off, and pressing it says why. The limits are in `edges/limits.js`.

## Not in scope

- Thumbnails: they stay as they are.
- Lines thicker than a pixel, hidden-line drawings, a choice of colour or angle.
- STL and other meshes by default: on an organic or scanned shape the lines are noise.
- The light viewer's lighting, which is why its CAD parts look flat, is a change of its own.

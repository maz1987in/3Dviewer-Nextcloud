# Tools on public links and in the Files preview

## Why

Whoever receives a public link to an assembly can turn it, and nothing else: not check a size,
not look inside, not take the cover off. A signed-in person has "Open in 3D Viewer" for that; a
visitor has no such way out, and has to download the file and find a program for it.

The light viewer was kept without tools on purpose (2026-10-28, 2026-12-05). This changes that,
as the owner decided on 2026-12-25: the page opens as it did, and one button leads to three tools.

## Goals

- A **Tools** button beside the others, on public links and in the preview in Files. Not in
  embeds, where the frame is another site's and small.
- It opens a panel with three tabs:
  - **Measure**: distance, angle and diameter, snapping to corners and edges, in a unit one can
    choose. Nothing is saved or sent.
  - **Cross-section**: along X, Y or Z, or a box, as in the full viewer.
  - **Parts**: the list with its filter, hide, isolate, zoom to, and what the file says of a part.
- A link copied from the page keeps the cut, as it keeps hidden parts, and opens with it.
- No bytes for whoever does not press the button, beyond the button.

## Choices

1. **The full viewer's own composables, in a panel of the light viewer's (chosen).**
   `useMeasurement`, `useClippingPlane` and `usePartsTree` take a scene, a renderer and a model,
   and `PartsTree.vue` takes the last one's API. One module holds the three together for the light viewer.
2. The full viewer on a public token. `App.vue` asks for the file index, settings, favourites,
   exports into the user's files and the slicer; each would have to be told apart, on the server too.
3. Tools written for the light viewer. Two of each to keep right.

- **What a click on the model does is what the tab says**: in Measure it places a point, in Parts
  it chooses a part, in Cross-section nothing. A drag always turns the model.
- **Closing the panel ends measuring, and keeps what was made**: the cut, the hidden parts and
  the measurements stay on the model, so it can be seen without the panel over it. The button is
  filled while any is there. Each tab has the way back: Clear all, the switch, Show all.
- **Which tabs**: those of the tools that are on for what is open (`utils/offTools.js`). Parts
  only for a model of more than one part, Cross-section not for a flat drawing, and Measure not
  for a toolpath, whose lines are no surface to click. With no tab left (a splat), there is no
  button.
- **One panel at a time**: Tools, Model info and Customize share a place, and opening one closes
  the others.
- **On a phone** the panel takes the lower part of the picture and scrolls, so the model stays in
  view above it.
- **Keys** pressed in the panel are its own: Nextcloud's viewer would take the arrows for the next
  file. Escape closes the panel and goes back to the button.
- **Paging to another file in Files** lets the tools go, with what was made. The measuring and
  picking code reads one cut per page, and the viewer keeps the files beside the one shown.
- **A redrawn OpenSCAD design** keeps the cut, and loses its measurements and hidden parts, which
  were of the shape before.
- **View in AR** shows the model without the cut, whose planes are in the scene's units while AR
  draws the scene in metres. The full viewer now sets its cut aside too. Hidden parts stay hidden,
  as they do today.
- **An IFC model's names and properties** are read from its file, so its bytes are kept, for that
  format only and not in an embed.
- **Links**: `publicView` keeps `clipping`, so a cut also survives "Copy public link" in the full
  viewer. The light viewer opens such a link with the cut in place and the panel closed, and a
  note says so with a way to the whole model, as it does for hidden parts. A frame on another site
  does the same: "Copy embed code" makes its link from the same view, and leaving the cut out would
  show another model than the one that was framed.

## Parts

- `src/light/lightTools.js`: the three composables on one scene, clicks, the glide to a part, and
  letting go. Loaded with the panel, or by a link with a cut.
- `src/light/toolTabs.js`: which tabs there are. In the light viewer's chunk.
- `src/components/LightTools.vue`: the panel.
- `src/components/ClippingControls.vue`: the cross-section's controls, taken out of
  `SlideOutToolPanel.vue`, for both.
- `src/views/ViewerComponent.vue`: the button, and telling the tools of the model, frames and links.

## Known limits

- A cut is held as a share of the model's size. A public link made of a view that is exploded or
  compared as well leaves those out, so its cut is at the same share of a smaller model.

## Out of scope

- Shared notes on public links: they are off on purpose, unless a share asks for them.
- Exploded view, shading, print check, comparing and exports on public links.
- The tools in embeds.
- Saving measurements, or carrying them in a link.

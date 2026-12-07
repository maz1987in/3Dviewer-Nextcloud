# Hidden and isolated parts in view links and bookmarks

**Status:** built without a design discussion; decisions recorded here
**Date:** 2026-12-05

## Why

Parts (3.11.0) can hide a part or isolate one, and "Copy link to this view" (3.10.0) sends
the camera, shading, cut, explosion and a note. A link left out the parts, so isolating a
valve in a building and sending the link showed the colleague the whole building. The Parts
design listed this as its first follow-up.

## Behaviour

- A view link copied while parts are hidden or isolated in Parts opens with the same parts
  drawn. In the full viewer the Parts panel shows it: the row isolated, the rows hidden, and
  Show all. A toast says "Some parts are hidden in this view".
- On a public link the light viewer hides the same parts and shows a note, "Some parts are
  hidden in this view", with **Show all**. A visitor's own Copy link keeps them hidden until
  Show all is pressed.
- "Copy public link to this view" and the embed code's "Show the model from this angle"
  carry the hidden parts too.
- A bookmark saved while parts are hidden brings them back when it is chosen, and its Copy
  link carries them. A bookmark saved with nothing hidden shows every part again.
- A link made for a file that has since gained or lost parts hides nothing; the rest of the
  view still applies.

## Non-goals

- Keeping the parts across versions of a file that changed the parts. A link names parts by
  number, and an edited file numbers them differently; the count tells that apart and the
  parts are skipped.
- The light viewer getting a Parts panel. It gets a note and Show all.
- Which part is chosen (the tint). A link shows the parts, not a selection. Done for the full
  viewer in `2026-12-07-chosen-parts-in-view-links-design.md`.

## Decisions (my calls)

- **Parts are named by their number in the file's order, not their path in the tree.** Parts
  groups an IFC model by storey when it first lists it, which moves its meshes; the light
  viewer never does. A path differs between the two, and between a sender who opened Parts
  and one who did not. The number is given the first time a model is asked (`partNumbers`),
  which `usePartsTree.init` does before grouping, so it is the file's own order everywhere.
- **Runs of drawn and hidden, drawn first.** `[count, 1, 1]` is one drawn, one hidden. A
  part's meshes sit together in the file, so an isolated part in a 250,000-part building is
  four numbers, and a few hidden parts a few more. A list of the hidden parts would be
  thousands of numbers for one isolated part; a list of the shown ones is long for "hide this
  one".
- **The count is the version check.** If the model's count differs from the link's, the
  parts are not applied at all. Applying part of them would hide the wrong parts.
- **The panel's state is rebuilt, not replayed.** The link says what is drawn, not which
  buttons were pressed. The full viewer isolates the deepest row holding every part to show,
  when something outside it is hidden, and hides the rows inside it with nothing to show.
  Isolating Housing and then hiding Base comes back as Lid isolated: the same parts drawn.
  A mesh hidden while a part inside it is shown cannot be said with rows, and stays shown.
- **The light viewer hides the parts itself** (`hidePartsOf`), in a chunk loaded only for a
  link that hides something, using the same hiding as Parts (`setHiddenByViewer`, and the
  layer trick for a mesh holding a shown part), so a thumbnail or export has every part.
- **Bookmarks are kept for every file together**, so a bookmark now records the file it was
  saved on and applies its parts only there. Bookmarks from before keep the parts as they are.
- **Limits:** at most 10⁷ parts and 100,000 runs; a `p` that does not add up, or hides
  nothing, is dropped and the rest of the view is kept.
- **The app chunk budget** goes from 413 KB to 416 KB raw: reading and writing `p`, loading
  Parts for a link that needs it, and a bookmark's parts stay in the app chunk (+1.3 KB).

## Testing

- Jest: numbering, runs, capture and the light viewer's hiding
  (`tests/unit/utils/partsInView.test.js`); the panel rebuilt from a link, with an isolated
  part, an isolated group, hidden rows, everything hidden and a changed file (same file);
  `captureParts` and `applyParts`, including an IFC model numbered before it
  is grouped and a model replaced while it was being named (`usePartsTree.test.js`); `p` in
  the link format (`viewLink.test.js`); a bookmark's parts (`useBookmarks.test.js`); the
  embed URL (`embedCode.test.js`).
- Playwright (`view-links.spec.ts`): a link copied with a part isolated opens isolated, with
  the toast and Show all; a bookmark brings the parts back; the light viewer hides, says so,
  copies the parts and shows all; a link for a file with other parts hides nothing.

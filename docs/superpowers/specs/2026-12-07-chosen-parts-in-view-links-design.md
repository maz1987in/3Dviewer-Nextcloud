# The parts chosen, in view links

**Status:** built on autopilot; every decision below is my call, recorded here with no review conversation
**Date:** 2026-12-07

## Why

A view link keeps the parts hidden or isolated (`2026-12-05-parts-in-view-links-design.md`),
but not the parts chosen: its non-goals said "A link shows the parts, not a selection", and
the multi-select design left out "keeping which parts are chosen in a view link". Yet "look at
this bolt" is what a link is often sent for. Isolating the bolt shows it without the assembly
around it, which is not the question. Choosing it tints it in place, lists it in Parts and
shows what its file says about it. A link copied with the bolt chosen should open with it
chosen.

## Behaviour

- **A view link copied while Parts has parts chosen** opens with the same parts chosen in the
  full viewer: tinted, their rows chosen and opened up to in the list, the last one chosen
  showing its properties as a click would. Hidden and isolated parts still travel as before;
  the two go together.
- **"Copy public link to this view"** does not carry them: a public link opens in the light
  viewer, which cannot show a choice, and it already carries only the camera and the parts
  hidden. A note's link carries them, as Copy link does.
- **The light viewer** (public pages, Files preview) has no Parts panel and no tint: it
  ignores the parts chosen, and the rest of the view applies.
- **A file whose parts have changed** since the link was made chooses nothing, as it hides
  nothing; a part chosen that no row is exactly is left out, and the others are still chosen.
- **Bookmarks** do not keep a choice: a bookmark is a place to come back to, and coming back
  to it should not change what someone has chosen meanwhile.

## Non-goals

- The camera turning to the parts chosen: the link's camera is the sender's, which already
  shows them.
- The light viewer tinting the parts chosen.
- A toast for the choice: the tint and the list say it.

## Anti-goals

- A part chosen that the sender did not choose.
- A link that chose nothing failing, or the rest of its view failing, because of a choice.

## Approaches

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | Each chosen row as the set of part numbers under it (`partNumbers`, the file's own order), as runs along the numbers. On opening, the row whose parts are exactly that set. | The numbering hidden parts already use, so it holds for an IFC model grouped by storey, and a part's meshes sit together, so a row is a couple of numbers. A row is found by its parts, so a group and its one child are the same choice (the outer one is chosen). |
| B | Each chosen row by its path in the tree. | Differs between a viewer that has grouped the model and one that has not, as for hidden parts. |
| C | Each chosen row's head by its number among every node. | Groups Parts makes (IFC storeys) are not in the file, so they have no number. |

## Decisions (my calls)

| Question | Decision |
|---|---|
| The link | `s`: `[count, n1, ...runs1, n2, ...runs2, …]`: the model's count of parts, then for each chosen row, in the order chosen, how many runs it has and its runs along the part numbers, those in it first, with no run after its last part: `[0, 3, 2]` is parts 3 and 4. `viewLink.js` checks every number is a safe integer, the count is in `(0, MAX_PARTS]`, each row's runs add up to no more than the count and hold at least one part, at most `MAX_RUNS` numbers in all and 1000 rows. A malformed `s` is dropped and the rest of the view kept. |
| Capture | `partsInView.captureChosen(root, records, renderablesOf)`: each row's renderables' numbers, as runs; null with nothing chosen, or past 300 numbers (`MAX_LINKED_CHOSEN`, about 3 KB of link), so the link stays inside the 8 KB a web server takes and keeps the rest of the view. `usePartsTree.captureChosen()` gives it the chosen rows. `getViewState` sets `chosen`; a bookmark's link deletes it, and the public view link takes only the camera and the parts hidden. |
| Apply | `partsInView.rowsChosen(model, chosen)`: null when the count differs; else for each set, the outermost row whose renderables are exactly that set: from the top level down, the row holding every part of the set, then its one child that holds them all, stopping at the first row holding no other part. `usePartsTree.applyChosen(chosen)`: opens the rows above them, chooses them in order (the last one is the one whose properties show), after `applyParts`, so a choice is never covered by a hide. In `applyView` after the parts. |

## Testing

- `partsInView.test.js`: runs of a chosen row; a group and its one child are the same set,
  the outer row is found; a set no row is exactly finds nothing; another count finds nothing;
  an IFC-style model grouped after it was numbered.
- `viewLink.test.js`: `s` round-trips; malformed `s` (not integers, runs past the count, an
  empty row, too many) is dropped and the rest of the view kept.
- `usePartsTree.test.js`: `captureChosen` and `applyChosen`, in order, opened up to; a model
  replaced first chooses nothing.
- Wiring (`viewLinkWiring` or a new test): `getViewState` and the public link carry `chosen`,
  the bookmark does not, and `applyView` applies it after the parts.
- Browser (`view-links.spec.ts`): choose two parts, copy the link, open it: the two rows are
  chosen and the second one's name shows; a link with a part hidden and one chosen does both.

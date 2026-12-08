# A comparison in a view link

**Status:** built on autopilot; every decision below is my call, recorded here with no review conversation
**Date:** 2026-12-07

## Why

A view link keeps the camera, the shading, the cut and the parts hidden or chosen, but not a
comparison: the saved-alignment spec left out "a view link holding a comparison", and "View links
hold no comparison today". Yet a comparison is often what needs showing: this week's scan coloured
where it stands off the CAD model, or what changed since last Tuesday's version. Today the person
sent the link has to open Compare, find the same file or version, turn on Overlay and Changes, and
type the same sizes. A link copied while comparing should open comparing.

## Behaviour

- **Copy link to this view, while comparing** with another Nextcloud file or an earlier version,
  carries what is compared, whether Overlay is on, whether Changes is on, and the Changes sizes in
  use. Opened in the full viewer, the link opens the model, then the same comparison: the same
  version or file, laid where its saved alignment puts it, Overlay and Changes as they were, with
  the sender's sizes, and the sender's camera.
- **The person opening it needs to be able to read the compared file**: a file they cannot read,
  or a version no longer kept, says so in a toast ("Couldn't open the comparison in this link"),
  and the rest of the view applies.
- **Changes against another file** needs the pair aligned, as it does now; with a saved alignment it
  opens with Changes on; without one, the comparison opens without Changes.
- **An Align fit not saved** does not travel: the compared file opens as Compare first places it.
  Saving the alignment is how a fit is shared.
- **The sizes from a link** apply to that comparison only; they are not kept as the reader's own
  (`2026-12-07-remember-changes-sizes-design.md`), which only sizes typed are.
- **"Copy public link to this view"**, bookmarks, and the light viewer (public pages, Files
  preview) do not carry or apply a comparison: a public page has no Compare, and a bookmark is a
  place to come back to.
- **A model compared from the computer** (not in Nextcloud) has nothing a link could name: the link
  is copied without a comparison.

## Non-goals

- Carrying an Align fit that was not saved, or the side-by-side spacing.
- A comparison in the light viewer.
- A link opening Compare's picker.

## Anti-goals

- A link that cannot open its comparison failing the rest of its view.
- Another file opened for someone who cannot read it (the server's status answer only names files
  the reader can read).
- The reader's own kept sizes overwritten by a link's.

## Approaches

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | `v` in the link (`c` is the camera): `{ s: 'v' \| 'f', i, o, x, t, d }`. On opening, a version is found in the file's versions (`listVersions`) and a file through the status endpoint the thumbnails use (`fetchStatus`: name and folder, for files the reader can read); then the usual load, the saved fit, Overlay, Changes, and the link's camera last. | Reuses every load path and the saved fit; one round trip to name the file; the camera is set after the fits the loads make. |
| B | The compared file by its path. | Paths differ between users (shared folders) and break on a move; an id does not. |
| C | The fit itself in the link. | 16 numbers in a URL, and a fit the owner did not save would be shown as if it were. |

## Decisions (my calls)

| Question | Decision |
|---|---|
| The field | `v` (versus; `c` is the camera): `s` `'v'` (a version) or `'f'` (another file); `i` the version's id (its timestamp, digits) or the file's id (a positive integer); `o` 1 with Overlay on; `x` 1 with Changes on; `t` and `d` the smallest change and the far size in millimetres, when chosen. `viewLink.js` checks each; a malformed `v` is dropped and the rest of the view kept. |
| Capture | `captureViewState({ comparison })` from `ThreeViewer.linkedComparisonNow()` (`utils/linkedComparison.js` `linkedComparison`): null unless comparing a version or a Nextcloud file with its model loaded; `x` only while Changes is shown, `t`/`d` from `changesToleranceMm`/`changesFarMm`. A bookmark deletes it, as `chosen`; the public link takes only the camera and parts. |
| Apply | `applyLinkedComparison(c, view)`, from `applyLinkedView` when the link names one, in the full viewer for a logged-in user with a model loaded that Compare is offered for: enters comparison mode, loads the version or the file as the pickers do, awaits the placing (`addLoadedComparisonModel` now returns a promise settled after its fit) and the saved fit, turns Overlay on, sets the link's sizes after the pair's own are read, runs Changes when offered, and puts the link's camera back last. Any failure: the toast, comparison mode left, the rest as applied. |
| The file's path | `fetchStatus([id])`: `dir` and `name` (relative to the reader's home); `'/' + name` for a file at the top. A file the reader cannot read is absent from the answer. |
| Waiting for the saved fit | `useSavedAlignment` is asked as now, by the watch; `applyLinkedComparison` waits for that ask (`savedAlignmentAsked`, the watch's promise) before Changes. |

## Testing

- `viewLink.test.js`: `v` round-trips; each malformed field drops `v` and keeps the rest.
- Wiring (`comparisonInViewLinkWiring.test.js`): `getViewState` passes the comparison; a bookmark
  drops it; `applyLinkedView` calls `applyLinkedComparison`; the link's camera is applied after.
- `linkedComparison` helper tests: capture for a version, a file, a local model (none); the path
  from a status; apply's order with fakes (load, placing, overlay, sizes, Changes, camera) and its
  failures (no version, no status, a load that fails).
- Browser (`version-comparison.spec.ts`, which mocks the versions): a link copied while comparing with an earlier version with
  Overlay on and Changes on carries `v`; opened, it compares the same version with Overlay and
  Changes on.

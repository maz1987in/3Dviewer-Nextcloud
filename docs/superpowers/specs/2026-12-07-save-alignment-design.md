# Save an alignment

**Status:** built on autopilot; every decision below is my call, recorded here with no review conversation
**Date:** 2026-12-07

## Why

Align (`2026-12-06-align-comparison-design.md`) finds where a compared model fits the open one: a
scan on its CAD model, or an STL on one exported with another origin. The fit is forgotten when
the comparison ends. That spec left saving it out. Next time, or for a colleague, Align has to
run again, which takes seconds, and its random samples can land a slightly different fit, so the
numbers in Changes move between two looks at the same pair. An inspector who checked a fit wants
the same fit back, and wants others to see what they saw.

## Behaviour

- After Align fits a compared model that is a Nextcloud file or a version of the open file,
  someone who may edit the open model sees **Save alignment** beside "Aligned: half the points
  within 0.12 mm".
- Saved, the line reads "Aligned as saved: half the points within 0.12 mm", with **Forget** for
  an editor, which deletes it. The fit is stored with the open model, for that file or version,
  for everyone who can open both.
- Comparing the same pair again (that file, or that version) lays the compared model where it
  was saved, as a fresh Align would: Align is pressed and Overlay shows it. Pressing Align takes
  it away for now, as with any fit; Forget deletes it.
- Saving again (after Align again) replaces it.
- A model chosen from the computer, a public page, and a splat (Compare is off for them) have
  none.
- The fit is kept in millimetres, with the millimetres in one unit of the open model's root when saved. Another file's fit is laid in true millimetres. A version is read in the open file's unit, so a unit chosen for the file later scales both alike: its fit is laid where it was in the roots' units, its median in the new millimetres.
- A fit is for the files' contents when it was saved (their etags): once either is uploaded again it is not given, and Align can find and save a new one.

## Non-goals

- A view link holding a comparison and its alignment. View links hold no comparison today. *(Done: a view link now names the comparison, which opens laid by its saved fit; see `2026-12-07-comparison-in-view-links-design.md`.)*
- Saving more than one fit for a pair, or naming them.
- Applying a saved fit again after a unit is changed during the same comparison; comparing again
  does.

## Anti-goals

- A reader learning which other files someone compared: a fit is only given to someone who asks
  for that pair and can open both files.
- A fit saved by someone who may only view the model.

## Approaches

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | A table of its own, a row per pair (`threedviewer_alignments`: file, with, matrix, median), behind `/api/file-settings/{fileId}/alignments/{with}`. | A migration and a mapper; a pair is a row, and a row is asked for alone. |
| B | A JSON column on the file's settings row. | No table, but every alignment is read with the unit, and other files' ids would be given to anyone who reads the settings. |
| C | The browser's storage only. | Nothing on the server, but a colleague never sees it, and another browser forgets it. |

## Decisions (my calls)

| Question | Decision |
|---|---|
| Key | `with` is `file-<fileId>` for another file, or `version-<versionId>` for a version of the open file (its timestamp in seconds). |
| Matrix | 16 finite numbers, column-major, from the compared model's millimetres to the open model's (`alignModels`' own `matrix`); median in millimetres. `useComparison` keeps the last fit as `alignmentFit` (`{ matrix, medianMm }`) and lays a saved one with `applyAlignment(open, { matrix, medianMm, openMmPerUnit })`, which scales into each root's units as `align` does. |
| Rights | GET: the caller can open the model, and for `file-<id>` the other file too; otherwise 404, the same as no fit. PUT and DELETE: the caller may edit the model (as for units), and can open the other file. Logged-in only. |
| Limits | At most 100 per model; a 101st is refused with 400. |
| Contents | `content_tag`: sha1 of the model's etag and, for `file-<id>`, the other file's. Set on save; a GET with other etags answers as none saved. Found in review: a re-export with a moved origin would otherwise get the old fit, told as saved. |
| Version units | `open_scale` per row; for a `version-` pair the move and median are scaled by today's open scale over it. Found in review: a version is read in the open file's unit, so a unit set later moved the fit. |
| Cleanup | The orphan job also deletes the fits of models permanently deleted. A fit to a file since deleted is not given (the caller can no longer open it). |
| Migration | `Version031600Date20261207000000`, table `threedviewer_alignments`, unique on (file_id, with_key), named indexes as the settings table's are. |

## Testing

- PHP unit: `AlignmentService` checks the key, the matrix and the median, replaces, deletes, and
  caps at 100; the controller's 404 and 403 cases, and the other file's access.
- PHP integration (`tests/http`): put, get, replace and delete, as an editor and as a reader.
- Jest: `alignmentsApi.js`; `useComparison.applyAlignment` lays the model as `align` would, and
  keeps `matrixMm`; the viewer's wiring (offered only with a savable source and rights; applied
  on load).
- Browser: a version aligned, saved; the comparison closed and opened again is aligned as saved;
  Forget removes it.

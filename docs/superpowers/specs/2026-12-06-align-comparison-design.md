# Aligning a compared model

**Status:** built on autopilot; every decision below is my call, recorded here with no review conversation
**Date:** 2026-12-06

## Why

Compare puts another model beside the open one. Overlay and Changes lay the two on each other,
but only for an earlier version of the same file, which shares its coordinates. Two specs left
the rest as its own feature:

- Version changes (`2026-12-04-version-changes-design.md`): "Comparing with another file. Two
  files share no coordinates, so a distance between them means nothing without aligning them
  first, which is its own feature."
- Scan comparison (`2026-12-06-scan-comparison-design.md`): "Aligning two scans whose
  coordinates differ (registration, ICP)."

This is the common case for anyone comparing what was made with what was designed:
- a scan of a machined part against its CAD export;
- this week's survey against last week's, from another scanner position;
- a remodelled STL against the original, exported from another tool that moved the origin.

Today they see the two side by side and nothing more.

## Behaviour

- **An Align button** in the comparison bar, beside Overlay, whenever two models are compared
  (another file or an earlier version), for meshes and scans alike.
- **Pressing it** finds where the compared model best fits the open one, by moving and turning
  it, never by resizing it. The button shows a percentage while it works, and pressing it
  again stops it.
- **Once aligned,** the compared model is drawn over the open one as Overlay's ghost, where it
  fits. Overlay and Changes are offered for another file as they are for a version. Changes
  measures the two where they are aligned.
- **The diff panel** says how well they fit: "Aligned: half the points within {size}", in the
  panel's unit.
- **Pressing Align again** takes the alignment away. A version goes back to its file's
  coordinates, and another file back beside the open model, with Overlay and Changes no longer
  offered for it.
- **A fit that fails** (no placement where half the points are within 2 % of the open model's
  size) leaves the models as they were, with a toast: "Couldn't find where these models match".
- **Anything that replaces the compared model,** ends the comparison, or changes the open
  file's unit forgets the alignment. Turning a scan keeps it.

## Non-goals

- **Scaling.** A model in the wrong unit is not stretched to fit: that would hide a real change
  of size, which is what Changes is for. Its unit can be set on its file.
- **Choosing matching points by hand.** The fit is automatic.
- **Saving an alignment** with the file or a view link. Done with the file in `2026-12-07-save-alignment-design.md`: a fit is saved with the open model for a pair, another file or a version, and laid when the pair is compared again. A view link still holds no comparison.
- **Splats.** Compare is off for them.

## Anti-goals

- A fit that looks right but is turned half a turn on a symmetric part, with no sign of it.
  The panel's line shows how close the fit is, and a fit that is not close is refused.
- A page that freezes while it fits: the search runs in the print-check worker.
- An alignment that stays on a model it was not made for.

## Approaches

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | Automatic: sample both models, try every way of laying the compared model's principal axes on the open one's (and its own coordinates as they are), refine each with trimmed ICP (iterative closest point), and keep the closest fit. | One press, no picking. It reuses the scan Changes k-d tree. It fails on a part whose shape barely constrains a turn, but says so by its fit. |
| B | The user picks three matching points on each model, then ICP refines. | Works on any shape, but needs a picking mode, and six careful clicks on a phone. |
| C | Align bounding boxes. | Cheap, but wrong whenever one model has something the other has not, which is exactly when there is something to see. |

## Decisions (my calls)

| Question | Decision |
|---|---|
| The spaces | The alignment is a matrix from the compared model's root space into the open model's root space. A root's space holds its file's units, since the loaders put their rescale on the root. Overlay gives the compared root `open.matrixWorld × alignment`. Without an alignment that matrix is the origin shift it is today. Changes measures with the same matrix. |
| Units | Each model's points are turned into millimetres by its own unit (`millimetresPerFileUnit`). The fit is rigid in millimetres, and the alignment carries the ratio of the two units, so a model in inches lies on one in millimetres at its true size. |
| Samples | 20,000 points of each model. A mesh is sampled on its surface, each triangle by its area, with a fixed seed so two presses give the same fit. A scan is sampled every n-th point. |
| Starts | 170 places to start from: the compared model's own coordinates; the same moved so the centroids meet; and the 24 turns that lay its principal axes on the open model's, each with the centroids meeting or moved a quarter of the open model's extent either way along each of its axes (a part of a model has its own centroid, not the whole's). Each start is tried for 8 rounds of ICP on 500 points. The best 8 go on for 20 rounds on 2,000 points, and the best of those for up to 60 rounds on all the points, or until the median gap changes by less than 1 part in 10,000. A 20,000-point fit takes about 2.5 s on a desktop. |
| Which fit is best | The one with the most points within 2 % of the open model's size, then the smallest median gap. The median alone picks a part slid along a flat face, which keeps a small median with many points off the model (found while building: two thirds of a bracket lay flat on its base plate). |
| ICP | Each sample of the compared model is paired with the nearest open sample (the k-d tree of `compare/pointTree.js`). After the first 3 rounds, pairs further than 2.5 times the median gap are left out, but never more than half of them. Then the best turn and move for the pairs is found (Horn's method, from the largest eigenvector of a 4×4 matrix), and the round repeats. |
| Refusal | The fit is refused when fewer than half the compared samples are within 2 % of the open model's diagonal at the end. Shapes that share flat faces (a post against a bracket) can pass. The panel's line says how close the fit is. |
| The fit shown | The median gap of the final fit, in millimetres, written in the diff panel's unit, measured to the open model's surface along the normal of its nearest sample (a mesh's triangle normal). Against a scan, to its nearest point. (Added after review: the gap to the nearest sample showed the samples' spacing, 2 mm for a perfect fit of a 400 mm part.) |
| Either way round | When the fit is refused, the open model is fitted to the compared one and the fit turned round, so a scan of half a part fits its whole CAD model whichever is open. (Added after review.) |
| Where it runs | An `align` job in the print-check worker, with progress and stopping like Changes. Sampling runs on the page's thread, since it reads the scene; 20,000 points take a few milliseconds. |
| After aligning | Overlay is turned on, and the camera fits both models. The Changes colours, which were measured in the old placement, are cleared. |
| Version comparisons | Align is offered for them too: a version exported from another tool may have moved its origin. Taking the alignment away puts the version back in its file's coordinates. |

## Testing

- Unit:
  - `align.test.js`:
    - a model turned and moved is found again, to within a small fraction of its size;
    - a model aligned to itself stays where it is;
    - a part of a model (two thirds of it) is aligned to the whole;
    - two scans with noise;
    - an unrelated cloud is refused;
    - progress ends at its total.
  - `samplePoints.test.js`: samples lie on the mesh's surface, spread by area; the same seed
    gives the same points; a scan is strided; positions are in the root's space.
  - `useComparison`:
    - `align` sets a placing that Overlay uses;
    - removing it restores the origin shift;
    - a new model forgets it;
    - Overlay is offered for a file once aligned;
    - a refused fit changes nothing.
  - `useVersionChanges`: meshes and scans are measured with the placing given.
- Browser: compare an STL with another STL of the same part turned and moved. Align, then the
  diff panel shows the fit, Overlay is on, and Changes is offered. Pressing Align again takes
  it away.

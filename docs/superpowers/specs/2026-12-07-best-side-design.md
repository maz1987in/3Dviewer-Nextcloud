# Lay a model on its best side

**Status:** built on autopilot; every decision below is my call, recorded here with no review conversation
**Date:** 2026-12-07

## Why

Lay on a face (`2026-12-07-lay-on-face-design.md`) lets someone try each side of a model and read
the overhang share. It left out "choosing the best side automatically". For a model with many flat
sides, a bracket or an enclosure, trying them one by one is a dozen clicks and a comparison held in
one's head. Slicers offer an automatic orientation for this. Print check can offer the same, with
the same rule for overhang the card already shows, so the side it picks is the one whose share is
lowest.

## Behaviour

- **A Lay on the best side button** in Print check, beside Lay on a face, for a mesh (not G-code).
- Pressed, it tries the model on each of its larger flat sides, plus the way it lies now. It lays
  it on the side with the least overhanging area, by Print check's overhang angle, as Lay on a face
  would lay it on that side. The card then measures again.
- **Ties.** Sides whose overhang is within 0.5% of the model's surface of the least are taken as
  equal, and the one resting on the most area wins, since it holds best to the bed.
- **Already best.** When no side has less overhang than the way it lies, the model is not moved,
  and a note says "This side already has the least overhang".
- **Undo lay** puts back a best-side lay, as it puts back a lay on a face.
- While it works, the button says "Finding the best side…" and cannot be pressed again. Closing
  Print check, or another model, drops the answer.

## Non-goals

- Surface finish, bridges, supports' contact marks, print time, or the height of the print: Print
  check does not know them. The overhang share is what it measures, and the person can still try
  other sides with Lay on a face.
- Sides between flat ones: a turn that lays no flat side down. Slicers' searches over every turn
  exist; most parts print on a flat side.
- Choosing a side for several models or copies at once.

## Anti-goals

- A side the card then shows with more overhang than the side it left.
- A model sunk below its floor or lifted off it (Lay on a face keeps it on its floor).

## Approaches

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | Candidate sides from the model's own flat areas: triangle normals binned by direction, weighted by area, the 24 largest bins, plus the way it lies. Each scored in the session worker with the overhang rule `overhangAreas` uses. | Exact for the sides tried, and a flat side is where most parts sit. 25 passes over the triangles. |
| B | Directions spread evenly over a sphere (a Fibonacci set). | Finds turns between flat sides, which rarely sit flat on a bed. Misses a small flat side between samples. |
| C | Scored on the page's thread. | No new worker job, but a large model blocks the page. |

## Decisions (my calls)

| Question | Decision |
|---|---|
| Where | `printCheck/bestSide.js`: `bestSide(parts, { matrices, axes, thresholdDeg, bedEpsilon })` returns `{ down: number[], overhangArea, totalArea, contactArea, current: { overhangArea, contactArea }, better: boolean }`. A `bestSide` job of the session worker; `session.bestSide(request)` in `printCheckClient.js`. |
| Candidates | Each triangle's unit normal binned by rounding to a 5° step of both spherical angles, with its area added to the bin and its area-weighted normal summed. The 24 bins with the most area, each its mean normal, plus `-up` (as it lies). |
| Score | For a candidate `d` (the direction to point down), exactly as the card measures once laid, with `-d` as up: the bed is the lowest finite vertex of every part (`extentAlong`), a stray one included; a triangle overhangs by `overhangAreas`' own test (`asin(n·d)` above the threshold) when its highest corner is above the bed by more than `bedEpsilon`; a triangle resting on the bed whose `n·d > cos(5°)` counts as contact. |
| Choice | Only sides with no more overhang than the way it lies are taken, so the card never shows more after the lay. The way it lies is scored apart from the flat sides, so a flat side within a degree of it (a base lifted at one edge) is still tried. Of the sides taken, those whose overhang is within 0.5% of the total area of the least; of them, the most contact. The way it lies keeps a tie: when it is among them and its contact is within 1% of the most, it is chosen. `better` is whether the side chosen is another than the way it lies. |
| Laying | `usePrintCheck.layBestSide()`: the matrices with the parts together, as `recompute` sends them; on an answer for the same model and session, `layOnFace(root, down, axes)` with an undo step, as `layAt` does. |
| The card | A button "Lay on the best side", disabled and reading "Finding the best side…" while it works; a note "This side already has the least overhang" until the model is moved or laid. Event `layBestSide`. |

## Testing

- `bestSide.test.js`:
  - an L-shaped bracket lying on its tall side is best laid on its long flat back;
  - a cube already lying on a face is not better on any other: `better` false;
  - ties go to the most contact (a plate is laid flat, not on an edge);
  - the overhang it reports for a side is what `overhangAreas` measures once laid that way;
  - parts with their own matrices;
  - what the card shows after the lay agrees with the score, and is never more than before: a
    base tilted by half a degree, a stray vertex and a NaN one setting the bed, a face at exactly
    the overhang angle, a plate with a small cube, and a sphere.
- `printCheckClient` session sends `bestSide`.
- `usePrintCheck` (`printCheckLay.test.js`): `layBestSide` lays the model on the side given,
  adds an undo step, and an answer for a model since closed is dropped; `better` false sets the
  note and moves nothing.
- `printCheckCard.test.js`: the button, its busy label, the note and the event.
- Browser: a bracket lying on its side, Print check open, Lay on the best side: the overhang share
  falls, and Undo lay turns it back.

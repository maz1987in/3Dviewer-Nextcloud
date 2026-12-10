# A distance keeps its identity when its readings change unit

## Intent

`useMeasurement` recalculated every distance for a new unit or scale by replacing the
list with new objects (`{ ...m, ...convertDistance(m.distance) }`). `useSharedNotes`
knows each note by its list entry (`liveItems`, `itemApi`): after the swap it knew none of
them. A distance whose first save had failed was then retried through the panel's
read-only view: the place was worked out again through the model root as it was then,
every write to its state was refused, and it stayed "Not saved" though the server had it,
so each Retry created another copy.

## Goals

- A unit picked, or a file's unit arriving, changes readings and nothing else.
- Retry saves a distance once, where it was measured.

## Approaches

1. **Recalculate in place (chosen).** `Object.assign` the new reading onto each entry.
   Identity is kept for everything that holds an entry; Vue tracks the changed fields.
2. **Key `useSharedNotes` by something that survives the swap** (the entry's id, or its
   `meta` object, which the spread shares). Fixes notes only; anything else holding an
   entry would still lose it.

## Also

- A pre-3.6 note stored in scene space, drawn with no model root to convert it through,
  keeps its scene-space place on a later save instead of having it labelled model space.

# The notes on a scan are drawn after it turns

## Intent

A point cloud or splat can have a saved "up" (`useFileUp`), applied by `turnModel` once the
file's settings answer. The model's shared notes were requested at the same time. Notes are
placed through the model root as it is when they arrive and do not follow it afterwards,
so when the notes answered first they were drawn on the unturned scan and then left
floating beside it once it turned.

## Goals

- A scan's notes are drawn where they are on it, whichever request answers first.
- Other models' notes load as before.

## Approaches

1. **`load(notesApi, { ready })` (chosen).** `useSharedNotes.load` does its synchronous part
   at once, as before (`leave()`): the previous model's notes go, edit rights are off, nothing
   can be added to the previous model. It asks for the list at once too, and draws the notes once
   both the list and `ready` have settled. `ThreeViewer` passes, for a scan or splat, the
   promise of its up being applied; a failed settings request or turn still lets the notes
   be drawn. No extra wait, and a file opened meanwhile is handled by the load generation.
2. **Load a scan's notes only after its up is applied.** Tried first. Until the notes load
   ran, the previous file was still the notes target: a measurement clicked on the new
   scan during the settings request was saved to the previous file, and the previous
   file's markers stayed on screen.
3. **Redraw the notes after `turnModel`.** Reloading them would drop unsaved local items;
   moving the drawn markers needs an API the tools do not have.
4. **Markers that follow the model root.** The general fix for any move (the gizmo, Lay on
   a face), and a much larger change; left for its own design.

## Since

#402 saves a note taken while a file's notes load once the list allows it, at the place it
was taken; a measurement taken while a scan's notes wait for its up is therefore saved to the
scan, and the unit test says so. #404 moved the synchronous part of `load` into `leave()`.

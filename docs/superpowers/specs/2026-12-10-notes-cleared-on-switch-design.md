# The last file's notes go when another file is opened

## Intent

Opening another file removed the model at once, but its annotations and measurements
stayed until the next file's notes had loaded (`useSharedNotes.load` clears them). Meanwhile
the units were reset, so a 1.50 m distance read "1.50 mm"; if the next file could not be
opened, `load` never ran and the notes stayed for good, floating where the model had been
and listed in the panel as if they belonged to the file that failed.

## Approaches

1. **`useSharedNotes.leave()`, called by the file-change watcher (chosen),** before the
   next file is loaded. It does what `load()` did first, now as soon as the file changes:
   moves the generation on, sends a text edit still waiting to the file it was typed on,
   clears both tools silently and turns adding off. `load()` starts by calling it.
   Moving the generation on matters: clearing alone left the last load current, so its
   list, still on its way, drew the notes back, and a failed save there asked for a Retry
   the panel no longer offered.
2. **Clear them only when a load fails.** Leaves the wrong-unit readings while loading.

## Decisions

- Silent clear: the notes belong to the last file and stay there on the server.
- The status pill says nothing until the next file's notes are asked for (`idle`): that
  file may never open.

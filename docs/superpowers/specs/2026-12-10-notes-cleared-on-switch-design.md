# The last file's notes go when another file is opened

## Intent

Opening another file removed the model at once, but its annotations and measurements
stayed until the next file's notes had loaded (`useSharedNotes.load` clears them). Meanwhile
the units were reset, so a 1.50 m distance read "1.50 mm"; if the next file could not be
opened, `load` never ran and the notes stayed for good, floating where the model had been
and listed in the panel as if they belonged to the file that failed.

## Approaches

1. **Clear them in the file-change watcher (chosen),** before the next file is loaded:
   first `sharedNotes.flush()`, so a text edit still waiting is saved to the file it was
   typed on, then both tools cleared silently, so nothing is deleted on the server.
   `load` still clears again for the paths that do not go through the watcher.
2. **Clear them only when a load fails.** Leaves the wrong-unit readings while loading.

## Decisions

- Silent clear: the notes belong to the last file and stay there on the server.

# A measurement taken while the notes load is saved

## Intent

Opening another file clears the notes and asks the server for that file's list. Until it
answers, `useSharedNotes` does not know whether the person may edit, so a new note is
marked `local`. Annotating is turned off meanwhile, but Measure can stay on from the last
file: a distance or angle taken in that window stayed `local` for good, shown as "Not
saved" with no Retry (Retry is offered for `failed`), and was lost when the file closed.

## Goals

- A note taken while the list loads is saved when the list says the person may edit.
- For someone who may not edit, it stays their own, as any note they take does.
- A note deleted before the list arrives is not saved.

## Approaches

1. **Save what waited, when the list arrives (chosen).** After `load()` learns the person
   may edit, it creates every entry still `local`, never saved and not deleted. Nothing
   the person did is lost and nothing in the tools changes.
2. **Turn Measure's clicks off while loading**, as annotating is. Loses no data, but the
   tool would ignore clicks for as long as the server takes, with nothing to say why.

## Decisions

- What the save needs is recorded when the note is taken: the file's notes api, the load
  it belongs to, the model root and the note's place on it, in model space. Another file
  can be opening by the time the list arrives (the model root is then none, or the next
  file's), and a scan's saved "up" can turn the model meanwhile; the note is still saved
  to the file it was taken on, where it was taken.
- Annotations imported from a JSON file in that window are saved the same way.
- If the list cannot be loaded, the notes taken meanwhile stay the person's own, as they
  did; the viewer says the notes could not be loaded.

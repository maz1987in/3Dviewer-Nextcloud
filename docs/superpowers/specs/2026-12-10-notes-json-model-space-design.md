# The annotations JSON file on the model

## Intent

Export writes annotations, distances and angles to a JSON file that Import reads back.
It held scene points: where the viewer drew them on that opening. The viewer centres a
model by moving its root, by an amount that depends on the model's size, and the
transform gizmo moves it too. Imported into another version of the file, or after a move,
the notes landed off the model; an editor's import creates shared notes, so they were
saved there for everyone. Shared notes themselves have been stored in model space since
3.6; the file had not followed.

## Goals

- A file written now is read back onto the same place on the model, on any opening of
  any version of the file.
- A file written before is read as it always was.

## Approaches

1. **Convert the whole file at Export and Import (chosen).** `utils/notesFileSpace.js`
   maps every point of the three lists through the model root, and marks the file
   `space: 'model'`, version 3. The composables keep working in scene space; only
   ThreeViewer, which has the root, converts.
2. **Convert inside `useAnnotation` and `measurementJson.js`.** Both would need the
   model root passed in; the same conversion in two places.

## Decisions

- Export writes a note's place on the model as shared notes keep it (`placeOnModel`), taken
  when it was made or loaded: markers do not follow the model when it moves, so converting a
  marker's scene point after a move would write the wrong place. Only an entry shared notes
  do not know is converted through the model as it is.
- A file without `space` is read in scene space, whatever its version.
- With no model root (nothing open), the file is written and read in scene space,
  unmarked.
- A malformed point is passed through for the importer to skip, as before.
- Viewers before this change read a version 3 file's model points as scene points: the
  notes land offset by the centring there, as any file written on another opening did.

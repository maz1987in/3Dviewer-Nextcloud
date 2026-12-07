# Export each chosen part to a file of its own

**Status:** built on autopilot; every decision below is my call, recorded here with no review conversation
**Date:** 2026-12-07

## Why

Export can write only the parts chosen in Parts (`2026-12-07-export-chosen-parts-design.md`),
all in one file. Its non-goals left out "exporting the chosen parts each to a file of its own".
Someone printing the parts of an assembly wants one STL per part, to lay each on its own in
the slicer, give each its own settings, or print some of them again. Today that is one export
per part: choose it, export, choose the next. With several parts chosen, one Export should
write them all, one file each.

## Behaviour

- **A switch "Each to its own file"** in the Export section, under "Only the parts chosen",
  while that switch is on and two or more parts are chosen. Off by default; panel state, as
  the other two.
- **Ticked, Export** downloads one ZIP, `<model>-parts.zip`, holding one file per chosen part
  in the chosen format, each named after the part's row in Parts:
  `<model> - <part>.<ext>`. Browsers stop a page that downloads many files at once, so one
  download holds them all.
- **Ticked, Save … next to the model** writes each part's file into the model's folder,
  each under a name nothing there has, as one saved export is. The toast says how many.
- **Each file** is what "Only the parts chosen" writes with that one part chosen: the part with
  everything inside it, where it is in the model. With "Only the parts showing" on too, the
  part's showing parts.
- **A part with nothing the format can hold** (a part of lines in STL) is left out of the set.
  When no part has anything, no file, and the toast the chosen export gives
  ("This model has no surfaces to save as {format}.").
- **A part chosen inside another chosen part** is written with the outer one, not again on
  its own.
- **A save failing part-way** says how many of the set were saved before it, then why the
  rest were not, so the files already in the folder are not a surprise.
- **Send to Slicer** is not changed: it sends one file, the chosen parts together.

## Non-goals

- Laying each part out on its own (on its floor, at the origin, or packed on a plate): each
  stays where it is in the model, as the chosen export writes it, and a slicer arranges.
- A folder for the saved files: they go next to the model, as one saved export does.
- Each part of the whole model, with nothing chosen: choosing them all is Ctrl+A in Parts.

## Anti-goals

- A part outside the choice ending up in a file, or a part's file holding another chosen part.
- Two files of the set under the same name, one overwriting the other.
- The screen, a thumbnail or the statistics seeing parts missing while the export runs (as
  for the chosen export).

## Approaches

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | The viewer's `handleExport` runs the existing format export once per part with `chosen: [part]`, catching each file through the `onFile` hook the save already uses, then zips them (download) or saves each (save). | Every format and every rule of the chosen export is reused as it is; the parts and their names are the only new thing. One export setup (render mode, explosion, Parts set aside) around the whole set. |
| B | One pass writing all parts' files inside the exporters. | Six exporters change, for the same files. |
| C | Many downloads, one per part. | Browsers block or ask after the first; a set of 20 is 20 prompts. |

## Decisions (my calls)

| Question | Decision |
|---|---|
| The parts | `usePartsTree.chosenParts()`: the chosen rows as `{ node, label }`, the row's outermost node (`record.head`) and its label, in the order chosen, leaving out a row whose node is inside another chosen row's. |
| Names | `utils/eachPartExport.js` `partFileNames(labels, base, ext)`: `<base> - <label>.<ext>`; in a label, `/ \ : * ? " < > |` and control characters become `-`, spaces are trimmed, at most 80 characters; an empty label is `part <n>`, n its place in the set from 1; a name already in the set gets ` (2)`, ` (3)`, … before the extension, compared without case. |
| Writing the set | `eachPartExport.js` `exportEach(parts, { base, ext }, writeOne)`: `writeOne(part, filename)` returns the file `{ blob, name }`, or throws `NothingToExportError` for a part with nothing, which is left out; other errors stop the set. Returns the files written. `exportPartsEach(parts, naming, write, { onFile, download })` runs the format's export per part with `chosen: [node]` through its `onFile` hook, then saves each or downloads the ZIP. |
| Download | The files zipped with fflate (as the ZIP export does), `<base>-parts.zip`. A single file left is still zipped: the name says it is the set. |
| Save | Each file through the save `onFile` hook, in order; the toast "Saved {count} files next to the model". |
| Threading | The panel emits `eachFile` with `chosenOnly`; `onExportModel` and `onSaveExport` in App pass it to `handleExport(format, { save, shownOnly, chosenOnly, eachFile })`. Offered by `offersEachFile(chosen, format, chosenOnly)` in `shownOnlyOffer.js`: `chosenOnly` on, `chosen.count >= 2`, not ZIP. |

## Testing

- `eachPartExport.test.js`: names (the base and label, characters replaced, empty labels,
  duplicates without case, the length cap); `exportEach` skips a part with nothing and stops on
  another error.
- `usePartsTree.test.js`: `chosenParts()` gives labels and outermost rows only.
- `exportControls.test.js` (panel): the switch is offered with the chosen switch on and two
  parts chosen, not with one or for ZIP; its value reaches the export and the save.
- `eachPartExport.test.js`, with the real STL export: two chosen parts give one ZIP holding
  two files, each with only its part's triangles; a save writes each file, leaving out a part
  of lines.
- `exportChosenWiring.test.js` (App and viewer): `eachFile` reaches `handleExport`, which reads
  the parts before Parts is set aside and writes them with `exportPartsEach`.
- Browser (`parts-list.spec.ts`): choose two parts, tick both switches, export STL: the ZIP
  holds two STL files named after the parts, each with its part's triangles.

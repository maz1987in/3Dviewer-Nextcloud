# Sheets of a drawing that aren't shown

## Why

A DWG or DXF has a model, drawn at full size, and sheets (layouts, in paper space) laid out for printing: the title block, the scale, the revision table and the notes are usually there. The viewer draws the model, and paper space only when the model is empty. Nothing says that there are sheets too, so someone who looks for the revision finds no title block and may take the file for incomplete.

## Goal

Say how many sheets with content a drawing has that aren't shown, and say nothing for an ordinary file, whose sheets are empty.

## Choices

- **Where the sheets are.** The sheet that was open when the file was saved has its entities in the ENTITIES section, marked with group 67. Every other sheet has its own in a block, `*Paper_Space0`, `*Paper_Space1` and so on. Both are looked at. LibreDWG writes a DWG's sheets in the same two places.
- **What content is.** Anything that would be seen on the sheet: not what is hidden, on a layer that is off or frozen, an attribute's pattern, or a block with nothing in it. What the viewer can't draw counts, such as a picture or a title block that is another drawing: the sheet has it all the same.
- **Viewports aren't content.** Nearly every file has a Layout1 and a Layout2 that nobody used, each with a viewport for the sheet itself, and a second one from the first time it was opened. A sheet with only viewports shows nothing but the model, which the viewer shows. This gives up telling of a sheet that is a viewport and no title block, for never warning about an empty one. A viewport cut to a shape names the outline it is cut to, a polyline or a circle on the sheet, and that isn't content either.
- **The sheet that is drawn.** When the model is empty the viewer draws the sheet in ENTITIES. It isn't counted then; the others are.
- **Where it is said.** "This drawing also has 3 sheets laid out for printing, which aren't shown here." (`sheetsNote.js`)
  - In the full viewer, as a second line of the toast that says the model is loaded, which then stays up 8 seconds instead of 4. The tools panel starts closed, so the note there is not enough by itself, and a toast of its own would be one more for each of many drawings.
  - In the tools panel's Drawing section, to find it again. And as a row, Sheets, among what isn't shown in Model Statistics (`undrawn.js`).
  - In the light viewer (public links, the viewer opened from Files, embeds), as a note in the corner, like the one for hidden parts, that can be dismissed. It has no panel to look in, and is what a client asked to check a revision sees.
- **A file with nothing but sheets in blocks** still doesn't open, and the error box says that it holds only sheets instead of that no geometry was found.

`src/drawings/sheets.js` counts them, `undrawnOf` lists them as the kind `sheets`, and the count goes with the drawing's account of itself (`userData.tdvDrawing`), so thumbnails, saved notes, view links and fits are as they were.

## Out of scope

- Drawing sheets, and choosing one: it takes viewports (scaled, clipped, turned, with layers frozen in each) and measuring in the model's units through them. Only if people ask for it.
- The sheets' names. The count answers the question that matters, whether there is more in the file.
- The rest of what isn't drawn in the light viewer, which has no list of it.

## Testing

- `readDxf`: a model and two sheets give 2, one from each place; empty sheets, viewports, hidden things, empty blocks and attribute patterns give none; a picture and another drawing's title block count; a drawn sheet doesn't.
- A real DWG (`example_2007.dwg`), with two unused layouts and a viewport on each, reports none.
- The row and the sentence; in the browser the toast with the panel closed, the light viewer's note (also at a phone's width) and the error box.

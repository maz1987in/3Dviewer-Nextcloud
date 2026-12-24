# Sheets of a drawing that aren't shown

## Why

A DWG or DXF has a model, drawn at full size, and sheets (layouts, in paper space) laid out for printing: the title block, the scale, the revision table and the notes are usually there. The viewer draws the model, and paper space only when the model is empty. Nothing says that there are sheets too, so someone who looks for the revision finds no title block and may take the file for incomplete.

## Goal

Say how many sheets with content a drawing has that aren't shown, and say nothing for an ordinary file, whose sheets are empty.

## Choices

- **Where the sheets are.** The sheet that was open when the file was saved has its entities in the ENTITIES section, marked with group 67. Every other sheet has its own in a block, `*Paper_Space0`, `*Paper_Space1` and so on. Both are looked at. LibreDWG writes a DWG's sheets in the same two places.
- **What content is.** Anything that would be seen on the sheet: not what is hidden, on a layer that is off or frozen, an attribute's pattern, or a block with nothing in it. What the viewer can't draw counts, such as a picture or a title block that is another drawing: the sheet has it all the same.
- **Viewports aren't content.** Nearly every file has a Layout1 and a Layout2 that nobody used, each with a viewport for the sheet itself, and a second one from the first time it was opened. A sheet with only viewports shows nothing but the model, which the viewer shows. This gives up telling of a sheet that is a viewport and no title block, for never warning about an empty one.
- **The sheet that is drawn.** When the model is empty the viewer draws the sheet in ENTITIES. It isn't counted then; the others are.
- **Where it is said.** In the tools panel's Drawing section, which is open when a drawing opens: "This drawing also has 3 sheets laid out for printing, which aren't shown here." And as a row, Sheets, among what isn't shown in Model Statistics (`undrawn.js`), which is also there for a DXF that holds a 3D model. No toast: many drawings have sheets, and it would come up each time one is opened.
- **A file with nothing but sheets in blocks** still doesn't open, and the error says why instead of that there is nothing to draw.

`src/drawings/sheets.js` counts them, `undrawnOf` lists them as the kind `sheets`, and the count goes with the drawing's account of itself (`userData.tdvDrawing`), so thumbnails, saved notes, view links and fits are as they were.

## Out of scope

- Drawing sheets, and choosing one: it takes viewports (scaled, clipped, turned, with layers frozen in each) and measuring in the model's units through them. Only if people ask for it.
- The sheets' names. The count answers the question that matters, whether there is more in the file.
- The light viewer, which lists nothing of what isn't drawn.

## Testing

- `readDxf`: a model and two sheets give 2, one from each place; empty sheets, viewports, hidden things, empty blocks and attribute patterns give none; a picture and another drawing's title block count; a drawn sheet doesn't.
- A real DWG (`example_2007.dwg`), with two unused layouts and a viewport on each, reports none.
- The row, the sentence, and both in the browser.

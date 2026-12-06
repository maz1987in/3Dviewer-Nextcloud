# STEP product data in Parts

**Status:** built on autopilot; every decision below is my call, recorded here with no review conversation
**Date:** 2026-12-06

## Why

Choosing a part in Parts shows what the file says about it for IFC, glTF, Rhino, dotbim and
FreeCAD, but nothing for STEP, the format most CAD tools exchange parts in. The part-properties
design left it as a non-goal: the OCCT runtime hands over names and colours only, and "reading
the `PRODUCT` records from the STEP text and matching them to the meshes is its own piece of
work". This is that work.

A STEP file names each product with an id, a name and a description, gives each version of it
a revision, and carries the attributes a CAD user added to a part ("user defined attributes":
a material, a supplier, a drawing number) as property definitions with descriptive or value
items. Someone looking at an assembly wants the bolt's part number, revision and those
attributes, and with the property filter, to find a part by them.

## Behaviour

- Choosing a part of a STEP model shows, when the file has them:
  - **Part number:** the product's id.
  - **Description:** the product's description.
  - **Revision:** the id of the product's version (`PRODUCT_DEFINITION_FORMATION`).
  - A group per property definition of the product, named as the file names it ("user defined
    attributes"), with each descriptive item as "name: text" and each value item as
    "name: value".
- The Parts filter finds a STEP part by any of these, as it does for other formats.
- A part is matched to a product by the name OCCT gives it, which is the product's name, or its
  id when the name is empty. A name two different products share matches neither.
- Opening a STEP file stays as fast as before, apart from reading the product records, which is
  a few percent of what OCCT takes.

## Non-goals

- Measures with units (`MEASURE_REPRESENTATION_ITEM`: a mass, a length): showing the number
  without its unit would mislead, and units in STEP are complex entities of their own. A
  follow-up if asked for. Done in `2026-12-06-step-measures-design.md`.
- Validation properties (volume, surface area, centroid written for checking a translation):
  they describe the export, not the part.
- Materials and classifications (`MATERIAL_DESIGNATION`, product categories), and
  colours or layers beyond what OCCT already applies.
- Parts OCCT names after a shape rather than a product ("SOLID"): they have no product to
  match, so they show what their assembly shows.
- IGES and BREP: neither has product records.
- Keeping the sub-assemblies OCCT flattens: occt-import-js lists an assembly's leaves under its
  top assembly, and the rows stay as it gives them.

## Anti-goals

- A slower open for anyone who never looks at Parts beyond a few percent.
- Wrong data: a part shown with another product's number. An ambiguous name shows nothing.
- A failure to open a file because its product records are unusual: any failure in reading
  them leaves the model as it was before this change.

## Approaches

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | The STEP loader reads the product records from the bytes it already has, while OCCT reads the shapes, and keeps each product's data on the nodes named after it (`setFileProperties`), as the FreeCAD loader does. | One more pass over the file's text when it is opened; no file kept in memory and nothing read later. The panel and the filter need no change beyond describing a `step` kind. |
| B | Read the records when a STEP part is first chosen, opening the file again as IFC does. | No cost at open, but the file must be fetched or kept, and the filter could not find a STEP part by its number until a part had been chosen. |
| C | Patch occt-import-js to pass the XCAF attributes through. | Exact matching, but a fork of a WASM build to maintain. |

## Decisions (my calls)

| Question | Decision |
|---|---|
| Where | `src/loaders/stepProducts.js`: `readStepProducts(text)` returns each product's data by the name OCCT would give it; `attachStepProducts(root, buffer)` decodes the bytes and keeps the data on matching nodes. Called from `loaders/types/step.js` after the group is built, inside a try/catch that logs and goes on. |
| Reading the text | ISO 10303-21's statements, read in one pass that jumps from one `'`, `;` or `/` to the next and passes over each string and comment whole, so that no file, however it is crafted, takes longer than its length to read. Statements that are not instances, the header's among them, are passed over. The file is decoded and read 8 MB at a time; the reader carries its state from piece to piece, so every character is read once, and keeps a statement's text only while it may be a wanted instance, up to 16 MB, so a large file is never one string. The instances it needs are `PRODUCT`, `PRODUCT_DEFINITION_FORMATION` (and `_WITH_SPECIFIED_SOURCE`), `PRODUCT_DEFINITION` (and `_WITH_ASSOCIATED_DOCUMENTS`, whose first parameters are the same), `PRODUCT_DEFINITION_SHAPE`, `SHAPE_DEFINITION_REPRESENTATION`, `PROPERTY_DEFINITION`, `PROPERTY_DEFINITION_REPRESENTATION`, `REPRESENTATION`, `DESCRIPTIVE_REPRESENTATION_ITEM`, `VALUE_REPRESENTATION_ITEM`. Text in a string is never taken for an instance. An instance's parameters are parsed in full: strings with `''`, lists, typed values, references, enumerations, `$` and `*`. |
| Strings | Decoded as Part 21 encodes them: `\X2\…\X0\` and `\X4\…\X0\` (hex UCS-2 and UCS-4), `\X\hh`, `\S\c` (the upper half of ISO 8859-1), `\\`; `\P…\` page switches are dropped. The file is decoded as UTF-8 first, which ASCII files are and AP242 allows. Comments are passed over wherever they are. |
| Which name | OCCT names a product's node after `PRODUCT.name`, or `PRODUCT.id` when the name is empty (seen in CAx-IF's dm1-id-214), trimmed. Every node of a product's name gets its data. Checked with occt-import-js 0.0.23 on a review: a single-solid part's mesh is named after the product whatever the file names the solid, and the solids of a part of several come back unnamed or as OCCT's own "SOLID", so no solid is matched to another product by its name. A rule that held back a mesh inside a part of another product's name was tried and dropped: it caught no case OCCT produced, and lost the components of an assembly whose definition it could not resolve. |
| Which version | A product's revision and attributes are those of its definition that has a shape (`SHAPE_DEFINITION_REPRESENTATION`), the version OCCT draws; of its first definition when none has one. |
| Thumbnails | The thumbnail worker reads no products: it shows none. |
| Property definitions | Those whose `definition` is the product's shown `PRODUCT_DEFINITION`, its `PRODUCT_DEFINITION_SHAPE` or its version; for a product with no definition, any of its versions. Names with "validation property" in them (with spaces or underscores) are skipped. Definitions of the same name are one group. A representation's items that are neither descriptive nor value items are skipped. |
| Values | A value item's typed value is shown as its number (as the other formats show numbers) or its text; `.T.`/`.F.` as Yes/No; anything else is skipped. |
| Caps | As for other formats: 200 properties a part, each value cut at 500 characters (`partPropertiesOf`). |
| An unreadable file | Each instance is parsed on its own, and one it cannot parse is skipped; the rest are read. Anything thrown outside that is caught by the loader, which then keeps no product data. |

## Testing

- `stepProducts`: facts from a product, its revision, the id when the name is empty, an
  ambiguous name matched by neither, attributes through the product definition and through its
  shape, validation properties skipped, same-named definitions merged, encoded strings, an
  instance over several lines, a lookalike inside a string ignored, an instance it cannot parse
  skipped.
- `partProperties`: a `step` node is described with its facts and groups.
- Playwright: a STEP fixture whose product has a number, description, revision and attributes:
  choosing the part shows them, and the filter finds the part by an attribute's value.

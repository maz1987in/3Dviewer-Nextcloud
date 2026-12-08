# Searching property values

**Status:** approach A chosen in discussion; the rest are my calls, marked as such
**Date:** 2026-12-05

## Why

Parts shows what a file says about a chosen part: an IFC element's property sets, a glTF
node's custom properties, a Rhino object's layer and user text, a dotbim element's info and
a FreeCAD feature's parameters. None of it can be searched: the filter matches names only.
Someone with an IFC model cannot list every element whose FireRating is 2HR, or find the
element a BCF issue names by its GlobalId; someone with a Rhino model cannot find the
objects that carry a user text value. The part-properties design left this as a non-goal
("Searching property values").

## Behaviour

- The filter box matches a part's properties as well as its name. A property matches when
  the text typed is in "name: value", in any case: "FireRating" finds every part that has
  that property, "2HR" every part with that value, and "FireRating: 2HR" both at once.
- Parts whose name matches come first, in the tree's order, then parts that match only by a
  property, in the tree's order. Together they are at most the 300 the filter lists now.
- A part found by a property shows that property ("FireRating: 2HR") where a name match
  shows the rows it is inside. A screen reader hears the part's name, the property, then
  where it is.
- The properties searched are those the panel shows for the part when it is chosen:
  - **glTF, Rhino 3DM, dotbim, FreeCAD:** the facts and groups of `partPropertiesOf`.
  - **IFC:** the element's attributes (Description, ObjectType, Tag, PredefinedType), its
    property sets and quantities, those of its type, and its Global ID.
- An IFC model's property sets are read from its file the first time something is typed
  in the filter for that model, then kept until the model goes. While they are read, the
  count says so ("4 matches, searching properties…"), name matches already show, and the
  property matches join them when the reading is done. If they cannot be read, the filter
  goes on matching names, and the count says that properties could not be searched.
- The filter's label for a screen reader becomes "Filter parts by name or property"; the
  empty list says "No part has that name or property."

## Non-goals

- A search syntax: no "name = value", no wildcards, no several words matched separately.
- Searching formats whose properties the panel does not show (STEP, FBX, 3MF, Collada).
- Searching an IFC element's materials or classifications: the panel does not show them.
- Matching on a value as a number ("FireRating > 60").

## Anti-goals

- A slower open, or a slower first look at the list, for anyone who never searches. An IFC
  model's property sets are read only once text is typed.
- A name match pushed out of the list by property matches: names always come first.
- The page freezing while a large IFC model's property sets are read: the reading yields
  to the browser as it goes.

## Approaches

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | The filter box matches property names and values too, name matches first; a part found by a property shows the property. IFC property sets are read on the first search. | No new control; a common word can match many values, which is why names come first. A large IFC pauses once, on the first search. |
| B | A separate "Find by property" form: a property, then a value. | Precise, but one more form in a crowded panel, and the property's exact name must be known. |
| C | An "Include properties" switch beside the filter. | No surprise matches, but one more control that is easy to miss. |

## Decisions (my calls)

| Question | Decision |
|---|---|
| Where the search lives | `utils/partSearch.js`: `searchParts(model, query, propertiesOf, limit)` runs the name search (`model.search`), then walks the tree for property matches. It knows nothing of formats; `propertiesOf(record)` hands it a row's properties. |
| What a property is to the search | `{ name, value, text }`, `text` being "name: value" in lower case, made once per property. |
| Non-IFC properties | `partPropertiesOf(record)`, cached per row as the chosen row's already is, flattened facts first. Worked out for a row the first time a search reaches it. |
| IFC: how the property sets are read | A new `index(expressIDs)` on the reader `ifcProperties.js` opens: one pass over the file's `IfcRelDefinesByProperties` and `IfcRelDefinesByType` relations, each set and each property line read once however many elements share it (exporters often write a set per element and share the lines), and an element's list holding the shared lists, not copies. A relation of nothing the model drew is skipped. Sets and properties are capped as `read` caps them: up to 40 of the element's own sets and 40 of its type's, besides its attributes. It yields to the browser every 12 ms, and stops when the model is closed. |
| IFC: an element drawn with several meshes | Its meshes are rows inside its row, each with its express ID. Only the element's own row is found by the element's properties. |
| What one search looks through | A list shared by many rows (an IFC type's sets) is looked through once a search. |
| IFC: which elements | Every IFC id the model holds (`userData.ifc.expressID`), storeys and buildings included: they can have property sets too. The Global ID comes from `userData.ifc`, with no reading. |
| When the IFC reading starts | The first time the filter holds text for a model that has IFC elements and a file to read. A model replaced meanwhile drops what was read. |
| What the count says | "{count} matches, searching properties…" while reading; "{count} matches, properties could not be searched" after a failure; as now otherwise. |
| Typing on a large model | Once a search of the model has taken longer than a frame (16 ms), every later one waits for a 150 ms pause in typing, until the model goes; the box shows what is typed meanwhile, and the list the last search. Emptying the filter, and a new model's first search, never wait. |
| A test's own reading | `usePartsTree({ indexIfcProperties })`, beside `readIfcProperties`. |

## Testing

- `partSearch`: name matches first, then property matches in tree order; a row matched by
  name is not listed again; the limit counts both and sets `truncated`; "name: value",
  name alone and value alone each match; case is ignored; rows with no properties are
  skipped.
- `ifcProperties.index` on a small IFC file: an instance set, a type's set and an attribute
  reach the element; a set shared by two elements is one list; a closed reader returns an
  empty index.
- `usePartsTree`: a non-IFC model finds a part by a property value and shows it; an IFC
  model asks for the index once, on the first search, says it is searching meanwhile, and
  lists the property match when it is done; a failed index says so and names still match;
  a model replaced during the reading ignores it.
- Playwright: a glTF with custom properties: typing a value lists the part with the
  property shown, and choosing it shows the property in the panel.

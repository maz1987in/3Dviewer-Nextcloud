# Part properties beyond IFC

**Status:** built without a design discussion; decisions recorded here
**Date:** 2026-12-05

## Why

Choosing a part in Parts shows what an IFC file says about the element: its type, storey
and property sets. Every other format shows only the part's name and where it is, even when
the file says more. Blender writes an object's custom properties into a glTF's `extras`,
Rhino keeps a layer and "user text" on every object, a .bim file has an `info` dictionary per
element, and a FreeCAD document stores every feature's parameters (a box's length, a pad's
depth) and the properties a user adds. The Parts design listed this as a follow-up
("Properties for other formats").

FreeCAD parts also had poor names: a body was called after the file its shape is stored in
("PartShape3", "Pocket.Shape"), not the name the user gave it in FreeCAD.

## Behaviour

- Choosing a part of a glTF/GLB, Rhino 3DM, dotbim or FreeCAD model shows what the file
  holds about it under its name, in the same layout as an IFC element: a few facts, then
  groups of properties that fold open, the first one open.
  - **glTF/GLB:** the node's `extras` as "Custom properties", and its mesh's `extras` as
    "Mesh custom properties". A value that is itself an object becomes a group of its own,
    named by its key.
  - **Rhino 3DM:** the object's type and layer (its full path, "Building::Level 1::Walls"),
    then "User text" (the object's) and "Geometry user text" (its geometry's).
  - **dotbim:** the element's type and GUID, then its `info` as "Info".
  - **FreeCAD:** the object's type ("Part::Box") and description, then its properties
    ("Length 40 mm", "Placement 10, 0, 5 mm, turned 90° about 0, 0, 1"), then each group of
    properties the user added, under the group's name.
- FreeCAD parts are named as in FreeCAD: by the object's label. A PartDesign body's solid is
  named after the body, not after its last feature.
- A part whose file says nothing about it shows what it showed before, with no "no
  properties" line: for most meshes there is nothing to say.

## Non-goals

- STEP, IGES and BREP product data. The OCCT runtime hands over names and colours only.
  (STEP's is done in `2026-12-06-step-product-data-design.md`, read from the file's text;
  IGES and BREP have no product records.)
  Reading the `PRODUCT` records from the STEP text and matching them to the meshes is its
  own piece of work.
- FBX user properties, 3MF per-object metadata and Collada `<extra>`: three.js's loaders
  drop them, and each would need its loader patched.
- File-wide data: a glTF scene's `extras`, a Rhino document's user text, a .bim file's
  `info`, a 3MF's title and designer. They describe the file, not a part.
- Searching property values. Done in `2026-12-05-search-property-values-design.md`: the
  filter matches properties as well as names.
- FreeCAD's tree of `App::Part` containers as rows. The rows stay one per drawn body.
- Editing anything.

## Anti-goals

- A slower load for anyone who never opens Parts. What the loaders keep must cost close to
  nothing: a reference to what the glTF parser already made, and for FreeCAD a short list of
  values per drawn body from the `Document.xml` the loader already parses.
- Data the app made up appearing in an exported file. Nothing is added to `userData`, which
  the GLB export writes as `extras`.
- Anything from a file rendered as markup. Every value is text.

## Decisions

| Question | Decision |
|---|---|
| Where the loaders put it | `utils/fileProperties.js`: a `WeakMap` from a node to what its file says about it. glTF and FreeCAD record into it. Not `userData`: the GLB export writes `userData` into the file it makes, and a re-opened export would show the app's bookkeeping as custom properties. 3DM and dotbim are read from the `userData` their loaders already fill (`attributes`, `dotbim`). |
| glTF: which keys are extras | GLTFLoader copies `extras` into `userData` beside its own keys, so they cannot be told apart afterwards. The loader looks up each object's node in `parser.associations` and records the node's `extras` and its mesh's `extras` from the parsed JSON, by reference. A mesh's `targetNames` (the morph target names convention) is left out. |
| Which part's properties a row shows | The innermost node of the row's chain that has any, as for IFC (`ifcElementOf`). A mesh row inside a FreeCAD body does not show the body's. |
| When it is formatted | When a part is chosen, in `utils/partProperties.js`, which is in the Parts chunk. The loaders store raw values (numbers, booleans, strings, a placement as numbers), because the thumbnail worker runs the same loaders and has no translations. Formatted once per chosen row and kept until the model changes. |
| Values | A whole number as it is (it may be an ID or a part number), any other number to six significant figures (as IFC values), a boolean as Yes or No, a list of plain values joined with commas, anything deeper as compact JSON. A value is cut at 500 characters and a part shows at most 200 properties, as for IFC. Empty values and `null` are left out. |
| FreeCAD: which object a body is | The object whose shape property names the body's file. When that file is the `Shape` of a PartDesign body's `Tip`, the body: that is what a FreeCAD user sees and named. The tip's other shapes (the tool it cut with) stay the feature's. A body drawn in Tip mode is the body already. |
| FreeCAD: which properties | Those a user sees in FreeCAD's property view: not hidden (status bit 3, type bit 26, or `hide="1"` on an added property), and not `Label` (the name), `Label2` (shown as Description), `Visibility`, `ExpressionEngine`, `Proxy`, a shape (`Shape`, `AddSubShape`, `SuppressedShape`), `Group` or `Origin`. Of the values, `String`, `Float`, `Integer`, `Bool`, `Uuid`, `StringList`, `PropertyPlacement`, `PropertyVector`, a `Link` (shown as the linked object's label) and an enumeration that saves its own names (`CustomEnumList`). Others are left out: a link list or a built-in enumeration's number says nothing readable. |
| FreeCAD: units | Lengths and distances in mm, areas in mm², volumes in mm³, angles in degrees and percentages with %, which is how FreeCAD stores them. A placement's angle is stored in radians and shown in degrees. Plain floats and integers are shown as they are; any other quantity (a pressure, a mass, a speed) is left out, since its internal unit would make a bare number mislead. |
| FreeCAD: groups | The object's own properties under "Properties", in the file's order; properties a user added (those with a `group` attribute) under their group's name. |
| FreeCAD: when it is read | At load, from the `Document.xml` the loader already parses to work out what is visible, now parsed once for both. The document is indexed once and only the drawn bodies are described. If `Document.xml` names no object for a file, or cannot be described, the body keeps the file's name and has no properties, as before, and the model still loads. |
| Rhino 3DM | Type is `userData.objectType` ("Mesh", "Brep", "Extrusion"). Layer is the full path of `layers[layerIndex]` from the file's root (`objectType: 'File3dm'`). An object's hyperlink (`url`) is a fact, as text. User text is `attributes.userStrings`, a list of key and value pairs. |
| In the panel | The facts sit with Type and Storey; the groups use the IFC groups' markup (`details`, first open). The panel's code is in its own chunk already, so the app chunk does not grow. |

## Testing

- FreeCAD loader: labels name the bodies, a body's tip is named after the body, each kind
  of value is read, hidden properties and shapes are left out, added properties are grouped,
  and the thumbnail worker's XML parser reads the same.
- glTF loader: node and mesh extras are recorded for the right objects, and nothing is
  recorded for a file without extras.
- `partProperties`: each format, nested values, units, cut-offs and empty values.
- `usePartsTree`: a chosen glTF part has its properties; a plain one has none; an IFC
  element is unchanged.
- The Parts Playwright spec: a glTF with extras shows them when a part is chosen.

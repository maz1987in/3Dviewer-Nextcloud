# IFC classifications in Parts — design

Date: 2026-12-07. Status: decided (autopilot; every call below is the builder's own).

## Why

BIM models are classified: a wall is "Ss_25_10_30 Wall systems" in Uniclass 2015, "B2010
Exterior Walls" in Uniformat, "21-02 10 10" in OmniClass. Costing, specifications and
COBie hand-overs work by these codes, and a reviewer checks them element by element.
Revit, ArchiCAD and other tools write them as `IfcRelAssociatesClassification`. Parts shows
an element's attributes, property sets, quantities and material, but not its
classification. So a reader cannot see a wall's code, or find every element under a code.

## Goals

- Choosing an IFC element shows a **Classification** set after Material, with a row per
  reference:
  - the row is named after the classification system it belongs to ("Uniclass 2015");
  - its value is the code and the title: "Ss_25_10_30 – Wall systems".
- An element shows its type's references in the systems it has none of its own in, as a
  second set marked as from the type. A code of the element's own stands for its type's
  in that system, but systems do not replace each other: a wall with its own Uniclass code
  still shows its type's OmniClass code.
- The filter finds elements by them: typing "Ss_25_10" or "wall systems" lists the
  elements under that code.

## Non-goals

- The classification hierarchy as a tree: a reference under a parent reference shows its
  own code, not the parent's.
- Links to a reference's `Location`: it is not shown.
- `IfcExternalReferenceRelationship`, documents (`IfcRelAssociatesDocument`) and libraries.
- A system's edition and date.

## Anti-goals

- A slower first click: the element's own relations are read through its inverse
  attributes, as for its material, never by going through the file.
- A wrong system name: a reference whose chain does not end in an `IfcClassification` is
  named "Classification", not guessed.

## Decisions

- Read by fields, not by class, as materials are:
  - a reference's code is its `Identification` (IFC4) or `ItemReference` (IFC2X3), and its
    title is its `Name`;
  - its system is found by following `ReferencedSource` up the chain, at most 8 steps,
    to a line with no `ReferencedSource` and with `Source` or `Edition`
    (an `IfcClassification`); its `Name` names the row;
  - an IFC2X3 `IfcClassificationNotation` gives one row named "Classification", whose value
    is its facets' `NotationValue`s, joined by spaces.
- The value is the code and the title joined by " – ". A reference with only one of them,
  or whose title repeats its code, shows that one, and a reference with neither shows
  nothing.
- The rows of one element are its relations' references, in the file's order, with
  repeats dropped, at most 20.
- **Read on click:** each inverse attribute is asked once. Each costs web-ifc a pass over
  that kind of relation:
  - the element's `HasAssociations` give both its material and its references;
  - its type is looked for in `IsDefinedBy` only when `IsTypedBy` names none;
  - in a file with no `IfcRelAssociatesClassification`, the type is not asked about
    classifications.

  A click on 50,000 walls stays at about 11 ms.
- **Index:** materials keep each object's first relation only, as before; one pass over
  `IFCRELASSOCIATESCLASSIFICATION`, in the slices that give the
  browser a turn, as the material relations are read. It keeps each object's references
  in order.
- Lines are read once each, as material lines are.

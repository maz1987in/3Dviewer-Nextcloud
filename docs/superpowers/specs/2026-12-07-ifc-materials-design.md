# IFC materials in Parts — design

Date: 2026-12-07. Status: decided (autopilot; every call below is the builder's own).

## Why

Choosing an IFC element in Parts shows its attributes and property sets, but not what it is
made of. IFC keeps that apart from the property sets, in `IfcRelAssociatesMaterial`, and
nearly every exporter writes it: a wall's layers, a slab's concrete, a beam's steel and
section. It is one of the first things someone checking a BIM model looks for, and the
filter could not find "concrete".

## Goals

- A **Material** group in a chosen element's properties, after Attributes and before the
  property sets:
  - one material: `Material: Concrete C30/37`;
  - a list: `Material: Oak, Brick`;
  - a layer set (or its use): a row per layer, in the file's order, named by the layer or
    `Layer n`, valued `material, thickness unit` (`Plaster, 12.5 mm`); a layer of no
    material (an air gap) shows its thickness alone;
  - a profile set (or its use): a row per profile, named by it or `Profile n`, valued
    `material, section` (`Steel S355, HEA200`);
  - a constituent set: a row per constituent, named by it, its category, or
    `Constituent n`, valued by its material.
- An element with no material of its own shows its type's, marked as from the type, as a
  type's property sets are.
- The filter finds an element by its material rows.

## Non-goals

- Material properties (`IfcMaterialProperties`: density, strength) and colours.
- Layer offsets, direction, ventilation and priority.
- A material's category or description beside its name.
- Thickness converted to another unit: it is shown in the file's own length unit.

## Decisions

- Rows are read by the fields of what a relation names, not by its class: the lines are
  read without recursion, and a set's use is followed to its set at most two steps.
- The file's length unit comes from `IfcUnitAssignment`: an SI length unit with its prefix
  (`mm`, `cm`, `dm`, `m`, `km`) or a converted foot, inch, yard or mile; otherwise none.
- The relations are read once per file into an element → material map and an element →
  type map, sliced for the filter as its other reading is. Each material's rows and each
  material line are read once, however many elements share them. At most 50 rows.

# IFC systems, zones and groups in Parts — design

Date: 2026-12-07. Status: decided (autopilot; every call below is the builder's own).

## Why

MEP models put each duct, pipe and fitting in a system: "Supply Air 1", "Domestic Cold
Water". Architects put spaces in zones: a fire zone, a heating zone, a tenancy. A
coordinator checks an element's system, and asks for "everything on Supply Air 1". IFC
writes these as `IfcRelAssignsToGroup`, from a group (`IfcSystem`, `IfcDistributionSystem`,
`IfcBuildingSystem`, `IfcZone`, `IfcGroup`…) to its members. Parts shows an element's
attributes, material, classification and property sets, but not the groups it belongs to.

## Goals

- Choosing an IFC element shows a **Groups** set, after Classification, with a row per
  group it is assigned to:
  - the row is named by the group's kind: "System", "Zone", "Circuit", "Asset" or "Group";
  - its value is the group's name, with its long name where it has a different one:
    "Supply Air 1 (SA)".
- The filter finds elements by them: typing "Supply Air 1" lists every element of that
  system.

## Non-goals

- Groups of groups: a system inside a system, or a zone of zones. The rows show the
  groups the element is assigned to directly.
- Showing a group's members, or choosing them all at once from a row.
- A type's groups: groups are of occurrences.
- A system's predefined type ("VENTILATION") and a factor (`IfcRelAssignsToGroupByFactor`).
- Systems assigned to the buildings they serve (`IfcRelServicesBuildings`).

## Anti-goals

- A slower click: the element's own assignments are read through its inverse attribute
  `HasAssignments`, never by going through the file. Its type is not asked.

## Decisions

- Read only `HasAssignments` relations that name a `RelatingGroup`. Other assignments
  (to a process, a resource, a control, an actor) name none, so they give nothing.
- The kind comes from the group's class, by web-ifc's name for its type code:
  - IFCSYSTEM, IFCDISTRIBUTIONSYSTEM and IFCBUILDINGSYSTEM are "System";
  - IFCDISTRIBUTIONCIRCUIT is "Circuit";
  - IFCZONE is "Zone";
  - IFCASSET is "Asset";
  - any other group is "Group".
- The value is the group's `Name`, with `LongName` after it in parentheses when it has one
  that differs. A group with no name shows its long name. A group with neither shows
  nothing.
- **Order and limits:** the rows are sorted by kind (systems, circuits, zones, assets,
  then groups) and within a kind keep web-ifc's order. A group named twice is listed
  once, and at most 20 rows are listed.
- **The index:** one pass over IFCRELASSIGNSTOGROUP and IFCRELASSIGNSTOGROUPBYFACTOR, in
  the slices that give the browser a turn, as the association relations are read. It
  keeps each object's groups. In a file with neither, the panel does not ask the element
  for its assignments.
- Measured with real web-ifc on 50,000 ducts in 50 systems: a click takes about 0.5 ms
  more, and the filter's first reading about 80 ms more, in its slices.

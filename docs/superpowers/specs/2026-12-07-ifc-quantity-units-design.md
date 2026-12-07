# IFC property and quantity units — design

Date: 2026-12-07. Status: decided (autopilot; every call below is the builder's own).

## Why

Parts shows an IFC element's property sets and quantities as bare numbers: "Width: 200",
"NetVolume: 2.4". The unit is in the file, assigned once for the project by kind, but was
not read, so a quantity in millimetres could not be told from one in metres, nor an area
from a volume. Reading the file's units for a layer's thickness (`2026-12-07-ifc-materials-design.md`)
made the rest cheap.

## Goals

- Each measured value in Parts with its unit: "Width: 200 mm", "NetArea: 12 m²",
  "NetVolume: 2.4 m³", "GrossWeight: 500 kg", "Slope: 15°", "Temperature: 20 °C".
- A property's or quantity's own `Unit` over the file's.
- Counts, ratios, labels, booleans, enumerations and lists without one.
- The filter searching the values with their units.

## Non-goals

- Converting a value into another unit.
- Derived units (W/(m²·K), kg/m³): no symbol is composed; the value shows alone.
- Monetary units.

## Decisions

- A value's kind comes from the measure type web-ifc keeps on it (`name`), stripped of
  `IFC`, `POSITIVE` or `NONNEGATIVE`, and `MEASURE`: `IFCPOSITIVELENGTHMEASURE` → `LENGTHUNIT`.
- The file's units are read once into a map by `UnitType`: the project's assignment; the
  other assignments only when the project gives none. An IFC4 project library's units are
  not the project's, and a wrong unit is worse than none.
- Only a number takes a unit: a boolean or a label with its own `Unit` stays bare. An
  `IfcContextDependentUnit` has no symbol, whatever it is named.
- Symbols: an SI unit's own with its prefix's; a converted unit's by its name, lowercased,
  underscores read as spaces, from a table of common imperial units and the degree; none
  otherwise.
- A space between a value and its symbol, but none before a degree of angle.
- A range takes its unit once, after its upper bound; a range with one bound is written
  "≥ 1 ft" or "≤ 10 ft".

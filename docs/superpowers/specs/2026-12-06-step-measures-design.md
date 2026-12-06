# STEP measures with units in Parts

**Status:** built on autopilot; every decision below is my call, recorded here with no review conversation
**Date:** 2026-12-06

## Why

A chosen STEP part shows its product's number, description, revision and attributes
(`2026-12-06-step-product-data-design.md`). That design left measures out: "Measures with
units (`MEASURE_REPRESENTATION_ITEM`: a mass, a length): showing the number without its unit
would mislead, and units in STEP are complex entities of their own. A follow-up if asked
for." CAD tools write a part's mass, a length or a density this way. CAx-IF's recommended
practice for user defined attributes puts them next to the descriptive and value items, so a
part's "Weight" is the one attribute the panel leaves out. This is that follow-up.

## Behaviour

- An attribute written as a measure shows its number and its unit: "Mass: 2.5 kg",
  "Length: 120 mm", "Angle: 30°", "Density: 7850 kg/m³". The filter finds it by that text.
- Units are shown by their symbol:
  - SI units with their prefix: mm, kg, kPa, °C.
  - Units converted from another, by the name the file gives them: inch → in, foot → ft,
    pound → lb, degree → °. A name that has no symbol here is shown as written.
  - Units derived from others, as their elements with powers: m², mm³, kg/m³, m/s².
- A measure whose unit cannot be read is still left out, as now: a number alone would mislead.

## Non-goals

- Converting a measure into the model's display unit, or into another system: the value is
  shown as the file writes it.
- Validation properties (a volume or a centroid written for checking a translation): still
  skipped by their name.
- Measures outside a product's property definitions, such as PMI tolerances.

## Anti-goals

- A number shown with the wrong unit, or with none.
- A slower open: only unit instances and measure items are parsed beyond what is read now, and
  the B-spline complex instances that make up most of a file are still passed over unparsed.

## Approaches

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | The statement reader also keeps complex instances whose first part names a unit or a measure item. They are parsed into their parts, and the unit's symbol is worked out when a measure item is read. | One reader, one pass, as now. A complex instance is chosen by its first part, which Part 21 lists in alphabetical order, so `(LENGTH_UNIT() NAMED_UNIT(*) SI_UNIT(.MILLI.,.METRE.))` is kept and `(BOUNDED_CURVE() B_SPLINE_CURVE(…) …)` is not. |
| B | Keep every complex instance. | Simpler to choose, but complex instances hold most of a file's B-spline geometry: parsing them all would cost far more than the products do. |
| C | Use the file's global length unit for every measure. | Wrong for a mass or an angle, which is the anti-goal. |

## Decisions (my calls)

| Question | Decision |
|---|---|
| Which complex instances | Those whose first part's name ends in `_UNIT` (which covers `CONVERSION_BASED_UNIT`, `LENGTH_UNIT`, `NAMED_UNIT`, `DERIVED_UNIT` and `LENGTH_MEASURE_WITH_UNIT`), or is `MEASURE_REPRESENTATION_ITEM`. Its head is read as the first part's name, which the reader's 4 KB head limit already covers. |
| Simple instances added | `MEASURE_REPRESENTATION_ITEM`, `SI_UNIT`, `CONVERSION_BASED_UNIT`, `CONTEXT_DEPENDENT_UNIT`, `DERIVED_UNIT`, `DERIVED_UNIT_ELEMENT`. A simple named unit carries its dimensions first; that parameter is dropped, so it reads as the complex part does. |
| A measure item | Name, value and unit: from its own parameters when simple, and from `REPRESENTATION_ITEM` (name) and `MEASURE_WITH_UNIT` (value, unit) when complex. A value that is not a finite number, such as a descriptive measure, is left out. |
| The unit of a complex instance | Its `SI_UNIT` part, or else its `CONVERSION_BASED_UNIT`, then `CONTEXT_DEPENDENT_UNIT`, then `DERIVED_UNIT`. |
| SI symbols | Prefixes E P T G M k h da d c m µ n p f a; names m g s A K mol cd rad sr Hz N Pa J W C V F Ω S Wb T H °C lm lx Bq Gy Sv. An unknown name makes the unit unreadable. |
| Conversion-based names | Matched without regard to case: INCH in, FOOT ft, YARD yd, MILE mi, POUND lb, OUNCE oz, DEGREE °. Any other is shown trimmed, as written; an empty one is unreadable. |
| Derived units | Each element is its unit's symbol with its exponent as a superscript when it is a whole number other than 1, and `^x` otherwise. Positive powers are joined with `·`, and negative ones follow a `/` without their sign (kg/m³). Only negative powers: m⁻¹. An element whose symbol has a space, `/`, `·`, `^` or a power of its own is put in brackets before it is raised or combined: (m²)², (US gallon)/s (found in review). An exponent too large to write out in digits is written `^1e+21`. An element whose unit cannot be read makes the whole unit unreadable, and so does a unit nested more than 4 deep, which also ends a loop of references. |
| A crafted file | A derived unit of more than 16 elements, or a symbol longer than 64 characters, is unreadable. A unit's symbol is worked out once for each depth it is met at, so units that refer to each other many times over cost no more than their number, however many measures use them (found in a security review: 16 elements four deep is 65,536 lookups a measure, and a symbol that grows sixteenfold a level). |
| Kept value | `{number, unit}` in the property's `value`. `partProperties` writes it as the number (six significant figures, as other numbers) and the unit, joined by a space, except that `°`, `′` and `″` are written without one. |

## Testing

- Unit (`stepProducts.test.js`):
  - a simple measure item with a complex SI unit (mm, kg with prefixes);
  - a conversion-based unit (inch, degree, a name as written);
  - a derived unit (kg/m³, m², s⁻¹);
  - a simple SI unit;
  - a complex measure item;
  - a unit that cannot be read leaves the measure out;
  - a loop of derived units ends;
  - a unit of 17 elements, or with a long symbol, is left out, and 2,000 measures of units
    that refer to each other many times over are read in under a second;
  - a complex B-spline instance is not parsed.
- Unit (`partProperties.test.js`): `{number, unit}` is written "2.5 kg" and "30°".
- Browser: the cube fixture gains a mass, which the panel shows as "0.00785 kg", and the
  filter finds it by that text.

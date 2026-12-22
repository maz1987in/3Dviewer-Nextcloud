# MTL colours with a channel of 0

## Why

An OBJ's materials come from its MTL file. The app read each colour channel as `parseFloat(x) || 1.0`, so a channel of 0 became 1. A black part (`Kd 0 0 0`) was drawn white, and pure red (`Kd 0.8 0 0`) pale pink (0.8, 1, 1). This happened in the viewer and in thumbnails. It was found while measuring the browser's OBJ thumbnails for server-drawn OBJ+MTL thumbnails, which have to match the browser.

## What runs today

`ObjLoader.loadMtlMaterialsFromDependencies` tries three's `MTLLoader` first. But `MTLLoader.parse()` creates its materials only when `create()` is called, so `materials.materials` is always empty right after it. The loader takes that as a failure and always uses `parseMtlManually`. So the app's own parser is what has always drawn every OBJ's materials.

## Approaches

- **Fix the app's parser (chosen).** Read each channel as the number written. Use the default only when no number is there. A single value is a grey, as the MTL format defines.
- **Make the native MTLLoader path run** (test `materialsInfo` instead of `materials`). This would change every OBJ's look at once: materials one-sided, colours converted from sRGB, emissive honoured. That is a separate decision, not a bug fix.

## Details

- **Channels:** as the format has it, green and blue that are not given are the red, so `Kd 0.5` and `Kd 0.5 # grey` are a grey. A line with no number is the default: 1 for `Kd`, 0 for `Ks`. `Ns` is unchanged.
- **Decimal commas:** some exporters write numbers in a locale that uses them (`Kd 0,8 0,8 0,8`). They are read as points. With the fix but without this, such a colour would turn from white to black.
- **The viewer's placeholder:** while textures load, the viewer draws a black material grey. This now applies only while a colour texture (`map_Kd`) loads. A black material with only a bump or specular map used to be white (each 0 read as 1); without this it would be grey, and it stays black, as in its thumbnail.
- **Thumbnails already made** are kept until their file changes, so they keep the old colours until then.
- **A textured material:** its colour is set to white so the texture shows at full brightness, unless the colour is near black, which the code takes as meant. A `Kd` of exactly 0 0 0 beside a `map_Kd` used to be read as white. Some exporters write it so. It still shows its texture as it is, so textured models don't turn black.

## Testing

- `tests/unit/loaders/objMtlColours.test.js`: red, black, blue, a single grey, a word that is no number, specular channels, and a textured 0 0 0.
- A worker thumbnail of a cube with `Kd 0.8 0 0` measured (159, 0, 0) at its front, instead of (159, 176, 176).

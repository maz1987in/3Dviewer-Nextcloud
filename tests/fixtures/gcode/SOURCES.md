# G-code fixtures

`mini-cube.gcode` and `mini-cube.bgcode` are the same small cube sliced by PrusaSlicer 2.8.1
for an MK4S, as plain and as binary G-code. They are `mini_cube_ps2.8.1.gcode` and
`mini_cube_ps2.8.1.bgcode` from the tests of Prusa's
[libbgcode](https://github.com/prusa3d/libbgcode/tree/main/tests/data), AGPL-3.0 like this app.

The G-code is relative-extrusion (`M83`) and holds one arc (`G2`). The binary file's G-code is
compressed with Heatshrink and encoded with MeatPack, and its two thumbnails are QOI.

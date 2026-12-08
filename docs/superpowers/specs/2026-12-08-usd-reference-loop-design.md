# A USD stage whose references loop

## Intent

A loose USD stage, or a USDZ, whose layers reference each other in a loop (A references B,
B references A, or a layer references itself) failed to open with "Maximum call stack size
exceeded". three's `USDComposer._resolveReference` composes the referenced layer whole with a
new composer, which resolves the same reference again, without end. OpenUSD reports such an
arc as a composition error, drops it and composes the rest. The viewer should do the same.

The companions are already gathered with a visited set (`gatherUsdCompanions`), so only the
composition loops.

## Goals and non-goals

- A looping stage opens, every layer drawn where the stage puts it, the arc that leads back
  left out.
- A layer referenced twice side by side, which is no loop, is still drawn twice.
- A layer referencing one of its own prims by path (`@./a.usda@</Proto>`), valid USD, draws
  that prim.
- Not a goal: OpenUSD's exact composition (three composes a whole layer and then picks a root
  prim from it; that is unchanged).

## Approaches

1. **Guard by layer and prim in the existing patches (chosen).** `types/usdz.js` already
   wraps `USDComposer.compose`. A module-level list holds the (layer, prim) pairs a parse is
   composing; the wrapped `_resolveReference` returns `null` for a pair already on it and
   logs a warning. A parse is synchronous, so one list is enough, as for `textureDecodes`.
2. **Guard by layer only.** Simpler, but a layer referencing one of its own prims, which
   OpenUSD composes, would draw nothing for it.
3. **A depth limit.** Stops the crash but composes the loop many times over: duplicated
   geometry, and work exponential in the number of layers.

## Decisions

- Layers are compared by the parsed-data object, which three keeps in `assets` and hands to
  the root's composer as the same object.
- The stage's own layer goes on the list with prim `''`, pushed by the outermost `compose`;
  the list is emptied when that call returns or throws.
- A dropped arc is logged (`logger.warn`), not shown to the user: the model opens, and the
  part left out is one OpenUSD leaves out too.

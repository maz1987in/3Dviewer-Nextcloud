# VR: say why it did not start, and leave one render loop when it ends

## Why

Two things go wrong for someone with a headset.

1. **A VR start that fails says nothing.** If the browser refuses the session (the person said no, or the site may not use the headset), or the renderer cannot take it, `useWebXR` stores the browser's English message in `error`, which nothing shows. The button does nothing visible. View in AR already tells the person in words (`src/ar/flow.js`).
2. **Ending VR leaves extra render loops running, and their number keeps growing.** `toggleVR` gives three.js the viewer's `animate` with `renderer.setAnimationLoop`. When the session ends, three.js keeps calling it, now on the page's own frames (`WebGLRenderer` `onXRSessionEnd` → `animation.start()`). Outside XR, `animate` schedules itself with `requestAnimationFrame`, so every frame three.js starts a new chain of `animate` calls that never stops. The button's exit also calls `animate()` itself. After a minute out of VR, thousands of calls run each frame, and they keep running after the viewer closes, because it cancels only the last frame id. This happens however the session ends: from the button or from the headset's own menu.

## Goals

- A failed VR start shows a toast, in the viewer's language, that says what to check.
- Once a session ends, however it ends, the renderer's loop is cleared and the page's own loop runs once, unless the viewer is gone.
- A session the browser started but the renderer could not take is ended, not left running in the headset.
- While in VR only the headset's frames are drawn: the loop is set before the session is taken, and draws only while presenting, so three.js's own `sessionstart` handler stops its page loop.
- A second click while the headset starts joins that start, with no message.
- A session that ends while three.js is still taking it leaves the page drawing: three.js sets `isPresenting` after its wait even then, so it is set back.
- The Enter VR / Exit VR button follows the session however it ends (a `vrStateChanged` event, as View in AR has `ar-state-changed`).
- A start that completes after the viewer closed is ended.

## Non-goals

- The slicer's stored error text. The slicer dialog shows its own translated warning when a slicer does not open; the stored text is only tested for being set.
- Any change to View in AR.

## Approaches

1. **Chosen: the composable owns the hand-over.** `useWebXR({ notify })`; `enterVR(renderer, { frame, onEnd })` sets the renderer's loop, listens once for the renderer's `sessionend`, clears the loop there and calls `onEnd`. The viewer passes `animate` and an `onEnd` that restarts its loop unless unmounted. It is tested without the 6,000-line viewer.
2. Fix it in `ThreeViewer.toggleVR` alone. Fewer moved lines, but the behaviour can only be tested by reading the source.
3. Make `animate` never schedule itself when three.js calls it. That needs `animate` to know who called it, and it leaves three.js's loop running on the page.

The renderer's `sessionend` event is used, not the `XRSession`'s `end`: three.js sends it after it has set `isPresenting` to false and after its own handler has restarted its loop, so clearing the loop there stops that loop for good.

## Messages

- Refused by the browser (`NotAllowedError`, `SecurityError` from `requestSession`): "VR could not start. Check that this site may use the headset, then try again."
- Anything else, including `NotSupportedError` (no headset to start), a renderer that cannot take the session, and a session that ends while it is being taken: "VR could not start. Check that the headset is connected, then try again."
- No WebXR in the browser: "This browser can't show VR."

Each is shown as an error toast with the title "Enter VR", the button's own label.

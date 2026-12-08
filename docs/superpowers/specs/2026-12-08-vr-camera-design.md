# VR: the view after VR is the one before it

## Why

three.js copies the headset's pose onto the viewer's camera on every frame in VR (`WebXRManager.updateUserCamera`: position, rotation, scale and projection). When the session ends, it puts back only a perspective camera's fov and zoom. So the desktop view starts from where the headset was, in metres from the floor. On a model in millimetres (most CAD and 3D-print files) that is a point a metre or two from the origin, often inside the model. An orthographic camera also keeps the headset's projection. The person has to reset the view. View in AR already puts the camera back (`src/ar/session.js`).

Found by the review of #385; it predates that change.

## Goals

- After a session ends, however it ends, the camera has the position, rotation, scale, fov and zoom it had before VR, and a projection made from them, before the viewer draws its first frame after VR.
- The same for an orthographic camera.

## Non-goals

- Where the model sits in VR: unchanged.

## Approach

`enterVR` takes the camera the viewer draws with (`camera.camera.value`). The pose is kept after the browser grants the session and put back on the renderer's `sessionend`, and on a session that ends while three.js takes it, before `onEnd`.

**The budget.** The fix put the App chunk 88 B over its 125,000 B gzip budget. The code that starts and leaves a session, now including the camera, moves to `src/xr/vrSession.js`, a chunk of its own, as View in AR's session is. `useWebXR` imports it once `checkSupport` finds VR, so it is loaded before the click: WebXR needs the click's transient activation, which a slow import after the click could outlast. Browsers without VR never load it. The App chunk ends smaller than before the fix.

The alternative, raising the budget, keeps 1.7 KB in the chunk every visitor loads for a feature only headset owners use.

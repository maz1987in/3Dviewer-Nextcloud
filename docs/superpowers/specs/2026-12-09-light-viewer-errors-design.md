# The light viewer says why a model did not open

## Why

The light viewer (`ViewerComponent`) is what opens a model in the Files app, on a public link, and in an embed. When the model does not open:

- **In Files**, it emits `error` to Nextcloud's Viewer. That sets `failed` and replaces the viewer with its own "Error loading {name}", discarding the error.
- **On a public link or in an embed**, nothing listens. The page stays an empty grey canvas with the screenshot, stats and link buttons.

The typed, translated messages added for the full viewer (`utils/error-handler.js`) reach neither.

## What

- **The message.** When the model does not open, the light viewer shows it in its own area, as the full viewer's error box does: the headline, the details unless they repeat the headline, and the suggestions (`createErrorState`). It is in an element with `role="alert"`.
- **Nextcloud's Viewer.** The light viewer no longer emits `error` for a model that did not open. It emits `update:loaded`, so the Viewer stops its spinner and keeps the light viewer, with its message. Swiping to the next file works as before.
- **What else shows.** The model actions (screenshot, stats, link, open in the 3D Viewer, AR) and the texture warning are not shown, since there is no model.
- **When it clears.** A new file clears the message.

## Unchanged

- A cancelled load still says nothing.
- A failure to start the viewer itself (no canvas, no WebGL) is still emitted as `error`.
- The full viewer is unchanged.

## Approaches

| | Approach | Assessment |
|---|---|---|
| A | Show the message in the light viewer, and do not emit `error` for a model that did not open. | **Chosen.** One place, with the suggestions, on every host. |
| B | Keep emitting `error`, and also toast the reason. | Files would show two messages, one of them generic. A public page would show only a toast, which disappears. |
| C | Pass the message to Nextcloud's Viewer. | Its `Error` component takes only the file name. |

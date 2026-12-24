# A Send to Slicer the dialog was closed on ends quietly

## Intent

`SlicerModal`'s send exports the model, uploads it for a temporary link, starts the slicer
through its URL scheme, waits about two seconds to tell whether the slicer took the focus,
and then reports: `success`, which `App` answers by closing the dialog, or a fallback
download. The dialog can be closed at any point and opened again. The first send went on
regardless, so its `success` closed the dialog opened since, and its other steps changed
what that dialog showed (`exporting`, messages, errors). Send to Slicer's own test in
`parts-list.spec.ts` closes the dialog half way and sends again, and failed this way
whenever the slicer path ran.

## Goals

- Once the dialog is closed, or another send starts, a send changes nothing the person sees.
- A send closed before its link came opens no slicer and downloads nothing.
- The temporary file a send uploaded is still removed later (see Decisions).

## Approaches

1. **A send counter (chosen).** Each send takes a number; closing the dialog and starting
   a send move the counter on. After each wait, a send whose number is no longer current
   stops. Small, local to the component, and covers every exit of the flow.
2. **Keep the dialog from closing while a send runs.** The backdrop and Escape already
   wait; the Close button does not, and a person must be able to leave.
3. **Abort controllers through the export and upload.** Would also cancel the work, but
   the export and the upload helpers take no signal; more change for no visible gain.

## Decisions

- The cleanup of the uploaded file is scheduled as soon as the upload answers, so a stale
  send still removes it. It was two minutes, which a slicer slow to start, or waiting at a
  question of its own, outlasted; it is now an hour, two minutes once another file is sent,
  and left to the server's 24 hours once the link was copied (`src/utils/tempFiles.js`).

# A scan's notes do not wait for good on its saved up

## Intent

Since #405 a scan's or splat's notes wait until its saved "up" has turned it, so they are placed
through the model as it will stay. The wait has no end: if the settings request never answers (a
proxy holding it, a server stuck), the notes are never drawn, and Notes says "loading" for good.

## Goals

- The notes wait for the turn at most a few seconds (10 s), then are drawn through the model as it
  is.
- A turn that comes after that moves them with the model: since #412 every marker follows the
  model root, so a note drawn before the turn ends on the same place on the model as one drawn
  after it.
- A turn that comes in time is waited for as before.

## Non-goals

- A time limit on the settings request itself. The unit and the up are still applied whenever
  the answer comes.

## Approaches

1. **Bound the wait in `useSharedNotes.load` (chosen).** One place, covers any `ready` given.
2. **Time out the settings request.** Drops a late but good answer, and the unit with it.
3. **Stop waiting at all, now that markers follow the root.** The wait also keeps a note taken
   during it from being saved before the model is turned; dropping it would change #405's
   behaviour for no gain.

## Design

`load(notesApi, { ready })` waits for whichever comes first: `ready` settling, or
`READY_WAIT_MS` (10 000 ms). The timer is cleared when `ready` settles first.

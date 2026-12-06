# Cards for share links to models

**Status:** built on autopilot; every decision below is my call, recorded here with no review conversation
**Date:** 2026-12-06

## Why

The link-previews design gave the viewer's own links a card and left one follow-up open:
"Public share links (`/s/{token}`)". A share link is the link people actually send to someone
outside their account: pasted into Talk with a guest, into Mail, into a Deck card, or into a
Text or Collectives page that is itself shared publicly. Today such a link to a model shows
as a bare URL (or, on a server that can fetch its own pages, a generic card from the share
page's OpenGraph tags). It should show the same card a viewer link does: the model's
thumbnail, name, format and size, and a button that opens it.

## Behaviour

- A link to a share of a model file (`https://cloud/s/{token}`, with or without `index.php`,
  on a server in a subfolder, with a saved view's `?view=` or anything else after the token)
  shows the model card, on signed-in pages and on public ones (a public Text or Collectives
  page, which asks through `/references/resolvePublic`). Its button opens the link itself,
  the share page, at the saved view when it carries one.
- The card says only what the link already shows anyone who opens it: the file's name, format,
  size, the unit someone set, and the stored thumbnail.
- A share protected by a password shows a card only to a signed-in reader who can open the
  file in their own files (its owner, or someone it is shared with). Anyone else gets the
  bare link, which asks for the password as it always did.
- A share that is gone, expired, upload-only, of a folder, of a file that is not a model, or
  not a link or mail share, is not claimed: it gets what it got before.

## Non-goals

- Files inside a shared folder. A folder share's link is not a model; a model inside it has
  no link of its own to claim.
- The viewer's own links (`/apps/threedviewer/f/{id}`) on public pages. A visitor who is
  not signed in cannot open them, so a card would offer a button that leads to a login page.
  They resolve to nothing there, as they did.
- Unlocking a password-protected share's card with the password a visitor typed in this
  session. Core caches a card for an hour by a key the provider chooses and the page's share
  token, not by session, so a card unlocked for one visitor could be served to the next.

## Anti-goals

- A card that tells someone more than the link does: the name of a file behind a password,
  or a thumbnail of a share that forbids downloads (core's public preview refuses those).
- A new way to test whether a share token exists faster than opening `/s/{token}` would.
- Losing another provider's card for share links that are not models.

## Approaches

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | The existing provider also matches share links whose token is a live share of a model, looked up when it matches; it implements `IPublicReferenceProvider` so public pages ask it too. | One share lookup per share link on a page, memoised for the request. Share links to anything else are not claimed, so nothing else changes. |
| B | Match every share link by its shape alone, with no lookup. | No lookup in `matchReference`, but Nextcloud gives a matched link to this provider alone and never falls through: every share link to a PDF or folder would lose the card it had. |
| C | On public pages, give viewer links a card when the file is inside the page's share. | What the follow-up's note first imagined, but the card's button would lead a visitor to a login page, and the links people put on public pages are share links. |

## Decisions (my calls)

| Question | Decision |
|---|---|
| What matches | The absolute URL of `/s/` (`getAbsoluteURL`, so a subfolder's web root is in it), with and without `index.php`, then a token of 1 to 32 letters, digits and `-` (generated tokens, and custom ones as core validates them; the column holds 32), then nothing or a query or fragment. `/s/{token}/download` and `/s/{token}/preview` are not the share page and are not claimed. Then the token must be a share `ShareFileService::findValidLinkShare` accepts (a link or mail share, not expired, readable; core's own lookup refuses link shares while link sharing is off), of a file with a model extension. A password share is claimed only for a reader who may see its card (below): claimed with no card, it would tell someone holding the token without the password that the share is a model, where other share links get core's preview. |
| The lookup | Once a request per token and reader, memoised: core asks a provider to match a link several times while resolving it. Anything thrown in it (a share whose file is gone, a storage that is offline) leaves the link unclaimed and a warning in the log: core's resolve endpoints catch nothing, and a throw would fail every link asked with it. |
| Guessing tokens | A visitor who is not signed in: a token that is no share is a failed attempt for the brute-force throttler (action `threedviewerShareLinkCard`), and each lookup first waits out their address's delay; when the throttler refuses outright, the link is not claimed. Without this, `resolvePublic`, a public endpoint, would test tokens without the delay the share page imposes. Someone signed in: 10 tokens that are no share an hour for their account (`ILimiter`, about what the share page lets an address try; a token that is found costs nothing), after which every lookup for the account stops until the hour is out (the end is kept in the account's preferences, which every server of a cluster reads and no cache evicts; a first try kept it in the shared cache, which a review found may be one server's own or drop it early), so a token that exists cannot be told from one that does not. Nothing counts against their address: the old share links on pages people read are dead links, not guesses, and counted against an address they would slow everyone behind it (an office) and reach core's login page, which reads the same delays (found in review). A first version allowed 300 lookups an hour, which a security review found tests tokens far faster than the share page. |
| Who sees what | Without a password: anyone the link reaches, signed in or not. With a password: a signed-in reader whose own files hold the file (`getFirstNodeById`), else nothing; on a public page, nothing, even for the owner asking there, since core keeps one public card for every visitor. |
| The card | The viewer card as it is (`describe`), with the share link as its link and `hasView` read from it, and the rich object's file `id` left out, since a visitor has no use for it. |
| Thumbnail | Core's public preview of the share (`files_sharing.PublicPreview.getPreview`, token, 640x360), only once the viewer has stored a thumbnail for this version, and only when the share allows downloads: core refuses the preview otherwise. A password share's card, which only a reader holding the file sees, is that reader's own file's card (`core.Preview.getPreviewByFileId`, with its id): the share's preview would ask for a password they never typed, and count each card as a failed attempt for their address (found in review). |
| Caching | Prefix: the file id, as for viewer links, so core's clearing on delete, rename and share creation, and this app's on write and thumbnail, clear share cards too. Key: the reader (the user id signed in; "public" and the reader's language on a public page, since the card's words are in it), the link, and the share's password hash and whether it allows downloads, so a password added or downloads forbidden after a card was cached are not served from it: core does not clear the cache when a share is changed. |
| A failure | As for viewer links: anything thrown leaves the bare link and a warning in the log. |

## Testing

- Unit: share links match with and without `index.php` and in a subfolder; download and
  preview links, other hosts, and tokens out of shape do not; an unknown, expired or
  upload-only token, a folder share and a share of a non-model do not; an unknown token is a
  throttled attempt and a refused one is not claimed; the lookup runs once per token; the
  card's link, thumbnail, `hasView` and no `id`; a password share is shown only to a reader
  whose files hold it, and never publicly; viewer links resolve to nothing publicly; cache
  keys differ by reader, language, password and download.
- HTTP, against a real server: an anonymous `resolvePublic` and a signed-in `resolve` of a
  share link give the card; a password share gives an anonymous caller nothing, even after
  its owner's card was cached; a share of a text file is not claimed by this app.

# Round-trip verification plan (needs Stanley's authorization)

These two end-to-end checks need Stanley's own accounts. Nothing here
asks for a password or token in chat: GitHub uses the in-app Device
Flow, and Internet Archive uses manually created S3 access/secret keys.

## GitHub round-trip

1. Create (or pick) a throwaway static test repo, e.g.
   `stanpress-beyond-test-site`, with one `index.html`.
2. Open StanPress Beyond → GitHub screen → **Sign in with GitHub**.
   The app shows an 8-character code and opens
   https://github.com/login/device — enter the code, authorize
   "StanPress Beyond" (scope: repo). Client ID is built in
   (`Ov23liNmhEnKEPlZhkzi`); no secret exists.
3. Sites → add the test repo/branch → Pull. Verify the page opens in
   Gutenberg, edit a heading, add a Custom HTML block with an inline
   script.
4. Push with a commit message. Verify on github.com: exactly one new
   commit, `index.html` contains the edit + preserved inline script,
   no other files changed (atomic blobs→tree→commit→ref).
5. Conflict guard: edit the repo on github.com, then push again from
   the app without pulling — the app must refuse/warn because remote
   HEAD moved.

## Internet Archive round-trip

1. Create/view S3 access and secret keys at
   <https://archive.org/account/s3.php>, then enter them manually in
   **Settings → Internet Archive**. The upload uses HTTPS with
   `Authorization: LOW <access>:<secret>`.
2. Upload a small test image/video. Verify the item appears on
   archive.org under the account and the app inserts the hotlink
   (`https://archive.org/download/<identifier>/<file>`) with
   `preload="metadata"` for audio/video.
3. Push the site to GitHub and confirm the hotlink loads anonymously
   in a private browser window.

## Status

Prepared 2026-12-18 (round 2). Device-flow endpoint verified live
against the real client ID (200 + user code issued, authorization not
completed). Full round-trips pending Stanley's authorization step.

## Update 2026-12-18 (robustness/UI round)
GitHub sign-in is now a guided 3-step screen (get code → enter at
github.com/login/device → approve); expired/denied/rate-limit/session
states explain themselves in plain words. Media screen: drag-and-drop
multi-file upload queue, identifier availability check with suggested
alternative, uploaded-items library with copy/insert/check-link.
Round-trip steps above are unchanged; also verify: binary image in the
test repo round-trips byte-identical, a deleted file pushes as a
deletion, and an IA hotlink passes the in-app "check link" after
upload propagation.

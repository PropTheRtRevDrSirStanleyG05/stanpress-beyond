# Author profiles & password-less profile selection

StanPress imports the people behind a static WordPress export as real
WordPress users inside the local Playground editor, with their profile
pictures, and lets you switch who you are editing as — password-less,
local only.

## Detection (generic, any export)

`src/lib/authorProfiles.ts` detects author profiles from every source a
static export carries, deduped by slug, strongest evidence winning:

- `wp-json/wp/v2/users` endpoints (name, slug, bio, website, avatar URLs,
  local/custom avatar plugin meta)
- `/author/<slug>/` archives (display name, pfp, bio, website/socials,
  public mailto)
- Bylines (`rel="author"`, `itemprop` Person, `meta name="author"`)
- schema.org JSON-LD `Person` (bio, image, `sameAs` socials/website,
  public email) and `Article`/`BlogPosting` authors — an Organization's
  email is never attributed to a person
- Author RSS feeds (`dc:creator`)

Profile pictures are classified **Gravatar**, **local** (uploaded file
present in the export), **custom**, or **remote**. The exact pfp URL is
preserved byte-identical — never rewritten, resized, or re-hosted — so
publishing breaks no hotlink. A local uploaded pfp is written
byte-identical into WordPress uploads on import and registered as a
media attachment; Gravatar/remote pfps live in avatar user meta as
hotlinks. Initials are shown only when a profile has no pfp at all (and
as an offline fallback if a hotlinked pfp fails to load).

Roles are inferred conservatively: authored content → **author**,
archive/profile only → **contributor**. Export evidence alone never
grants editor or administrator; a role captured from your own WordPress
is preserved, and an existing administrator is never downgraded.

Imported pages are assigned to their confident primary author (author
archive, single-post byline, article schema). Listing pages
(home/category/tag) are never assigned to a byline author.

## Preservation in `.stanpress/settings.json`

Author profiles ride in the settings profile alongside theme/plugin
settings: display name, slug, first/last name, nickname, bio, website,
socials, pfp (URL + classification + local repo path), role, detection
sources, and assigned page paths. Reassigning a post in the editor
round-trips through the assigned-paths list without rewriting byline
HTML.

- **No passwords, ever.** Imported users get random passwords that are
  stored nowhere.
- **No private emails.** A public email is kept only when it was public
  in the export (author-box mailto / schema Person) or explicitly
  flagged public in WordPress; otherwise the local user gets a
  non-deliverable `slug@stanpress.local` placeholder that never leaves
  WordPress.
- **Unedited publish = no diff.** Serialization is deterministic; the
  profile file changes only when a profile actually changes.
- The selected profile slug persists per site in the same file.

## Password-less switching (local Playground only)

Inside WordPress — admin bar **Local profile** menu and the **Users**
screen cards (avatar, name, role) — one tap switches who you are
editing as, including switching back to the administrator. New posts
default to the selected author; explicit author changes in the editor
always win.

This is gated on the host-defined `STANPRESS_AUTO_ADMIN` constant,
which exists only in the local Playground blueprint (same gate as
auto-admin), plus a nonce and an administrator-origin check. On any
live/remote WordPress the switcher UI and handler are inert — it never
bypasses a real site login, and it is not part of the standalone
Orion-Synthexis plugin.

## QA

- Unit: `src/lib/__tests__/author-profiles.test.ts` (generic
  multi-author fixture in `qa/fixtures/multi-author/`)
- Live: `node scripts/qa-authors.mjs` — patched-core Playground boot,
  Users/switcher/post-as-author screenshots (phone + desktop) in
  `qa/authors/`, fresh-boot settings round-trip, and read-only
  detection against the local stanbeyond export when present.

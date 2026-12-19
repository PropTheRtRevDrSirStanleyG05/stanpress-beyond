# StanPress Beyond — native WordPress core patchset

Copyright (C) 2026 Stanley Garland. GPL-2.0-or-later (WordPress is GPLv2+;
StanPress Beyond's WordPress integration is a derivative and keeps that license).

StanPress Beyond embeds WordPress (via WordPress Playground) in a Tauri app so a
static GitHub site can be edited with Gutenberg and published back as static
HTML, with media hotlinked from the Internet Archive.

## Why this is core, not a plugin (binding design)

Stanley's direction: **deeper native WordPress integration, not a plugin.**
There is deliberately **no `wp-content/plugins/*` deliverable**, nothing to
activate, no plugin lifecycle, no activation hooks, no "plugin not found"
failure mode inside Playground. WordPress is GPL open source, so we maintain a
small **core patchset + overlay** and assemble the exact WordPress tree the app
ships, at build time, from a pinned upstream release:

| Piece | What it is |
|---|---|
| `wordpress.lock.json` | Pinned upstream WordPress **7.2**: URL, SHA-256 (computed from the actual download), official MD5. |
| `patches/` | Minimal unified diffs to upstream core files. Currently 2 patches, +12 lines total, 0 deletions. |
| `overlay/` | New core files copied over the extracted tree. The assembler **fails** if an overlay file would overwrite an upstream file. |
| `scripts/assemble.mjs` | Dependency-free Node assembler: download → checksum-verify (fail closed) → extract → patch → overlay → verify → manifest. Built-in zip + diff handling, so no system `unzip`/`patch` is needed on any OS. |
| `build/wordpress/` | Assembled tree (gitignored build output). `wp-includes/stanpress/build-manifest.json` records what went into it. |

### The patches (the entire upstream diff)

1. **`0001-load-stanpress-core.patch`** — `wp-settings.php`, right after the
   current user is set up and before `do_action( 'init' )`: requires
   `wp-includes/stanpress/class-stanpress.php` and calls `StanPress::bootstrap()`.
   Early enough to register every hook, late enough that users/options exist.
2. **`0002-stanpress-admin-menu.patch`** — `wp-admin/menu.php`: adds the
   top-level **StanPress** menu item (position 3, under Dashboard) pointing at
   the native screen `wp-admin/stanpress.php`.

Everything else is overlay files, so upstream files are otherwise untouched and
re-applying on a version bump is mechanical (below).

### The overlay (new core files)

```
overlay/
  wp-includes/stanpress/
    class-stanpress.php   Bootstrap: hooks, site profile + CSS/JS injection
                          stores, Gutenberg sidebar enqueue, unfiltered-HTML
                          grant, optional auto-admin, permalink safety net.
    rest-routes.php       stanpress/v1 REST namespace (table below).
    export.php            Blocks -> clean static HTML (+ full-document wrap,
                          static path resolution).
    import.php            Raw HTML -> Custom HTML blocks; full-document
                          splitter (body / head CSS / head JS / head assets);
                          create-or-update page by repo path.
    media.php             Upload hand-off queue ("outbox") for the host app;
                          remote Internet Archive attachments + image blocks;
                          SVG upload allowance.
  wp-includes/js/stanpress/
    editor-sidebar.js     Gutenberg sidebar, plain JS (wp.plugins / wp.editor /
                          wp.element — no build step, no JSX).
  wp-includes/images/
    stanpress-logo.svg    StanPress "S" badge (copy of assets/logo.svg).
    stanpress-logo-mono.svg  Single-colour (currentColor) variant.
  wp-admin/
    stanpress.php         Native wp-admin screen: profile, injection store,
                          page inventory + export links, media queue.
```

Branding (logo only): `StanPress::register_branding_hooks()` swaps the
admin-bar WordPress logo node for the S badge (keeping About WordPress /
WordPress.org links), brands the login screen logo + header link, the
StanPress admin-menu icon, the editor sidebar icon, and the default
admin/login favicon. WordPress credits in About/footer text are untouched.

## Assemble

```sh
node wordpress/scripts/assemble.mjs              # -> wordpress/build/wordpress/
node wordpress/scripts/assemble.mjs --zip-out build/stanpress-wordpress.zip
node wordpress/scripts/assemble.mjs --help       # all options
```

- Downloads the pinned zip into `wordpress/.cache/` (reused only if its
  SHA-256 still matches the lockfile), verifies the pinned SHA-256 **and**
  the official `wordpress.org/wordpress-<version>.zip.md5`, and **fails
  closed** on any mismatch — nothing is extracted from an unverified zip.
  (wordpress.org publishes no `.sha256` for the zip; the pinned SHA-256 in
  the lockfile is the integrity anchor, the official MD5 is the independent
  second check. `--skip-official-md5` exists for offline rebuilds; the
  SHA-256 is always verified. `--zip-file <file>` assembles from a local
  zip, still checksum-verified.)
- Patch application is exact-context (no fuzz): if upstream context drifts,
  assembly fails loudly instead of mis-applying.
- Re-running replaces a previous StanPress build in `--out`; a non-empty
  directory without a StanPress manifest needs `--force`.

## Bumping WordPress (re-apply procedure)

1. Download the new release zip from wordpress.org; compute its SHA-256 and
   fetch the official `.md5`; update `wordpress.lock.json` (version, URL,
   hashes, size, date).
2. Run `node wordpress/scripts/assemble.mjs`. If both patches apply and
   verification passes, done — smoke-test in Playground.
3. If a patch fails: extract the new zip, find the same anchors
   (`$GLOBALS['wp']->init();` in `wp-settings.php`; the `separator1` menu
   line in `wp-admin/menu.php`), re-insert the StanPress lines, and regenerate
   the patch with `diff -u --label a/<path> --label b/<path> pristine modified`.
   Keep patches insertion-only if at all possible.
4. If the assembler reports an overlay file would overwrite an upstream file,
   upstream added a file at one of our paths — reconcile by hand (rename ours
   or merge), never silently overwrite.
5. Re-check the editor sidebar against the new core's `wp.editor` /
   `wp.plugins` APIs (e.g. `PluginSidebar` moved from `wp.editPost` to
   `wp.editor`; the sidebar already prefers `wp.editor` with a fallback).

## REST contract (`stanpress/v1`)

Every route requires an authenticated user with a real capability; there are
no public routes. This is the contract the Tauri host drives.

| Route | Cap | Purpose |
|---|---|---|
| `GET /health` | `read` | StanPress/WP/PHP versions for host startup checks |
| `GET/POST /site-profile` | `edit_pages` / `manage_options` | Repo owner/name/branch, publish dir, site title/URL, IA identifier |
| `GET /pages` | `edit_pages` | All pages with static path + source SHA (host sync) |
| `GET/POST /pages/{id}/blocks` | `edit_pages` | Serialized blocks + rendered HTML; save blocks/title/slug/path/status |
| `POST /pages/import` | `edit_pages` | `{path, html, title?, sha?}` → create/update page wrapping raw HTML in Custom HTML blocks |
| `GET /pages/{id}/export?document=1` | `edit_pages` | Clean static HTML (fragment, or full document with injection) |
| `GET/POST /assets/injection` | `edit_pages` / `manage_options` | Site-wide CSS, head JS, footer JS store |
| `POST /media/insert` | `upload_files` | Register a remote (IA hotlink) attachment; returns `core/image` block markup |
| `GET /media/outbox` · `POST /media/outbox/ack` | `upload_files` | Uploads queued for the host to ship to IA/GitHub, and acknowledgement |

Media flow: PHP in Playground cannot call the Tauri host, so uploads inside
Gutenberg/wp-admin are recorded in the outbox option; the host polls it,
uploads to the Internet Archive (or commits to GitHub), then acks. The
Gutenberg sidebar also talks to the host via `window.postMessage`
(`stanpress:export`, `stanpress:publish-request`).

## Security model (read before reusing this tree)

This WordPress is **single-user and local**: it runs inside the owner's
desktop app, is never a public site, and the only account is the owner's
admin. Features that would be unsafe on a public multi-user site are scoped
to that model and gated:

- **Unfiltered HTML for administrators** (`stanpress_allow_unfiltered_html`,
  default on): imported static pages live in Custom HTML blocks and must
  round-trip byte-identical; core kses stripping would silently corrupt the
  owner's own markup. There are no other users to protect from the owner.
- **Stored CSS/JS injection** (`manage_options` to write): the owner's own
  code for their own site, printed verbatim in preview and export — that is
  the feature.
- **SVG uploads** (`stanpress_allow_svg_uploads`, default on): owner's own
  static assets, same trust level as their Custom HTML.
- **Auto-admin** (`STANPRESS_AUTO_ADMIN` constant, **off by default**): the
  host defines it only in the local Playground blueprint so the owner never
  sees a login screen. Never define it on a network-reachable install.

**This tree is the local editing core; it is not a website.**

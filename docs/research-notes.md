# StanPress Beyond — Research Notes

Verified 2026-12-18 from primary sources (npm registry, crates.io, WordPress.org /
developer.wordpress.org Playground Handbook, archive.org IA-S3 docs, docs.github.com).
Versions are pinned in [`../VERSIONS.md`](../VERSIONS.md). Anything not directly
confirmed is marked **UNVERIFIED**.

## 1. WordPress Playground — custom / patched core, offline in Tauri

### How the client works

- `@wp-playground/client` (3.1.71) does **not** contain the browser runtime. It
  connects your app to an already-hosted runtime (`remote.html`); `@wp-playground/cli`
  is the Node runtime. Neither installs the browser website/Dock.
  Source: https://developer.wordpress.org/playground/developers/architecture/host-your-own-playground/
- Canonical entry point is `startPlaygroundWeb({ iframe, remoteUrl, blueprint, … })`,
  then `await client.isReady()`. `remoteUrl` is normally
  `https://playground.wordpress.net/remote.html`, but can be your own deployment:
  `remoteUrl: new URL('./remote.html', location.href).href`.
  Sources: https://developer.wordpress.org/playground/developers/apis/ ,
  https://developer.wordpress.org/playground/developers/apis/javascript-api/mount-data/
  (`loadRemotePlayground` is the older/lower-level name in some versions — prefer
  `startPlaygroundWeb` in 3.1.71; **UNVERIFIED** whether `loadRemotePlayground`
  is still exported in 3.1.71 — check the package's `.d.ts` at integration time.)
- Transport: `remote.html` starts a **Worker Thread** (PHP.wasm) and a
  **Service Worker**; the SW intercepts HTTP requests from the WordPress iframe
  (`/scope:…` URLs) and forwards them to the worker, which renders via PHP.
  The worker filesystem is populated with "a WordPress patched to run on SQLite".
  Source: https://developer.wordpress.org/playground/developers/architecture/browser-concepts
- Self-hosting = serving static files (HTML/JS/WASM, WASM ~15–30 MB) built from
  source: clone `WordPress/wordpress-playground`, `npm run build:website`,
  serve `dist/packages/playground/wasm-wordpress-net` as site root. It includes
  `remote.html`, `index.html`, worker script, and data/WASM for all PHP/WP versions.
  `.wasm` must be served as `application/wasm`; service workers need HTTPS or loopback.
  Source: host-your-own-playground (above).
- **Custom WordPress build (the key mechanism):** the WP filesystem bundle is
  `wp.zip` (one data file per WP version), built by
  `packages/playground/wordpress-builds`; edit its `Dockerfile` to create a custom
  bundle (preinstalled plugins/content, and by extension our patched core files),
  run `npm run rebuild:wordpress-builds`, then rebuild the website. `trunk`/`nightly`
  is downloaded from GitHub at runtime and does **not** get Dockerfile changes —
  never use nightly for the patched build.
  Source: host-your-own-playground (above), "custom bundle" section.

### Version selection & Blueprints

- Blueprint `preferredVersions: { php, wp }` only accepts those two keys.
  `php`: `7.4`, `8.0`–`8.5`, `latest`, `next` (Query API default is `8.5`).
  `wp`: last several major versions, or `latest`/`beta`/`nightly`.
  There is **no** `wordpressVersion` option and no "custom zip URL" version value —
  a patched core cannot be selected by version string; it must be baked into the
  self-hosted bundle (above) or overlaid at runtime (below).
  Sources: https://wordpress.github.io/wordpress-playground/blueprints/data-format/
  (redirects to developer.wordpress.org/playground/blueprints/data-format/),
  https://developer.wordpress.org/playground/developers/apis/query-api/
- Blueprint steps relevant here (ordered `steps` array; shorthands `login`,
  `plugins`, `siteOptions`, `defineWpConfigConsts` expand before steps):
  `login`, `installPlugin` (`pluginData: {resource:'wordpress.org/plugins', slug}`
  or a URL resource; `activate` goes inside `options`), `installTheme`,
  `writeFile`, `unzip` (`zipFile` resource + `extractToPath`), `runPHP`,
  `importWxr`, `defineWpConfigConsts`, `setSiteOptions`.
  A Blueprint can even skip WP entirely: `preferredVersions.wp: false` + `unzip`
  a PHP app into `/app`.
  Sources: data-format (above),
  https://wordpress.github.io/wordpress-playground/blueprints/examples/ ,
  https://wordpress.github.io/wordpress-playground/guides/php-frameworks/ ,
  https://wordpress.github.io/wordpress-playground/javascript-api/blueprint-json-in-api-client/
- Runtime filesystem API on the client (`PlaygroundClient`, UniversalPHP):
  `client.run({code})` / `client.request()`, `mkdirTree`, `writeFile`,
  `listFiles`, etc. So a patched-core **overlay** is also possible after boot:
  write patched files over `/wordpress/…` via `writeFile` (or one `unzip` step
  extracting a patch zip over `/wordpress`) before first navigation.
  Source: https://developer.wordpress.org/playground/developers/apis/javascript-api/playground-api-client/

### Persistence (OPFS / mounts)

- `startPlaygroundWeb` accepts `mounts` and `wordpressInstallMode`
  (`'download-and-install'` vs `'install-from-existing-files-if-needed'`), plus
  `scope`. `client.mountOpfs({device, mountpoint, initialSyncDirection})` and
  `client.flushOpfs(mountpoint)`; devices: `{type:'opfs', path}` (browser OPFS,
  no picker) and `{type:'local-fs', handle}` (File System Access directory handle,
  Chromium only, origin-bound — a handle cannot be sent to a cross-origin remote).
  Directions: `opfs-to-memfs` (load saved site) / `memfs-to-opfs` (first save).
  OPFS keeps WP files + SQLite DB across reloads; clearing site data clears it.
  Source: mount-data page (above) — full worked example there.
- SQLite: Playground preloads the SQLite Database Integration from its internal
  files; if the mounted site contains `wp-content/db.php`, that drop-in wins and
  the preload is skipped. Explicit Blueprint form: top-level
  `"plugins": ["sqlite-database-integration"]`.
  Sources: https://developer.wordpress.org/playground/handbook/troubleshooting ,
  https://developer.wordpress.org/playground/blueprints/troubleshoot-and-debug/
  Latest plugin release: 3.2.1 (https://wordpress.org/plugins/sqlite-database-integration/).

### Recommendation for StanPress Beyond (offline, patched core, no CDN)

1. **Bundle a self-hosted Playground build in the Tauri app** (frontendDist /
   resources): build `wasm-wordpress-net` from a pinned Playground tag matching
   client 3.1.71, with `packages/playground/wordpress-builds` Dockerfile modified
   so `wp.zip` contains **WordPress 7.2 + StanPress core patchset + SQLite
   integration**. Trim unused PHP/WP version data files to keep installer size sane
   (keep PHP 8.5 only). Serve it from the Tauri origin so `remoteUrl` is local —
   no `playground.wordpress.net`, no CDN, works offline.
2. **Fallback / dev path** (before the custom bundle exists): stock remote or
   bundled stock runtime + Blueprint `unzip`/`writeFile` overlay of the patchset
   over `/wordpress` before landing. This proves the patchset but re-applies on
   every fresh boot and risks partial overlay — not the shipping mechanism.
3. **Persistence**: OPFS mount at `/wordpress` with the marker-file pattern from
   the mount-data docs (`install-from-existing-files-if-needed` on later boots),
   `flushOpfs` before export/push. Treat OPFS as a cache, not the source of truth:
   the GitHub repo (static site) + exported content are authoritative; a cleared
   WebView profile must be recoverable by re-import.
4. **Tauri origin / service workers**: SW requires a secure context. Desktop
   Tauri serves `http://tauri.localhost` (Windows/Android) / `tauri://localhost`
   (macOS/Linux) — **UNVERIFIED** that SW registration + OPFS + Worker all work on
   every Tauri WebView origin; this is the #1 spike to run on real builds
   (Windows WebView2, Linux WebKitGTK, Android WebView) before committing UI to it.
   If SW fails on an origin, options are a local loopback HTTP server in Rust
   serving the bundled Playground (127.0.0.1 is a secure context) — decide from spike data.
5. **Android WebView constraints**: no `showDirectoryPicker` (no local-fs mounts —
   use OPFS + Tauri fs plugin for import/export), memory pressure with 15–30 MB
   WASM + WP (docs: mobile = limited, higher memory, slower), and
   SharedArrayBuffer requires cross-origin isolation. Tauri can send
   `Cross-Origin-Opener-Policy: same-origin` + `Cross-Origin-Embedder-Policy:
   require-corp` (and `Service-Worker-Allowed`) via `app.security.headers`
   (since Tauri 2.1.0; production only — mirror in Vite dev server headers).
   Playground itself has a MessagePort fallback where SharedArrayBuffer is
   unavailable (documented for Safari), so SAB absence should degrade, not block —
   **UNVERIFIED on Android WebView specifically**.
   Sources: https://tauri.app/security/http-headers/ , host-your-own-playground
   browser table.

## 2. Internet Archive — xauth login + IA-S3 upload

### Login (email/password → S3 keys)

- Endpoint: `POST https://archive.org/services/xauthn/?op=login`
  (the official `internetarchive` Python library's `configure()` / `ia configure`
  uses the xauthn endpoint; account module base is `/services/xauthn/`).
  Sources: https://archive.org/developers/internetarchive/updates.html
  ("Authorization (i.e. `ia configure`) now uses the archive.org xauthn endpoint"),
  https://archive.org/developers/internetarchive/modules.html
- Request: form/JSON fields `email` + `password` (**UNVERIFIED** exact encoding
  preference — implementations in the wild send both form-encoded and JSON;
  send form-encoded first, parse defensively). Response JSON:
  `{ "success": true, "values": { "s3": {"access": "…", "secret": "…"},
  "cookies": {"logged-in-user": "…", "logged-in-sig": "…"}, "screenname": "…" } }`
  shape per the `internetarchive` library's config output (`[s3] access/secret`,
  `[cookies] logged-in-user/logged-in-sig`, `[general] screenname`).
  **UNVERIFIED** field-by-field against a live account — code must tolerate
  missing/renamed fields and surface the raw error (`success:false` + message).
- Fallback that always works: user pastes S3 keys from
  https://archive.org/account/s3.php (documented retrieval point).
  Source: https://ia600403.us.archive.org/19/items/ia-docs/internetarchive/docs/source/api.html
- Store only the S3 key pair (OS keyring), never the password.

### Upload (IA-S3)

Source: https://ia800403.us.archive.org/19/items/ia-docs/ias3.html
(IA-S3 API doc; also http://archive.org/help/abouts3.txt referenced by uploaders).

- `PUT https://s3.us.archive.org/{identifier}/{filename}` (follow redirects —
  curl examples use `--location`; reqwest: keep redirect policy on for PUT).
- Auth (simple mode, HTTPS only): `Authorization: LOW {accesskey}:{secret}`.
- Create item on first upload: `x-amz-auto-make-bucket:1`
  (alias `x-archive-auto-make-bucket:1` also documented). Omit it when adding to
  an existing item so identifier typos fail instead of creating junk items.
- Metadata at make-bucket time: `x-archive-meta-{name}:{value}` (or `x-amz-meta-…`),
  numbered form for repeats/ordering: `x-archive-meta01-collection:opensource`,
  `x-archive-meta-mediatype:{texts|movies|audio|image|web|data}`,
  `x-archive-meta-title:…`, `x-archive-meta-description:…`,
  `x-archive-meta-subject:{tag;tag}`, `x-archive-meta-creator:…`,
  `x-archive-meta-licenseurl:…`. Values must be header-safe (encode non-ASCII —
  IA accepts `uri(...)`-wrapped UTF-8 in some fields; **UNVERIFIED** — test).
- Useful extras: `x-archive-queue-derive:0` (skip derive/OCR pipeline — right
  default for media hotlinking), `x-archive-keep-old-version:1`,
  `x-archive-size-hint:{bytes}` for very large files.
  Overload pre-check: `GET https://s3.us.archive.org/?check_limit=1&accesskey=…&bucket=…`.
- Identifiers: globally unique, lowercase `[a-z0-9._-]`-ish, permanent — generate
  `stanpress-{user}-{slug}-{short-hash}` style and check availability via
  `GET https://archive.org/metadata/{identifier}` (empty/`{}` = free) before PUT.
- Download / hotlink URL: `https://archive.org/download/{identifier}/{filename}`
  (redirects to the serving node; this is the stable public URL to embed).
  Item page: `https://archive.org/details/{identifier}`;
  metadata JSON: `https://archive.org/metadata/{identifier}`.
  Note: a fresh upload may 404/redirect-stall on `/download/` until the item is
  derived/registered — poll metadata before handing the URL to the editor.

## 3. GitHub — OAuth Device Flow + atomic commit (Git Data API)

### Device Flow (OAuth App; enable device flow in app settings first)

Source: https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps
(also https://docs.github.com/en/enterprise-cloud@latest/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app
for the GitHub App variant — same endpoints, no scopes, permissions instead).

1. `POST https://github.com/login/device/code`
   params: `client_id` (required), `scope` (space-separated). No client_secret.
   Header `Accept: application/json`.
   → `{device_code, user_code, verification_uri:"https://github.com/login/device",
   expires_in:900, interval:5}`.
2. Show `user_code`, open `verification_uri` in the system browser (Tauri opener).
   User must authorize within 15 minutes.
3. Poll `POST https://github.com/login/oauth/access_token` no faster than
   `interval`, params: `client_id`, `device_code`,
   `grant_type=urn:ietf:params:oauth:grant-type:device_code`.
   → pending: `{error:"authorization_pending"}`; too fast:
   `{error:"slow_down"}` (add 5s to interval); denied: `access_denied`;
   expired: `expired_token` (restart from step 1);
   success: `{access_token, token_type:"bearer", scope:"…"}` (expiring-token
   apps also get `expires_in`, `refresh_token`, `refresh_token_expires_in` —
   GitHub notes newly registered apps move to expiring user tokens from
   2027-01-05; handle refresh if present).
- Scopes: `public_repo` = read/write code etc. on **public** repos only;
  `repo` = full access to public **and private** repos (also org/project/webhook
  surface). StanPress edits the user's own static sites, which may be private →
  request `repo`; offer `public_repo` as a least-privilege option only if we
  accept private sites failing. Add `workflow` **only** if we ever commit
  `.github/workflows/*` (pushing workflow files without it is rejected).
  Source: https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/scopes-for-oauth-apps
- PAT fallback: fine-grained PAT with Contents read/write on the target repo(s),
  or classic PAT with `repo`. Same `Authorization: Bearer {token}` usage.
- API headers: `Authorization: Bearer …`, `Accept: application/vnd.github+json`,
  `X-GitHub-Api-Version: 2022-11-28` (**UNVERIFIED** whether a newer dated
  version is current — 2022-11-28 is the long-stable documented value).

### Atomic commit sequence (Git Data API)

Source: https://docs.github.com/en/rest/guides/using-the-rest-api-to-interact-with-your-git-database
(empty repo returns 409 — initialize via `PUT /repos/{owner}/{repo}/contents/{path}` first).

1. `GET /repos/{owner}/{repo}/git/ref/heads/{branch}` → `object.sha` (parent commit).
   (Or `GET /repos/{owner}/{repo}/branches/{branch}`.)
2. `GET /repos/{owner}/{repo}/git/commits/{parent_sha}` → `tree.sha` (base tree).
3. For each changed file: `POST /repos/{owner}/{repo}/git/blobs`
   `{content: base64, encoding:"base64"}` → blob `sha`.
   (Small text files may skip blobs and inline `content` in the tree entry.)
4. `POST /repos/{owner}/{repo}/git/trees`
   `{base_tree: base_tree_sha, tree: [{path, mode:"100644", type:"blob", sha}, …]}`.
   **Deletions**: entry with `sha: null`. Without `base_tree` the tree is the
   *entire* repo — omitting it deletes everything else. → new tree `sha`.
5. `POST /repos/{owner}/{repo}/git/commits`
   `{message, tree: new_tree_sha, parents: [parent_sha]}` → commit `sha`.
6. `PATCH /repos/{owner}/{repo}/git/refs/heads/{branch}`
   `{sha: commit_sha, force: false}` — the single atomic visibility step.
   Non-fast-forward / moved branch → 422/409: re-fetch head, rebuild tree on the
   new base (or surface a conflict), never force-push user sites by default.
- Pull/read side: `GET /repos/{owner}/{repo}/git/trees/{tree_sha}?recursive=1`
  (watch `truncated:true` on huge repos), then
  `GET /repos/{owner}/{repo}/git/blobs/{blob_sha}` per file (base64), or the
  Contents API for single files. Record parent SHA at pull time; push must
  compare against it (optimistic concurrency).

## 4. WordPress 7.2 specifics

- Released 2026-12-08, codename "Vince", db_version 64486, Trac rev 65968,
  PHP 8.6 support noted in release coverage; Playground PHP pin remains 8.5
  (latest Playground offers; 8.6 is `next`-only territory — do not pin `next`).
  Source: https://wordpress.org/documentation/wordpress-version/version-7-2/
- Download: `https://wordpress.org/wordpress-7.2.zip`; verify with per-file MD5s
  from `https://api.wordpress.org/core/checksums/1.0/?version=7.2&locale=en_US`
  and record a locally computed SHA-256 of the zip in the patchset lockfile
  (wordpress.org does not publish a single zip SHA-256 — **UNVERIFIED**; MD5
  per-file API is the documented source).

## 5. Round 2 addendum — LIVE boot of patched core + hub install (2026-12-18)

Route 1 from the task list worked; no fallback needed. Evidence:
`qa/evidence/results.json`, `qa/evidence/browser-checks.json`,
screenshots `qa/editor.png`, `qa/editor-stanpress-sidebar.png`,
`qa/wp-admin-stanpress.png`, `qa/wp-admin-plugins-hub.png`.
Reproduce: `node scripts/qa-boot.mjs --fresh --hub` (16/16 checks) and
`node scripts/qa-screenshots.mjs` (6/6 browser checks). QA tooling
(@wp-playground/cli 3.1.71 + playwright-core/Chromium) lives in
`qa/tools/` (gitignored); the booted tree is a copy of
`wordpress/build/wordpress` at `qa/site/wordpress` (gitignored).

### What booted

```
wp-playground-cli server --port=9417 --php=8.5 --wp=7.2 \
  --mount-before-install=<patched-tree>:/wordpress \
  --wordpress-install-mode=install-from-existing-files-if-needed \
  --login --define-bool STANPRESS_AUTO_ADMIN true \
  --blueprint=qa/blueprint.json --workers=2
```

Fresh install serving HTTP after ~30 s (10–14 s on an installed site).
Blueprint: `login`, `setSiteOptions`, `runPHP` permalink flush, plus
the hub `installPlugin` step. Verified live at http://127.0.0.1:9417:

- **(a) Gutenberg** `/wp-admin/post-new.php?post_type=page` renders the
  block editor (headless Chromium screenshot; pattern-chooser modal on
  first open).
- **(b) StanPress sidebar** toggle present in the editor header; panel
  opens with Static site / Media (Internet Archive) / Site CSS-JS
  sections. Script `stanpress-editor-sidebar` + `StanPressConfig`
  enqueued in editor HTML; JS served from
  `/wp-includes/js/stanpress/editor-sidebar.js`.
- **(c) REST** `GET /wp-json/stanpress/v1/health` →
  `{"stanpress_version":"0.1.0","wordpress_version":"7.2","php_version":"8.5.13","rest_namespace":"stanpress/v1",...}`;
  namespace listed in REST index; `/pages` and `/site-profile` respond.
  Cookie auth **without** `X-WP-Nonce` → `401 rest_forbidden` (core
  resets the user; the host app must harvest `wpApiSettings.nonce` from
  the editor page, like wp-api-fetch). No public routes.
- **(d) wp-admin** native StanPress screen renders (menu item under
  Dashboard, patch 0002; profile/injection/pages/outbox sections).
- **(e) Hub install**: real wordpress.org plugin **Disable Comments
  2.9.3** fetched from
  `https://downloads.wordpress.org/plugin/disable-comments.2.9.3.zip`
  via the exact `installPlugin` step shape `src/lib/hub.ts` builds;
  `/wp/v2/plugins` reports `status:"active"`, files on disk under
  `wp-content/plugins/disable-comments`, listed in wp-admin Plugins.

### Bugs found in round-1 code (fixed in `src/lib/playground.ts`)

1. Blueprint steps `installSqliteIntegration` and `installWordPress`
   **do not exist** in @wp-playground/blueprints 3.1.71 (schema-checked:
   install + SQLite are runtime concerns via `wordpressInstallMode`).
   Removed; blueprint now schema-validates
   (`validateBlueprintDeclaration` passes for default + patched-zip).
2. `phpExtensionBundles: ["kitchen-sink"]` is deprecated/no-op in
   3.1.71. Removed.
3. `buildClientOptions` emitted `storage: "opfs"`, which
   `startPlaygroundWeb` does not accept in 3.1.71 — persistence would
   have silently not happened. Now emits an OPFS `mounts` descriptor at
   `/wordpress` + `wordpressInstallMode`, with a `hasPersistedSite`
   flag flipping sync direction/install mode for later launches.
4. `STANPRESS_AUTO_ADMIN` was never defined by the app blueprint.
   Now defined via `defineWpConfigConsts` step.
5. Version defaults were `latest`/`latest`; pinned to PHP 8.5 /
   WP 7.2 (the patchset's upstream + proven runtime) so stock core
   cannot drift ahead of the patched tree.

### Notes / blockers

- The browser self-hosted bundle route (shipping mechanism) is still
  unbuilt; what is proven is the same patched tree + blueprint in
  Playground's Node runtime and in headless Chromium against it. The
  Tauri WebView origin/service-worker spike (section 1, item 4) remains
  open.
- `wordPressZip?: File` exists on the worker-internal
  `WorkerBootOptions` in client 3.1.71 but is **not** exposed on
  `StartPlaygroundOptions`; the round-1 "no custom-zip option" finding
  stands for the public client API.
- Sandbox quirks: `/tmp` is a 512 MB tmpfs (npm installs ENOSPC there —
  QA tooling must live under the workspace); external requests from
  headless Chromium (gravatar, s.w.org) fail via proxy tunnel —
  environment noise, zero page errors and zero same-origin failures.
- `--workers=2` works but Playground recommends ≥6; one navigation
  timeout was seen under editor load. Keep worker count in mind for
  the desktop runtime.

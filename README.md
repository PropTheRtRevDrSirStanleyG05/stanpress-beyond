# StanPress Beyond by STANBEYOND

Edit your **static sites — local folders/.zips (no GitHub needed, no file-count/size limits) or GitHub repos** — with the real WordPress **Gutenberg**
block editor, in a native desktop/mobile app — no server, no hosting,
no PHP install. StanPress Beyond embeds
[WordPress Playground](https://wordpress.github.io/wordpress-playground/)
(WordPress running in WebAssembly) inside a [Tauri](https://tauri.app/)
shell. Open a site folder or .zip on this device and export it back
out, or pull a site from GitHub, edit it in Gutenberg, and push the
result back atomically.

- **Bundle ID:** `com.stanbeyond.stanpressbeyond`
- **License:** **GPLv2-or-later** (see [Licensing](#licensing))
- **Targets:** Windows (`.exe` NSIS installer), Linux (`.deb` +
  AppImage), Android (`.apk`)

## Scope

Static websites only — purely a static-website workflow, with or without GitHub.

StanPress's own features are native WordPress core integration, not a
plugin — but the local WordPress instance keeps normal WordPress
ability to install and use **themes and plugins from the
WordPress.org hub** (and uploaded zips). See [docs/hub.md](docs/hub.md).

## Architecture

```
┌──────────────────────────────────────────────────────────────┐
│ Tauri shell (Rust)                                           │
│  native GitHub login · atomic push · secure token storage    │
│  Internet Archive upload · BYOK/MCP AI (incl. stdio, desktop)│
│ ┌──────────────────────────────────────────────────────────┐ │
│ │ Frontend (TypeScript)                                    │ │
│ │ ┌──────────────────────────────────────────────────────┐ │ │
│ │ │ WordPress Playground (WASM PHP + SQLite)             │ │ │
│ │ │  WordPress core + Gutenberg, with the StanPress      │ │ │
│ │ │  Beyond NATIVE CORE PATCHSET applied                 │ │ │
│ │ └──────────────────────────────────────────────────────┘ │ │
│ └──────────────────────────────────────────────────────────┘ │
└──────────────────────────────────────────────────────────────┘
        │ pull / atomic push                │ media hotlink
        ▼                                   ▼
   GitHub repo (static site)        Internet Archive item
```

### Native core patchset — not a plugin

StanPress Beyond's WordPress integration is a **patchset applied
directly to WordPress core**, not a WordPress plugin. Because WordPress
is GPL open source, forking/patching core is explicitly possible, and
core-level integration goes deeper than plugin hooks allow: static
export, editor behaviour, and Playground glue live where they belong
instead of fighting the plugin API.

How it stays maintainable:

- `wordpress/patches/` holds the patchset; `wordpress/scripts/assemble.mjs`
  downloads the pinned upstream WordPress release, applies every patch
  to a pristine tree, and **fails loudly if any patch does not apply
  cleanly**.
- CI runs that assemble + patch-apply check on every push, so a
  WordPress update that breaks the patchset is caught immediately.
- Updating WordPress = bump the pinned version, re-run assemble, fix
  any patch that no longer applies (re-apply), ship. The assembled tree
  itself is build output and is never committed.

### Component versions and Rust support

Tauri, WordPress, Gutenberg, Playground, Node, and every GitHub Action
are kept at their latest stable releases; Dependabot checks npm, Cargo,
and GitHub Actions weekly. The minimum supported Rust version (MSRV) is
1.94: CI checks that baseline, while release builds use the latest stable
Rust toolchain.

## Features

- **Local sites, no GitHub needed** — open a site folder, import a
  `.zip` or loose files, or start a blank site; edit fully offline in
  Gutenberg, then export a `.zip` or save back to a chosen folder.
  Binary assets (images, fonts, media) round-trip byte-identical;
  `.git`/`node_modules` are skipped and zip path traversal is rejected.
  Local sites and drafts persist on-device across restarts. On Android,
  folder open/save uses the system Storage Access Framework picker
  (persistable folder permission, write-back to the same folder); in
  Chromium browsers, Save to folder uses the File System Access API
  (other browsers fall back to Export .zip with a notice). Browser
  persistence is IndexedDB, migrated automatically from older
  localStorage data.
- **GitHub login, natively** — OAuth **Device Flow** (enter a code at
  github.com; no client secret ships in the app) with a fine-grained
  **Personal Access Token (PAT)** fallback. See
  [docs/setup.md](docs/setup.md).
- **Pull / atomic push** — clone your static site repo, edit, and push
  the whole change as one atomic update; a failed push never leaves the
  repo half-written.
- **Gutenberg editing** — the real block editor, running locally in
  WordPress Playground, on the patched core described above.
- **Author profiles & profile switching** — authors detected generically
  from your export (author archives, bylines, schema.org Person, wp-json
  users) are imported as WordPress users with bios, socials and profile
  pictures (Gravatar/local/custom, hotlinks preserved byte-identical),
  imported pages assigned to their author, and profiles preserved in
  `.stanpress/settings.json` with no passwords and no private emails.
  Switch who you are editing as — password-less, **local Playground
  only**, never a live-site bypass — from the WordPress admin bar or
  Users screen; new posts default to the selected author. See
  [docs/author-profiles.md](docs/author-profiles.md).
- **Internet Archive media** — enter S3 access/secret keys created at
  <https://archive.org/account/s3.php>, upload media to your own IA item,
  and hotlink
  it into posts/pages instead of bloating the git repo. The WordPress
  media browser gains an additive **Internet Archive** tab next to the
  local Upload files / Media Library tabs: browse/search your already
  uploaded items and hotlink a file without reuploading or importing
  it into WordPress, or upload a new file from the tab and have the
  hotlink inserted automatically (optional local-copy toggle). The
  host app holds the IA keys and makes the archive.org requests; keys
  never enter the WordPress page.
- **YouTube Media (desktop)** — connect a Google account to browse and
  search your uploads, then insert privacy-enhanced embeds without
  uploading them. Requires a Desktop OAuth client ID and YouTube Data
  API v3. Android's separate authorization route is documented but not
  implemented yet; see [docs/youtube-mcp-plan.md](docs/youtube-mcp-plan.md).
- **Orion-Synthexis (optional bundled plugin, slug `stanpress-ai`)** — client-side
  Chimera+Pseudo-AI for your free static site, ported from Synthexis
  KeimKern Studio: the entire website becomes its knowledge pack,
  plus an optional `knowledge-pack/` folder of extra dev data. Adds a
  standard AI Chat page (`ai-chat.html`) for viewers, a tiny per-page
  chat box (summarize this page / ask), and Gutenberg editor
  autocorrect/autofill/suggestions (accept/dismiss, never
  auto-applied). No server, no API keys — answers run in the
  visitor's browser, cite their source pages, and decline honestly
  when the site doesn't cover a question. Inactive by default; off =
  zero export footprint. Chimera Layers + Pseudo-AI Tier only —
  the composed Chimera layer (LIV/State Matrix/Gated DeltaNet/
  ROSA/SuLoRA/TTT-E2E/JEPA/Titans MAC-MAG-MAL) runs on every
  answer in the visitor's browser, with calculator grounding
  (STANBEYOND Labs Calculator active inside the Pseudo-AI,
  verifying numerals — not a callable tool); GGUF/Seed AI are
  out of scope
  by design, so exports stay purely
  static and GitHub Pages / Cloudflare Pages free-tier compliant
  (relative paths, `.nojekyll`, every file far under 25 MiB).
  See [docs/stanpress-ai.md](docs/stanpress-ai.md); port ledger [docs/stanpress-ai-port.md](docs/stanpress-ai-port.md).
- **BYOK AI** — bring your own key/endpoint: LM Studio, Ollama,
  OpenRouter, Gemini, or any OpenAI-compatible endpoint. Your keys stay
  on your device; no cloud AI is proxied (the optional on-device Orion-Synthexis plugin above is separate).
- **MCP tools** — connect Model Context Protocol servers over
  **HTTP/SSE on every platform**, plus **stdio** servers on desktop
  (Windows/Linux) only, where spawning a local process is possible.
- **External site MCP (desktop)** — an optional local stdio server gives
  external harnesses scoped text-file tools for a selected site directory;
  remote/cloud harnesses need a separate authenticated HTTPS bridge.
  Setup and security boundaries are in [docs/youtube-mcp-plan.md](docs/youtube-mcp-plan.md).

## Platform targets

| Platform | Artifact | Notes |
| --- | --- | --- |
| Windows | NSIS `.exe` installer | No plain-binary portable build: it would ship without the bundled WordPress/Playground resources |
| Linux | `.deb` + AppImage | WebKitGTK system libraries (see build deps) |
| Android | `.apk` | Release signing needs a keystore secret in CI; unsigned/debug-signed builds are for testing only |
| Standard WordPress | `Orion-Synthexis_<version>_wordpress.zip` plugin | Orion-Synthexis standalone plugin (from v0.1.1); install via Plugins > Add New > Upload Plugin, no StanPress core needed |

## Quick start (users)

1. Download the build for your platform from the
   [v0.1.0 GitHub release](https://github.com/PropTheRtRevDrSirStanleyG05/stanpress-beyond/releases/tag/v0.1.0):
   Windows `StanPress.Beyond_0.1.0_x64-setup.exe` (79.1 MiB),
   Android `app-universal-release.apk` (244.6 MiB, signed),
   Linux `StanPress.Beyond_0.1.0_amd64.deb` (121.1 MiB) or
   `StanPress.Beyond_0.1.0_amd64.AppImage` (192.3 MiB).
2. Sign in to GitHub with Device Flow (or paste a fine-grained PAT) —
   step-by-step in [docs/setup.md](docs/setup.md).
3. Pick a static-site repository, edit in Gutenberg, push.
4. Optional: connect Internet Archive for media, and/or a BYOK AI
   endpoint / MCP server.

## Build from source

Prerequisites: Node 24+, Rust 1.94 or newer (via rustup), and the Tauri
system dependencies for your platform
<https://tauri.app/start/prerequisites/>. CI checks the Rust build on the
minimum version; release builds use the latest stable Rust.

```bash
git clone https://github.com/PropTheRtRevDrSirStanleyG05/stanpress-beyond
cd stanpress-beyond
npm install
node wordpress/scripts/assemble.mjs   # download WP + apply core patchset
npm run tauri dev                     # run in development
```

### Windows

Install the Microsoft C++ Build Tools and WebView2 (preinstalled on
current Windows), then:

```bash
npm run tauri build -- --bundles nsis
```

There is no plain-binary portable `.exe`: it would ship without the
bundled WordPress/Playground resources, so the NSIS installer is the
Windows artifact.

### Linux

```bash
sudo apt-get install -y libwebkit2gtk-4.1-dev libgtk-3-dev \
  libayatana-appindicator3-dev librsvg2-dev libssl-dev patchelf xdg-utils
npm run tauri build -- --bundles deb,appimage
```

### Android

Install Android Studio (SDK + NDK), JDK 17, and the Rust Android
targets, then:

```bash
rustup target add aarch64-linux-android armv7-linux-androideabi \
  i686-linux-android x86_64-linux-android
npm run tauri -- android init    # first time only
npm run tauri -- android build --apk
```

For a distributable (signed) APK, configure a keystore — see
[docs/setup.md](docs/setup.md) and the signing note in
`.github/workflows/release.yml`. CI builds unsigned/debug-signed APKs
until the `ANDROID_KEYSTORE_*` secrets are provided.

### CI / releases

- `.github/workflows/ci.yml` — every push: frontend
  typecheck + tests + build, Rust `cargo check`/`cargo test`, and the
  WordPress patchset assemble + patch-apply check, with artifacts.
- `.github/workflows/release.yml` — pushing a `v*` tag builds
  Windows/Linux via `tauri-action` plus the Android APK and the
  standalone Orion-Synthexis WordPress plugin zip, attached to the
  release; running it manually
  (`workflow_dispatch`) builds all platforms and uploads artifacts
  without creating a release.

## Licensing

**StanPress Beyond is free software under the GNU General Public
License, version 2 or (at your option) any later version
(GPLv2-or-later / GPL-2.0-or-later).** Copyright (C) 2026 Stanley
Garland. See [LICENSE](LICENSE); the full GPLv2 text is at
<https://www.gnu.org/licenses/gpl-2.0.html>.

This is not a preference choice: the app embeds and patches WordPress
core, which is GPLv2-or-later, so the derivative work is distributed
under the same license.

### Credits

- [WordPress](https://wordpress.org/) — GPLv2-or-later, © the WordPress
  contributors.
- [Gutenberg](https://github.com/WordPress/gutenberg) — GPLv2-or-later,
  © the Gutenberg contributors.
- [WordPress Playground](https://wordpress.github.io/wordpress-playground/)
  — GPLv2-or-later, © Automattic and contributors.
- [Tauri](https://tauri.app/) — MIT/Apache-2.0, © the Tauri Programme.

### Trademark note

WordPress and Gutenberg are trademarks of their respective owners.
StanPress Beyond is an independent project by STANBEYOND and is **not
affiliated with, sponsored by, or endorsed by** Automattic, the
WordPress Foundation, or the WordPress project. The name describes
what the app does (beyond-the-browser WordPress editing); it does not
imply endorsement.

## Status

**v0.1.19 / Orion-Synthexis 0.6.12** (Cargo.lock build fix for v0.1.18 bump corruption; corpus MC calibration, KeimKern v0.3.18 parity; notes docs/release-notes-v0.1.19.md). **v0.1.18 / Orion-Synthexis 0.6.11** (corpus MC calibration; release builds failed on lockfile corruption, superseded by v0.1.19). **v0.1.17 / Orion-Synthexis 0.6.10** (citation-hedge format fix:
structured/short-form answers never prefixed, hedge metadata-only,
KeimKern v0.3.17 parity; MC corpus/KB gating; unicode-safe
slicing; notes in docs/release-notes-v0.1.17.md; KeimKern parity benchmark pass 1 OFF = 7,698/19,221 = 40.05% on the Rust source, not a StanPress browser score). **v0.1.16 /
Orion-Synthexis 0.6.9** (latency: inverted-index BM25,
batch MC bonuses; KeimKern parity: finalize citation stage, diverse
calculator candidate, router-after-evidence; notes in
docs/release-notes-v0.1.16.md, parity table in
docs/interconnection-parity.md). **v0.1.15 / Orion-Synthexis 0.6.8
approved for publish by Stanley 2026-12-26** (architecture interconnection: perception/MC first,
ledger+equation+LaTeX calculator, generator competition, independent
MC votes, citation drop, code oracle/repair loop; fully unified incl.
Chimera; notes in docs/release-notes-v0.1.15.md). **v0.1.14 /
Orion-Synthexis 0.6.7 approved for publish by Stanley 2026-12-26**
(CI fix: generated fixture avatar, Rust 1.97 toolchain; notes in
docs/release-notes-v0.1.14.md). **v0.1.13 / plugin 0.6.7
published 2026-12-26** (fully unified executive incl. Chimera: one candidate
selection seam with latent + citation scoring for Pseudo-AI, Chimera,
calculator grounding, knowledge base, reasoning core, code
verification with active repair/reselection, and the coding harness;
MC questions via calculator/kb paths; notes in
docs/release-notes-v0.1.13.md). **v0.1.12 / plugin 0.6.6 published
2026-12-26** (author profile importing incl. pfps, password-less local
profile selection inside WordPress, full dependency sweep to latest
stable incl. Playground 3.1.72 / Node 26 LTS / Android SDK 37; notes in
docs/release-notes-v0.1.12.md). **v0.1.11 / plugin 0.6.6 published
2026-12-26** (bug hunt A/B/C, code verification 12 mechanisms × 18
languages, remainders incl. PHP lint + widget deferral + real-browser
Worker fix, ten additions, lexical+semantic hybrid citation
verifier; notes in docs/release-notes-v0.1.11.md). **v0.1.10 /
plugin 0.6.5 released 2026-12-26** (full Chimera+TITANs+JEPA,
calculator grounding, 100M reasoning core presets Off/1B/4B/9B, six
architecture additions, frontier-gap round, weight-space programming
incl. Chimera Memory Layers; notes in
docs/release-notes-v0.1.10.md; all 9 assets verified incl. latest.json
OTA manifest). **v0.1.7 released 2026-12-20** (generic theme/plugin/style reconstruction for any static site + theme/plugin settings preservation via `.stanpress/settings.json` profile captured on publish and restored on pull/boot; notes in docs/release-notes-v0.1.7.md; all 9 assets verified incl. latest.json OTA manifest). **v0.1.6 released 2026-12-20** (site import fixed via client.run, 205 real pages, boot/import states split; notes in docs/release-notes-v0.1.6.md; all 9 assets verified incl. latest.json OTA manifest). **v0.1.5 released 2026-12-20** (Android Playground boot from APK assets, WP-first Editor with no host file selector, chunked import silent fallback; notes in docs/release-notes-v0.1.5.md; all 9 assets verified incl. signed APK passing the CI Playground-asset guard and latest.json OTA manifest). **v0.1.4 released 2026-12-20** (selective persistent pull, Orion-Synthexis 0.6.1 settings under WP Admin Plugins; notes in docs/release-notes-v0.1.4.md; all 9 assets verified incl. latest.json OTA manifest). **v0.1.3 released 2026-12-20** (private repos, site detection, zipball pull, editor page reconstruction; notes in docs/release-notes-v0.1.3.md; all 9 assets verified incl. latest.json OTA manifest). **v0.1.2 released 2026-12-20** (device-flow external browser + background-resilient polling; notes in docs/release-notes-v0.1.2.md; Release run #17 SUCCESS, all 9 assets verified incl. latest.json OTA manifest). **v0.1.1 released 2026-12-20** (native-HTTP sign-in fix, Orion-Synthexis harness 0.6.0, OTA updates, plugin zip; notes in docs/release-notes-v0.1.1.md). **v0.1.0 released 2026-12-20** —
https://github.com/PropTheRtRevDrSirStanleyG05/stanpress-beyond/releases/tag/v0.1.0
(tag-triggered Release run #12 SUCCESS, all jobs; Windows .exe,
signed Android .apk, Linux .deb + AppImage attached and verified,
sizes/SHA-256 in [docs/release-checklist.md](docs/release-checklist.md)).

Verified so far (2026-12-18):

- [x] Native WordPress core patchset on pinned WordPress 7.2
      (checksum-verified, fail-closed assembler; not a plugin)
- [x] Live Playground boot of the patched core: Gutenberg loads,
      StanPress sidebar + native wp-admin screen render,
      `stanpress/v1/health` OK (16/16 HTTP + 6/6 browser checks)
- [x] Live WordPress.org hub plugin install in the local instance
- [x] GitHub OAuth Device Flow client ID wired as built-in default
      (overridable; PAT paste under Advanced)
- [x] Full GPLv2 license text; real app icons
- [x] StanPress "S" badge logo (original artwork evoking the WP
      badge composition) on app icon, host UI, wp-admin bar, login
      screen, editor sidebar, and native StanPress screen;
      WordPress credits kept in About/footer
- [x] Local battery: tsc clean, vitest 124/124, cargo test 25/25,
      Vite build OK
- [x] CI green on GitHub Actions + artifacts-only platform builds
      (`.exe` / `.apk` / `.deb` / AppImage) proven
- [x] Self-hosted Playground bundle staging
      (`scripts/stage-playground.mjs`: pinned Playground v3.1.71
      source, patched WP 7.2 core baked into `wp-7.2.tar.zst`,
      trimmed to PHP 8.5/WP 7.2) + host boot wiring (Rust loopback
      server on deterministic 127.0.0.1:5400, fixed scope, OPFS
      persisted-site marker) + offline QA harness
      (`scripts/qa-webview.mjs`, external requests blocked)
- [x] Local folder/.zip/loose-file import + .zip/folder export with
      no GitHub account (round-trip tested: binary assets
      byte-identical, traversal rejected, vitest 138/138)
- [ ] Live GitHub pull/edit/push and Internet Archive
      login/upload/hotlink round-trips with a real account
- [x] Android release-signing keystore secret (signed release APK in v0.1.0)
- [x] Live bundled-Playground offline boot proof in Chromium
      (`scripts/qa-webview.mjs` PASS 2026-12-18: host UI + bundled
      remote.html on 127.0.0.1:5400, external requests blocked,
      Gutenberg + StanPress sidebar, S logo in admin bar/login,
      official-Website-Editor dashboard widget, native screen;
      evidence in `qa/webview/evidence.json`)
- [ ] Android WebView device check (install debug APK, open Editor)
- [x] First tagged release (v0.1.0, 2026-12-20)

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). By contributing you agree your
contributions are licensed under GPLv2-or-later.

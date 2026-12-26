# StanPress Beyond v0.1.12

App **0.1.12** (Android versionName 0.1.12 / versionCode 1012, continuing
the Tauri version-code scheme) with Orion-Synthexis plugin **0.6.6**
(unchanged this release; standalone `orion-synthexis-0.6.6.zip`). Stanley
approved publishing this release 2026-12-26.

## Author profile importing (with pfps)

Importing a static WordPress export now reconstructs its author profiles,
generically for anyone's site — not just the headline author:

- Detection from wp-json users, `/author/<slug>/` archives, bylines,
  schema.org Person/Article data, and author feeds; bio, website, and
  socials captured; duplicates merged by slug; listing pages are never
  mis-assigned to an author.
- WordPress users are created/updated with conservative inferred roles
  (captured roles preserved, the existing administrator is never
  downgraded, random passwords generated and stored nowhere), and
  imported pages are assigned to their correct author.
- **Profile pfps are preserved**: Gravatar/local/custom/remote avatars are
  classified and the exact image is kept — local pfps become media
  attachments with their exact bytes, Gravatar/remote pfps stay hotlinked
  via avatar meta, and initials appear only when a profile truly has no
  pfp (or as an offline fallback).
- Profiles ride in `.stanpress/settings.json` (authors + authorSelection)
  with **no passwords and no private emails** (public data only),
  deterministically, so an unedited publish diff stays clean; authors are
  restored before page import on pull/boot.

On Stanley's own site (read-only detection) this finds stanleyg
("StanleyG", author, Gravatar pfp, 158 assigned pages) and trentenh
("Trenten Hewitt", contributor, Gravatar pfp, 1 assigned page).

## Password-less profile selection inside WordPress

- An admin-bar "Local profile" menu and Users-screen profile cards
  (pfp, name, role) switch the current WordPress user in one tap — no
  password — and switch back to the administrator just as easily.
- New posts default to the selected author; the selection persists per
  site.
- Gated on the local Playground environment and labeled local-only: it is
  inert on any live/remote WordPress and never bypasses a real login.

## Dependency sweep — latest stable everything

Every dependency and component rechecked 2026-12-26 (full old→new table,
licenses, and held-back list in VERSIONS.md):

- WordPress Playground client/stage 3.1.71 → **3.1.72**; Vite 8.4.4 →
  8.4.6; @vitejs/plugin-react 6.3.1 → 6.4.0; npm transitive updates
  (rolldown 1.6 family and friends); npm fallback 11.21.3 → 12.2.3.
- Cargo: thiserror 2.0.24, keyring-core 1.1.1, 25 transitive updates.
- CI/toolchain: Node 24 → **26 LTS**, JDK 17 → **25 LTS**, Android SDK
  35 → 37 / build-tools 37.0.0 / NDK r30; generated Android project
  pinned (AGP 9.5.3, Gradle 9.9.4, Kotlin 2.5.0, AndroidX latest);
  Jackson 2.23.1. Dependabot gains cargo + gradle coverage.
- Already latest and unchanged: WordPress 7.2, SQLite 3.2.1, Tauri
  2.13.1 + plugins, React 19.3.1, TypeScript 7.1.2, Vitest 5.1.2.
- Held back with reasons: PHP stays 8.5 (Playground 3.1.72 offers no 8.6
  WASM build), Gutenberg stays core-bundled 24.3 (feature plugin not
  bundled by design), Tauri 3 / keyring 5 / Node 27 / AGP 9.6 / NDK r31
  are prerelease-only.

## Verification

- Author unit tests 18/18; live QA 13/13 (generic multi-author fixture,
  Users/switcher/post-as-author on phone + desktop, fresh-boot
  round-trip, unedited publish diff clean).
- Full suite **1128/1128** (64 files); production build clean;
  Playground stage v3.1.72 verified (2,465 files / 325.1 MB staged,
  patched core incl. the new authors module).

## Packages

Windows .EXE, signed Android .APK, Linux .Deb and AppImage, plus
`orion-synthexis-0.6.6.zip`, `latest.json` + signatures (9 assets).

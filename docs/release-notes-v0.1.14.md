# StanPress Beyond v0.1.14

App **0.1.14** (Android versionName 0.1.14 / versionCode 1014, continuing
the Tauri version-code scheme) with Orion-Synthexis plugin **0.6.7**
(unchanged, standalone `orion-synthexis-0.6.7.zip`). Stanley approved
publishing this release 2026-12-26.

## CI fix release (no feature changes)

CI #94 on the v0.1.13 commit failed two jobs; both root causes are
fixed here:

- **Frontend tests (author-profiles, 2 failures):** the multi-author
  test fixture references a local uploaded profile picture
  (`qa/fixtures/multi-author/public/wp-content/uploads/avatars/jane-doe.png`)
  that was never committed — binary files cannot ride the connector
  snapshot push (UTF-8 only). Like the app icons
  (`scripts/gen-icons.py`), the fixture avatar is now generated
  deterministically from source by `scripts/gen-fixture-avatars.mjs`
  (pure Node, no dependencies), wired as the `pretest` script so
  `npm test` always regenerates it, and gitignored as a build
  artifact. Author-profiles suite: 18/18.
- **Rust job:** CI pinned rustc 1.94.0, but the locked dependency
  `cargo-platform 0.3.5` requires rustc 1.97. `src-tauri/rust-toolchain.toml`
  now pins Rust 1.97.0 (latest stable; rustup honors it over the
  workflow default), and `rust-version` in
  `src-tauri/Cargo.toml` is raised 1.94 -> 1.97 so the declared
  MSRV matches the locked dependency tree.

No application or plugin code changes; Orion-Synthexis stays 0.6.7.

## Packages

Windows .EXE, signed Android .APK, Linux .Deb and AppImage, plus
`orion-synthexis-0.6.7.zip`, `latest.json` + signatures (9 assets).

# StanPress Beyond v0.1.19 / Orion-Synthexis 0.6.12

CI/release build fix on top of v0.1.18 corpus MC calibration
(KeimKern v0.3.18 parity). Fully client-side; settings in
WP Admin > Plugins; educational-AI/local-only disclosures
unchanged. No benchmark run; targeted tests only.

- Fix Cargo.lock corruption from the v0.1.18 version bump:
  a global version-string replace flipped a dispatch2 checksum
  digit (0.1.17 substring) and bumped zlib-rs 0.6.10 -> 0.6.11
  (plugin-version substring) without its checksum, breaking
  cargo check/test (CI #101) and the Linux/Windows/Android
  release builds (Release #39). Both entries restored;
  version bumps are now anchored per-file, lockfile excluded
  except the stanpress-beyond package entry.
- Includes all v0.1.18 changes: truthful corpus weight 0,
  reliability factor x0.15/x0.25, absence bonus damped x0.25,
  corpus ballot 0.10, prose-label citation protection.

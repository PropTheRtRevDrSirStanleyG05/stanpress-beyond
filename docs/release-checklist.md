# StanPress Beyond — release checklist (v0.1.0 published 2026-12-20; v0.1.1 published 2026-12-20; v0.1.2 published 2026-12-20; v0.1.3 published 2026-12-20; v0.1.4 published 2026-12-20; v0.1.5 published 2026-12-20; v0.1.6 published 2026-12-20; v0.1.7 published 2026-12-20; v0.1.8 prepared for review only; v0.1.9 prepared for review only; v0.1.10 published 2026-12-26, all 9 assets verified; v0.1.11 published 2026-12-26; v0.1.12 published 2026-12-26; v0.1.13 published 2026-12-26; v0.1.14 approved for publish by Stanley 2026-12-26; v0.1.15 approved for publish by Stanley 2026-12-26; v0.1.16 latency+parity; v0.1.17 citation-hedge format fix; v0.1.18 corpus MC calibration (builds failed, lockfile); v0.1.19 lockfile fix)

Status 2026-12-19: UI beginner pass + app-wide bug hunt + unlimited local import/export done. Release artifacts run #7 SUCCESS (all four: .EXE/.APK/.Deb/AppImage). Android keystore secrets set 2026-12-19; run #8 (50550184637) desktop/bundle SUCCESS, Android Build APK FAILED: injected signing block used java.util.Properties()/java.io.FileInputStream, unresolved in Kotlin DSL (`java` = JavaPluginExtension). Fixed in scripts/patch-android-signing.py (import + Properties().apply/inputStream, self-repairing, simulation-validated); run #9/#10 still failed (PKCS12 key password must equal store password); fixed, and run #11 (50564597131, a4fcc80) SUCCESS all jobs with signed release APK (android-apk 149,479,888 B, no debug warning) + .EXE/.Deb/AppImage. **Stanley gave the go-ahead and v0.1.0 was tagged/released 2026-12-20 (see verified assets below).**

## Artifact naming scheme

All release assets use one uniform scheme —
`StanPress.Beyond_<version>_<platform>-<arch>.<ext>`:

| Asset | Name |
|---|---|
| Windows installer | `StanPress.Beyond_<version>_x64-setup.exe` (+ `.sig`) |
| Linux .deb | `StanPress.Beyond_<version>_amd64.deb` (+ `.sig`) |
| Linux AppImage | `StanPress.Beyond_<version>_amd64.AppImage` (+ `.sig`) |
| Android APK | `StanPress.Beyond_<version>_android-arm64.apk` |
| Plugin zip | `Orion-Synthexis_<plugin-version>_wordpress.zip` |
| Updater manifest | `latest.json` (exact name required by the Tauri updater endpoint) |

(Renamed 2026-12-27; earlier releases shipped the APK as
`app-universal-release.apk`/`app-arm64-release.apk` and the plugin as
`orion-synthexis-<version>.zip`.)

## Version proposal
- App: **0.1.19** (consistent: package.json, package-lock, tauri.conf.json, Cargo.toml/lock, core VERSION, UpdatesPanel; Android versionName 0.1.19 / versionCode 1019 using the existing Tauri version-code scheme). Plugin Orion-Synthexis: **0.6.12** (stanpress-ai.php header + STANPRESS_AI_VERSION, readme.txt Stable tag + 0.6.12 changelog, asset version strings, test assertions).
- v0.1.19 notes: docs/release-notes-v0.1.19.md (Cargo.lock corruption fix + v0.1.18 corpus MC calibration, KeimKern v0.3.18 parity; fully unified incl. Chimera; settings in WP Admin > Plugins; disclosures unchanged). Packages: Windows .EXE, Android .APK, Linux .Deb and AppImage, plus Orion-Synthexis_0.6.12_wordpress.zip, latest.json + sigs.
- Publish: push, verify CI green, tag v0.1.19, tag-triggered Release workflow; verify all 9 packages attached before calling it done.

## Changelog draft (v0.1.0)
- Native WordPress core patchset (not a plugin) embedding Gutenberg/Playground offline to edit static sites.
- Local sites without GitHub: folder/.zip/blank import with **no file-count/size limits** (streaming, progress+cancel, chunked storage), export .zip/folder, Android SAF, browser File System Access, IndexedDB drafts.
- GitHub Device Flow + PAT fallback, pull, review diff, atomic push with conflict guard.
- Internet Archive: manually entered S3 access/secret keys, HTTPS IA-S3 upload + automatic hotlink, media-browser tab (local tabs kept), featured/gallery pure hotlinks.
- Full-screen WordPress editor. S-badge logo. Official-editor dashboard statement.
- Optional Orion-Synthexis plugin (the plugin is optional; inside it, Pseudo-AI/Chimera/calculator/reasoning core are stages of one unified executive — StanPress fully unified including Chimera, no GGUF tier; KeimKern Chimera is instead shared across tiers via ChimeraState): client-side for free static hosting (GitHub/Cloudflare Pages), whole-website knowledge pack + `knowledge-pack/` folder, viewer chat page with Educational AI disclosure, per-page summarize box, editor autocorrect/autofill/suggestions. GGUF/Seed AI intentionally not included.
- Beginner UI pass: welcome 1-2-3, plain labels, public-upload warning, AI privacy/undo, sticky errors, a11y/contrast/touch/mobile.
- Bug hunt: IA traversal, zip-bomb pre-scan, credential-file blocklist, secret scrubbing, XSS escaping (knowledge inline JSON, editor insert, citations), push-plan validation, IndexedDB commit semantics, workflow least-privilege, unsigned-APK tag fail-closed.

## Artifact matrix (CI, artifacts-only until release)
**Stanley's requirement (2026-12-19): the first release must include all four — Windows .EXE, Android .APK, Linux .Deb, and AppImage. No release missing any of them.**
| Platform | Artifact | Signing |
|---|---|---|
| Windows | NSIS .exe | Unsigned — SmartScreen warning; decide cert or document |
| Linux | .deb + AppImage | Unsigned |
| Android | .apk | Signed release APK proven run #11; tag builds fail closed unsigned |
| Shared | Playground bundle | — |

## Signing / distribution gaps (Stanley)
- [x] Android release keystore: created 2026-12-19, `ANDROID_KEYSTORE_*` secrets set. Stanley: back up keystore+passwords offline. Never commit keystore.
- [x] Signed APK: run #11 SUCCESS, android-apk 149,479,888 B, no debug warning.
- [ ] Windows code-signing decision (cert vs documented SmartScreen warning).
- [ ] Checksums/SBOM/provenance with release assets; Tauri updater decision (none configured — say so in notes).
- [ ] GPL source-offer/license bundle check for WP/Playground/PHP-WASM components.
- [ ] Workflow files changed locally (least-privilege) — connector cannot push `.github/workflows/*`; upload via GitHub web UI, then dispatch artifacts run for final compile proof.

## Round-trips needing Stanley (cannot be done for him)
- [ ] GitHub Device Flow sign-in + pull/edit/atomic push on a real repo (incl. private).
- [ ] Internet Archive S3-key setup + upload + hotlink + featured-image with his account.
- [ ] Android real device: install APK, SAF folder import/save-back, editor boot, fullscreen fallback (docs/android-device-test.md).
- [ ] Windows + Linux install smoke tests of actual artifacts.
- [ ] BYOK AI endpoint + MCP + hub install in packaged app — CSP may block arbitrary endpoints in Tauri build (known limitation below); decide plugin-http routing vs document.
- [ ] Knowledge-pack privacy review: everything in `knowledge-pack/` and published pages becomes public `knowledge.json`.

## Known limitations (honest)
- Pull downloads text files ≤2MB; binary/oversized/extensionless files stay remote-only, so local export of a GitHub site can omit them (push is safe). Fix queued: binary pull + missing-files report.
- Adapter push cannot delete remote files or push new binaries as bytes yet; disabling Orion-Synthexis does not remove previously pushed AI files.
- Transform round-trip can drop some head extras/asset attributes; AI page edit rebuilds document head.
- IA bridge: any JS in local WP origin can call host bridge (origin-checked, no per-session nonce yet); upload size uncapped there.
- Secret storage must use the desktop OS credential store or Android Keystore-backed keyring. No insecure file fallback; migrate a legacy file only after secure save/read verification, then remove it.
- CSP in Tauri build allows only GitHub/IA/localhost connect-src; BYOK/MCP/hub arbitrary endpoints may fail packaged while working in browser.
- Mechanism parity for Orion-Synthexis, not line-for-line/score parity. SimpleWiki corpus not bundled; knowledge pack replaces it.
- No auto-update. Windows unsigned. Android signed release APK (run #11).

## Listing copy draft
**StanPress Beyond by STANBEYOND** — Edit your static website visually with WordPress/Gutenberg, entirely on your device. Open a local folder or .zip with no account, or connect GitHub and publish with a reviewed, atomic push. Host big media free on the Internet Archive and hotlink it. Optionally add Orion-Synthexis, an Educational AI Technology developed by STANBEYOND / The Stanley Garland Institute, so your free static site has its own client-side AI chat. No live WordPress site is touched; no server to pay for. GPLv2+.

## v0.1.0 release — verified 2026-12-20
- [x] Tag v0.1.0 on 8fd5852; release published 2026-12-20T08:01:12Z:
  https://github.com/PropTheRtRevDrSirStanleyG05/stanpress-beyond/releases/tag/v0.1.0
- [x] Tag-triggered Release run #12 (50599419892) SUCCESS, all jobs
  (Stage Playground bundle, Linux deb+AppImage, Windows NSIS, Android APK; 34m 0s).
- [x] All four required packages attached to the published release
  (APK 08:35:02Z; desktop packages consolidated from the workflow draft
  by one-off run 50603352638 SUCCESS, attached 08:43:53–08:44:06Z),
  verified via GitHub API, state `uploaded`:

| Asset | Size | SHA-256 (GitHub digest) |
|---|---|---|
| `StanPress.Beyond_0.1.0_x64-setup.exe` | 82,994,610 B (79.1 MiB) | `sha256:0470dc668796bafc6262b9388fd24f69841adf21dd63db049a7cbe5fd87e8398` |
| `app-universal-release.apk` | 256,514,206 B (244.6 MiB) | `sha256:dd80352a711cac830714a6e77217a8ddd76fa1505aebba3f85a7b5917b418bfc` |
| `StanPress.Beyond_0.1.0_amd64.deb` | 127,013,604 B (121.1 MiB) | `sha256:2d4f0d00a139719e0519bcbcc1caf02dea304f24f6a2a0a636c873de0aaf066e` |
| `StanPress.Beyond_0.1.0_amd64.AppImage` | 201,681,400 B (192.3 MiB) | `sha256:d264480e666edf9d74df82eaa0e0c625b6f261145a3ca8952b8969346567a5fd` |

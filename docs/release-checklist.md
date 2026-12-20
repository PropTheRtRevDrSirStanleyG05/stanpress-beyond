# StanPress Beyond — first-release checklist (prep only, no tag yet)

Status 2026-12-19: UI beginner pass + app-wide bug hunt + unlimited local import/export done. Release artifacts run #7 SUCCESS (all four: .EXE/.APK/.Deb/AppImage). Android keystore secrets set 2026-12-19; run #8 (50550184637) desktop/bundle SUCCESS, Android Build APK FAILED: injected signing block used java.util.Properties()/java.io.FileInputStream, unresolved in Kotlin DSL (`java` = JavaPluginExtension). Fixed in scripts/patch-android-signing.py (import + Properties().apply/inputStream, self-repairing, simulation-validated); run #9 (50553816994, 7188614) and run #10 (50557911633, e44cad6, password secrets re-entered) STILL FAILED at Build APK after signing configure succeeded, no android-apk artifact — signed-in log needed for exact Gradle error; password re-entry did not resolve it. **Do not tag/release until Stanley says gaps are ironed out.**

## Version proposal
- App: **0.1.0** (already consistent: package.json, tauri.conf.json, Cargo.toml, core VERSION). Plugin Orion-Synthexis: 0.4.1.
- Before tagging: add tag-vs-version gate in release.yml (tag must equal app version), set Android `versionCode` (currently defaults to 1) and bump per release.

## Changelog draft (v0.1.0)
- Native WordPress core patchset (not a plugin) embedding Gutenberg/Playground offline to edit static sites.
- Local sites without GitHub: folder/.zip/blank import with **no file-count/size limits** (streaming, progress+cancel, chunked storage), export .zip/folder, Android SAF, browser File System Access, IndexedDB drafts.
- GitHub Device Flow + PAT fallback, pull, review diff, atomic push with conflict guard.
- Internet Archive: xauth sign-in, upload + automatic hotlink, media-browser tab (local tabs kept), featured/gallery pure hotlinks.
- Full-screen WordPress editor. S-badge logo. Official-editor dashboard statement.
- Optional Orion-Synthexis plugin: Chimera + Pseudo-AI client-side for free static hosting (GitHub/Cloudflare Pages), whole-website knowledge pack + `knowledge-pack/` folder, viewer chat page with Educational AI disclosure, per-page summarize box, editor autocorrect/autofill/suggestions. GGUF/Seed AI intentionally not included.
- Beginner UI pass: welcome 1-2-3, plain labels, public-upload warning, AI privacy/undo, sticky errors, a11y/contrast/touch/mobile.
- Bug hunt: IA traversal, zip-bomb pre-scan, credential-file blocklist, secret scrubbing, XSS escaping (knowledge inline JSON, editor insert, citations), push-plan validation, IndexedDB commit semantics, workflow least-privilege, unsigned-APK tag fail-closed.

## Artifact matrix (CI, artifacts-only until release)
**Stanley's requirement (2026-12-19): the first release must include all four — Windows .EXE, Android .APK, Linux .Deb, and AppImage. No release missing any of them.**
| Platform | Artifact | Signing |
|---|---|---|
| Windows | NSIS .exe | Unsigned — SmartScreen warning; decide cert or document |
| Linux | .deb + AppImage | Unsigned |
| Android | .apk | Debug until keystore secrets set; tag builds now fail closed unsigned |
| Shared | Playground bundle | — |

## Signing / distribution gaps (Stanley)
- [x] Android release keystore: created 2026-12-19, `ANDROID_KEYSTORE_*` secrets set. Stanley: back up keystore+passwords offline. Never commit keystore.
- [ ] Signed APK still failing: runs #9/#10 Build APK failed post-signing-configure (passwords re-entered before #10); read signed-in log, fix, re-run artifacts, confirm signed APK + no debug warning.
- [ ] Windows code-signing decision (cert vs documented SmartScreen warning).
- [ ] Checksums/SBOM/provenance with release assets; Tauri updater decision (none configured — say so in notes).
- [ ] GPL source-offer/license bundle check for WP/Playground/PHP-WASM components.
- [ ] Workflow files changed locally (least-privilege) — connector cannot push `.github/workflows/*`; upload via GitHub web UI, then dispatch artifacts run for final compile proof.

## Round-trips needing Stanley (cannot be done for him)
- [ ] GitHub Device Flow sign-in + pull/edit/atomic push on a real repo (incl. private).
- [ ] Internet Archive xauth login + upload + hotlink + featured-image with his account.
- [ ] Android real device: install APK, SAF folder import/save-back, editor boot, fullscreen fallback (docs/android-device-test.md).
- [ ] Windows + Linux install smoke tests of actual artifacts.
- [ ] BYOK AI endpoint + MCP + hub install in packaged app — CSP may block arbitrary endpoints in Tauri build (known limitation below); decide plugin-http routing vs document.
- [ ] Knowledge-pack privacy review: everything in `knowledge-pack/` and published pages becomes public `knowledge.json`.

## Known limitations (honest)
- Pull downloads text files ≤2MB; binary/oversized/extensionless files stay remote-only, so local export of a GitHub site can omit them (push is safe). Fix queued: binary pull + missing-files report.
- Adapter push cannot delete remote files or push new binaries as bytes yet; disabling Orion-Synthexis does not remove previously pushed AI files.
- Transform round-trip can drop some head extras/asset attributes; AI page edit rebuilds document head.
- IA bridge: any JS in local WP origin can call host bridge (origin-checked, no per-session nonce yet); upload size uncapped there.
- Secret fallback storage is base64-obfuscated file when OS keyring unavailable (Android app-private OK; Windows ACL/DPAPI pending); warning surfacing pending.
- CSP in Tauri build allows only GitHub/IA/localhost connect-src; BYOK/MCP/hub arbitrary endpoints may fail packaged while working in browser.
- Mechanism parity for Orion-Synthexis, not line-for-line/score parity. SimpleWiki corpus not bundled; knowledge pack replaces it.
- No auto-update. Windows unsigned. Android debug APK until keystore.

## Listing copy draft
**StanPress Beyond by STANBEYOND** — Edit your static website visually with WordPress/Gutenberg, entirely on your device. Open a local folder or .zip with no account, or connect GitHub and publish with a reviewed, atomic push. Host big media free on the Internet Archive and hotlink it. Optionally add Orion-Synthexis, an Educational AI Technology developed by STANBEYOND / The Stanley Garland Institute, so your free static site has its own client-side AI chat. No live WordPress site is touched; no server to pay for. GPLv2+.

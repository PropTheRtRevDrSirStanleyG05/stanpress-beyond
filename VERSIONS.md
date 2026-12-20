# StanPress Beyond — Pinned Versions

Checked **2026-12-18**. Rule: absolute latest **stable**; prereleases (Tauri 3.0 alphas,
Playground `next`, TS `next`/`beta`/`rc`) are listed only as excluded, never pinned.
npm = `npm view <pkg> version` (+ `peerDependencies`/`engines`/`dist-tags`);
crates = `cargo info <crate>@<major>` (plain `cargo search`/`cargo info` returns the
3.0.0-alpha line for Tauri — do not use it for pinning).

| Component | Pinned version | Source | Checked 2026-12-18 |
|---|---|---|---|
| WordPress (core base for patchset) | 7.2 ("Vince", released 2026-12-08) | https://wordpress.org/documentation/wordpress-version/version-7-2/ | yes |
| WordPress download | `https://wordpress.org/wordpress-7.2.zip` (also `.tar.gz`; `https://wordpress.org/latest.zip` floats — do not pin to it) | wordpress.org release archive pattern; version-check API below | yes |
| WordPress checksum source | Per-file MD5: `https://api.wordpress.org/core/checksums/1.0/?version=7.2&locale=en_US`; version check: `https://api.wordpress.org/core/version-check/1.7/` | https://codex.wordpress.org/WordPress.org_API ; https://developer.wordpress.org/reference/functions/get_core_checksums/ | yes |
| SQLite Database Integration (feature plugin, Playground DB layer) | 3.2.1 (2026-12-10; tested up to WP 7.1.5 per directory — see risk note) | https://wordpress.org/plugins/sqlite-database-integration/ | yes |
| PHP in Playground (default / latest stable offered) | 8.5 (Query API default `php=8.5`; accepted: 7.4, 8.0–8.5, `latest`, `next`) | https://developer.wordpress.org/playground/developers/apis/query-api/ | yes |
| WordPress Playground source (self-hosted bundle, scripts/stage-playground.mjs) | tag v3.1.71 (commit 8a75b8b) | github.com/WordPress/wordpress-playground tags | yes |
| npm (Playground build fallback, engines require >= 11.16) | 11.21.3 (latest 11.x; system npm 10.9.4 too old) | `npm view npm dist-tags` | yes |
| @wp-playground/client | 3.1.71 | `npm view @wp-playground/client version` (dist-tags: latest 3.1.71, next 0.7.10) | yes |
| @php-wasm/web | 3.1.71 | `npm view @php-wasm/web version` | yes |
| @wp-playground/blueprints | 3.1.71 | `npm view @wp-playground/blueprints version` | yes |
| @tauri-apps/api | 2.13.0 (next: 3.0.0-alpha.4 — excluded) | `npm view @tauri-apps/api version dist-tags` | yes |
| @tauri-apps/cli | 2.13.1 | `npm view @tauri-apps/cli version` | yes |
| tauri (crate) | 2.13.1 (latest overall 3.0.0-alpha.7 — excluded; MSRV 1.92) | `cargo info tauri@2` | yes |
| tauri-build (crate) | 2.8.1 (alpha 3.0.0-alpha.5 excluded) | `cargo info tauri-build@2` | yes |
| @tauri-apps/plugin-opener / tauri-plugin-opener | 2.7.3 / 2.7.3 | npm view / `cargo info tauri-plugin-opener@2` | yes |
| @tauri-apps/plugin-dialog / tauri-plugin-dialog | 2.9.0 / 2.9.0 (crate MSRV 1.94) | npm view / cargo info @2 | yes |
| @tauri-apps/plugin-fs / tauri-plugin-fs | 2.8.0 / 2.8.0 (MSRV 1.94) | npm view / cargo info @2 | yes |
| @tauri-apps/plugin-http / tauri-plugin-http | 2.10.0 / 2.10.0 (MSRV 1.94) | npm view / cargo info @2 | yes |
| @tauri-apps/plugin-store / tauri-plugin-store | 2.5.1 / 2.5.1 | npm view / cargo info @2 | yes |
| @tauri-apps/plugin-os / tauri-plugin-os | 2.4.0 / 2.4.0 | npm view / cargo info @2 | yes |
| @tauri-apps/plugin-shell / tauri-plugin-shell | 2.6.0 / 2.6.0 | npm view / cargo info @2 | yes |
| @tauri-apps/plugin-process / tauri-plugin-process | 2.4.0 / 2.4.0 | npm view / cargo info @2 | yes |
| @tauri-apps/plugin-updater / tauri-plugin-updater | 2.14.1 / 2.14.1 (MIT OR Apache-2.0; checked 2026-12-20) | npm view / cargo info @2 | yes |
| @tauri-apps/plugin-notification / tauri-plugin-notification | 2.8.1 / 2.8.1 | npm view / cargo info @2 | yes |
| fflate (zip import/export, MIT) | 0.8.4 | `npm view fflate version license` (checked 2026-12-19) | yes |
| tauri-plugin-android-fs (crate, Android SAF folder import/export, MIT OR Apache-2.0) | 31.0.1 | `cargo info tauri-plugin-android-fs` (checked 2026-12-19) | yes |
| tauri-plugin-android-fs-api (npm JS bindings, MIT OR Apache-2.0; must match crate exactly) | 31.0.1 | `npm view tauri-plugin-android-fs-api version license` (checked 2026-12-19) | yes |
| fake-indexeddb (dev-only test double, Apache-2.0) | 6.2.9 | `npm view fake-indexeddb version license` (checked 2026-12-19) | yes |
| react | 19.3.1 | `npm view react version` | yes |
| react-dom | 19.3.1 | `npm view react-dom version` | yes |
| vite | 8.4.4 (engines node `^20.19.0 \|\| >=22.12.0`) | `npm view vite version peerDependencies engines` | yes |
| @vitejs/plugin-react | 6.3.1 (peer: vite `^8.0.0`) | `npm view @vitejs/plugin-react version peerDependencies` | yes |
| typescript | 7.1.2 (next: 7.2.0-dev — excluded) | `npm view typescript version dist-tags` | yes |
| vitest | 5.1.2 (peer: vite `^6.4.0 \|\| ^7.0.0 \|\| ^8.0.0`; engines node `^22.12.0 \|\| ^24.0.0 \|\| >=26.0.0`) | `npm view vitest version peerDependencies engines` | yes |
| jsdom | 31.3.0 | `npm view jsdom version` | yes |
| happy-dom | 21.0.4 | `npm view happy-dom version` | yes |
| @types/react | 19.3.4 | `npm view @types/react version` | yes |
| @types/react-dom | 19.3.0 | `npm view @types/react-dom version` | yes |
| @types/node | 26.6.12 (satisfies vite `^20.19.0 \|\| >=22.12.0` and vitest `^22.0.0 \|\| >=24.0.0` peers) | `npm view @types/node version` | yes |
| serde | 1.0.230 | `cargo info serde@1` / cargo search | yes |
| serde_json | 1.0.157 | cargo info / cargo search | yes |
| tokio | 1.54.2 | `cargo info tokio@1` | yes |
| reqwest | 0.13.5 | `cargo info reqwest@0.13` | yes |
| keyring | 4.2.0 | `cargo info keyring@4` | yes |
| anyhow | 1.0.105 | cargo info | yes |
| thiserror | 2.0.21 | cargo info | yes |
| base64 | 0.23.1 | cargo info | yes |
| sha2 | 0.11.3 | cargo info | yes |
| futures-util | 0.3.34 | cargo info | yes |
| actions/checkout | v7.0.1 (use `@v7`) | GitHub releases via search 2026-12-18; https://tauri.app/distribute/pipelines/github/ uses `@v7` | yes |
| actions/setup-node | v7.2.0 (use `@v7`) | GitHub releases via search 2026-12-18 (v7.2.0 referenced 2026-12-16/17) | yes |
| actions/setup-java | v6.3.0 (use `@v6`) | GitHub releases via search 2026-12-18 | yes |
| dtolnay/rust-toolchain | `@stable` (branch ref, no semver release to pin; add `targets:` as needed) | https://tauri.app/distribute/pipelines/github/ | yes |
| Swatinem/rust-cache | v2.9.3 (use `@v2`) | GitHub releases via search 2026-12-18 | yes |
| tauri-apps/tauri-action | v1 (action-v1.0.0 line; use `@v1`) | https://tauri.app/distribute/pipelines/github/ ; tauri-action README | yes |
| actions/upload-artifact | v7.0.2 (use `@v7`) | GitHub releases via search 2026-12-18 | yes |
| actions/download-artifact | v8.0.2 (use `@v8`; pairs with upload-artifact v7) | GitHub releases via search 2026-12-18 | yes |
| Node.js (build env) | v24.22.1 present; Playground client engines: node `>=24.18.0`, npm `>=11.16.0` | `node -v`; `npm view @wp-playground/client engines` | yes |
| Rust (build env) | rustc/cargo 1.100.1 present (`~/.cargo/bin`, not on default PATH) | `cargo --version` | yes |

## Incompatibility / risk flags

1. **Tauri 3.0 is alpha only** (crate 3.0.0-alpha.7, api 3.0.0-alpha.4, plugins
   3.0.0-alpha.3/4). Latest *stable* is the 2.13 line above. `cargo add tauri`
   without `@2` / a `2` version req would pull alpha — Cargo.toml must say `tauri = "2.13.1"`.
2. **@tauri-apps/api 2.13.0 vs cli/crate 2.13.1** — patch skew is upstream's own
   (api had no 2.13.1 at check time); expected, not a mismatch to "fix".
3. **npm engine**: local npm 10.9.4 < @wp-playground/client engines npm `>=11.16.0`
   (node 24.22.1 satisfies `>=24.18.0`). Expect EBADENGINE warnings; upgrade npm
   (`npm i -g npm@latest`) in CI/dev before treating warnings as failures.
4. **TypeScript 7.1.2**: @vitejs/plugin-react 6.3.1 declares no typescript peer
   (peers are vite/oxc/babel only), so no peer conflict; but TS 7 is a new major —
   any tool that embeds the TS compiler API (linters, codegen) must be checked
   separately. Vite/esbuild transpile without typechecking; run `tsc --noEmit` as its own gate.
5. **Vite 8 + plugin-react 6**: peer `vite ^8.0.0` satisfied by 8.4.4. Vitest 5.1.2
   peer includes vite `^8.0.0`. jsdom/happy-dom peers are `*`. No peer conflicts found.
6. **@types/node 26.6.12 vs Node 24 runtime**: types are newer than the runtime —
   fine for peers, but don't use Node 26-only APIs; consider `types` scoping if
   phantom-API errors appear. (Pin stays latest per spec.)
7. **SQLite integration 3.2.1 "tested up to WP 7.1.5"** while core pin is WP 7.2 —
   directory metadata lags; Playground bundles its own SQLite setup. Verify boot
   on WP 7.2 + PHP 8.5 on device; do not downgrade WP for the metadata line.
8. **Playground `preferredVersions.wp`** accepts only the last several major WP
   versions / `latest`/`beta`/`nightly` (docs example list lags releases). Pinning
   `wp: "7.2"` in a *remote* (playground.wordpress.net) runtime may be rejected
   until that runtime ships it — another reason to self-host/bundle (see research notes).
9. **reqwest 0.13 / keyring 4 / base64 0.23 / sha2 0.11** are post-1.0-style breaking
   majors relative to older tutorials (reqwest 0.12, keyring 3, base64 0.22, sha2 0.10).
   Write against current docs.rs, not memory. tauri-plugin-http 2.10 already depends
   on reqwest internally — check feature/TLS provider duplication (rustls) in Cargo tree.
10. **Actions majors**: checkout/setup-node/upload-artifact are Node-24-native majors
    (v7); old `@v4` snippets in most Tauri tutorials are stale. tauri-action is `@v1`,
    not `@v0`. setup-java v6.3.0 made the Java problem matcher opt-in.

## StanPress AI plugin (2026-12-19)

No new dependencies. The optional bundled plugin
(`wordpress/plugins/stanpress-ai/`, inactive by default) is
dependency-free web-standard JavaScript + PHP: BM25, HDC
hypervectors, CfC and DEQ mechanisms ported from Synthexis KeimKern
Studio (MIT, Stanley Garland; `pseudo_ai.rs` / `pseudo_brain.rs` /
`gpu_pseudo.rs` CPU reference formulas). No WASM toolchain: compiling
the full Synthexis crate (GPU/GGUF/native deps) to WASM is not
feasible for a static page, so the portable subset is a faithful JS
port. Tranche 2 (2026-12-19, plugin 0.2.0): core engine 52,484 B +
lazy reasoning module 33,555 B (Titans/ESN+RLS/hypernetwork/JEPA-MCTS/
calibration/self-consistency/MC in core; math/sketches/Dung/d-sep/
Nash/Shapley/Bayes/CSP/graph/GatedDelta/ROSA/StateMatrix/SuLoRA in
the lazy module). Full mechanism ledger: docs/stanpress-ai-port.md.
WASM re-evaluated and declined with measurements there.

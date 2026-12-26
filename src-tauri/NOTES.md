# StanPress Beyond — Tauri shell notes

GPL-2.0-or-later. Bundle id `com.stanbeyond.stanpressbeyond`, product name
"StanPress Beyond", version 0.1.0. Frontend dist `../dist`, devUrl
`http://localhost:1420`.

## Rust support

The minimum supported Rust version (MSRV) is 1.94, declared by
`Cargo.toml`. CI runs the locked Rust check and test suite on Rust 1.94.0;
release builds use the latest stable toolchain.

## Pinned versions (exact, verified 2026-12-26)

Latest *stable* everything. Note: crates.io also lists `tauri 3.0.0-alpha.*`
— alpha, deliberately not used; the task pins the stable 2.x line.

| crate | version | | crate | version |
|---|---|---|---|---|
| tauri | 2.13.1 | | serde | 1.0.230 |
| tauri-build | 2.8.1 | | serde_json | 1.0.157 |
| tauri-plugin-opener | 2.7.3 | | tokio | 1.55.0 |
| tauri-plugin-dialog | 2.9.0 | | reqwest (rustls, stream) | 0.13.5 |
| tauri-plugin-fs | 2.8.0 | | futures-util | 0.3.34 |
| tauri-plugin-http | 2.10.0 | | anyhow | 1.0.105 |
| tauri-plugin-store | 2.5.1 | | thiserror | 2.0.24 |
| tauri-plugin-os | 2.4.0 | | keyring (desktop only) | 4.2.0 |
| tauri-plugin-android-fs (Android) | 31.0.1 | | keyring-core (Android) | 1.1.1 |
| tauri-plugin-shell | 2.6.0 | | base64 | 0.23.1 |
| tauri-plugin-process | 2.4.0 | | | |

Tokio 1.55.0 is pinned in the manifest. It has MSRV 1.85 unless
`parking_lot` 0.13 is enabled; that feature is not enabled here.
The project's MSRV remains Rust 1.94 (driven by tauri-plugin-dialog/
fs/http). Release builds use latest stable Rust (1.101.0 at the
2026-12-26 dependency sweep); CI also checks the 1.94.0 MSRV.

Plugin versions match the `@tauri-apps/plugin-*` JS dependencies. Shell and
process plugins are registered because the frontend depends on their JS
packages; the capability file only grants `shell:allow-open` (no arbitrary
command execution from the webview — MCP stdio goes through the Rust
command below).

## Frontend contract (invoke commands)

All commands are registered in `src/lib.rs`; argument names are camelCase
from JS (`filePath`, `remoteFilename`, `accessKey`, …).

- `secret_get({key}) -> string|null`, `secret_set({key, value})`,
  `secret_delete({key}) -> bool`. Keys: `[A-Za-z0-9._-]{1,128}`
  (e.g. `github.token`, `ia.accessKey`, `ia.secretKey`).
- `ia_upload_file({filePath, identifier, remoteFilename?, accessKey,
  secretKey, metadata?}) -> {url, detailsUrl, status, identifier, filename,
  bytesUploaded}`. Streams the file in 256 KiB chunks (never whole-file in
  RAM) via `PUT https://s3.us.archive.org/<identifier>/<file>` with
  `Authorization: LOW <access>:<secret>`, `x-amz-auto-make-bucket: 1`, and
  `metadata` entries as `x-amz-meta-*` headers (non-ASCII values `uri()`-encoded per IA convention). Emits
  `ia-upload-progress` events `{identifier, filename, sent, total, percent}`.
  The identifier must already be valid (lowercase `[a-z0-9._-]`, 5–100
  chars); use `ia_sanitize_identifier({input}) -> string` to derive one
  from a site title first.
- `mcp_stdio_start({command, args?, env?, cwd?}) -> {pid, command}`,
  `mcp_stdio_send({message})`, `mcp_stdio_stop() -> bool`. Desktop only —
  on Android/iOS start returns a clear error (use HTTP/SSE MCP there).
  Also implemented, matching `src/lib/mcp.ts` `StdioMcpTransport` exactly:
  `mcp_stdio_request({server, payload}) -> string` (JSON-RPC response line,
  120 s timeout), `mcp_stdio_notify({server, payload})`,
  `mcp_stdio_close({server}) -> bool`, where `server` is the lib
  `McpServerConfig` (`{id, name, transport, command, args, env, …}`).
  Children are keyed by `server.id`, spawned lazily on first use, kept
  alive across requests, and all killed on app exit. Server stdout
  JSON-RPC messages arrive as `mcp-stdio-message` events (payload = the
  message object); stderr lines as `mcp-stdio-stderr` `{line}`; stdout EOF
  as `mcp-stdio-closed` `{command, pid}`. The child is killed and reaped on
  stop, on replacement, and on app exit — no lingering processes. (Only the
  direct child is killed; grandchildren an MCP server spawns itself are its
  own responsibility. On Unix the child gets its own process group.)
- `playground_server_start({root?}) -> {baseUrl, root, running}`,
  `playground_server_stop() -> bool`, `playground_server_status()`.
  Serves bundled Playground assets from `127.0.0.1:<ephemeral>` with
  `Cross-Origin-Opener-Policy: same-origin`,
  `Cross-Origin-Embedder-Policy: require-corp` (cross-origin isolation →
  SharedArrayBuffer for PHP-WASM, Service Worker secure context — this is
  what makes Playground viable in the Android WebView), range requests,
  and a path-traversal + symlink-escape guard. Without `root`, discovery
  checks `<resourceDir>/playground`, `<resourceDir>/wordpress`,
  `<appDataDir>/playground`, then dev-layout `../playground`,
  `../wordpress/build` (first containing `index.html`). Embed
  `baseUrl` in an iframe with `allow="cross-origin-isolated"`.
  Idempotent for the same root; aborted on app exit.
- `open_external({url})` — http/https/mailto only.
- `app_info() -> {name, version, identifier, platform, arch, debug,
  mcpStdioSupported, secretBackend}`.
- `pick_file({filters?}) -> string|null`, `pick_files({filters?}) ->
  string[]`; `filters: [{name, extensions: ["png", …]}]`. Picked paths are
  granted to the fs-plugin scope by the dialog plugin.

## Secret storage

- Desktop: OS credential store via the keyring backend (Windows Credential
  Manager / macOS Keychain / Linux Secret Service), service
  `com.stanbeyond.stanpressbeyond`. There is no insecure file fallback.
- Android: Android Keystore-backed keyring via
  `android-native-keyring-store` 2.0.0 using `keyring-core` 1.x. There is
  no insecure file fallback. One-time legacy file migration is permitted
  only after secure save/read verification, and the old file is removed
  after migration succeeds.

## Bundling / resources

`tauri.conf.json` bundle targets: `nsis`, `deb`, `appimage` (APK comes from
`tauri android build`; `bundle.android.minSdkVersion` is 24). There is no
plain-binary *portable* Windows exe: it would ship without the bundled
WordPress/Playground resources, so the NSIS installer is the Windows
artifact.

Resources map `resources/wordpress/` → `wordpress/` and
`resources/playground/` → `playground/` in the bundle. This is deliberate:
tauri-build *fails the build* (`resource path ... doesn't exist`) when a
resources path is missing, so pointing at `../wordpress/build/` /
`../playground/` would break `cargo check`/`cargo test` on any checkout
where those sibling outputs have not been assembled yet. The in-tree
`resources/{wordpress,playground}/` directories always exist (placeholder
README inside), and **CI/release must copy the real assembled WordPress
build into `src-tauri/resources/wordpress/` and the Playground web assets
into `src-tauri/resources/playground/` before `tauri build`** — otherwise
the bundle ships only the placeholder READMEs. (Equivalently, a release
pipeline that assembles `../wordpress/build` + `../playground` first may
repoint the `resources` map at those paths.) At runtime the Playground
server looks in `<resourceDir>/playground` first, matching this map; in
dev it also finds `../playground` / `../wordpress/build` directly.

Icons in `icons/` are the real StanPress mark (white S + amber chevron on
a navy rounded square), rendered deterministically by
`scripts/gen-icons.py` (pure-stdlib SDF renderer) at 32/128/256/512 px +
multi-size `.ico`. The PNG/ICO binaries are not in the repo (connector
pushes are UTF-8-only); CI regenerates them before building. Keep the
same file names/sizes if replacing (512×512 `icon.png` is what
`tauri android init` derives Android icons from).

## Capabilities / CSP

`capabilities/default.json` is least-privilege for the main window:
`core:default` + event listen/unlisten, dialog/fs/store/os/opener/process
defaults, `shell:allow-open` only, and `http:default` scoped to
`api.github.com`, `github.com`, `*.githubusercontent.com`, `archive.org`,
`*.archive.org`, and `127.0.0.1`/`localhost` (Playground). BYOK AI provider
endpoints are *not* pre-allowed — when the AI layer lands, either add its
provider origins here or route those calls through Rust; do not widen to
`*`. The CSP in `tauri.conf.json` mirrors the same origins, allows
`'wasm-unsafe-eval'` (PHP-WASM), blob workers, and framing the localhost
Playground server. Asset protocol is enabled scoped to
`$HOME/**`, `$APPDATA/**`, `$RESOURCE/**` for local media previews.

## Tests

`cargo test` (in `src-tauri/`; needs `../dist` to exist because the default
`custom-protocol` feature embeds it — build the frontend first, or use
`cargo test --no-default-features`): 24 tests. Unit tests in `src/logic.rs` cover the IA
identifier sanitizer/validator, IA request builder (incl. header-injection
rejection), MCP JSON-RPC framing + line buffer, static-server path guard
(traversal, percent-encoded traversal, backslashes, NUL), range parsing,
external-URL allowlist, and the file secret store (roundtrip, bad keys,
no-plaintext-on-disk, 0600 mode on Unix), plus a live-socket test of the
Playground server (COOP/COEP headers, traversal 403, range 206).

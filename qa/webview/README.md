# qa/webview — offline WebView boot QA

`scripts/qa-webview.mjs` proves the shipping boot path works **fully
offline**: the host UI (the `dist/` build Tauri serves in the real app)
boots the self-hosted Playground bundle from a loopback server that
mirrors the Rust one, and Gutenberg + the StanPress sidebar come up with
every other external request blocked.

## Run

```sh
npm run build                 # host UI -> dist/
node scripts/qa-webview.mjs   # bundle defaults to src-tauri/resources/playground
```

Options: `--bundle <dir>`, `--dist <dir>`, `--out <dir>` (default
`qa/webview`), `--timeout-ms <n>` (default `300000`, the budget for the
Playground boot poll after clicking **Start Gutenberg editor**).

Prerequisites: the staged bundle must contain `remote.html` (otherwise
the script fails gracefully with that message in `evidence.json` — it
never falls back to playground.wordpress.net), `dist/index.html` must
exist, and `qa/tools/` must hold `playwright-core` plus the headless
Chromium shell (see the header of `scripts/qa-screenshots.mjs`). No
other dependencies.

## How it works

- **Bundle server** on `http://127.0.0.1:5400/` serves `--bundle` with
  the exact Rust loopback headers on every response (including errors):
  `Cross-Origin-Opener-Policy: same-origin`,
  `Cross-Origin-Embedder-Policy: require-corp`,
  `Cross-Origin-Resource-Policy: cross-origin`,
  `Access-Control-Allow-Origin: *`, `Cache-Control: no-cache`,
  `Connection: close`; correct `application/wasm` MIME and single-range
  (`206`) support included.
- **Host server** on `http://127.0.0.1:47820/` serves `--dist` plainly,
  with SPA fallback to `index.html`.
- **Route interception** allows only the two loopback origins plus
  `data:`/`blob:`/`about:`. `api.github.com` is mocked (CORS preflight,
  `GET /user`, branch ref, recursive tree, file contents) with a
  one-page static site (`index.html`). **Every other external request**
  (wordpress.org, playground.wordpress.net, downloads.wordpress.org,
  gravatar, fonts, …) is aborted and recorded. A separate request
  listener cross-checks that nothing external slipped through unblocked
  (e.g. via a service worker).
- **UI drive** (labels from `src/components/`): seeds
  `localStorage["stanpress-beyond:sites"]` and
  `window.__STANPRESS_PLAYGROUND_REMOTE_URL__ =
  http://127.0.0.1:5400/remote.html` via init script, then clicks
  **GitHub** in the sidebar, fills `#github-pat`, clicks **Connect with
  token**, clicks **Editor**, clicks **Pull site now**, then **Start
  Gutenberg editor** on the (default) Gutenberg tab.
- **Boot poll**: every 2s it inspects all frames for the
  `remote.html` frame, the nested `scope:stanpress-beyond` WordPress
  frame, Gutenberg editor DOM (`.block-editor`, `.edit-post-layout`,
  `iframe[name="editor-canvas"]`, …), and the visible StanPress
  complementary panel containing `Static site`, `Save path`, and
  `Export HTML` controls. It opens the StanPress sidebar and dismisses
  the Gutenberg pattern or welcome-tour modal once, if needed. It also
  reads `crossOriginIsolated` in the remote frame and service-worker
  registrations where readable.

## Outputs (in `--out`, default `qa/webview/`)

- `evidence.json` — `pass`, per-check booleans, `externalRequestsBlocked`,
  `externalRequestsAllowed`, `mockedGithubRequests`, console/page
  errors, frame URLs, `crossOriginIsolatedRemote`,
  `serviceWorkerRegistrations`, timings. Written even on failure.
- `editor-host.png` — host UI after pull, before boot.
- `editor-gutenberg.png` — full page after the boot poll (or on error).

## Pass criteria

Exit `0` only if **Gutenberg editor DOM** and the **open StanPress
sidebar with its static-site controls visible** checks pass **and zero
external requests were allowed** (mocked GitHub and loopback excepted).
The blocked list may be non-empty — judge it in
`evidence.json`: a blocked `playground.wordpress.net`/`wordpress.org`
request that boot actually needed is a bundle-staging bug even if the
editor happened to come up; the script flags those in `warnings`.

## Troubleshooting

- *"Playground bundle not staged"* — stage the bundle so
  `<bundle>/remote.html` exists, or pass `--bundle`.
- *"Host UI build missing"* — run `npm run build`.
- *Port in use* — something already owns 47820/5400 (a running app or a
  previous QA run); stop it first. The bundle port is deliberately the
  shipping one, since OPFS persistence is origin-keyed.
- *Boot timeout* — check `evidence.json` (`frames`, `bootErrorText`,
  `consoleErrors`, `externalRequestsBlocked`) and
  `editor-gutenberg.png`; raise `--timeout-ms` on slow machines.

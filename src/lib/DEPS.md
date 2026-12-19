# src/lib dependencies

Checked against npm `latest` on 2026-12-18. `src/lib` itself has **zero
runtime dependencies** — everything below is either dynamically imported by
the app shell or dev-only. No React in lib.

## Runtime (app shell installs; lib imports dynamically/guarded)

| Package | Latest checked | Used by | Notes |
|---|---|---|---|
| `@wp-playground/client` | 3.1.71 | `playground.ts` `loadPlaygroundClient()` | Dynamic indirect-specifier import; lib defines structural types so tests don't need it. Verify blueprint step names against this version when wiring the UI. |
| `@tauri-apps/api` | 2.13.0 | shell provides `invoke` to `storage.ts` / `mcp.ts` | Lib only takes an injected `TauriInvoke` function type. |
| `@tauri-apps/plugin-store` | 2.5.1 | `storage.ts` `TauriStore` | Dynamic indirect-specifier import, guarded; falls back to localStorage/memory outside Tauri. |

## Dev / test only

| Package | Latest checked | Used by |
|---|---|---|
| `vitest` | 5.1.2 | `src/lib/__tests__/*.test.ts` |
| `jsdom` | 31.3.0 | `transform.test.ts` via `// @vitest-environment jsdom` (provides DOMParser) |
| `typescript` | 7.1.2 | strict typecheck of lib (`strict: true`, target ES2022, moduleResolution bundler) |
| `@types/node` | 26.6.12 | tests use `Buffer` for base64 fixtures |

## Suggested package.json additions (coordinator owns package.json)

```json
{
  "dependencies": {
    "@tauri-apps/api": "^2.13.0",
    "@tauri-apps/plugin-store": "^2.5.1",
    "@wp-playground/client": "^3.1.71"
  },
  "devDependencies": {
    "@types/node": "^26.6.12",
    "jsdom": "^31.3.0",
    "typescript": "^7.1.2",
    "vitest": "^5.1.2"
  },
  "scripts": {
    "test": "vitest run src/lib/__tests__",
    "typecheck": "tsc --noEmit --strict --target es2022 --module esnext --moduleResolution bundler --lib es2022,dom,dom.iterable src/lib/index.ts"
  }
}
```

## Rust-side contract expected by lib

- Tauri commands `secret_get {key} -> string|null`, `secret_set {key, value}`,
  `secret_delete {key}` backed by OS keyring / encrypted store.
- Tauri commands `mcp_stdio_request {server, payload} -> string` (JSON-RPC
  response line), `mcp_stdio_notify {server, payload}`,
  `mcp_stdio_close {server}` — desktop only.
- A GitHub OAuth App `client_id`: the built-in public default
  `DEFAULT_GITHUB_CLIENT_ID` (registered "StanPress Beyond" app, Device
  Flow, no secret), overridable via settings
  (`AppSettings.githubClientId`; blank = built-in default).
  `resolveGithubClientId()` in `github.ts` applies the override rule.

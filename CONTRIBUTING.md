# Contributing to StanPress Beyond

Thanks for helping. StanPress Beyond by STANBEYOND is free software
under **GPLv2-or-later**; by contributing, you agree your contributions
are licensed under the same terms.

## Ground rules

- **Static sites only.** Static GitHub sites only — purely a
  static-website workflow.
- **Native core patchset, not a plugin.** WordPress integration lives
  in `wordpress/patches/` and is applied to pristine upstream core by
  `wordpress/scripts/assemble.mjs`. Don't add a WordPress plugin to
  work around something that belongs in the patchset — patch core.
- **Latest stable dependencies and Actions.** Use their latest stable
  releases. Dependabot proposes weekly updates for npm, Cargo
  (`/src-tauri`), and GitHub Actions. CI also checks Rust 1.94; release
  builds use the latest stable Rust toolchain.
- **Rust MSRV: 1.94.** Keep `src-tauri/Cargo.toml`'s `rust-version` in
  sync with the supported minimum. CI checks Rust on 1.94; release builds
  use the latest stable toolchain.
- **No secrets in git.** No tokens, keys, keystores, or `.env` files.
  The GitHub OAuth Client ID is public and fine; a client secret is
  not (Device Flow doesn't need one). See `docs/setup.md`.
- **BYOK stays BYOK.** No bundled/proxied AI keys, no shared/master
  keys for GitHub or Internet Archive. Each user uses their own.

## Development setup

Prerequisites: Node 24+, Rust 1.94 or newer via rustup, and the Tauri
platform dependencies (<https://tauri.app/start/prerequisites/>).

```bash
npm install
node wordpress/scripts/assemble.mjs   # download WP + apply core patchset
npm run tauri dev
```

Useful checks (the same ones CI runs):

```bash
npm run typecheck
npm test
npm run build
cargo check --all-targets --manifest-path src-tauri/Cargo.toml
cargo test  --all-targets --manifest-path src-tauri/Cargo.toml
node wordpress/scripts/assemble.mjs   # patch-apply check
```

## Changing the WordPress patchset

1. Assemble a pristine tree, make your change in the assembled core,
   and export it as a patch into `wordpress/patches/` (numbered, one
   concern per patch, with a header explaining *why*).
2. Re-run `node wordpress/scripts/assemble.mjs` from scratch and
   confirm every patch applies cleanly.
3. When bumping the pinned WordPress version, expect to re-apply/fix
   patches; CI's patch-apply check is the gate.

Never commit the assembled WordPress tree (`wordpress/build/` etc. are
gitignored build output).

## Contributing changes

- Keep changes focused; describe what changed and how you tested it
  (include test counts/output for non-trivial changes).
- CI must pass: frontend typecheck/tests/build, Rust check/test, and
  the WordPress patchset assemble + patch-apply check.
- Releases are cut by pushing a `v*` tag, which builds Windows
  (NSIS + portable), Linux (deb + AppImage), and Android (APK) into a
  **draft** release for maintainer review. Don't publish releases
  without maintainer approval.

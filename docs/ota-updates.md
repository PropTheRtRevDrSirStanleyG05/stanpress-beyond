# OTA updates via GitHub

Desktop (Windows/Linux): official `tauri-plugin-updater` checks
`https://github.com/PropTheRtRevDrSirStanleyG05/stanpress-beyond/releases/latest/download/latest.json`,
downloads the signed bundle, verifies the minisign signature against the
public key in `src-tauri/tauri.conf.json` (fail-closed), installs, and
prompts to restart. Settings → Versions & updates: current version,
Check for updates, progress, restart; auto-check on startup is ON by
default with an opt-out checkbox. Stable `x.y.z` only, never downgrade.

Android: the updater plugin cannot self-install APKs. The same Settings
panel checks the latest GitHub release and, when newer, offers the .apk
download with install guidance (allow unknown apps, tap Install; sites
and drafts are preserved).

## Signing key (maintainer)
Keypair generated 2026-12-20 with `tauri signer generate`. Public key is
committed in tauri.conf.json. Private key + password live ONLY in
`~/workspace/stanpress-beyond-signing/` (`updater.key`,
`updater.key.pub`, `updater-key-password.txt`) — back them up offline.
Losing the private key means existing installs can never OTA-update
again (manual reinstall with a new key). Never commit the private key.

GitHub Actions secrets required before tagging a release with OTA:
- `TAURI_SIGNING_PRIVATE_KEY` — contents of `updater.key`
- `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` — contents of `updater-key-password.txt`
Settings → Secrets and variables → Actions → New repository secret.
The release workflow passes them to tauri-action, which signs updater
artifacts (`bundle.createUpdaterArtifacts`) and uploads `latest.json`
plus `.sig` files to the release.

## Bootstrap limit
OTA works from the first version containing the updater onward
(v0.1.1 → later). v0.1.0 has no updater and must be updated by one
manual install.

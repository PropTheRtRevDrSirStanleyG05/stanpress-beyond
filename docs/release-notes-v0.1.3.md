# StanPress Beyond v0.1.3

StanPress Beyond by STANBEYOND — a native WordPress-core fork (Playground/Gutenberg) for editing static websites, purely static workflow. Licensed GPLv2-or-later.

## What's new since v0.1.2

- **Private GitHub repos**: explicit `visibility=all` listing with affiliation and full pagination, 🔒 Private badges, manual repo validation, and plain-language detection if a sign-in token lacks private-repo scope (Reconnect GitHub).
- **Automatic site detection**: pull detects the site profile (e.g. WordPress static export at `public/`, theme, wrangler config, page/file counts) and shows it before editing.
- **Zipball pull for large sites**: one archive request with selective extraction instead of thousands of per-file API calls, so 10k-file sites pull within GitHub rate limits; unedited files stay byte-identical and the publish diff is empty.
- **Editor page reconstruction**: applying blocks now preserves the full page — doctype, head extras (og/dns-prefetch), stylesheet/script assets, and html/body attributes/classes — instead of replacing it with a body fragment.

Packages: Windows .EXE, signed Android .APK, Linux .Deb + AppImage, Orion-Synthexis WordPress plugin .zip, latest.json (OTA — v0.1.1+ installs should offer this update in-app).

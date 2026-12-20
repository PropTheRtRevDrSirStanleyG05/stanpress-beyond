# StanPress Beyond v0.1.5

StanPress Beyond by STANBEYOND — a native WordPress-core fork (Playground/Gutenberg) for editing static websites, purely static workflow. Licensed GPLv2-or-later.

## What's new since v0.1.4

- **Android Playground boot fixed**: bundled WordPress Playground assets are now served directly from the APK over the loopback server (Android `resource_dir()` is an `asset://` URI, not a filesystem path, so the previous probe always failed). Includes loopback-only cleartext config and a CI guard that fails the build if the APK lacks the bundled Playground assets.
- **WP-first Editor**: the Editor tab is now the WordPress Editor itself — no host file list/filter and no Visual/Code/Preview/Blocks host tabs. The whole pulled site imports into WordPress as pages (homepage first), so all navigation and building happens inside WordPress/Gutenberg and wp-admin; publish/export syncs edited pages back preserving paths, URLs, head, assets, and body classes, and unedited pages produce no changes.
- **Chunked import fallback**: single-payload page import stays primary (fast on device at 412 pages); if it fails, times out, or is oversize, import silently falls back to chunked batches (25 pages per batch) with progress, Cancel, and resume — no duplicate pages.

Packages: Windows .EXE, signed Android .APK, Linux .Deb + AppImage, Orion-Synthexis WordPress plugin .zip, latest.json (OTA — v0.1.1+ installs should offer this update in-app).

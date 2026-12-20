# StanPress Beyond v0.1.2

StanPress Beyond by STANBEYOND — a native WordPress-core fork (Playground/Gutenberg) for editing static websites, purely static workflow. Licensed GPLv2-or-later.

## What's new since v0.1.1

- **GitHub sign-in works end-to-end on Android** (real-device bug found by Stanley): "Open GitHub in your browser" now opens github.com/login/device in the system browser instead of a dead in-app link.
- **Sign-in survives switching apps**: the pending device code is persisted and polling resumes when you return or relaunch, until approval, denial, or expiry — with copy-code, countdown, and plain-language states.
- All external links (Internet Archive, settings, releases, APK download) routed through the system browser opener.

Packages: Windows .EXE, signed Android .APK, Linux .Deb + AppImage, Orion-Synthexis WordPress plugin .zip, latest.json (OTA — v0.1.1 installs should offer this update in-app).

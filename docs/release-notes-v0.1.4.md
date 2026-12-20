# StanPress Beyond v0.1.4

StanPress Beyond by STANBEYOND — a native WordPress-core fork (Playground/Gutenberg) for editing static websites, purely static workflow. Licensed GPLv2-or-later.

## What's new since v0.1.3

- **Selective persistent pull**: large sites no longer download the whole repo archive. Pull fetches the tree, then only editable files (pages, theme CSS, config) in batched requests with live progress (stage, files, MB) and Cancel — a 771 MB / 10,821-file site pulls ~71 MB of editable content. Media and other binaries stay tree-only and are never deleted; unedited publish diff stays empty.
- **Background/resume**: pull is an app-level task persisted in IndexedDB — switching tabs never cancels it, and interrupted pulls auto-resume on return/relaunch from cached downloads. (Android may pause network while backgrounded; it resumes automatically.)
- **Orion-Synthexis settings under WP Admin → Plugins** (plugin 0.6.1): master toggle, chat page, per-page chat box, editor assistance, persona/voice, and SOUL.md / MEMORY.md / PERSONALITY.md now live on the Plugins settings screen in the WordPress editor — the same screen standard WordPress installs get. The StanPress host panel is a read-only mirror.

Packages: Windows .EXE, signed Android .APK, Linux .Deb + AppImage, Orion-Synthexis WordPress plugin .zip, latest.json (OTA — v0.1.1+ installs should offer this update in-app).

# StanPress Beyond v0.1.1

StanPress Beyond by STANBEYOND — a native WordPress-core fork (Playground/Gutenberg) for editing static websites, purely static workflow. Local folder/zip import-export with unlimited size, GitHub Device Flow login + atomic push, Internet Archive media upload/hotlink + media-browser tab, full-screen editor, and the optional bundled Orion-Synthexis client-side AI plugin. Licensed GPLv2-or-later.

## What's new since v0.1.0

- **Fixed: GitHub sign-in on Android** (and all external APIs). GitHub, Internet Archive, BYOK, and MCP requests now route through native HTTP instead of CORS-bound WebView fetch, so "Get my code" Device Flow works on device.
- **Orion-Synthexis full coding harness** (plugin 0.6.0) on `ai-chat.html`: three-layer Knowledge Packs (visitor packs in IndexedDB/OPFS > developer `knowledge-pack/` > website corpus, layer-labeled citations), virtual project workspace (OPFS + local folder + zip), sandboxed verifier loop with accept/reject diffs, Web Worker AI, exportable learned skills. Per-page tiny "Ask Orion-Synthexis" chat with Summarize remains.
- **SOUL.md / MEMORY.md / PERSONALITY.md** identity files: developer settings + `knowledge-pack/` convention, visitor-editable in the harness Identity tab, "remember that…" proposals with accept/reject.
- **Privacy disclosure**: Orion-Synthexis runs locally in your browser; personal Knowledge Packs and chats stay on your device — the website you are visiting never harvests them to improve this AI or to help build other AI. (Educational AI Technology developed by STANBEYOND / The Stanley Garland Institute.)
- **OTA updates via GitHub**: desktop checks signed `latest.json`, verifies signature before installing; Android checks the latest release and offers the signed APK. Note: v0.1.0 has no updater — install v0.1.1 manually once, then updates are in-app.
- **Standalone WordPress plugin package**: `orion-synthexis-0.6.0.zip` for standard WordPress (Plugins > Add New > Upload Plugin), no StanPress core needed.

## Packages

- Windows: `StanPress.Beyond_0.1.1_x64-setup.exe`
- Android: `app-universal-release.apk` (signed)
- Linux: `StanPress.Beyond_0.1.1_amd64.deb`, `StanPress.Beyond_0.1.1_amd64.AppImage`
- WordPress plugin: `orion-synthexis-0.6.0.zip`
- OTA manifest: `latest.json` (+ signatures)

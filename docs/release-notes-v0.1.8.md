# StanPress Beyond v0.1.8

StanPress Beyond by STANBEYOND — a native WordPress-core fork (Playground/Gutenberg) for editing static websites, with a static-site workflow. Licensed GPLv2-or-later.

## What's new since v0.1.7

- **Inspectable Pseudo-AI routing:** Orion-Synthexis exposes the actual deterministic 57-intent router's ranked candidates, rule-based reasons, confidence, acceptance floor (0.80), cross-intent margin (0.06), and decline categories. Candidate records omit the user's prompt text, making route decisions easier to inspect without exposing the submitted payload. This reports the router's real decisions rather than inventing neural-activation traces.
- **Exact geometric reasoning retained:** integer-coordinate segment classification remains exact, with the optional orientation-step trace available to explain the geometric decision.
- **Matching Orion-Synthexis plugin:** the packaged plugin is version 0.6.3 and remains limited to Chimera Layers + Pseudo-AI. Seed AI and GGUF are excluded.
- **App version alignment:** desktop and Android metadata move to 0.1.8; Android uses versionCode 1008, preserving the existing OTA upgrade sequence.

The review package is expected to include the Windows installer, Android APK, Linux Debian package and AppImage, and `orion-synthexis-0.6.3.zip`. These notes describe a review candidate; they do not announce a published release.

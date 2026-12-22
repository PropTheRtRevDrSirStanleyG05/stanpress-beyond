# StanPress Beyond v0.1.9 — review candidate

StanPress Beyond by STANBEYOND is a native WordPress-core fork running locally in the Tauri app. This candidate includes the completed bounded reasoning work; it does not include the recurrent-core feasibility study.

## What's new

- Adds bounded premise-support explanations and single-fact counterfactual checks, plus a capped inspection trace for rule applications, derived facts, and answer support.
- Adds tested HDC variable binding/unbinding and orthogonal updates.
- Adds bounded decomposition and re-querying for supported question forms, with visible proof/consistency scoring, candidate/depth limits, and abstention for unresolved ambiguity.
- Updates Orion-Synthexis to **0.6.4**, carrying the web-native, client-side Chimera Layers + Pseudo-AI mechanisms only. Seed AI and GGUF remain excluded. This is mechanism parity, not a claim of line-for-line or benchmark-score parity with Synthexis.
- App metadata moves to **0.1.9**; Android versionName 0.1.9 / versionCode 1009 continues the existing OTA upgrade sequence.

These notes describe a local review candidate only. No tag, release, or workflow run has been created.

Expected GitHub Actions release packages are a Windows NSIS installer, Linux `.deb` and AppImage, Android APK, standalone `orion-synthexis-0.6.4.zip`, and the staged Playground bundle. Windows/Linux are unsigned; desktop updater signing depends on the configured Tauri signing secrets. Tag-triggered Android builds require the existing Android keystore secrets and fail closed without them. The workflow stages APKs with arm64-only ABI naming and includes the Playground bundle in app packages.

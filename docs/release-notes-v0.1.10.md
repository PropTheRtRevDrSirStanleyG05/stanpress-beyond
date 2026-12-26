# StanPress Beyond v0.1.10

App **0.1.10** (Android versionName 0.1.10 / versionCode 1010, continuing
the Tauri version-code scheme) with Orion-Synthexis plugin **0.6.5**
(standalone `orion-synthexis-0.6.5.zip`). Stanley approved publishing
this release 2026-12-26. Packaging preflight (Release workflow run
#30, manual dispatch on main) succeeded on every job: Playground
bundle, Linux .deb + AppImage, Windows NSIS installer, plugin zip,
Android APK.

## Orion-Synthexis 0.6.5 — what landed

All of it runs fully client-side in the visitor's browser (web-standard
HTML/CSS/JS, free static hosting); no server execution, no GGUF, no
Seed AI. Every setting lives in WP Admin → Plugins. The non-removable
disclosures stand: Orion-Synthexis is an Educational AI Technology
developed by STANBEYOND / The Stanley Garland Institute, it runs
locally, and viewers' Knowledge Packs and chats are never harvested by
the visited site.

- **Full Chimera + TITANs + JEPA.** A composed gated Chimera layer
  (State Matrix, LIV, TTT-E2E, SuLoRA, ROSA, Gated DeltaNet, Titans
  with full w1+w2 memory MLP, momentum surprise, forgetting,
  persistent tokens, MAC/MAG/MAL modes, and a first-class JEPA branch
  with EMA target + SIGReg anti-collapse) feeds the CfC+DEQ bottleneck
  on every answer and trains in-browser from verified traces.
- **Calculator grounding.** The STANBEYOND Labs Calculator engines are
  embedded in the core as an active internal mechanism — not a
  callable tool: numeric perception, exact compute injected into the
  bottleneck, a verification gate over every answer, protected
  calculator values, and verified traces written to Titans.
  Differential fuzz vs the reference engines: 2,600 expressions,
  0 mismatches. Default on, toggle in Plugins.
- **100M Recurrent Reasoning Core.** A 103,959,552-parameter
  Chimera-formula latent reasoning brain (d=768, 12 macro-blocks; no
  token/vocab head, no persistent-memory role — the Chimera Layers do
  memory), lazy-loaded client-side as a sibling asset, never in the
  default payload. Presets **Off / 1B (default) / 4B / 9B** loop it to
  1/10/40/90 effective reasoning passes (loops × JEPA-guided branches,
  FiLM loop conditioning, anchor re-injection, calculator checkpoints,
  negative-memory rejection, adaptive halting). Presets are effective
  reasoning compute, not stored knowledge. WASM SIMD int8 ternary
  matvec with typed-array JS fallback.
- **Six architecture additions.** Sleep consolidation with canary
  regression gate and byte-exact rollback; calibrated uncertainty
  router with conformal abstention (escalation only to an
  owner-configured endpoint, off by default, keys never stored or
  exported); proof-carrying answers with deterministic replay; code
  execution verification loop (sandboxed Worker, verified-only
  labelling); multi-hop retrieval (BM25 + HDC + bridge rerank, cited
  evidence chains); skill library / program synthesis from verified
  traces. Plus prompt-injection isolation, a latency/thermal
  governor, and per-user/per-site SuLoRA adapters.
- **Frontier-gap round.** Reasoning-core training (synthetic verified
  curriculum, terms-guarded distillation intake, idle-bounded
  sessions); error-taxonomy tooling; knowledge coverage ingestion and
  gap reports; long-document hierarchical memory; repo-level coding
  loop (multi-file, verified patches only); multimodal tiny encoders
  (table/chart extraction, OCR-lite, image features); WebGPU compute
  path with honest WASM/JS fallback and attribution stating which
  path actually ran.
- **Weight-space programming.** A Weight-Space Editor/Maximizer edits
  trained weights directly (scaling, low-rank deltas, SuLoRA
  subspace/router edits, ternary threshold tuning, pruning,
  task-vector arithmetic, activation-guided importance) under
  snapshot + canary-gate commit/rollback with proof traces — including
  explicit per-branch programming of every Chimera Memory Layer
  against a verified memory objective (recall, delayed recall,
  contradiction handling, multi-hop) with per-branch delta budgets.

Test evidence at release: plugin suite 569/569 across 26 stanpress-ai
files, `tsc --noEmit` clean.

## Honest caveats

- Reasoning-core and Chimera weights are deterministic-initialized and
  trained in-browser from verified traces/curriculum; they are not
  frontier-trained weights, and no frontier-parity claim is made.
- **No benchmark run yet**, per Stanley's protocol: benchmarking only
  when he orders it, pre-memory run with looping preset Off,
  post-memory run with preset 9B.
- Worker sandbox, IndexedDB persistence, WebGPU dispatch, and canvas
  paths are code-complete with tested fallbacks but still need
  real-browser validation; Node-measured latency/RAM figures are not
  phone claims.
- Windows/Linux packages are unsigned; desktop updater signing depends
  on the configured Tauri signing secrets. Tag-triggered Android
  builds require the existing Android keystore secrets and fail closed
  without them.

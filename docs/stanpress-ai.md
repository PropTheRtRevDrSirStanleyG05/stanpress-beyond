# Orion-Synthexis (StanPress AI) by STANBEYOND

The AI is named **Orion-Synthexis** — its original name. "StanPress AI"
survives only as the plugin slug/folder, shortcode, block name, REST
namespace and export asset folder (`stanpress-ai/`) for compatibility;
every user-facing surface (chat page, per-page chat box, Gutenberg
sidebar, settings, identity answers) says Orion-Synthexis unless a
custom persona name is configured. Stored configs carrying the old
default name upgrade automatically.

Optional plugin — bundled with StanPress Beyond and also released as a
standalone zip (`Orion-Synthexis_<version>_wordpress.zip`, from v0.1.1) for
**standard WordPress** (Plugins > Add New > Upload Plugin; no
StanPress core required, `[stanpress_ai_chat]` / block /
`[stanpress_ai_chat harness="yes"]`, Plugins > Orion-Synthexis) —
that gives a **free static website its own AI**,
running entirely client-side in the visitor's browser. No server, no API
keys, no per-message cost, works on any static host (GitHub Pages,
Internet Archive, a folder) and — with an inlined knowledge pack — from
`file://`.

StanPress Beyond core stays native. This plugin is the one bundled
exception, **inactive by default**: activate it in WordPress
(Plugins → Orion-Synthexis (StanPress AI)) and flip the **Orion-Synthexis** toggle in the
StanPress Editor for the site. Inactive/off = exports carry zero
Orion-Synthexis footprint.

## What it adds

1. **Coding harness page** (`ai-chat.html`, plugin 0.5.0+) — a full
   client-side coding harness: Chat / Workspace / Knowledge Packs /
   Identity / Verify panels (see below).
   It carries a fixed disclosure — "*Orion-Synthexis is an Educational
   AI Technology developed by STANBEYOND / The Stanley Garland
   Institute.*" — also shown by the shortcode/block chat and in
   identity answers. Persona settings may rename the AI; the
   disclosure stays, with the configured name. Beside it, fixed and
   equally non-removable, is the privacy disclosure: "*Orion-Synthexis
   runs locally in your browser. Your personal Knowledge Packs and
   chats stay on your device — the website you are visiting never
   harvests them to improve this AI or to help build other AI.*" It
   also appears in the harness footer, Knowledge Packs panel,
   learned-skills export/import area, shortcode/block chat, per-page
   widget footer, identity/privacy answers, plugin settings, and the
   StanPress Editor mirror panel.
   Answers are grounded in the site's knowledge pack, cite their source
   pages, and decline honestly when the site doesn't cover a question.
2. **Tiny per-page chat box** — a floating "Ask Orion-Synthexis" button on every
   exported page: *Summarize this page* plus ask-about-this-site.
   Toggleable in plugin settings.
3. **Editor assistance** — an Orion-Synthexis sidebar in Gutenberg:
   autocorrect (spelling + grammar), autofill continuations learned
   from your site, and title/tag/heading/summary suggestions. Nothing
   is ever auto-applied; every suggestion needs your **Accept**.

## Knowledge packs

The AI's knowledge is your website itself:

- **Entire website, automatically** — every page/post (in WordPress)
  and every HTML/Markdown/text file (on export) is chunked into a
  versioned index (`stanpress-ai/knowledge.json`, format version 1).
- **Knowledge Pack folder (optional extra data)** — website devs add
  files the AI should know but that aren't pages:
  - In your site repo/folder: `knowledge-pack/` containing `.md`,
    `.txt`, `.json` (string values are indexed), or `.html` files.
    Subfolders are fine. Example: `knowledge-pack/faq.md`,
    `knowledge-pack/pricing.json`, `knowledge-pack/history.txt`.
  - In WordPress: `wp-content/stanpress-knowledge-pack/` with the
    same formats.
  - PDF: export/convert the text to `.txt` or `.md` first (the plugin
    does not parse PDF binaries client-side).
- **Identity files (0.6.0)** — `SOUL.md` (who the AI is: purpose,
  values, voice), `PERSONALITY.md` (tone/style traits), and
  `MEMORY.md` (durable facts/preferences), like the agent files this
  mirrors. Developer defaults, in order: Plugins > Orion-Synthexis settings textareas
  (with .md import + templates),
  then `knowledge-pack/SOUL.md` / `MEMORY.md` / `PERSONALITY.md`
  (WordPress: same names in `wp-content/stanpress-knowledge-pack/`),
  then built-in editable templates. Export writes
  `stanpress-ai/identity.json` plus `stanpress-ai/SOUL.md` /
  `MEMORY.md` / `PERSONALITY.md`, and identity chunks ride at the
  top of `knowledge.json`. In the harness **Identity tab** each
  visitor views/edits/imports/exports their own versions and resets
  to the site default; visitor identity outranks developer identity
  and every pack in retrieval (citations say "Your MEMORY.md" /
  "Site SOUL.md"), lives only in IndexedDB on their device, and is
  never harvested. Chat "remember that …" proposes a MEMORY.md
  update for accept/reject — never auto-harvested. Skills
  export/import can include identity files (checkbox). Identity
  steers voice/memory; there are **no content/safety filters** —
  the only refusal machinery in the codebase is the self-improve
  loop rejecting refusal demonstrations from its own learning data
  (uncensored-only rule). Security guards (XSS escaping, citation
  URL allowlist, zip-slip) are separate and stay.
- The index is rebuilt on every export/push, so it never goes stale.
  Citations link back to the source page or pack file.

## Export layout (when enabled)

```
ai-chat.html                        coding harness page
stanpress-ai/stanpress-ai-harness.js  harness (lazy, ai-chat only)
stanpress-ai/stanpress-ai.js        engine + chat + widget (lazy, defer)
stanpress-ai/knowledge.json         versioned knowledge pack
<every page>                        + per-page chat box script (toggleable)
knowledge-pack/…                    your extra files, unchanged
```

Local zip/folder export and GitHub push both include these; GitHub
push sends only the files that changed.

## How it works (honest scope)

Web-standard JavaScript port of the one unified executive
architecture from Synthexis KeimKern Studio (MIT) — Pseudo-AI,
Chimera, the calculator, and the 100M reasoning core are stages of a
single system (perception (including calculator numeric perception) → Chimera memory → the 100M reasoning core → candidate generation → verification → selection), not separate modules or sidecars
(Stanley, 2026-12-26). Unlike KeimKern — where Chimera Memory Layers
are shared across Tier 1/Tier 2 (No-Auth/BYOK)/Tier 3 (GGUF) via the
`ChimeraState` bus — StanPress is **fully unified including Chimera**:
the plugin has no GGUF/API tiers, so Chimera is a stage of its one
executive, not a cross-tier shared layer here. Lazy-loaded files are packaging, and Plugins
settings toggles/presets are executive stage controls (how much of a
stage runs), not switches for bolt-on AIs. Mechanism parity in
scope, full-scale constants/tables; see the port ledger. A
selection-path unification, interconnection, latency/parity, and
citation-hedge fixes landed 2026-12-26 (v0.1.13–v0.1.17 / plugin
0.6.7–0.6.10, KeimKern v0.3.14–v0.3.17 parity). The KeimKern
46-suite hedge-fixed pass 1 (OFF, pre-memory) measured
7,698/19,221 = 40.05% on the Rust source; that is not a StanPress
browser measurement (see port ledger benchmark scope). Interconnection audit (2026-12-26) fixed the stage ordering
inside that selection: MC/format parsing and calculator perception
(word-problem quantity ledger, linear equations, LaTeX, one primary
trace) run **before** generation, so no generator pre-empts an MC
letter or a multi-step value with a bare partial answer; exact
generators and multi-hop retrieval submit candidates that compete
with the calculator candidate (agreement keeps the richer text,
disagreement lets the exact trace win); MC choices are scored by
independent corpus / kb-fact / kb-table / calculator / reason /
latent paths that vote; citation support is centered in selection
and unsupported citations are dropped per-citation; code answers
are fenced for verification, prompt examples serve as the repair
oracle, verifier findings feed repair, and repairs re-verify
before being claimed. The harness surface runs the same structured
stages before layered retrieval for MC/math/code questions:

- **BM25 retrieval** — same formula/constants as `pseudo_ai.rs`
  (k1 = 1.5, b = 0.75).
- **HDC hypervectors** — token hypervectors, bundling, cosine
  (`pseudo_brain.rs`, DIM = 32).
- **CfC liquid neurons + DEQ fixed-point solver** — the CPU reference
  formulas from `gpu_pseudo.rs`, used as the reranking bottleneck
  every answer passes through.
- **Chimera-memory stage: composed Chimera layer + Titans (2026-12-25)** — eight gated
  parallel branches over the brain latent (LIV, State Matrix,
  Gated DeltaNet, ROSA, SuLoRA, TTT-E2E hidden state, JEPA,
  Titans) running on every answer into the DEQ bottleneck, trained
  in-browser online and from verified traces. Titans is a Chimera
  branch with selectable MAC/MAG/MAL memory modes and a full
  MLP (w1+w2) surprise-gated write with persistent memory tokens.
  Unseeded mechanisms: deterministic knowledge/config-derived
  init, no Seed AI weights.
- **Calculator stage / grounding (2026-12-25)** — the STANBEYOND Labs
  Calculator as the executive's numeric-perception and
  numeric-verification stage,
  not a callable tool: numeric perception on every answer, exact
  calculation (expressions, units, stats, symbolic, NL/word
  numbers), result into the DEQ latent as a protected value,
  verification gate correcting wrong numerals and failing closed
  on undefined expressions, verified traces into Titans.
  Plugins-settings toggle (default on) is an executive stage control.
- **Reasoning-core stage (2026-12-25)** — 100M-class latent
  reasoning brain (103,959,552 parameters, d=768, 12 Chimera-formula
  macro-blocks), the executive's latent-reasoning stage between
  Chimera memory and candidate generation. It ships in lazy sibling
  `stanpress-ai-reasoning.js` (32,841 B), loaded only when chat
  opens — lazy loading is packaging, not a separate AI. No token/vocab head
  (CfC+DEQ/longform writes) and no memory role (Chimera Layers do
  memory; core Titans/RMA are ephemeral scratch). Presets in
  Plugins settings as an executive stage control, **1B default**: Off = 100M pure single pass,
  1B = 10 effective passes, 4B = 40, 9B = 90 (loops x JEPA-guided
  branches, FiLM loop conditioning, anchor re-injection,
  calculator checkpoints, adaptive halting). Presets are effective
  reasoning compute, not stored knowledge. Weights are stored
  packed ternary with deterministic initialization, materialized
  per tile into a bounded cache (resident ~89-99 MB measured in
  Node test env at full size; packed export would be ~25 MB
  ternary / ~104 MB Q8 but is never shipped as a download);
  trained residuals persist on-device (IndexedDB/localStorage).
  Compute is an embedded WASM SIMD ternary matvec (2,664-byte
  module; clang --target=wasm32 -O3 -msimd128, fill_codes +
  matvec_q quantize/dot/dequantize) with typed-array JS fallback;
  WebGPU is probed only, not claimed in the sync answer path.
  Node-env latency (shared CPU, not a phone): full Off ~0.55-1.25 s
  cold/warm-variable, 1B ~0.62 s warm / ~5.1 s cold in suite.
- **Architecture additions (2026-12-25, "Add all of them, full
  integration")** — two more lazy siblings loaded on chat open,
  never in the default payload: `stanpress-ai-plus.js` (63,748 B)
  and `stanpress-ai-skills.js` (64,523 B). All settings in WP
  Admin → Plugins; resident cost per mechanism is measured in
  tests (router ~0.5 KB serialized, snapshot 187,059 B resident /
  4 MiB persistence cap, skill library ~0.7 KB per skill with
  128-skill/256 KiB caps, multi-hop caches ~30 KB in test).
  1. *Sleep consolidation + regression gate*: idle/manual
     consolidation over Chimera/Titans/SuLoRA/reasoning state in
     IndexedDB (dedup, contradiction resolution by trust,
     forgetting decay, anchor replay, held-out canary); commits
     only if the canary does not regress, otherwise exact
     rollback (poisoned-update test: canary 0.9131→0.5938,
     rolled back byte-exact).
  2. *Calibrated uncertainty router* (<1 MB): per-task-type Beta
     success stats + conformal abstention choosing the lowest
     preset at/below the user's ceiling predicted to succeed;
     escalation only to an endpoint the site owner configured
     AND enabled (off by default, disclosed in settings and
     attribution; API keys are never stored or exported —
     visitors supply their own locally). No GGUF in the plugin.
  3. *Proof-carrying answers*: structured hash-sealed trace per
     answer (citations, calculator checks, preset/passes/halt,
     confidence, verified-vs-generated spans, state snapshot
     hash), inspectable in chat via a textContent-only
     `<details>` surface, deterministic replay from the trace
     (timestamp excluded from the hash; replay test matches).
  4. *Code execution verification loop*: candidate code + tests
     in a sandbox (Worker-isolated in browsers; Node test env
     uses a labelled function-fallback that cannot preempt a
     synchronous infinite loop — the Worker can), bounded
     mutation repairs, no network; only passing code is
     labelled verified, everything else is honestly unverified;
     verified traces train Titans/Chimera/reasoning and enter
     the skill library (`KnowledgeBase.verifyCode`).
  5. *Multi-hop retrieval*: hybrid BM25 + HDC/bridge embeddings,
     query decomposition, source-trust/temporal scoring, cited
     evidence chain (test: Widget→Acme→Jane Quill chain beats
     the single-hop top hit, which lacked the answer entity).
  6. *Skill library / program synthesis*: verified traces
     become reusable macros/DSL programs (KB-scale, IndexedDB),
     retrieved/composed with success stats and consolidation
     pruning (held-out reuse test: 10% of 50 → 15% of 200 = 30).
  Plus *prompt-injection isolation* (provenance-tagged
  site/pack/web text is data, never instructions; instruction
  spans neutralized in search before answer composition),
  a *latency/thermal governor* auto-degrading presets on weak
  devices (cores/memory/battery/thermal/saveData/latency EMA,
  thresholds above measured preset latencies), and
  *per-user/per-site SuLoRA adapters* (export/import JSON,
  CRC/version/site fail-closed, ~12 KB at tiny reasoning config,
  still far under a few MB at full config).
- **grammar_fix + Damerau-Levenshtein** spell suggestions
  (`pseudo_ai.rs`).
- Extractive QA/summarization, n-gram autofill and keyword
  suggestions built on those mechanisms.

GGUF and Seed AI are deliberately **not** included (out of scope by
design, see below): no seeded model runtime or GPU kernels run in a
static page, and none are claimed. LIV/TTT-E2E run as unseeded
mechanisms (above), which is not Seed AI. The site's own knowledge pack
replaces corpus-scale retrieval.
Answers are extractive (real sentences from your site, cited), not
generated prose — the AI cannot invent facts your site doesn't state,
and says so when it doesn't know.

## Privacy

**Orion-Synthexis runs locally in your browser. Your personal
Knowledge Packs and chats stay on your device — the website you are
visiting never harvests them to improve this AI or to help build
other AI.** This disclosure is fixed and non-removable (persona
settings may rename the AI; the line stays, with the configured
name), and it is true by construction: the engine is client-side
only, visitor packs/chats/workspace/skills/identity files live in the visitor's
browser storage (IndexedDB/OPFS), and a static site has no endpoint
that could receive them. Learned skills leave the device only when
the visitor explicitly exports them.

Everything runs in the visitor's browser. The only network fetch is
the site's own `knowledge.json` next to the script (plus, on the
harness page only, the lazy TypeScript compiler from a CDN on first
TypeScript check). No analytics, no keys, no third-party calls.
Editor assistance is likewise fully offline.

## Settings

WordPress Admin → **Plugins → Orion-Synthexis** (also the Settings
action link on the Plugins screen) is the source of truth for every
visitor-plugin setting, in standard WordPress and StanPress Beyond's
bundled WP alike: master enable, chat page on/off, per-page chat box
on/off, editor assistance on/off, Chimera layer on/off + Titans
memory mode (MAL/MAC/MAG) + JEPA branch on/off + calculator
grounding on/off + reasoning preset (Off/1B/4B/9B, default 1B) +
architecture toggles (sleep consolidation, uncertainty router,
escalation endpoint off-by-default, proof traces, code
verification loop, code verification by language
`code_verify_enabled` + `code_verify_max_ms` budget, multi-hop
retrieval, skill library), frontier toggles (training, WebGPU,
error taxonomy, knowledge coverage, hierarchical memory, repo
coding, multimodal, weight editor + budgets, Chimera weight editor
+ branch budget/coordinates), additions toggles (failure
curriculum, self-consistency, citation verifier, golden
regression, red team, proof checker, provenance manifest,
diagnostics, multilingual, accessibility), persona name/voice (blank name =
Orion-Synthexis), SOUL.md/MEMORY.md/PERSONALITY.md, site name. The
StanPress host Editor panel is a read-only mirror that syncs from WP
options on editor boot for export/publish. (BYOK/MCP in the host AI
assistant tab is separate — that is StanPress's own assistant, not
the visitor plugin.) Shortcode
`[stanpress_ai_chat]` and the **Orion-Synthexis Chat** block place the
chat anywhere. REST: `GET stanpress-ai/v1/status`,
`GET stanpress-ai/v1/knowledge` (editors only).

## Scope + static-host compliance

Orion-Synthexis is the Chimera Layers + Pseudo-AI Tier only, executed
client-side. GGUF and Seed AI from Synthexis are **not** included —
by design, so free static sites keep GitHub Pages / Cloudflare Pages
ToS support. Exports are purely static files (no server code), all
asset paths relative (project-pages subpath and custom domain both
work), `.nojekyll` included for GitHub Pages, and every AI file is
far under Cloudflare Pages' 25 MiB per-file limit (largest: the lazy
ML module, 536,114 B raw; core engine 327,785 B (includes the Chimera
layer + embedded calculator engines); total AI assets ~2.7 MB raw,
lazy except core; the standard-WordPress widget enqueues only the
4,451 B loader and fetches engine + knowledge on first click). Lazy
modules (KB fact tables, fluency/intent, symbolic, ML/brain) load
only when a visitor's question needs them. Brain state persistence
(IndexedDB/localStorage) is on-device only and clearable via the
module's BrainStore API. Full mechanism ledger:
[stanpress-ai-port.md](stanpress-ai-port.md).

## Coding harness (0.5.0)

`ai-chat.html` is a full client-side coding harness on free static
hosting (GitHub/Cloudflare Pages). Pure HTML/CSS/JS — no WASM, GGUF,
or Seed AI. The harness module (~81 KB) lazy-loads only on that page;
per-page widget visitors never pay for it.

- **Three-layer Knowledge Packs, strict precedence:** (1) visitor
  packs imported in the browser (`.md/.txt/.json/.jsonl/.html/.zip`,
  folders, code files) stored only in IndexedDB/OPFS — list,
  enable/disable, delete, clear anytime, quota errors in plain
  language; (2) the developer `knowledge-pack/` shipped with the
  site; (3) the website corpus. Retrieval ranks visitor > developer
  > site and citations name their layer ("Your pack", "Developer
  pack", "This website"). Fenced code blocks are indexed verbatim.
  Visitor packs never touch the site repo or host bandwidth.
- **Virtual Project Workspace:** OPFS virtual directory + IndexedDB
  persistence, File System Access open/save local folder (Chromium),
  zip import/export, file tree, editor with syntax highlighting,
  create/rename/delete/download.
- **Verifier loop:** sandboxed iframe runner (`allow-scripts`,
  opaque origin) for HTML/CSS/JS capturing console, errors, and
  `__spaiAssert(name, condition)` results; JS/JSON parsed for real;
  Python/Rust/C get tokenizer/AST-shape checks, labeled "not
  compilation"; TypeScript diagnostics lazy-load the compiler
  (~8 MB, pinned jsDelivr) on first explicit use and run locally —
  offline, a local syntax check stands and says so. Code-change
  requests produce a diff that is verified first, then accepted or
  rejected; nothing auto-applies, stale diffs refuse.
- **Web Worker:** search/index/verify run off the main thread
  (Blob worker loading engine + harness from subpath-safe absolute
  URLs); any failure falls back to the main thread and the UI says
  which path ran.
- **Exportable learned skills:** macros learned from accepted
  changes + Online RLS readout weights + visitor packs export as one
  portable `.json` (`orion-synthexis-skills` v1) and import on any
  StanPress site.

Honest limits: no Rust/Python/C compilation in the browser (shape
checks only, labeled); TypeScript compiler is a lazy CDN fetch, not
bundled, so first TS check needs network; File System Access folder
binding is Chromium-only (zip works everywhere); OPFS availability
varies (IndexedDB is the primary store).

- 2026-12-25 — **Frontier-gap round in Orion-Synthexis plugin**
  (Stanley: "Add/do all of that first before we start
  benchmarking"; local commits only, NOT pushed/tagged/released,
  no version bump; qa/ untouched). **Benchmark protocol
  (Stanley): do not benchmark before he says so; when ordered,
  pre-memory run with reasoning looping preset OFF (100M pure),
  post-memory run with preset 9B.** No benchmark suite was run
  in this round; taxonomy/curriculum tests use fixtures only.
  Four lazy siblings, chat-open only, settings in WP Admin ->
  Plugins through PHP/export/host mirror: frontier-training
  (42,309 B: synthetic verified curriculum 7 kinds, terms-
  guarded distillation intake refusing unrecorded/prohibited
  traces, idle-bounded training sessions, held-out MSE
  0.014773->0.012027 tiny config; WebGPU WGSL matvec with
  honest WASM/JS fallback attribution, tile LRU, preset
  latency harness — WebGPU dispatch needs real-browser
  validation), frontier-knowledge (78,383 B: error taxonomy
  8 categories + compare/export, coverage ingestion
  md/text/HTML with provenance/temporal/delta/gap/stale
  reports, hierarchical long-doc memory outline/summaries/
  episodic slots, 200-section fixture facts retrieved top-2
  with citations, eviction bounded), frontier-code (94,527 B:
  repo-level multi-file coding loop Worker-sandboxed with
  unified diffs, only verified patches proposed; multimodal
  tiny encoders table/chart/OCR-lite/document/image features
  d=768 bridge, calculator-grounded), frontier-weights
  (68,513 B: Weight-Space Editor/Maximizer — scaling,
  low-rank deltas, SuLoRA edits, ternary threshold tuning,
  pruning, task-vector arithmetic, activation-guided
  importance; evolutionary + gradient search, snapshot +
  canary gate + byte-exact rollback, proof-traced edits,
  adapter delta export/import; known-optimum fixture
  objective -5.3861->-0.0192 from edits alone, canary
  regression rolled back byte-identical). Tests: training
  12/12, knowledge 16/16, code 15/15, weights 22/22,
  integration 4/4; plugin suite split runs 267+267 + weights/
  integration 26 = 556/556 across 25 stanpress-ai files
  (--testTimeout=60000); tsc clean; PHP not linted (no
  binary). Bounds: OCR template-font scope, Worker/IndexedDB/
  WebGPU/canvas paths need real-browser validation, Node
  code fallback cannot preempt sync infinite loops, reasoning
  weights deterministic-initialized not frontier-trained.

- 2026-12-25 — **Chimera Memory Layer weight programming**
  (Stanley: weight-space programming specifically on the
  Chimera Memory Layers; local working-tree changes only, NOT
  committed/pushed/tagged/released, no version bump; qa/
  untouched). The frontier-weights lazy module (68,513 ->
  107,586 B, chat-open only, never default payload) now
  explicitly optimizes every Chimera memory branch parameter
  in the core layer: 54 named targets / 37,269 parameters at
  DIM=32 — State Matrix 8,322, ROSA codes 8,193, Titans MLP +
  persistent tokens 4,321, Gated DeltaNet 4,195, LIV 4,161,
  TTT-E2E 4,098, JEPA encoder/predictor/EMA target 3,073,
  SuLoRA basis/router/subspaces/alpha 642, mixer gate 264,
  plus per-branch gains and scalar parameters (State Matrix
  writeBias, TTT eta) with value clamps. Live memory state
  (state matrices, TTT fast weights, ROSA counts/history,
  JEPA prev latent, Titans momentum), counters and statistics
  are deliberately not targets (editing them rewrites memory
  content/bookkeeping, not the mechanism); RMA has no branch
  in the plugin ChimeraLayer (KeimKern-only) and the Titans
  eta/theta/alpha + surprise threshold are code constants,
  not stored parameters — both documented in
  chimeraBranchInventory(), neither faked. Per-branch edit
  operators (scaling, low-rank deltas, gate/threshold tuning,
  ternary threshold tuning, pruning, task-vector arithmetic,
  SuLoRA edits, activation-guided importance from a probe
  stream) with per-branch delta budgets (default norm cap
  0.35/branch, 512 edit coordinates/branch, global delta cap
  still applies) so no branch can dominate or destroy memory;
  branch-coherent block crossover. Memory-specific verified
  objective on seeded fixtures disjoint from any tuning set
  (associative recall, delayed recall vs forgetting,
  contradiction update, multi-hop retrieval, ChimeraState
  trace fidelity; exact argmax-cosine verifiers) evaluated on
  a scratch clone restored from the baseline KEIMBRN pack per
  candidate — the live layer is never touched by evaluation —
  with a disjoint canary fixture set gating commit vs
  byte-exact rollback, per-branch proof-trace accounting
  (operators/magnitudes/gains/components), Chimera-layer
  delta export/import (atomic, CRC/version fail-closed,
  over-budget branch deltas rejected) and IndexedDB
  persistence with localStorage/memory fallback. Settings in
  WP Admin -> Plugins (chimera weight editor toggle, per-
  branch budget, coordinates/branch) through PHP defaults/
  sanitize/inline config + static export + host mirror
  (EditorScreen sync, model/types, libAdapter); Brain/
  MlBrain optimizeChimeraMemory delegates to the lazy module,
  explicit/idle invocation only, answers never trigger a
  session. Measured (fixture evidence only, no benchmark
  suite; shared-CPU load, latency not an unloaded claim):
  all-branch session 140 evals objective 0.2526 -> 0.2615,
  canary 0.1809 -> 0.3816, committed, per-branch delta norms
  liv 0.298 / stateMatrix 0.168 / gatedDelta 0.183 / rosa
  0.188 / sulora 0.084 / ttt 0.350 (at cap) / jepa 0.191 /
  titans 0.201 / gate 0.079; recall MSE 0.0439 -> 0.0403,
  delayed MSE 0.0312 -> 0.0303, hop MSE 0.0556 -> 0.0493,
  contradiction margin -0.0104 -> -0.0100 (still negative:
  rewritten memory does not yet beat the old value on this
  fixture). Per-branch sessions (tiny fixtures, 56 evals
  each) all committed with gains liv +0.0053, stateMatrix
  +0.0002, gatedDelta +0.0014, rosa +0.0018, sulora +0.0057,
  ttt +0.0029, jepa +0.0032, titans +0.0015, gate +0.0037,
  each at the 0.35 branch cap; a canary-regression Titans
  session rolled back byte-exact (pack + gains identical).
  Session resident estimate ~0.82 MB (snapshot + candidate
  view ~298 KB, population genotypes ~393 KB at default
  coordinates) plus scratch clone/pack ~362 KB. Tests: new
  chimera-weights 13/13; plugin suite split runs 265 + 291
  existing + 13 new = 569/569 across 26 stanpress-ai files
  (--testTimeout=120000/300000 under load); tsc clean;
  plugin-package 6/6; PHP not linted (no binary). Caveats:
  JS-scale DIM=32, no frontier claims; real-browser Worker/
  IndexedDB validation still needed (IndexedDB exercised via
  fake-indexeddb; Worker path only with host-injected factory
  + evaluator source, otherwise honestly labeled idle
  fallback); default 8 s session budget bounds depth on slow
  devices — raise evaluations/ms in Plugins for deeper
  sessions.

- 2026-12-26 — **Phase-2 code verification integrated in
  Orion-Synthexis plugin** (local working-tree changes only, NOT
  committed/pushed/tagged/released, no version bump; qa/
  untouched). Two lazy siblings, never in the default payload:
  stanpress-ai-verify.js (99,778 B: twelve mechanisms — static,
  types, unit, property, fuzz, differential, mutation, contracts,
  symbolic, taint, complexity, coverage — plus dependency/license
  audit, hash-sealed replayable proof traces) and
  stanpress-ai-verify-langs.js (85,969 B: 18 language adapters).
  Active internal Pseudo-AI part, not a callable tool; no server
  execution, no GGUF/Seed, no safety filters (security/resource
  guards only). Settings in WP Admin -> Plugins through the full
  plumbing (PHP defaults/sanitize with hidden-field checkbox +
  inline config codeVerifyEnabled/codeVerifyMaxMs + site_profile,
  static export config, EditorScreen sync, model/types,
  libAdapter whitelist, siteSettings restore sanitizer in TS and
  embedded PHP): code_verify_enabled default ON,
  code_verify_max_ms default 5000, clamped 100-60000. Export
  includes both assets only when codeVerificationEnabled AND
  codeVerifyEnabled are on (stale copies removed on re-publish);
  PHP registers them as lazy siblings (never enqueues); core
  ensureModules() lazy-loads them gated by both toggles.
  Brain.verifyCodeAnswer() runs on fenced code blocks in the
  code-answer path (KnowledgeBase.answerAsync in chat,
  finalizeAnswerAsync / MlBrain.finalizeAnswerAsync), bounded by
  codeVerifyMaxMs across at most 4 blocks, and attaches the
  fail-closed label/proof to attribution and the proof trace.
  A Titans/Chimera verified trace is written ONLY for blocks
  labeled 'verified' (deduped by proof hash) — never for
  static-verified/unverified/failed. Packaging allowlist
  16 -> 18 assets; assemble markers cover both. Tests: verify
  48/48, verify-langs 57/57, verify-integration 11/11,
  plugin-package 6/6, frontier-integration 4/4, architecture
  8/8, bughunt-c 34/34 (168/168 across the seven suites,
  --testTimeout=60000); tsc clean; PHP not linted (no binary).

  Language x mechanism bounds (label ceiling is fail-closed;
  'verified' additionally requires a passing oracle — unit
  examples, spec properties, or differential vs a reference —
  and no failed/budget-exceeded execution mechanism):

  | Language | Execution bound | Mechanisms that can run | Label ceiling |
  |---|---|---|---|
  | JavaScript | Worker sandbox in browser (nonce-authenticated, network locked down); Node function-fallback is labeled unverified-sandbox, not a security boundary | all 12 + dependency audit (audit only with a manifest) | verified (oracle required) |
  | TypeScript | types stripped, then same Worker bound as JavaScript | all 12 + dependency audit (audit only with a manifest) | verified (oracle required) |
  | SQL | static in the answer path; mini-engine executes only the SELECT/WHERE/GROUP BY/ORDER BY/LIMIT subset via the caller-invoked runSql path, everything else executed:false | static, taint, dependency audit + adapter static checks; execution mechanisms skipped | static-verified |
  | WebAssembly text (WAT) | structure validation only; caller-supplied binaries are validate/compile-only via the WebAssembly API — never assembled, instantiated, or run | static, taint, dependency audit + adapter static checks; execution mechanisms skipped | static-verified |
  | Python | static-only — no Python runtime ships (no Pyodide/Brython/MicroPython) | static, taint, dependency audit + adapter static checks; execution mechanisms skipped | static-verified |
  | Rust | static-only, nothing executed | static, taint, dependency audit + adapter static checks; execution mechanisms skipped | static-verified |
  | C | static-only, nothing executed | static, taint, dependency audit + adapter static checks; execution mechanisms skipped | static-verified |
  | C++ | static-only, nothing executed | static, taint, dependency audit + adapter static checks; execution mechanisms skipped | static-verified |
  | Java | static-only, nothing executed | static, taint, dependency audit + adapter static checks; execution mechanisms skipped | static-verified |
  | Kotlin | static-only, nothing executed | static, taint, dependency audit + adapter static checks; execution mechanisms skipped | static-verified |
  | C# | static-only, nothing executed | static, taint, dependency audit + adapter static checks; execution mechanisms skipped | static-verified |
  | Go | static-only, nothing executed | static, taint, dependency audit + adapter static checks; execution mechanisms skipped | static-verified |
  | PHP | static-only, nothing executed (never server-side) | static, taint, dependency audit + adapter static checks; execution mechanisms skipped | static-verified |
  | Ruby | static-only, nothing executed | static, taint, dependency audit + adapter static checks; execution mechanisms skipped | static-verified |
  | Swift | static-only, nothing executed | static, taint, dependency audit + adapter static checks; execution mechanisms skipped | static-verified |
  | Lua | static-only, nothing executed | static, taint, dependency audit + adapter static checks; execution mechanisms skipped | static-verified |
  | HTML/CSS | static-only, nothing executed | static, taint, dependency audit + adapter static checks; execution mechanisms skipped | static-verified |
  | Shell (bash) | static-only, nothing executed | static, taint, dependency audit + adapter static checks; execution mechanisms skipped | static-verified |

  Honest caveats: a normal code answer carries no oracle, so
  even clean JavaScript/TypeScript is labeled 'unverified'
  (execution mechanisms may pass; that alone never earns
  'verified'); a caller-supplied oracle applies to a single
  block only. Adapter error-severity findings fail a block even
  when the pipeline alone would pass it. The SQL mini-engine
  and WASM validate/compile paths are not run in the answer
  path (static check only, executed:false). Code is capped at
  64 KiB per block by the pipeline; blocks past the
  codeVerifyMaxMs budget are 'unverified' with budgetExceeded,
  never silently passed. Real-browser Worker validation is
  still pending; the Node fallback cannot preempt synchronous
  infinite loops and is labeled as such. No benchmark suite
  was run (protocol: pre-memory preset Off, post-memory 9B,
  only when ordered).

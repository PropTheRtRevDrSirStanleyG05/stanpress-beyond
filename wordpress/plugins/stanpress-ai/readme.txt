=== Orion-Synthexis by STANBEYOND ===
Contributors: stanbeyond
Tags: ai, chat, knowledge base, coding, static site
Requires at least: 6.3
Tested up to: 7.2
Requires PHP: 7.4
Stable tag: 0.6.11
License: GPLv2 or later
License URI: https://www.gnu.org/licenses/gpl-2.0.html

One unified executive architecture, client-side, for your website:
the whole site becomes its knowledge pack. No server, no API keys — runs in the visitor's
browser. Works on standard WordPress and on free static hosting.

== Description ==

Orion-Synthexis is an Educational AI Technology developed by
STANBEYOND / The Stanley Garland Institute.

Orion-Synthexis runs locally in your browser. Your personal Knowledge
Packs and chats stay on your device — the website you are visiting
never harvests them to improve this AI or to help build other AI.

Orion-Synthexis is one executive architecture, not separate
modules: Pseudo-AI, Chimera, the calculator, and the 100M reasoning
core are its stages (perception (including calculator numeric perception) → Chimera memory → the 100M reasoning core → candidate generation → verification → selection) — fully unified including Chimera, with no GGUF tier in the plugin. Settings toggles/presets are
executive stage controls. A selection-path unification fix
(candidate competition in selection) is in progress; no benchmark
result is claimed for it yet.

Features:

* Whole-website knowledge pack: published pages/posts are indexed and
  answers cite their source pages, declining honestly when the site
  does not cover a question.
* Optional developer Knowledge Pack folder
  (wp-content/stanpress-knowledge-pack/: .md, .txt, .json, .html).
* Chat anywhere: [stanpress_ai_chat] shortcode or the
  "Orion-Synthexis Chat" block.
* Full client-side coding harness:
  [stanpress_ai_chat harness="yes"] — three-layer Knowledge Packs
  (visitor packs in the browser > developer packs > website), virtual
  workspace, sandboxed verifier, exportable learned skills.
* Tiny per-page chat box (summarize this page / ask).
* Gutenberg editor autocorrect/autofill/suggestions
  (accept/dismiss, never auto-applied).
* Persona name/voice settings (Plugins > Orion-Synthexis).

This plugin works standalone on standard WordPress — no StanPress
Beyond core is required. It also ships bundled with StanPress Beyond,
where activating it adds the AI to the exported static site
(ai-chat.html); deactivated, exports carry zero footprint.

Honest limits: no Python/Rust/C compilation in the browser (syntax /
shape checks, labeled as such); the TypeScript compiler lazy-loads on
first use, so the first TypeScript check needs a network connection;
code proposals come from learned macros or retrieved pack code and
decline rather than inventing code.

== Installation ==

1. Upload the plugin zip via Plugins > Add New > Upload Plugin, or
   unzip into wp-content/plugins/ (folder name: stanpress-ai).
2. Activate "Orion-Synthexis by STANBEYOND".
3. Configure under Plugins > Orion-Synthexis, then place
   [stanpress_ai_chat] or the block on any page.

== Frequently Asked Questions ==

= Does it need an API key or a server? =
No. Everything runs client-side in the visitor's browser.

= Are visitor chats or Knowledge Packs harvested? =
No. They stay on the visitor's device. The website being visited
never harvests them to improve this AI or to help build other AI.
Exporting learned skills is the only way they leave the device, and
only when the visitor chooses it.

= Does it require StanPress Beyond? =
No. Standard WordPress is fully supported. StanPress Beyond is only
needed for the static-export workflow.

== Changelog ==

= 0.6.11 =
* Citation-hedge format fix (KeimKern parity): unsupported
  structured/short-form answers (entailment labels, MC letters,
  numerals, yes/no, short spans) are never prefixed with
  "Based on the passage, " — that broke one-word/structured
  answer formats. The hedge is recorded in citation metadata
  (hedged=true) only; textual hedging applies to prose only.

= 0.6.9 =
* Latency + KeimKern parity: BM25 is now an inverted index (was
  O(N^2) index build + linear-scan search), MC corpus bonuses are
  batched (question retrieval once for all choices, identical
  values), posting lookups binary-searched.
* Finalize stage parity with KeimKern: citation stage drops
  passage-unsupported sentences, calculator-verified candidate
  joins voting with an evidence bonus, reasoning checkpoint
  failures penalise varied candidates, router decides after
  evidence and learns from the verified outcome.

= 0.6.8 =
* Architecture interconnection: MC/format parsing and calculator
  perception (word-problem quantity ledger, linear equations, LaTeX,
  one primary trace) run before generation, so no generator
  pre-empts an MC letter or a multi-step value with a bare partial
  answer.
* Exact generators and multi-hop retrieval submit candidates that
  compete with the calculator candidate in the one unified executive
  selection seam (agreement keeps the richer text, disagreement lets
  the exact trace win); MC choices are scored by independent corpus /
  kb-fact / kb-table / calculator / reason / latent paths that vote.
* Citation support is centered in selection and unsupported
  citations are dropped per-citation; code answers are fenced for
  verification, prompt examples serve as the repair oracle, verifier
  findings feed repair, and repairs re-verify before being claimed.
* Fully unified including Chimera; fully client-side, settings in
  WP Admin > Plugins, educational-AI / local-only disclosures
  unchanged. No GGUF/Seed tier.

= 0.6.7 =
* Fully unified executive selection: every answer path — Pseudo-AI,
  Chimera (State Matrix/LIV/TTT-E2E/SuLoRA/ROSA/Gated DeltaNet/
  Titans MAL/RMA/JEPA), calculator grounding, knowledge base,
  reasoning core, code verification, and the coding harness — now
  proposes candidates into one shared selection seam (latent score
  + citation check) instead of answering through separate paths.
* Multiple-choice questions route through the calculator and
  knowledge-base paths inside that seam; code answers that fail
  verification are actively repaired and re-selected rather than
  shipped or dropped.
* Harness/finalize unified with the same executive: one finalize
  path for chat and coding answers. No GGUF/Seed tier; fully
  client-side, settings in WP Admin > Plugins.

= 0.6.6 =
* Bug hunt A/B/C: Plugins toggles that could never turn off,
  stale AI footprint on re-publish, host mirror dropping
  toggles, verifier forgery, repo-loop test overwrite,
  calculator date-subtraction override, Titans/Chimera NaN
  poisoning, stale IndexedDB shadowing, weight-editor budget
  bypass + prototype pollution, quadratic/memory DoS, REST
  leaks, missing disclosures, eager loading — all fixed with
  regression tests.
* Remainders: PHP linted with a real PHP 8.3 binary (9/9
  clean); standard-WP widget now loads only a 4,451 B loader
  (engine/knowledge fetch on first click, disclosures in the
  button's accessible name); real-browser validation found and
  fixed a Worker bootstrap bug that timed out every Worker
  verification in a real browser.
* Ten additions (lazy, Plugins toggles): failure-driven
  curriculum, self-consistency voting, citation verifier,
  golden regression canary, red-team suite, math proof
  checker lite, provenance/licensing manifest, local-only
  diagnostics, multilingual perception, accessibility.
* Citation verifier is a lexical+semantic hybrid (0.75
  semantic HDC768 + 0.25 lexical, hard numeral/entity/
  negation/antonym gates win): precision 1.000, recall 1.000
  on the 36-case fixture. Similarity + gates is not formal
  entailment.
* Phase-2 code verification: twelve mechanisms (static, types,
  unit, property, fuzz, differential, mutation, contracts,
  symbolic, taint, complexity, coverage) plus dependency/license
  audit, and 18 language adapters, as lazy-loaded client-side
  siblings — exported/loaded only when both code-verification
  toggles are on in Plugins settings (code_verify_enabled,
  default on; code_verify_max_ms budget, default 5000), never in
  the default payload. JavaScript/TypeScript execute in a Worker
  sandbox and earn 'verified' only with a passing oracle (unit
  examples, spec properties, or differential reference); SQL is
  static in the answer path (mini-engine SELECT subset is
  caller-invoked only) and WAT is validate/compile-only (never
  assembled or run), both capped at 'static-verified'; the other
  14 languages (Python — no runtime ships — Rust, C, C++, Java,
  Kotlin, C#, Go, PHP, Ruby, Swift, Lua, HTML/CSS, Shell) are
  static-only and likewise capped at 'static-verified', never
  'verified'. Labels/proof attach to the answer attribution and
  proof trace; a Titans verified trace is written only for
  'verified' code.

= 0.6.5 =
* Chimera Memory Layer weight programming: the Weight-Space
  Editor explicitly optimizes every Chimera memory branch
  (State Matrix, LIV, TTT-E2E, SuLoRA, ROSA, Gated DeltaNet,
  Titans MLP, JEPA, mixer gate) against a verified memory
  objective (recall, delayed recall, contradiction, multi-hop)
  with per-branch delta budgets, canary gate + byte-exact
  rollback, proof traces, delta export/import. Lazy-loaded
  client-side; toggle/budgets in Plugins settings.
* Frontier-gap round: reasoning-core training (synthetic verified
  curriculum, terms-guarded distillation, idle sessions), WebGPU
  compute with honest fallback, error-taxonomy tooling, knowledge
  coverage ingestion/gap reports, long-document hierarchical
  memory, repo-level coding loop (verified patches only),
  multimodal tiny encoders (table/chart/OCR-lite/image), and a
  Weight-Space Editor/Maximizer (snapshot + canary gate +
  byte-exact rollback, proof-traced). Lazy-loaded client-side;
  toggles/budgets in Plugins settings. Benchmarking only when
  ordered: pre-memory preset Off, post-memory preset 9B.
* Architecture additions: sleep consolidation with regression
  gate, calibrated uncertainty router (conformal abstention;
  escalation only to an owner-configured endpoint, off by
  default, keys never stored/exported), proof-carrying answer
  traces with deterministic replay, code execution verification
  loop (sandboxed, verified-only labelling), multi-hop
  retrieval with cited chains, skill library/program synthesis,
  prompt-injection isolation, latency/thermal governor, and
  per-user/per-site SuLoRA adapters. Lazy-loaded client-side;
  toggles in Plugins settings.
* Reasoning-core stage: 100M-class latent reasoning brain between
  Chimera memory and candidate generation, lazy-loaded client-side
  (packaging, not a separate AI), presets Off/1B(default)/4B/9B
  effective reasoning compute as an executive stage control in
  Plugins settings. WASM SIMD matvec with JS fallback; no server,
  no weight download.
* Chimera-memory stage (full Chimera+TITANs): composed gated
  Chimera layer (LIV, State Matrix, Gated DeltaNet, ROSA, SuLoRA,
  TTT-E2E, JEPA, Titans) runs on every answer, trained in-browser;
  Titans MAC/MAG/MAL modes + Chimera stage control in Plugins
  settings. No Seed AI/GGUF.
* Calculator stage: STANBEYOND Labs Calculator as the executive's
  numeric-perception and numeric-verification stage (exact compute,
  verification gate, Titans verified traces), default on, Plugins
  toggle as an executive stage control. Not a callable tool or
  bolt-on.

= 0.6.4 =
* Adds bounded premise-support traces, counterfactual checks, HDC variable binding, and evidence-scored multi-step procedural question re-querying.
* Keeps reasoning client-side and bounded; no Seed AI or GGUF is included.

= 0.6.3 =
* Adds bounded inspection of the natural-intent router's ranked candidates,
  rule reasons, confidence floor and intent-margin decision. This describes
  explicit software routing, not learned neural activations.

= 0.6.2 =
* Adds bounded exact integer segment-relation reasoning with an optional
  determinant-and-rule trace; the trace describes symbolic computation,
  not learned neural activations.

= 0.6.1 =
* Settings moved under Plugins > Orion-Synthexis (with Settings
  action link on the Plugins screen) — same screen in standard
  WordPress and StanPress Beyond; master enable toggle.

= 0.6.0 =
* SOUL.md / MEMORY.md / PERSONALITY.md identity files: developer
  defaults in settings or the Knowledge Pack folder, visitor
  overrides in the harness Identity tab (browser-only, never
  harvested, highest precedence), remember-that memory proposals,
  identity in skills export/import. No content/safety filters.

= 0.5.1 =
* Local-only privacy disclosure on all surfaces; standalone
  WordPress packaging (readme, uninstall cleanup, harness shortcode).

= 0.5.0 =
* Full client-side coding harness: three-layer Knowledge Packs,
  virtual workspace, sandboxed verifier, learned skills.

= 0.4.1 =
* Chat page, per-page widget, editor assistance, knowledge packs.

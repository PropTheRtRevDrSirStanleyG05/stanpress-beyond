# Orion-Synthexis (StanPress AI) by STANBEYOND (optional bundled plugin)

The AI's name is **Orion-Synthexis** (its original name); "StanPress AI"
remains only as the plugin slug/folder (`stanpress-ai`) for compatibility.
A custom persona name in settings overrides the default.

One unified executive architecture, client-side, for free static sites: whole-website
knowledge pack + optional Knowledge Pack folder, AI Chat page, tiny
per-page chat box, editor autocorrect/autofill/suggestions.
Inactive by default. Full docs: `docs/stanpress-ai.md` in the
StanPress Beyond repo.

Pseudo-AI, Chimera, the calculator, and the 100M reasoning core
are stages of one executive architecture — perception (including calculator numeric perception) → Chimera memory → the 100M reasoning core → candidate generation → verification → selection — not separate
modules or sidecars (Stanley, 2026-12-26). StanPress is fully unified
including Chimera (no GGUF/API tiers in the plugin; in KeimKern,
Chimera is instead shared across tiers via the `ChimeraState` bus).
Lazy-loaded files are
packaging; Plugins settings toggles/presets are executive stage
controls. The selection-path unification fix landed 2026-12-26
so candidates compete in selection; interconnection,
latency/parity, and citation-hedge fixes followed the same day
(plugin 0.6.8–0.6.10, KeimKern v0.3.15–v0.3.17 parity). KeimKern's
46-suite hedge-fixed pass 1 measured 40.05% on the Rust source; no
StanPress browser benchmark score is claimed.

The Chimera-memory stage — composed Chimera layer (LIV, State
Matrix, Gated DeltaNet, ROSA, SuLoRA, TTT-E2E, JEPA, Titans) — runs
on every answer in the visitor's browser, trained online and from
verified traces; Titans memory mode (MAL/MAC/MAG) and the Chimera
stage control live in Plugins > Orion-Synthexis. No Seed AI
weights, no GGUF.

Calculator stage: the STANBEYOND Labs Calculator is the executive's
numeric-perception and numeric-verification stage, running on every
answer (exact calculation, numeral verification, fail-closed on
undefined expressions) — an active internal stage, not a callable
tool or bolt-on. Its Plugins-settings toggle (default on) is an
executive stage control.

Reasoning-core stage: a 100M-class latent reasoning brain between
Chimera memory and candidate generation (lazy-loaded when chat
opens — packaging, not a separate AI — fully client-side), with
presets Off / 1B (default) / 4B / 9B effective reasoning compute as
an executive stage control in Plugins settings. No token head, no
server, no weight download.

Architecture additions (lazy-loaded, toggles in Plugins
settings): sleep consolidation with a regression gate,
calibrated uncertainty router with conformal abstention
(escalation only to an owner-configured endpoint, off by
default; API keys never stored/exported), proof-carrying
answer traces with deterministic replay, sandboxed code
execution verification (verified-only labelling), multi-hop
retrieval with cited chains, skill library/program synthesis,
prompt-injection isolation, latency/thermal governor, and
per-user/per-site SuLoRA adapters.

Chimera Memory Layer weight programming (lazy-loaded, toggle +
per-branch budgets in Plugins settings): the Weight-Space
Editor explicitly optimizes every Chimera memory branch
(State Matrix, LIV, TTT-E2E, SuLoRA, ROSA, Gated DeltaNet,
Titans MLP, JEPA, mixer gate) against a verified memory
objective (recall, delayed recall, contradiction, multi-hop)
with per-branch delta budgets, snapshot + canary gate +
byte-exact rollback, proof traces, and delta export/import.
No server, no GGUF, no Seed weights.

Code verification by language (lazy-loaded, Plugins settings
`code_verify_enabled`/`code_verify_max_ms`): twelve mechanisms
(static, types, unit, property, fuzz, differential, mutation,
contracts, symbolic, taint, complexity, coverage) plus
dependency/license audit across 18 language adapters.
JavaScript/TypeScript execute in a nonce-authenticated Worker and
earn 'verified' only with a passing oracle; SQL is static in the
answer path, WAT validate/compile-only, and the other 14 languages
(including Python — no runtime ships) are static-only, capped at
'static-verified', never claimed as run.

Ten additions (lazy-loaded, Plugins toggles): failure-driven
curriculum, self-consistency voting, lexical+semantic hybrid
citation verifier (hard numeral/entity/negation gates; similarity
is not formal entailment), golden regression canary, red-team
suite, math proof checker lite, provenance/licensing manifest,
local-only diagnostics, multilingual perception, accessibility.
The standard-WordPress widget loads only a small loader; the engine
and knowledge fetch on first click.

**Privacy disclosure (fixed, non-removable):** Orion-Synthexis runs
locally in your browser. Your personal Knowledge Packs and chats
stay on your device — the website you are visiting never harvests
them to improve this AI or to help build other AI.

GPL-2.0-or-later. Ported mechanisms from Synthexis KeimKern Studio
(MIT, Stanley Garland).

## Identity files (0.6.0)

`SOUL.md` (who the AI is), `PERSONALITY.md` (tone/style), and
`MEMORY.md` (durable facts/preferences). Developer defaults in
Plugins > Orion-Synthexis (textareas, .md import, templates) or as
`SOUL.md`/`MEMORY.md`/`PERSONALITY.md` in the Knowledge Pack folder.
Visitors override locally in the harness Identity tab — highest
precedence, browser-only, never harvested. "Remember that …" in chat
proposes a MEMORY.md update for approval. No content/safety filters.

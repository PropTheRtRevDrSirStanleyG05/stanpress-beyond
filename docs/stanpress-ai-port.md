# Orion-Synthexis (StanPress AI) — unified-executive port inventory

Faithful-port ledger for Synthexis KeimKern Studio (MIT, Stanley Garland)
→ Orion-Synthexis client-side JS (plugin slug `stanpress-ai`). The
ported system is one unified executive architecture (perception (including calculator numeric perception) → Chimera memory → the 100M reasoning core → candidate generation → verification → selection);
Pseudo-AI, Chimera, the calculator, and the reasoning core are its
stages, not separate modules — ledger sections/files below are
packaging and port bookkeeping. Settings toggles are executive
stage controls. StanPress is fully unified including Chimera (no
GGUF/API tiers in the plugin; in KeimKern, Chimera Memory Layers are
shared across Tier 1/Tier 2/Tier 3 via the `ChimeraState` bus). A selection-path unification fix (candidate
competition in selection), interconnection, latency/parity, and
citation-hedge fixes landed 2026-12-26 (plugin 0.6.7–0.6.10 /
KeimKern v0.3.14–v0.3.17 parity; docs/interconnection-parity.md). Source audited 2026-12-19 at synthexis
`c341b36` (136 Rust files in `src/`, ~210k lines; brain CPU-reference
math lives in `gpu_pseudo.rs` ll.199–450, delegated to by
`pseudo_brain.rs`). Status: **ported** (same formulas/constants, parity
tests), **partial** (subset ported), **out of scope by design** (Stanley 2026-12-19: GGUF + Seed AI are
NOT being added — only Chimera Layers + Pseudo-AI Tier, client-side,
for free GitHub Pages / Cloudflare Pages ToS support).

### Benchmark scope

The 46-suite scores in the [consolidated Synthexis Pseudo-AI report](https://github.com/PropTheRtRevDrSirStanleyG05/synthexis-keimkern-studio/blob/main/docs/benchmarks/pseudo-benchmarks.md) (latest: v0.3.17 hedge-fixed pass 1 OFF pre-memory 7,698/19,221 = 40.05%; pass 2 9B dropped per Stanley's 30-second rule) apply to the tested Synthexis Rust source and its stated configuration only. They are not measurements of this browser plugin and must not be transferred to StanPress as answer-quality, speed, or parity claims. The StanPress plugin needs its own matched browser evaluation before product-level benchmark scores can be stated.

Parity notes: Rust brain/Chimera math is `f32`; JS uses Float32Array +
`Math.fround` at storage points (tests use Rust tolerances 1e-3–5e-3).
`u64` hashes/RNG use BigInt masking. Rust `max_by` last-max tie-breaks
are replicated where noted.

## Brain / Chimera core

| Mechanism | Rust source | Status | JS home |
|---|---|---|---|
| HDC token_hv/bundle/cosine DIM=32 | pseudo_brain.rs, gpu_pseudo.rs | ported | core |
| CfC liquid step | gpu_pseudo.rs cpu_cfc_step | ported | core |
| DEQ damped fixed-point | gpu_pseudo.rs cpu_deq_solve | ported | core |
| Titans memory (SiLU MLP, surprise-gated momentum write) | pseudo_brain.rs, cpu_titans_read | ported 2026-12-19; **full MLP write (w1+w2+biases) + persistent tokens + MAC/MAG/MAL 2026-12-25** (initial read unchanged, write trajectory no longer w2-only) | core |
| ESN reservoir + RLS readout (λ=0.99, P=100I) | pseudo_brain.rs, cpu_esn_step | ported 2026-12-19 | core |
| Hypernetwork modulation (gate/budget/titans_gate/route) | pseudo_brain.rs hypernetwork_head | ported 2026-12-19 | core |
| JEPA-MCTS UCB search (caller value fn) | pseudo_brain.rs JepaMcts | ported 2026-12-19 | core |
| Active-inference ensemble uncertainty/action | pseudo_brain.rs | ported 2026-12-19 | core |
| Confidence Calibration bins + ECE | pseudo_brain.rs:740 | ported 2026-12-19 | core |
| CentralExecutive process() bottleneck | pseudo_brain.rs | ported (process + finalize candidate-vary via fluency Voice); **composed Chimera layer wired into process + finalizeAnswer 2026-12-25** | core/ml |
| Widening, predictive coding, teacher distiller, negative memory, RSI, skill graph, MapElites, denoising rewrite, discourse/style/coreference, protected spans | pseudo_brain.rs | ported 2026-12-19 | ml |
| Brain state save/load KEIMBRN1 | pseudo_brain.rs | ported 2026-12-19 (byte-compatible + IndexedDB/localStorage BrainStore, on-device only); **optional versioned chimera-pack tail 2026-12-25** (legacy states load, old loaders ignore tail) | ml |
| Gated DeltaNet state step S'=αS(I−βkkᵀ)+βvkᵀ — **library-only parity reference** (production branch in core ChimeraLayer) | gated_delta.rs | ported 2026-12-19 (state step + mixer fwd/bwd, FD-checked) | reason |
| ROSA suffix-automaton indices — **library-only parity reference** (production branch in core ChimeraLayer) | rosa.rs | ported 2026-12-19 (SAM indices + adapter grads, FD-checked) | reason |
| State Matrix mixer forward — **library-only parity reference** (production branch in core ChimeraLayer) | state_matrix.rs | ported 2026-12-19 (forward + BPTT, FD-checked) | reason |
| SuLoRA adapter forward — **library-only parity reference** (production branch in core ChimeraLayer) | sulora.rs | ported 2026-12-19 (forward + backward, FD-checked) | reason |
| Rule-110 CA reservoir | reservoir.rs | ported 2026-12-19 | reason |
| LIV / TTT-E2E hidden state | ttt_*.rs, keimkern.rs, architecture.rs | **implemented 2026-12-25 as unseeded mechanisms** (Stanley re-scope: deterministic knowledge/config-derived init + in-browser training; seeded Chimera recurrence / Seed weights still NOT added) | core |
| JEPA latent predictor / SIGReg / StatePredictor | jepa.rs, jepa_bridge.rs, gpu_jepa.rs | ported 2026-12-19 (CPU math + bounded in-browser training on knowledge pack, caps 2000 updates/32 batch); **JEPA first-class Chimera branch (context/EMA-target/predictor/SIGReg) in core ChimeraLayer 2026-12-25** | ml/core |
| Specialist hypernet mix DIM=128 | pseudo_hypernet.rs | ported 2026-12-19 | ml |
| Symbolic2 (ontology, MegaHAL, symbolic TTT/JEPA, FF-DEQ) | pseudo_symbolic2.rs | ported 2026-12-19; SymbolicTtt/SymbolicJepa/CfcCell/DenseDeq/TitansMemoryP **library-only** (production equivalents in core Chimera/brain) | symbolic |
| Paradigms spikes (dynamics/memory/planning/training) | paradigms_*.rs | ported 2026-12-19 (CPU math cores, labelled research ablations) | symbolic |

### Composed Chimera layer (2026-12-25, Stanley: full Chimera+TITANs)

Audit on 2026-12-25 found Titans live in the Pseudo-AI brain but
no composed Chimera layer: the reason/ml mixer ports were never
instantiated outside tests, LIV/TTT-E2E were excluded, SuLoRA was
zero-init identity. Fixed in core (`stanpress-ai.js`, always
loaded, runs on every answer via `Brain.process` — including
retrieval and honest-decline paths — and `MlBrain.finalizeAnswer`):

- Eight gated parallel branches over the DIM=32 brain latent:
  LIV (liquid input/state projections + input-varying decay,
  first, like KeimKern's per-layer LIV), State Matrix, Gated
  DeltaNet, ROSA (16ch × 4-bit sign-suffix pattern codes),
  SuLoRA (routed subspace experts), TTT-E2E hidden state
  (test-time-training inner loop on fast weights, forgetting
  toward slow init), JEPA (first-class branch per Stanley 2026-12-25: context encoder +
  EMA target encoder + predictor + SIGReg anti-collapse), Titans.
  Softmax gate mix with per-branch output gains; online training
  toward the DEQ latent each answer; verified traces train the
  whole layer via TeacherDistiller (SuLoRA leaves identity).
- Titans as a Chimera branch with selectable MAC (memory-as-
  context) / MAG (memory-as-gate) / MAL (memory-as-layer, default)
  in WP Admin → Plugins; one shared TitansMemory with the brain;
  full w1+w2+bias gradient, momentum surprise, forgetting,
  surprise gate, persistent memory tokens.
- No Seed AI weights, no GGUF: deterministic closed-form init
  offset by a knowledge-pack/config hash, trained in-browser.
  Persistence: KEIMBRN1 chimera tail + UnifiedSession
  chimera/ttt/jepa blobs are real layer state; on-device only,
  disclosures unchanged and still true.
- Library-only parity references (documented in file headers):
  reason.js mixer forwards, ml.js mixer backward passes,
  symbolic SymbolicTtt/SymbolicJepa/CfcCell/DenseDeq/
  TitansMemoryP, extra MosLoraAdapter. TitansParadigms/
  AgentMemory and JepaGate remain wired internally in extra.
- Tests: `stanpress-ai-chimera.test.ts` (17) — wiring per answer,
  recall under interference, MAC/MAG/MAL, train-vs-frozen
  ablation, branch synthetic improvement, persistence round-trips.

## Pseudo-AI answering

| Mechanism | Rust source | Status | JS home |
|---|---|---|---|
| BM25 k1=1.5 b=0.75 + idf | pseudo_ai.rs | ported | core |
| Corpus BM25 k1=1.2 b=0.45, title 2×, MC bonus [-1,3], fact_answer | pseudo_corpus.rs | ported over knowledge pack (SimpleWiki corpus itself not bundled — site knowledge pack replaces it) | core/ml |
| grammar_fix, Damerau-Levenshtein spell | pseudo_ai.rs | ported | core |
| LZ77 lz_len + NCD (window 4096) | pseudo_ai.rs | ported 2026-12-19 | core |
| ID3 decision tree + NCD classification | pseudo_ai.rs | ported 2026-12-19 | core |
| Extractive QA typed span (who/when/how-many/where) | conversational.rs | ported 2026-12-19 | core |
| Extractive summary (mean-TF) | conversational.rs | ported (core TF+HDC+CfC variant + fluency long-form) | core/fluency |
| Self-consistency parse/extract/vote | pseudo_self_consistency.rs | ported 2026-12-19 | core |
| MC ensemble ballots / entailment / boolq / WiC / tracking | pseudo_structured.rs | ported 2026-12-19 | core/symbolic |
| KB fact_answer/kb_bonus/commonsense_bonus tables | pseudo_kb.rs (2,887 lines) | ported 2026-12-19 (all 29 tables, 2,452 entries, generated by scripts/gen-stanpress-ai-kb.mjs) | kb |
| Math word-problem solver (23 handlers) | pseudo_math2.rs | ported 2026-12-19 (reason subset + symbolic numericTarget2Extra remainder) | reason/symbolic |
| Python code-body synthesis templates | pseudo_code2.rs, pseudo_structured.rs, pseudo_longform.rs | ported 2026-12-19 (~90 code2 templates + 22 longform templates × py/rs/js) | symbolic/fluency |
| Intent classifier HDC-512 + NCD, sentiment, topic, forms, Markov, retrieval dialogue, deep_answer | conversational.rs | ported 2026-12-19 | fluency |
| Natural-intent router (57 intents in Rust) | natural_intent.rs | ported 2026-12-19 | fluency |
| Fluency vary/compose/Markov/fuzzy-intent | pseudo_fluency.rs | ported 2026-12-19 | fluency |
| Long-form/opinion/multihop/factuality/critique | pseudo_longform.rs | ported 2026-12-19 | fluency |
| PCFG/FST generation | pseudo_generation.rs | ported 2026-12-19 | fluency |
| Interval abstract interpretation | pseudo_abstract.rs | ported 2026-12-19 | symbolic |
| Everywhere surfaces/fact store/route_cheapest/dedupe | pseudo_everywhere.rs | ported 2026-12-19 (client-side parts) | symbolic |
| IR/FM-index/random-indexing/e-graph/CEGIS/ATN/AIML/CBR/gate | pseudo_ir.rs | ported 2026-12-19 (mmap zero-copy view has no browser equivalent; in-memory bytes()/parse() round-trip) | symbolic |
| Disk n-gram corpus index | corpus_index.rs | out of scope by design (filesystem corpus; knowledge pack replaces it) | — |

## Symbolic / reasoning / ML sweeps

| Mechanism | Rust source | Status | JS home |
|---|---|---|---|
| Dung grounded extension | pseudo_sweep_reason.rs | ported 2026-12-19 | reason |
| AGM belief revision | pseudo_sweep_reason.rs | ported 2026-12-19 | symbolic |
| d-separation (Bayes-ball) | pseudo_sweep_reason.rs | ported 2026-12-19 | reason |
| Linear SCM do/counterfactual | pseudo_sweep_reason.rs | ported 2026-12-19 | symbolic |
| Nash 2×2 pure+mixed, Shapley exact | pseudo_sweep_reason.rs | ported 2026-12-19 | reason |
| Vote/stable-matching/Vickrey/fair division | pseudo_sweep_reason.rs | ported 2026-12-19 | symbolic |
| Graph: Dijkstra, BFS/PageRank, SCC | pseudo_sweep_reason.rs, pseudo_more_ml.rs | ported 2026-12-19 (incl. Dinic/Hungarian/centrality/coloring/clique/cover) | reason |
| Exact Bayes net enumeration | pseudo_bayes.rs | ported 2026-12-19 (exact + likelihood-weighting sampling) | reason |
| CSP AC-3 + MRV | pseudo_csp.rs | ported 2026-12-19 | reason |
| Congruence closure, STRIPS/CTL, CYK/DFA/Petri/RREF/flow/MSF | pseudo_equality/formal/foundations.rs | ported 2026-12-19 | symbolic |
| HMM/MDP/knapsack/assignment/QM/Dijkstra/alignment/LP/hull/inside/segments/critical/Datalog | pseudo_more_reasoning.rs | ported 2026-12-19; exact integer segments + explanation trace added 2026-12-21; Datalog premise support + single-fact counterfactual inspection added and tested; bounded Datalog trace added 2026-12-22 | symbolic |
| SAT/WalkSAT/SMT/minimax/expert/SQL/music/chemistry | pseudo_more_symbolic.rs | ported 2026-12-19 | symbolic |
| Sketches: Bloom, Count-Min, HyperLogLog, MinHash | pseudo_sweep_ml.rs | ported 2026-12-19 | symbolic |
| Classical ML classifiers/clustering/kernels/HMM/Kalman/bandits/optimizers/signal FFT | pseudo_sweep_ml.rs (45 mechanisms) | ported 2026-12-19 incl. answer() dispatcher | ml |
| Anomaly/forecast/CF/language-id/LDA/kmeans/PCA/PPM | pseudo_more_ml.rs | ported 2026-12-19 | ml |
| NLP sweep (stem/readability/POS/NER/NLI/…) | pseudo_sweep_nlp.rs | ported 2026-12-19 incl. dispatcher | ml |
| Tool routing / credibility / MCP catalog+api seams | pseudo_tools.rs | ported 2026-12-19 client-side (fetch_and_summarize excluded by design: no server fetch on static hosting; host owns transport) | ml |
| Multimodal-lite image/audio/table/chart | pseudo_multimodal.rs, pseudo_more_media.rs | ported 2026-12-19 incl. dispatcher + PNM/BMP decode (PNG/JPEG via browser decoder seam) | ml |
| Entity/event graph with conflicts | entity_graph.rs | ported 2026-12-19 (KEIMGR1+CRC32) | ml |
| Quantization calibration GPTQ/AWQ/LoRA-residual | calibration.rs | out of scope by design (seedification tooling) | — |

## Datalog premise inspection and bounded trace

`datalog: ...; explain=true` returns one smallest supplied-fact support found within the bounded proof results for each answer, then removes each base fact in turn and reruns the query. The `counterfactual-flips` field lists single-premise removals that make that answer unprovable; an alternate proof keeps it stable. Explanation mode is capped at 32 base facts and declines if a rerun exceeds the ordinary bounded search limits.

`datalog: ...; trace=true` adds one selected successful backward-proof path per answer: numbered rule applications rendered as derived atoms, matched base facts, and premise support. Failed branches are omitted. Across the response, trace details are capped at 128 events and 4,096 event-text bytes; when another event would exceed either cap, the output appends `trace-truncated=true (caps: 128 events / 4096 bytes)` while preserving the proof results. Rust and browser regressions cover grounded transitive traces, unchanged default output, and explicit truncation; the browser suite also covers combining `explain` and `trace`.

This is symbolic rule-proof provenance and an algorithm trace over caller-supplied facts and rules—not neural activation/circuit interpretability, an SAE, or evidence of real-world causality. A neural state-inspection lens and the recurrent latent-reasoning-core proposal remain unimplemented.

## Out of scope by design (Stanley, 2026-12-19)

GGUF and Seed AI from Synthexis are NOT being added. Only the Chimera
Layers + Pseudo-AI Tier port, client-side, so free static sites keep
GitHub Pages / Cloudflare Pages ToS support. Out of scope, not gaps:
GGUF runtime/dequant, seedify family, seeded Chimera weights, GPU
kernels (`gpu_*.rs`), native low-bit/BitNet runners, model training,
conductor/cluster, MCP/API servers, Android picker, OTA/update,
library tiering, sandbox execution, media codecs, disk corpus index,
quantization/seedification calibration.

## Static-host compliance (GitHub Pages + Cloudflare Pages free tiers)

Purely static files, no server code. Export adds `.nojekyll` (Jekyll
bypass on GitHub Pages; harmless elsewhere). All AI asset paths are
lowercase, case-sensitive-safe, and relative: widget/chat script src
is depth-relative, lazy modules + `knowledge.json` resolve relative
to the core script URL, so project-pages subpaths
(`user.github.io/repo/`) and custom domains both work — QA serves the
fixture under `/project-subpath/` to prove it. Largest single file is
the lazy ML module (~505 KB raw, ~146 KB gzip), far under Cloudflare
Pages' 25 MiB per-file limit and GitHub Pages' 100 MB file / ~1 GB
site guidance; total AI assets ~1.13 MB raw. No symlinks.

## Module sizes (shipping)

Core `stanpress-ai.js` (55,657 B) loads always (defer). Lazy modules
load only when a question needs them: reason 33,555 B (math/MC),
kb 142,523 B (52,155 gzip; fact tables), fluency 205,580 B
(intent/conversation/long-form), symbolic 176,597 B (payload
reasoning), ml 504,841 B (~146 KB gzip; ML/NLP/brain/JEPA/persistence).
Retrieval-only visitors pay core + knowledge.json only. Sizes asserted
in tests (`stanpressAiModuleBytes`, 25 MiB static-host ceiling).

## WASM evaluation (2026-12-19)

No Rust toolchain on the build VM (`rustc`/`wasm-pack` absent), and the
brain math is DIM=32 closed-form loops: JS executes a full
process()+DEQ(24) in well under a millisecond, so WASM offers no
measured fidelity win (f32 parity already via Float32Array/fround) and
would add a wasm-bindgen shim + binary larger than the JS it replaces.
Decision: stay JS; revisit only if a future mechanism is compute-bound
(e.g. FFT/sweep-ML at scale) with a measured benchmark.

## Full-scale parity audit + caveat fixes (2026-12-19, plugin 0.4.0)

Stanley: "Fix the caveats. Approximations should be replaced by full
scale versions." Systematic audit vs current Synthexis clone (137
files, 213,568 lines; strict in-scope unified-executive (Chimera/Pseudo-AI stages) 49 files /
87,703 lines, 511 Rust #[test]s; out-of-scope 76 files / 115,810
lines GGUF/Seed/GPU/training/cluster/native).

Replaced with full-scale faithful versions (parity tests each):
OCR segmentation + table-QA phrasing + PPM f32/escape_debug verbatim
(pseudo_multimodal/pseudo_more_ml); pure-JS PNG decoder (DEFLATE,
Adam7, CRC); publisherKey exact suffix set; strict base64; deep-layer
conversation-summary + context-QA + extractive summary/QA/paraphrase
branches (conversational.rs); full identity/capabilities templates;
fluency answer(); UTF-8 byte limits; Unicode word splitting;
symbolic2 exact constants (LIQUID_WIDTH=8 horizons [0.25,1,4],
DEQ_WIDTH=16 lanes 2 iter 4..32, FF_WIDTH=16 layered, reservoir
lambda 0.99 MAX 128 RLSRSV1); everywhere complete (refusal audit,
curriculum, checklists); paradigms harness reports (10 ablations);
all 23 math2 handlers in reason+symbolic (144 Rust vectors each);
editor appendFallback implemented; browser seams full adapters
(createImageBitmap image, WebAudio audio, video frames, fetch
summarize, MCP fetch transport — user-configured endpoints only);
JEPA invented caps removed (caller-driven uncapped + async chunked
progress/cancel, bit-identical math); finalize/summarize force-load
fluency Voice; persona name+voice configurable in plugin settings,
threaded through export chat/widget/knowledge.json/editor.
Previously unledgered files ported into lazy stanpress-ai-extra.js
(228,808 B): agent_memory, alternatives, cascade tiers 0-5 + JEPA
gate, corpus_semantics, moslora, procedural_qa (+structured),
self_improve, pseudo_ai_coding_extra/tasks,
pseudo_ai_generation_learning; partial-scope: community_knowledge
(Ed25519/disk host seams), lit_tech (SeedLM/KD out), lowram_coding
(git/LSP/native parsers out), session_state (seeded absorb out);
auto_learn out of scope (seed training + sandbox).

Parity verdict: mechanism parity in-scope — every Chimera Layer +
Pseudo-AI mechanism is ported at full scale (exact dimensions:
brain DIM=32, HDC-512, hypernet-128, KB 2,452 entries, 57 intents)
or replaced above. NOT line-for-line transliteration (~210k Rust
lines -> ~1.55 MB JS) and NOT behavioral/score parity proof: JS
tests 545 total, ~99+ titles cite Rust vectors vs 511 Rust in-scope
tests (~19-25% vector coverage); expanded fixture benchmark 34/34
(fixture only). Remaining hard limits with evidence: SimpleWiki
corpus (~68 MB index) not bundled — site knowledge pack replaces it
(static-host infeasible unsharded); mmap FM-index has no browser
equivalent (in-memory round-trip); sync JPEG decode impossible in
browser (async createImageBitmap seam provided; PNG pure-JS sync);
OCR backend always cpu; escape_debug exotic-codepoint printability
approximated by Unicode categories; paradigms harness f64 vs Rust
f32 (close, not bit-identical; heavy ablations manual-verified);
host app has no persona input UI yet (plugin settings + export
options carry it). Rust-faithful lite/heuristic mechanisms (OCR-lite
design, sep-CMA-lite, heuristic NLI/POS/NER, Acklam norm_ppf) are
the Rust algorithms themselves, not JS reductions.

Sizes 0.4.0: core 94,811 B; reason 65,504; kb 142,523; fluency
218,986; symbolic 259,557; ml 529,331; extra 228,808; editor
11,486. Total AI assets ~1.55 MB raw, all lazy except core, largest
file far under Cloudflare 25 MiB / GitHub Pages limits.

## Natural-intent mechanism inspection (plugin 0.6.3)

The existing faithful 57-intent router now exposes a bounded decision report
through `StanPressAI.inspectNaturalRouteAsync(query)` and the fluency module's
`explainRoute(query)`. It reports ranked candidate intents, the router's actual
rule-family reasons and confidence scores, the 0.80 acceptance floor, the 0.06
minimum gap between different intents, and whether routing, a guard, no match,
a low score, or ambiguity determined the result. Candidate records omit the
user payload and are capped at eight; omitted candidates are counted. The
selected route preserves the existing canonical shape and does not change
answer generation. This is inspectability of deterministic software routing,
not learned neural activation or Transformer-circuit interpretation.

## Exact segment geometry (plugin 0.6.3)

Ported from `src/pseudo_more_reasoning.rs` in the local Synthexis snapshot at
`d322011` plus this task's local, unpushed feature change. The `segments:`
prefix accepts integer endpoints bounded to ±1,000,000,000 and classifies
closed segments as proper crossings, touches, positive-length collinear
overlaps, or disjoint. Rust uses `i128` determinants; the browser port uses
`BigInt`, preserving exact orientation signs and determinant strings beyond
JavaScript's safe-integer range. `explain=true` returns the four determinants
and the branch rule. This is an inspectable symbolic-algorithm trace, not
learned-neural-activation or circuit interpretability. Tests cover Rust-vector
classifications, point-segment degeneracy, exact large determinants, trace
text, coordinate bounds, and strict field/value rejection. Scope remains only
Chimera Layers + Pseudo-AI; Seed AI and GGUF are excluded.

## HDC variable binding and retrieval controls (Stage 3)

The client-side symbolic `HyperVec` now names unbinding explicitly (elementwise
product is self-inverse) and resolves bundle ties using the first vector, like
the Rust implementation. Multi-role tests cover orthogonal additions, distractor
codebooks, and swapping two fillers between roles; the primitive binding is
commutative, so role identity is tested only after bundling distinct pairs.

The seeded browser fixture uses 512 Float32 dimensions, 8 bindings, 64
candidates, and 16 trials (128 known-role queries). Before assertions were set,
it measured 127/128 top-1 retrievals (99.22%), mean true score 0.27335 versus
mean strongest incorrect score 0.10144, and absent-role top-score mean/maximum
0.10693/0.12891. These browser vectors are Float32-backed, not a matched-byte
comparison with the packed Rust benchmark. The test keeps only empirical
regression bands for top-1 rate, mean score separation, and absent-role maximum;
it does not promote this small fixture into a product similarity cutoff.
Existing `AgentMemory` product thresholds remain unchanged. Scope remains the
client-side Chimera Layers + Pseudo-AI port; Seed AI and GGUF are excluded.

## Calculator grounding (2026-12-25, shipped plugin 0.6.5)

Stanley's ruling: the STANBEYOND Labs Calculator implemented into
the Pseudo-AI "not as a callable tool but as an active part of
the Pseudo-AI doing accurate calculations to ground it and
prevent hallucinations." Mirrors KeimKern
`docs/calculator-grounding.md` / `src/calc_grounding.rs`.

- Engines embedded verbatim in core `stanpress-ai.js` (always
  loaded, no lazy gap): `calc-engine.js` (expression parser, no
  eval), `diff-engine.js` (symbolic diff/integ/expand/Taylor),
  `tools-engine.js` (units + dimensional unit expressions,
  matrix, stats, solvers, number theory, TVM, complex, dates,
  triangles, DFT, elements, NL ask + word numbers). Only the
  `module.exports` tails were removed. Core grew 150,053 ->
  271,086 B (+121,033 B: ~104 KB engines + ~17 KB grounding);
  still far under static-host file limits.
- Mechanism: deterministic numeric perception on every answer
  (Brain.process, KnowledgeBase.answer incl. retrieval/decline,
  MlBrain.finalizeAnswer) -> exact result into DEQ latent +
  protected values -> verification gate (step claims corrected,
  bare wrong numerals replaced, uncomputable expressions fail
  closed with a cannot-compute-exactly statement, prose numerals
  traced/counted not rewritten) -> verified traces written to
  Titans (brain + Chimera branch, deduped). Grounding status in
  answer attribution. Toggle in WP Admin -> Plugins
  (`calculator_grounding_enabled`, default on), exported to
  static config + host mirror. Not a tool endpoint or UI page.
- Honest bounds: JS float64 arithmetic (integers exact to 2^53,
  programmer ops BigInt-exact; formatResult 12 significant
  digits) — KeimKern's Rust port adds exact rationals, this JS
  original does not claim them. Plot requests are not rendered
  by grounding. The original nlAsk unit phrasing returns an
  identity ("5 km = 5 km"); grounding perceives unit conversion
  itself via convertUnits and never injects the identity.
- Evidence: new stanpress-ai-calculator-grounding.test.ts 14/14
  (perception, gate, wiring, settings); differential fuzz 2,600
  generated expressions 0 mismatches; 40 symbolic derivatives
  checked numerically 0 mismatches; wrong-draft battery 4/4
  corrected/hedged through finalizeAnswer; numeric QA 30q
  through Pseudo-AI with all tiers loaded: grounding OFF 29/30
  (word numbers missed), ON 30/30, hallucinated-numeral answers
  0 both ways — existing exact tiers already cover most of the
  set, the gate is the discriminating evidence. Plugin suite
  442/442 (17 files, --testTimeout=60000), tsc clean.

### Recurrent Reasoning Core (2026-12-25, Stanley: presets, 1B default)

- Lazy sibling `stanpress-ai-reasoning.js` (32,841 B; loaded on
  chat open / widget open / question modules, never default
  payload). Mechanism parity with KeimKern `src/reasoning_core.rs`:
  103,959,552 parameters (bridge 6,881,280; mixers 36,028,416;
  JEPA 21,233,664; SuLoRA MoE 39,223,296; readout 592,896),
  d=768, 12 macro-blocks, Chimera formula, no token head, no
  persistent-memory role (scratchpad isolation tested).
- Presets Off=1 pass / 1B=10 (default) / 4B=40 / 9B=90 effective
  parameter-passes (loops x branches 1x1 / 2x5 / 4x10 / 6x15),
  FiLM loop conditioning, anchor re-injection, calculator
  checkpoints every 2 loops with correction re-anchoring,
  hypernetwork phases, negative-memory rejection, adaptive
  halting. Setting `reasoning_preset` in WP Admin -> Plugins
  through PHP/static export/host mirror; attribution carries
  preset/passes/halt/strategy/latency.
- Delivery: stored packed ternary, deterministic init (JS init
  sequence differs from Rust; mechanism parity, not identical
  weights), per-tile materialization, bounded LRU tile cache +
  WASM arena (default 112 MiB cap; resident measured 88.8 MB
  after 1B, 99.0 MB after 9B in Node env). No weight download:
  packed ternary would be 24,950,292 B / Q8 103,959,552 B if
  exported, never shipped. Trained readout residual + negative
  latents persist on-device (IndexedDB/localStorage, versioned
  CRC-checked state, legacy/corrupt fail closed).
- Compute: embedded WASM SIMD int8 ternary matvec (2,664 B,
  clang wasm32 simd128; fill_codes + matvec_q) with JS
  typed-array fallback; WebGPU probed only, not claimed.
- Training: synthetic verified curriculum (calculator/logic/
  state-tracking) latent regression; held-out MSE
  0.01631 -> 0.01193 (tiny config, 200 steps); reasoning subset
  latent MSE Off 0.01546 vs 1B 0.01495. In-browser verified-trace
  training from calculator traces in Brain.process.
- Evidence: new stanpress-ai-reasoning-core.test.ts 13/13
  (param budget, preset caps, scratchpad isolation, calculator
  checkpoint correction, persistence, Brain/MlBrain wiring,
  full-config latency/resident); plugin suite 455/455 (18 files,
  --testTimeout=60000), tsc clean. Honest bounds: deterministic-
  initialized weights, not frontier-trained; Node shared-CPU
  latency is not a phone claim; AI Mode projections not claimed.

### Architecture additions (2026-12-25, Stanley: "Add all of them, full integration")

- Two lazy siblings loaded on chat open / widget open / question
  modules, never default payload: `stanpress-ai-plus.js`
  (63,748 B) and `stanpress-ai-skills.js` (64,523 B); both in
  static export lazy modules + module byte accounting; plugin
  package includes them via the assets allowlist. Settings for
  every addition in WP Admin -> Plugins through PHP sanitize /
  inline config / static export / host mirror. Escalation is
  off by default, endpoint URL only; API keys are never stored
  in PHP settings or exported (visitors supply their own
  locally). No GGUF/Seed, no server execution, no safety
  filters (security guards only).
- 1. Sleep consolidation + regression gate (plus): snapshot of
  Chimera pack (incl. shared Titans), reasoning state, calc
  trace keys, router/skill stats; dedup, contradiction
  resolution (higher trust, tie newer), forgetting decay
  (30-day half-life importance, 90-day low-value drop, 512
  cap), anchor replay via Chimera trainVerified + reasoning
  trainVerifiedTrace, held-out canary before/after, commit
  only on pass else exact rollback (poisoned test canary
  0.9131 -> 0.5938 rolled back byte-exact; good update
  0.9131 -> 0.9195 committed in 8.3 ms). Idle scheduling via
  requestIdleCallback in browsers; persistence bounded 4 MiB
  (snapshot 187,059 B resident / 247,675 B serialized in test).
- 2. Calibrated uncertainty router (plus, <1 MB; 527 B
  serialized in test): per-task Beta stats (priors
  off .55/1b .70/4b .82/9b .88; latency priors calibrated to
  measured reasoning latency 550/1600/4100/7900 ms, EMA-learned),
  conformal nonconformity calibration, lowest preset at/below
  user ceiling predicted to succeed within latency budget;
  abstains when conformal p < 0.1 with no configured escalation;
  escalation decided only when configured+enabled. Wired into
  Brain.process (task classification, governor cap first,
  outcome learning, attribution).
- 3. Proof-carrying answers (plus): hash-sealed structured
  trace (citations, calculator checks, preset/passes/halt,
  confidence, verified/generated spans, sampled state snapshot
  hash; cyrb53 drift seal, not cryptographic), timestamp
  excluded from trace hash, deterministic replay against the
  KB, inspectable textContent-only <details> in chat.
  KnowledgeBase.answer attaches result.proofTrace/proofStatus.
- 4. Code execution verification (skills): Worker-isolated
  sandbox in browsers (resource caps, no network), bounded
  mutation repairs (operator/comparison/off-by-one/missing
  return), verified-only labelling, unverified returns original
  code; verified traces train Titans/Chimera/reasoning and
  enter the skill library. Node test env uses a labelled
  function-fallback: async hangs time out, but a synchronous
  infinite loop cannot be preempted there (Worker contains it
  in browsers) — documented bound, not hidden.
  KnowledgeBase.verifyCode is the public async API.
- 5. Multi-hop retrieval (skills): hybrid BM25 + HDC bundle +
  d=768 bridge embeddings, reasoning-style query decomposition,
  source-trust/temporal scoring, entity-probe hop chaining,
  cited chain in result.multihop + proof trace. Test chain
  Zorblax Widget -> Acme Industries -> Jane Quill (2 hops,
  confidence 0.788, 68.8 ms, ~29,696 B resident caches);
  single-hop top hit lacked the answer entity (the extractive
  baseline answer text did contain it via lower hits — chain
  evidence is the discriminating gain).
- 6. Skill library / program synthesis (skills): verified
  traces -> generalized macros (calc/template/compose steps),
  pattern+bundle retrieval, success stats, consolidation
  pruning, caps 128 skills / 256 KiB (test skill 682 B, reuse
  latency 2.2 ms), IndexedDB/localStorage persistence.
  KnowledgeBase.answer learns from verified calculator traces
  and reuses pattern-matched skills on decline.
- Plus: prompt-injection isolation (provenance tagging;
  instruction spans in site/pack/web chunks neutralized in
  KnowledgeBase.search, owner identity/system trusted; test
  blocked 2 spans, benign prose preserved), latency/thermal
  governor (cores/deviceMemory/battery/thermal/saveData/
  latency-EMA caps, thresholds above measured preset
  latencies; weak device 9b->1b, weakest->off, unknown signals
  never cap), per-user/per-site SuLoRA adapters (JSON export/
  import, CRC/version/dimension/site-user fail-closed, atomic
  reject; 12,049 B at tiny reasoning config).
- Evidence: plus 13/13, skills 17/17, architecture wiring 8/8
  (settings export defaults incl. escalation off + no key
  field, lazy asset accounting, Brain router, KB proof/replay,
  injection, multi-hop, verifyCode, skill learn/reuse);
  plugin suite 493/493 (21 files, --testTimeout=60000,
  split runs 102+316+75); tsc clean. PHP not linted (no PHP
  binary in env). IndexedDB paths code-complete, exercised
  only as bounded-report resolution in Node — real-browser
  check still needed, same as the reasoning store.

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

## Plugin 0.6.6 (2026-12-26): bug hunt, code verification, additions

- Bug hunt A/B/C fixed toggle round-trip (18 toggles could never
  turn off), stale footprint on re-publish, host-mirror drops,
  verifier forgery, repo-loop test overwrite, calculator
  date-subtraction override, Titans/Chimera NaN poisoning, stale
  IndexedDB shadowing, weight-editor budget bypass/prototype
  pollution, DoS paths, REST leaks, missing disclosures, eager
  loading. 101 new regression tests.
- Code verification by language: 12 mechanisms + dependency/license
  audit, 18 adapters, lazy `stanpress-ai-verify.js` (100,514 B) +
  `stanpress-ai-verify-langs.js` (85,969 B), settings
  `code_verify_enabled`/`code_verify_max_ms`. JS/TS execute in a
  nonce-authenticated Worker (verified only with oracle); SQL static
  in answer path; WAT compile-only; 14 static-only incl. Python.
  18/18 seeded bugs caught, clean 0 false positives.
- Remainders: PHP 8.3.13 `php -l` clean 9/9; widget loader-only
  deferral (4,451 B, `/widget-payload` on first click);
  real-browser validation (headless Chromium) found/fixed Worker
  `onmessage` shadowing that timed out every Worker verification;
  WebGPU dispatch validated on SwiftShader, not physical GPU.
- Ten additions in lazy `stanpress-ai-additions.js` (106,183 B),
  Plugins toggles through export/host mirror: failure curriculum,
  self-consistency voting, citation verifier, golden regression,
  red team, proof checker lite, provenance manifest, local-only
  diagnostics, multilingual perception, accessibility.
- Citation verifier lexical+semantic hybrid (0.75 semantic HDC768 +
  0.25 lexical, hard gates win): precision 1.000, recall 1.000 on
  36-case fixture. Bound: similarity + gates is not formal
  entailment.
- Current asset sizes supersede the dated module-size table above:
  core 327,785 B, ml 536,114 B, additions 106,183 B, verify
  100,514 B, verify-langs 85,969 B, loader 4,451 B; total ~2.7 MB
  raw, lazy except core.

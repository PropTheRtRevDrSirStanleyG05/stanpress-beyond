# Orion-Synthexis (StanPress AI) — Chimera+Pseudo-AI port inventory

Faithful-port ledger for Synthexis KeimKern Studio (MIT, Stanley Garland)
→ Orion-Synthexis client-side JS (plugin slug `stanpress-ai`). Source audited 2026-12-19 at synthexis
`c341b36` (136 Rust files in `src/`, ~210k lines; brain CPU-reference
math lives in `gpu_pseudo.rs` ll.199–450, delegated to by
`pseudo_brain.rs`). Status: **ported** (same formulas/constants, parity
tests), **partial** (subset ported), **out of scope by design** (Stanley 2026-12-19: GGUF + Seed AI are
NOT being added — only Chimera Layers + Pseudo-AI Tier, client-side,
for free GitHub Pages / Cloudflare Pages ToS support).

### Benchmark scope

The 46-suite scores in the [Synthexis Pseudo-AI report](https://github.com/PropTheRtRevDrSirStanleyG05/synthexis-keimkern-studio/blob/main/docs/benchmarks/pseudo-benchmarks-2026-12-23.md) apply to the tested Synthexis Rust source and its stated configuration only. They are not measurements of this browser plugin and must not be transferred to StanPress as answer-quality, speed, or parity claims. The StanPress plugin needs its own matched browser evaluation before product-level benchmark scores can be stated.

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
| Titans memory (SiLU MLP, surprise-gated w2 momentum write) | pseudo_brain.rs, cpu_titans_read | ported 2026-12-19 | core |
| ESN reservoir + RLS readout (λ=0.99, P=100I) | pseudo_brain.rs, cpu_esn_step | ported 2026-12-19 | core |
| Hypernetwork modulation (gate/budget/titans_gate/route) | pseudo_brain.rs hypernetwork_head | ported 2026-12-19 | core |
| JEPA-MCTS UCB search (caller value fn) | pseudo_brain.rs JepaMcts | ported 2026-12-19 | core |
| Active-inference ensemble uncertainty/action | pseudo_brain.rs | ported 2026-12-19 | core |
| Confidence Calibration bins + ECE | pseudo_brain.rs:740 | ported 2026-12-19 | core |
| CentralExecutive process() bottleneck | pseudo_brain.rs | ported (process + finalize candidate-vary via fluency Voice) | core/ml |
| Widening, predictive coding, teacher distiller, negative memory, RSI, skill graph, MapElites, denoising rewrite, discourse/style/coreference, protected spans | pseudo_brain.rs | ported 2026-12-19 | ml |
| Brain state save/load KEIMBRN1 | pseudo_brain.rs | ported 2026-12-19 (byte-compatible + IndexedDB/localStorage BrainStore, on-device only) | ml |
| Gated DeltaNet state step S'=αS(I−βkkᵀ)+βvkᵀ | gated_delta.rs | ported 2026-12-19 (state step + mixer fwd/bwd, FD-checked) | reason |
| ROSA suffix-automaton indices | rosa.rs | ported 2026-12-19 (SAM indices + adapter grads, FD-checked) | reason |
| State Matrix mixer forward | state_matrix.rs | ported 2026-12-19 (forward + BPTT, FD-checked) | reason |
| SuLoRA adapter forward | sulora.rs | ported 2026-12-19 (forward + backward, FD-checked) | reason |
| Rule-110 CA reservoir | reservoir.rs | ported 2026-12-19 | reason |
| LIV / TTT-E2E hidden state / seeded Chimera recurrence | ttt_*.rs, keimkern.rs, architecture.rs | out of scope by design (Seed AI / seeded weights not added) | — |
| JEPA latent predictor / SIGReg / StatePredictor | jepa.rs, jepa_bridge.rs, gpu_jepa.rs | ported 2026-12-19 (CPU math + bounded in-browser training on knowledge pack, caps 2000 updates/32 batch) | ml |
| Specialist hypernet mix DIM=128 | pseudo_hypernet.rs | ported 2026-12-19 | ml |
| Symbolic2 (ontology, MegaHAL, symbolic TTT/JEPA, FF-DEQ) | pseudo_symbolic2.rs | ported 2026-12-19 | symbolic |
| Paradigms spikes (dynamics/memory/planning/training) | paradigms_*.rs | ported 2026-12-19 (CPU math cores, labelled research ablations) | symbolic |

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
files, 213,568 lines; strict in-scope Chimera+Pseudo 49 files /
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

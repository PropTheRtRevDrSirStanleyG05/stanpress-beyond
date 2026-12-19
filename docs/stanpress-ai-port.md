# StanPress AI — Chimera+Pseudo-AI port inventory

Faithful-port ledger for Synthexis KeimKern Studio (MIT, Stanley Garland)
→ StanPress AI client-side JS. Source audited 2026-12-19 at synthexis
`c341b36` (136 Rust files in `src/`, ~210k lines; brain CPU-reference
math lives in `gpu_pseudo.rs` ll.199–450, delegated to by
`pseudo_brain.rs`). Status: **ported** (same formulas/constants, parity
tests), **partial** (subset ported), **pending** (portable, not yet),
**native-only** (GPU/GGUF/filesystem/threads as written).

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
| CentralExecutive process() bottleneck | pseudo_brain.rs | partial (process ported; finalize candidate-vary pending fluency) | core |
| Widening, predictive coding, teacher distiller, negative memory, RSI, skill graph, MapElites, denoising rewrite, discourse/style/coreference, protected spans | pseudo_brain.rs | pending | — |
| Brain state save/load KEIMBRN1 | pseudo_brain.rs | pending (browser: IndexedDB) | — |
| Gated DeltaNet state step S'=αS(I−βkkᵀ)+βvkᵀ | gated_delta.rs | ported 2026-12-19 (state step; mixer fwd/bwd pending) | reason |
| ROSA suffix-automaton indices | rosa.rs | ported 2026-12-19 (SAM indices; adapter grads pending) | reason |
| State Matrix mixer forward | state_matrix.rs | ported 2026-12-19 (forward; BPTT pending) | reason |
| SuLoRA adapter forward | sulora.rs | ported 2026-12-19 (forward; backward pending) | reason |
| Rule-110 CA reservoir | reservoir.rs | ported 2026-12-19 | reason |
| LIV / TTT-E2E hidden state / seeded Chimera recurrence | ttt_*.rs, keimkern.rs, architecture.rs | native-only (seeded weights) | — |
| JEPA latent predictor / SIGReg / StatePredictor | jepa.rs, jepa_bridge.rs, gpu_jepa.rs | pending (CPU math portable; training native) | — |
| Specialist hypernet mix DIM=128 | pseudo_hypernet.rs | pending | — |
| Symbolic2 (ontology, MegaHAL, symbolic TTT/JEPA, FF-DEQ) | pseudo_symbolic2.rs | pending | — |
| Paradigms spikes (dynamics/memory/planning/training) | paradigms_*.rs | pending (research ablations) | — |

## Pseudo-AI answering

| Mechanism | Rust source | Status | JS home |
|---|---|---|---|
| BM25 k1=1.5 b=0.75 + idf | pseudo_ai.rs | ported | core |
| Corpus BM25 k1=1.2 b=0.45, title 2×, MC bonus [-1,3], fact_answer | pseudo_corpus.rs | partial (MC bonus + fact thresholds ported over site KB; SimpleWiki corpus not bundled) | core |
| grammar_fix, Damerau-Levenshtein spell | pseudo_ai.rs | ported | core |
| LZ77 lz_len + NCD (window 4096) | pseudo_ai.rs | ported 2026-12-19 | core |
| ID3 decision tree + NCD classification | pseudo_ai.rs | ported 2026-12-19 | core |
| Extractive QA typed span (who/when/how-many/where) | conversational.rs | ported 2026-12-19 | core |
| Extractive summary (mean-TF) | conversational.rs | partial (core summarize = TF+HDC+CfC variant) | core |
| Self-consistency parse/extract/vote | pseudo_self_consistency.rs | ported 2026-12-19 | core |
| MC ensemble ballots / entailment / boolq / WiC / tracking | pseudo_structured.rs | partial (MC via corpus bonus + vote; rest pending) | core/reason |
| KB fact_answer/kb_bonus/commonsense_bonus tables | pseudo_kb.rs (2,887 lines of tables) | pending (table bundle size) | — |
| Math word-problem solver (23 handlers) | pseudo_math2.rs | partial (arithmetic/percent/fraction/ratio/sequence/combinatorics/unit subset) | reason |
| Python code-body synthesis templates | pseudo_code2.rs, pseudo_structured.rs | pending | — |
| Intent classifier HDC-512 + NCD, sentiment, topic, forms, Markov, retrieval dialogue | conversational.rs | pending | — |
| Natural-intent router (56 intents) | natural_intent.rs | pending | — |
| Fluency vary/compose/Markov/fuzzy-intent | pseudo_fluency.rs | pending | — |
| Long-form/opinion/multihop/factuality/critique | pseudo_longform.rs | pending (multihop BFS in reason graph) | — |
| PCFG/FST generation | pseudo_generation.rs | pending | — |
| Interval abstract interpretation | pseudo_abstract.rs | pending | — |
| Everywhere surfaces/fact store/route_cheapest/dedupe | pseudo_everywhere.rs | pending | — |
| IR/FM-index/random-indexing/e-graph/CEGIS/ATN/AIML/CBR/gate | pseudo_ir.rs | pending (gate formula documented) | — |
| Disk n-gram corpus index | corpus_index.rs | native-only (filesystem) | — |

## Symbolic / reasoning / ML sweeps

| Mechanism | Rust source | Status | JS home |
|---|---|---|---|
| Dung grounded extension | pseudo_sweep_reason.rs | ported 2026-12-19 | reason |
| AGM belief revision | pseudo_sweep_reason.rs | pending | — |
| d-separation (Bayes-ball) | pseudo_sweep_reason.rs | ported 2026-12-19 | reason |
| Linear SCM do/counterfactual | pseudo_sweep_reason.rs | pending | — |
| Nash 2×2 pure+mixed, Shapley exact | pseudo_sweep_reason.rs | ported 2026-12-19 | reason |
| Vote/stable-matching/Vickrey/fair division | pseudo_sweep_reason.rs | pending | — |
| Graph: Dijkstra, BFS/PageRank, SCC | pseudo_sweep_reason.rs, pseudo_more_ml.rs | partial (Dijkstra/PageRank/SCC ported; Dinic/Hungarian/centrality/coloring/clique/cover pending) | reason |
| Exact Bayes net enumeration | pseudo_bayes.rs | ported 2026-12-19 (small nets; sampling pending) | reason |
| CSP AC-3 + MRV | pseudo_csp.rs | ported 2026-12-19 | reason |
| Congruence closure, STRIPS/CTL, CYK/DFA/Petri/RREF/flow/MSF | pseudo_equality/formal/foundations.rs | pending | — |
| HMM/MDP/knapsack/assignment/QM/Dijkstra/alignment/LP/hull/Datalog | pseudo_more_reasoning.rs | partial (Dijkstra ported) | reason |
| SAT/WalkSAT/SMT/minimax/expert/SQL/music/chemistry | pseudo_more_symbolic.rs | pending | — |
| Sketches: Bloom, Count-Min, HyperLogLog, MinHash | pseudo_sweep_ml.rs | ported 2026-12-19 | reason |
| Classical ML classifiers/clustering/kernels/HMM/Kalman/bandits/optimizers/signal FFT | pseudo_sweep_ml.rs (45 mechanisms) | pending | — |
| Anomaly/forecast/CF/language-id/LDA/kmeans/PCA/PPM | pseudo_more_ml.rs | partial (PageRank ported) | reason |
| NLP sweep (stem/readability/POS/NER/NLI/…) | pseudo_sweep_nlp.rs | pending | — |
| Tool routing / web summary / credibility | pseudo_tools.rs | pending (no server fetch in static page) | — |
| Multimodal-lite image/audio/table/chart | pseudo_multimodal.rs, pseudo_more_media.rs | pending (browser File/canvas seams) | — |
| Entity/event graph with conflicts | entity_graph.rs | pending | — |
| Quantization calibration GPTQ/AWQ/LoRA-residual | calibration.rs | native-only for static sites (seedification tooling) | — |

## Native-only (not portable to a static page as written)

GGUF runtime/dequant, seedify family, GPU kernels (`gpu_*.rs`), native
low-bit/BitNet runners, training, conductor/cluster, MCP/API servers,
Android picker, OTA/update, library tiering, sandbox execution, media
codecs. These need weights, GPU, filesystem or processes a free static
site does not have; claiming them client-side would be false.

## Module sizes (shipping)

Core `stanpress-ai.js` loads always (defer). `stanpress-ai-reason.js`
lazy-loads only when a question matches reasoning patterns (math, MC,
graph, sketches, symbolic payloads) or the editor requests it.
Exact byte counts are reported in BUILD-LOG per round and asserted in
tests (`stanpressAiEngineBytes`).

## WASM evaluation (2026-12-19)

No Rust toolchain on the build VM (`rustc`/`wasm-pack` absent), and the
brain math is DIM=32 closed-form loops: JS executes a full
process()+DEQ(24) in well under a millisecond, so WASM offers no
measured fidelity win (f32 parity already via Float32Array/fround) and
would add a wasm-bindgen shim + binary larger than the JS it replaces.
Decision: stay JS; revisit only if a future mechanism is compute-bound
(e.g. FFT/sweep-ML at scale) with a measured benchmark.

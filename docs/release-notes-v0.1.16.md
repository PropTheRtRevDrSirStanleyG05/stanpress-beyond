# StanPress Beyond v0.1.16 / Orion-Synthexis 0.6.9

Latency fix + KeimKern⇄StanPress interconnection parity. Fully
unified executive including Chimera (no GGUF/API tiers in the
plugin); settings in WP Admin > Plugins; disclosures unchanged.

## Latency (same root-cause class as KeimKern corpus load)

The plugin ships no large corpus, but had the same shape of problem:

- `Bm25.add` recomputed the corpus token total over every document
  on every add — O(N²) index build at KnowledgeBase construction —
  and `Bm25.search` linearly scanned every document, recomputing
  each doc length per query. Now an inverted index with precomputed
  doc lengths and incremental average length; scores and ordering
  are identical (verified against a brute-force linear scan,
  including ties and duplicate query terms).
- MC corpus bonuses re-ran the question search (including
  `Brain.think`) once per choice. Now batch `mcBonuses` for both
  the site knowledge base and `CorpusIndex`: question retrieval,
  weights and phrase haystacks once for all choices, identical
  values. Posting lookups are binary-searched instead of linear
  filters. `solveMc` uses the batch form.

## Parity with KeimKern

Full table: `docs/interconnection-parity.md` (identical in both
repos). Documented differences only: Chimera shared across tiers in
KeimKern vs fully unified here, DIM/scale, RMA absence in the
plugin, async code-verification timing in JS. This round the plugin
gained, inside finalize and in KeimKern's stage order:

- Citation stage: exact-payload check, passage-unsupported draft
  sentences dropped (hybrid lexical+semantic verdict, lexical
  fallback), hedge when nothing is supported.
- Diverse voting: the calculator-verified rendering joins fluency
  variants with an evidence bonus bypassing the drift gate.
- Reasoning-checkpoint penalty on varied candidates and calibrated
  confidence.
- Router-after-evidence: the provisional router choice only governs
  reasoning compute; the final route follows calculator/citation
  evidence in finalize and code evidence in the async path, and the
  router learns from the verified outcome there (the process-time
  proxy learn was removed).

KeimKern gained calculator perception-first in
`CentralExecutive::process`, matching `Brain.process` here.

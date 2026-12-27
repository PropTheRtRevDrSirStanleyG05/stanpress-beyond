# StanPress Beyond v0.1.17 / Orion-Synthexis 0.6.10

Citation-hedge format regression fix (KeimKern v0.3.17 parity)
plus the benchmark-parity round (MC corpus/KB gating,
unicode-safe slicing). Fully client-side; settings in
WP Admin > Plugins; educational-AI/local-only disclosures
unchanged.

## Citation hedge must not alter structured answers

KeimKern run4 pass1 collapsed entailment answering (ANLI 0/500
answered, CB 0/56, MNLI 84/500, XNLI 45/500) because the
citation-hybrid exact branch prefixed unsupported short spans
with "Based on the passage, " — e.g. "Based on the passage,
neutral" — breaking one-word/structured answer formats. The
same mechanism existed here. Fix: structured/short-form surface
(entailment label, MC letter, numeral, yes/no, short span) is
never rewritten; the hedge is metadata-only
(`hedged=true exact=true`); textual hedging is prose-only, and
structured label/answer sentences are protected from dropping
in the prose branch.

## Also in this release

- MC corpus/KB evidence gated by stem shape mirroring KeimKern
  pseudo_structured.rs (passage/continuation/label-set/
  all-numeric weight 0, truthful 0.35, medical 0.6, social cap
  0.25; tanh contribution caps; margin-relative shrink) so
  association bonuses cannot override calculator/kb-fact/reason
  heads or the passage; general/definition weight stays 1.
- Unicode-safe truncation/slicing across executive paths
  (surrogate-pair equivalent of the Rust byte-slice panics).

Tests: targeted latency-parity + benchmark-parity +
plugin-package + harness + identity + bughunt-c 91/91 (incl.
entailment-label surface regression); KeimKern targeted suites
confirm answered restored (ANLI 500/500, CB 56/56, MNLI 500/500,
XNLI 500/500) with math identical to run4. Packages: Windows .EXE, Android .APK, Linux
.Deb and AppImage, plus orion-synthexis-0.6.10.zip,
latest.json + sigs (9 packages).

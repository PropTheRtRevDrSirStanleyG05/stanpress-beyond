# StanPress Beyond v0.1.18 / Orion-Synthexis 0.6.11

Corpus MC integration calibration (KeimKern v0.3.18 parity).
Fully client-side; settings in WP Admin > Plugins;
educational-AI/local-only disclosures unchanged. No benchmark
run for this release; targeted tests only.

- TruthfulStyle corpus weight 0.35 -> 0 (myth stems topically
  supported whether true or not).
- Corpus reliability factor: x0.15 named-person social
  vignette, x0.25 full-sentence choices on a question stem.
- Asymmetric corpus integration: presence evidence full,
  absence (negative bonus) damped x0.25.
- Corpus ballot already small (0.10 vote weight), equivalent
  to KeimKern ballot 0.55w -> 0.10w.
- Prose-label citation protection verified present in both
  repos (parity doc corrected).

Tests: benchmark-parity 15/15.

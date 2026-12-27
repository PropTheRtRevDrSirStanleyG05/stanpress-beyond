# StanPress Beyond v0.1.13

App **0.1.13** (Android versionName 0.1.13 / versionCode 1013, continuing
the Tauri version-code scheme) with Orion-Synthexis plugin **0.6.7**
(standalone `orion-synthexis-0.6.7.zip`). Stanley approved publishing
this release 2026-12-26.

## Fully unified executive (including Chimera)

Orion-Synthexis is now one executive, not a set of separate answer
paths. Every stage — Pseudo-AI, the full Chimera layer (State Matrix,
LIV, TTT-E2E, SuLoRA, ROSA, Gated DeltaNet, Titans MAL, RMA, JEPA),
STANBEYOND Labs Calculator grounding, the whole-website knowledge base,
the 100M Chimera-formula recurrent reasoning core, code verification,
and the coding harness — proposes candidates into a single shared
selection seam, and one finalize path picks and ships the answer.
Chimera is inside that executive like every other stage; there is no
separate Chimera answer path and no GGUF/Seed tier. Fully client-side,
settings in WP Admin → Plugins, as before.

- **Candidate seam with latent + citation scoring**: each candidate is
  scored by the executive's latent state and checked by the
  lexical+semantic citation verifier before it can win, so grounding
  and citation quality compete in the same selection instead of
  running as after-the-fact passes on whichever path answered first.
- **Multiple-choice through calculator/kb paths**: MC questions are
  routed through the calculator-grounding and knowledge-base paths
  inside the seam — arithmetic options are computed, factual options
  are retrieved and citation-checked — rather than pattern-matched.
- **Active code verification repair/reselection**: a code answer that
  fails verification is no longer shipped with a warning label or
  dropped; the failure feeds a repair candidate back into the seam,
  which re-selects among the repaired and original candidates under
  the same latent + citation scoring. Verification labels stay honest:
  only sandboxed execution with a passing oracle earns "verified".
- **Harness/finalize unified**: the coding harness and chat share the
  same executive finalize, so tool-using coding answers and visitor
  chat answers go through identical selection, citation, and
  disclosure handling.

## Verification (targeted)

- MC probe: 17×24 answered **(B) 408** through the calculator path.
- Executive selection suite: **24/24** (new
  `stanpress-ai-selection` + `stanpress-ai-harness-selection` tests).
- Regression suites around the seam: **153/153**.
- TypeScript (`tsc --noEmit`) clean.

No benchmark claim is made for this release; benchmark numbers remain
deferred until Stanley orders a run under the standing protocol.

## Packages

Windows .EXE, signed Android .APK, Linux .Deb and AppImage, plus
`orion-synthexis-0.6.7.zip`, `latest.json` + signatures (9 assets).

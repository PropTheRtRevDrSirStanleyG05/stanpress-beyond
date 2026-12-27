# StanPress Beyond v0.1.15

App **0.1.15** (Android versionName 0.1.15 / versionCode 1015, continuing
the Tauri version-code scheme) with Orion-Synthexis plugin **0.6.8**
(standalone `orion-synthexis-0.6.8.zip`). Stanley approved publishing
this release 2026-12-26.

## Architecture interconnection (Orion-Synthexis 0.6.8)

The unified executive's stages are now interconnected in the right
order, instead of each path answering on its own:

- **Perception / MC first:** multiple-choice and format parsing plus
  calculator perception run **before** generation, so no generator
  pre-empts an MC letter or a multi-step value with a bare partial
  answer.
- **Calculator perception:** word-problem quantity ledger, linear
  equations, and LaTeX input, producing one primary trace that other
  candidates are judged against.
- **Generator competition:** exact generators and multi-hop retrieval
  submit candidates that compete with the calculator candidate in the
  one shared selection seam — agreement keeps the richer text,
  disagreement lets the exact trace win.
- **Independent MC votes:** MC choices are scored by independent
  corpus / kb-fact / kb-table / calculator / reason / latent paths
  that vote, rather than a single path deciding.
- **Citation drop:** citation support is centered in selection, and
  unsupported citations are dropped per-citation instead of shipping
  with the answer.
- **Code oracle / repair loop:** code answers are fenced for
  verification, prompt examples serve as the repair oracle, verifier
  findings feed repair, and repairs re-verify before being claimed.
- The harness surface runs the same structured stages before layered
  retrieval for MC/math/code questions.

StanPress remains **fully unified including Chimera** (State
Matrix/LIV/TTT-E2E/SuLoRA/ROSA/Gated DeltaNet/Titans MAL/RMA/JEPA):
Pseudo-AI, Chimera, calculator grounding, knowledge base, reasoning
core, code verification, and the coding harness are stages of one
executive with one candidate-selection seam. No GGUF/Seed tier; fully
client-side HTML/CSS/JS, works on standard WordPress and free static
hosting. All settings live in **WP Admin → Plugins** (the host Editor
keeps only a read-only mirror). The non-removable educational-AI and
local-only / never-harvested disclosures are unchanged. No benchmark
result is claimed for this interconnection round.

## Packages

Windows .EXE, signed Android .APK, Linux .Deb and AppImage, plus
`orion-synthexis-0.6.8.zip`, `latest.json` + signatures (9 assets).

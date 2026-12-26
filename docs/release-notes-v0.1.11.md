# StanPress Beyond v0.1.11

App **0.1.11** (Android versionName 0.1.11 / versionCode 1011, continuing
the Tauri version-code scheme) with Orion-Synthexis plugin **0.6.6**
(standalone `orion-synthexis-0.6.6.zip`). Stanley approved publishing
this release 2026-12-26.

All Orion-Synthexis work runs fully client-side in the visitor's
browser (web-standard HTML/CSS/JS, free static hosting); no server
execution, no GGUF, no Seed AI. Every setting lives in
WP Admin → Plugins. The non-removable disclosures stand:
Orion-Synthexis is an Educational AI Technology developed by
STANBEYOND / The Stanley Garland Institute, it runs locally, and
viewers' Knowledge Packs and chats are never harvested by the visited
site.

## Bug hunt (A/B/C)

Adversarial hunt across the plugin and host integration, every fix
with regression tests (101 new bug-hunt tests). Worst bugs fixed:

- **18 Plugins toggles could never be turned off** — unchecked
  checkboxes were absent from POST and sanitize defaulted them back
  on; hidden fields + strict boolean coercion (`"false"`/`0` are OFF
  at every layer) fix the round-trip.
- Re-publish never updated or removed the AI footprint (stale config
  forever; "off = zero footprint" was false); host mirror dropped 7
  frontier toggles + `site_name` and used a boot-time snapshot.
- Verifier pass forgery via `__expected`/`__deepEqual` in candidate
  scope; repo loop shared mutable `assert`, `testFiles` overwriting
  source in the exec copy (verified label for code that never ran),
  editable test files being "repaired".
- Calculator treating dates/phone numbers as subtraction and
  overriding declined answers at 0.99 confidence
  (`2026-12-25 = 1989`); invalid dates accepted; skill text replacing
  answers after the calculator gate ungrounded.
- Titans/Chimera permanently poisoned by NaN/short inputs and corrupt
  packs; persistence half-loads mutating before validation; stale
  IndexedDB shadowing newer localStorage in three stores.
- Weight-editor branch budget 0 = unlimited, import clamp/budget
  bypass, prototype pollution via `__proto__` branch.
- Quadratic DoS in step-claim verification (20.3 s on 140k chars);
  mutation-frontier memory DoS; REST `/status` + `/knowledge`
  leaking settings/identity to contributors; disclosures missing in
  the Gutenberg sidebar + host mirror; knowledge and all modules
  loaded eagerly regardless of toggles.

## Code verification by language (Phase 2)

Twelve mechanisms — static/lint+AST, type/shape inference, generated
unit tests, property-based testing with shrinking, bounded seeded
fuzzing, differential testing, mutation testing score, contracts,
bounded symbolic constraint solving, taint/security scan, complexity
profiling (measured big-O slope), coverage + canary + deterministic
replay proof — plus dependency/license audit, across **18 language
adapters** (JavaScript, TypeScript, Python, Rust, C, C++, Java,
Kotlin, C#, Go, PHP, Ruby, Swift, Lua, SQL, HTML/CSS, shell,
WebAssembly text). Active internal verification in the answer path,
not a callable tool; lazy assets, never default payload; settings
`code_verify_enabled` (default on) and `code_verify_max_ms` in
Plugins; proof-trace entries; a Titans verified trace only on
`verified`.

Execution honesty: JavaScript/TypeScript execute in a
nonce-authenticated lockdown Worker and earn `verified` only with a
passing oracle; SQL is static in the answer path (bounded in-memory
mini-engine is caller-invoked only); WAT is validate/compile-only,
never assembled or run; the other 14 languages, including Python
(no runtime ships), are static-only and capped at `static-verified`.
No oracle ⇒ `unverified` by design (fail-closed). Measured:
18/18 seeded bugs caught, clean fixture 0 false positives,
mutation 1.0, coverage 1.0.

## Remainders closed

- **PHP linted with a real binary:** static PHP 8.3.13 CLI,
  `php -l` clean on all 9 tracked PHP files.
- **Widget deferral:** the standard-WordPress frontend now enqueues
  only a 4,451 B loader; engine + knowledge + config fetch on first
  click via the gated `/widget-payload` REST route (403 unless
  enabled + widget on). The loader button carries both disclosures
  in its accessible name.
- **Real-browser validation** (headless Chromium): loader deferral,
  Worker verification with `verified` label, fetch-blocked candidate
  failing, IndexedDB roundtrip, canvas chart extraction, WebGPU
  WGSL matvec dispatch + readback with `path:"webgpu"` attribution.
  This found and fixed a critical bug Node tests missed: all three
  Worker bootstraps (skills/verify/frontier-code) locked `onmessage`
  as a data property, shadowing the IDL handler — every Worker
  verification timed out in a real browser. Handlers now register via
  captured `addEventListener` before locking.
- Function-fallback results are labeled
  `verified (unverified-sandbox)` with an explicit
  not-a-security-boundary marker.

## Ten additions

One lazy asset, every toggle in Plugins through PHP sanitize →
inline config → static export → host mirror:

1. Failure-driven curriculum from error taxonomy (benchmark items
   rejected — no contamination).
2. Self-consistency voting with verifier arbitration; ties abstain
   as `unverified-tie`.
3. Citation verifier (see below).
4. Golden regression corpus, canary-gated, fail-closed with no
   baseline.
5. Internal red-team suite (injection/poisoning/forgery/disclosure/
   exfiltration): safe fixture 6/6, vulnerable fixture 0/6.
6. Math proof checker lite: linear step verification, first invalid
   step flagged; nonlinear rejected honestly.
7. Knowledge-pack provenance/licensing manifest (unknown licenses
   flagged; hash labeled non-cryptographic).
8. Local-only diagnostics (`leavesDevice:false`, textContent-only).
9. Multilingual perception: 7 Latin + 6 non-Latin detections,
   decimal-comma and word numbers.
10. Accessibility: roles/labels, focus trap, Esc/`/` keys,
    reduced-motion, contrast fix to 4.54.

## Citation verifier: lexical + semantic hybrid

Claims are checked against cited spans with both signals:
semantic primary at 0.75 weight (canonical-concept HDC bundles at
d=768, reasoning-bridge cosine blended when a core is supplied),
lexical at 0.25 (exact token overlap, longest exact-phrase run,
rare-token recall). Hard gates override both: numerals exact
including word numbers (30 ≠ 300), claim entities must appear in
the span, negation polarity must agree, antonym/comparative flips
and reversed relations fail. Measured on a 36-case fixture:
**hybrid precision 1.000, recall 1.000**, vs semantic-only
1.000/0.944 and lexical-only 0.417/0.278.

## Honest bounds

- Citation similarity + gates is **not formal entailment**; subtle
  scope/quantifier changes can still slip and the synonym lexicon is
  finite. "Supported" means semantically consistent with the cited
  span under these checks, never a proof.
- Proof checker is linear-only; German compound word-numbers are
  unparsed; several additions are internal APIs for harness/host
  flows, not auto-run on every answer.
- WebGPU was validated on a SwiftShader software adapter, not a
  physical GPU or phone. Real-device install/Pull/publish and the
  Internet Archive round-trip still need Stanley's hardware/account.
- Reasoning/Chimera weights are deterministic-initialized and
  trained in-browser from verified traces/curriculum; no
  frontier-parity claim. Updated benchmarks remain deferred by
  Stanley (protocol when ordered: pre-memory preset Off,
  post-memory preset 9B, old results shown side by side).
- Windows/Linux packages are unsigned; Android tag builds require
  the existing keystore secrets and fail closed without them.

Test evidence at release: 101 new bug-hunt tests + 116 verification
tests + additions/remainders suites; split full-suite runs all
passing under shared-CPU load, `tsc --noEmit` clean, browser QA
exit 0.

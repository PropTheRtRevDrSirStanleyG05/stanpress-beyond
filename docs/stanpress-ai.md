# Orion-Synthexis (StanPress AI) by STANBEYOND

The AI is named **Orion-Synthexis** — its original name. "StanPress AI"
survives only as the plugin slug/folder, shortcode, block name, REST
namespace and export asset folder (`stanpress-ai/`) for compatibility;
every user-facing surface (chat page, per-page chat box, Gutenberg
sidebar, settings, identity answers) says Orion-Synthexis unless a
custom persona name is configured. Stored configs carrying the old
default name upgrade automatically.

Optional plugin — bundled with StanPress Beyond and also released as a
standalone zip (`orion-synthexis-<version>.zip`, from v0.1.1) for
**standard WordPress** (Plugins > Add New > Upload Plugin; no
StanPress core required, `[stanpress_ai_chat]` / block /
`[stanpress_ai_chat harness="yes"]`, Plugins > Orion-Synthexis) —
that gives a **free static website its own AI**,
running entirely client-side in the visitor's browser. No server, no API
keys, no per-message cost, works on any static host (GitHub Pages,
Internet Archive, a folder) and — with an inlined knowledge pack — from
`file://`.

StanPress Beyond core stays native. This plugin is the one bundled
exception, **inactive by default**: activate it in WordPress
(Plugins → Orion-Synthexis (StanPress AI)) and flip the **Orion-Synthexis** toggle in the
StanPress Editor for the site. Inactive/off = exports carry zero
Orion-Synthexis footprint.

## What it adds

1. **Coding harness page** (`ai-chat.html`, plugin 0.5.0+) — a full
   client-side coding harness: Chat / Workspace / Knowledge Packs /
   Identity / Verify panels (see below).
   It carries a fixed disclosure — "*Orion-Synthexis is an Educational
   AI Technology developed by STANBEYOND / The Stanley Garland
   Institute.*" — also shown by the shortcode/block chat and in
   identity answers. Persona settings may rename the AI; the
   disclosure stays, with the configured name. Beside it, fixed and
   equally non-removable, is the privacy disclosure: "*Orion-Synthexis
   runs locally in your browser. Your personal Knowledge Packs and
   chats stay on your device — the website you are visiting never
   harvests them to improve this AI or to help build other AI.*" It
   also appears in the harness footer, Knowledge Packs panel,
   learned-skills export/import area, shortcode/block chat, per-page
   widget footer, identity/privacy answers, plugin settings, and the
   StanPress Editor mirror panel.
   Answers are grounded in the site's knowledge pack, cite their source
   pages, and decline honestly when the site doesn't cover a question.
2. **Tiny per-page chat box** — a floating "Ask Orion-Synthexis" button on every
   exported page: *Summarize this page* plus ask-about-this-site.
   Toggleable in plugin settings.
3. **Editor assistance** — an Orion-Synthexis sidebar in Gutenberg:
   autocorrect (spelling + grammar), autofill continuations learned
   from your site, and title/tag/heading/summary suggestions. Nothing
   is ever auto-applied; every suggestion needs your **Accept**.

## Knowledge packs

The AI's knowledge is your website itself:

- **Entire website, automatically** — every page/post (in WordPress)
  and every HTML/Markdown/text file (on export) is chunked into a
  versioned index (`stanpress-ai/knowledge.json`, format version 1).
- **Knowledge Pack folder (optional extra data)** — website devs add
  files the AI should know but that aren't pages:
  - In your site repo/folder: `knowledge-pack/` containing `.md`,
    `.txt`, `.json` (string values are indexed), or `.html` files.
    Subfolders are fine. Example: `knowledge-pack/faq.md`,
    `knowledge-pack/pricing.json`, `knowledge-pack/history.txt`.
  - In WordPress: `wp-content/stanpress-knowledge-pack/` with the
    same formats.
  - PDF: export/convert the text to `.txt` or `.md` first (the plugin
    does not parse PDF binaries client-side).
- **Identity files (0.6.0)** — `SOUL.md` (who the AI is: purpose,
  values, voice), `PERSONALITY.md` (tone/style traits), and
  `MEMORY.md` (durable facts/preferences), like the agent files this
  mirrors. Developer defaults, in order: Plugins > Orion-Synthexis settings textareas
  (with .md import + templates),
  then `knowledge-pack/SOUL.md` / `MEMORY.md` / `PERSONALITY.md`
  (WordPress: same names in `wp-content/stanpress-knowledge-pack/`),
  then built-in editable templates. Export writes
  `stanpress-ai/identity.json` plus `stanpress-ai/SOUL.md` /
  `MEMORY.md` / `PERSONALITY.md`, and identity chunks ride at the
  top of `knowledge.json`. In the harness **Identity tab** each
  visitor views/edits/imports/exports their own versions and resets
  to the site default; visitor identity outranks developer identity
  and every pack in retrieval (citations say "Your MEMORY.md" /
  "Site SOUL.md"), lives only in IndexedDB on their device, and is
  never harvested. Chat "remember that …" proposes a MEMORY.md
  update for accept/reject — never auto-harvested. Skills
  export/import can include identity files (checkbox). Identity
  steers voice/memory; there are **no content/safety filters** —
  the only refusal machinery in the codebase is the self-improve
  loop rejecting refusal demonstrations from its own learning data
  (uncensored-only rule). Security guards (XSS escaping, citation
  URL allowlist, zip-slip) are separate and stay.
- The index is rebuilt on every export/push, so it never goes stale.
  Citations link back to the source page or pack file.

## Export layout (when enabled)

```
ai-chat.html                        coding harness page
stanpress-ai/stanpress-ai-harness.js  harness (lazy, ai-chat only)
stanpress-ai/stanpress-ai.js        engine + chat + widget (lazy, defer)
stanpress-ai/knowledge.json         versioned knowledge pack
<every page>                        + per-page chat box script (toggleable)
knowledge-pack/…                    your extra files, unchanged
```

Local zip/folder export and GitHub push both include these; GitHub
push sends only the files that changed.

## How it works (honest scope)

Web-standard JavaScript port of the Chimera Layers + Pseudo-AI Tier
from Synthexis KeimKern Studio (MIT) — mechanism parity in scope,
full-scale constants/tables, lazy modules; see the port ledger:

- **BM25 retrieval** — same formula/constants as `pseudo_ai.rs`
  (k1 = 1.5, b = 0.75).
- **HDC hypervectors** — token hypervectors, bundling, cosine
  (`pseudo_brain.rs`, DIM = 32).
- **CfC liquid neurons + DEQ fixed-point solver** — the CPU reference
  formulas from `gpu_pseudo.rs`, used as the reranking bottleneck
  every answer passes through.
- **grammar_fix + Damerau-Levenshtein** spell suggestions
  (`pseudo_ai.rs`).
- Extractive QA/summarization, n-gram autofill and keyword
  suggestions built on those mechanisms.

GGUF and Seed AI are deliberately **not** included (out of scope by
design, see below): no seeded model runtime or GPU kernels run in a
static page, and none are claimed. The site's own knowledge pack
replaces corpus-scale retrieval.
Answers are extractive (real sentences from your site, cited), not
generated prose — the AI cannot invent facts your site doesn't state,
and says so when it doesn't know.

## Privacy

**Orion-Synthexis runs locally in your browser. Your personal
Knowledge Packs and chats stay on your device — the website you are
visiting never harvests them to improve this AI or to help build
other AI.** This disclosure is fixed and non-removable (persona
settings may rename the AI; the line stays, with the configured
name), and it is true by construction: the engine is client-side
only, visitor packs/chats/workspace/skills/identity files live in the visitor's
browser storage (IndexedDB/OPFS), and a static site has no endpoint
that could receive them. Learned skills leave the device only when
the visitor explicitly exports them.

Everything runs in the visitor's browser. The only network fetch is
the site's own `knowledge.json` next to the script (plus, on the
harness page only, the lazy TypeScript compiler from a CDN on first
TypeScript check). No analytics, no keys, no third-party calls.
Editor assistance is likewise fully offline.

## Settings

WordPress Admin → **Plugins → Orion-Synthexis** (also the Settings
action link on the Plugins screen) is the source of truth for every
visitor-plugin setting, in standard WordPress and StanPress Beyond's
bundled WP alike: master enable, chat page on/off, per-page chat box
on/off, editor assistance on/off, persona name/voice (blank name =
Orion-Synthexis), SOUL.md/MEMORY.md/PERSONALITY.md, site name. The
StanPress host Editor panel is a read-only mirror that syncs from WP
options on editor boot for export/publish. (BYOK/MCP in the host AI
assistant tab is separate — that is StanPress's own assistant, not
the visitor plugin.) Shortcode
`[stanpress_ai_chat]` and the **Orion-Synthexis Chat** block place the
chat anywhere. REST: `GET stanpress-ai/v1/status`,
`GET stanpress-ai/v1/knowledge` (editors only).

## Scope + static-host compliance

Orion-Synthexis is the Chimera Layers + Pseudo-AI Tier only, executed
client-side. GGUF and Seed AI from Synthexis are **not** included —
by design, so free static sites keep GitHub Pages / Cloudflare Pages
ToS support. Exports are purely static files (no server code), all
asset paths relative (project-pages subpath and custom domain both
work), `.nojekyll` included for GitHub Pages, and every AI file is
far under Cloudflare Pages' 25 MiB per-file limit (largest: the lazy
ML module, ~529 KB raw; core engine ~95 KB; total AI assets ~1.55 MB raw, lazy except core). Lazy
modules (KB fact tables, fluency/intent, symbolic, ML/brain) load
only when a visitor's question needs them. Brain state persistence
(IndexedDB/localStorage) is on-device only and clearable via the
module's BrainStore API. Full mechanism ledger:
[stanpress-ai-port.md](stanpress-ai-port.md).

## Coding harness (0.5.0)

`ai-chat.html` is a full client-side coding harness on free static
hosting (GitHub/Cloudflare Pages). Pure HTML/CSS/JS — no WASM, GGUF,
or Seed AI. The harness module (~81 KB) lazy-loads only on that page;
per-page widget visitors never pay for it.

- **Three-layer Knowledge Packs, strict precedence:** (1) visitor
  packs imported in the browser (`.md/.txt/.json/.jsonl/.html/.zip`,
  folders, code files) stored only in IndexedDB/OPFS — list,
  enable/disable, delete, clear anytime, quota errors in plain
  language; (2) the developer `knowledge-pack/` shipped with the
  site; (3) the website corpus. Retrieval ranks visitor > developer
  > site and citations name their layer ("Your pack", "Developer
  pack", "This website"). Fenced code blocks are indexed verbatim.
  Visitor packs never touch the site repo or host bandwidth.
- **Virtual Project Workspace:** OPFS virtual directory + IndexedDB
  persistence, File System Access open/save local folder (Chromium),
  zip import/export, file tree, editor with syntax highlighting,
  create/rename/delete/download.
- **Verifier loop:** sandboxed iframe runner (`allow-scripts`,
  opaque origin) for HTML/CSS/JS capturing console, errors, and
  `__spaiAssert(name, condition)` results; JS/JSON parsed for real;
  Python/Rust/C get tokenizer/AST-shape checks, labeled "not
  compilation"; TypeScript diagnostics lazy-load the compiler
  (~8 MB, pinned jsDelivr) on first explicit use and run locally —
  offline, a local syntax check stands and says so. Code-change
  requests produce a diff that is verified first, then accepted or
  rejected; nothing auto-applies, stale diffs refuse.
- **Web Worker:** search/index/verify run off the main thread
  (Blob worker loading engine + harness from subpath-safe absolute
  URLs); any failure falls back to the main thread and the UI says
  which path ran.
- **Exportable learned skills:** macros learned from accepted
  changes + Online RLS readout weights + visitor packs export as one
  portable `.json` (`orion-synthexis-skills` v1) and import on any
  StanPress site.

Honest limits: no Rust/Python/C compilation in the browser (shape
checks only, labeled); TypeScript compiler is a lazy CDN fetch, not
bundled, so first TS check needs network; File System Access folder
binding is Chromium-only (zip works everywhere); OPFS availability
varies (IndexedDB is the primary store).

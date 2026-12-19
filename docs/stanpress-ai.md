# Orion-Synthexis (StanPress AI) by STANBEYOND

The AI is named **Orion-Synthexis** — its original name. "StanPress AI"
survives only as the plugin slug/folder, shortcode, block name, REST
namespace and export asset folder (`stanpress-ai/`) for compatibility;
every user-facing surface (chat page, per-page chat box, Gutenberg
sidebar, settings, identity answers) says Orion-Synthexis unless a
custom persona name is configured. Stored configs carrying the old
default name upgrade automatically.

Optional bundled plugin that gives a **free static website its own AI**,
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

1. **AI Chat page** (`ai-chat.html`) — a standard chat UI for viewers.
   It carries a fixed disclosure — "*Orion-Synthexis is an Educational
   AI Technology developed by STANBEYOND / The Stanley Garland
   Institute.*" — also shown by the shortcode/block chat and in
   identity answers. Persona settings may rename the AI; the
   disclosure stays, with the configured name.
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
- The index is rebuilt on every export/push, so it never goes stale.
  Citations link back to the source page or pack file.

## Export layout (when enabled)

```
ai-chat.html                        standard AI Chat page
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

Everything runs in the visitor's browser. The only network fetch is
the site's own `knowledge.json` next to the script. No analytics, no
keys, no third-party calls. Editor assistance is likewise fully
offline.

## Settings

WordPress → Settings → Orion-Synthexis: chat page on/off, per-page chat
box on/off, editor assistance on/off, persona name/voice (blank name =
Orion-Synthexis; the StanPress Editor toggle area has the same persona
fields for exports), site name. Shortcode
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

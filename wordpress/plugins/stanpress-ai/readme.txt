=== Orion-Synthexis by STANBEYOND ===
Contributors: stanbeyond
Tags: ai, chat, knowledge base, coding, static site
Requires at least: 6.3
Tested up to: 7.2
Requires PHP: 7.4
Stable tag: 0.6.4
License: GPLv2 or later
License URI: https://www.gnu.org/licenses/gpl-2.0.html

Client-side Chimera+Pseudo-AI for your website: the whole site becomes
its knowledge pack. No server, no API keys — runs in the visitor's
browser. Works on standard WordPress and on free static hosting.

== Description ==

Orion-Synthexis is an Educational AI Technology developed by
STANBEYOND / The Stanley Garland Institute.

Orion-Synthexis runs locally in your browser. Your personal Knowledge
Packs and chats stay on your device — the website you are visiting
never harvests them to improve this AI or to help build other AI.

Features:

* Whole-website knowledge pack: published pages/posts are indexed and
  answers cite their source pages, declining honestly when the site
  does not cover a question.
* Optional developer Knowledge Pack folder
  (wp-content/stanpress-knowledge-pack/: .md, .txt, .json, .html).
* Chat anywhere: [stanpress_ai_chat] shortcode or the
  "Orion-Synthexis Chat" block.
* Full client-side coding harness:
  [stanpress_ai_chat harness="yes"] — three-layer Knowledge Packs
  (visitor packs in the browser > developer packs > website), virtual
  workspace, sandboxed verifier, exportable learned skills.
* Tiny per-page chat box (summarize this page / ask).
* Gutenberg editor autocorrect/autofill/suggestions
  (accept/dismiss, never auto-applied).
* Persona name/voice settings (Plugins > Orion-Synthexis).

This plugin works standalone on standard WordPress — no StanPress
Beyond core is required. It also ships bundled with StanPress Beyond,
where activating it adds the AI to the exported static site
(ai-chat.html); deactivated, exports carry zero footprint.

Honest limits: no Python/Rust/C compilation in the browser (syntax /
shape checks, labeled as such); the TypeScript compiler lazy-loads on
first use, so the first TypeScript check needs a network connection;
code proposals come from learned macros or retrieved pack code and
decline rather than inventing code.

== Installation ==

1. Upload the plugin zip via Plugins > Add New > Upload Plugin, or
   unzip into wp-content/plugins/ (folder name: stanpress-ai).
2. Activate "Orion-Synthexis by STANBEYOND".
3. Configure under Plugins > Orion-Synthexis, then place
   [stanpress_ai_chat] or the block on any page.

== Frequently Asked Questions ==

= Does it need an API key or a server? =
No. Everything runs client-side in the visitor's browser.

= Are visitor chats or Knowledge Packs harvested? =
No. They stay on the visitor's device. The website being visited
never harvests them to improve this AI or to help build other AI.
Exporting learned skills is the only way they leave the device, and
only when the visitor chooses it.

= Does it require StanPress Beyond? =
No. Standard WordPress is fully supported. StanPress Beyond is only
needed for the static-export workflow.

== Changelog ==

= 0.6.4 =
* Adds bounded premise-support traces, counterfactual checks, HDC variable binding, and evidence-scored multi-step procedural question re-querying.
* Keeps reasoning client-side and bounded; no Seed AI or GGUF is included.

= 0.6.3 =
* Adds bounded inspection of the natural-intent router's ranked candidates,
  rule reasons, confidence floor and intent-margin decision. This describes
  explicit software routing, not learned neural activations.

= 0.6.2 =
* Adds bounded exact integer segment-relation reasoning with an optional
  determinant-and-rule trace; the trace describes symbolic computation,
  not learned neural activations.

= 0.6.1 =
* Settings moved under Plugins > Orion-Synthexis (with Settings
  action link on the Plugins screen) — same screen in standard
  WordPress and StanPress Beyond; master enable toggle.

= 0.6.0 =
* SOUL.md / MEMORY.md / PERSONALITY.md identity files: developer
  defaults in settings or the Knowledge Pack folder, visitor
  overrides in the harness Identity tab (browser-only, never
  harvested, highest precedence), remember-that memory proposals,
  identity in skills export/import. No content/safety filters.

= 0.5.1 =
* Local-only privacy disclosure on all surfaces; standalone
  WordPress packaging (readme, uninstall cleanup, harness shortcode).

= 0.5.0 =
* Full client-side coding harness: three-layer Knowledge Packs,
  virtual workspace, sandboxed verifier, learned skills.

= 0.4.1 =
* Chat page, per-page widget, editor assistance, knowledge packs.

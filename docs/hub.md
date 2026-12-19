# Themes & plugins from the WordPress.org hub

StanPress Beyond's own features are **native WordPress core integration**
(a maintained core patchset — see `wordpress/README.md`), not a plugin.
That does not limit WordPress itself: the local instance is real
WordPress, so **themes and plugins from the WordPress.org directory
install and run normally**, including the bundled default themes
(twentytwentythree/four/five, ipsum) and plugins (Akismet, Hello Dolly)
that ship in the assembled core. The patchset strips or blocks nothing
in wp-admin → Themes / Plugins.

## How hub installs work here

1. In the editor, open wp-admin → Plugins → Add New (or Themes → Add
   New) inside the local Playground instance and install from
   wordpress.org as usual, or upload a zip.
2. Programmatically, `src/lib/hub.ts` searches the WordPress.org API
   (`api.wordpress.org/plugins|themes/info/1.2/`) and builds Playground
   blueprint steps (`installPlugin` / `installTheme`) pointing at the
   canonical `downloads.wordpress.org` zip, which Playground fetches
   and installs into the local instance.
3. Offline / limited-network fallback: the host app downloads the zip
   (Tauri HTTP/Rust) and the same install consumes the local file via
   the Playground filesystem. Hub installs need network at install
   time — that is the only network dependency; editing itself is local.

Installs land in the local instance only. Static export preserves
theme/plugin asset paths (`wp-content/themes/...`,
`wp-content/plugins/...`, `wp-includes/...`) in the pushed HTML.

## Live verification (2026-12-18)

Proven end-to-end in Playground's Node runtime with the patched core
(`node scripts/qa-boot.mjs --fresh --hub`, evidence in `qa/evidence/`):
the hub API lookup for **Disable Comments** returned version 2.9.3 and
`https://downloads.wordpress.org/plugin/disable-comments.2.9.3.zip`;
the `installPlugin` blueprint step built by `hubInstallBlueprintStep`
installed and activated it in the local instance
(`/wp/v2/plugins` → `status:"active"`, listed in wp-admin → Plugins,
screenshot `qa/wp-admin-plugins-hub.png`). Networking was enabled in
the blueprint (`features.networking`), as hub installs require.

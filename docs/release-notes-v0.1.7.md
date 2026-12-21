# StanPress Beyond v0.1.7

StanPress Beyond by STANBEYOND — a native WordPress-core fork (Playground/Gutenberg) for editing static websites, purely static workflow. Licensed GPLv2-or-later.

## What's new since v0.1.6

- **Theme/plugin/style reconstruction (generic, any static site)**: imported pages no longer preview plain in stock WordPress. StanPress inventories every theme and plugin in the export (`wp-content/themes/*`, `plugins/*`, mu-plugins, asset handles), fetches exactly the referenced CSS/JS on pull, and enqueues the site's own assets in original document order — theme bundle, customizer CSS, plugin CSS/JS, inline style blocks and inline config scripts — on the frontend and in the Gutenberg canvas, with body/html classes restored and the header menu registered as a real WordPress menu.
- **Hub install**: detected themes/plugins are installed from WordPress.org where available (frontend plugins activated; backend/companion ones installed inactive, ready in Plugins). The Editor banner lists the full inventory with per-item status. Works for anyone's static WordPress export or plain HTML site — nothing is hardcoded to one site.
- **Honest limit**: plugin/customizer database settings aren't in a static export, so hub plugins start at defaults while frontend look/behavior is preserved via the exported assets. Premium/private plugins not on WordPress.org get asset reconstruction only. After updating, Pull latest once so referenced assets and inventory detection land. Publish preservation unchanged: unedited = empty diff, edited shell preserved.

Packages: Windows .EXE, signed Android .APK, Linux .Deb + AppImage, Orion-Synthexis WordPress plugin .zip, latest.json (OTA — v0.1.1+ installs should offer this update in-app).

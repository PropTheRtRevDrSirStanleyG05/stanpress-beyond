# StanPress Beyond v0.1.6

StanPress Beyond by STANBEYOND — a native WordPress-core fork (Playground/Gutenberg) for editing static websites, purely static workflow. Licensed GPLv2-or-later.

## What's new since v0.1.5

- **Site import fixed**: WordPress booted on Android but your pages never imported — the code called a nonexistent `runPHP` method on the Playground client (the real API is `client.run({ code })`), and the client's proxy made the phantom method look real before dying with "Cannot read properties of undefined (reading 'apply')". All import/export/settings calls now use `client.run`, with PHP errors surfaced from stderr.
- **205 real pages**: a 412-HTML-file site contains 161 `wp-includes` placeholders and 46 `wp-json` index files; those are now excluded from import and the page count, so the real pages (205 on stanbeyond, homepage set as front page) import into WordPress.
- **Boot vs import states split**: if WordPress opens but import fails, the UI now says so accurately ("WordPress opened, but your site pages did not import") instead of claiming boot failure, and Resume import retries in place on the same client without rebooting WordPress.

Packages: Windows .EXE, signed Android .APK, Linux .Deb + AppImage, Orion-Synthexis WordPress plugin .zip, latest.json (OTA — v0.1.1+ installs should offer this update in-app).

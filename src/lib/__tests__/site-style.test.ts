// Site style reconstruction regression (v0.1.6 device bug: import
// worked, WP preview plain — theme/plugin CSS never enqueued).
import { describe, expect, it } from "vitest";
import {
  parseSiteStyle, referencedAssetPaths, resolveAssetPath,
  rewriteCssAssetUrls, buildSiteStylePhp,
} from "../siteStyle";
import type { SiteFileLike } from "../wpSiteSync";

const HOME = `<!DOCTYPE html>
<html lang="en-US" data-wp-dark-mode-active="true" data-wp-dark-mode-preset="2">
<head><title>The Stanley Garland Citizen</title>
<link rel="stylesheet" id="blocksy-dynamic-global-css" href="/wp-content/uploads/blocksy/css/global.css?ver=11520">
<link rel="stylesheet" id="wp-dark-mode-css" href="/wp-content/plugins/wp-dark-mode/assets/css/app.min.css?ver=5.3.5">
<style id="custom-css">:root{--paletteColor1:#DAA40B}.hero{background:url(/wp-content/uploads/hero.jpg)}</style>
<link rel="stylesheet" id="ct-main-styles-css" href="/wp-content/themes/blocksy/static/bundle/main.min.css?ver=2.1.42">
<script src="/wp-content/plugins/wp-dark-mode/assets/js/dark-mode.js?ver=5.3.5"></script>
<script id="wp-dark-mode-js-extra">var wp_dark_mode_json = {"preset":"2"};</script>
<script src="https://c0.wp.com/c/7.0/wp-includes/js/jquery/jquery.min.js"></script>
<script src="//stats.wp.com/w.js"></script>
</head>
<body class="home blog wp-theme-blocksy" data-header="type-1" data-footer="type-1">
<header class="ct-header"><nav><a href="/">Home</a><a href="/about-me/">About</a></nav></header>
<main id="main"><h1>Welcome</h1></main>
<footer class="ct-footer">Footer</footer>
<script src="/wp-content/themes/blocksy/static/bundle/main.js?ver=2.1.42"></script>
</body></html>`;

function files(withAssets = true): SiteFileLike[] {
  const out: SiteFileLike[] = [
    { path: "public/index.html", content: HOME },
    { path: "public/about-me/index.html", content: HOME.replace("Welcome", "About")
      .replace("</head>", '<link rel="stylesheet" href="/wp-content/themes/blocksy/static/bundle/entries.min.css"></head>') },
  ];
  if (withAssets) out.push(
    { path: "public/wp-content/uploads/blocksy/css/global.css", content: ":root{--x:1}" },
    { path: "public/wp-content/plugins/wp-dark-mode/assets/css/app.min.css", content: ".dark{}" },
    { path: "public/wp-content/themes/blocksy/static/bundle/main.min.css", content: "/* remaster */ .ct-header{color:gold}" },
    { path: "public/wp-content/themes/blocksy/static/bundle/entries.min.css", content: ".entries{}" },
    { path: "public/wp-content/plugins/wp-dark-mode/assets/js/dark-mode.js", content: "/*dm*/" },
    { path: "public/wp-content/themes/blocksy/static/bundle/main.js", content: "/*blocksy*/" },
  );
  return out;
}

describe("site style reconstruction", () => {
  it("detects theme/plugins, asset order, inline styles, attrs, menu", () => {
    const p = parseSiteStyle(files())!;
    expect(p.root).toBe("public");
    expect(p.theme).toBe("blocksy");
    expect(p.plugins).toEqual(["wp-dark-mode"]);
    expect(p.bodyClasses).toContain("wp-theme-blocksy");
    expect(p.bodyAttrs["data-header"]).toBe("type-1");
    expect(p.htmlAttrs["data-wp-dark-mode-active"]).toBe("true");
    expect(p.hasHeader && p.hasFooter).toBe(true);
    expect(p.menuItems).toEqual([
      { label: "Home", href: "/" }, { label: "About", href: "/about-me/" }]);
    const kinds = p.sequence.map((s) => s.kind === "inline" || s.kind === "inline-js" ? `inline:${s.id}` : s.path.split("/").pop());
    // Original cascade order: global, dark-mode, inline custom, main bundle
    expect(kinds.slice(0, 4)).toEqual([
      "global.css", "app.min.css", "inline:custom-css", "main.min.css"]);
    expect(kinds).toContain("entries.min.css"); // union from sampled page
    expect(kinds).toContain("dark-mode.js");
    expect(kinds).toContain("main.js");
    expect(kinds).toContain("inline:wp-dark-mode-js-extra");
    expect(p.missingAssets).toEqual([]);
    expect(p.externalAssets).toContain("jquery");
    expect(p.summary).toMatch(/blocksy theme style reconstructed/);
  });

  it("missing pulled assets are reported, not silently plain", () => {
    const p = parseSiteStyle(files(false))!;
    expect(p.missingAssets.length).toBeGreaterThan(3);
    expect(p.summary).toMatch(/Pull latest/);
  });

  it("referencedAssetPaths is exactly the pull second-pass set", () => {
    const refs = referencedAssetPaths(files(false));
    expect(refs).toContain("public/wp-content/themes/blocksy/static/bundle/main.min.css");
    expect(refs).toContain("public/wp-content/plugins/wp-dark-mode/assets/css/app.min.css");
    expect(refs.some((r) => r.includes("stats"))).toBe(false);
  });

  it("resolves root-relative and relative asset URLs", () => {
    expect(resolveAssetPath("/wp-content/a.css?v=1", "public/index.html", "public"))
      .toBe("public/wp-content/a.css");
    expect(resolveAssetPath("../css/a.css", "public/about/index.html", "public"))
      .toBe("public/css/a.css");
    expect(resolveAssetPath("https://x.test/a.css", "public/index.html", "public")).toBeNull();
  });

  it("rewrites root-relative CSS url() to asset-base placeholder", () => {
    expect(rewriteCssAssetUrls(".a{background:url(/wp-content/x.jpg)}"))
      .toContain("url(__STANPRESS_ASSET_BASE__/wp-content/x.jpg)");
    expect(rewriteCssAssetUrls(".a{background:url(//cdn.test/x.jpg)}"))
      .toContain("url(//cdn.test/x.jpg)");
  });

  it("PHP installs reconstructed theme, enqueues frontend+editor, menu", () => {
    const php = buildSiteStylePhp(parseSiteStyle(files())!, "Stanbeyond");
    expect(php).toContain("stanpress-reconstructed");
    expect(php).toContain("switch_theme($slug)");
    expect(php).toContain("wp_enqueue_scripts");
    expect(php).toContain("enqueue_block_assets");
    expect(php).toContain("add_editor_style");
    expect(php).toContain("body_class");
    expect(php).toContain("wp_create_nav_menu");
    expect(php).toContain("editor-canvas");
    // Payload carries the remastered bundle byte-for-byte (base64).
    const payload = php.match(/base64_decode\('([^']+)'\)/)![1]!;
    const decoded = JSON.parse(Buffer.from(payload, "base64").toString("utf8"));
    expect(decoded.assets["public/wp-content/themes/blocksy/static/bundle/main.min.css"])
      .toContain("/* remaster */");
    expect(decoded.theme).toBe("blocksy");
  });
});

import { buildInventoryPlan, buildInventoryPhp, summarizeInventory } from "../siteStyle";
import { detectSiteProfile } from "../github";

describe("full theme/plugin inventory (generic)", () => {
  const inv = {
    themes: ["blocksy", "nisarg"],
    plugins: ["akismet", "bbpress", "better-core-video-embeds", "blocksy-companion",
      "bp-better-messages", "easy-bookmark", "embedpress", "ewww-image-optimizer",
      "fast-velocity-minify", "file-upload-types", "hls-player", "indexnow", "jetpack",
      "migrate-guru", "read-meter", "seo-by-rank-math", "simply-static",
      "table-of-contents-plus", "tuxedo-big-file-uploads", "wp-book", "wp-dark-mode",
      "wp-migrate-db", "wp-youtube-lyte", "wpvivid-backuprestore"],
    muPlugins: [] as string[],
    activeTheme: "blocksy",
    referencedPlugins: ["blocksy-companion", "easy-bookmark", "embedpress",
      "ewww-image-optimizer", "hls-player", "jetpack", "read-meter",
      "table-of-contents-plus", "wp-dark-mode"],
  };
  it("plans every theme/plugin, not just Blocksy", () => {
    const plan = buildInventoryPlan(inv);
    expect(plan).toHaveLength(26);
    const by = Object.fromEntries(plan.map((p) => [p.slug, p.action]));
    expect(by["nisarg"]).toBe("install-inactive");
    expect(by["embedpress"]).toBe("install-activate");
    expect(by["wp-dark-mode"]).toBe("install-activate");
    expect(by["easy-bookmark"]).toBe("install-activate"); // hub 404 handled in PHP status
    expect(by["jetpack"]).toBe("install-inactive");
    expect(by["akismet"]).toBe("install-inactive");
    expect(by["simply-static"]).toBe("install-inactive");
    expect(by["blocksy-companion"]).toBe("install-inactive");
    expect(plan.find((p) => p.slug === "blocksy")!.note).toMatch(/reconstructed/);
  });
  it("inventory PHP installs hub zips, activates, records status", () => {
    const php = buildInventoryPhp(buildInventoryPlan(inv));
    expect(php).toContain("downloads.wordpress.org");
    expect(php).toContain("Plugin_Upgrader");
    expect(php).toContain("Theme_Upgrader");
    expect(php).toContain("activate_plugin");
    expect(php).toContain("hub-unavailable");
    expect(php).toContain("stanpress_inventory_status");
  });
  it("summary counts statuses", () => {
    expect(summarizeInventory([
      { kind: "plugin", slug: "a", action: "install-activate", note: "", status: "installed-active" },
      { kind: "plugin", slug: "b", action: "install-inactive", note: "", status: "hub-unavailable" },
    ])).toMatch(/2 themes\/plugins inventoried, 1 active/);
  });
  it("detectSiteProfile inventories themes/plugins/mu-plugins from tree", () => {
    const tree = ["public/index.html",
      "public/wp-content/themes/blocksy/style.css",
      "public/wp-content/themes/nisarg/style.css",
      "public/wp-content/plugins/jetpack/jetpack.php",
      "public/wp-content/plugins/akismet/akismet.php",
      "public/wp-content/mu-plugins/loader.php",
    ].map((path) => ({ path, type: "blob" as const, sha: "a".repeat(40), size: 1 }));
    const d = detectSiteProfile(tree);
    expect(d.themes).toEqual(["blocksy", "nisarg"]);
    expect(d.plugins).toEqual(["akismet", "jetpack"]);
    expect(d.muPlugins).toEqual(["loader.php"]);
    expect(d.summary).toMatch(/themes: blocksy, nisarg/);
  });
});

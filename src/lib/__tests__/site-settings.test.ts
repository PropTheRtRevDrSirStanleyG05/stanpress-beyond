// Settings preservation: infer from export, capture WP state into
// .stanpress/settings.json (scrubbed, deterministic), restore next
// pull/boot. Generic any site. GPLv2+.
import { describe, expect, it } from "vitest";
import {
  buildCaptureSettingsPhp, buildRestoreSettingsPhp, emptyProfile,
  extractCssVariables, extractInlineConfig, findSettingsProfile,
  inferSettingsFromExport, mergeProfiles, parseProfile, scrubProfile,
  serializeProfile, settingsProfileChange, SETTINGS_PROFILE_PATH,
  type SettingsProfile,
} from "../siteSettings";
import { selectPullFiles } from "../github";

const HOME = `<!DOCTYPE html><html lang="en-US" data-color-scheme="dark"><head>
<title>The Stanley Garland Citizen – Citizen Journalism</title>
<meta name="description" content="Citizen journalism and more">
<meta property="og:site_name" content="The Stanley Garland Citizen">
<meta property="og:image" content="https://example.com/logo.png">
<meta name="twitter:card" content="summary_large_image">
<meta name="robots" content="index, follow">
<link rel="canonical" href="https://example.com/">
<link rel="icon" href="/favicon.ico">
<link rel="stylesheet" href="/wp-content/themes/blocksy/static/bundle/main.min.css">
<link rel="stylesheet" href="/wp-content/uploads/blocksy/css/global.css">
<style id="wp-custom-css">:root{--paletteColor1:#123456;--fontSize:18px}</style>
<script>var wp_dark_mode_json = {"enable":true,"api_key":"sk-12345678901234567890"};</script>
<script>var ct_localizations = {"ajax_url":"https://example.com/wp-admin/admin-ajax.php","nonce":"abc123"};</script>
</head><body class="home wp-theme-blocksy" data-header="type-1">
<header class="ct-header"><nav><a href="/">Home</a><a href="/about/">About</a></nav></header>
<main>Hello</main>
<footer class="ct-footer"><nav><a href="/privacy/">Privacy</a></nav></footer>
</body></html>`;

const files = [
  { path: "public/index.html", content: HOME },
  { path: "public/2025/04/06/story/index.html", content: HOME },
  { path: "public/wp-content/themes/blocksy/static/bundle/main.min.css", content: "body{}" },
  { path: "public/wp-content/uploads/blocksy/css/global.css",
    content: ":root{--paletteColor2:#abcdef;--contentWidth:800px}" },
];

describe("infer settings from static export", () => {
  const p = inferSettingsFromExport(files);
  it("site identity, SEO, logo/favicon, canonical", () => {
    expect(p.site.title).toBe("The Stanley Garland Citizen");
    expect(p.site.tagline).toBe("Citizen journalism and more");
    expect(p.site.language).toBe("en-US");
    expect(p.site.logoUrl).toBe("https://example.com/logo.png");
    expect(p.site.faviconUrl).toBe("/favicon.ico");
    expect(p.site.canonicalOrigin).toBe("https://example.com");
    expect(p.seo.twitter["twitter:card"]).toBe("summary_large_image");
    expect(p.seo.robots).toBe("index, follow");
  });
  it("permalink shape + front page from paths", () => {
    expect(p.site.permalinkStructure).toBe("/%year%/%monthnum%/%day%/%postname%/");
    expect(p.site.frontPagePath).toBe("public/index.html");
  });
  it("theme, CSS variables, attrs, header/footer, menus", () => {
    expect(p.theme.slug).toBe("blocksy");
    expect(p.theme.cssVariables["--paletteColor1"]).toBe("#123456");
    expect(p.theme.cssVariables["--paletteColor2"]).toBe("#abcdef");
    expect(p.theme.bodyClasses).toContain("wp-theme-blocksy");
    expect(p.theme.headerFooter).toMatchObject({ hasHeader: true, hasFooter: true, headerClass: "ct-header" });
    expect(p.menus.map((m) => m.location)).toEqual(["primary", "footer"]);
    expect(p.menus[0]!.items.map((i) => i.label)).toEqual(["Home", "About"]);
  });
  it("inline config captured, secrets scrubbed", () => {
    expect((p.plugins.inlineConfig.wp_dark_mode_json as any).enable).toBe(true);
    expect(JSON.stringify(p)).not.toContain("sk-1234");
    expect(JSON.stringify(p)).not.toContain("abc123"); // nonce dropped
  });
});

describe("scrubbing", () => {
  it("drops secret keys, credential values, URL userinfo at any depth", () => {
    const p = emptyProfile("captured");
    p.plugins.options = {
      akismet_api_key: "secret", rank_math_options: { title: "Hi", api_key: "x" },
      jetpack_options: { access_token: "tok", blog_id: 42 },
      innocent: "ghp_123456789012345678901234567890",
      endpoint: "https://user:pass@example.com/hook",
    };
    const clean = scrubProfile(p);
    const json = serializeProfile(clean);
    expect(json).not.toContain("akismet_api_key");
    expect(json).not.toContain("access_token");
    expect(json).not.toContain("ghp_");
    expect(json).not.toContain("user:pass");
    expect((clean.plugins.options.rank_math_options as any).title).toBe("Hi");
    expect((clean.plugins.options.jetpack_options as any).blog_id).toBe(42);
  });
});

describe("profile file round-trip + diff stability", () => {
  const captured = (): SettingsProfile => {
    const p = emptyProfile("captured");
    p.site = { title: "My Site", tagline: "Tag", postsPerPage: 12, permalinkStructure: "/%postname%/" };
    p.theme.slug = "blocksy";
    p.theme.mods = { blocksy: { color_palette: ["#111", "#222"], header_placement: "type-1" } };
    p.theme.customCss = ".hero{color:red}";
    p.plugins.active = ["wp-dark-mode", "stanpress-ai"];
    p.plugins.options = { wp_dark_mode_settings: { enable: true } };
    p.menus = [{ name: "Primary (reconstructed)", location: "primary",
      items: [{ label: "Home", url: "/" }] }];
    p.orionSynthexis = { pluginActive: true, settings: { enabled: true, persona_name: "Orion" } };
    return p;
  };
  it("serialize -> parse is lossless and deterministic", () => {
    const a = serializeProfile(captured());
    const b = serializeProfile(parseProfile(a)!);
    expect(b).toBe(a);
    expect(parseProfile(a)!.theme.mods.blocksy).toMatchObject({ header_placement: "type-1" });
  });
  it("unchanged settings produce NO publish diff; a changed setting does", () => {
    const existing = serializeProfile(captured());
    expect(settingsProfileChange(existing, captured())).toBeNull();
    const changed = captured();
    changed.site.postsPerPage = 20;
    const diff = settingsProfileChange(existing, changed);
    expect(diff).toContain('"postsPerPage": 20');
    expect(settingsProfileChange(undefined, captured())).toContain("StanPress Beyond settings profile");
  });
  it("finds profile in repo files, dirty wins, shallowest first", () => {
    const content = serializeProfile(captured());
    const found = findSettingsProfile(
      [{ path: "public/.stanpress/settings.json", content: "{}" },
       { path: SETTINGS_PROFILE_PATH, content }]);
    expect(found?.path).toBe(SETTINGS_PROFILE_PATH);
    expect(found?.profile.site.title).toBe("My Site");
    expect(findSettingsProfile([], { [SETTINGS_PROFILE_PATH]: content })?.profile.site.title)
      .toBe("My Site");
  });
  it("merge is idempotent (hash gate stable across publish/boot)", () => {
    const inferred = inferSettingsFromExport(files);
    const once = mergeProfiles(inferred, captured());
    const twice = mergeProfiles(inferred, parseProfile(serializeProfile(once)));
    expect(serializeProfile(twice)).toBe(serializeProfile(once));
  });
  it("merge: captured wins, inferred fills gaps", () => {
    const inferred = inferSettingsFromExport(files);
    const merged = mergeProfiles(inferred, captured());
    expect(merged.source).toBe("merged");
    expect(merged.site.title).toBe("My Site");
    expect(merged.site.canonicalOrigin).toBe("https://example.com");
    expect(merged.theme.cssVariables["--paletteColor1"]).toBe("#123456");
    expect(merged.plugins.options.wp_dark_mode_settings).toBeTruthy();
    expect(merged.seo.twitter["twitter:card"]).toBe("summary_large_image");
  });
});

describe("capture/restore PHP", () => {
  it("capture: installed-plugin options only, scrubbed, no phantom runPHP", () => {
    const php = buildCaptureSettingsPhp();
    expect(php).toContain("wp_load_alloptions");
    expect(php).toContain("theme_mods_");
    expect(php).toContain("stanpress_ai_settings");
    expect(php).toContain("sidebars_widgets");
    expect(php).toContain("$sp_secret");
    expect(php).not.toContain("runPHP");
  });
  it("restore: core/theme mods/custom CSS/menus/widgets/plugin options/orion, secret re-check", () => {
    const p = emptyProfile("captured");
    p.site.title = "Restored Title";
    p.theme.mods = { blocksy: { header_placement: "type-2" } };
    p.plugins.options = { wp_dark_mode_settings: { enable: false }, evil_token: "x" };
    const php = buildRestoreSettingsPhp(p);
    expect(php).toContain("theme_mods_stanpress-reconstructed");
    expect(php).toContain("wp_update_custom_css_post");
    expect(php).toContain("wp_create_nav_menu");
    expect(php).toContain("sidebars_widgets");
    expect(php).toContain("stanpress_ai_settings");
    expect(php).toContain("if ($sp_secret($name)) continue;");
    // Secret option was scrubbed before payload encoding too.
    const payload = php.match(/base64_decode\('([^']+)'\)/)![1]!;
    const decoded = Buffer.from(payload, "base64").toString("utf8");
    expect(decoded).toContain("Restored Title");
    expect(decoded).not.toContain("evil_token");
  });
});

describe("pull selection + extractors", () => {
  it("large-site selective pull always includes the settings profile", () => {
    const tree = Array.from({ length: 500 }, (_, i) => ({
      path: `public/page-${i}/index.html`, type: "blob" as const, sha: `s${i}`, size: 1000,
    }));
    tree.push({ path: SETTINGS_PROFILE_PATH, type: "blob" as const, sha: "sp", size: 2000 });
    tree.push({ path: "public/wp-content/plugins/x/big.js", type: "blob" as const, sha: "bj", size: 1000 });
    const selected = selectPullFiles(tree as any).map((t) => t.path);
    expect(selected).toContain(SETTINGS_PROFILE_PATH);
  });
  it("css variables + inline config extractors", () => {
    expect(extractCssVariables(":root{--a:1px} body{--b: red;} .x{--c:2px}"))
      .toEqual({ "--a": "1px", "--b": "red" });
    expect(extractInlineConfig('var tocplus_config = {"smooth":true}; var other = {"x":1};'))
      .toEqual({ tocplus_config: { smooth: true } });
  });
});

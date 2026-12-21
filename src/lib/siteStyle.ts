// Site style reconstruction: a static WordPress export contains no
// theme/plugin PHP, but it DOES contain the exact CSS/JS the live site
// shipped (theme bundle incl. any remaster override, customizer
// global.css, plugin styles, inline customizer styles, body/html
// attributes, header/footer markup inside every page). Importing pages
// into stock WordPress without those assets renders a plain preview
// that looks nothing like the site (v0.1.6 device bug).
//
// Reconstruction: parse the pulled pages for referenced local CSS/JS +
// inline styles + attrs, then install a minimal "reconstructed" theme
// in Playground that enqueues the site's OWN assets in original order
// on the frontend and in the Gutenberg canvas, restores body/html
// classes+attrs, and registers the header menu. The original
// header/footer live inside page content, so theme templates are
// deliberately bare (no duplicate header/footer). Installing the
// detected theme from the WP.org hub instead would render that
// theme's DEFAULT customizer settings (the export carries no
// customizer data), which is not the user's site; the original
// assets are. GPLv2+.
import { isHtmlPagePath, orderedPageFiles, type SiteFileLike } from "./wpSiteSync";

export interface StyleAssetRef {
  /** Original URL as referenced (query stripped). */
  url: string;
  /** Repo path it maps to (site root prefix included). */
  path: string;
  id?: string;
  head: boolean;
}
export type StyleSequenceItem =
  | { kind: "css"; handle: string; path: string }
  | { kind: "inline"; id: string; css: string }
  | { kind: "js"; handle: string; path: string; head: boolean }
  | { kind: "inline-js"; id: string; code: string; head: boolean };

export interface SiteStyleProfile {
  root: string;
  theme?: string;
  plugins: string[];
  sequence: StyleSequenceItem[];
  /** Referenced local assets present in pulled files: path -> content. */
  assets: Record<string, string>;
  /** Referenced local assets NOT in pulled files (need a re-pull). */
  missingAssets: string[];
  externalAssets: string[];
  bodyClasses: string[];
  bodyAttrs: Record<string, string>;
  htmlAttrs: Record<string, string>;
  menuItems: { label: string; href: string }[];
  hasHeader: boolean;
  hasFooter: boolean;
  summary: string;
}

const SAMPLE_PAGES = 30;
const SKIP_SCRIPT = /(stats\.wp\.com|tracks|analytics|gtag|googletagmanager)/i;

function attrsOf(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of tag.matchAll(/([\w-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/g)) {
    if (m[1] && !/^(html|body|link|script|style|a)$/i.test(m[1]))
      out[m[1].toLowerCase()] = m[2] ?? m[3] ?? "";
  }
  return out;
}

/** Site root prefix ("public" etc.) from the shallowest index page. */
export function siteRootOf(files: SiteFileLike[]): string {
  const idx = files.filter((f) => /(^|\/)index\.html?$/i.test(f.path) && isHtmlPagePath(f.path))
    .sort((a, b) => a.path.length - b.path.length)[0];
  if (!idx) return "";
  const dir = idx.path.replace(/\/?index\.html?$/i, "");
  return dir;
}

/** Resolve a referenced asset URL to a repo path, or null if external. */
export function resolveAssetPath(url: string, pagePath: string, root: string): string | null {
  const clean = url.split(/[?#]/)[0]!;
  if (!clean || /^(data:|blob:|mailto:|#)/i.test(clean)) return null;
  if (/^(https?:)?\/\//i.test(clean)) return null;
  let p: string;
  if (clean.startsWith("/")) p = (root ? `${root}/` : "") + clean.slice(1);
  else {
    const dir = pagePath.includes("/") ? pagePath.slice(0, pagePath.lastIndexOf("/")) : "";
    const parts = (dir ? dir.split("/") : []).concat(clean.split("/"));
    const stack: string[] = [];
    for (const part of parts) {
      if (part === "." || part === "") continue;
      if (part === "..") stack.pop();
      else stack.push(part);
    }
    p = stack.join("/");
  }
  try { p = decodeURIComponent(p); } catch { /* keep raw */ }
  return p;
}

interface ParsedPage {
  styles: StyleAssetRef[];
  scripts: StyleAssetRef[];
  inline: { id: string; css: string; afterCssIndex: number }[];
  /** Document-order tokens: css/js refs and inline style/script. */
  items: Array<
    | { t: "css"; ref: StyleAssetRef }
    | { t: "js"; ref: StyleAssetRef }
    | { t: "inline"; id: string; css: string }
    | { t: "inline-js"; id: string; code: string; head: boolean }>;
  external: string[];
}

/** Parse one page's asset references in document order. Regex-based:
 *  pulled HTML is machine-generated export markup, and this must run
 *  identically in tests, host, and pull second-pass. */
export function parsePageAssets(html: string, pagePath: string, root: string): ParsedPage {
  const headEnd = html.search(/<\/head>/i);
  const styles: StyleAssetRef[] = [];
  const scripts: StyleAssetRef[] = [];
  const inline: ParsedPage["inline"] = [];
  const external: string[] = [];
  const tokenRe = /<link\b[^>]*>|<script\b([^>]*)>([\s\S]*?)<\/script>|<style\b([^>]*)>([\s\S]*?)<\/style>/gi;
  const items: ParsedPage["items"] = [];
  for (const m of html.matchAll(tokenRe)) {
    const tag = m[0];
    const head = headEnd === -1 || (m.index ?? 0) < headEnd;
    if (/^<link/i.test(tag)) {
      const a = attrsOf(tag);
      if (!/stylesheet/i.test(a.rel ?? "") || !a.href) continue;
      const path = resolveAssetPath(a.href, pagePath, root);
      if (path) {
        const ref = { url: a.href.split(/[?#]/)[0]!, path, id: a.id, head };
        styles.push(ref); items.push({ t: "css", ref });
      } else if (/^(https?:)?\/\//i.test(a.href)) external.push(a.href);
    } else if (/^<script/i.test(tag)) {
      const a = attrsOf(`<script ${m[1] ?? ""}>`);
      const src = a.src ?? "";
      if (src) {
        if (SKIP_SCRIPT.test(src)) continue;
        const path = resolveAssetPath(src, pagePath, root);
        if (path) {
          const ref = { url: src.split(/[?#]/)[0]!, path, head };
          scripts.push(ref); items.push({ t: "js", ref });
        } else if (/jquery/i.test(src)) external.push("jquery");
        else if (/^(https?:)?\/\//i.test(src)) external.push(src);
      } else {
        // Inline config/localization scripts (wp_dark_mode_json,
        // ct_localizations, tocplus...): without these plugin/theme
        // JS runs unconfigured and dark mode never applies.
        const type = (a.type ?? "").toLowerCase();
        const code = (m[2] ?? "").trim();
        if (code && (!type || type === "text/javascript" || type === "application/javascript")
          && !SKIP_SCRIPT.test(code.slice(0, 200)))
          items.push({ t: "inline-js", id: a.id ?? `inline-js-${items.length}`, code, head });
      }
    } else {
      const a = attrsOf(`<style ${m[3] ?? ""}>`);
      const css = (m[4] ?? "").trim();
      if (css) {
        inline.push({ id: a.id ?? `inline-${inline.length}`, css, afterCssIndex: styles.length });
        items.push({ t: "inline", id: a.id ?? `inline-${inline.length}`, css });
      }
    }
  }
  return { styles, scripts, inline, items, external };
}

/** Local CSS/JS paths referenced by sampled pages — pull second pass
 *  fetches exactly these (stanbeyond: ~1.4 MB) instead of bulk
 *  plugin/theme asset trees (~70 MB). */
export function referencedAssetPaths(files: SiteFileLike[]): string[] {
  const root = siteRootOf(files);
  const seen = new Set<string>();
  for (const f of orderedPageFiles(files).slice(0, SAMPLE_PAGES)) {
    const p = parsePageAssets(f.content, f.path, root);
    for (const r of [...p.styles, ...p.scripts]) seen.add(r.path);
  }
  return [...seen];
}

const handleFor = (path: string, taken: Set<string>): string => {
  let h = "stanpress-" + path.split("/").pop()!.replace(/\.(min\.)?(css|js)$/i, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  if (taken.has(h)) { let i = 2; while (taken.has(`${h}-${i}`)) i++; h = `${h}-${i}`; }
  taken.add(h);
  return h;
};

/** Rewrite root-relative url() refs in CSS to a placeholder the PHP
 *  installer swaps for the reconstructed theme's asset base URL, so
 *  fonts/images referenced from CSS resolve inside Playground scope. */
export function rewriteCssAssetUrls(css: string): string {
  return css
    .replace(/url\(\s*(['"]?)\/(?!\/)/g, "url($1__STANPRESS_ASSET_BASE__/")
    .replace(/@import\s+(['"])\/(?!\/)/g, "@import $1__STANPRESS_ASSET_BASE__/");
}

export function parseSiteStyle(files: SiteFileLike[]): SiteStyleProfile | null {
  const pages = orderedPageFiles(files);
  const home = pages[0];
  if (!home) return null;
  const root = siteRootOf(files);
  const byPath = new Map(files.filter((f) => !f.base64).map((f) => [f.path, f.content]));

  const sequence: StyleSequenceItem[] = [];
  const assets: Record<string, string> = {};
  const missing = new Set<string>();
  const external = new Set<string>();
  const taken = new Set<string>();
  const seenAsset = new Set<string>();
  const seenInline = new Set<string>();

  const addAsset = (ref: StyleAssetRef, kind: "css" | "js") => {
    if (seenAsset.has(ref.path)) return;
    seenAsset.add(ref.path);
    const content = byPath.get(ref.path);
    if (content === undefined) { missing.add(ref.path); return; }
    assets[ref.path] = kind === "css" ? rewriteCssAssetUrls(content) : content;
    sequence.push(kind === "css"
      ? { kind, handle: handleFor(ref.path, taken), path: ref.path }
      : { kind, handle: handleFor(ref.path, taken), path: ref.path, head: ref.head });
  };

  // Homepage first (its order is the site's cascade), then union of
  // sampled pages for page-type assets (entries/comments bundles...).
  const seenInlineJs = new Set<string>();
  for (const page of pages.slice(0, SAMPLE_PAGES)) {
    const parsed = parsePageAssets(page.content, page.path, root);
    parsed.external.forEach((e) => external.add(e));
    for (const item of parsed.items) {
      if (item.t === "css") addAsset(item.ref, "css");
      else if (item.t === "js") addAsset(item.ref, "js");
      else if (item.t === "inline") {
        const key = `${item.id}:${item.css.length}`;
        if (seenInline.has(key)) continue;
        seenInline.add(key);
        sequence.push({ kind: "inline", id: item.id, css: rewriteCssAssetUrls(item.css) });
      } else {
        const key = `${item.id}:${item.code.length}`;
        if (seenInlineJs.has(key)) continue;
        seenInlineJs.add(key);
        sequence.push({ kind: "inline-js", id: item.id, code: item.code, head: item.head });
      }
    }
  }

  const htmlTag = home.content.match(/<html\b[^>]*>/i)?.[0] ?? "";
  const bodyTag = home.content.match(/<body\b[^>]*>/i)?.[0] ?? "";
  const htmlAttrs = attrsOf(htmlTag);
  const bodyAttrs = attrsOf(bodyTag);
  const bodyClasses = (bodyAttrs.class ?? "").split(/\s+/).filter(Boolean);
  const theme = bodyClasses.find((c) => c.startsWith("wp-theme-"))?.slice("wp-theme-".length)
    ?? [...seenAsset].join(" ").match(/wp-content\/themes\/([^/]+)\//)?.[1];
  const plugins = [...new Set([...seenAsset]
    .map((p) => p.match(/wp-content\/plugins\/([^/]+)\//)?.[1]).filter(Boolean) as string[])];

  // Header menu links (first <nav> in header) for a real WP menu.
  const menuItems: { label: string; href: string }[] = [];
  const headerHtml = home.content.match(/<header\b[\s\S]*?<\/header>/i)?.[0] ?? "";
  const navHtml = headerHtml.match(/<nav\b[\s\S]*?<\/nav>/i)?.[0] ?? "";
  for (const m of navHtml.matchAll(/<a\b[^>]*href=(?:"([^"]*)"|'([^']*)')[^>]*>([\s\S]*?)<\/a>/gi)) {
    const label = m[3]!.replace(/<[^>]+>/g, "").trim();
    const href = m[1] ?? m[2] ?? "";
    if (label && href && !href.startsWith("#") && menuItems.length < 40
      && !menuItems.some((i) => i.label === label && i.href === href))
      menuItems.push({ label, href });
  }

  const cssCount = sequence.filter((s) => s.kind === "css").length;
  const jsCount = sequence.filter((s) => s.kind === "js").length;
  const inlineCount = sequence.filter((s) => s.kind === "inline").length;
  return {
    root, theme, plugins, sequence, assets,
    missingAssets: [...missing], externalAssets: [...external],
    bodyClasses, bodyAttrs, htmlAttrs, menuItems,
    hasHeader: /<header\b/i.test(home.content),
    hasFooter: /<footer\b/i.test(home.content),
    summary: `${theme ? `${theme} theme` : "Site"} style reconstructed: `
      + `${cssCount} stylesheets, ${inlineCount} inline style blocks, ${jsCount} scripts`
      + `${plugins.length ? `, plugin assets (${plugins.join(", ")})` : ""}`
      + `${missing.size ? `; ${missing.size} asset(s) not pulled yet — Pull latest to fetch them` : ""}`,
  };
}

const b64 = (s: string) => {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin);
};

/** PHP: install + activate the reconstructed theme carrying the
 *  site's own assets. Idempotent; re-run on every boot/import so a
 *  fresh pull's CSS (e.g. a remaster) replaces the old copy. */
export function buildSiteStylePhp(profile: SiteStyleProfile, siteName: string): string {
  const payload = b64(JSON.stringify({
    theme: profile.theme ?? "site",
    siteName,
    sequence: profile.sequence,
    assets: profile.assets,
    bodyClasses: profile.bodyClasses,
    bodyAttrs: Object.fromEntries(Object.entries(profile.bodyAttrs).filter(([k]) => k.startsWith("data-"))),
    htmlAttrs: Object.fromEntries(Object.entries(profile.htmlAttrs).filter(([k]) => k.startsWith("data-"))),
    menuItems: profile.menuItems,
    root: profile.root,
  }));
  return `<?php require '/wordpress/wp-load.php';
$d = json_decode(base64_decode('${payload}'), true);
if (!is_array($d)) { echo json_encode(['error' => 'bad style payload']); return; }
$slug = 'stanpress-reconstructed';
$dir = WP_CONTENT_DIR . '/themes/' . $slug;
if (!is_dir($dir . '/assets')) wp_mkdir_p($dir . '/assets');
$base = get_theme_root_uri() . '/' . $slug . '/assets';
$written = 0;
foreach ($d['assets'] as $path => $content) {
  $rel = preg_replace('#^' . preg_quote($d['root'] ? $d['root'] . '/' : '', '#') . '#', '', $path);
  $dest = $dir . '/assets/' . $rel;
  if (!is_dir(dirname($dest))) wp_mkdir_p(dirname($dest));
  $content = str_replace('__STANPRESS_ASSET_BASE__', $base, $content);
  if (file_put_contents($dest, $content) !== false) $written++;
}
$GLOBALS['__sp_base'] = $base;
$d['sequence'] = array_map(function ($item) use ($d) {
  if (isset($item['path'])) {
    $item['path'] = preg_replace('#^' . preg_quote($d['root'] ? $d['root'] . '/' : '', '#') . '#', '', $item['path']);
  }
  if (($item['kind'] ?? '') === 'inline') {
    $item['css'] = str_replace('__STANPRESS_ASSET_BASE__', $GLOBALS['__sp_base'], $item['css']);
  }
  return $item;
}, $d['sequence']);
file_put_contents($dir . '/stanpress-style.json', json_encode($d));
file_put_contents($dir . '/style.css', "/*\\nTheme Name: " . ucfirst($d['theme']) . " (reconstructed by StanPress Beyond)\\n"
  . "Description: The site's own theme/plugin CSS+JS and header/footer markup, reconstructed from its static export so preview and editor match the real site. Original files in the repo are untouched.\\n"
  . "Version: 1.0.0\\nText Domain: stanpress-reconstructed\\n*/\\n");
$bare_head = "<?php ?><!DOCTYPE html>\\n<html <?php language_attributes(); ?>>\\n<head>\\n<meta charset=\\"<?php bloginfo('charset'); ?>\\">\\n"
  . "<meta name=\\"viewport\\" content=\\"width=device-width, initial-scale=1\\">\\n<?php wp_head(); ?>\\n</head>\\n"
  . "<body <?php body_class(); ?>>\\n<?php wp_body_open(); ?>\\n";
file_put_contents($dir . '/header.php', $bare_head);
file_put_contents($dir . '/footer.php', "<?php wp_footer(); ?>\\n</body>\\n</html>\\n");
$loop = "<?php get_header(); ?>\\n<?php while (have_posts()) : the_post(); the_content(); endwhile; ?>\\n<?php get_footer(); ?>\\n";
foreach (['index.php', 'page.php', 'single.php', 'singular.php', 'home.php', 'front-page.php'] as $tpl) {
  file_put_contents($dir . '/' . $tpl, $loop);
}
file_put_contents($dir . '/functions.php', <<<'PHP'
<?php
// Reconstructed by StanPress Beyond: enqueue the site's own assets in
// original order, frontend + Gutenberg canvas. GPLv2+.
function stanpress_style_data() {
  static $d = null;
  if ($d === null) {
    $raw = @file_get_contents(get_template_directory() . '/stanpress-style.json');
    $d = $raw ? json_decode($raw, true) : [];
    if (!is_array($d)) $d = [];
  }
  return $d;
}
function stanpress_enqueue_site_assets($editor = false) {
  $d = stanpress_style_data();
  $base = get_template_directory_uri() . '/assets';
  $prev_css = null; $prev_js = null; $n = 0;
  foreach (($d['sequence'] ?? []) as $item) {
    $n++;
    if ($item['kind'] === 'css') {
      wp_enqueue_style($item['handle'], $base . '/' . $item['path'], $prev_css ? [$prev_css] : [], null);
      $prev_css = $item['handle'];
    } elseif ($item['kind'] === 'inline') {
      $handle = 'stanpress-inline-' . $n;
      wp_register_style($handle, false, $prev_css ? [$prev_css] : [], null);
      wp_enqueue_style($handle);
      wp_add_inline_style($handle, $item['css']);
      $prev_css = $handle;
    } elseif ($item['kind'] === 'inline-js' && !$editor) {
      $handle = 'stanpress-inline-js-' . $n;
      wp_register_script($handle, false, $prev_js ? [$prev_js] : [], null, empty($item['head']));
      wp_enqueue_script($handle);
      wp_add_inline_script($handle, $item['code']);
      $prev_js = $handle;
    } elseif ($item['kind'] === 'js' && !$editor) {
      $deps = $prev_js ? [$prev_js] : [];
      if (preg_match('/dark-mode|blocksy|main\\.js/', $item['path'])) $deps[] = 'jquery';
      wp_enqueue_script($item['handle'], $base . '/' . $item['path'], $deps, null, empty($item['head']));
      $prev_js = $item['handle'];
    }
  }
}
add_action('wp_enqueue_scripts', function () { stanpress_enqueue_site_assets(false); }, 5);
add_action('enqueue_block_assets', function () {
  if (is_admin()) stanpress_enqueue_site_assets(true);
});
add_action('after_setup_theme', function () {
  add_theme_support('title-tag');
  add_theme_support('post-thumbnails');
  add_theme_support('custom-logo');
  add_theme_support('menus');
  add_theme_support('editor-styles');
  register_nav_menus(['primary' => 'Primary (reconstructed)', 'footer' => 'Footer (reconstructed)']);
  $d = stanpress_style_data();
  $styles = [];
  foreach (($d['sequence'] ?? []) as $item) {
    if ($item['kind'] === 'css') $styles[] = 'assets/' . $item['path'];
  }
  if ($styles) add_editor_style($styles);
});
add_filter('body_class', function ($classes) {
  $d = stanpress_style_data();
  return array_values(array_unique(array_merge($classes, $d['bodyClasses'] ?? [])));
});
add_action('wp_head', function () {
  $d = stanpress_style_data();
  $html = $d['htmlAttrs'] ?? []; $body = $d['bodyAttrs'] ?? [];
  if (!$html && !$body) return;
  echo '<script>document.addEventListener("DOMContentLoaded",function(){'
    . 'var h=' . wp_json_encode($html) . ',b=' . wp_json_encode($body) . ';'
    . 'for(var k in h)document.documentElement.setAttribute(k,h[k]);'
    . 'for(var k in b)document.body.setAttribute(k,b[k]);});</script>' . "\\n";
}, 1);
// Gutenberg canvas: original body classes/attrs so theme CSS selectors
// (body.home, [data-header], dark-mode attrs) match in the editor too.
add_action('enqueue_block_editor_assets', function () {
  $d = stanpress_style_data();
  $js = 'var __spClasses=' . wp_json_encode($d['bodyClasses'] ?? []) . ';'
    . 'var __spHtml=' . wp_json_encode($d['htmlAttrs'] ?? []) . ';'
    . 'var __spBody=' . wp_json_encode($d['bodyAttrs'] ?? []) . ';'
    . 'setInterval(function(){var f=document.querySelector("iframe[name=\\"editor-canvas\\"]");'
    . 'if(!f||!f.contentDocument||!f.contentDocument.body)return;'
    . 'var b=f.contentDocument.body,h=f.contentDocument.documentElement;'
    . '__spClasses.forEach(function(c){b.classList.add(c)});'
    . 'for(var k in __spHtml)h.setAttribute(k,__spHtml[k]);'
    . 'for(var k in __spBody)b.setAttribute(k,__spBody[k]);},1000);';
  wp_register_script('stanpress-editor-canvas', false, [], null, true);
  wp_enqueue_script('stanpress-editor-canvas');
  wp_add_inline_script('stanpress-editor-canvas', $js);
});
PHP
);
switch_theme($slug);
// Real WP menu from the original header nav.
$menu_id = 0;
if (!empty($d['menuItems'])) {
  $existing = wp_get_nav_menu_object('Primary (reconstructed)');
  $menu_id = $existing ? $existing->term_id : wp_create_nav_menu('Primary (reconstructed)');
  if (!is_wp_error($menu_id)) {
    foreach (wp_get_nav_menu_items($menu_id) ?: [] as $old) wp_delete_post($old->ID, true);
    foreach ($d['menuItems'] as $item) {
      wp_update_nav_menu_item($menu_id, 0, [
        'menu-item-title' => $item['label'],
        'menu-item-url' => $item['href'],
        'menu-item-status' => 'publish',
      ]);
    }
    $locations = get_theme_mod('nav_menu_locations', []);
    $locations['primary'] = $menu_id;
    set_theme_mod('nav_menu_locations', $locations);
  }
}
update_option('stanpress_style_profile', [
  'theme' => $d['theme'], 'assets' => $written,
  'sequence' => count($d['sequence']), 'menu' => (int) $menu_id,
]);
echo json_encode(['theme' => get_stylesheet(), 'assets' => $written,
  'sequence' => count($d['sequence']), 'menu' => (int) $menu_id]);`;
}

/* ------------------------------------------------------------------ */
/* Full theme/plugin inventory (generic, any site)                     */
/* ------------------------------------------------------------------ */

export interface SiteInventory {
  themes: string[];
  plugins: string[];
  muPlugins: string[];
  activeTheme?: string;
  /** Plugins whose CSS/JS the pages actually reference. */
  referencedPlugins: string[];
}

/** Backend/migration/backup/SEO tooling: install from hub so it is
 *  present in WP Admin, but do not auto-activate in a static-site
 *  editor (Jetpack/Akismet need accounts, migrators/backups/minifiers
 *  act on a live server). User can activate in Plugins screen. */
export const BACKEND_ONLY_PLUGINS = new Set([
  "akismet", "jetpack", "seo-by-rank-math", "simply-static",
  "fast-velocity-minify", "indexnow", "migrate-guru", "wp-migrate-db",
  "wpvivid-backuprestore", "tuxedo-big-file-uploads", "file-upload-types",
  "ewww-image-optimizer", "bp-better-messages",
]);

export type InventoryAction = "install-activate" | "install-inactive"
  | "reconstruct-assets" | "detected-only";

export interface InventoryPlanItem {
  kind: "theme" | "plugin" | "mu-plugin";
  slug: string;
  action: InventoryAction;
  note: string;
}

/** Generic plan for every detected theme/plugin. Active theme styling
 *  is reconstructed from original assets (exact); hub copies of every
 *  theme/plugin are installed so WP Admin matches the real site's
 *  inventory; frontend plugins activate; backend tooling installs
 *  inactive; mu-plugins have no hub/PHP in an export (detected only). */
export function buildInventoryPlan(inv: SiteInventory): InventoryPlanItem[] {
  const plan: InventoryPlanItem[] = [];
  for (const slug of inv.themes) {
    plan.push({
      kind: "theme", slug, action: "install-inactive",
      note: slug === inv.activeTheme
        ? "active theme: styling reconstructed from original assets (exact CSS incl. overrides); hub copy installed — switching to it uses default customizer settings, which the export does not carry"
        : "inactive theme in export: hub copy installed, switch in Appearance",
    });
  }
  for (const slug of inv.plugins) {
    const referenced = inv.referencedPlugins.includes(slug);
    if (slug.endsWith("-companion") || BACKEND_ONLY_PLUGINS.has(slug)) {
      plan.push({ kind: "plugin", slug, action: "install-inactive",
        note: referenced
          ? "frontend assets reconstructed from export; hub copy installed inactive (backend/companion tooling)"
          : "backend tooling: hub copy installed inactive, activate in Plugins if needed" });
    } else if (referenced) {
      plan.push({ kind: "plugin", slug, action: "install-activate",
        note: "frontend assets reconstructed from export + hub copy installed and activated" });
    } else {
      plan.push({ kind: "plugin", slug, action: "install-inactive",
        note: "no frontend assets in export: hub copy installed inactive, activate in Plugins if needed" });
    }
  }
  for (const slug of inv.muPlugins) {
    plan.push({ kind: "mu-plugin", slug, action: "detected-only",
      note: "mu-plugin PHP is not in a static export and has no hub copy" });
  }
  return plan;
}

/** PHP: install every planned hub theme/plugin that is missing
 *  (downloads.wordpress.org zips), activate frontend plugins, record
 *  per-item status in stanpress_inventory_status. Idempotent and
 *  fast-path when everything is already installed. Network failure
 *  per item is recorded, never fatal: reconstructed assets already
 *  carry the site's styling offline. */
export function buildInventoryPhp(plan: InventoryPlanItem[]): string {
  const payload = b64(JSON.stringify(plan));
  return `<?php require '/wordpress/wp-load.php';
require_once ABSPATH . 'wp-admin/includes/plugin.php';
require_once ABSPATH . 'wp-admin/includes/file.php';
require_once ABSPATH . 'wp-admin/includes/misc.php';
require_once ABSPATH . 'wp-admin/includes/class-wp-upgrader.php';
$d = json_decode(base64_decode('${payload}'), true);
if (!is_array($d)) { echo json_encode(['error' => 'bad inventory payload']); return; }
$status = [];
$plugin_file = function ($slug) {
  foreach (array_keys(get_plugins()) as $file) {
    if (strpos($file, $slug . '/') === 0) return $file;
  }
  return null;
};
foreach ($d as $item) {
  $slug = $item['slug']; $kind = $item['kind'];
  $entry = ['kind' => $kind, 'slug' => $slug, 'action' => $item['action'], 'note' => $item['note']];
  if ($kind === 'mu-plugin') { $entry['status'] = 'detected-only'; $status[] = $entry; continue; }
  $dir = WP_CONTENT_DIR . '/' . ($kind === 'theme' ? 'themes' : 'plugins') . '/' . $slug;
  if (!is_dir($dir)) {
    // Host pre-downloads hub zips into uploads/stanpress-hub (native
    // HTTP): PHP-WASM networking is unreliable for large zips.
    $local = WP_CONTENT_DIR . '/uploads/stanpress-hub/' . $slug . '.zip';
    $url = 'https://downloads.wordpress.org/' . $kind . '/' . $slug . '.zip';
    $tmp = file_exists($local) ? $local : download_url($url, 120);
    if (is_wp_error($tmp)) {
      $entry['status'] = 'hub-unavailable';
      $entry['detail'] = $tmp->get_error_message();
      $status[] = $entry; continue;
    }
    $upgrader = $kind === 'theme'
      ? new Theme_Upgrader(new Automatic_Upgrader_Skin())
      : new Plugin_Upgrader(new Automatic_Upgrader_Skin());
    $result = $upgrader->install($tmp);
    if ($tmp !== $local) @unlink($tmp);
    if (is_wp_error($result) || $result !== true || !is_dir($dir)) {
      $entry['status'] = 'install-failed';
      $entry['detail'] = is_wp_error($result) ? $result->get_error_message() : 'upgrader did not install';
      $status[] = $entry; continue;
    }
    $entry['installedNow'] = true;
  }
  if ($kind === 'plugin' && $item['action'] === 'install-activate') {
    $file = $plugin_file($slug);
    if ($file && !is_plugin_active($file)) {
      $act = activate_plugin($file, '', false, true);
      if (is_wp_error($act)) {
        $entry['status'] = 'installed-inactive';
        $entry['detail'] = 'activation failed: ' . $act->get_error_message();
        $status[] = $entry; continue;
      }
    }
    $entry['status'] = $file && is_plugin_active($file) ? 'installed-active' : 'installed-inactive';
  } else {
    $file = $kind === 'plugin' ? $plugin_file($slug) : null;
    $entry['status'] = ($file && is_plugin_active($file)) ? 'installed-active' : 'installed-inactive';
  }
  $status[] = $entry;
}
update_option('stanpress_inventory_status', $status);
echo json_encode(['items' => $status]);`;
}

/** PHP: which planned items are already installed (host downloads
 *  hub zips only for the missing ones). */
export function buildInventoryCheckPhp(plan: InventoryPlanItem[]): string {
  const payload = b64(JSON.stringify(plan));
  return `<?php require '/wordpress/wp-load.php';
$d = json_decode(base64_decode('${payload}'), true);
$missing = [];
foreach ((array) $d as $item) {
  if ($item['kind'] === 'mu-plugin') continue;
  $dir = WP_CONTENT_DIR . '/' . ($item['kind'] === 'theme' ? 'themes' : 'plugins') . '/' . $item['slug'];
  if (!is_dir($dir)) $missing[] = ['kind' => $item['kind'], 'slug' => $item['slug']];
}
echo json_encode(['missing' => $missing]);`;
}

export interface InventoryStatusItem extends InventoryPlanItem {
  status: string;
  detail?: string;
  installedNow?: boolean;
}

export function summarizeInventory(items: InventoryStatusItem[]): string {
  const count = (s: string) => items.filter((i) => i.status === s).length;
  const parts = [
    `${items.length} themes/plugins inventoried`,
    `${count("installed-active")} active`,
    `${count("installed-inactive")} installed inactive`,
  ];
  if (count("hub-unavailable")) parts.push(`${count("hub-unavailable")} not on WP.org (assets reconstructed)`);
  if (count("install-failed")) parts.push(`${count("install-failed")} install failed`);
  if (count("detected-only")) parts.push(`${count("detected-only")} detected only`);
  return parts.join(", ");
}

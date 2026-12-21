#!/usr/bin/env node
// QA: site style reconstruction against the real stanbeyond tree
// (read-only local copy). Boots patched WP in Playground CLI, runs the
// exact style+import PHP the app generates, screenshots frontend
// (phone+desktop), Gutenberg editor, and the original static homepage
// for comparison. GPL-2.0-or-later.
import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const siteRoot = process.env.STANBEYOND_TREE
  ?? join(root, "..", "stanbeyond-website-remaster", "remastered");
const port = 9423;
const base = `http://127.0.0.1:${port}`;
process.env.PLAYWRIGHT_BROWSERS_PATH ??= join(root, "qa/tools/browsers");

// Transpile the TS lib modules the app uses (no bundler needed).
const tmp = join(root, "qa/tools/tmp/site-style");
mkdirSync(tmp, { recursive: true });
for (const name of ["transform", "wpSiteSync", "siteStyle"]) {
  const src = readFileSync(join(root, `src/lib/${name}.ts`), "utf8")
    .replace(/from "(\.\/[\w-]+)"/g, 'from "$1.ts"');
  writeFileSync(join(tmp, `${name}.ts`), src);
}
const { JSDOM } = await import("jsdom");
globalThis.DOMParser = new JSDOM("").window.DOMParser;
const style = await import(pathToFileURL(join(tmp, "siteStyle.ts")).href);
const sync = await import(pathToFileURL(join(tmp, "wpSiteSync.ts")).href);

// Files exactly as a pull delivers: sampled pages + referenced assets.
const read = (rel) => readFileSync(join(siteRoot, rel), "utf8");
const pageRels = ["public/index.html", "public/about-me/index.html",
  "public/about-treganfilms/index.html"];
const files = pageRels.filter((r) => existsSync(join(siteRoot, r)))
  .map((path) => ({ path, content: read(path) }));
for (const rel of style.referencedAssetPaths(files)) {
  if (existsSync(join(siteRoot, rel))) files.push({ path: rel, content: read(rel) });
}
const profile = style.parseSiteStyle(files);
console.log("PROFILE", profile.summary);
console.log("missing", profile.missingAssets, "plugins", profile.plugins,
  "menu", profile.menuItems.length, "sequence", profile.sequence.length);
const stylePhp = style.buildSiteStylePhp(profile, "The Stanley Garland Citizen");
const importPhp = sync.buildImportPhp(
  sync.buildPageImports(files), "The Stanley Garland Citizen");

// Fresh patched tree mount.
const builtTree = join(root, "wordpress/build/wordpress");
const siteTree = join(root, "qa/site-style/wordpress");
rmSync(join(root, "qa/site-style"), { recursive: true, force: true });
cpSync(builtTree, siteTree, { recursive: true });

// Inventory subset proof: hub theme + frontend plugin activation +
// backend plugin inactive + hub-unavailable plugin status.
const invPlan = style.buildInventoryPlan({
  themes: ["nisarg"], plugins: ["read-meter", "akismet", "easy-bookmark"],
  muPlugins: [], activeTheme: "blocksy", referencedPlugins: ["read-meter", "easy-bookmark"],
});
const inventoryPhp = style.buildInventoryPhp(invPlan);
const blueprint = {
  landingPage: "/",
  features: { networking: true },
  steps: [
    { step: "login", username: "admin" },
    { step: "setSiteOptions", options: { blogname: "The Stanley Garland Citizen" } },
    { step: "runPHP", code: stylePhp },
    { step: "runPHP", code: importPhp },
    { step: "runPHP", code: inventoryPhp },
    { step: "runPHP", code: `<?php require '/wordpress/wp-load.php';
      file_put_contents(WP_CONTENT_DIR . '/inventory-debug.json', json_encode([
        'status' => get_option('stanpress_inventory_status'),
        'themes' => array_keys(wp_get_themes()),
        'plugins' => array_keys(get_plugins()),
        'active' => get_option('active_plugins')]));` },
    { step: "runPHP", code: `<?php require '/wordpress/wp-load.php';
      echo json_encode(['theme' => get_stylesheet(),
        'pages' => count(get_posts(['post_type'=>'page','posts_per_page'=>-1,
          'meta_key'=>'_stanpress_path'])),
        'menu' => wp_get_nav_menu_object('Primary (reconstructed)')
          ? count(wp_get_nav_menu_items(wp_get_nav_menu_object('Primary (reconstructed)')->term_id)) : 0,
        'inventory' => get_option('stanpress_inventory_status')]);` },
  ],
};
// Host-download hub zips for the inventory subset (mirrors adapter).
mkdirSync(join(siteTree, "wp-content/uploads/stanpress-hub"), { recursive: true });
for (const [kind, slug] of [["theme","nisarg"],["plugin","read-meter"],["plugin","akismet"],["plugin","easy-bookmark"]]) {
  const res = await fetch(`https://downloads.wordpress.org/${kind}/${slug}.zip`);
  console.log("hub zip", slug, res.status);
  if (res.ok) writeFileSync(join(siteTree, `wp-content/uploads/stanpress-hub/${slug}.zip`),
    Buffer.from(await res.arrayBuffer()));
}
const blueprintPath = join(tmp, "blueprint.json");
writeFileSync(blueprintPath, JSON.stringify(blueprint));

const cliBin = join(root, "qa/tools/node_modules/.bin/wp-playground-cli");
const server = spawn(cliBin, ["server", `--port=${port}`, "--php=8.5", "--wp=7.2",
  `--mount-before-install=${siteTree}:/wordpress`,
  "--wordpress-install-mode=install-from-existing-files-if-needed",
  "--login", "--define-bool", "STANPRESS_AUTO_ADMIN", "true",
  `--blueprint=${blueprintPath}`, "--workers=2"],
  { detached: true, cwd: root, env: { ...process.env, TMPDIR: join(root, "qa/tools/tmp") } });
let log = "";
server.stdout.on("data", (d) => { log += d; process.stdout.write(d); });
server.stderr.on("data", (d) => { log += d; });

const results = [];
const check = (name, ok, detail) => {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name} — ${detail}`);
};
try {
  const deadline = Date.now() + 240_000;
  while (!log.includes("READY") && Date.now() < deadline) {
    if (server.exitCode !== null) throw new Error(`server exited ${server.exitCode}\n${log.slice(-3000)}`);
    await new Promise((r) => setTimeout(r, 1000));
  }
  const { chromium } = await import(
    pathToFileURL(join(root, "qa/tools/node_modules/playwright-core/index.mjs")).href);
  const browser = await chromium.launch();

  // Original static homepage (ground truth) — serve via file URL with
  // root-relative assets broken is unfair; instead screenshot WP
  // frontend and assert styled markers + computed styles.
  for (const [label, viewport] of [["desktop", { width: 1440, height: 900 }],
                                   ["phone", { width: 390, height: 844 }]]) {
    const page = await browser.newPage({ viewport });
    await page.goto(`${base}/`, { waitUntil: "domcontentloaded", timeout: 120_000 });
    await page.waitForTimeout(5000);
    const probe = await page.evaluate(() => {
      const header = document.querySelector("header.ct-header, .ct-header");
      const cs = header ? getComputedStyle(header) : null;
      return {
        title: document.title,
        bodyClass: document.body.className,
        header: !!header,
        headerBg: cs?.backgroundColor, headerColor: cs?.color,
        darkAttr: document.documentElement.getAttribute("data-wp-dark-mode-active"),
        stylesheets: [...document.querySelectorAll('link[rel="stylesheet"]')]
          .map((l) => l.getAttribute("href")).filter((h) => h?.includes("stanpress-reconstructed")),
        h1: document.querySelector("h1")?.textContent?.trim().slice(0, 80),
        textLen: document.body.innerText.length,
      };
    });
    console.log(label, JSON.stringify(probe, null, 1));
    check(`${label}-header-present`, probe.header, `ct-header in preview`);
    check(`${label}-body-classes`, /wp-theme-blocksy/.test(probe.bodyClass), probe.bodyClass);
    check(`${label}-assets-enqueued`, probe.stylesheets.length >= 5,
      `${probe.stylesheets.length} reconstructed stylesheets`);
    check(`${label}-dark-mode-attr`, probe.darkAttr === "true", String(probe.darkAttr));
    check(`${label}-header-dark`, probe.headerBg !== "rgb(255, 255, 255)",
      `header bg ${probe.headerBg}`);
    await page.screenshot({ path: join(root, `qa/site-style-frontend-${label}.png`) });
    await page.close();
  }

  // Gutenberg editor for homepage: canvas must carry site CSS.
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(`${base}/wp-admin/edit.php?post_type=page`,
    { waitUntil: "domcontentloaded", timeout: 120_000 });
  await page.waitForTimeout(3000);
  const editHref = await page.evaluate(() => {
    const links = [...document.querySelectorAll("a.row-title, td.title a")];
    return links[0]?.getAttribute("href") ?? null;
  });
  check("pages-list", !!editHref, `first page edit link ${editHref}`);
  if (editHref) {
    await page.goto(new URL(editHref, base).href,
      { waitUntil: "domcontentloaded", timeout: 120_000 });
    await page.waitForTimeout(9000);
    await page.keyboard.press("Escape").catch(() => {});
    const canvas = await page.evaluate(() => {
      const f = document.querySelector('iframe[name="editor-canvas"]');
      const doc = f?.contentDocument;
      return {
        iframe: !!f,
        bodyClass: doc?.body?.className ?? "",
        styles: doc ? [...doc.querySelectorAll('link[rel="stylesheet"]')]
          .filter((l) => (l.getAttribute("href") ?? "").includes("stanpress-reconstructed")).length : 0,
        text: doc?.body?.innerText?.slice(0, 120) ?? "",
      };
    });
    console.log("editor canvas", JSON.stringify(canvas));
    check("editor-canvas-styles", canvas.styles >= 3, `${canvas.styles} site stylesheets in canvas`);
    check("editor-canvas-body-class", /wp-theme-blocksy/.test(canvas.bodyClass), canvas.bodyClass);
    await page.screenshot({ path: join(root, "qa/site-style-editor-desktop.png") });
  }
  const dbg = JSON.parse(readFileSync(join(siteTree, "wp-content/inventory-debug.json"), "utf8"));
  console.log("inventory debug", JSON.stringify(dbg, null, 1));
  const st = Object.fromEntries((dbg.status ?? []).map((i) => [i.slug, i.status]));
  check("inventory-nisarg-installed", dbg.themes.includes("nisarg"), dbg.themes.join(","));
  check("inventory-read-meter-active", st["read-meter"] === "installed-active", st["read-meter"]);
  check("inventory-akismet-inactive", st["akismet"] === "installed-inactive", st["akismet"]);
  check("inventory-easy-bookmark-installed", ["installed-active","installed-inactive","hub-unavailable"].includes(st["easy-bookmark"]), st["easy-bookmark"]);
  await browser.close();
} finally {
  writeFileSync(join(root, "qa/evidence/site-style-results.json"),
    JSON.stringify({ profile: profile.summary, results }, null, 2));
  try { process.kill(-server.pid, "SIGTERM"); } catch { /* already down */ }
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);

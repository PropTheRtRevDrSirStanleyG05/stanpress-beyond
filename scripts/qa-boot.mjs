#!/usr/bin/env node
// QA boot: LIVE WordPress Playground (Node CLI runtime) serving the patched
// StanPress Beyond core tree, with evidence checks. GPL-2.0-or-later.
//
// Route proven here (round 2): @wp-playground/cli `server` with
//   --mount-before-install <patched-tree>:/wordpress
//   --wordpress-install-mode=install-from-existing-files-if-needed
// so the installer itself runs the patched core (native patchset, NOT a
// plugin) on SQLite. This is the Node equivalent of the self-hosted
// bundle / blueprint-unzip routes the Tauri app will use.
//
// Usage:
//   node scripts/qa-boot.mjs [--fresh] [--hub] [--serve-only] [--port N]
//     --fresh       recopy wordpress/build/wordpress -> qa/site/wordpress
//     --hub         add a hub installPlugin blueprint step (real
//                   wordpress.org plugin, step shape identical to
//                   src/lib/hub.ts hubInstallBlueprintStep)
//     --serve-only  boot and stay up (for screenshots); Ctrl-C to stop
//
// Prereqs: patched tree assembled (node wordpress/scripts/assemble.mjs)
// and QA tooling installed:  cd qa/tools && npm i @wp-playground/cli@3.1.71
// Evidence lands in qa/evidence/ (results.json + saved response bodies).

import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync, createWriteStream } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const fresh = args.includes("--fresh");
const hub = args.includes("--hub");
const serveOnly = args.includes("--serve-only");
const port = Number(args[args.indexOf("--port") + 1]) || 9417;
const base = `http://127.0.0.1:${port}`;

const builtTree = join(root, "wordpress/build/wordpress");
const siteTree = join(root, "qa/site/wordpress");
const evidenceDir = join(root, "qa/evidence");
const cliBin = join(root, "qa/tools/node_modules/.bin/wp-playground-cli");

if (!existsSync(join(builtTree, "wp-includes/stanpress/class-stanpress.php"))) {
  console.error("Patched tree missing. Run: node wordpress/scripts/assemble.mjs");
  process.exit(2);
}
if (!existsSync(cliBin)) {
  console.error("QA CLI missing. Run: cd qa/tools && npm i @wp-playground/cli@3.1.71");
  process.exit(2);
}
mkdirSync(evidenceDir, { recursive: true });
mkdirSync(join(root, "qa/tools/tmp"), { recursive: true });

if (fresh || !existsSync(join(siteTree, "wp-settings.php"))) {
  console.log(`Copying patched tree -> ${siteTree}`);
  rmSync(join(root, "qa/site"), { recursive: true, force: true });
  cpSync(builtTree, siteTree, { recursive: true });
}

// --- Blueprint: same shape src/lib/playground.ts buildBlueprint() emits,
// minus the unzip step (the mount replaces it) and installSqliteIntegration
// (the CLI sets SQLite up itself unless --skip-sqlite-setup).
const steps = [
  { step: "login", username: "admin" },
  { step: "setSiteOptions", options: { blogname: "StanPress Beyond" } },
  {
    step: "runPHP",
    code:
      "<?php require '/wordpress/wp-load.php'; " +
      "update_option('permalink_structure', '/%postname%/'); " +
      "flush_rewrite_rules(true);",
  },
];

let hubItem = null;
if (hub) {
  // Real hub lookup, mirroring src/lib/hub.ts hubPluginInfo().
  const slug = "disable-comments"; // small, harmless to the editor
  const res = await fetch(
    `https://api.wordpress.org/plugins/info/1.2/?action=plugin_information&slug=${slug}`,
    { headers: { Accept: "application/json" } },
  );
  if (!res.ok) throw new Error(`WordPress.org plugin API ${res.status}`);
  const info = await res.json();
  hubItem = { slug: info.slug, name: info.name, version: info.version, downloadLink: info.download_link };
  console.log("Hub item:", hubItem);
  // Step shape identical to hubInstallBlueprintStep("plugin", item).
  steps.push({
    step: "installPlugin",
    pluginData: { resource: "url", url: hubItem.downloadLink },
    options: { activate: true },
  });
}

const blueprint = {
  landingPage: "/wp-admin/post-new.php?post_type=page",
  features: { networking: true },
  steps,
};
const blueprintPath = join(root, "qa/blueprint.json");
writeFileSync(blueprintPath, JSON.stringify(blueprint, null, 2));

// --- Boot the Playground Node server with the patched tree mounted.
const cliArgs = [
  "server",
  `--port=${port}`,
  "--php=8.5",
  "--wp=7.2",
  `--mount-before-install=${siteTree}:/wordpress`,
  "--wordpress-install-mode=install-from-existing-files-if-needed",
  "--login",
  "--define-bool", "STANPRESS_AUTO_ADMIN", "true",
  `--blueprint=${blueprintPath}`,
  "--workers=2",
];
console.log("Booting:", cliBin, cliArgs.join(" "));
const logStream = createWriteStream(join(evidenceDir, "server.log"));
const server = spawn(cliBin, cliArgs, {
  detached: true,
  cwd: root,
  env: { ...process.env, TMPDIR: join(root, "qa/tools/tmp") },
  stdio: ["ignore", "pipe", "pipe"],
});
server.stdout.pipe(logStream);
server.stderr.pipe(logStream);
server.stdout.on("data", (d) => process.stdout.write(`[playground] ${d}`));
server.stderr.on("data", (d) => process.stderr.write(`[playground] ${d}`));

const stop = () => {
  try { process.kill(-server.pid, "SIGTERM"); } catch { try { server.kill("SIGTERM"); } catch {} }
};
process.on("SIGINT", () => { stop(); process.exit(130); });

async function waitReady(timeoutMs = 240_000) {
  try {
    await fetch(`${base}/`, { redirect: "manual", signal: AbortSignal.timeout(1500) });
    throw new Error(`Port ${port} already serving before boot — stale Playground server? Kill it first.`);
  } catch (e) { if (String(e).includes("already serving")) throw e; }
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (server.exitCode !== null) throw new Error(`Playground server exited early (${server.exitCode}); see qa/evidence/server.log`);
    try {
      const r = await fetch(`${base}/`, { redirect: "manual" });
      if (r.status >= 200 && r.status < 400) return Date.now() - start;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error("Timed out waiting for Playground server");
}

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name} — ${detail}`);
}
// Minimal cookie jar: Playground --login / STANPRESS_AUTO_ADMIN set auth
// cookies via a 302 to the same URL, so redirects must carry cookies or
// they loop. REST cookie auth additionally requires the X-WP-Nonce header
// (core resets the user to 0 without it) — extracted from the editor page,
// exactly like wp-api-fetch does in the browser.
const jar = new Map();
async function get(path, saveAs, { nonce = null, useJar = true } = {}) {
  let url = `${base}${path}`;
  for (let hop = 0; hop < 8; hop++) {
    const headers = {};
    if (useJar && jar.size) headers.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
    if (nonce) headers["x-wp-nonce"] = nonce;
    const r = await fetch(url, { redirect: "manual", headers });
    if (useJar) {
      for (const c of r.headers.getSetCookie?.() ?? []) {
        const [pair] = c.split(";");
        const eq = pair.indexOf("=");
        if (eq > 0) jar.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
      }
    }
    const text = await r.text();
    if (r.status >= 300 && r.status < 400 && r.headers.get("location")) {
      url = new URL(r.headers.get("location"), url).href;
      continue;
    }
    if (saveAs) writeFileSync(join(evidenceDir, saveAs), text);
    return { status: r.status, text, url };
  }
  throw new Error(`Too many redirects for ${path}`);
}

try {
  const bootMs = await waitReady();
  check("boot", true, `Playground serving patched core at ${base} after ${bootMs}ms`);

  if (serveOnly) {
    console.log(`READY ${base} (serve-only; Ctrl-C to stop)`);
    await new Promise(() => {}); // park until killed
  }

  // Prime auth cookies, then load the editor first to harvest the REST
  // nonce (the browser/wp-api-fetch flow).
  await get("/wp-admin/");
  const editor = await get("/wp-admin/post-new.php?post_type=page", "editor.html");
  const nonce = (editor.text.match(/wpApiSettings\s*=\s*\{[^}]*"nonce":"([a-z0-9]+)"/i) ?? [])[1] ?? null;
  check("rest-nonce-harvested", !!nonce, `wpApiSettings nonce in editor HTML: ${nonce ? "yes" : "NO"}`);

  // Cookie auth WITHOUT the nonce must be refused by core REST auth
  // (no public routes). A truly anonymous request cannot be tested here:
  // STANPRESS_AUTO_ADMIN + Playground --login log every visitor in as
  // admin by design (local single-user instance only).
  const anon = await get("/?rest_route=/stanpress/v1/health", "rest-health-no-nonce.json");
  check("rest-health-no-nonce-refused", anon.status === 401 || anon.status === 403,
    `HTTP ${anon.status} ${anon.text.slice(0, 160)}`);

  // (c) stanpress/v1 REST routes (cookie + nonce, as the host app will call)
  const health = await get("/?rest_route=/stanpress/v1/health", "rest-health.json", { nonce });
  let healthJson = {};
  try { healthJson = JSON.parse(health.text); } catch {}
  check("rest-health", health.status === 200 && healthJson.rest_namespace === "stanpress/v1",
    `HTTP ${health.status} ${health.text.slice(0, 300)}`);

  const pretty = await get("/wp-json/stanpress/v1/health", "rest-health-pretty.json", { nonce });
  check("rest-health-pretty-permalink", pretty.status === 200,
    `HTTP ${pretty.status} ${pretty.text.slice(0, 200)}`);

  const index = await get("/?rest_route=/", "rest-index.json", { nonce });
  let namespaces = [];
  try { namespaces = JSON.parse(index.text).namespaces ?? []; } catch {}
  check("rest-index-namespace", namespaces.includes("stanpress/v1"),
    `namespaces include stanpress/v1: ${namespaces.includes("stanpress/v1")} (${namespaces.length} total)`);

  const pages = await get("/?rest_route=/stanpress/v1/pages", "rest-pages.json", { nonce });
  check("rest-pages", pages.status === 200, `HTTP ${pages.status} ${pages.text.slice(0, 200)}`);

  const profile = await get("/?rest_route=/stanpress/v1/site-profile", "rest-site-profile.json", { nonce });
  check("rest-site-profile", profile.status === 200, `HTTP ${profile.status} ${profile.text.slice(0, 200)}`);

  // (a) Gutenberg editor loads + (b) StanPress sidebar present (fetched above)
  const editorMarkers = ["block-editor", "wp-edit-post", "editor-post-title", "is-fullscreen-mode"]
    .filter((m) => editor.text.includes(m));
  check("gutenberg-editor", editor.status === 200 && editorMarkers.length > 0,
    `HTTP ${editor.status}, ${editor.text.length} bytes, markers: ${editorMarkers.join(", ") || "NONE"}`);
  check("stanpress-sidebar-enqueued",
    editor.text.includes("stanpress-editor-sidebar") && editor.text.includes("StanPressConfig"),
    `sidebar script handle + StanPressConfig in editor HTML: ${editor.text.includes("stanpress-editor-sidebar")}/${editor.text.includes("StanPressConfig")}`);

  const sidebarJs = await get("/wp-includes/js/stanpress/editor-sidebar.js", "editor-sidebar.served.js");
  check("stanpress-sidebar-js-served",
    sidebarJs.status === 200 && sidebarJs.text.includes("registerPlugin") && sidebarJs.text.includes("stanpress-sidebar"),
    `HTTP ${sidebarJs.status}, ${sidebarJs.text.length} bytes, registers 'stanpress-sidebar'`);

  // (d) native wp-admin StanPress screen + menu item
  const admin = await get("/wp-admin/stanpress.php", "admin-stanpress.html");
  check("wp-admin-stanpress-screen",
    admin.status === 200 && admin.text.includes("StanPress Beyond") && admin.text.includes("StanPress core"),
    `HTTP ${admin.status}, ${admin.text.length} bytes`);
  check("wp-admin-stanpress-menu", admin.text.includes("stanpress.php"),
    "admin menu links stanpress.php (patch 0002)");

  const home = await get("/", "home.html");
  check("frontend-home", home.status === 200, `HTTP ${home.status}, ${home.text.length} bytes, title: ${(home.text.match(/<title>([^<]*)<\/title>/) ?? [])[1] ?? "?"}`);

  // (e) hub install verification
  if (hubItem) {
    const plugins = await get("/?rest_route=/wp/v2/plugins", "rest-plugins.json", { nonce });
    let list = [];
    try { list = JSON.parse(plugins.text); } catch {}
    const found = Array.isArray(list) ? list.find((p) => String(p.plugin ?? "").startsWith(hubItem.slug)) : null;
    check("hub-plugin-installed-active", !!found && found.status === "active",
      found ? `${found.plugin} v${found.version} status=${found.status}` : `not in /wp/v2/plugins (HTTP ${plugins.status}): ${plugins.text.slice(0, 200)}`);
    check("hub-plugin-on-disk", existsSync(join(siteTree, "wp-content/plugins", hubItem.slug)),
      `qa/site/wordpress/wp-content/plugins/${hubItem.slug} exists: ${existsSync(join(siteTree, "wp-content/plugins", hubItem.slug))}`);
  }

  writeFileSync(join(evidenceDir, "results.json"),
    JSON.stringify({ base, hubItem, blueprint, results }, null, 2));
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed. Evidence: qa/evidence/`);
  stop();
  process.exit(failed.length ? 1 : 0);
} catch (e) {
  console.error("QA boot failed:", e);
  writeFileSync(join(evidenceDir, "results.json"),
    JSON.stringify({ base, hubItem, blueprint, results, error: String(e) }, null, 2));
  stop();
  process.exit(1);
}

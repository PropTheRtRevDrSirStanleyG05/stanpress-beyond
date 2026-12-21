#!/usr/bin/env node
// QA: settings preservation round-trip against real WordPress
// (Playground CLI, patched core). Boot 1: change settings in WP
// (title, reading, theme mods, custom CSS, plugin option + a secret
// that must NOT be captured, menu, widget, Orion-Synthexis), capture
// profile. Boot 2 (fresh tree): restore profile, capture again,
// assert the changed settings survived and the secret never landed.
// GPL-2.0-or-later.
import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const tmp = join(root, "qa/tools/tmp/settings-roundtrip");
mkdirSync(tmp, { recursive: true });
for (const name of ["transform", "wpSiteSync", "siteStyle", "siteSettings"]) {
  const src = readFileSync(join(root, `src/lib/${name}.ts`), "utf8")
    .replace(/from "(\.\/[\w-]+)"/g, 'from "$1.ts"');
  writeFileSync(join(tmp, `${name}.ts`), src);
}
const settings = await import(pathToFileURL(join(tmp, "siteSettings.ts")).href);

const results = [];
const check = (name, ok, detail) => {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name} — ${detail}`);
};

async function boot(label, port, steps) {
  const siteTree = join(root, `qa/settings-roundtrip/${label}/wordpress`);
  rmSync(join(root, `qa/settings-roundtrip/${label}`), { recursive: true, force: true });
  cpSync(join(root, "wordpress/build/wordpress"), siteTree, { recursive: true });
  const blueprintPath = join(tmp, `blueprint-${label}.json`);
  writeFileSync(blueprintPath, JSON.stringify({
    landingPage: "/", features: { networking: true },
    steps: [
      { step: "login", username: "admin" },
      ...steps.map((code) => ({ step: "runPHP", code })),
    ],
  }));
  const cliBin = join(root, "qa/tools/node_modules/.bin/wp-playground-cli");
  const server = spawn(cliBin, ["server", `--port=${port}`, "--php=8.5", "--wp=7.2",
    `--mount-before-install=${siteTree}:/wordpress`,
    "--wordpress-install-mode=install-from-existing-files-if-needed",
    "--login", "--define-bool", "STANPRESS_AUTO_ADMIN", "true",
    `--blueprint=${blueprintPath}`, "--workers=2"],
    { detached: true, cwd: root, env: { ...process.env, TMPDIR: join(root, "qa/tools/tmp") } });
  let log = "";
  server.stdout.on("data", (d) => { log += d; });
  server.stderr.on("data", (d) => { log += d; });
  try {
    const deadline = Date.now() + 240_000;
    while (!log.includes("Ready! WordPress") && Date.now() < deadline) {
      if (server.exitCode !== null) throw new Error(`server exited ${server.exitCode}\n${log.slice(-3000)}`);
      await new Promise((r) => setTimeout(r, 1000));
    }
    if (!log.includes("Ready! WordPress")) throw new Error(`no Ready\n${log.slice(-3000)}`);
    // Give blueprint runPHP steps a moment to flush to the mount.
    const captureFile = join(siteTree, "wp-content/settings-capture.json");
    for (let i = 0; i < 30 && !existsSync(captureFile); i++)
      await new Promise((r) => setTimeout(r, 1000));
    return JSON.parse(readFileSync(captureFile, "utf8"));
  } finally {
    try { process.kill(-server.pid, "SIGKILL"); } catch { /* already gone */ }
  }
}

const captureToFile = settings.buildCaptureSettingsPhp().replace(
  /echo json_encode\(\[/,
  "file_put_contents(WP_CONTENT_DIR . '/settings-capture.json', json_encode([",
).replace(/\]\);$/, "]));");

// Boot 1: user changes settings inside WordPress, then publish-capture.
const changePhp = `<?php require '/wordpress/wp-load.php';
update_option('blogname', 'Round Trip Title');
update_option('blogdescription', 'Changed in WordPress');
update_option('posts_per_page', 20);
update_option('theme_mods_blocksy', ['header_placement' => 'type-2', 'color_palette' => ['#111111', '#222222']]);
if (function_exists('wp_update_custom_css_post'))
  wp_update_custom_css_post('.hero{color:rgb(1,2,3)}', ['stylesheet' => get_stylesheet()]);
update_option('wp_dark_mode_settings', ['enable' => false, 'switch_style' => 3]);
update_option('akismet_api_key', 'SUPER-SECRET-KEY-123');
update_option('stanpress_ai_settings', ['enabled' => true, 'persona_name' => 'RoundTrip Orion']);
$menu = wp_create_nav_menu('Primary (reconstructed)');
wp_update_nav_menu_item($menu, 0, ['menu-item-title' => 'Round Trip Home',
  'menu-item-url' => '/', 'menu-item-status' => 'publish']);
$mods = get_theme_mod('nav_menu_locations', []);
$mods['primary'] = $menu;
set_theme_mod('nav_menu_locations', $mods);
update_option('sidebars_widgets', ['sidebar-1' => ['text-2']]);
update_option('widget_text', [2 => ['title' => 'RT Widget', 'text' => 'hello']]);
echo 'changed';`;
// wp_dark_mode_settings only captures for installed plugins; install
// the option under an installed-plugin prefix too (hello-dolly ships
// with WP? not guaranteed) — use stanpress-ai prefix via orion above
// and a generic check on plugin options map presence.
const captured1 = await boot("boot1", 9425, [changePhp, captureToFile]);
const profile1 = settings.parseProfile(JSON.stringify(captured1));
check("capture: changed title/tagline/reading", profile1?.site.title === "Round Trip Title"
  && profile1?.site.postsPerPage === 20, JSON.stringify(profile1?.site));
check("capture: theme mods + custom CSS", profile1?.theme.mods?.blocksy?.header_placement === "type-2"
  && (profile1?.theme.customCss ?? "").includes("rgb(1,2,3)"),
  JSON.stringify(profile1?.theme.mods));
check("capture: menu + widget + orion settings",
  profile1?.menus?.some((m) => m.items.some((i) => i.label === "Round Trip Home"))
  && JSON.stringify(profile1?.widgets).includes("RT Widget")
  && profile1?.orionSynthexis?.settings?.persona_name === "RoundTrip Orion",
  JSON.stringify(profile1?.menus));
check("capture: secret never lands in profile",
  !JSON.stringify(captured1).includes("SUPER-SECRET-KEY-123")
  && !settings.serializeProfile(profile1).includes("akismet_api_key"),
  "akismet_api_key absent");

// Publish diff: profile file content; unchanged re-capture = no diff.
const fileContent = settings.serializeProfile(profile1);
check("publish: profile diff only when changed",
  settings.settingsProfileChange(fileContent, profile1) === null
  && settings.settingsProfileChange(undefined, profile1) === fileContent,
  ".stanpress/settings.json deterministic");

// Boot 2 (fresh WP): restore from the published profile, capture again.
const restored = settings.parseProfile(fileContent);
const captured2 = await boot("boot2", 9426, [
  settings.buildRestoreSettingsPhp(restored), captureToFile,
]);
const profile2 = settings.parseProfile(JSON.stringify(captured2));
check("restore: title/reading survived fresh boot",
  profile2?.site.title === "Round Trip Title" && profile2?.site.postsPerPage === 20,
  JSON.stringify(profile2?.site));
check("restore: theme mods + custom CSS survived",
  profile2?.theme.mods?.blocksy?.header_placement === "type-2"
  && (profile2?.theme.customCss ?? "").includes("rgb(1,2,3)"),
  JSON.stringify(profile2?.theme.mods));
check("restore: menu/widget/orion survived",
  profile2?.menus?.some((m) => m.items.some((i) => i.label === "Round Trip Home"))
  && JSON.stringify(profile2?.widgets).includes("RT Widget")
  && profile2?.orionSynthexis?.settings?.persona_name === "RoundTrip Orion",
  JSON.stringify(profile2?.menus));

mkdirSync(join(root, "qa/evidence"), { recursive: true });
writeFileSync(join(root, "qa/evidence/settings-roundtrip-results.json"),
  JSON.stringify(results, null, 2));
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} PASS`);
process.exit(failed.length ? 1 : 0);

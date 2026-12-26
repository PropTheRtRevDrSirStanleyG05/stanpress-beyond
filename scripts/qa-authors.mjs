#!/usr/bin/env node
// QA: author profile importing + pfps + password-less profile
// selection, live against patched WordPress (Playground CLI 3.1.72).
//
// Generic multi-author fixture (qa/fixtures/multi-author): detect ->
// restore WP users -> import pages with authors -> capture settings
// profile -> browser: Users screen (author list + switcher cards
// with pfps), one-tap switch to Jane, new post as Jane, switch back
// to administrator; phone + desktop screenshots. Boot 2 (fresh
// tree): restore the published settings profile, capture again,
// authors must round-trip identical. The stanbeyond export, when
// present locally, is read-only detection evidence only — nothing
// is written to it.
//
// Prereqs: node wordpress/scripts/assemble.mjs;
//   cd qa/tools && npm i @wp-playground/cli@3.1.72 playwright-core
// GPL-2.0-or-later.
import { spawn } from "node:child_process";
import {
  cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync,
  statSync, writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const tmp = join(root, "qa/tools/tmp/authors");
mkdirSync(tmp, { recursive: true });
for (const name of ["transform", "wpSiteSync", "siteStyle", "authorProfiles", "siteSettings"]) {
  const src = readFileSync(join(root, `src/lib/${name}.ts`), "utf8")
    .replace(/from "(\.\/[\w-]+)"/g, 'from "$1.ts"');
  writeFileSync(join(tmp, `${name}.ts`), src);
}
const { JSDOM } = await import(pathToFileURL(join(root, "node_modules/jsdom/lib/api.js")).href);
globalThis.DOMParser = new JSDOM("").window.DOMParser;
const authorsLib = await import(pathToFileURL(join(tmp, "authorProfiles.ts")).href);
const settings = await import(pathToFileURL(join(tmp, "siteSettings.ts")).href);
const sync = await import(pathToFileURL(join(tmp, "wpSiteSync.ts")).href);

const results = [];
const check = (name, ok, detail) => {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name} — ${detail}`);
};

function loadFiles(dir, base = dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...loadFiles(full, base));
    else {
      const rel = full.slice(base.length + 1).split("\\").join("/");
      if (/\.(png|jpe?g|gif|webp)$/i.test(name))
        out.push({ path: rel, content: "", base64: readFileSync(full).toString("base64") });
      else out.push({ path: rel, content: readFileSync(full, "utf8") });
    }
  }
  return out;
}

const fixtureFiles = loadFiles(join(root, "qa/fixtures/multi-author"));
const detection = authorsLib.detectAuthors(fixtureFiles);
check("fixture detection: 3 authors with pfps classified",
  detection.authors.length === 3
    && detection.authors.find((a) => a.slug === "jane-doe")?.avatar?.source === "local"
    && detection.authors.find((a) => a.slug === "marco-ruiz")?.avatar?.source === "gravatar"
    && !detection.authors.find((a) => a.slug === "noor-haddad")?.avatar,
  authorsLib.summarizeAuthors(detection.authors));

// stanbeyond read-only fixture (presence classification only).
const stanbeyondRoot = join(process.env.HOME ?? "",
  "workspace/stanbeyond-website-remaster/original/public");
let stanbeyond = null;
if (existsSync(join(stanbeyondRoot, "author"))) {
  const files = [];
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      const full = join(d, name);
      if (statSync(full).isDirectory()) {
        if (!full.includes("wp-content")) walk(full);
      } else if (/\.html?$/.test(name)) {
        files.push({
          path: `public/${full.slice(stanbeyondRoot.length + 1)}`,
          content: readFileSync(full, "utf8"),
        });
      }
    }
  };
  walk(stanbeyondRoot);
  const d = authorsLib.detectAuthors(files);
  stanbeyond = d.authors.map((a) => ({
    slug: a.slug, displayName: a.displayName, role: a.role,
    avatarSource: a.avatar?.source ?? null, sources: a.sources,
    assignedPages: a.postPaths.length,
  }));
  check("stanbeyond (read-only): stanleyg + trentenh detected",
    stanbeyond.length === 2
      && stanbeyond[0].slug === "stanleyg" && stanbeyond[1].slug === "trentenh",
    JSON.stringify(stanbeyond));
} else {
  check("stanbeyond (read-only): fixture present", false,
    "couldn't-check: local stanbeyond export copy not found");
}

async function boot(label, port, steps, { serve = false } = {}) {
  const siteTree = join(root, `qa/authors/${label}/wordpress`);
  rmSync(join(root, `qa/authors/${label}`), { recursive: true, force: true });
  cpSync(join(root, "wordpress/build/wordpress"), siteTree, { recursive: true });
  // Host simulation: local pfp bytes written into WP uploads.
  const avatarDir = join(siteTree, "wp-content/uploads/stanpress-avatars");
  mkdirSync(avatarDir, { recursive: true });
  cpSync(join(root, "qa/fixtures/multi-author/public/wp-content/uploads/avatars/jane-doe.png"),
    join(avatarDir, "jane-doe.png"));
  const blueprintPath = join(tmp, `blueprint-${label}.json`);
  writeFileSync(blueprintPath, JSON.stringify({
    landingPage: "/wp-admin/users.php", features: { networking: true },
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
  const deadline = Date.now() + 240_000;
  while (!log.includes("Ready! WordPress") && Date.now() < deadline) {
    if (server.exitCode !== null)
      throw new Error(`server exited ${server.exitCode}\n${log.slice(-3000)}`);
    await new Promise((r) => setTimeout(r, 1000));
  }
  if (!log.includes("Ready! WordPress"))
    throw new Error(`no Ready\n${log.slice(-3000)}`);
  const captureFile = join(siteTree, "wp-content/authors-capture.json");
  for (let i = 0; i < 30 && !existsSync(captureFile); i++)
    await new Promise((r) => setTimeout(r, 1000));
  const capture = existsSync(captureFile)
    ? JSON.parse(readFileSync(captureFile, "utf8")) : null;
  if (!serve) {
    try { process.kill(-server.pid, "SIGKILL"); } catch { /* gone */ }
    return { capture, siteTree };
  }
  return { capture, siteTree, server, base: `http://127.0.0.1:${port}` };
}

const captureToFile = settings.buildCaptureSettingsPhp().replace(
  /echo json_encode\(\[/,
  "file_put_contents(WP_CONTENT_DIR . '/authors-capture.json', json_encode([",
).replace(/\]\);$/, "]));");

const inferred = settings.inferSettingsFromExport(fixtureFiles);
const pages = sync.buildPageImports(fixtureFiles);

// Boot 1: restore authors, import pages, capture. Served for browser QA.
const boot1 = await boot("boot1", 9431, [
  authorsLib.buildRestoreAuthorsPhp(inferred.authors, { source: "inferred" }),
  sync.buildImportPhp(pages, "Multi Author Fixture"),
  // Re-assign after import too (restore ran before pages existed),
  // then settings restore exactly as the app boot does, so the
  // publish capture is the real first-publish profile.
  authorsLib.buildRestoreAuthorsPhp(inferred.authors, { source: "inferred" }),
  settings.buildRestoreSettingsPhp(inferred),
  captureToFile,
], { serve: true });

const profile1 = settings.parseProfile(JSON.stringify(boot1.capture));
check("capture: 3 authors, bootstrap admin excluded",
  profile1?.authors.length === 3
    && !profile1.authors.some((a) => a.slug === "admin"),
  JSON.stringify(profile1?.authors.map((a) => `${a.slug}:${a.role}`)));
check("capture: pfp URLs byte-identical, local path kept",
  profile1?.authors.find((a) => a.slug === "marco-ruiz")?.avatar?.url
    === "https://secure.gravatar.com/avatar/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa?s=96&d=mm&r=g"
    && profile1?.authors.find((a) => a.slug === "jane-doe")?.avatar?.path
      === "public/wp-content/uploads/avatars/jane-doe.png",
  JSON.stringify(profile1?.authors.map((a) => a.avatar)));
check("capture: no passwords/private emails; public email kept",
  !JSON.stringify(boot1.capture).includes("stanpress.local")
    && !/password|user_pass/i.test(JSON.stringify(profile1?.authors))
    && profile1?.authors.find((a) => a.slug === "marco-ruiz")?.publicEmail
      === "marco.public@example.com",
  "placeholder/private emails absent from profile");
check("capture: page assignment round-trips in postPaths",
  profile1?.authors.find((a) => a.slug === "jane-doe")?.postPaths
    .includes("public/2026/01/jane-post/index.html")
    && profile1?.authors.find((a) => a.slug === "marco-ruiz")?.postPaths
      .includes("public/2026/01/marco-post/index.html"),
  JSON.stringify(profile1?.authors.map((a) => [a.slug, a.postPaths.length])));

// Browser QA: author list + switcher (desktop + phone), switch to
// Jane, post as Jane, switch back to administrator.
process.env.PLAYWRIGHT_BROWSERS_PATH ??= join(root, "qa/tools/browsers");
const { chromium } = await import(
  pathToFileURL(join(root, "qa/tools/node_modules/playwright-core/index.mjs")).href);
mkdirSync(join(root, "qa/authors"), { recursive: true });
let browser;
try {
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(`${boot1.base}/wp-admin/users.php`,
    { waitUntil: "domcontentloaded", timeout: 120_000 });
  await page.waitForTimeout(2500);
  const usersText = await page.locator("body").innerText();
  check("browser: Users screen lists authors + local switcher with pfps",
    usersText.includes("Jane Doe") && usersText.includes("Marco Ruiz")
      && usersText.includes("Noor Haddad")
      && usersText.includes("local Playground only, no password")
      && await page.locator(".stanpress-profile-card .avatar").count() >= 4,
    `cards=${await page.locator(".stanpress-profile-card").count()}`);
  await page.screenshot({ path: join(root, "qa/authors/users-desktop.png"), fullPage: true });

  // One-tap switch to Jane (author): lands in the post editor.
  await page.locator(".stanpress-profile-card", { hasText: "Jane Doe" }).click();
  await page.waitForTimeout(6000);
  await page.keyboard.press("Escape").catch(() => {});
  await page.waitForTimeout(1000);
  const asJane = await page.locator(
    "#wp-admin-bar-stanpress-profile-switcher > a").innerText().catch(() => "");
  check("browser: switched to Jane, new post editor as Jane",
    page.url().includes("post-new.php") && asJane.includes("Jane Doe"),
    `${page.url()} adminbar=${asJane.trim()}`);
  await page.screenshot({ path: join(root, "qa/authors/post-as-jane-desktop.png") });

  // Switch back to administrator via the admin-bar switcher.
  await page.locator("#wp-admin-bar-stanpress-profile-switcher > a").hover();
  await page.waitForTimeout(800);
  await page.screenshot({ path: join(root, "qa/authors/switcher-desktop.png") });
  const adminLink = page.locator(
    "#wp-admin-bar-stanpress-profile-switcher .ab-submenu a",
    { hasText: "administrator" }).first();
  await adminLink.click();
  await page.waitForTimeout(3000);
  await page.goto(`${boot1.base}/wp-admin/users.php`,
    { waitUntil: "domcontentloaded", timeout: 120_000 });
  await page.waitForTimeout(2000);
  const backBar = await page.locator(
    "#wp-admin-bar-stanpress-profile-switcher > a").innerText().catch(() => "");
  check("browser: switched back to administrator",
    !backBar.includes("Jane Doe") && page.url().includes("users.php"),
    `${page.url()} adminbar=${backBar.trim()}`);

  // Phone: Users + switcher cards.
  const phone = await browser.newPage({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
  });
  await phone.goto(`${boot1.base}/wp-admin/users.php`,
    { waitUntil: "domcontentloaded", timeout: 120_000 });
  await phone.waitForTimeout(2500);
  const phoneText = await phone.locator("body").innerText();
  check("browser (phone): author list + switcher visible",
    phoneText.includes("Jane Doe")
      && phoneText.includes("local Playground only"),
    "390x844 users.php");
  await phone.screenshot({ path: join(root, "qa/authors/users-phone.png"), fullPage: true });
  await phone.locator(".stanpress-profile-card", { hasText: "Marco Ruiz" }).click();
  await phone.waitForTimeout(6000);
  await phone.keyboard.press("Escape").catch(() => {});
  const marcoBar = await phone.locator(
    "#wp-admin-bar-stanpress-profile-switcher > a").innerText().catch(() => "");
  check("browser (phone): switched to Marco, post editor as Marco",
    phone.url().includes("post-new.php") && marcoBar.includes("Marco Ruiz"),
    `${phone.url()} adminbar=${marcoBar.trim()}`);
  await phone.screenshot({ path: join(root, "qa/authors/post-as-marco-phone.png") });
} finally {
  await browser?.close().catch(() => {});
  try { process.kill(-boot1.server.pid, "SIGKILL"); } catch { /* gone */ }
}

// Boot 2 (fresh tree): restore published profile, capture again.
const published = settings.mergeProfiles(inferred, profile1);
const boot2 = await boot("boot2", 9432, [
  settings.buildRestoreSettingsPhp(published),
  sync.buildImportPhp(pages, "Multi Author Fixture"),
  settings.buildRestoreSettingsPhp(published),
  captureToFile,
]);
const profile2 = settings.parseProfile(JSON.stringify(boot2.capture));
const authorsJson = (p) => JSON.stringify(p?.authors ?? []);
check("round-trip: authors identical after fresh-boot restore",
  authorsJson(profile2) === authorsJson(published),
  `boot2=${profile2?.authors.map((a) => a.slug).join(",")}`);
const republished = settings.mergeProfiles(inferred, profile2);
const publishedJson = settings.serializeProfile(published);
const republishedJson = settings.serializeProfile(republished);
const diffLines = publishedJson.split("\n")
  .filter((line, i) => line !== republishedJson.split("\n")[i]).slice(0, 6);
check("round-trip: unedited publish diff clean",
  settings.settingsProfileChange(publishedJson, republished) === null,
  diffLines.length ? `differs: ${diffLines.join(" | ")}`
    : ".stanpress/settings.json deterministic");

mkdirSync(join(root, "qa/evidence"), { recursive: true });
writeFileSync(join(root, "qa/evidence/authors-results.json"),
  JSON.stringify({ results, stanbeyond }, null, 2));
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} PASS`);
console.log("Screenshots: qa/authors/users-desktop.png qa/authors/switcher-desktop.png "
  + "qa/authors/post-as-jane-desktop.png qa/authors/users-phone.png "
  + "qa/authors/post-as-marco-phone.png");
process.exit(failed.length ? 1 : 0);

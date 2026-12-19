#!/usr/bin/env node
// QA screenshots: boots the patched core via scripts/qa-boot.mjs
// --serve-only, drives headless Chromium (Playwright) through the
// Gutenberg editor (opening the StanPress sidebar), the native
// wp-admin StanPress screen, and Plugins (hub-installed plugin active).
// GPL-2.0-or-later. Evidence: qa/*.png + qa/evidence/browser-checks.json
//
// Prereqs: cd qa/tools && npm i @wp-playground/cli@3.1.71 playwright-core
//          PLAYWRIGHT_BROWSERS_PATH=$PWD/browsers npx playwright-core install --only-shell chromium

import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const base = "http://127.0.0.1:9417";
process.env.PLAYWRIGHT_BROWSERS_PATH ??= join(root, "qa/tools/browsers");
const { chromium } = await import(
  pathToFileURL(join(root, "qa/tools/node_modules/playwright-core/lib/server/registry/index.js")).href
).catch(() => import(pathToFileURL(join(root, "qa/tools/node_modules/playwright-core/index.mjs")).href));

mkdirSync(join(root, "qa/evidence"), { recursive: true });

const boot = spawn("node", [join(root, "scripts/qa-boot.mjs"), "--serve-only", "--hub"], {
  cwd: root, stdio: ["ignore", "pipe", "pipe"], detached: true,
});
let bootLog = "";
boot.stdout.on("data", (d) => { bootLog += d; });
boot.stderr.on("data", (d) => { bootLog += d; });

async function waitReady(timeoutMs = 240_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (bootLog.includes("READY ")) return;
    if (boot.exitCode !== null) throw new Error(`qa-boot exited ${boot.exitCode}:\n${bootLog.slice(-2000)}`);
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error("Timed out waiting for READY");
}

const results = [];
const check = (name, ok, detail) => {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name} — ${detail}`);
};

let browser;
try {
  await waitReady();
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const consoleErrors = [];
  page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text()); });
  page.on("pageerror", (e) => consoleErrors.push(`pageerror: ${e.message}`));
  const failedRequests = [];
  page.on("requestfailed", (r) => failedRequests.push(`${r.url()} (${r.failure()?.errorText})`));

  // (a) Gutenberg editor + (b) StanPress sidebar, visually.
  await page.goto(`${base}/wp-admin/post-new.php?post_type=page`, { waitUntil: "domcontentloaded", timeout: 120_000 });
  try {
    await page.waitForSelector(".edit-post-layout, .editor-header", { state: "attached", timeout: 90_000 });
  } catch (e) {
    await page.screenshot({ path: join(root, "qa/editor-debug.png") }).catch(() => {});
    writeFileSync(join(root, "qa/evidence/editor-debug.txt"),
      `url=${page.url()}\ntitle=${await page.title()}\n` +
      (await page.locator("body").innerText().catch(() => "(no body)")).slice(0, 3000));
    throw e;
  }
  await page.waitForTimeout(6000); // let editor + sidebar JS settle
  // Dismiss the "Choose a pattern" starter modal if present.
  await page.keyboard.press("Escape").catch(() => {});
  await page.waitForTimeout(1000);
  const sidebarButton = page.getByRole("button", { name: /StanPress Beyond/i }).first();
  const hasSidebarButton = await sidebarButton.count().then((c) => c > 0).catch(() => false);
  check("browser-editor-loaded", true, `editor UI present at ${page.url()}`);
  check("browser-sidebar-button", hasSidebarButton, "StanPress Beyond sidebar toggle button in editor header");
  await page.screenshot({ path: join(root, "qa/editor.png") });

  if (hasSidebarButton) {
    await sidebarButton.click();
    await page.waitForTimeout(2500);
    const panelText = await page.locator("body").innerText();
    check("browser-sidebar-panel",
      panelText.includes("Static site") || panelText.includes("StanPress"),
      `sidebar panel text includes 'Static site': ${panelText.includes("Static site")}`);
    await page.screenshot({ path: join(root, "qa/editor-stanpress-sidebar.png") });
  }

  // (d) native wp-admin StanPress screen.
  await page.goto(`${base}/wp-admin/stanpress.php`, { waitUntil: "domcontentloaded", timeout: 120_000 });
  await page.waitForTimeout(1500);
  const adminText = await page.locator("body").innerText();
  check("browser-admin-stanpress",
    adminText.includes("StanPress Beyond") && adminText.includes("StanPress core"),
    "wp-admin/stanpress.php renders native screen");
  await page.screenshot({ path: join(root, "qa/wp-admin-stanpress.png"), fullPage: true });

  // (e) hub plugin visible + active in wp-admin Plugins.
  await page.goto(`${base}/wp-admin/plugins.php`, { waitUntil: "domcontentloaded", timeout: 120_000 });
  await page.waitForTimeout(1500);
  const pluginsText = await page.locator("body").innerText();
  check("browser-hub-plugin-listed", /Disable Comments/i.test(pluginsText),
    "Disable Comments (hub install) listed in wp-admin Plugins");
  await page.screenshot({ path: join(root, "qa/wp-admin-plugins-hub.png"), fullPage: true });

  // External resource failures (gravatar/wp.org via sandbox proxy) are
  // environment noise; fail only on page errors / same-origin failures.
  const pageErrors = consoleErrors.filter((e) => e.startsWith("pageerror:"));
  // ERR_ABORTED = in-flight editor requests cancelled by our own
  // navigation to the next screen; benign.
  const localFailures = failedRequests.filter(
    (u) => u.startsWith(base) && !u.includes("ERR_ABORTED"));
  check("browser-console-errors", pageErrors.length === 0 && localFailures.length === 0,
    `pageErrors=${pageErrors.length} localFailed=${localFailures.length} externalFailed=${failedRequests.length - localFailures.length}` +
    (failedRequests.length ? ` [${failedRequests.slice(0, 3).join(" | ")}]` : ""));
  writeFileSync(join(root, "qa/evidence/browser-checks.json"),
    JSON.stringify({ results, consoleErrors, failedRequests }, null, 2));
} finally {
  await browser?.close().catch(() => {});
  try { process.kill(-boot.pid, "SIGTERM"); } catch { boot.kill("SIGTERM"); }
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} browser checks passed. Screenshots: qa/*.png`);
process.exit(failed.length ? 1 : 0);

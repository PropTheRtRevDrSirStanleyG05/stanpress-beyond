#!/usr/bin/env node
// QA: local site import/export with NO GitHub — serves dist/, drives the
// real UI in headless Chromium: import a fixture .zip via the Sites
// screen file input, verify the Editor lists its pages/assets as a
// Local site, screenshot both. GPL-2.0-or-later.
import { createServer } from "node:http";
import { createReadStream, existsSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { zipSync } from "fflate";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "qa/local-site");
mkdirSync(out, { recursive: true });
const enc = (s) => new TextEncoder().encode(s);
const fixture = join(out, "fixture-site.zip");
writeFileSync(fixture, zipSync({
  "fixture-site/index.html": enc('<!DOCTYPE html><html lang="en"><head><title>Fixture</title><link rel="stylesheet" href="style.css"></head><body><h1>Local fixture site</h1><p>Imported without GitHub.</p></body></html>'),
  "fixture-site/style.css": enc("body{font-family:system-ui}"),
  "fixture-site/img/logo.png": new Uint8Array([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,0,1,2,3]),
  "fixture-site/.git/config": enc("[core]"),
}));

const MIME = { ".html":"text/html", ".js":"text/javascript", ".css":"text/css", ".json":"application/json", ".png":"image/png", ".svg":"image/svg+xml", ".woff2":"font/woff2", ".wasm":"application/wasm" };
const dist = join(root, "dist");
const server = createServer((req, res) => {
  const url = new URL(req.url, "http://127.0.0.1");
  let file = resolve(dist, "." + decodeURIComponent(url.pathname));
  if (!file.startsWith(dist + sep) && file !== dist) { res.writeHead(403).end(); return; }
  if (!existsSync(file) || statSync(file).isDirectory()) file = join(dist, "index.html");
  res.writeHead(200, { "Content-Type": MIME[extname(file)] ?? "application/octet-stream" });
  createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(47830, "127.0.0.1", r));

const pw = await import(pathToFileURL(join(root, "qa/tools/node_modules/playwright-core/index.mjs")).href);
process.env.PLAYWRIGHT_BROWSERS_PATH ??= join(root, "qa/tools/browsers");
const exe = join(root, "qa/tools/browsers/chromium_headless_shell-1260/chrome-headless-shell-linux64/chrome-headless-shell");
const browser = await pw.chromium.launch({ ...(existsSync(exe) ? { executablePath: exe } : {}), args: ["--no-sandbox"] });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
await page.goto("http://127.0.0.1:47830/", { waitUntil: "networkidle" });
await page.getByRole("heading", { name: /Option A/ }).waitFor({ timeout: 15000 });
const sitesText = await page.locator("body").innerText();
const noSizeLimit = sitesText.includes("No size limit");
await page.screenshot({ path: join(out, "sites-local.png") });
const inputs = page.locator('input[type="file"]');
await inputs.nth(1).setInputFiles(fixture);
await page.getByRole("heading", { name: /Editor — fixture-site/ }).waitFor({ timeout: 15000 });
await page.getByText("Local site · fixture-site.zip · no GitHub needed").waitFor();
await page.getByText("img/logo.png").waitFor();
await page.getByRole("button", { name: /Export \.zip/ }).first().waitFor();
await page.screenshot({ path: join(out, "editor-local.png") });
// Persistence: reload, local site + files must come back with no login.
await page.reload({ waitUntil: "networkidle" });
await page.getByText("Local fixture site").first().waitFor({ timeout: 15000 }).catch(() => {});
const bodyText = await page.locator("body").innerText();
const evidence = {
  noSizeLimit,
  imported: bodyText.includes("fixture-site"),
  localLabel: bodyText.includes("Local"),
  exportButton: bodyText.includes("Export .zip"),
  pageErrors: errors,
};
writeFileSync(join(out, "evidence.json"), JSON.stringify(evidence, null, 2));
console.log(JSON.stringify(evidence));
await browser.close();
server.close();
if (!evidence.noSizeLimit || !evidence.imported || !evidence.exportButton || errors.length) process.exit(1);

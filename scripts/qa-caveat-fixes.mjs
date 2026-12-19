#!/usr/bin/env node
// QA: caveat fixes in the browser build — (1) local site + drafts
// persist in IndexedDB, not localStorage, and survive reload;
// (2) Save to folder writes via File System Access API when present
// (stubbed picker/handle), and falls back to Export .zip with a
// notice when showDirectoryPicker is absent. GPL-2.0-or-later.
import { createServer } from "node:http";
import { createReadStream, existsSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { zipSync } from "fflate";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "qa/caveat-fixes");
mkdirSync(out, { recursive: true });
const enc = (s) => new TextEncoder().encode(s);
const fixture = join(out, "fixture-site.zip");
writeFileSync(fixture, zipSync({
  "fixture-site/index.html": enc('<!DOCTYPE html><html lang="en"><head><title>Fixture</title></head><body><h1>Local fixture site</h1></body></html>'),
  "fixture-site/style.css": enc("body{font-family:system-ui}"),
}));

const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".wasm": "application/wasm" };
const dist = join(root, "dist");
const server = createServer((req, res) => {
  const url = new URL(req.url, "http://127.0.0.1");
  let file = resolve(dist, "." + decodeURIComponent(url.pathname));
  if (!file.startsWith(dist + sep) && file !== dist) { res.writeHead(403).end(); return; }
  if (!existsSync(file) || statSync(file).isDirectory()) file = join(dist, "index.html");
  res.writeHead(200, { "Content-Type": MIME[extname(file)] ?? "application/octet-stream" });
  createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(47831, "127.0.0.1", r));

const pw = await import(pathToFileURL(join(root, "qa/tools/node_modules/playwright-core/index.mjs")).href);
process.env.PLAYWRIGHT_BROWSERS_PATH ??= join(root, "qa/tools/browsers");
const exe = join(root, "qa/tools/browsers/chromium_headless_shell-1260/chrome-headless-shell-linux64/chrome-headless-shell");
const browser = await pw.chromium.launch({ ...(existsSync(exe) ? { executablePath: exe } : {}), args: ["--no-sandbox"] });
const evidence = {};
const errors = [];

async function importFixture(page) {
  await page.goto("http://127.0.0.1:47831/", { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Local site — no GitHub needed" }).waitFor({ timeout: 15000 });
  await page.locator('input[type="file"]').nth(1).setInputFiles(fixture);
  await page.getByRole("heading", { name: /Editor — fixture-site/ }).waitFor({ timeout: 15000 });
}

/* --- 1+2a: IndexedDB persistence + FSA write via stubbed picker --- */
{
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("dialog", (d) => void d.accept());
  await page.addInitScript(() => {
    window.__fsaWrites = {};
    const makeDir = (prefix) => ({
      kind: "directory",
      name: prefix || "picked-folder",
      async getDirectoryHandle(name) { return makeDir(prefix ? `${prefix}/${name}` : name); },
      async getFileHandle(name) {
        const path = prefix ? `${prefix}/${name}` : name;
        return {
          kind: "file",
          name,
          async createWritable() {
            return {
              async write(data) { window.__fsaWrites[path] = new TextDecoder().decode(data); },
              async close() {},
            };
          },
        };
      },
      async *values() {},
    });
    window.showDirectoryPicker = async () => makeDir("");
  });
  await importFixture(page);

  evidence.indexedDb = await page.evaluate(async () => {
    const db = await new Promise((res, rej) => {
      const req = indexedDB.open("stanpress-beyond", 1);
      req.onsuccess = () => res(req.result);
      req.onerror = () => rej(req.error);
    });
    const keys = await new Promise((res, rej) => {
      const req = db.transaction("kv", "readonly").objectStore("kv").getAllKeys();
      req.onsuccess = () => res(req.result);
      req.onerror = () => rej(req.error);
    });
    return {
      keys,
      hasLocalSite: keys.some((k) => String(k).startsWith("localSite:")),
      localStorageLocalSites: localStorage.getItem("stanpress-beyond:local-sites"),
      localStorageDrafts: localStorage.getItem("stanpress-beyond:drafts"),
    };
  });

  await page.getByRole("button", { name: "Save to folder" }).click();
  await page.waitForFunction(() => Object.keys(window.__fsaWrites ?? {}).length >= 2, null, { timeout: 10000 });
  evidence.fsaWrites = await page.evaluate(() => window.__fsaWrites);
  await page.screenshot({ path: join(out, "editor-fsa-save.png") });

  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("heading", { name: /Editor — fixture-site/ }).waitFor({ timeout: 15000 });
  evidence.afterReloadHasSite = (await page.locator("body").innerText()).includes("fixture-site");
  await context.close();
}

/* --- 2b: no showDirectoryPicker -> zip fallback with notice --- */
{
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("dialog", (d) => void d.accept());
  await page.addInitScript(() => {
    delete window.showDirectoryPicker;
    Object.defineProperty(window, "showDirectoryPicker", { value: undefined, configurable: true });
  });
  await importFixture(page);
  const downloadPromise = page.waitForEvent("download", { timeout: 10000 });
  await page.getByRole("button", { name: "Save to folder" }).click();
  const download = await downloadPromise;
  evidence.fallbackDownload = download.suggestedFilename();
  const body = await page.locator("body").innerText();
  evidence.fallbackNotice = /cannot save straight into a folder/.test(body);
  await context.close();
}

evidence.pageErrors = errors;
evidence.pass =
  evidence.indexedDb.hasLocalSite &&
  evidence.indexedDb.localStorageLocalSites === null &&
  evidence.indexedDb.localStorageDrafts === null &&
  evidence.fsaWrites["index.html"]?.includes("Local fixture site") &&
  evidence.afterReloadHasSite &&
  evidence.fallbackDownload.endsWith(".zip") &&
  evidence.fallbackNotice &&
  errors.length === 0;
writeFileSync(join(out, "evidence.json"), JSON.stringify(evidence, null, 2));
console.log(JSON.stringify(evidence, null, 2));
await browser.close();
server.close();
process.exit(evidence.pass ? 0 : 1);

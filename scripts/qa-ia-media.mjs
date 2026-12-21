#!/usr/bin/env node
// QA IA media browser: proves the WordPress media modal gains an
// additive "Internet Archive" tab (Upload files / Media Library local
// tabs still present), disconnected state, connected browse of the
// account's uploads via the host bridge (mocked archive.org), hotlink
// insert into Gutenberg without a media-library attachment, and
// upload-new-to-IA with automatic hotlink insert.
//
// The staged Playground bundle predates the IA overlay, so this harness
// hardlink-copies it to qa/.ia-media-bundle and re-bakes the current overlay delta
// (same delta set as scripts/stage-playground.mjs) into the wp-7.2 tar
// + static assets. CI restages from source; this is QA-only.
//
// Usage: npm run build && node scripts/qa-ia-media.mjs [--timeout-ms n]
// Phase D+: featured image + gallery pure hotlinks (no attachments),
// export og:image, /media/insert attachment_id 0, attachment count
// unchanged, legacy remote-reference migration. Screenshots
// featured-remote.png + gallery-remote.png.
// Evidence: qa/ia-media/evidence.json + screenshots. GPL-2.0-or-later.
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import {
  createReadStream, existsSync, mkdirSync, readFileSync, rmSync,
  statSync, writeFileSync,
} from "node:fs";
import { dirname, extname, join, resolve, sep } from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import zlib from "node:zlib";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const HOST_PORT = 47820;
const BUNDLE_PORT = 5400;
const HOST_ORIGIN = `http://127.0.0.1:${HOST_PORT}`;
const BUNDLE_ORIGIN = `http://127.0.0.1:${BUNDLE_PORT}`;
const OUT = join(root, "qa/ia-media");
const BUNDLE_SRC = join(root, "src-tauri/resources/playground");
const BUNDLE = join(root, "qa/.ia-media-bundle");
const timeoutMs = Number(process.argv[process.argv.indexOf("--timeout-ms") + 1]) || 300_000;

mkdirSync(OUT, { recursive: true });
const t0 = Date.now();
const log = (m) => console.log(`[+${((Date.now() - t0) / 1000).toFixed(1)}s] ${m}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const evidence = {
  pass: false,
  checks: {
    bundlePatched: false,
    gutenbergBooted: false,
    localTabsPresent: false,
    iaTabPresent: false,
    signedOutState: false,
    iaKeysValidated: false,
    iaConnectedWithS3Keys: false,
    iaPasswordNotRequested: false,
    itemsListed: false,
    uploadNewSection: false,
    filesListed: false,
    hotlinkInserted: false,
    noAttachmentId: false,
    uploadNewInserted: false,
    s3PutSeen: false,
    featuredRemoteSet: false,
    featuredShownInSidebar: false,
    exportOgImage: false,
    galleryRemoteInserted: false,
    mediaInsertPureHotlink: false,
    attachmentCountUnchanged: false,
    legacyMigrationConverted: false,
    legacyAttachmentKept: false,
  },
  featuredPath: null,
  attachmentCounts: {},
  iaRequests: [],
  pageErrors: [],
  consoleErrors: [],
  error: null,
};
function writeEvidence() {
  evidence.finishedAt = new Date().toISOString();
  writeFileSync(join(OUT, "evidence.json"), JSON.stringify(evidence, null, 2) + "\n");
}

/* ------------------------------------------------ bundle patching */

function readUstar(buf) {
  const files = new Map();
  let off = 0;
  let longName = null;
  while (off + 512 <= buf.length) {
    const header = buf.subarray(off, off + 512);
    if (header.every((b) => b === 0)) break;
    const name = header.toString("utf8", 0, 100).replace(/\0.*$/, "");
    const prefix = header.toString("utf8", 345, 500).replace(/\0.*$/, "");
    const size = parseInt(header.toString("utf8", 124, 136).replace(/[^0-7]/g, "") || "0", 8);
    const type = String.fromCharCode(header[156] || 48);
    const data = buf.subarray(off + 512, off + 512 + size);
    off += 512 + Math.ceil(size / 512) * 512;
    if (type === "L") { longName = data.toString("utf8").replace(/\0.*$/, ""); continue; }
    const path = longName || (prefix ? `${prefix}/${name}` : name);
    longName = null;
    files.set(path, Buffer.from(data));
  }
  return files;
}

function writeUstar(files) {
  const chunks = [];
  for (const path of [...files.keys()].sort()) {
    const data = files.get(path);
    const isDir = path.endsWith("/");
    const header = Buffer.alloc(512);
    const writeName = (name) => {
      if (name.length <= 100) { header.write(name, 0, 100, "utf8"); return; }
      // GNU longlink entry.
      const long = Buffer.alloc(512);
      long.write("././@LongLink", 0, 100, "utf8");
      long.write("0000000\0", 100, 8); long.write("0000000\0", 108, 8);
      long.write("0000000\0", 116, 8);
      long.write((name.length + 1).toString(8).padStart(11, "0") + "\0", 124, 12);
      long.write("00000000000\0", 136, 12);
      long[156] = "L".charCodeAt(0);
      long.write("ustar\0", 257, 6); long.write("00", 263, 2);
      let sum = 0; for (const b of long) sum += b;
      // checksum field counted as spaces
      sum += 8 * 32 - [...long.subarray(148, 156)].reduce((a, b) => a + b, 0);
      long.write(sum.toString(8).padStart(6, "0") + "\0 ", 148, 8);
      chunks.push(long);
      const nameBuf = Buffer.concat([Buffer.from(name + "\0", "utf8")]);
      chunks.push(nameBuf);
      const pad = (512 - (nameBuf.length % 512)) % 512;
      if (pad) chunks.push(Buffer.alloc(pad));
      header.write(name.slice(0, 100), 0, 100, "utf8");
    };
    writeName(path);
    header.write("0000644\0", 100, 8);
    header.write("0000000\0", 108, 8);
    header.write("0000000\0", 116, 8);
    header.write((isDir ? 0 : data.length).toString(8).padStart(11, "0") + "\0", 124, 12);
    header.write("00000000000\0", 136, 12);
    header[156] = (isDir ? "5" : "0").charCodeAt(0);
    header.write("ustar\0", 257, 6);
    header.write("00", 263, 2);
    let sum = 8 * 32;
    for (let i = 0; i < 512; i++) if (i < 148 || i >= 156) sum += header[i];
    header.write(sum.toString(8).padStart(6, "0") + "\0 ", 148, 8);
    chunks.push(header);
    if (!isDir && data.length) {
      chunks.push(data);
      const pad = (512 - (data.length % 512)) % 512;
      if (pad) chunks.push(Buffer.alloc(pad));
    }
  }
  chunks.push(Buffer.alloc(1024));
  return Buffer.concat(chunks);
}

function replaceFile(path, content) {
  rmSync(path, { force: true }); // break hardlink before writing
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}

function patchBundle() {
  rmSync(BUNDLE, { recursive: true, force: true });
  try {
    execFileSync("cp", ["-rl", "--no-preserve=all", BUNDLE_SRC, BUNDLE]);
  } catch {
    execFileSync("cp", ["-r", "--no-preserve=all", BUNDLE_SRC, BUNDLE]);
  }
  const overlayRoot = join(root, "wordpress/overlay");
  const delta = [];
  const walk = (dir, base = dir) => {
    for (const e of execFileSync("find", [dir, "-type", "f"]).toString().trim().split("\n")) {
      if (e) delta.push(e.slice(base.length + 1));
    }
  };
  walk(overlayRoot);
  delta.push("wp-settings.php", "wp-admin/menu.php", "wp-includes/post-thumbnail-template.php");
  const patchedTree = join(root, "wordpress/build/wordpress");

  // Re-bake tar asset.
  const assetsDir = join(BUNDLE, "assets");
  const tarName = execFileSync("ls", [assetsDir]).toString().split("\n")
    .find((n) => /^wp-7\.2\.tar-.*\.zst$/.test(n));
  if (!tarName) throw new Error("wp-7.2 tar asset not found in bundle");
  const tarPath = join(assetsDir, tarName);
  const files = readUstar(zlib.zstdDecompressSync(readFileSync(tarPath)));
  if (!files.has("wp-includes/version.php")) throw new Error("tar layout unrecognised");
  for (const rel of delta) {
    files.set(rel, readFileSync(join(patchedTree, rel)));
    const parts = rel.split("/").slice(0, -1);
    for (let i = 1; i <= parts.length; i++) {
      const dir = parts.slice(0, i).join("/") + "/";
      if (!files.has(dir)) files.set(dir, Buffer.alloc(0));
    }
  }
  const compressed = zlib.zstdCompressSync(writeUstar(files), {
    params: { [zlib.constants.ZSTD_c_compressionLevel]: 19, [zlib.constants.ZSTD_c_windowLog]: 25 },
  });
  replaceFile(tarPath, compressed);

  // Descriptor parity (size/sha256/fileCount) compiled into worker JS:
  // rewrite the 7.2 case to match the re-baked tar, like stage does.
  const newSha = createHash("sha256").update(compressed).digest("hex");
  const newCount = [...files.keys()].filter((k) => !k.endsWith("/")).length;
  const descRe = /(case"7\.2":return\{format:"tar\.zst",container:"tar",codec:"zstd",size:)\d+(,sha256:")[0-9a-f]+(",fileCount:)\d+/g;
  let patchedDesc = 0;
  for (const name of execFileSync("grep", ["-rl", "case\"7.2\"", BUNDLE]).toString().trim().split("\n")) {
    if (!name || !name.endsWith(".js")) continue;
    const text = readFileSync(name, "utf8");
    if (!descRe.test(text)) continue;
    descRe.lastIndex = 0;
    replaceFile(name, text.replace(descRe, `$1${compressed.length}$2${newSha}$3${newCount}`));
    patchedDesc++;
  }
  log(`descriptor parity rewritten in ${patchedDesc} file(s): size=${compressed.length} files=${newCount}`);

  // Static overlay assets.
  const publicDir = join(BUNDLE, "wp-7.2");
  const assetPathsFile = join(publicDir, "wordpress-remote-asset-paths");
  const listed = new Set(readFileSync(assetPathsFile, "utf8").split("\n").map((l) => l.trim()).filter(Boolean));
  for (const rel of delta) {
    if (!/\.(js|css|svg|png|jpg|jpeg|gif|webp|ico|woff2?)$/i.test(rel)) continue;
    replaceFile(join(publicDir, rel), readFileSync(join(patchedTree, rel)));
    listed.add(rel);
  }
  replaceFile(assetPathsFile, [...listed].join("\n") + "\n");
  evidence.checks.bundlePatched = true;
  log(`bundle patched with ${delta.length} delta files -> ${BUNDLE}`);
}

/* ------------------------------------------------ static servers */

const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".wasm": "application/wasm",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp",
  ".ico": "image/x-icon", ".woff": "font/woff", ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8", ".xml": "application/xml; charset=utf-8",
  ".zip": "application/zip", ".gz": "application/gzip", ".dat": "application/octet-stream",
  ".bin": "application/octet-stream", ".php": "text/plain; charset=utf-8",
  ".map": "application/json; charset=utf-8", ".ttf": "font/ttf", ".otf": "font/otf",
};
const BUNDLE_HEADERS = {
  "Cross-Origin-Resource-Policy": "cross-origin",
  "Access-Control-Allow-Origin": "*",
  "Cache-Control": "no-cache",
  Connection: "close",
};
function serveStatic(dir, { headers = {}, spaFallback = false } = {}) {
  return createServer((req, res) => {
    let pathname;
    try { pathname = decodeURIComponent(new URL(req.url, "http://127.0.0.1").pathname); }
    catch { res.writeHead(400, headers); res.end(); return; }
    let filePath = resolve(dir, `.${pathname}`);
    if (filePath !== dir && !filePath.startsWith(dir + sep)) {
      res.writeHead(403, headers); res.end(); return;
    }
    if (existsSync(filePath) && statSync(filePath).isDirectory())
      filePath = join(filePath, "index.html");
    if (!existsSync(filePath) || !statSync(filePath).isFile()) {
      if (spaFallback) filePath = join(dir, "index.html");
      else { res.writeHead(404, headers); res.end("not found"); return; }
    }
    const size = statSync(filePath).size;
    const type = MIME[extname(filePath).toLowerCase()] ?? "application/octet-stream";
    let start = 0, end = size - 1, status = 200;
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? "");
    if (range && size > 0 && (range[1] !== "" || range[2] !== "")) {
      if (range[1] === "") start = Math.max(0, size - Number(range[2]));
      else { start = Number(range[1]); if (range[2] !== "") end = Math.min(end, Number(range[2])); }
      if (start > end || start >= size) {
        res.writeHead(416, { "Content-Range": `bytes */${size}`, ...headers }); res.end(); return;
      }
      status = 206;
    }
    res.writeHead(status, {
      "Content-Type": type, "Content-Length": size === 0 ? 0 : end - start + 1,
      "Accept-Ranges": "bytes",
      ...(status === 206 ? { "Content-Range": `bytes ${start}-${end}/${size}` } : {}),
      ...headers,
    });
    if (req.method === "HEAD" || size === 0) { res.end(); return; }
    createReadStream(filePath, { start, end }).pipe(res);
  });
}
const listen = (server, port) =>
  new Promise((res, rej) => { server.once("error", rej); server.listen(port, "127.0.0.1", res); });

/* ------------------------------------------------ mocks */

const QA_SITE = { id: "qa-site", name: "QA Static Site", owner: "qa-owner", repo: "qa-site", branch: "main" };
const QA_HEAD = "0123456789abcdef0123456789abcdef01234567";
const QA_HTML = "<!doctype html>\n<html><head><title>QA</title></head><body><h1>QA Static Site</h1></body></html>\n";
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Accept, Content-Type, X-GitHub-Api-Version, x-amz-auto-make-bucket",
};
// 1x1 transparent PNG
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=",
  "base64",
);

async function handleGithub(route, url) {
  const req = route.request();
  if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS, body: "" });
  const json = (status, body) => route.fulfill({
    status, headers: { ...CORS, "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const path = url.pathname;
  if (path === "/user") return json(200, { id: 424242, login: "qa-stanpress", name: "QA StanPress", email: null });
  if (path === "/graphql" && req.method() === "POST") {
    const body = req.postDataJSON();
    const aliases = [...String(body.query ?? "").matchAll(/\b(f\d+):\s*object\(oid:\s*"[0-9a-f]+"\)/g)]
      .map((match) => match[1]);
    return json(200, { data: { repository: Object.fromEntries(
      aliases.map((alias) => [alias, { text: QA_HTML, isBinary: false }]),
    ) } });
  }
  if (/^\/repos\/[^/]+\/[^/]+\/git\/ref\/heads\/.+$/.test(path))
    return json(200, { ref: "refs/heads/main", object: { sha: QA_HEAD, type: "commit" } });
  if (/^\/repos\/[^/]+\/[^/]+\/git\/trees\/.+$/.test(path))
    return json(200, { sha: QA_HEAD, truncated: false, tree: [
      { path: "index.html", mode: "100644", type: "blob", sha: "a".repeat(40), size: QA_HTML.length },
    ] });
  if (/^\/repos\/[^/]+\/[^/]+\/contents\/.+$/.test(path))
    return json(200, { name: "index.html", path: "index.html", sha: "a".repeat(40),
      size: QA_HTML.length, encoding: "base64", content: Buffer.from(QA_HTML).toString("base64") });
  return json(404, { message: "Not Found (qa mock)" });
}

async function handleIa(route, url) {
  const req = route.request();
  evidence.iaRequests.push(`${req.method()} ${url.href}`);
  if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS, body: "" });
  const json = (status, body) => route.fulfill({
    status, headers: { ...CORS, "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  if (url.pathname === "/advancedsearch.php") {
    return json(200, { response: { numFound: 2, docs: [
      { identifier: "qa-beach-day", title: "QA Beach Day", mediatype: "image",
        publicdate: "2026-12-01T00:00:00Z", creator: "QA Stanley" },
      { identifier: "qa-clip", title: "QA Clip", mediatype: "movies",
        publicdate: "2026-11-01T00:00:00Z" },
    ] } });
  }
  if (url.pathname === "/metadata/qa-beach-day") {
    return json(200, {
      metadata: { title: "QA Beach Day", mediatype: "image", uploader: "qa@example.com" },
      files: [
        { name: "__ia_thumb.jpg", source: "original", format: "JPEG Thumb", size: "100" },
        { name: "beach photo.jpg", source: "original", format: "JPEG", size: "204800" },
        { name: "beach sunset.jpg", source: "original", format: "JPEG", size: "102400" },
        { name: "beach_files.xml", source: "metadata", format: "Metadata", size: "900" },
      ],
    });
  }
  if (url.pathname.startsWith("/metadata/")) return json(404, {});
  if (url.pathname.startsWith("/services/img/") || url.pathname.startsWith("/download/")) {
    return route.fulfill({ status: 200, headers: { ...CORS, "Content-Type": "image/png" }, body: PNG });
  }
  return json(404, {});
}

async function handleS3(route, url) {
  const req = route.request();
  evidence.iaRequests.push(`${req.method()} ${url.href}`);
  if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS, body: "" });
  if (req.method() === "GET" && url.pathname === "/") {
    evidence.checks.iaKeysValidated = req.headers().authorization === "LOW QAACCESS:QASECRET";
  }
  if (req.method() === "PUT") {
    evidence.checks.s3PutSeen = true;
    return route.fulfill({ status: 200, headers: CORS, body: "" });
  }
  return route.fulfill({ status: 200, headers: { ...CORS, "Content-Type": "application/xml" },
    body: "<ListAllMyBucketsResult><Buckets><Bucket><Name>qa-beach-day</Name></Bucket></Buckets></ListAllMyBucketsResult>" });
}

/* ------------------------------------------------ main */

let browser, page;
const servers = [];
async function screenshot(name) {
  try { await page.screenshot({ path: join(OUT, name), fullPage: false }); log(`screenshot ${name}`); }
  catch (e) { log(`screenshot ${name} failed: ${e.message}`); }
}
const isWordPressAdminUrl = (u) => {
  try {
    return decodeURIComponent(u).includes("scope:stanpress-beyond/wp-admin/");
  } catch {
    return false;
  }
};
async function wpFrame() {
  let lastFrames = [];
  let lastState = null;
  let openedSamplePage = false;
  for (let i = 0; i < 90; i++) {
    const frames = page.frames();
    lastFrames = frames.map((fr) => fr.url());
    const f = frames.find((fr) => isWordPressAdminUrl(fr.url()));
    if (f) {
      lastState = await f.evaluate(() => ({
        title: document.title,
        url: location.href,
        readyState: document.readyState,
        bodyText: (document.body?.innerText ?? "").slice(0, 1200),
        hasWp: Boolean(window.wp),
        hasBlockEditorStore: Boolean(window.wp?.data?.select?.("core/block-editor")),
        hasEditorDom: Boolean(document.querySelector(".block-editor, .edit-post-layout, .editor-header")),
      })).catch((error) => ({ evaluateError: String(error) }));
      if (lastState.hasBlockEditorStore && lastState.hasEditorDom) return f;
      if (!openedSamplePage && lastState.url?.includes("/wp-admin/edit.php?post_type=page")) {
        const samplePage = f.locator("#the-list a.row-title", { hasText: "Sample Page" }).first();
        if (await samplePage.isVisible().catch(() => false)) {
          await samplePage.click();
          openedSamplePage = true;
          log("opened the bundled Sample Page in Gutenberg");
        }
      }
      if (i % 10 === 0) log(`Playground frame state: ${JSON.stringify(lastState)}`);
    }
    await sleep(1000);
  }
  try { await page.screenshot({ path: join(OUT, "playground-boot-timeout.png"), fullPage: false }); } catch { /* diagnostics only */ }
  throw new Error(`Gutenberg WP frame never became ready; frames=${JSON.stringify(lastFrames)}; state=${JSON.stringify(lastState)}`);
}

async function openMediaModal(frame) {
  // Insert an image placeholder block, then click its Media Library button.
  await frame.evaluate(() => {
    const { createBlock } = window.wp.blocks;
    window.wp.data.dispatch("core/block-editor").insertBlocks(createBlock("core/image", {}));
  });
  await sleep(1500);
  // Placeholder buttons live in the editor-canvas iframe; modal in WP frame.
  let clicked = false;
  for (let i = 0; i < 30 && !clicked; i++) {
    for (const f of page.frames()) {
      const btn = f.getByRole("button", { name: /Media Library/i }).first();
      if (await btn.isVisible().catch(() => false)) {
        await btn.click().catch(() => {});
        clicked = true;
        break;
      }
    }
    if (!clicked) await sleep(1000);
  }
  if (!clicked) throw new Error("Media Library placeholder button never appeared");
  await frame.locator(".media-modal:visible").last().waitFor({ state: "visible", timeout: 30_000 });
  await sleep(1000);
}

async function main() {
  patchBundle();
  const bundleServer = serveStatic(BUNDLE, { headers: BUNDLE_HEADERS });
  const hostServer = serveStatic(join(root, "dist"), { spaFallback: true });
  servers.push(bundleServer, hostServer);
  await listen(bundleServer, BUNDLE_PORT);
  await listen(hostServer, HOST_PORT);

  process.env.PLAYWRIGHT_BROWSERS_PATH ??= join(root, "qa/tools/browsers");
  const { chromium } = await import(
    pathToFileURL(join(root, "qa/tools/node_modules/playwright-core/index.mjs")).href
  );
  const shellExe = join(root,
    "qa/tools/browsers/chromium_headless_shell-1260/chrome-headless-shell-linux64/chrome-headless-shell");
  browser = await chromium.launch({
    ...(existsSync(shellExe) ? { executablePath: shellExe } : {}),
    args: ["--no-sandbox"],
  });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1300 }, serviceWorkers: "allow" });
  await context.route("**/*", async (route) => {
    const url = route.request().url();
    let parsed;
    try { parsed = new URL(url); } catch { await route.abort("blockedbyclient").catch(() => {}); return; }
    if (parsed.protocol === "data:" || parsed.protocol === "blob:" || parsed.protocol === "about:" ||
        (parsed.hostname === "127.0.0.1" && [String(HOST_PORT), String(BUNDLE_PORT)].includes(parsed.port))) {
      await route.continue().catch(() => {}); return;
    }
    if (parsed.hostname === "api.github.com") return handleGithub(route, parsed);
    if (parsed.hostname === "archive.org") return handleIa(route, parsed);
    if (parsed.hostname === "s3.us.archive.org") return handleS3(route, parsed);
    await route.abort("blockedbyclient").catch(() => {});
  });
  page = await context.newPage();
  page.on("pageerror", (e) => evidence.pageErrors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") evidence.consoleErrors.push(m.text()); });
  await context.addInitScript(({ remoteUrl, site, hostOrigin }) => {
    window.__STANPRESS_PLAYGROUND_REMOTE_URL__ = remoteUrl;
    try { localStorage.setItem("stanpress-beyond:sites", JSON.stringify([site])); } catch {}
    if (location.origin === hostOrigin) {
      const secureQaSecrets = new Map();
      Object.defineProperty(window, "__TAURI_INTERNALS__", {
        configurable: true,
        value: {
          invoke: async (command, args = {}) => {
            window.__STANPRESS_QA_SECRET_BRIDGE_USED__ = true;
            if (command === "secret_get") return secureQaSecrets.get(args.key) ?? null;
            if (command === "secret_set") { secureQaSecrets.set(args.key, args.value); return null; }
            if (command === "secret_delete") return secureQaSecrets.delete(args.key);
            throw new Error(`Unhandled Tauri command in IA QA: ${command}`);
          },
        },
      });
    }
  }, { remoteUrl: `${BUNDLE_ORIGIN}/remote.html`, site: QA_SITE, hostOrigin: HOST_ORIGIN });

  const nav = (label) => page.locator("nav.sidebar button.nav-item").filter({ hasText: label }).first();
  await page.goto(`${HOST_ORIGIN}/`, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await nav("GitHub").waitFor({ state: "visible", timeout: 30_000 });
  await page.waitForFunction(() => window.__STANPRESS_QA_SECRET_BRIDGE_USED__ === true);
  await page.evaluate(() => { delete window.__TAURI_INTERNALS__; });

  // GitHub connect + pull (mocked).
  await nav("GitHub").click();
  await page.locator("summary", { hasText: "Advanced — token sign-in" }).first().click();
  await page.locator("#github-pat").fill("qa-token");
  await page.getByRole("button", { name: "Connect with token", exact: true }).click();
  await page.getByText("Connected — ready to pull and push").first()
    .waitFor({ state: "visible", timeout: 30_000 });
  await nav("Editor").click();
  const pull = page.getByRole("button", { name: /Pull site( now)?/ }).first();
  await pull.waitFor({ state: "visible", timeout: 15_000 });
  await pull.click();
  await page.locator("iframe.playground-frame").waitFor({ state: "visible", timeout: 30_000 });
  log("booting Playground (phase A: IA signed out)…");
  let frame = await wpFrame();
  evidence.checks.gutenbergBooted = true;
  await sleep(3000);
  await frame.locator("body").press("Escape").catch(() => {}); // pattern modal

  /* Phase A: signed-out IA tab + local tabs coexist */
  await openMediaModal(frame);
  const modalText = await frame.locator(".media-modal").innerText();
  evidence.checks.localTabsPresent =
    modalText.includes("Upload files") && modalText.includes("Media Library");
  evidence.checks.iaTabPresent = modalText.includes("Internet Archive");
  log(`modal tabs: local=${evidence.checks.localTabsPresent} ia=${evidence.checks.iaTabPresent}`);
  await screenshot("media-modal-tabs.png");
  await frame.locator(".media-router .media-menu-item", { hasText: "Internet Archive" }).first().click();
  const signedOutNote = frame.locator(".stanpress-ia-note").first();
  await signedOutNote.waitFor({ state: "visible", timeout: 30_000 });
  const signedOutText = await signedOutNote.innerText();
  log(`signed-out IA note: ${signedOutText}`);
  evidence.checks.signedOutState = signedOutText.includes("Connect Internet Archive") && signedOutText.includes("S3 keys");
  await screenshot("ia-tab-signed-out.png");
  if (!evidence.checks.signedOutState) throw new Error(`Unexpected signed-out IA note: ${signedOutText}`);
  await frame.locator(".media-modal-close").first().click();
  await sleep(500);

  /* Phase B: verify and save S3 keys through mocked secure commands, reboot editor */
  await nav("Media").click();
  evidence.checks.iaPasswordNotRequested = await page.locator("#ia-password").count() === 0;
  await page.locator("#ia-email").fill("qa@example.com");
  await page.locator("#ia-access-key").fill("QAACCESS");
  await page.locator("#ia-secret-key").fill("QASECRET");
  await page.getByRole("button", { name: "Verify and save keys", exact: true }).click();
  await page.getByText("Connected — keys verified").first()
    .waitFor({ state: "visible", timeout: 30_000 });
  evidence.checks.iaConnectedWithS3Keys = true;
  log("IA S3 keys verified and stored through the secure-command mock");
  await nav("Editor").click();
  await page.locator("iframe.playground-frame").waitFor({ state: "visible", timeout: 30_000 });
  log("booting Playground (phase B: IA signed in)…");
  frame = await wpFrame();
  await sleep(3000);
  await frame.locator("body").press("Escape").catch(() => {});

  const mediaCount = () => frame.evaluate(async () => {
    const media = await window.wp.apiFetch({ path: "/wp/v2/media?per_page=100" });
    return media.length;
  });
  evidence.attachmentCounts.baseline = await mediaCount();
  log(`attachment baseline: ${evidence.attachmentCounts.baseline}`);

  await openMediaModal(frame);
  await frame.locator(".media-router .media-menu-item", { hasText: "Internet Archive" }).first().click();
  await frame.getByText("QA Beach Day").first().waitFor({ state: "visible", timeout: 60_000 });
  evidence.checks.itemsListed = true;
  const itemsText = await frame.locator(".stanpress-ia-browser").innerText();
  evidence.checks.uploadNewSection = itemsText.includes("Upload new media to Internet Archive");
  await screenshot("ia-tab-items.png");

  await frame.locator(".stanpress-ia-card", { hasText: "QA Beach Day" }).first().click();
  await frame.getByText("beach photo.jpg").first().waitFor({ state: "visible", timeout: 60_000 });
  evidence.checks.filesListed = true;
  await screenshot("ia-tab-files.png");

  await frame.locator(".stanpress-ia-file button", { hasText: "Insert" }).first().click();
  await sleep(2000);
  let blocks = await frame.evaluate(() =>
    window.wp.data.select("core/block-editor").getBlocks()
      .map((b) => ({ name: b.name, attributes: b.attributes })),
  );
  const img = blocks.find((b) => b.name === "core/image" && b.attributes?.url?.includes("archive.org/download/qa-beach-day/"));
  evidence.checks.hotlinkInserted = Boolean(img);
  evidence.checks.noAttachmentId = Boolean(img) && !img.attributes.id;
  log(`inserted block: ${JSON.stringify(img)}`);
  await screenshot("gutenberg-hotlink-inserted.png");

  /* Phase C: upload new file from IA tab -> auto hotlink insert */
  await openMediaModal(frame);
  await frame.locator(".media-router .media-menu-item", { hasText: "Internet Archive" }).first().click();
  await frame.getByText("Upload new media to Internet Archive").first()
    .waitFor({ state: "visible", timeout: 60_000 });
  await screenshot("ia-tab-upload-new.png");
  const fileInput = frame.locator('.stanpress-ia-upload input[type="file"]');
  await fileInput.setInputFiles({
    name: "brand new photo.jpg", mimeType: "image/jpeg", buffer: PNG,
  });
  // Upload + insert closes the modal; poll blocks for the new hotlink.
  for (let i = 0; i < 60; i++) {
    await sleep(1000);
    blocks = await frame.evaluate(() =>
      window.wp.data.select("core/block-editor").getBlocks()
        .map((b) => ({ name: b.name, attributes: b.attributes })),
    ).catch(() => []);
    if (blocks.some((b) => b.attributes?.url?.includes("brand%20new%20photo.jpg"))) break;
  }
  evidence.checks.uploadNewInserted = blocks.some(
    (b) => b.name === "core/image" && b.attributes?.url?.includes("brand%20new%20photo.jpg") && !b.attributes.id,
  );
  log(`upload-new block present: ${evidence.checks.uploadNewInserted}, s3 PUT: ${evidence.checks.s3PutSeen}`);
  await screenshot("gutenberg-upload-new-inserted.png");

  /* Phase D: featured image = pure IA hotlink (no attachment) */
  const postId = await frame.evaluate(() =>
    window.wp.data.select("core/editor").getCurrentPostId());
  log(`current post id: ${postId}`);
  // Prefer the core Featured image panel (featured-image media frame);
  // fall back to the StanPress sidebar featured section.
  let featuredViaCore = false;
  try {
    await frame.evaluate(() => {
      const d = window.wp.data.dispatch;
      try { d("core/interface").enableComplementaryArea("core/edit-post", "edit-post/document"); } catch {}
      try { d("core/edit-post").openGeneralSidebar("edit-post/document"); } catch {}
    });
    await sleep(1500);
    const panelBtn = frame.getByRole("button", { name: /^Featured image$/ }).first();
    if (!(await panelBtn.isVisible().catch(() => false))) {
      await frame.getByRole("button", { name: "Settings", exact: true }).first()
        .click({ timeout: 5000 }).catch(() => {});
      await sleep(1000);
    }
    await panelBtn.click({ timeout: 5000 });
    await sleep(500);
    await frame.getByRole("button", { name: /Set featured image/ }).first()
      .click({ timeout: 5000 });
    await frame.locator(".media-modal:visible").last().waitFor({ state: "visible", timeout: 15_000 });
    featuredViaCore = true;
  } catch {
    featuredViaCore = false;
    evidence.featuredDebug = await frame.evaluate(() => ({
      buttons: [...document.querySelectorAll("button")]
        .map((b) => b.getAttribute("aria-label") || b.textContent.trim())
        .filter((t) => /featured|settings|page|post/i.test(t)).slice(0, 30),
      complementary: (() => { try {
        return window.wp.data.select("core/interface")
          .getActiveComplementaryArea("core/edit-post");
      } catch { return null; } })(),
    })).catch(() => null);
    log(`featured core-panel debug: ${JSON.stringify(evidence.featuredDebug)}`);
  }
  evidence.featuredPath = featuredViaCore ? "core-featured-panel" : "stanpress-sidebar";
  log(`featured path: ${evidence.featuredPath}`);
  if (!featuredViaCore) {
    await frame.getByRole("button", { name: /StanPress Beyond/ }).first().click();
    await sleep(1000);
    await frame.getByRole("button", { name: /Featured image \(hotlink\)/ }).first().click();
    await sleep(500);
    // The app's Media panel has the same label earlier in the sidebar; this
    // second control belongs to the explicitly opened Featured image panel.
    await frame.getByRole("button", { name: "Browse Internet Archive", exact: true })
      .last().click();
    await frame.locator(".media-modal:visible").last().waitFor({ state: "visible", timeout: 15_000 });
  } else {
    await frame.locator(".media-modal:visible").last()
      .locator(".media-router .media-menu-item", { hasText: "Internet Archive" })
      .first().click();
  }
  const featuredModal = frame.locator(".media-modal:visible").last();
  await featuredModal.getByText("QA Beach Day").first().waitFor({ state: "visible", timeout: 60_000 });
  await featuredModal.locator(".stanpress-ia-card", { hasText: "QA Beach Day" }).first().click();
  await featuredModal.getByText("beach photo.jpg").first().waitFor({ state: "visible", timeout: 60_000 });
  await featuredModal.locator(".stanpress-ia-file button", { hasText: "Use as featured image" })
    .first().click();
  await sleep(2500);
  const featuredState = await frame.evaluate(async (id) => {
    const state = await window.wp.apiFetch({
      path: `/stanpress/v1/featured-image?post_id=${id}`,
    });
    const editor = window.wp.data.select("core/editor");
    return {
      state,
      featuredMedia: editor.getEditedPostAttribute("featured_media"),
      meta: editor.getEditedPostAttribute("meta"),
    };
  }, postId);
  log(`featured state: ${JSON.stringify(featuredState)}`);
  evidence.checks.featuredRemoteSet =
    featuredState.state.is_remote === true &&
    featuredState.state.remote_url.includes("archive.org/download/qa-beach-day/beach%20photo.jpg") &&
    featuredState.state.attachment_id === 0 &&
    !featuredState.featuredMedia;

  // Sidebar shows the remote featured image.
  const featuredPanel = frame.getByRole("button", { name: /Featured image \(hotlink\)/ }).first();
  if (!(await featuredPanel.isVisible().catch(() => false))) {
    await frame.getByRole("button", { name: /StanPress Beyond/ }).first()
      .click().catch(() => {});
    await sleep(1000);
  }
  if (await featuredPanel.isVisible().catch(() => false)) {
    const expanded = await featuredPanel.getAttribute("aria-expanded").catch(() => null);
    if (expanded !== "true") await featuredPanel.click().catch(() => {});
    await sleep(800);
  }
  const sidebarText = await frame.locator("body").innerText().catch(() => "");
  evidence.checks.featuredShownInSidebar =
    sidebarText.includes("Remote featured image — hotlinked");
  await screenshot("featured-remote.png");

  // Static export carries og:image / twitter:image + featured_image_url.
  const exported = await frame.evaluate(async (id) =>
    window.wp.apiFetch({ path: `/stanpress/v1/pages/${id}/export?document=1` }), postId);
  evidence.checks.exportOgImage =
    exported.html.includes('property="og:image"') &&
    exported.html.includes('name="twitter:image"') &&
    exported.html.includes("archive.org/download/qa-beach-day/beach%20photo.jpg") &&
    exported.featured_image_url.includes("archive.org/download/qa-beach-day/beach%20photo.jpg");
  log(`export og:image: ${evidence.checks.exportOgImage}, featured_image_url=${exported.featured_image_url}`);

  /* Phase E: gallery = core/gallery + inner core/image hotlinks, no ids */
  await frame.evaluate(() => {
    const { createBlock } = window.wp.blocks;
    window.wp.data.dispatch("core/block-editor").insertBlocks(createBlock("core/gallery", {}));
  });
  await sleep(1500);
  let galleryClicked = false;
  for (let i = 0; i < 30 && !galleryClicked; i++) {
    for (const f of page.frames()) {
      const btn = f.getByRole("button", { name: /Media Library/i }).first();
      if (await btn.isVisible().catch(() => false)) {
        await btn.click().catch(() => {});
        galleryClicked = true;
        break;
      }
    }
    if (!galleryClicked) await sleep(1000);
  }
  if (!galleryClicked) throw new Error("Gallery Media Library button never appeared");
  await frame.locator(".media-modal:visible").last().waitFor({ state: "visible", timeout: 30_000 });
  await sleep(1000);
  const galleryModal = frame.locator(".media-modal:visible").last();
  await galleryModal.locator(".media-router .media-menu-item", { hasText: "Internet Archive" })
    .first().click();
  await galleryModal.getByText("QA Beach Day").first().waitFor({ state: "visible", timeout: 60_000 });
  await galleryModal.locator(".stanpress-ia-card", { hasText: "QA Beach Day" }).first().click();
  await galleryModal.getByText("beach sunset.jpg").first().waitFor({ state: "visible", timeout: 60_000 });
  const picks = galleryModal.locator(".stanpress-ia-gallery-pick");
  const pickCount = await picks.count();
  log(`gallery pick checkboxes: ${pickCount}`);
  for (let i = 0; i < pickCount; i++) {
    await picks.nth(i).click();
    await sleep(400);
  }
  await galleryModal.locator("button", { hasText: "Add selected to gallery" }).first().click();
  await sleep(2500);
  const galleryBlocks = await frame.evaluate(() =>
    window.wp.data.select("core/block-editor").getBlocks()
      .filter((b) => b.name === "core/gallery")
      .map((b) => ({
        name: b.name,
        inner: (b.innerBlocks || []).map((inner) => ({
          name: inner.name, attributes: inner.attributes,
        })),
      })),
  );
  log(`gallery blocks: ${JSON.stringify(galleryBlocks)}`);
  const gallery = galleryBlocks[galleryBlocks.length - 1];
  evidence.checks.galleryRemoteInserted = Boolean(gallery) &&
    gallery.inner.length === 2 &&
    gallery.inner.every((inner) =>
      inner.name === "core/image" &&
      inner.attributes?.url?.includes("archive.org/download/qa-beach-day/") &&
      !inner.attributes.id);
  await screenshot("gallery-remote.png");

  /* Phase F: /media/insert pure hotlink + attachment count unchanged */
  const insertResult = await frame.evaluate(async () =>
    window.wp.apiFetch({
      path: "/stanpress/v1/media/insert",
      method: "POST",
      data: {
        url: "https://archive.org/download/qa-beach-day/beach%20photo.jpg",
        title: "QA Beach Day", alt: "QA Beach Day",
        source: "internet-archive", ia_identifier: "qa-beach-day",
      },
    }));
  log(`media/insert: ${JSON.stringify(insertResult)}`);
  evidence.checks.mediaInsertPureHotlink =
    insertResult.attachment_id === 0 &&
    insertResult.block.includes("archive.org/download/qa-beach-day/") &&
    !insertResult.block.includes("wp-image-") &&
    !insertResult.block.includes('"id"');
  evidence.attachmentCounts.afterFeaturedGallery =
    await mediaCount();
  evidence.checks.attachmentCountUnchanged =
    evidence.attachmentCounts.afterFeaturedGallery ===
    evidence.attachmentCounts.baseline;
  log(`attachments baseline=${evidence.attachmentCounts.baseline} after=${evidence.attachmentCounts.afterFeaturedGallery}`);

  /* Phase G: legacy remote-reference attachment migration (last:
     intentionally creates one legacy attachment, which must be
     converted to remote meta and KEPT, never deleted) */
  const legacy = await frame.evaluate(async ({ id, pngB64 }) => {
    const bytes = Uint8Array.from(atob(pngB64), (c) => c.charCodeAt(0));
    const form = new FormData();
    form.append("file", new Blob([bytes], { type: "image/png" }), "legacy.png");
    const att = await window.wp.apiFetch({ path: "/wp/v2/media", method: "POST", body: form });
    await window.wp.apiFetch({
      path: `/wp/v2/media/${att.id}`, method: "POST",
      data: { meta: { _stanpress_remote_url: "https://archive.org/download/qa-beach-day/legacy.jpg" } },
    });
    await window.wp.apiFetch({
      path: `/wp/v2/pages/${id}`, method: "POST",
      data: { featured_media: att.id },
    });
    // Next request: init migration converts _thumbnail_id -> remote meta.
    const state = await window.wp.apiFetch({
      path: `/stanpress/v1/featured-image?post_id=${id}`,
    });
    const kept = await window.wp.apiFetch({ path: `/wp/v2/media/${att.id}` })
      .catch(() => null);
    const health = await window.wp.apiFetch({ path: "/stanpress/v1/health" });
    return { attId: att.id, state, kept: Boolean(kept), migration: health.remote_attachment_migration };
  }, { id: postId, pngB64: PNG.toString("base64") });
  log(`legacy migration: ${JSON.stringify(legacy)}`);
  evidence.checks.legacyMigrationConverted =
    legacy.state.is_remote === true &&
    legacy.state.remote_url === "https://archive.org/download/qa-beach-day/legacy.jpg" &&
    legacy.state.attachment_id === 0 &&
    (legacy.migration?.converted_total ?? 0) >= 1;
  evidence.checks.legacyAttachmentKept = legacy.kept === true;

  evidence.pass = Object.values(evidence.checks).every(Boolean);
  log(`checks: ${JSON.stringify(evidence.checks)}`);
}

main()
  .catch((err) => { evidence.error = err.message; log(`ERROR: ${err.stack}`); })
  .finally(async () => {
    writeEvidence();
    await browser?.close().catch(() => {});
    for (const s of servers) s.close();
    log(evidence.pass ? "PASS" : "FAIL");
    process.exit(evidence.pass ? 0 : 1);
  });

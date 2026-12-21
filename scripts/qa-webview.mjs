#!/usr/bin/env node
// QA WebView (round 3): proves the SHIPPING boot path offline — host UI
// (dist/, as served by Tauri in the real app) + self-hosted Playground
// bundle served exactly like the Rust loopback server
// (http://127.0.0.1:5400/remote.html, CORP/ACAO, no COOP/COEP, wasm MIME),
// with every other external request blocked and recorded. If Gutenberg
// + the StanPress sidebar come up under those conditions, the bundle
// needs no playground.wordpress.net / wordpress.org at runtime.
// GPL-2.0-or-later.
//
// Usage:
//   npm run build                      # produces dist/
//   node scripts/qa-webview.mjs [--bundle <dir>] [--dist <dir>]
//                               [--out <dir>] [--timeout-ms <n>]
//
// Defaults: --bundle src-tauri/resources/playground  --dist dist
//           --out qa/webview  --timeout-ms 300000
//
// Prereqs: qa/tools/node_modules/playwright-core + headless Chromium in
// qa/tools/browsers (see scripts/qa-screenshots.mjs header). No other deps.
//
// Evidence: <out>/evidence.json, <out>/editor-host.png,
//           <out>/editor-gutenberg.png
// Exit 0 only if Gutenberg + StanPress sidebar checks pass AND zero
// external requests were allowed through (mocked api.github.com and the
// two loopback origins excepted). Blocked external URLs are recorded in
// evidence.json for a human to judge — a blocked playground.wordpress.net
// or wordpress.org request that the boot actually needed would show up
// there AND (presumably) break the Gutenberg check.

import { createServer } from "node:http";
import { createReadStream, existsSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const HOST_PORT = 47820; // host UI (dist/) — Tauri origin stand-in
const BUNDLE_PORT = 5400; // bundled Playground — Rust loopback stand-in
const HOST_ORIGIN = `http://127.0.0.1:${HOST_PORT}`;
const BUNDLE_ORIGIN = `http://127.0.0.1:${BUNDLE_PORT}`;
const REMOTE_URL = `${BUNDLE_ORIGIN}/remote.html`;

/* ------------------------------------------------------------------ */
/* Args                                                                */
/* ------------------------------------------------------------------ */

function parseArgs(argv) {
  const opts = {
    bundle: join(root, "src-tauri/resources/playground"),
    dist: join(root, "dist"),
    out: join(root, "qa/webview"),
    timeoutMs: 300_000,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`${a} needs a value`);
      return argv[++i];
    };
    if (a === "--bundle") opts.bundle = resolve(root, next());
    else if (a === "--dist") opts.dist = resolve(root, next());
    else if (a === "--out") opts.out = resolve(root, next());
    else if (a === "--timeout-ms") {
      opts.timeoutMs = Number(next());
      if (!Number.isFinite(opts.timeoutMs) || opts.timeoutMs <= 0)
        throw new Error("--timeout-ms must be a positive number");
    } else if (a === "--help" || a === "-h") {
      console.log(
        "Usage: node scripts/qa-webview.mjs [--bundle <dir>] [--dist <dir>] " +
          "[--out <dir>] [--timeout-ms <n>]",
      );
      process.exit(0);
    } else throw new Error(`Unknown argument: ${a} (try --help)`);
  }
  return opts;
}

const opts = parseArgs(process.argv.slice(2));
mkdirSync(opts.out, { recursive: true });

const t0 = Date.now();
const log = (msg) =>
  console.log(`[${new Date().toISOString()}] [+${((Date.now() - t0) / 1000).toFixed(1)}s] ${msg}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ------------------------------------------------------------------ */
/* Evidence accumulator (written even on failure)                      */
/* ------------------------------------------------------------------ */

const evidence = {
  pass: false,
  startedAt: new Date(t0).toISOString(),
  finishedAt: null,
  bundleDir: opts.bundle,
  distDir: opts.dist,
  hostUrl: `${HOST_ORIGIN}/`,
  remoteUrl: REMOTE_URL,
  timeoutMs: opts.timeoutMs,
  checks: {
    bundlePresent: false,
    distPresent: false,
    hostLoaded: false,
    githubConnected: false,
    pulled: false,
    playgroundFramePresent: false,
    remoteFrameLoaded: false,
    scopeFramePresent: false,
    gutenbergEditor: false,
    stanpressSidebar: false,
    hostReportsReady: false,
    crossOriginIsolated: false,
    serviceWorkerRegistered: false,
    zeroExternalAllowed: false,
    sLogoAdminBar: false,
    dashboardWidget: false,
    officialEditorStatement: false,
    nativeStanPressScreen: false,
    sLogoLogin: false,
  },
  error: null,
  warnings: [],
  externalRequestsBlocked: [],
  externalRequestsAllowed: [],
  mockedGithubRequests: [],
  consoleErrors: [],
  pageErrors: [],
  failedRequests: [],
  frames: [],
  crossOriginIsolatedRemote: null, // true | false | null (unreadable)
  serviceWorkerRegistrations: [], // [{frameUrl, scope, scriptURL}]
  bootErrorText: null,
  timingsMs: {},
};

function writeEvidence() {
  evidence.finishedAt = new Date().toISOString();
  evidence.timingsMs.total = Date.now() - t0;
  const path = join(opts.out, "evidence.json");
  writeFileSync(path, JSON.stringify(evidence, null, 2) + "\n");
  log(`evidence written: ${path}`);
  return path;
}

const pushCapped = (arr, value, cap = 300) => {
  if (arr.length < cap && !arr.includes(value)) arr.push(value);
};

/* ------------------------------------------------------------------ */
/* Static servers                                                      */
/* ------------------------------------------------------------------ */

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".wasm": "application/wasm",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".zip": "application/zip",
  ".gz": "application/gzip",
  ".dat": "application/octet-stream",
  ".bin": "application/octet-stream",
  ".php": "text/plain; charset=utf-8",
};

// EXACT header set of the Rust loopback server (src-tauri/src/lib.rs
// ISOLATION_HEADERS), sent on every bundle response including errors.
const BUNDLE_HEADERS = {
  // No COOP/COEP — mirrors Rust server; COEP blocks the scope iframe.
  "Cross-Origin-Resource-Policy": "cross-origin",
  "Access-Control-Allow-Origin": "*",
  "Cache-Control": "no-cache",
  Connection: "close",
};

function serveStatic(dir, { headers = {}, spaFallback = false } = {}) {
  return createServer((req, res) => {
    const sendText = (status, body) => {
      res.writeHead(status, {
        "Content-Type": "text/plain; charset=utf-8",
        "Content-Length": Buffer.byteLength(body),
        ...headers,
      });
      res.end(req.method === "HEAD" ? undefined : body);
    };
    if (req.method !== "GET" && req.method !== "HEAD") {
      sendText(405, "method not allowed");
      return;
    }
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(req.url, "http://127.0.0.1").pathname);
    } catch {
      sendText(400, "bad request");
      return;
    }
    // Path-traversal guard: resolved file must stay under dir.
    let filePath = resolve(dir, `.${pathname}`);
    if (filePath !== dir && !filePath.startsWith(dir + sep)) {
      sendText(403, "forbidden");
      return;
    }
    try {
      if (existsSync(filePath) && statSync(filePath).isDirectory())
        filePath = join(filePath, "index.html");
    } catch {
      /* fall through to 404 handling */
    }
    if (!existsSync(filePath) || !statSync(filePath).isFile()) {
      if (spaFallback) filePath = join(dir, "index.html");
      else {
        sendText(404, "not found");
        return;
      }
    }
    const size = statSync(filePath).size;
    const type = MIME[extname(filePath).toLowerCase()] ?? "application/octet-stream";
    // Single-range support, mirroring the Rust server (206 + Content-Range).
    let start = 0;
    let end = size - 1;
    let status = 200;
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? "");
    if (range && size > 0 && (range[1] !== "" || range[2] !== "")) {
      if (range[1] === "") {
        start = Math.max(0, size - Number(range[2]));
      } else {
        start = Number(range[1]);
        if (range[2] !== "") end = Math.min(end, Number(range[2]));
      }
      if (start > end || start >= size) {
        res.writeHead(416, { "Content-Range": `bytes */${size}`, ...headers });
        res.end();
        return;
      }
      status = 206;
    }
    const bodyLen = size === 0 ? 0 : end - start + 1;
    res.writeHead(status, {
      "Content-Type": type,
      "Content-Length": bodyLen,
      "Accept-Ranges": "bytes",
      ...(status === 206 ? { "Content-Range": `bytes ${start}-${end}/${size}` } : {}),
      ...headers,
    });
    if (req.method === "HEAD" || bodyLen === 0) {
      res.end();
      return;
    }
    createReadStream(filePath, { start, end }).pipe(res);
  });
}

function listen(server, port, label) {
  return new Promise((resolvePromise, reject) => {
    server.once("error", (err) =>
      reject(new Error(`${label} server on 127.0.0.1:${port} failed: ${err.message}`)),
    );
    server.listen(port, "127.0.0.1", () => {
      log(`${label} server listening on http://127.0.0.1:${port}/`);
      resolvePromise();
    });
  });
}

/* ------------------------------------------------------------------ */
/* Mock GitHub API: one-page static site                               */
/* ------------------------------------------------------------------ */

const QA_SITE = {
  id: "qa-site",
  name: "QA Static Site",
  owner: "qa-owner",
  repo: "qa-site",
  branch: "main",
};
const QA_HEAD_SHA = "0123456789abcdef0123456789abcdef01234567";
const QA_INDEX_HTML = [
  "<!doctype html>",
  '<html lang="en">',
  "<head><meta charset=\"utf-8\"><title>QA Static Site</title></head>",
  "<body>",
  "<h1>QA Static Site</h1>",
  "<p>One-page static site served by the qa-webview GitHub mock.</p>",
  "</body>",
  "</html>",
  "",
].join("\n");

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Accept, Content-Type, X-GitHub-Api-Version",
};

async function handleGithubMock(route, url) {
  const req = route.request();
  const path = url.pathname;
  pushCapped(evidence.mockedGithubRequests, `${req.method()} ${url.href}`);
  if (req.method() === "OPTIONS") {
    // Authorization header => CORS preflight before every API call.
    await route.fulfill({ status: 204, headers: CORS_HEADERS, body: "" });
    return;
  }
  const json = (status, body) =>
    route.fulfill({
      status,
      headers: { ...CORS_HEADERS, "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify(body),
    });

  if (path === "/user") {
    // validatePat / getMe. No avatar_url/html_url: an avatar <img> would
    // be an external request and pollute the offline proof.
    await json(200, { id: 424242, login: "qa-stanpress", name: "QA StanPress", email: null });
  } else if (path === "/graphql") {
    let payload;
    try {
      payload = JSON.parse(req.postData() ?? "{}");
    } catch {
      await json(400, { errors: [{ message: "Invalid QA GraphQL request" }] });
      return;
    }
    const aliases = [...String(payload.query ?? "").matchAll(/\b(f\d+)\s*:\s*object\s*\(oid:\s*"([0-9a-f]+)"\)/gi)]
      .map((match) => match[1]);
    if (aliases.length === 0) {
      await json(400, { errors: [{ message: "No blob fields in QA GraphQL request" }] });
      return;
    }
    const repository = Object.fromEntries(
      aliases.map((alias) => [alias, { text: QA_INDEX_HTML, isBinary: false }]),
    );
    await json(200, { data: { repository } });
  } else if (/^\/repos\/[^/]+\/[^/]+\/git\/ref\/heads\/.+$/.test(path)) {
    await json(200, {
      ref: `refs/heads/${QA_SITE.branch}`,
      object: { sha: QA_HEAD_SHA, type: "commit" },
    });
  } else if (/^\/repos\/[^/]+\/[^/]+\/git\/trees\/[^/]+$/.test(path)) {
    await json(200, {
      sha: QA_HEAD_SHA,
      truncated: false,
      tree: [
        {
          path: "index.html",
          mode: "100644",
          type: "blob",
          sha: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
          size: Buffer.byteLength(QA_INDEX_HTML),
        },
      ],
    });
  } else if (/^\/repos\/[^/]+\/[^/]+\/contents\/.+$/.test(path)) {
    await json(200, {
      name: "index.html",
      path: "index.html",
      sha: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      size: Buffer.byteLength(QA_INDEX_HTML),
      encoding: "base64",
      content: Buffer.from(QA_INDEX_HTML, "utf8").toString("base64"),
    });
  } else {
    log(`WARNING: unmocked GitHub API request (404): ${req.method()} ${url.href}`);
    evidence.warnings.push(`Unmocked GitHub API request: ${req.method()} ${url.href}`);
    await json(404, { message: "Not Found (qa-webview mock)" });
  }
}

/* ------------------------------------------------------------------ */
/* Frame inspection                                                    */
/* ------------------------------------------------------------------ */

// Runs inside a frame (Playwright evaluate crosses origins via CDP).
async function inspectFrame(frame) {
  const info = {
    url: frame.url(),
    editorDom: false,
    stanpressText: false,
    staticSiteText: false,
    stanpressSidebarOpen: false,
    welcomeGuide: false,
    crossOriginIsolated: null,
    serviceWorkers: [],
    bodyTextSample: "",
  };
  try {
    const got = await frame.evaluate(async () => {
      const editorSelectors = [
        ".block-editor",
        ".edit-post-layout",
        ".editor-header",
        ".block-editor-block-list__layout",
        'iframe[name="editor-canvas"]',
      ];
      const text = document.body?.innerText ?? "";
      const stanpressSidebarOpen = [...document.querySelectorAll(".interface-complementary-area")].some((panel) => {
        const style = getComputedStyle(panel);
        const rect = panel.getBoundingClientRect();
        const panelText = panel.innerText ?? "";
        return (
          style.display !== "none" &&
          style.visibility !== "hidden" &&
          panel.getAttribute("aria-hidden") !== "true" &&
          rect.width > 0 &&
          rect.height > 0 &&
          panelText.includes("Static site") &&
          panelText.includes("Save path") &&
          panelText.includes("Export HTML")
        );
      });
      let sw = [];
      try {
        const regs = (await navigator.serviceWorker?.getRegistrations?.()) ?? [];
        sw = regs.map((r) => ({
          scope: r.scope,
          scriptURL: r.active?.scriptURL ?? r.installing?.scriptURL ?? r.waiting?.scriptURL ?? null,
        }));
      } catch {
        sw = [];
      }
      return {
        editorDom: editorSelectors.some((s) => document.querySelector(s)),
        stanpressText: text.includes("StanPress"),
        staticSiteText: text.includes("Static site"),
        stanpressSidebarOpen,
        choosePattern: text.includes("Choose a pattern"),
        welcomeGuide: text.includes("Welcome to the editor"),
        crossOriginIsolated:
          typeof window.crossOriginIsolated === "boolean" ? window.crossOriginIsolated : null,
        serviceWorkers: sw,
        bodyTextSample: text.slice(0, 500),
      };
    });
    Object.assign(info, got);
  } catch {
    /* frame navigating / detached — next poll retries */
  }
  return info;
}

const isScopeUrl = (u) => {
  try {
    return decodeURIComponent(u).includes("scope:stanpress-beyond");
  } catch {
    return u.includes("scope:stanpress-beyond") || u.includes("scope%3Astanpress-beyond");
  }
};

/* ------------------------------------------------------------------ */
/* Main                                                                */
/* ------------------------------------------------------------------ */

let browser = null;
let hostServer = null;
let bundleServer = null;
let page = null;

async function screenshot(name) {
  if (!page) return;
  try {
    await page.screenshot({ path: join(opts.out, name), fullPage: true });
    log(`screenshot: ${join(opts.out, name)}`);
  } catch (err) {
    log(`WARNING: screenshot ${name} failed: ${err.message}`);
  }
}

async function main() {
  log(`qa-webview starting (bundle=${opts.bundle} dist=${opts.dist} out=${opts.out})`);

  /* ---- preflight: graceful failure when bundle/dist not staged ---- */
  evidence.checks.bundlePresent =
    existsSync(join(opts.bundle, "remote.html")) &&
    statSync(join(opts.bundle, "remote.html")).isFile();
  evidence.checks.distPresent =
    existsSync(join(opts.dist, "index.html")) && statSync(join(opts.dist, "index.html")).isFile();
  if (!evidence.checks.bundlePresent) {
    throw new Error(
      `Playground bundle not staged: ${join(opts.bundle, "remote.html")} does not exist. ` +
        `Stage the self-hosted bundle first (or pass --bundle <dir>). ` +
        `Refusing to fall back to playground.wordpress.net — that would not prove offline boot.`,
    );
  }
  if (!evidence.checks.distPresent) {
    throw new Error(
      `Host UI build missing: ${join(opts.dist, "index.html")} does not exist. Run \`npm run build\` first (or pass --dist <dir>).`,
    );
  }
  log("preflight OK: bundle remote.html + dist index.html present");

  /* ---- servers ---- */
  bundleServer = serveStatic(opts.bundle, { headers: BUNDLE_HEADERS });
  hostServer = serveStatic(opts.dist, { spaFallback: true });
  await listen(bundleServer, BUNDLE_PORT, "bundle");
  await listen(hostServer, HOST_PORT, "host");

  /* ---- browser (playwright-core from qa/tools, no new deps) ---- */
  process.env.PLAYWRIGHT_BROWSERS_PATH ??= join(root, "qa/tools/browsers");
  const pwPath = join(root, "qa/tools/node_modules/playwright-core/index.mjs");
  if (!existsSync(pwPath))
    throw new Error(`playwright-core not found at ${pwPath} (cd qa/tools && npm i playwright-core)`);
  const { chromium } = await import(pathToFileURL(pwPath).href);
  const shellExe = join(
    root,
    "qa/tools/browsers/chromium_headless_shell-1260/chrome-headless-shell-linux64/chrome-headless-shell",
  );
  browser = await chromium.launch({
    ...(existsSync(shellExe) ? { executablePath: shellExe } : {}),
    args: ["--no-sandbox"],
  });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    serviceWorkers: "allow",
  });

  /* ---- route interception: loopback + data:/blob: + GitHub mock ---- */
  const seenExternal = new Set(); // every external http(s) request observed
  await context.route("**/*", async (route) => {
    const url = route.request().url();
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      await route.abort("blockedbyclient").catch(() => {});
      return;
    }
    if (
      parsed.protocol === "data:" ||
      parsed.protocol === "blob:" ||
      parsed.protocol === "about:" ||
      (parsed.hostname === "127.0.0.1" &&
        (parsed.port === String(HOST_PORT) || parsed.port === String(BUNDLE_PORT)))
    ) {
      await route.continue().catch(() => {});
      return;
    }
    if (parsed.hostname === "api.github.com") {
      await handleGithubMock(route, parsed).catch((err) =>
        log(`WARNING: GitHub mock failed for ${url}: ${err.message}`),
      );
      return;
    }
    // Everything else (wordpress.org, playground.wordpress.net,
    // downloads.wordpress.org, gravatar, fonts, …): block + record.
    pushCapped(evidence.externalRequestsBlocked, url);
    log(`BLOCKED external request: ${route.request().method()} ${url}`);
    await route.abort("blockedbyclient").catch(() => {});
  });

  page = await context.newPage();
  page.on("console", (m) => {
    if (m.type() === "error") pushCapped(evidence.consoleErrors, m.text());
  });
  page.on("pageerror", (e) => pushCapped(evidence.pageErrors, e.message));
  page.on("requestfailed", (r) =>
    pushCapped(evidence.failedRequests, `${r.url()} (${r.failure()?.errorText ?? "?"})`),
  );
  // Independent witness: any external http(s) request that shows up here
  // but was neither blocked by routing nor the GitHub mock was ALLOWED
  // (e.g. a service-worker fetch bypassing route interception) => fail.
  page.on("request", (r) => {
    try {
      const u = new URL(r.url());
      if (
        (u.protocol === "http:" || u.protocol === "https:") &&
        u.hostname !== "127.0.0.1" &&
        u.hostname !== "api.github.com"
      )
        seenExternal.add(r.url());
    } catch {
      /* non-URL request */
    }
  });
  page.on("websocket", (ws) => {
    try {
      const u = new URL(ws.url());
      if (u.hostname !== "127.0.0.1") {
        seenExternal.add(ws.url());
        pushCapped(evidence.externalRequestsBlocked, `websocket ${ws.url()}`);
        log(`WARNING: external websocket observed (not route-blockable): ${ws.url()}`);
      }
    } catch {
      /* ignore */
    }
  });

  await context.addInitScript(
    ({ remoteUrl, site }) => {
      window.__STANPRESS_PLAYGROUND_REMOTE_URL__ = remoteUrl;
      try {
        localStorage.setItem("stanpress-beyond:sites", JSON.stringify([site]));
      } catch {
        /* storage unavailable — UI will show "No site selected" and checks fail honestly */
      }
    },
    { remoteUrl: REMOTE_URL, site: QA_SITE },
  );

  /* ---- drive host UI (labels grounded in src/components/*) ---- */
  const navButton = (label) =>
    page.locator("nav.sidebar button.nav-item").filter({ hasText: label }).first();

  log(`navigating to host UI ${HOST_ORIGIN}/`);
  await page.goto(`${HOST_ORIGIN}/`, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await navButton("GitHub").waitFor({ state: "visible", timeout: 30_000 });
  evidence.checks.hostLoaded = true;
  evidence.timingsMs.hostLoaded = Date.now() - t0;
  log("host UI loaded (sidebar visible)");

  // GitHub screen (Sidebar label "GitHub"; PAT form lives in the
  // collapsed "Advanced — token sign-in and app settings" <details>).
  await navButton("GitHub").click();
  await page
    .locator("summary", { hasText: "Advanced — token sign-in" })
    .first()
    .click({ timeout: 15_000 });
  await page.locator("#github-pat").waitFor({ state: "visible", timeout: 15_000 });
  await page.locator("#github-pat").fill("github_pat_qa_fake_token");
  await page.getByRole("button", { name: "Connect with token", exact: true }).click();
  await page
    .getByText("Connected — ready to pull and push")
    .first()
    .waitFor({ state: "visible", timeout: 30_000 });
  evidence.checks.githubConnected = true;
  log("GitHub PAT connect OK (mocked api.github.com/user)");

  // Editor screen (pull starts Playground automatically; WordPress opens
  // on its Pages list, where Add Page launches Gutenberg).
  await navButton("Editor").click();
  const pullNow = page.getByRole("button", { name: "Pull site now", exact: true });
  const pullSite = page.getByRole("button", { name: "Pull site", exact: true });
  await pullNow.or(pullSite).first().waitFor({ state: "visible", timeout: 15_000 });
  const pullStart = Date.now();
  const bootStart = pullStart;
  if (await pullNow.isVisible().catch(() => false)) await pullNow.click();
  else await pullSite.click();
  await page.getByText(/WordPress ready —/).first().waitFor({ state: "visible", timeout: 120_000 });
  evidence.checks.pulled = true;
  evidence.timingsMs.pull = Date.now() - pullStart;
  log(`pull + WordPress import OK in ${evidence.timingsMs.pull}ms; Pages admin is ready`);
  await screenshot("editor-host.png");

  evidence.checks.playgroundFramePresent =
    (await page.locator("iframe.playground-frame").count()) > 0;

  /* ---- boot Playground, poll nested frames ---- */
  log("Playground auto-started after pull; polling for remote/scope frames + editor DOM…");

  let sidebarToggleClicked = false;
  let patternDismissed = false;
  let gutenbergLaunchRequested = false;
  const deadline = bootStart + opts.timeoutMs;
  let lastProgressLog = 0;
  while (Date.now() < deadline) {
    const frames = page.frames();
    evidence.frames = frames.map((f) => f.url());
    const infos = [];
    for (const frame of frames) infos.push(await inspectFrame(frame));

    const remote = infos.find((i) => i.url.startsWith(`${BUNDLE_ORIGIN}/remote.html`));
    if (remote && !evidence.checks.remoteFrameLoaded) {
      evidence.checks.remoteFrameLoaded = true;
      evidence.timingsMs.bootToRemoteFrame = Date.now() - bootStart;
      log(`remote.html frame loaded: ${remote.url}`);
    }
    if (remote && remote.crossOriginIsolated !== null)
      evidence.crossOriginIsolatedRemote = remote.crossOriginIsolated;

    const scope = infos.find((i) => isScopeUrl(i.url));
    if (scope && !evidence.checks.scopeFramePresent) {
      evidence.checks.scopeFramePresent = true;
      evidence.timingsMs.bootToScopeFrame = Date.now() - bootStart;
      log(`nested WP scope frame present: ${scope.url}`);
    }

    const wpFrame = frames.find((f) => isScopeUrl(f.url()));
    if (wpFrame && !gutenbergLaunchRequested) {
      const addPage = wpFrame.getByRole("link", { name: "Add Page", exact: true }).first();
      if ((await addPage.count().catch(() => 0)) > 0) {
        gutenbergLaunchRequested = true;
        await addPage.click({ timeout: 10_000 }).catch((err) =>
          evidence.warnings.push(`Could not open Gutenberg from Add Page: ${err.message}`),
        );
        log("opened Add Page from WordPress Pages admin to exercise Gutenberg");
      }
    }

    if (infos.some((i) => i.editorDom) && !evidence.checks.gutenbergEditor) {
      evidence.checks.gutenbergEditor = true;
      evidence.timingsMs.bootToGutenberg = Date.now() - bootStart;
      log("Gutenberg editor DOM detected in a frame");
    }
    if (
      infos.some(
        (i) =>
          (i.url.startsWith(BUNDLE_ORIGIN) || isScopeUrl(i.url)) &&
          i.stanpressSidebarOpen,
      ) &&
      !evidence.checks.stanpressSidebar
    ) {
      evidence.checks.stanpressSidebar = true;
      evidence.timingsMs.bootToStanPress = Date.now() - bootStart;
      log("StanPress editor sidebar open with Static site controls visible");
    }

    // Service-worker registrations across all frames (dedupe by scope).
    const swByScope = new Map(evidence.serviceWorkerRegistrations.map((r) => [r.scope, r]));
    for (const info of infos)
      for (const reg of info.serviceWorkers)
        if (reg.scope) swByScope.set(reg.scope, { frameUrl: info.url, ...reg });
    evidence.serviceWorkerRegistrations = [...swByScope.values()];

    // Host-side boot state text (EditorScreen playground bar / banner).
    const hostText = await page
      .locator("body")
      .innerText()
      .catch(() => "");
    if (hostText.includes("Gutenberg ready.") || hostText.includes("WordPress ready —"))
      evidence.checks.hostReportsReady = true;
    if (hostText.includes("Could not boot WordPress Playground") && !evidence.bootErrorText) {
      const banner = await page
        .locator(".banner, [role='alert']")
        .first()
        .innerText()
        .catch(() => "");
      evidence.bootErrorText = banner || "Could not boot WordPress Playground";
      log(`WARNING: host reports boot error: ${evidence.bootErrorText.slice(0, 300)}`);
    }

    if (evidence.checks.gutenbergEditor && evidence.checks.stanpressSidebar) break;

    // One-shot helpers once the editor is up: dismiss the starter
    // pattern or welcome-tour modal, then open the StanPress sidebar.
    const editorFrame = frames.find((f) => isScopeUrl(f.url()));
    if (editorFrame && evidence.checks.gutenbergEditor) {
      const wpInfo = infos.find((i) => i.url === editorFrame.url());
      if ((wpInfo?.choosePattern || wpInfo?.welcomeGuide) && !patternDismissed) {
        patternDismissed = true;
        const guide = editorFrame
          .locator('[role="dialog"]')
          .filter({ hasText: /Choose a pattern|Welcome to the editor/i })
          .first();
        const close = guide.getByRole("button", { name: /close/i }).first();
        if ((await close.count().catch(() => 0)) > 0) {
          await close.click({ timeout: 5_000 }).catch(() => {});
        } else {
          await editorFrame.locator("body").press("Escape").catch(() => {});
        }
        log("dismissed Gutenberg onboarding modal");
      } else if (!evidence.checks.stanpressSidebar && !sidebarToggleClicked) {
        const toggle = editorFrame.getByRole("button", { name: /StanPress Beyond/i }).first();
        if ((await toggle.count().catch(() => 0)) > 0) {
          sidebarToggleClicked = true;
          await toggle.click({ timeout: 5_000 }).catch(() => {});
          log("clicked StanPress sidebar toggle in WP frame");
        }
      }
    }

    if (Date.now() - lastProgressLog > 15_000) {
      lastProgressLog = Date.now();
      log(
        `…boot poll: frames=${evidence.frames.length} remote=${evidence.checks.remoteFrameLoaded} ` +
          `scope=${evidence.checks.scopeFramePresent} gutenberg=${evidence.checks.gutenbergEditor} ` +
          `stanpress=${evidence.checks.stanpressSidebar} blockedExternal=${evidence.externalRequestsBlocked.length}`,
      );
    }
    await sleep(2_000);
  }

  // Let late external requests / SW registrations surface before judging.
  await sleep(3_000);
  evidence.frames = page.frames().map((f) => f.url());
  for (const frame of page.frames()) {
    const info = await inspectFrame(frame);
    if (info.url.startsWith(`${BUNDLE_ORIGIN}/remote.html`) && info.crossOriginIsolated !== null)
      evidence.crossOriginIsolatedRemote = info.crossOriginIsolated;
    for (const reg of info.serviceWorkers)
      if (
        reg.scope &&
        !evidence.serviceWorkerRegistrations.some((r) => r.scope === reg.scope)
      )
        evidence.serviceWorkerRegistrations.push({ frameUrl: info.url, ...reg });
  }
  evidence.checks.crossOriginIsolated = evidence.crossOriginIsolatedRemote === true;
  evidence.checks.serviceWorkerRegistered = evidence.serviceWorkerRegistrations.length > 0;

  await screenshot("editor-gutenberg.png");

  /* ---- wp-admin branding: S logo, dashboard widget, native screen ---- */
  if (evidence.checks.gutenbergEditor) {
    try {
      const wpFrame = page.frames().find((f) => isScopeUrl(f.url()));
      if (wpFrame) {
        const scopeBase = wpFrame.url().split("/wp-admin/")[0].split("?")[0];
        const statement =
          "StanPress Beyond is the official Website Editor of STANBEYOND, " +
          "The Stanley Garland Citizen, The Stanley Garland Ministry, and TreganFilms.";
        await wpFrame.goto(`${scopeBase}/wp-admin/index.php`, {
          waitUntil: "domcontentloaded",
          timeout: 60_000,
        });
        await wpFrame
          .locator("#stanpress_beyond_official_editor")
          .waitFor({ state: "visible", timeout: 30_000 })
          .catch(() => {});
        const dash = await wpFrame.evaluate((stmt) => ({
          sLogo: !!document.querySelector("#wp-admin-bar-stanpress-logo img, #wp-admin-bar-stanpress-logo .stanpress-logo"),
          wpLogo: !!document.querySelector("#wp-admin-bar-wp-logo"),
          widget: !!document.querySelector("#stanpress_beyond_official_editor"),
          statement: (document.body?.innerText ?? "").includes(stmt),
        }), statement);
        evidence.checks.sLogoAdminBar = dash.sLogo && !dash.wpLogo;
        evidence.checks.dashboardWidget = dash.widget;
        evidence.checks.officialEditorStatement = dash.statement;
        log(`wp-admin dashboard: sLogo=${dash.sLogo} wpLogo=${dash.wpLogo} widget=${dash.widget} statement=${dash.statement}`);
        await screenshot("wp-admin-dashboard.png");

        await wpFrame.goto(`${scopeBase}/wp-admin/stanpress.php`, {
          waitUntil: "domcontentloaded",
          timeout: 60_000,
        });
        const nativeText = await wpFrame.locator("body").innerText().catch(() => "");
        evidence.checks.nativeStanPressScreen =
          nativeText.includes("StanPress Beyond") && nativeText.includes(statement);
        log(`native StanPress screen: ${evidence.checks.nativeStanPressScreen}`);
        await screenshot("wp-admin-stanpress-native.png");

        await wpFrame.goto(`${scopeBase}/wp-login.php`, {
          waitUntil: "domcontentloaded",
          timeout: 60_000,
        });
        evidence.checks.sLogoLogin = await wpFrame.evaluate(() =>
          [...document.querySelectorAll("img")].some((i) =>
            (i.getAttribute("src") ?? "").includes("stanpress-logo"),
          ) ||
          getComputedStyle(document.querySelector("#login h1 a") ?? document.body)
            .backgroundImage.includes("stanpress-logo"),
        ).catch(() => false);
        log(`login S logo: ${evidence.checks.sLogoLogin}`);
        await screenshot("wp-login.png");
      }
    } catch (e) {
      evidence.warnings.push(`wp-admin branding checks errored: ${e.message}`);
      log(`WARNING: wp-admin branding checks errored: ${e.message}`);
    }
  }

  /* ---- verdict ---- */
  const blockedSet = new Set(evidence.externalRequestsBlocked);
  evidence.externalRequestsAllowed = [...seenExternal].filter((u) => !blockedSet.has(u));
  evidence.checks.zeroExternalAllowed = evidence.externalRequestsAllowed.length === 0;

  const wpOrgBlocked = evidence.externalRequestsBlocked.filter((u) =>
    /playground\.wordpress\.net|wordpress\.org/.test(u),
  );
  if (wpOrgBlocked.length > 0)
    evidence.warnings.push(
      `${wpOrgBlocked.length} blocked request(s) to playground.wordpress.net/wordpress.org — ` +
        `judge whether boot needed them (see externalRequestsBlocked).`,
    );

  evidence.pass =
    evidence.checks.gutenbergEditor &&
    evidence.checks.stanpressSidebar &&
    evidence.checks.zeroExternalAllowed &&
    evidence.checks.sLogoAdminBar &&
    evidence.checks.dashboardWidget &&
    evidence.checks.officialEditorStatement &&
    evidence.checks.nativeStanPressScreen;

  log(
    `checks: ${Object.entries(evidence.checks)
      .map(([k, v]) => `${k}=${v}`)
      .join(" ")}`,
  );
  log(
    `external blocked=${evidence.externalRequestsBlocked.length} allowed=${evidence.externalRequestsAllowed.length} ` +
      `crossOriginIsolatedRemote=${evidence.crossOriginIsolatedRemote} ` +
      `serviceWorkers=${evidence.serviceWorkerRegistrations.length}`,
  );
  if (!evidence.pass && !evidence.error) {
    evidence.error =
      `FAIL: gutenbergEditor=${evidence.checks.gutenbergEditor} ` +
      `stanpressSidebar=${evidence.checks.stanpressSidebar} ` +
      `zeroExternalAllowed=${evidence.checks.zeroExternalAllowed}` +
      (evidence.bootErrorText ? ` bootError="${evidence.bootErrorText.slice(0, 300)}"` : "");
  }
  log(evidence.pass ? "PASS: offline Gutenberg + StanPress boot proven" : `FAIL: ${evidence.error}`);
}

let exitCode = 1;
try {
  await main();
  exitCode = evidence.pass ? 0 : 1;
} catch (err) {
  evidence.error = err.message;
  log(`ERROR: ${err.message}`);
  await screenshot("editor-gutenberg.png").catch(() => {});
  exitCode = 1;
} finally {
  writeEvidence();
  await browser?.close().catch(() => {});
  hostServer?.close();
  bundleServer?.close();
}
process.exit(exitCode);

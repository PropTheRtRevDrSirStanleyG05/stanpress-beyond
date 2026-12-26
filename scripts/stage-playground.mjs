#!/usr/bin/env node
/**
 * StanPress Beyond — stage the self-hosted WordPress Playground bundle.
 *
 * Shipping mechanism (docs/research-notes.md §1): build the Playground
 * browser website from pinned upstream source (tag matching the pinned
 * @wp-playground/client), replace the bundled WordPress data file for
 * WP 7.2 with the StanPress patched core (native patchset, NOT a
 * plugin), trim unused PHP/WP version data, and copy the result into
 * src-tauri/resources/playground/. The Tauri app serves that folder
 * from the Rust loopback server (127.0.0.1:5400) and boots
 * remote.html from there — fully offline, no playground.wordpress.net.
 *
 * Usage:
 *   node scripts/stage-playground.mjs [--check] [--no-trim]
 *        [--out <dir>] [--cache <dir>] [--skip-build]
 *
 *   --check      validate pins/inputs only (CI-fast, no clone/build)
 *   --skip-build reuse an existing website build in the cache checkout
 *   --no-trim    keep data files for every PHP/WP version (huge)
 *
 * Copyright (C) 2026 Stanley Garland
 * GPL-2.0-or-later.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// --- Pins (keep in sync with VERSIONS.md / package.json) -----------------
export const PLAYGROUND_TAG = "v3.1.72"; // == @wp-playground/client 3.1.72
export const PLAYGROUND_REPO = "https://github.com/WordPress/wordpress-playground.git";
export const KEEP_PHP = "8.5";
export const KEEP_WP = "7.2";
/** Playground engines require npm >= 11.16; fallback pin (latest stable,
 *  verified 2026-12-26) used via npx when the system npm is older. */
export const NPM_FALLBACK = "12.2.3";

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const CHECK = args.includes("--check");
const TRIM = !args.includes("--no-trim");
const SKIP_BUILD = args.includes("--skip-build");
const CACHE = path.resolve(opt("--cache", path.join(ROOT, ".cache/playground")));
const SRC = path.join(CACHE, "playground-src");
const OUT = path.resolve(opt("--out", path.join(ROOT, "src-tauri/resources/playground")));

function log(...a) {
  console.log(`[stage-playground ${new Date().toISOString()}]`, ...a);
}
function fail(msg) {
  console.error(`[stage-playground] ERROR: ${msg}`);
  process.exit(1);
}
function run(cmd, cmdArgs, opts = {}) {
  log("$", cmd, cmdArgs.join(" "), opts.cwd ? `(in ${opts.cwd})` : "");
  // Windows: spawnSync of .cmd/.bat shims (npm.cmd, npx.cmd) without a
  // shell throws EINVAL since Node's CVE-2024-27980 fix. Args here are
  // fixed literals (no user input), so shell:true is safe.
  const shell = process.platform === "win32" && /\.(cmd|bat)$/i.test(cmd);
  const r = spawnSync(cmd, cmdArgs, { stdio: "inherit", shell, ...opts });
  if (r.error) fail(`${cmd} ${cmdArgs.join(" ")} failed to start: ${r.error.message}`);
  if (r.status !== 0) fail(`${cmd} ${cmdArgs.join(" ")} exited ${r.status}`);
  return r;
}
function sha256(file) {
  return createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}
function walk(dir, base = dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, base, out);
    else if (e.isFile()) out.push(path.relative(base, full));
  }
  return out;
}
const mb = (n) => `${(n / 1024 / 1024).toFixed(1)} MB`;

function checkPins() {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  const client = pkg.dependencies?.["@wp-playground/client"];
  if (`v${client}` !== PLAYGROUND_TAG) {
    fail(
      `pin drift: @wp-playground/client is ${client} but stage script builds ${PLAYGROUND_TAG}; ` +
        `update both together (VERSIONS.md)`,
    );
  }
  const lock = JSON.parse(
    fs.readFileSync(path.join(ROOT, "wordpress/wordpress.lock.json"), "utf8"),
  );
  if (lock.version !== KEEP_WP) {
    fail(`pin drift: wordpress.lock.json is WP ${lock.version}, stage keeps WP ${KEEP_WP}`);
  }
  const major = Number(process.versions.node.split(".")[0]);
  if (major < 24) fail(`Node >= 24 required (have ${process.versions.node})`);
  log(`pins OK: Playground ${PLAYGROUND_TAG}, PHP ${KEEP_PHP}, WP ${KEEP_WP}, Node ${process.versions.node}`);
}

function ensureSource() {
  if (fs.existsSync(path.join(SRC, "package.json"))) {
    const head = spawnSync("git", ["-C", SRC, "describe", "--tags", "--exact-match"], {
      encoding: "utf8",
    });
    log(`reusing cached Playground source at ${SRC} (${(head.stdout || "").trim() || "unknown rev"})`);
    return;
  }
  fs.mkdirSync(CACHE, { recursive: true });
  // Same-origin build per the Playground handbook (host-your-own):
  // shallow clone of the pinned tag, submodules included.
  run("git", [
    "-c", "core.longpaths=true", // Windows MAX_PATH in deep monorepo trees
    "clone", "--depth", "1", "--branch", PLAYGROUND_TAG,
    "--recurse-submodules", "--shallow-submodules",
    PLAYGROUND_REPO, SRC,
  ]);
}

function npmCommand() {
  const npmBin = process.platform === "win32" ? "npm.cmd" : "npm";
  const v = spawnSync(npmBin, ["--version"], {
    encoding: "utf8",
    shell: process.platform === "win32", // .cmd shim needs a shell (EINVAL otherwise)
  });
  const ver = (v.stdout || "").trim();
  const [maj, min] = ver.split(".").map(Number);
  if (maj > 11 || (maj === 11 && min >= 16)) return { cmd: npmBin, prefix: [], env: {} };
  log(`system npm ${ver || "?"} < 11.16 (Playground engines); using npx npm@${NPM_FALLBACK}`);
  return {
    cmd: process.platform === "win32" ? "npx.cmd" : "npx",
    prefix: ["-y", `npm@${NPM_FALLBACK}`],
    // Some container filesystems reject tar chown during extraction.
    env: { npm_config_unsafe_perm: "true" },
  };
}

/**
 * Upstream build fixes applied to the disposable cache checkout:
 * playground-blueprints' declaration bundle type-check fails on
 * duplicate Chai identifiers (@vitest/expect vs @types/chai) with the
 * pinned dependency set — reproduced locally and in CI run
 * 50448796368 (all platforms). Declaration checking is not runtime
 * code; --no-check skips only that verification.
 */
function patchUpstreamBuild() {
  const proj = path.join(SRC, "packages/playground/blueprints/project.json");
  if (!fs.existsSync(proj)) return;
  const before = fs.readFileSync(proj, "utf8");
  const after = before.replace(
    "npx dts-bundle-generator -o packages/playground/blueprints/src/rollup.d.ts",
    "npx dts-bundle-generator --no-check -o packages/playground/blueprints/src/rollup.d.ts",
  );
  if (after !== before) {
    fs.writeFileSync(proj, after);
    log("patched blueprints declaration bundle to --no-check (duplicate Chai identifiers upstream)");
  }
}

function buildWebsite() {
  if (SKIP_BUILD) {
    log("--skip-build: reusing existing website build");
    return;
  }
  patchUpstreamBuild();
  const npm = npmCommand();
  const env = { ...process.env, ...npm.env };
  if (process.platform === "win32") {
    // Upstream nx targets run unix commands (mkdir -p, cp -rf); route
    // npm scripts through Git Bash when available (GH windows runners
    // ship it) instead of cmd.exe.
    const gitBash = "C:\\Program Files\\Git\\bin\\bash.exe";
    if (fs.existsSync(gitBash)) {
      env.npm_config_script_shell = gitBash;
      env.SHELL = gitBash;
      log(`windows: npm script shell -> ${gitBash}`);
    }
  }
  if (!fs.existsSync(path.join(SRC, "node_modules"))) {
    run(npm.cmd, [...npm.prefix, "ci", "--no-audit", "--no-fund"], { cwd: SRC, env });
  }
  // Same-origin build: app + WordPress from the loopback origin.
  delete env.PLAYGROUND_APP_ORIGIN;
  delete env.VITE_WORDPRESS_SITE_URL;
  run(npm.cmd, [...npm.prefix, "run", "build:website"], { cwd: SRC, env });
}

function findBundleDir() {
  const candidates = [
    path.join(SRC, "dist/packages/playground/wasm-wordpress-net"),
    path.join(SRC, "dist/packages/playground/website"),
  ];
  for (const c of candidates) {
    if (fs.existsSync(path.join(c, "remote.html"))) return c;
  }
  // Fallback: search dist for remote.html (layout drift across versions).
  const dist = path.join(SRC, "dist");
  if (fs.existsSync(dist)) {
    const hit = walk(dist).find((f) => path.basename(f) === "remote.html");
    if (hit) return path.join(dist, path.dirname(hit));
  }
  fail("website build output not found (no remote.html under dist/); build:website layout changed?");
}

/** Zip entry names via central directory scan (no deps). */
function zipEntryNames(file) {
  const buf = fs.readFileSync(file);
  const names = [];
  // Local file headers: PK\x03\x04 ... nameLen at +26, extraLen at +28.
  for (let i = 0; i + 30 < buf.length; i++) {
    if (buf[i] === 0x50 && buf[i + 1] === 0x4b && buf[i + 2] === 0x03 && buf[i + 3] === 0x04) {
      const nameLen = buf.readUInt16LE(i + 26);
      const extraLen = buf.readUInt16LE(i + 28);
      const compSize = buf.readUInt32LE(i + 18);
      names.push(buf.toString("utf8", i + 30, i + 30 + nameLen));
      // Data-descriptor zips have compSize 0 here; then just keep scanning.
      if (compSize > 0) i += 30 + nameLen + extraLen + compSize - 1;
    }
  }
  return names;
}

function assemblePatchedTree() {
  run(process.execPath, [path.join(ROOT, "wordpress/scripts/assemble.mjs")]);
  const tree = path.join(ROOT, "wordpress/build/wordpress");
  if (!fs.existsSync(path.join(tree, "wp-includes/stanpress/class-stanpress.php"))) {
    fail("assembled patched tree missing wp-includes/stanpress/class-stanpress.php");
  }
  return tree;
}

/** Parse a ustar archive (with GNU longlink) into Map<path, Buffer>. */
function readUstar(buf) {
  const files = new Map();
  let off = 0;
  let longName = null;
  const str = (a, b) => buf.toString("utf8", a, b).replace(/\0.*$/, "");
  while (off + 512 <= buf.length) {
    const name = str(off, off + 100);
    if (!name) break;
    const size = parseInt(str(off + 124, off + 136).trim() || "0", 8);
    const type = String.fromCharCode(buf[off + 156] || 48);
    const prefix = str(off + 345, off + 500);
    const data = buf.subarray(off + 512, off + 512 + size);
    if (type === "L") {
      longName = data.toString("utf8").replace(/\0.*$/, "");
    } else {
      const full = longName || (prefix ? `${prefix}/${name}` : name);
      longName = null;
      if (type === "0" || type === "\0" || type === "") files.set(full, Buffer.from(data));
      else if (type === "5") files.set(full.endsWith("/") ? full : `${full}/`, Buffer.alloc(0));
    }
    off += 512 + Math.ceil(size / 512) * 512;
  }
  return files;
}

/** Deterministic ustar writer (sorted, mtime/uid/gid 0, GNU longlink). */
function writeUstar(files) {
  const chunks = [];
  const header = (name, size, type) => {
    const h = Buffer.alloc(512);
    h.write(name.slice(0, 100), 0, "utf8");
    h.write(type === "5" ? "0000755\0" : "0000644\0", 100);
    h.write("0000000\0", 108);
    h.write("0000000\0", 116);
    h.write(size.toString(8).padStart(11, "0") + "\0", 124);
    h.write("00000000000\0", 136);
    h.write("        ", 148);
    h.write(type, 156);
    h.write("ustar\0", 257);
    h.write("00", 263);
    let sum = 0;
    for (const b of h) sum += b;
    h.write(sum.toString(8).padStart(6, "0") + "\0 ", 148);
    return h;
  };
  for (const name of [...files.keys()].sort()) {
    const data = files.get(name);
    const isDir = name.endsWith("/");
    if (name.length > 100) {
      const link = Buffer.from(name + "\0", "utf8");
      chunks.push(header("././@LongLink", link.length, "L"), link);
      const pad = (512 - (link.length % 512)) % 512;
      if (pad) chunks.push(Buffer.alloc(pad));
    }
    chunks.push(header(name, isDir ? 0 : data.length, isDir ? "5" : "0"));
    if (!isDir && data.length) {
      chunks.push(data);
      const pad = (512 - (data.length % 512)) % 512;
      if (pad) chunks.push(Buffer.alloc(pad));
    }
  }
  chunks.push(Buffer.alloc(1024));
  return Buffer.concat(chunks);
}

/**
 * Bake the StanPress patched core into the Playground source checkout
 * BEFORE the website build (the cache checkout is disposable):
 *  1. wp-7.2.tar.zst (the stripped core bundle the runtime extracts):
 *     overlay the patchset delta — wordpress/overlay/** plus the two
 *     patched core files — onto the stock bundle, preserving its
 *     prebuilt wp-config.php / SQLite placeholder / .default_theme.
 *  2. Descriptor (get-wordpress-module-details.ts): refresh the 7.2
 *     size/sha256/fileCount so runtime integrity checks match.
 *  3. Static assets (public/wp-7.2/): copy overlay JS/CSS/SVG so the
 *     sidebar + S logo are served as static files, and list them in
 *     wordpress-remote-asset-paths.
 * Refuses to proceed if the stock bundle layout is not recognised —
 * shipping stock core silently is the failure mode this prevents.
 */
function bakePatchedCoreIntoSource(patchedTree) {
  const buildsDir = path.join(SRC, "packages/playground/wordpress-builds");
  const tarPath = path.join(buildsDir, `src/wordpress/wp-${KEEP_WP}.tar.zst`);
  if (!fs.existsSync(tarPath)) fail(`stock core bundle not found: ${tarPath}`);
  if (typeof zlib.zstdDecompressSync !== "function") {
    fail("Node with native zstd (node:zlib, >= 22.15) required to bake patched core");
  }
  const stock = readUstar(zlib.zstdDecompressSync(fs.readFileSync(tarPath)));
  if (!stock.has("wp-includes/version.php")) {
    fail("stock wp tar.zst has no wp-includes/version.php — layout changed, refusing");
  }
  const delta = [];
  const overlayRoot = path.join(ROOT, "wordpress/overlay");
  for (const rel of walk(overlayRoot)) delta.push(rel.split(path.sep).join("/"));
  delta.push("wp-settings.php", "wp-admin/menu.php", "wp-includes/post-thumbnail-template.php");
  // Optional bundled Orion-Synthexis (StanPress AI) plugin (inactive by default): without
  // these delta entries the shipping bundle has no plugin to activate.
  const pluginRoot = path.join(patchedTree, "wp-content/plugins/stanpress-ai");
  if (!fs.existsSync(path.join(pluginRoot, "stanpress-ai.php"))) {
    fail("patched tree missing bundled plugin wp-content/plugins/stanpress-ai — run assembler first");
  }
  for (const rel of walk(pluginRoot)) {
    delta.push(`wp-content/plugins/stanpress-ai/${rel.split(path.sep).join("/")}`);
  }
  for (const rel of delta) {
    const src = path.join(patchedTree, rel);
    if (!fs.existsSync(src)) fail(`patched tree missing delta file ${rel}`);
    stock.set(rel, fs.readFileSync(src));
    // Ensure parent dir entries exist for new directories.
    const parts = rel.split("/").slice(0, -1);
    for (let i = 1; i <= parts.length; i++) {
      const dir = parts.slice(0, i).join("/") + "/";
      if (!stock.has(dir)) stock.set(dir, Buffer.alloc(0));
    }
  }
  const tar = writeUstar(stock);
  const compressed = zlib.zstdCompressSync(tar, {
    params: { [zlib.constants.ZSTD_c_compressionLevel]: 19, [zlib.constants.ZSTD_c_windowLog]: 25 },
  });
  fs.writeFileSync(tarPath, compressed);
  const fileCount = [...stock.keys()].filter((k) => !k.endsWith("/")).length;
  const digest = createHash("sha256").update(compressed).digest("hex");
  log(
    `baked patched core into wp-${KEEP_WP}.tar.zst: ${delta.length} delta files, ` +
      `${fileCount} files, ${mb(compressed.length)}, sha256 ${digest.slice(0, 12)}…`,
  );

  const descPath = path.join(buildsDir, "src/wordpress/get-wordpress-module-details.ts");
  let desc = fs.readFileSync(descPath, "utf8");
  const caseRe = new RegExp(
    `(case '${KEEP_WP.replace(".", "\\.")}':[\\s\\S]*?size: )\\d+(,[\\s\\S]*?sha256: ")[0-9a-f]+("[\\s\\S]*?fileCount: )\\d+`,
  );
  if (!caseRe.test(desc)) fail("could not update 7.2 descriptor (size/sha256/fileCount)");
  desc = desc.replace(caseRe, `$1${compressed.length}$2${digest}$3${fileCount}`);
  fs.writeFileSync(descPath, desc);

  // Static assets for overlay files the browser fetches directly.
  const publicDir = path.join(buildsDir, `public/wp-${KEEP_WP}`);
  const assetPathsFile = path.join(publicDir, "wordpress-remote-asset-paths");
  const listed = new Set(
    fs.existsSync(assetPathsFile)
      ? fs.readFileSync(assetPathsFile, "utf8").split("\n").map((l) => l.trim()).filter(Boolean)
      : [],
  );
  let statics = 0;
  for (const rel of delta) {
    if (!/\.(js|css|svg|png|jpg|jpeg|gif|webp|ico|woff2?)$/i.test(rel)) continue;
    const dest = path.join(publicDir, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(path.join(patchedTree, rel), dest);
    if (!listed.has(rel)) {
      fs.appendFileSync(assetPathsFile, rel + "\n");
      listed.add(rel);
    }
    statics++;
  }
  log(`static overlay assets staged into public/wp-${KEEP_WP}: ${statics}`);
  return { bakedInto: `wp-${KEEP_WP}.tar.zst`, sha256: digest, fileCount, deltaFiles: delta };
}

const DROP_PHP = ["5.2", "7.4", "8.0", "8.1", "8.2", "8.3", "8.4"];
const DROP_WP = ["6.3", "6.4", "6.5", "6.6", "6.7", "6.8", "6.9", "7.0", "7.1", "latest", "beta", "nightly", "trunk"];

/** Trim data files for PHP/WP versions we never boot (pinned 8.5/7.2). */
function trimBundle(bundleDir) {
  if (!TRIM) {
    log("--no-trim: keeping every PHP/WP version data file");
    return [];
  }
  const removed = [];
  // Whole per-version directories first (public wp-6.3 … wp-nightly).
  for (const e of fs.readdirSync(bundleDir, { withFileTypes: true })) {
    if (!e.isDirectory()) continue;
    const m = e.name.match(/^wp-(.+)$/);
    if (m && m[1] !== KEEP_WP) {
      const full = path.join(bundleDir, e.name);
      const bytes = walk(full).reduce((a, f) => a + fs.statSync(path.join(full, f)).size, 0);
      removed.push({ rel: e.name + "/", bytes });
      fs.rmSync(full, { recursive: true, force: true });
    }
  }
  // Sourcemaps + test fixtures are dev-only weight in a shipped app.
  for (const rel of walk(bundleDir)) {
    if (rel.endsWith(".map") || rel.startsWith(`test-fixtures${path.sep}`)) {
      const full = path.join(bundleDir, rel);
      removed.push({ rel, bytes: fs.statSync(full).size });
      fs.rmSync(full);
    }
  }
  for (const rel of walk(bundleDir)) {
    const name = path.basename(rel).toLowerCase();
    const isData = /\.(zip|wasm|data|dat|zst|gz|br)$/.test(name) || rel.includes("data");
    if (!isData) continue;
    const dropPhp = DROP_PHP.some(
      (v) =>
        name.includes(`php-${v}`) ||
        name.includes(`php${v}`) ||
        name.includes(`php_${v.replace(".", "_")}`) || // php_8_4-*.wasm
        (name.includes(`-${v}-`) && name.includes("php")),
    );
    const dropWp = DROP_WP.some(
      (v) =>
        (name.includes(`wp-${v}`) || name.includes(`wordpress-${v}`) || name.includes(`wp${v}`)) &&
        !name.includes(KEEP_WP),
    );
    if (dropPhp || dropWp) {
      const full = path.join(bundleDir, rel);
      removed.push({ rel, bytes: fs.statSync(full).size });
      fs.rmSync(full);
    }
  }
  // Android asset merger strips a trailing .gz, so a precompressed
  // sibling (wp-cli.phar.gz next to wp-cli.phar) collides with the plain
  // file in merge*Assets and fails the APK build (Release run #4).
  // The runtime fetches the plain URL; the .gz is only a server-side
  // Content-Encoding variant our loopback server never serves. Drop any
  // .gz whose plain sibling exists.
  for (const rel of walk(bundleDir)) {
    if (!rel.endsWith(".gz")) continue;
    const plain = rel.slice(0, -3);
    if (fs.existsSync(path.join(bundleDir, plain))) {
      const full = path.join(bundleDir, rel);
      removed.push({ rel, bytes: fs.statSync(full).size });
      fs.rmSync(full);
    }
  }
  const saved = removed.reduce((a, r) => a + r.bytes, 0);
  log(`trimmed ${removed.length} unused-version data files (${mb(saved)} saved)`);
  for (const r of removed) log(`  - ${r.rel} (${mb(r.bytes)})`);
  return removed;
}

function main() {
  checkPins();
  if (CHECK) {
    log("--check only; not cloning/building/staging");
    return;
  }
  ensureSource();
  const patchedTree = assemblePatchedTree();
  const baked = bakePatchedCoreIntoSource(patchedTree);
  buildWebsite();
  const bundleDir = findBundleDir();
  log(`website bundle: ${bundleDir}`);

  // Stage into OUT (clean copy; placeholder README is regenerated).
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  fs.cpSync(bundleDir, OUT, { recursive: true });

  const trimmed = trimBundle(OUT);

  // Fail closed on Android asset-merger collisions (.gz suffix stripped).
  const assetKeys = new Map();
  for (const rel of walk(OUT)) {
    const key = rel.endsWith(".gz") ? rel.slice(0, -3) : rel;
    if (assetKeys.has(key)) {
      fail(`Android asset collision: ${assetKeys.get(key)} and ${rel} both map to ${key}`);
    }
    assetKeys.set(key, rel);
  }

  if (!fs.existsSync(path.join(OUT, "remote.html"))) fail("staged bundle has no remote.html");
  const remoteHtml = fs.readFileSync(path.join(OUT, "remote.html"), "utf8");
  if (remoteHtml.includes("playground.wordpress.net") && remoteHtml.includes("cannot run at this address")) {
    fail("remote.html is origin-locked to playground.wordpress.net — wrong build flavor");
  }

  const files = walk(OUT);
  const total = files.reduce((a, f) => a + fs.statSync(path.join(OUT, f)).size, 0);
  const manifest = {
    playgroundTag: PLAYGROUND_TAG,
    php: KEEP_PHP,
    wordpress: KEEP_WP,
    patchedCoreBakedInto: baked.bakedInto,
    patchedCoreTarZstSha256: baked.sha256,
    patchedCoreFileCount: baked.fileCount,
    patchedDeltaFiles: baked.deltaFiles,
    trimmedFiles: trimmed.map((r) => r.rel),
    fileCount: files.length,
    totalBytes: total,
    stagedAt: new Date().toISOString(),
  };
  fs.writeFileSync(
    path.join(OUT, "stanpress-bundle.json"),
    JSON.stringify(manifest, null, 2) + "\n",
  );
  fs.writeFileSync(
    path.join(OUT, "README.txt"),
    "Staged by scripts/stage-playground.mjs — self-hosted WordPress Playground\n" +
      `(${PLAYGROUND_TAG}) with the StanPress patched WordPress ${KEEP_WP} core baked\n` +
      `into ${baked.bakedInto}. Generated output; do not edit or commit (see .gitignore).\n`,
  );
  log(`staged ${files.length} files (${mb(total)}) -> ${OUT}`);
  log(`manifest: ${path.join(OUT, "stanpress-bundle.json")}`);
}

main();

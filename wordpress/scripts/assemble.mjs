#!/usr/bin/env node
/**
 * StanPress Beyond — assemble the native WordPress core tree.
 *
 * Downloads the pinned WordPress release (wordpress/wordpress.lock.json),
 * verifies it (pinned SHA-256 + official wordpress.org MD5; fails closed
 * on any mismatch), extracts it, applies the maintained core patchset
 * (wordpress/patches/), copies the core overlay (wordpress/overlay/),
 * and writes build/wordpress/ plus a build manifest. Optionally zips
 * the result for bundling into the Tauri app / WordPress Playground.
 *
 * No npm dependencies and no system unzip/patch needed: zip extraction
 * (store + deflate, CRC-verified), zip writing (deflate), and unified-diff
 * application are implemented here on Node built-ins (zlib/crypto/fs),
 * so the same script runs on Linux, macOS, and Windows CI.
 *
 * Usage:
 *   node wordpress/scripts/assemble.mjs [--force] [--out <dir>]
 *        [--cache-dir <dir>] [--zip-file <wordpress.zip>]
 *        [--zip-out <file.zip>] [--skip-official-md5]
 *
 * Copyright (C) 2026 Stanley Garland
 * GPL-2.0-or-later. See wordpress/README.md.
 */
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const WP_DIR = path.resolve(SCRIPT_DIR, '..'); // wordpress/
const MANIFEST_NAME = 'build-manifest.json';

function parseArgs(argv) {
  const args = { force: false, skipOfficialMd5: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--force') args.force = true;
    else if (a === '--skip-official-md5') args.skipOfficialMd5 = true;
    else if (a === '--out') args.out = argv[++i];
    else if (a === '--cache-dir') args.cacheDir = argv[++i];
    else if (a === '--zip-file') args.zipFile = argv[++i];
    else if (a === '--zip-out') args.zipOut = argv[++i];
    else if (a === '--help' || a === '-h') args.help = true;
    else throw new Error(`unknown argument: ${a} (see --help)`);
  }
  return args;
}

const HELP = `assemble.mjs — build the StanPress WordPress core tree

  node wordpress/scripts/assemble.mjs [options]

  --out <dir>          output tree (default: wordpress/build/wordpress)
  --cache-dir <dir>    download cache (default: wordpress/.cache)
  --zip-file <file>    use this WordPress zip instead of downloading
                       (still checksum-verified against the lockfile)
  --zip-out <file>     also write a zip of the assembled tree
  --force              replace a non-empty --out that has no StanPress manifest
  --skip-official-md5  skip fetching the official wordpress.org .md5
                       (the pinned SHA-256 is always verified)
`;

function sha256(buf) {
  return createHash('sha256').update(buf).digest('hex');
}
function md5(buf) {
  return createHash('md5').update(buf).digest('hex');
}

/* ------------------------------------------------------------------ CRC32 */
const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

export function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/* ------------------------------------------------------------- zip reading */
/**
 * Extract a zip buffer into destDir, stripping one leading top-level
 * directory (the WordPress zip wraps everything in wordpress/).
 * Store + deflate only; every file is CRC- and size-verified.
 * Returns the number of files extracted.
 */
export async function extractZip(buf, destDir, stripPrefix) {
  // Locate End Of Central Directory (last 64KiB + comment).
  let eocd = -1;
  const minPos = Math.max(0, buf.length - 22 - 0xffff);
  for (let i = buf.length - 22; i >= minPos; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('not a zip file: end-of-central-directory not found');
  const totalEntries = buf.readUInt16LE(eocd + 10);
  let cdOffset = buf.readUInt32LE(eocd + 16);
  if (totalEntries === 0xffff || cdOffset === 0xffffffff) {
    throw new Error('zip64 archives are not supported by assemble.mjs');
  }

  let files = 0;
  for (let entry = 0; entry < totalEntries; entry++) {
    if (buf.readUInt32LE(cdOffset) !== 0x02014b50) {
      throw new Error(`corrupt zip: bad central directory entry ${entry}`);
    }
    const flags = buf.readUInt16LE(cdOffset + 8);
    const method = buf.readUInt16LE(cdOffset + 10);
    const expectedCrc = buf.readUInt32LE(cdOffset + 16);
    const compressedSize = buf.readUInt32LE(cdOffset + 20);
    const uncompressedSize = buf.readUInt32LE(cdOffset + 24);
    const nameLen = buf.readUInt16LE(cdOffset + 28);
    const extraLen = buf.readUInt16LE(cdOffset + 30);
    const commentLen = buf.readUInt16LE(cdOffset + 32);
    const externalAttrs = buf.readUInt32LE(cdOffset + 38);
    const localOffset = buf.readUInt32LE(cdOffset + 42);
    const name = buf.toString('utf8', cdOffset + 46, cdOffset + 46 + nameLen);
    cdOffset += 46 + nameLen + extraLen + commentLen;

    if (flags & 0x1) throw new Error(`encrypted zip entry not supported: ${name}`);
    if (compressedSize === 0xffffffff || uncompressedSize === 0xffffffff) {
      throw new Error(`zip64 entry not supported: ${name}`);
    }
    const unixMode = externalAttrs >>> 16;
    if ((unixMode & 0o170000) === 0o120000) {
      throw new Error(`refusing to extract symlink from zip: ${name}`);
    }

    let rel = name.replace(/\\/g, '/');
    if (stripPrefix && rel.startsWith(stripPrefix)) rel = rel.slice(stripPrefix.length);
    if (rel === '' || rel.endsWith('/')) continue; // directory entry
    if (path.posix.isAbsolute(rel) || rel.split('/').includes('..')) {
      throw new Error(`refusing unsafe zip path: ${name}`);
    }

    if (buf.readUInt32LE(localOffset) !== 0x04034b50) {
      throw new Error(`corrupt zip: bad local header for ${name}`);
    }
    const localNameLen = buf.readUInt16LE(localOffset + 26);
    const localExtraLen = buf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const compressed = buf.subarray(dataStart, dataStart + compressedSize);

    let data;
    if (method === 0) data = Buffer.from(compressed);
    else if (method === 8) data = zlib.inflateRawSync(compressed);
    else throw new Error(`unsupported zip compression method ${method} for ${name}`);

    if (data.length !== uncompressedSize) {
      throw new Error(`zip size mismatch for ${name}: ${data.length} != ${uncompressedSize}`);
    }
    if (crc32(data) !== expectedCrc) {
      throw new Error(`zip CRC mismatch for ${name}`);
    }

    const dest = path.join(destDir, ...rel.split('/'));
    await fs.mkdir(path.dirname(dest), { recursive: true });
    await fs.writeFile(dest, data);
    files++;
  }
  return files;
}

/* ------------------------------------------------------------- zip writing */
/** Write a deflated zip of a directory tree (for --zip-out). */
export async function writeZip(rootDir, zipPath) {
  const entries = [];
  async function walk(dir, relBase) {
    const items = await fs.readdir(dir, { withFileTypes: true });
    items.sort((a, b) => a.name.localeCompare(b.name));
    for (const item of items) {
      const rel = relBase ? `${relBase}/${item.name}` : item.name;
      if (item.isDirectory()) await walk(path.join(dir, item.name), rel);
      else if (item.isFile()) entries.push({ rel, full: path.join(dir, item.name) });
    }
  }
  await walk(rootDir, '');

  const chunks = [];
  const central = [];
  let offset = 0;
  for (const { rel, full } of entries) {
    const data = await fs.readFile(full);
    const nameBuf = Buffer.from(rel, 'utf8');
    const crc = crc32(data);
    // Deflate; fall back to store when it would grow the entry.
    let method = 8;
    let stored = zlib.deflateRawSync(data, { level: 9 });
    if (stored.length >= data.length) {
      method = 0;
      stored = data;
    }
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(stored.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    chunks.push(local, nameBuf, stored);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0x0800, 8);
    cd.writeUInt16LE(method, 10);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(stored.length, 20);
    cd.writeUInt32LE(data.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt32LE(offset, 42);
    central.push(cd, nameBuf);
    offset += local.length + nameBuf.length + stored.length;
  }
  const centralSize = central.reduce((n, b) => n + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  await fs.mkdir(path.dirname(path.resolve(zipPath)), { recursive: true });
  await fs.writeFile(zipPath, Buffer.concat([...chunks, ...central, eocd]));
  return entries.length;
}

/* --------------------------------------------------------- unified diffs */
/**
 * Apply one unified-diff patch text to a tree root.
 * Exact-context matching (no fuzz): if upstream context drifts, this
 * fails loudly instead of silently mis-applying — regenerate the patch
 * per wordpress/README.md ("Bumping WordPress").
 * Returns [{ file, hunks }] for each file touched.
 */
export async function applyPatch(patchText, rootDir, patchName = 'patch') {
  // Normalize CRLF: a Windows checkout (core.autocrlf) turns .patch files
  // into CRLF, which would otherwise make every context line mismatch the
  // LF-only files extracted from the WordPress zip. (.gitattributes also
  // pins eol=lf; this is belt-and-braces for existing checkouts.)
  const lines = patchText.replace(/\r\n/g, '\n').split('\n');
  const touched = [];
  let i = 0;
  while (i < lines.length) {
    if (!lines[i].startsWith('--- ')) { i++; continue; }
    const oldLabel = lines[i].slice(4).trim();
    const newLabel = (lines[i + 1] || '').startsWith('+++ ') ? lines[i + 1].slice(4).trim() : '';
    if (!newLabel) throw new Error(`${patchName}: malformed file header near line ${i + 1}`);
    const rel = newLabel.replace(/^b\//, '');
    if (path.posix.isAbsolute(rel) || rel.split('/').includes('..')) {
      throw new Error(`${patchName}: refusing unsafe patch path ${rel}`);
    }
    i += 2;

    const filePath = path.join(rootDir, ...rel.split('/'));
    const original = await fs.readFile(filePath, 'utf8');
    const hadFinalNewline = original.endsWith('\n');
    const fileLines = original.split('\n');
    if (hadFinalNewline) fileLines.pop();

    let hunks = 0;
    let delta = 0;
    while (i < lines.length && lines[i].startsWith('@@ ')) {
      const m = lines[i].match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/);
      if (!m) throw new Error(`${patchName}: malformed hunk header: ${lines[i]}`);
      const expectedStart = parseInt(m[1], 10) - 1 + delta; // 0-based
      i++;
      const oldSeq = [];
      const newSeq = [];
      while (i < lines.length && /^[ +\-\\]/.test(lines[i]) && !lines[i].startsWith('--- ')) {
        const tag = lines[i][0];
        const text = lines[i].slice(1);
        if (tag === ' ') { oldSeq.push(text); newSeq.push(text); }
        else if (tag === '-') oldSeq.push(text);
        else if (tag === '+') newSeq.push(text);
        // '\\ No newline at end of file' — our patches never touch EOF.
        i++;
      }
      const at = findSequence(fileLines, oldSeq, expectedStart);
      if (at < 0) {
        const already = findSequence(fileLines, newSeq, expectedStart) >= 0;
        throw new Error(
          `${patchName}: hunk ${hunks + 1} for ${rel} does not apply` +
          (already ? ' (patch already applied?)' : ' (context not found — upstream drifted; regenerate the patch)')
        );
      }
      fileLines.splice(at, oldSeq.length, ...newSeq);
      delta += newSeq.length - oldSeq.length;
      hunks++;
    }
    if (hunks === 0) throw new Error(`${patchName}: no hunks for ${rel} (old label ${oldLabel})`);
    await fs.writeFile(filePath, fileLines.join('\n') + (hadFinalNewline ? '\n' : ''));
    touched.push({ file: rel, hunks });
  }
  if (touched.length === 0) throw new Error(`${patchName}: no file patches found`);
  return touched;
}

/** Find seq in lines, preferring the match nearest expectedStart. */
function findSequence(lines, seq, expectedStart) {
  if (seq.length === 0) return Math.min(Math.max(expectedStart, 0), lines.length);
  let best = -1;
  let bestDistance = Infinity;
  for (let start = 0; start + seq.length <= lines.length; start++) {
    let ok = true;
    for (let j = 0; j < seq.length; j++) {
      if (lines[start + j] !== seq[j]) { ok = false; break; }
    }
    if (ok) {
      const distance = Math.abs(start - expectedStart);
      if (distance < bestDistance) { best = start; bestDistance = distance; }
      if (distance === 0) break;
    }
  }
  return best;
}

/* ------------------------------------------------------------------ main */
async function download(url) {
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`download failed: ${res.status} ${res.statusText} for ${url}`);
  return Buffer.from(await res.arrayBuffer());
}

async function prepareOutDir(outDir, force) {
  const resolved = path.resolve(outDir);
  const dangerous = new Set([
    path.parse(resolved).root,
    path.resolve(process.env.HOME || '/nonexistent'),
    WP_DIR,
    path.resolve(WP_DIR, '..'),
  ]);
  if (dangerous.has(resolved)) throw new Error(`refusing to use --out ${resolved}`);
  if (existsSync(resolved)) {
    const entries = await fs.readdir(resolved);
    const isPreviousBuild = existsSync(
      path.join(resolved, 'wp-includes', 'stanpress', MANIFEST_NAME)
    );
    if (entries.length > 0 && !isPreviousBuild && !force) {
      throw new Error(
        `--out ${resolved} is non-empty and is not a previous StanPress build; ` +
        'pass --force to replace it'
      );
    }
    await fs.rm(resolved, { recursive: true, force: true });
  }
  await fs.mkdir(resolved, { recursive: true });
  return resolved;
}

async function copyOverlay(overlayDir, outDir) {
  const copied = [];
  async function walk(dir, relBase) {
    const items = await fs.readdir(dir, { withFileTypes: true });
    items.sort((a, b) => a.name.localeCompare(b.name));
    for (const item of items) {
      const rel = relBase ? `${relBase}/${item.name}` : item.name;
      const src = path.join(dir, item.name);
      const dest = path.join(outDir, ...rel.split('/'));
      if (item.isDirectory()) {
        await fs.mkdir(dest, { recursive: true });
        await walk(src, rel);
      } else if (item.isFile()) {
        if (existsSync(dest)) {
          // Overlay files must be new core files. Overwriting an upstream
          // file would hide an upstream change (e.g. WordPress adding its
          // own wp-admin/stanpress.php) — fail closed and reconcile by hand.
          throw new Error(`overlay would overwrite existing core file: ${rel}`);
        }
        await fs.mkdir(path.dirname(dest), { recursive: true });
        await fs.copyFile(src, dest);
        copied.push(rel);
      }
    }
  }
  await walk(overlayDir, '');
  return copied;
}

export async function assemble(args) {
  const lock = JSON.parse(await fs.readFile(path.join(WP_DIR, 'wordpress.lock.json'), 'utf8'));
  const outDir = path.resolve(args.out || path.join(WP_DIR, 'build', 'wordpress'));
  const cacheDir = path.resolve(args.cacheDir || path.join(WP_DIR, '.cache'));

  // --- obtain + verify the pinned zip (fail closed) ---------------------
  let zipBuf;
  let zipSource;
  if (args.zipFile) {
    zipBuf = await fs.readFile(path.resolve(args.zipFile));
    zipSource = `file ${args.zipFile}`;
  } else {
    await fs.mkdir(cacheDir, { recursive: true });
    const cacheFile = path.join(cacheDir, `wordpress-${lock.version}.zip`);
    if (existsSync(cacheFile)) {
      const cached = await fs.readFile(cacheFile);
      if (sha256(cached) === lock.sha256) {
        zipBuf = cached;
        zipSource = `cache ${cacheFile}`;
      } else {
        console.warn('cached zip checksum mismatch — re-downloading');
      }
    }
    if (!zipBuf) {
      console.log(`downloading ${lock.url}`);
      zipBuf = await download(lock.url);
      zipSource = lock.url;
      await fs.writeFile(cacheFile, zipBuf);
    }
  }

  const actualSha = sha256(zipBuf);
  if (actualSha !== lock.sha256) {
    throw new Error(
      `SHA-256 mismatch for WordPress ${lock.version} zip — refusing to assemble.\n` +
      `  pinned: ${lock.sha256}\n  actual: ${actualSha}\n` +
      'If this is an intentional version bump, update wordpress.lock.json per README.md.'
    );
  }
  const actualMd5 = md5(zipBuf);
  if (lock.md5 && actualMd5 !== lock.md5) {
    throw new Error(`MD5 mismatch vs lockfile: pinned ${lock.md5}, actual ${actualMd5}`);
  }
  if (!args.skipOfficialMd5 && lock.md5Url) {
    try {
      const official = (await download(lock.md5Url)).toString('utf8').trim().toLowerCase();
      if (official !== actualMd5) {
        throw new Error(
          `official wordpress.org MD5 mismatch: official ${official}, actual ${actualMd5} — refusing to assemble`
        );
      }
      console.log(`checksum ok: sha256 ${actualSha} (pinned), md5 ${actualMd5} (official wordpress.org)`);
    } catch (err) {
      if (String(err.message).includes('official wordpress.org MD5 mismatch')) throw err;
      // Pinned SHA-256 already verified; a network failure fetching the
      // second check is reported, not silently ignored.
      console.warn(`warning: could not fetch official MD5 (${err.message}); pinned SHA-256 verified`);
    }
  } else {
    console.log(`checksum ok: sha256 ${actualSha} (pinned; official MD5 check skipped)`);
  }
  console.log(`zip source: ${zipSource} (${zipBuf.length} bytes)`);

  // --- extract, patch, overlay ------------------------------------------
  const out = await prepareOutDir(outDir, args.force);
  const extracted = await extractZip(zipBuf, out, 'wordpress/');
  console.log(`extracted ${extracted} files to ${out}`);

  const versionPhp = await fs.readFile(path.join(out, 'wp-includes', 'version.php'), 'utf8');
  const versionMatch = versionPhp.match(/\$wp_version\s*=\s*'([^']+)'/);
  if (!versionMatch || versionMatch[1] !== lock.version) {
    throw new Error(
      `extracted wp_version ${versionMatch ? versionMatch[1] : '(not found)'} != pinned ${lock.version}`
    );
  }

  const patchDir = path.join(WP_DIR, 'patches');
  const patchNames = (await fs.readdir(patchDir)).filter((n) => n.endsWith('.patch')).sort();
  if (patchNames.length === 0) throw new Error('no patches found in wordpress/patches/');
  const appliedPatches = [];
  for (const name of patchNames) {
    const text = await fs.readFile(path.join(patchDir, name), 'utf8');
    const touched = await applyPatch(text, out, name);
    for (const t of touched) console.log(`patch ${name}: ${t.file} (${t.hunks} hunk${t.hunks === 1 ? '' : 's'})`);
    appliedPatches.push({ name, files: touched });
  }

  const overlayFiles = await copyOverlay(path.join(WP_DIR, 'overlay'), out);
  console.log(`overlay: copied ${overlayFiles.length} core files`);
  for (const f of overlayFiles) console.log(`  overlay ${f}`);
  if (overlayFiles.some((f) => f.startsWith('wp-content/plugins/'))) {
    throw new Error('overlay contains wp-content/plugins/ — StanPress is native core, not a plugin');
  }

  // Optional bundled plugin (Stanley-ordered exception): Orion-Synthexis (StanPress AI)
  // ships in wp-content/plugins, INACTIVE by default (WordPress never
  // auto-activates bundled plugins). Core remains native; this is the
  // only plugin StanPress itself bundles.
  const pluginFiles = [];
  const pluginSrc = path.join(WP_DIR, 'plugins', 'stanpress-ai');
  async function copyPlugin(dir, relBase) {
    const items = await fs.readdir(dir, { withFileTypes: true });
    items.sort((a, b) => a.name.localeCompare(b.name));
    for (const item of items) {
      const rel = relBase ? `${relBase}/${item.name}` : item.name;
      const src = path.join(dir, item.name);
      const dest = path.join(out, 'wp-content', 'plugins', 'stanpress-ai', ...rel.split('/'));
      if (item.isDirectory()) {
        await fs.mkdir(dest, { recursive: true });
        await copyPlugin(src, rel);
      } else if (item.isFile()) {
        await fs.mkdir(path.dirname(dest), { recursive: true });
        await fs.copyFile(src, dest);
        pluginFiles.push(`wp-content/plugins/stanpress-ai/${rel}`);
      }
    }
  }
  await copyPlugin(pluginSrc, '');
  console.log(`bundled optional plugin: ${pluginFiles.length} files (stanpress-ai, inactive by default)`);

  // --- post-assembly verification ---------------------------------------
  const checks = [
    ['wp-settings.php', "stanpress/class-stanpress.php"],
    ['wp-settings.php', 'StanPress::bootstrap()'],
    ['wp-admin/menu.php', "'stanpress.php'"],
    ['wp-includes/stanpress/class-stanpress.php', 'class StanPress'],
    ['wp-includes/stanpress/class-stanpress.php', 'wp_add_dashboard_widget'],
    ['wp-includes/stanpress/class-stanpress.php', 'official Website Editor of STANBEYOND, The Stanley Garland Citizen, The Stanley Garland Ministry, and TreganFilms'],
    ['wp-includes/stanpress/rest-routes.php', 'register_rest_route'],
    ['wp-admin/stanpress.php', 'StanPress Beyond'],
    ['wp-includes/js/stanpress/editor-sidebar.js', 'registerPlugin'],
    ['wp-includes/js/stanpress/editor-sidebar.js', 'Browse Internet Archive'],
    ['wp-includes/stanpress/class-stanpress.php', 'wp_enqueue_media'],
    ['wp-includes/stanpress/class-stanpress.php', 'stanpress-ia-media-browser'],
    ['wp-includes/js/stanpress/ia-media-browser.js', 'Internet Archive'],
    ['wp-includes/js/stanpress/ia-media-browser.js', 'stanpress-ia-media'],
    ['wp-includes/js/stanpress/ia-media-browser.js', 'browseRouter'],
    ['wp-includes/js/stanpress/ia-media-browser.js', 'upload-file'],
    ['wp-content/plugins/stanpress-ai/stanpress-ai.php', 'Plugin Name:       Orion-Synthexis by STANBEYOND'],
    ['wp-content/plugins/stanpress-ai/assets/stanpress-ai.js', 'KnowledgeBase'],
    ['wp-content/plugins/stanpress-ai/assets/editor.js', 'stanpress-ai'],
    ['wp-content/plugins/stanpress-ai/assets/stanpress-ai-reason.js', 'StanPressAIReason'],
    ['wp-content/plugins/stanpress-ai/assets/stanpress-ai-kb.js', 'StanPressAIKB'],
    ['wp-content/plugins/stanpress-ai/assets/stanpress-ai-fluency.js', 'StanPressAIFluency'],
    ['wp-content/plugins/stanpress-ai/assets/stanpress-ai-symbolic.js', 'StanPressAISymbolic'],
    ['wp-content/plugins/stanpress-ai/assets/stanpress-ai-ml.js', 'StanPressAIML'],
    ['wp-content/plugins/stanpress-ai/assets/stanpress-ai-extra.js', 'StanPressAIExtra'],
    ['wp-content/plugins/stanpress-ai/assets/stanpress-ai-harness.js', 'StanPressAIHarness'],
    ['wp-content/plugins/stanpress-ai/assets/stanpress-ai-reasoning.js', 'StanPressAIReasoningCore'],
    ['wp-content/plugins/stanpress-ai/assets/stanpress-ai-plus.js', 'StanPressAIPlus'],
    ['wp-content/plugins/stanpress-ai/assets/stanpress-ai-skills.js', 'StanPressAISkills'],
    ['wp-content/plugins/stanpress-ai/assets/stanpress-ai-frontier-training.js', 'StanPressAIFrontierTraining'],
    ['wp-content/plugins/stanpress-ai/assets/stanpress-ai-frontier-knowledge.js', 'StanPressAIFrontierKnowledge'],
    ['wp-content/plugins/stanpress-ai/assets/stanpress-ai-frontier-code.js', 'StanPressAIFrontierCode'],
    ['wp-content/plugins/stanpress-ai/assets/stanpress-ai-frontier-weights.js', 'StanPressAIFrontierWeights'],
    ['wp-content/plugins/stanpress-ai/assets/stanpress-ai-verify.js', 'StanPressAIVerify'],
    ['wp-content/plugins/stanpress-ai/assets/stanpress-ai-verify-langs.js', 'StanPressAIVerifyLangs'],
    ['wp-content/plugins/stanpress-ai/assets/stanpress-ai-additions.js', 'StanPressAIAdditions'],
    ['wp-content/plugins/stanpress-ai/assets/stanpress-ai-loader.js', 'StanPressAILoader'],
    // Pure-hotlink featured image / gallery (no IA attachments anywhere).
    ['wp-includes/post-thumbnail-template.php', 'StanPress_Media::remote_thumbnail_url'],
    ['wp-includes/stanpress/media.php', '_stanpress_thumbnail_url'],
    ['wp-includes/stanpress/media.php', 'maybe_migrate_remote_attachments'],
    ['wp-includes/stanpress/rest-routes.php', '/featured-image'],
    ['wp-includes/stanpress/export.php', 'og:image'],
    ['wp-includes/js/stanpress/ia-media-browser.js', 'setRemoteFeaturedImage'],
    ['wp-includes/js/stanpress/ia-media-browser.js', 'Add selected to gallery'],
    ['wp-includes/js/stanpress/editor-sidebar.js', 'Featured image (hotlink)'],
  ];
  for (const [rel, needle] of checks) {
    const text = await fs.readFile(path.join(out, ...rel.split('/')), 'utf8');
    if (!text.includes(needle)) throw new Error(`verification failed: ${rel} does not contain ${needle}`);
  }
  console.log(`verification ok: ${checks.length} marker checks, wp_version ${lock.version}`);

  const manifest = {
    stanpress: 'StanPress Beyond by STANBEYOND',
    assembledAt: new Date().toISOString(),
    wordpress: { version: lock.version, url: lock.url, sha256: lock.sha256, md5: lock.md5 },
    patches: appliedPatches,
    overlayFiles,
    bundledPlugins: [{ slug: 'stanpress-ai', activeByDefault: false, files: pluginFiles }],
  };
  await fs.writeFile(
    path.join(out, 'wp-includes', 'stanpress', MANIFEST_NAME),
    JSON.stringify(manifest, null, 2) + '\n'
  );

  let zipOut = null;
  if (args.zipOut) {
    zipOut = path.resolve(args.zipOut);
    const count = await writeZip(out, zipOut);
    console.log(`zip written: ${zipOut} (${count} files, deflated)`);
  }

  return { outDir: out, extracted, appliedPatches, overlayFiles, zipOut, lock };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  try {
    const args = parseArgs(process.argv.slice(2));
    if (args.help) {
      console.log(HELP);
    } else {
      const result = await assemble(args);
      console.log(`done: WordPress ${result.lock.version} + StanPress core assembled at ${result.outDir}`);
    }
  } catch (err) {
    console.error(`assemble failed: ${err.message}`);
    process.exit(1);
  }
}

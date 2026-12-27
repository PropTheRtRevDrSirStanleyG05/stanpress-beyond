#!/usr/bin/env node
/**
 * Package Orion-Synthexis as a standalone WordPress plugin zip:
 *   dist/Orion-Synthexis_<version>_wordpress.zip
 * containing a single top folder `stanpress-ai/` (slug compatibility)
 * with only plugin files — no dev/QA/test material. Deterministic:
 * sorted entries, fixed 1980-01-01 zip timestamps, fixed permissions,
 * so identical inputs produce a byte-identical zip (SHA-256 printed).
 * Installable via WP Admin > Plugins > Add New > Upload Plugin.
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateRawSync } from "node:zlib";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
export const PLUGIN_DIR = join(root, "wordpress/plugins/stanpress-ai");
export const SLUG = "stanpress-ai";

export function pluginVersion(phpSource) {
  const m = phpSource.match(/^\s*\*\s*Version:\s*(\S+)/m);
  if (!m) throw new Error("plugin Version header not found");
  return m[1];
}

/** The only JS assets that ship. A new asset must be added here
 * deliberately; unknown files in assets/ fail packaging instead of
 * silently riding into the zip. */
export const PLUGIN_ASSETS = [
  "editor.js",
  "stanpress-ai-additions.js",
  "stanpress-ai-extra.js",
  "stanpress-ai-loader.js",
  "stanpress-ai-fluency.js",
  "stanpress-ai-frontier-code.js",
  "stanpress-ai-frontier-knowledge.js",
  "stanpress-ai-frontier-training.js",
  "stanpress-ai-frontier-weights.js",
  "stanpress-ai-harness.js",
  "stanpress-ai-kb.js",
  "stanpress-ai-ml.js",
  "stanpress-ai-plus.js",
  "stanpress-ai-reason.js",
  "stanpress-ai-reasoning.js",
  "stanpress-ai-skills.js",
  "stanpress-ai-symbolic.js",
  "stanpress-ai-verify-langs.js",
  "stanpress-ai-verify.js",
  "stanpress-ai.js",
];

/** Header Version, STANPRESS_AI_VERSION constant, and readme Stable
 * tag must agree, or packaging fails closed. */
export function checkVersionConsistency(phpSource, readmeSource) {
  const header = pluginVersion(phpSource);
  const constant = phpSource.match(/define\(\s*'STANPRESS_AI_VERSION',\s*'([^']+)'\s*\)/)?.[1];
  const stable = readmeSource.match(/^Stable tag:\s*(\S+)/m)?.[1];
  if (!constant) throw new Error("STANPRESS_AI_VERSION constant not found");
  if (!stable) throw new Error("readme.txt Stable tag not found");
  if (header !== constant || header !== stable) {
    throw new Error(
      `plugin version mismatch: header ${header}, constant ${constant}, readme Stable tag ${stable}`);
  }
  return header;
}

/** Allowlist of shipped files: [sourcePath, pathInsideZip]. */
export function pluginFiles() {
  const files = [
    ["stanpress-ai.php", `${SLUG}/stanpress-ai.php`],
    ["uninstall.php", `${SLUG}/uninstall.php`],
    ["readme.txt", `${SLUG}/readme.txt`],
    ["README.md", `${SLUG}/README.md`],
    ["knowledge-pack-example/faq.md", `${SLUG}/knowledge-pack-example/faq.md`],
    ["knowledge-pack-example/SOUL.md", `${SLUG}/knowledge-pack-example/SOUL.md`],
    ["knowledge-pack-example/MEMORY.md", `${SLUG}/knowledge-pack-example/MEMORY.md`],
    ["knowledge-pack-example/PERSONALITY.md", `${SLUG}/knowledge-pack-example/PERSONALITY.md`],
  ].map(([src, dest]) => [join(PLUGIN_DIR, src), dest]);
  const onDisk = readdirSync(join(PLUGIN_DIR, "assets")).sort();
  const unknown = onDisk.filter((name) => !PLUGIN_ASSETS.includes(name));
  if (unknown.length) {
    throw new Error(`unknown plugin asset(s) not in allowlist: ${unknown.join(", ")}`);
  }
  for (const name of PLUGIN_ASSETS) {
    files.push([join(PLUGIN_DIR, "assets", name), `${SLUG}/assets/${name}`]);
  }
  files.push([join(root, "LICENSE"), `${SLUG}/LICENSE`]);
  return files.sort((a, b) => (a[1] < b[1] ? -1 : 1));
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
export function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Deterministic zip (deflate, fixed date/permissions) from [name, Buffer]. */
export function buildZip(entries) {
  const chunks = [];
  const central = [];
  let offset = 0;
  for (const [name, data] of entries) {
    const nameBuf = Buffer.from(name, "utf8");
    const compressed = deflateRawSync(data, { level: 9 });
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(0, 10); // time 00:00
    local.writeUInt16LE(0x21, 12); // date 1980-01-01
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    chunks.push(local, nameBuf, compressed);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0);
    cen.writeUInt16LE(0x0314, 4); // version made by (unix, 2.0)
    cen.writeUInt16LE(20, 6);
    cen.writeUInt16LE(0x0800, 8);
    cen.writeUInt16LE(8, 10);
    cen.writeUInt16LE(0, 12);
    cen.writeUInt16LE(0x21, 14);
    cen.writeUInt32LE(crc, 16);
    cen.writeUInt32LE(compressed.length, 20);
    cen.writeUInt32LE(data.length, 24);
    cen.writeUInt16LE(nameBuf.length, 28);
    cen.writeUInt32LE((0o100644 << 16) >>> 0, 38); // external attrs: regular 0644
    cen.writeUInt32LE(offset, 42);
    central.push(cen, nameBuf);
    offset += local.length + nameBuf.length + compressed.length;
  }
  const centralBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...chunks, centralBuf, end]);
}

export function packagePlugin(outDir = join(root, "dist")) {
  const version = checkVersionConsistency(
    readFileSync(join(PLUGIN_DIR, "stanpress-ai.php"), "utf8"),
    readFileSync(join(PLUGIN_DIR, "readme.txt"), "utf8"));
  const entries = pluginFiles().map(([src, dest]) => {
    if (!statSync(src).isFile()) throw new Error(`missing plugin file: ${relative(root, src)}`);
    return [dest, readFileSync(src)];
  });
  const zip = buildZip(entries);
  mkdirSync(outDir, { recursive: true });
  const outPath = join(outDir, `Orion-Synthexis_${version}_wordpress.zip`);
  writeFileSync(outPath, zip);
  return {
    outPath,
    version,
    entries: entries.map(([name, data]) => ({ name, size: data.length })),
    size: zip.length,
    sha256: createHash("sha256").update(zip).digest("hex"),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const r = packagePlugin(process.argv[2]);
  for (const e of r.entries) console.log(`${String(e.size).padStart(9)}  ${e.name}`);
  console.log(`\n${r.outPath}\n${r.size} bytes  sha256:${r.sha256}`);
}

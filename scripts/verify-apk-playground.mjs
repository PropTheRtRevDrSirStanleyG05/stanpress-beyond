#!/usr/bin/env node
// Guard: the Android APK must actually contain the bundled Playground
// assets. v0.1.4 shipped with the editor unable to boot on Android
// because runtime resolution treated APK assets as filesystem paths;
// this check fails CI if the assets are not in the APK at all, and the
// Rust server now serves them via asset:// URIs (see lib.rs
// PlaygroundSource::AndroidAssets).
//
// Usage: node scripts/verify-apk-playground.mjs <apk> [more.apk...]
import fs from "node:fs";

const REQUIRED = [
  "assets/playground/remote.html",
  "assets/playground/stanpress-bundle.json",
];

function zipEntryNames(buf) {
  // Find End Of Central Directory record (scan from the end).
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("not a zip/APK (no end-of-central-directory)");
  const count = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  const names = [];
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(off) !== 0x02014b50) throw new Error("corrupt central directory");
    const nameLen = buf.readUInt16LE(off + 28);
    const extraLen = buf.readUInt16LE(off + 30);
    const commentLen = buf.readUInt16LE(off + 32);
    names.push(buf.toString("utf8", off + 46, off + 46 + nameLen));
    off += 46 + nameLen + extraLen + commentLen;
  }
  return names;
}

const apks = process.argv.slice(2);
if (apks.length === 0) {
  console.error("usage: verify-apk-playground.mjs <apk> [...]");
  process.exit(2);
}
let failed = false;
for (const apk of apks) {
  const names = zipEntryNames(fs.readFileSync(apk));
  const playground = names.filter((n) => n.startsWith("assets/playground/"));
  const missing = REQUIRED.filter((r) => !names.includes(r));
  console.log(`${apk}: ${names.length} entries, ${playground.length} playground assets`);
  if (missing.length > 0 || playground.length < 100) {
    console.error(`::error::${apk} is missing bundled Playground assets: ${missing.join(", ") || "too few playground files"}`);
    failed = true;
  }
}
process.exit(failed ? 1 : 0);

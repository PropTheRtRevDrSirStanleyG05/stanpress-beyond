#!/usr/bin/env node
// Generate binary test-fixture avatars deterministically.
//
// Binary files cannot ride the connector snapshot push (UTF-8 only),
// so — like scripts/gen-icons.py for app icons — fixture PNGs are
// generated from source instead of committed. Run via `pretest`
// (npm test) and explicitly in CI before the test step.
//
// Output: qa/fixtures/multi-author/public/wp-content/uploads/avatars/jane-doe.png
// (the local uploaded pfp the author-profiles fixture references).
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(
  root,
  "qa/fixtures/multi-author/public/wp-content/uploads/avatars/jane-doe.png",
);

const SIZE = 96;
// Navy disc on transparent background with an amber ring — fixture
// artwork only, byte-for-byte reproducible.
const raw = Buffer.alloc(SIZE * (1 + SIZE * 4));
for (let y = 0; y < SIZE; y++) {
  const row = y * (1 + SIZE * 4);
  raw[row] = 0; // filter: none
  for (let x = 0; x < SIZE; x++) {
    const dx = x - SIZE / 2 + 0.5;
    const dy = y - SIZE / 2 + 0.5;
    const d = Math.hypot(dx, dy);
    const i = row + 1 + x * 4;
    if (d > SIZE / 2 - 1) {
      raw[i + 3] = 0; // transparent outside disc
    } else if (d > SIZE / 2 - 6) {
      raw.set([255, 176, 32, 255], i); // amber ring
    } else {
      raw.set([27, 42, 94, 255], i); // navy disc
    }
  }
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crcTable = chunk.table ??= Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  let crc = 0xffffffff;
  for (const b of body) crc = crcTable[(crc ^ b) & 0xff] ^ (crc >>> 8);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
  return Buffer.concat([len, body, crcBuf]);
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(SIZE, 0);
ihdr.writeUInt32BE(SIZE, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 6; // color type RGBA
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk("IHDR", ihdr),
  chunk("IDAT", deflateSync(raw, { level: 9 })),
  chunk("IEND", Buffer.alloc(0)),
]);

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, png);
console.log(`gen-fixture-avatars: wrote ${out} (${png.length} bytes)`);

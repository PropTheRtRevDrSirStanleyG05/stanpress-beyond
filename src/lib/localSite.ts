// Local static-site import/export — no GitHub required. GPLv2+.
//
// A local site is a plain file tree (HTML/CSS/JS/media) imported from a
// folder, a .zip, or loose files on this device, edited in Gutenberg /
// HTML source like a pulled GitHub site, and exported back out as a
// .zip or written to a chosen folder. Binary assets travel as base64 in
// the in-app model and are restored byte-identical on export.
import { Unzip, UnzipInflate, Zip, ZipDeflate, unzipSync, zipSync } from "fflate";
import { blocksToHtml } from "./transform";
import { base64ToBytes, bytesToBase64 } from "./github";

export { base64ToBytes, bytesToBase64 };

export interface LocalSiteFile {
  path: string;
  /** UTF-8 text content (mutually exclusive with base64). */
  content?: string;
  /** Base64 bytes for binary assets (images, fonts, media, …). */
  base64?: string;
}

export interface LocalImportResult {
  files: LocalSiteFile[];
  /** Plain-language notes: skipped folders, stripped wrapper folder, … */
  notices: string[];
  totalBytes: number;
}

/**
 * No artificial size limits (Stanley, 2026-12-19): local import/export
 * accepts any number of files, any total size, any per-file size.
 * The only ceilings left are the device's own storage/memory (surfaced
 * as plain-language quota errors, never pre-emptive rejects) and
 * platform limits outside StanPress (e.g. GitHub's 100 MB/file push
 * limit, enforced only at push time with an Internet Archive hint).
 * Security guards are NOT size limits and stay: zip-slip/traversal
 * rejection, credential-file blocklist, and a compression-ratio
 * zip-bomb guard (a tiny archive claiming to expand ~1000x is a bomb,
 * not a website — legitimate sites compress far below that).
 */
export const LOCAL_LIMITS = {
  maxFiles: Number.POSITIVE_INFINITY,
  maxTotalBytes: Number.POSITIVE_INFINITY,
  maxFileBytes: Number.POSITIVE_INFINITY,
} as const;

/** Zip-bomb guard: reject only absurd expansion ratios. */
const BOMB_MIN_UNCOMPRESSED = 64 * 1024 * 1024;
const BOMB_MAX_RATIO = 1000;

export interface ImportOptions {
  stripCommonRoot?: boolean;
  signal?: AbortSignal;
  onProgress?: (done: number, total: number, label: string) => void;
}

export function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new LocalSiteError("cancelled", "Import cancelled — nothing was changed.");
  }
}

const yieldToUi = () => new Promise<void>((r) => setTimeout(r, 0));

const SKIP_DIRS = new Set([".git", "node_modules", ".svn", ".hg", "__MACOSX"]);
const SKIP_FILES = new Set([".DS_Store", "Thumbs.db", "desktop.ini"]);
/** Credential-shaped files never import/export/publish. */
export function isSecretFilename(path: string): boolean {
  const base = path.split("/").pop() ?? "";
  return /^\.env(\..+)?$/i.test(base) || /^(credentials?|secrets?)\.(json|ya?ml|toml|txt)$/i.test(base)
    || /\.(pem|key|p12|pfx|keystore|jks)$/i.test(base) || /^id_(rsa|ed25519|ecdsa)/i.test(base);
}
const TEXT_EXT =
  /\.(html?|css|m?js|json|txt|md|markdown|xml|svg|ya?ml|toml|csv|webmanifest|map|php|rss|atom|htaccess)$/i;

export class LocalSiteError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

/**
 * Normalise an imported path to a safe site-relative POSIX path.
 * Returns null for anything that must never be written: absolute paths,
 * drive letters, `..` traversal (zip-slip), empty/dot segments only.
 */
export function sanitizeSitePath(raw: string): string | null {
  if (!raw) return null;
  const unified = raw.replace(/\\/g, "/").trim();
  if (/^[a-zA-Z]:\//.test(unified) || unified.startsWith("/")) return null;
  const parts: string[] = [];
  for (const part of unified.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") return null;
    if (part.includes("\0")) return null;
    parts.push(part);
  }
  return parts.length ? parts.join("/") : null;
}

export function isTextPath(path: string): boolean {
  return TEXT_EXT.test(path) || /(^|\/)\.[^/]+$/.test(path);
}


export function fileBytes(file: LocalSiteFile): Uint8Array {
  if (file.base64 !== undefined) return base64ToBytes(file.base64);
  return new TextEncoder().encode(file.content ?? "");
}

function looksBinary(bytes: Uint8Array): boolean {
  const probe = bytes.subarray(0, Math.min(bytes.length, 8192));
  return probe.includes(0);
}

export interface ImportEntry {
  path: string;
  bytes: Uint8Array;
}

/**
 * Turn raw imported entries (folder walk, zip contents, loose files)
 * into the in-app file model: traversal rejected, .git/node_modules
 * skipped with a notice, a single wrapper folder stripped when the
 * site clearly lives inside it. No file-count/size limits.
 */
export function importEntries(
  entries: ImportEntry[],
  opts: ImportOptions = {},
): LocalImportResult {
  throwIfAborted(opts.signal);
  const notices: string[] = [];
  const skippedDirs = new Set<string>();
  let skippedFiles = 0;
  const accepted: Array<{ path: string; bytes: Uint8Array }> = [];

  for (const entry of entries) {
    if (entry.path.endsWith("/") || entry.path.endsWith("\\")) continue; // dir marker
    const clean = sanitizeSitePath(entry.path);
    if (!clean) {
      throw new LocalSiteError(
        "unsafe_path",
        `“${entry.path}” points outside the site folder, so the import was stopped for safety. Remove that entry and import again.`,
      );
    }
    const segments = clean.split("/");
    const skipDir = segments.slice(0, -1).find((s) => SKIP_DIRS.has(s));
    if (skipDir) {
      skippedDirs.add(skipDir);
      continue;
    }
    if (SKIP_FILES.has(segments[segments.length - 1]!)) {
      skippedFiles++;
      continue;
    }
    if (isSecretFilename(clean)) {
      notices.push(`Skipped “${clean}” — credential files are never imported, exported, or published.`);
      continue;
    }
    accepted.push({ path: clean, bytes: entry.bytes });
  }

  if (accepted.length === 0) {
    throw new LocalSiteError(
      "empty_import",
      "No site files were found in that selection. Pick the folder or .zip that contains your site’s HTML files (usually index.html).",
    );
  }
  const totalBytes = accepted.reduce((sum, f) => sum + f.bytes.length, 0);

  // Strip a single wrapper folder (zip of "mysite/…", folder pick
  // "mysite/…") when every file lives under it and the site root
  // (index.html) is inside it rather than beside it.
  let paths = accepted.map((f) => f.path);
  if (opts.stripCommonRoot !== false && paths.every((p) => p.includes("/"))) {
    const root = paths[0]!.split("/")[0]!;
    if (paths.every((p) => p.startsWith(`${root}/`)) && paths.includes(`${root}/index.html`)) {
      paths = paths.map((p) => p.slice(root.length + 1));
      notices.push(`Imported the site inside the “${root}” folder.`);
    }
  }

  const seen = new Set<string>();
  const files: LocalSiteFile[] = accepted.map((entry, i) => {
    const path = paths[i]!;
    if (seen.has(path.normalize('NFC').toLowerCase())) {
      throw new LocalSiteError(
        "duplicate_path",
        `“${path}” appears more than once in that selection, so the import was stopped. Remove the duplicate and import again.`,
      );
    }
    seen.add(path.normalize('NFC').toLowerCase());
    if (isTextPath(path) && !looksBinary(entry.bytes)) {
      try {
        // Strict UTF-8; BOM preserved as U+FEFF so re-export is byte-identical.
        return { path, content: new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(entry.bytes) };
      } catch {
        return { path, base64: bytesToBase64(entry.bytes) }; // Latin-1/UTF-16 etc: keep bytes exact
      }
    }
    return { path, base64: bytesToBase64(entry.bytes) };
  });

  if (skippedDirs.size > 0) {
    notices.push(
      `Skipped ${[...skippedDirs].join(", ")} — version-control and dependency folders are not part of the published site.`,
    );
  }
  if (skippedFiles > 0) notices.push(`Skipped ${skippedFiles} operating-system junk file(s).`);
  if (!files.some((f) => /\.html?$/i.test(f.path))) {
    notices.push("No HTML pages found — you can still edit files here, but a static site usually starts with index.html.");
  }
  files.sort((a, b) => a.path.localeCompare(b.path));
  return { files, notices, totalBytes };
}

/** Import a .zip archive's bytes (zip-slip safe via importEntries). */
/**
 * Pre-scan zip central directory BEFORE inflating. This is a security
 * guard, not a size limit: any number/size of files is accepted; only
 * an absurd compression ratio (tiny archive claiming ~1000x expansion)
 * is rejected as a zip bomb. ZIP64 sizes/counts are parsed, not refused.
 */
export function prescanZip(bytes: Uint8Array): { entries: number; totalUncompressed: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65536); i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new LocalSiteError("bad_zip", "That file could not be read as a .zip archive. Re-create the zip from your site folder and import it again.");
  let entries = view.getUint16(eocd + 10, true);
  let offset = view.getUint32(eocd + 16, true);
  if (entries === 0xffff || offset === 0xffffffff) {
    // ZIP64: locator sits 20 bytes before the classic EOCD.
    const loc = eocd - 20;
    if (loc >= 0 && view.getUint32(loc, true) === 0x07064b50) {
      const z64 = Number(view.getBigUint64(loc + 8, true));
      if (z64 + 56 <= bytes.length && view.getUint32(z64, true) === 0x06064b50) {
        entries = Number(view.getBigUint64(z64 + 32, true));
        offset = Number(view.getBigUint64(z64 + 48, true));
      }
    }
  }
  let total = 0;
  for (let n = 0; n < entries; n++) {
    if (offset + 46 > bytes.length || view.getUint32(offset, true) !== 0x02014b50) break;
    let uncompressed = view.getUint32(offset + 24, true);
    let compressed = view.getUint32(offset + 20, true);
    const nameLen = view.getUint16(offset + 28, true);
    const extraLen = view.getUint16(offset + 30, true);
    const commentLen = view.getUint16(offset + 32, true);
    if (uncompressed === 0xffffffff || compressed === 0xffffffff) {
      // ZIP64 extra field (0x0001): 8-byte sizes in fixed order.
      let ex = offset + 46 + nameLen;
      const exEnd = ex + extraLen;
      while (ex + 4 <= exEnd) {
        const tag = view.getUint16(ex, true);
        const len = view.getUint16(ex + 2, true);
        if (tag === 0x0001) {
          let q = ex + 4;
          if (uncompressed === 0xffffffff) { uncompressed = Number(view.getBigUint64(q, true)); q += 8; }
          if (compressed === 0xffffffff) { compressed = Number(view.getBigUint64(q, true)); }
          break;
        }
        ex += 4 + len;
      }
    }
    total += uncompressed;
    if (uncompressed > BOMB_MIN_UNCOMPRESSED && compressed > 0 && uncompressed / compressed > BOMB_MAX_RATIO) {
      throw new LocalSiteError("zip_bomb", "That .zip expands at an impossible ratio for a real website, so it was stopped as a possible zip bomb. If this is genuinely your site, import the folder instead of a .zip.");
    }
    offset += 46 + nameLen + extraLen + commentLen;
  }
  if (total > BOMB_MIN_UNCOMPRESSED && bytes.length > 0 && total / bytes.length > BOMB_MAX_RATIO) {
    throw new LocalSiteError("zip_bomb", "That .zip expands at an impossible ratio for a real website, so it was stopped as a possible zip bomb. If this is genuinely your site, import the folder instead of a .zip.");
  }
  return { entries, totalUncompressed: total };
}

export function importZip(bytes: Uint8Array, opts: ImportOptions = {}): LocalImportResult {
  throwIfAborted(opts.signal);
  prescanZip(bytes); // zip-bomb guard before any inflation
  let unzipped: Record<string, Uint8Array>;
  try {
    unzipped = unzipSync(bytes);
  } catch {
    throw new LocalSiteError(
      "bad_zip",
      "That file could not be read as a .zip archive. Re-create the zip from your site folder and import it again.",
    );
  }
  return importEntries(
    Object.entries(unzipped).map(([path, data]) => ({ path, bytes: data })),
    opts,
  );
}

/**
 * Chunked async import: conversion yields to the UI every few files /
 * megabytes so a 10,000-file, 800 MB site shows progress and can be
 * cancelled instead of freezing the app. Same result as importEntries.
 */
export async function importEntriesAsync(
  entries: ImportEntry[],
  opts: ImportOptions = {},
): Promise<LocalImportResult> {
  throwIfAborted(opts.signal);
  // importEntries does the safety/skip/wrapper work; run it in slices by
  // pre-converting nothing — the heavy part is base64/text conversion,
  // which importEntries performs synchronously. To keep the UI alive we
  // first walk entries with progress + yields (validating abort), then
  // delegate. Conversion of very large binaries is chunked inside
  // bytesToBase64 already; yielding here keeps progress honest.
  let bytesSeen = 0;
  for (let i = 0; i < entries.length; i++) {
    throwIfAborted(opts.signal);
    bytesSeen += entries[i]!.bytes.length;
    if (i % 100 === 99 || bytesSeen > 16 * 1024 * 1024) {
      opts.onProgress?.(i + 1, entries.length, `Preparing ${entries[i]!.path}`);
      bytesSeen = 0;
      await yieldToUi();
    }
  }
  opts.onProgress?.(entries.length, entries.length, "Finishing import");
  return importEntries(entries, opts);
}

/**
 * Streaming .zip import: inflate chunk-by-chunk from any async byte
 * source (e.g. File.stream()) with progress + cancel and the same
 * compression-ratio bomb guard applied live. No size/count limits.
 */
export async function importZipStreaming(
  source: AsyncIterable<Uint8Array>,
  opts: ImportOptions & { totalCompressedBytes?: number } = {},
): Promise<LocalImportResult> {
  const entries: ImportEntry[] = [];
  let compressedSeen = 0;
  let uncompressedSeen = 0;
  let failure: Error | null = null;
  const unzip = new Unzip((file) => {
    const chunks: Uint8Array[] = [];
    file.ondata = (err, data, final) => {
      if (err) { failure = err instanceof Error ? err : new Error(String(err)); return; }
      if (data?.length) {
        chunks.push(data);
        uncompressedSeen += data.length;
        if (uncompressedSeen > BOMB_MIN_UNCOMPRESSED && compressedSeen > 0 &&
            uncompressedSeen / compressedSeen > BOMB_MAX_RATIO) {
          failure = new LocalSiteError("zip_bomb", "That .zip expands at an impossible ratio for a real website, so it was stopped as a possible zip bomb. If this is genuinely your site, import the folder instead of a .zip.");
        }
      }
      if (final) {
        const total = chunks.reduce((n, c) => n + c.length, 0);
        const bytes = new Uint8Array(total);
        let at = 0;
        for (const c of chunks) { bytes.set(c, at); at += c.length; }
        entries.push({ path: file.name, bytes });
        opts.onProgress?.(entries.length, 0, `Unpacking ${file.name}`);
      }
    };
    file.start();
  });
  unzip.register(UnzipInflate);
  for await (const chunk of source) {
    throwIfAborted(opts.signal);
    if (failure) throw failure;
    compressedSeen += chunk.length;
    unzip.push(chunk, false);
    if (failure) throw failure;
    opts.onProgress?.(compressedSeen, opts.totalCompressedBytes ?? 0, "Reading .zip");
    await yieldToUi();
  }
  unzip.push(new Uint8Array(), true);
  if (failure) throw failure;
  throwIfAborted(opts.signal);
  if (entries.length === 0) {
    throw new LocalSiteError("bad_zip", "That file could not be read as a .zip archive. Re-create the zip from your site folder and import it again.");
  }
  return importEntriesAsync(entries, opts);
}

/**
 * Files to write out on export: base files with draft edits applied.
 * Draft HTML that still carries Gutenberg block comments is cleaned to
 * plain static HTML; every other file is byte-identical to import.
 */
export function exportFiles(
  base: LocalSiteFile[],
  drafts: Record<string, string> = {},
): LocalSiteFile[] {
  const byPath = new Map<string, LocalSiteFile>();
  for (const f of base) { const clean = sanitizeSitePath(f.path); if (clean && !isSecretFilename(clean)) byPath.set(clean, { ...f, path: clean }); }
  for (const [path, content] of Object.entries(drafts)) {
    const clean = sanitizeSitePath(path);
    if (!clean || isSecretFilename(clean)) continue;
    byPath.set(clean, { path: clean, content });
  }
  const out = [...byPath.values()].map((file) => {
    if (file.content !== undefined && /\.html?$/i.test(file.path) && file.content.includes("<!-- wp:")) {
      return { path: file.path, content: `${blocksToHtml(file.content)}\n` };
    }
    return file;
  });
  out.sort((a, b) => a.path.localeCompare(b.path));
  return out;
}

/** Export the site as .zip bytes (paths at zip root, no wrapper). */
export function exportZip(base: LocalSiteFile[], drafts: Record<string, string> = {}): Uint8Array {
  const data: Record<string, Uint8Array> = {};
  for (const file of exportFiles(base, drafts)) data[file.path] = fileBytes(file);
  return zipSync(data, { level: 6 });
}

/**
 * Streaming .zip export: deflate file-by-file, yielding between files,
 * with progress + cancel. Returns zip bytes in parts (hand straight to
 * a Blob for download; concat only where a single buffer is required).
 * No size/count limits.
 */
export async function exportZipParts(
  base: LocalSiteFile[],
  drafts: Record<string, string> = {},
  opts: ImportOptions = {},
): Promise<Uint8Array[]> {
  const files = exportFiles(base, drafts);
  const parts: Uint8Array[] = [];
  let failure: Error | null = null;
  const zip = new Zip((err, data) => {
    if (err) { failure = err instanceof Error ? err : new Error(String(err)); return; }
    if (data?.length) parts.push(data);
  });
  for (let i = 0; i < files.length; i++) {
    throwIfAborted(opts.signal);
    if (failure) throw failure;
    const file = files[i]!;
    const entry = new ZipDeflate(file.path, { level: 6 });
    zip.add(entry);
    const bytes = fileBytes(file);
    const SLICE = 8 * 1024 * 1024;
    for (let at = 0; at < bytes.length; at += SLICE) {
      throwIfAborted(opts.signal);
      entry.push(bytes.subarray(at, at + SLICE), at + SLICE >= bytes.length);
      if (bytes.length > SLICE) await yieldToUi();
    }
    if (bytes.length === 0) entry.push(bytes, true);
    opts.onProgress?.(i + 1, files.length, `Packing ${file.path}`);
    if (i % 50 === 49) await yieldToUi();
  }
  zip.end();
  if (failure) throw failure;
  return parts;
}

/** A fresh blank local site: index.html + style.css, ready to edit. */
export function blankLocalSiteFiles(name: string): LocalSiteFile[] {
  const title = name.trim() || "My site";
  const escaped = title.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return [
    {
      path: "index.html",
      content: [
        "<!DOCTYPE html>",
        '<html lang="en">',
        "<head>",
        '<meta charset="utf-8">',
        '<meta name="viewport" content="width=device-width, initial-scale=1">',
        `<title>${escaped}</title>`,
        '<link rel="stylesheet" href="style.css">',
        "</head>",
        "<body>",
        `<h1>${escaped}</h1>`,
        "<p>Your new static site. Edit this page in Gutenberg or the HTML tab, then export it as a .zip or save it to a folder — no GitHub needed.</p>",
        "</body>",
        "</html>",
        "",
      ].join("\n"),
    },
    {
      path: "style.css",
      content: "body {\n  font-family: system-ui, sans-serif;\n  margin: 2rem auto;\n  max-width: 44rem;\n  padding: 0 1rem;\n  line-height: 1.6;\n}\n",
    },
  ];
}

/** Selective streaming unzip for GitHub zipball pulls: inflate ONLY the
 *  wanted paths (editable files), skipping binaries/assets in-place so a
 *  10k-file / 800 MB export never fully expands in memory. Zipball entries
 *  carry a top wrapper folder (owner-repo-sha/) which is stripped. */
export function importZipEntries(
  bytes: Uint8Array,
  wanted: Map<string, { sha?: string }>,
): Array<{ path: string; content: string; sha?: string }> {
  const out: Array<{ path: string; content: string; sha?: string }> = [];
  const unzip = new Unzip();
  unzip.register(UnzipInflate);
  unzip.onfile = (file) => {
    const rel = file.name.includes("/") ? file.name.slice(file.name.indexOf("/") + 1) : file.name;
    const meta = wanted.get(rel);
    if (!meta || file.name.endsWith("/")) return; // skip without inflating
    const chunks: Uint8Array[] = [];
    file.ondata = (err, data, final) => {
      if (err) return;
      if (data?.length) chunks.push(data);
      if (final) {
        const total = chunks.reduce((n, c) => n + c.length, 0);
        const buf = new Uint8Array(total);
        let at = 0;
        for (const c of chunks) { buf.set(c, at); at += c.length; }
        out.push({ path: rel, content: new TextDecoder().decode(buf), sha: meta.sha });
      }
    };
    file.start();
  };
  unzip.push(bytes, true);
  out.sort((a, b) => a.path.localeCompare(b.path));
  return out;
}

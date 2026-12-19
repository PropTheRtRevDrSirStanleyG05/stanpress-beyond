// Local static-site import/export — no GitHub required. GPLv2+.
//
// A local site is a plain file tree (HTML/CSS/JS/media) imported from a
// folder, a .zip, or loose files on this device, edited in Gutenberg /
// HTML source like a pulled GitHub site, and exported back out as a
// .zip or written to a chosen folder. Binary assets travel as base64 in
// the in-app model and are restored byte-identical on export.
import { unzipSync, zipSync } from "fflate";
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

export const LOCAL_LIMITS = {
  maxFiles: 5000,
  maxTotalBytes: 200 * 1024 * 1024,
  maxFileBytes: 50 * 1024 * 1024,
} as const;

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
 * site clearly lives inside it, limits enforced with plain errors.
 */
export function importEntries(
  entries: ImportEntry[],
  opts: { stripCommonRoot?: boolean } = {},
): LocalImportResult {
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
    if (entry.bytes.length > LOCAL_LIMITS.maxFileBytes) {
      throw new LocalSiteError(
        "file_too_large",
        `“${clean}” is larger than ${Math.round(LOCAL_LIMITS.maxFileBytes / 1024 / 1024)} MB, the per-file import limit. Host very large media separately (for example on the Internet Archive) and hotlink it instead.`,
      );
    }
    accepted.push({ path: clean, bytes: entry.bytes });
  }

  if (accepted.length === 0) {
    throw new LocalSiteError(
      "empty_import",
      "No site files were found in that selection. Pick the folder or .zip that contains your site’s HTML files (usually index.html).",
    );
  }
  if (accepted.length > LOCAL_LIMITS.maxFiles) {
    throw new LocalSiteError(
      "too_many_files",
      `That selection has ${accepted.length} files; StanPress imports up to ${LOCAL_LIMITS.maxFiles} files per site. Remove build folders or split the site, then import again.`,
    );
  }
  const totalBytes = accepted.reduce((sum, f) => sum + f.bytes.length, 0);
  if (totalBytes > LOCAL_LIMITS.maxTotalBytes) {
    throw new LocalSiteError(
      "site_too_large",
      `That site is larger than ${Math.round(LOCAL_LIMITS.maxTotalBytes / 1024 / 1024)} MB in total, the local import limit. Host large media separately (for example on the Internet Archive) and hotlink it instead.`,
    );
  }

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
/** Pre-scan zip central directory: reject zip bombs BEFORE inflating. */
export function prescanZip(bytes: Uint8Array): { entries: number; totalUncompressed: number } {
  // Find End Of Central Directory (last 64KiB + 22).
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65536); i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new LocalSiteError("bad_zip", "That file could not be read as a .zip archive. Re-create the zip from your site folder and import it again.");
  const entries = view.getUint16(eocd + 10, true);
  let offset = view.getUint32(eocd + 16, true);
  let total = 0;
  for (let n = 0; n < entries; n++) {
    if (offset + 46 > bytes.length || view.getUint32(offset, true) !== 0x02014b50) break;
    const uncompressed = view.getUint32(offset + 24, true);
    if (uncompressed === 0xffffffff) throw new LocalSiteError("too_big", "That .zip uses ZIP64 sizes StanPress cannot safely verify. Split the site into smaller zips and import again.");
    total += uncompressed;
    if (uncompressed > LOCAL_LIMITS.maxFileBytes || total > LOCAL_LIMITS.maxTotalBytes) {
      throw new LocalSiteError("too_big", `That .zip expands to more than StanPress can safely import (limit ${Math.round(LOCAL_LIMITS.maxTotalBytes / 1048576)} MB total, ${Math.round(LOCAL_LIMITS.maxFileBytes / 1048576)} MB per file). Remove large media (host it on Internet Archive instead) and try again.`);
    }
    offset += 46 + view.getUint16(offset + 28, true) + view.getUint16(offset + 30, true) + view.getUint16(offset + 32, true);
  }
  if (entries > LOCAL_LIMITS.maxFiles) throw new LocalSiteError("too_many", `That .zip has ${entries} files — StanPress imports up to ${LOCAL_LIMITS.maxFiles}. Remove dependency/build folders and try again.`);
  return { entries, totalUncompressed: total };
}

export function importZip(bytes: Uint8Array): LocalImportResult {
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
  );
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
    if (!clean) continue;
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

// Internet Archive: xauth login -> S3 keys, S3-like PUT uploads, hotlinks,
// embed markup. GPLv2+.
//
// Endpoint verification (2026-12-18, web search): the official
// `internetarchive` Python library authenticates via the xauthn endpoint
// (API_BASE_URL = '/services/xauthn/', "Authorization (i.e. `ia configure`)
// now uses the archive.org xauthn endpoint"), and IA's S3 docs specify
// `Authorization: LOW <access>:<secret>`, `x-amz-auto-make-bucket:1`, and
// `x-amz-meta-<name>` metadata headers against https://s3.us.archive.org/.
// The xauth login response shape is parsed defensively (several known
// nestings) because IA does not publish a stable schema for it.
import type { FetchFn, IaKeys } from "./types";
import { escapeHtml } from "./transform";

export class IaError extends Error {
  constructor(message: string, public status?: number) {
    super(message); this.name = "IaError";
  }
}

export const IA_XAUTH_LOGIN_URL = "https://archive.org/services/xauthn/?op=login";
export const IA_S3_BASE = "https://s3.us.archive.org";

/** Extract S3 keys from any of the known xauth response nestings. */
export function parseIaKeys(json: unknown): IaKeys {
  const root = (json ?? {}) as Record<string, unknown>;
  if (root.success === false) {
    const v = root.values as { reason?: string } | undefined;
    throw new IaError(`Internet Archive login failed: ${v?.reason ?? "invalid credentials"}`);
  }
  const values = (root.values ?? root) as Record<string, unknown>;
  const s3 = (values.s3 ?? root.s3 ?? {}) as Record<string, unknown>;
  const access = (s3.access ?? values.access ?? values.access_key) as string | undefined;
  const secret = (s3.secret ?? values.secret ?? values.secret_key) as string | undefined;
  if (!access || !secret)
    throw new IaError("Internet Archive login succeeded but no S3 keys were returned; fetch keys manually from https://archive.org/account/s3.php");
  return {
    access, secret,
    screenname: (values.screenname ?? values.itemname) as string | undefined,
    email: values.email as string | undefined,
  };
}

/**
 * Log in with email/password and return ONLY the S3 keys.
 * The password is used for this single request and never stored, logged,
 * or returned; callers must persist only the returned keys (secret store).
 */
export async function iaLogin(email: string, password: string,
  fetchFn: FetchFn = (u, i) => fetch(u, i)): Promise<IaKeys> {
  let res: Response;
  try {
    res = await fetchFn(IA_XAUTH_LOGIN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams({ email, password }).toString(),
    });
  } finally {
    password = ""; // drop our reference immediately after the request
  }
  const text = await res.text();
  let json: unknown;
  try { json = JSON.parse(text); }
  catch { throw new IaError(`Internet Archive login returned non-JSON (HTTP ${res.status}).`, res.status); }
  if (!res.ok && (json as { success?: boolean }).success !== true)
    throw new IaError(`Internet Archive login failed (HTTP ${res.status}).`, res.status);
  return parseIaKeys(json);
}

// ------------------------------------------------------------- identifiers
/** IA identifiers: lowercase alnum, `-`, `_`, `.`; 5-100 chars, must start
 *  with an alphanumeric. Returns a sanitized identifier or throws. */
export function sanitizeIdentifier(raw: string): string {
  let id = raw.toLowerCase().trim()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/-{2,}/g, "-").replace(/^[._-]+/, "").replace(/[._-]+$/, "");
  if (id.length > 100) id = id.slice(0, 100).replace(/[._-]+$/, "");
  if (id.length < 5) throw new IaError(`Identifier "${raw}" is too short after sanitizing (min 5 chars): "${id}"`);
  return id;
}
export function isValidIdentifier(id: string): boolean {
  return /^[a-z0-9][a-z0-9._-]{3,98}[a-z0-9]$/.test(id) && id.length >= 5 && id.length <= 100;
}
/** Deterministic-ish unique identifier from a title + suffix seed. */
export function generateIdentifier(title: string, seed: string): string {
  const suffix = seed.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 8) || "media";
  const base = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80);
  return sanitizeIdentifier(`${base || "stanpress"}-${suffix}`);
}

// ------------------------------------------------------------------ upload
export interface IaUploadRequest {
  url: string;
  method: "PUT";
  headers: Record<string, string>;
}
export interface IaMetadata {
  title?: string;
  description?: string;
  creator?: string;
  subject?: string | string[];
  collection?: string;
  mediatype?: "movies" | "audio" | "image" | "texts" | "data" | "web";
  [key: string]: string | string[] | undefined;
}

/** Build the S3 PUT request (pure; testable without network). */
export function buildUploadRequest(args: {
  identifier: string; filename: string; keys: IaKeys;
  metadata?: IaMetadata; contentType?: string; makeBucket?: boolean;
}): IaUploadRequest {
  const id = sanitizeIdentifier(args.identifier);
  const file = args.filename.split("/").map(encodeURIComponent).join("/");
  const headers: Record<string, string> = {
    Authorization: `LOW ${args.keys.access}:${args.keys.secret}`,
    "x-amz-auto-make-bucket": args.makeBucket === false ? "0" : "1",
  };
  if (args.contentType) headers["Content-Type"] = args.contentType;
  const meta = args.metadata ?? {};
  let subjectIdx = 0;
  for (const [k, v] of Object.entries(meta)) {
    if (v === undefined) continue;
    const name = k.toLowerCase().replace(/[^a-z0-9-]/g, "-");
    if (Array.isArray(v)) {
      // Numbered headers for multi-value fields: x-amz-meta01-subject, ...
      for (const item of v)
        headers[`x-amz-meta${String(++subjectIdx).padStart(2, "0")}-${name}`] = item;
    } else {
      // Header values must be latin-1 safe; URI-encode non-ASCII per IA docs
      // convention (values are uri-decoded server-side when prefixed uri()).
      headers[`x-amz-meta-${name}`] = /[^\x20-\x7e]/.test(v) ? `uri(${encodeURIComponent(v)})` : v;
    }
  }
  return { url: `${IA_S3_BASE}/${id}/${file}`, method: "PUT", headers };
}

export async function iaUpload(args: {
  identifier: string; filename: string; keys: IaKeys;
  body: BodyInit; metadata?: IaMetadata; contentType?: string;
  fetchFn?: FetchFn;
}): Promise<{ identifier: string; filename: string; url: string; hotlink: string }> {
  const req = buildUploadRequest(args);
  const fetchFn = args.fetchFn ?? ((u, i) => fetch(u, i));
  const res = await fetchFn(req.url, { method: "PUT", headers: req.headers, body: args.body });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new IaError(`IA upload failed (HTTP ${res.status}): ${detail.slice(0, 300)}`, res.status);
  }
  const id = sanitizeIdentifier(args.identifier);
  return { identifier: id, filename: args.filename, url: req.url, hotlink: hotlinkUrl(id, args.filename) };
}

// ------------------------------------------------------------ hotlink/embed
export function hotlinkUrl(identifier: string, filename: string): string {
  const file = filename.split("/").map(encodeURIComponent).join("/");
  return `https://archive.org/download/${sanitizeIdentifier(identifier)}/${file}`;
}
export function detailsUrl(identifier: string): string {
  return `https://archive.org/details/${sanitizeIdentifier(identifier)}`;
}

const VIDEO_EXT = new Set(["mp4", "webm", "ogv", "mov", "m4v"]);
const AUDIO_EXT = new Set(["mp3", "ogg", "oga", "wav", "flac", "m4a", "opus"]);
const IMAGE_EXT = new Set(["jpg", "jpeg", "png", "gif", "webp", "avif", "svg"]);
export type MediaKind = "video" | "audio" | "image" | "file";
export function mediaKind(filename: string): MediaKind {
  const ext = filename.split(".").pop()?.toLowerCase() ?? "";
  if (VIDEO_EXT.has(ext)) return "video";
  if (AUDIO_EXT.has(ext)) return "audio";
  if (IMAGE_EXT.has(ext)) return "image";
  return "file";
}

export function buildEmbedMarkup(args: {
  identifier: string; filename: string; alt?: string; poster?: string;
  width?: number; height?: number; caption?: string;
}): string {
  const url = escapeHtml(hotlinkUrl(args.identifier, args.filename));
  const kind = mediaKind(args.filename);
  const dims = `${args.width ? ` width="${args.width}"` : ""}${args.height ? ` height="${args.height}"` : ""}`;
  let inner: string;
  if (kind === "video") {
    const poster = args.poster ? ` poster="${escapeHtml(args.poster)}"` : "";
    inner = `<video preload="metadata" controls${poster}${dims} src="${url}"></video>`;
  } else if (kind === "audio") {
    inner = `<audio preload="metadata" controls src="${url}"></audio>`;
  } else if (kind === "image") {
    const alt = escapeHtml(args.alt ?? args.filename.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " "));
    inner = `<img src="${url}" alt="${alt}" loading="lazy"${dims} onerror="this.onerror=null;this.src='${escapeHtml(detailsUrl(args.identifier))}';">`;
  } else {
    inner = `<a href="${url}">${escapeHtml(args.alt ?? args.filename)}</a>`;
  }
  return args.caption
    ? `<figure>${inner}<figcaption>${escapeHtml(args.caption)}</figcaption></figure>`
    : inner;
}

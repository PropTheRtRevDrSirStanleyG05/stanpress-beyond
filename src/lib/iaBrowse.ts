// Internet Archive account browsing for the WordPress media browser.
//
// Stanley (2026-12-19): "The WordPress media browser should also be able
// to hook into your Internet Archive Account so you can easily hotlink
// already uploaded media without reuploading it."
//
// Design: the HOST app does every IA request. The WordPress instance
// (Playground iframe) only ever receives item/file metadata and public
// archive.org/download hotlink URLs over the postMessage bridge below —
// S3 keys never enter the WP page, its JS, logs, or exported HTML.
// (archive.org's advancedsearch/metadata APIs do send
// `Access-Control-Allow-Origin: *`, verified live 2026-12-19, so CORS
// would not block WP-side calls; host-proxying is still the right call:
// the account identity/keys live host-side, errors get the same
// plain-language treatment as uploads, and the WP core stays free of
// credentials.)
//
// Own-uploads listing, two routes:
//  1. advancedsearch `uploader:"<email>"` — titles, mediatype, dates,
//     server-side search + pagination. The optional email is a local
//     account label supplied alongside the S3 keys.
//  2. S3 root bucket list with the stored keys (GET s3.us.archive.org/
//     with LOW auth lists the account's items as buckets) — works with
//     S3 keys alone, no email known. Titles/search are client-side over
//     identifiers; opening an item fetches its metadata anyway.
//
// GPL-2.0-or-later.
import type { FetchFn, IaKeys } from "./types";
import { httpFetch } from "./httpFetch";
import {
  IaError,
  defaultMetadata,
  describeIaError,
  formatBytes,
  hotlinkUrl,
  humanizeFilename,
  iaUpload,
  mediaKind,
  suggestIdentifier,
  type IaErrorCode,
  type IaRequestOptions,
  type MediaKind,
} from "./ia";

export const IA_ADVANCEDSEARCH_URL = "https://archive.org/advancedsearch.php";
export const IA_METADATA_URL = "https://archive.org/metadata";
export const IA_S3_ROOT_URL = "https://s3.us.archive.org/";

export interface IaBrowseItem {
  identifier: string;
  title: string;
  mediatype: string;
  /** ISO date string when IA reports one. */
  publicDate?: string;
  creator?: string;
  /** Item thumbnail (archive.org services/img), safe to hotlink. */
  thumbnailUrl: string;
  detailsUrl: string;
}

export interface IaBrowseFile {
  identifier: string;
  filename: string;
  kind: MediaKind;
  /** IA format label, e.g. "JPEG", "h.264", "VBR MP3". */
  format: string;
  sizeBytes?: number;
  sizeLabel: string;
  /** Public hotlink: https://archive.org/download/<id>/<file>. */
  url: string;
  /** Preview image URL for images; item thumbnail otherwise. */
  thumbnailUrl: string;
  /** Alt text suggestion from item title / filename. */
  alt: string;
  title: string;
}

export interface IaBrowsePage {
  items: IaBrowseItem[];
  page: number;
  rows: number;
  total: number;
  /** Which route produced the list (for honest UI copy). */
  source: "search" | "buckets";
}

export interface IaItemFiles {
  identifier: string;
  title: string;
  mediatype: string;
  files: IaBrowseFile[];
  /** Files hidden because they are IA bookkeeping, not media. */
  hiddenCount: number;
}

/** Account identity the host can browse with. Keys stay host-side. */
export interface IaBrowseAccount {
  keys?: IaKeys | null;
  email?: string;
  /** Legacy display-only value; never used as an authentication mechanism. */
  screenname?: string;
}

export function iaAccountEmail(account: IaBrowseAccount | null | undefined): string {
  const candidates = [account?.keys?.email, account?.email];
  for (const c of candidates) {
    if (c && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.trim())) return c.trim();
  }
  return "";
}

function escapeHtmlAttr(v: string): string { return String(v).replace(/&/g,"&amp;").replace(/"/g,"&quot;").replace(/</g,"&lt;"); }
function escapeHtmlText(v: string): string { return String(v).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;"); }

export function iaAccountSignedIn(account: IaBrowseAccount | null | undefined): boolean {
  return Boolean(account?.keys?.access && account?.keys?.secret) || iaAccountEmail(account) !== "";
}

/** Escape a value for a quoted advancedsearch field term. */
export function escapeIaQueryTerm(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

/**
 * advancedsearch query for the account's own uploads, optionally
 * narrowed by a free-text search over title/identifier.
 */
export function buildUploaderQuery(email: string, search?: string): string {
  const base = `uploader:"${escapeIaQueryTerm(email.trim())}"`;
  const term = (search ?? "").trim();
  if (!term) return base;
  const words = term.split(/\s+/).filter(Boolean).slice(0, 8);
  const clauses = words.map((w) => {
    const safe = escapeIaQueryTerm(w.replace(/[()\[\]{}^~*?:|&!+\-]/g, " "));
    return `(title:("${safe}"*) OR identifier:("${safe}"*))`;
  });
  return `${base} AND ${clauses.join(" AND ")}`;
}

export function advancedSearchUrl(args: {
  email: string;
  search?: string;
  page?: number;
  rows?: number;
}): string {
  const params = new URLSearchParams();
  params.set("q", buildUploaderQuery(args.email, args.search));
  for (const field of ["identifier", "title", "mediatype", "publicdate", "creator"]) {
    params.append("fl[]", field);
  }
  params.set("sort[]", "publicdate desc");
  params.set("rows", String(clampRows(args.rows)));
  params.set("page", String(Math.max(1, Math.floor(args.page ?? 1))));
  params.set("output", "json");
  return `${IA_ADVANCEDSEARCH_URL}?${params.toString()}`;
}

function clampRows(rows?: number): number {
  if (!rows || !Number.isFinite(rows)) return 24;
  return Math.min(100, Math.max(1, Math.floor(rows)));
}

export function iaThumbnailUrl(identifier: string): string {
  return `https://archive.org/services/img/${encodeURIComponent(identifier)}`;
}

function asString(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(asString).filter(Boolean).join(", ");
  if (typeof value === "number") return String(value);
  return "";
}

/** Parse an advancedsearch JSON response into browse items. Pure. */
export function parseAdvancedSearch(json: unknown): { items: IaBrowseItem[]; total: number } {
  const root = (json ?? {}) as { response?: { numFound?: unknown; docs?: unknown } };
  const docs = Array.isArray(root.response?.docs) ? root.response.docs : [];
  const items: IaBrowseItem[] = [];
  for (const doc of docs as Array<Record<string, unknown>>) {
    const identifier = asString(doc.identifier).trim();
    if (!identifier) continue;
    items.push({
      identifier,
      title: asString(doc.title).trim() || humanizeFilename(identifier) || identifier,
      mediatype: asString(doc.mediatype).trim() || "data",
      publicDate: asString(doc.publicdate).trim() || undefined,
      creator: asString(doc.creator).trim() || undefined,
      thumbnailUrl: iaThumbnailUrl(identifier),
      detailsUrl: `https://archive.org/details/${encodeURIComponent(identifier)}`,
    });
  }
  const total = Number(root.response?.numFound);
  return { items, total: Number.isFinite(total) ? total : items.length };
}

/**
 * Parse the S3 root bucket list (XML) into item identifiers. IA item
 * identifiers are bucket names. Pure; tolerant of namespace prefixes.
 */
export function parseS3BucketList(xml: string): string[] {
  const names: string[] = [];
  const re = /<(?:[A-Za-z0-9_-]+:)?Name>([^<]+)<\/(?:[A-Za-z0-9_-]+:)?Name>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) !== null) {
    const name = (m[1] ?? "").trim();
    if (name && !names.includes(name)) names.push(name);
  }
  return names;
}

/** IA bookkeeping files that are never insertable media. */
const HIDDEN_FILE_RE =
  /(^|\/)(__ia_thumb\.jpg|.*_thumb\.(jpg|jpeg|png)|.*_(files|meta|scandata|reviews|dq)\.xml|.*\.torrent|.*_archive\.torrent|.*\.sqlite|.*_jp2\.zip|.*_djvu\.txt|.*_djvu\.xml|.*_text\.pdf|.*_bw\.pdf|.*\.m3u8|.*_spectrogram\.png)$/i;

export function isHiddenIaFile(filename: string, source?: string): boolean {
  if (source === "metadata") return true;
  return HIDDEN_FILE_RE.test(filename);
}

const MIME_BY_EXT: Record<string, string> = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif",
  webp: "image/webp", avif: "image/avif", svg: "image/svg+xml", bmp: "image/bmp",
  mp4: "video/mp4", webm: "video/webm", ogv: "video/ogg", mov: "video/quicktime",
  m4v: "video/x-m4v", mp3: "audio/mpeg", ogg: "audio/ogg", oga: "audio/ogg",
  wav: "audio/wav", flac: "audio/flac", m4a: "audio/mp4", opus: "audio/opus",
  pdf: "application/pdf",
};

export function iaFileMime(filename: string): string {
  const ext = filename.split(".").pop()?.toLowerCase() ?? "";
  return MIME_BY_EXT[ext] ?? "application/octet-stream";
}

/** Parse archive.org/metadata/<id> JSON into insertable files. Pure. */
export function parseItemFiles(identifier: string, json: unknown): IaItemFiles {
  const root = (json ?? {}) as {
    metadata?: Record<string, unknown>;
    files?: Array<Record<string, unknown>>;
  };
  const meta = root.metadata ?? {};
  const title = asString(meta.title).trim() || humanizeFilename(identifier) || identifier;
  const mediatype = asString(meta.mediatype).trim() || "data";
  const rawFiles = Array.isArray(root.files) ? root.files : [];
  const files: IaBrowseFile[] = [];
  let hiddenCount = 0;
  for (const raw of rawFiles) {
    const filename = asString(raw.name).trim();
    if (!filename) continue;
    if (isHiddenIaFile(filename, asString(raw.source))) {
      hiddenCount++;
      continue;
    }
    const kind = mediaKind(filename);
    const size = Number(raw.size);
    const sizeBytes = Number.isFinite(size) && size >= 0 ? size : undefined;
    const url = hotlinkUrl(identifier, filename);
    files.push({
      identifier,
      filename,
      kind,
      format: asString(raw.format).trim() || filename.split(".").pop()?.toUpperCase() || "File",
      sizeBytes,
      sizeLabel: sizeBytes === undefined ? "unknown size" : formatBytes(sizeBytes),
      url,
      thumbnailUrl: kind === "image" ? url : iaThumbnailUrl(identifier),
      alt: kind === "image" ? title : humanizeFilename(filename) || title,
      title: humanizeFilename(filename) || title,
    });
  }
  // Originals first within a kind; images/video/audio before documents.
  const kindRank: Record<MediaKind, number> = { image: 0, video: 1, audio: 2, pdf: 3, file: 4 };
  files.sort(
    (a, b) =>
      kindRank[a.kind] - kindRank[b.kind] ||
      a.filename.localeCompare(b.filename),
  );
  return { identifier, title, mediatype, files, hiddenCount };
}

/**
 * What inserting a file means in Gutenberg: block name + attributes.
 * No attachment id — the block hotlinks archive.org directly, nothing
 * is uploaded or imported into the WP media library.
 */
export interface IaInsertDescriptor {
  block: "core/image" | "core/video" | "core/audio" | "core/file" | "core/paragraph";
  attributes: Record<string, unknown>;
  /** Attachment-shaped object for wp.media selection consumers. */
  attachment: Record<string, unknown>;
}

export function iaInsertDescriptor(file: IaBrowseFile): IaInsertDescriptor {
  const attachment: Record<string, unknown> = {
    // No id: deliberately not a media-library attachment.
    url: file.url,
    link: file.url,
    alt: file.alt,
    caption: "",
    title: file.title,
    filename: file.filename,
    mime: iaFileMime(file.filename),
    type: file.kind === "pdf" ? "application" : file.kind,
    subtype: file.filename.split(".").pop()?.toLowerCase() ?? "",
    sizes: { full: { url: file.url } },
    stanpressIa: { identifier: file.identifier, filename: file.filename, kind: file.kind },
  };
  switch (file.kind) {
    case "image":
      return {
        block: "core/image",
        attributes: { url: file.url, alt: file.alt, sizeSlug: "full", linkDestination: "none" },
        attachment,
      };
    case "video":
      return { block: "core/video", attributes: { src: file.url }, attachment };
    case "audio":
      return { block: "core/audio", attributes: { src: file.url }, attachment };
    case "pdf":
      return {
        block: "core/file",
        attributes: { href: file.url, fileName: file.filename, textLinkHref: file.url },
        attachment,
      };
    default:
      return {
        block: "core/paragraph",
        attributes: {
          content: `<a href="${escapeHtmlAttr(file.url)}">${escapeHtmlText(file.title)}</a>`,
        },
        attachment,
      };
  }
}

/**
 * Gallery insert descriptor: core/gallery whose inner core/image
 * blocks hotlink url+alt with NO id — pure hotlink, no attachment is
 * registered for any image (mirrors ia-media-browser.js gallery flow).
 * Non-image files are dropped (a gallery holds images only).
 */
export interface IaGalleryDescriptor {
  block: "core/gallery";
  innerBlocks: Array<{
    block: "core/image";
    attributes: { url: string; alt: string; sizeSlug: string; linkDestination: string };
  }>;
  /** Attachment-shaped selection models (no id) for wp.media consumers. */
  attachments: Array<Record<string, unknown>>;
}

export function iaGalleryDescriptor(files: IaBrowseFile[]): IaGalleryDescriptor {
  const images = files.filter((f) => f.kind === "image");
  return {
    block: "core/gallery",
    innerBlocks: images.map((f) => ({
      block: "core/image" as const,
      attributes: {
        url: f.url,
        alt: f.alt,
        sizeSlug: "full",
        linkDestination: "none",
      },
    })),
    attachments: images.map((f) => iaInsertDescriptor(f).attachment),
  };
}

/**
 * Featured-image request for POST stanpress/v1/featured-image: the
 * hotlink URL+alt saved to the post's _stanpress_thumbnail_url/_alt
 * meta. No attachment id anywhere; core featured_media stays 0.
 * Returns null for non-image files or a missing post id.
 */
export function iaFeaturedImageRequest(
  file: IaBrowseFile,
  postId: number,
): { post_id: number; url: string; alt: string } | null {
  if (file.kind !== "image" || !Number.isInteger(postId) || postId <= 0) {
    return null;
  }
  return { post_id: postId, url: file.url, alt: file.alt };
}

/** Plain HTML for classic-editor insertion (no attachment). */
export function iaInsertHtml(file: IaBrowseFile): string {
  const esc = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  switch (file.kind) {
    case "image":
      return `<img src="${esc(file.url)}" alt="${esc(file.alt)}" />`;
    case "video":
      return `<video controls src="${esc(file.url)}"></video>`;
    case "audio":
      return `<audio controls src="${esc(file.url)}"></audio>`;
    default:
      return `<a href="${esc(file.url)}">${esc(file.title)}</a>`;
  }
}

/* ---------------------------------------------------------- IA requests */

interface BrowseDeps {
  fetchFn?: FetchFn;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  timeoutMs?: number;
}

const defaultFetch: FetchFn = httpFetch;
const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * GET with deadline + bounded retry on 429/5xx/network (IA asks clients
 * to slow down rather than hammer; Retry-After honoured when present).
 */
async function iaGet(
  what: string,
  url: string,
  headers: Record<string, string>,
  deps: BrowseDeps,
): Promise<Response> {
  const fetchFn = deps.fetchFn ?? defaultFetch;
  const sleep = deps.sleep ?? defaultSleep;
  const random = deps.random ?? Math.random;
  const timeoutMs = deps.timeoutMs ?? 20_000;
  let lastError: IaError | undefined;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) {
      const backoff = Math.min(8_000, 800 * 2 ** (attempt - 1)) * (0.75 + random() * 0.5);
      await sleep(backoff);
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchFn(url, {
        method: "GET",
        headers: { Accept: "application/json", ...headers },
        signal: controller.signal,
      });
      if (res.ok) return res;
      const code: IaErrorCode =
        res.status === 429 ? "rate_limited" : res.status >= 500 ? "server"
        : res.status === 401 || res.status === 403 ? "invalid_keys" : "unknown";
      lastError = new IaError(`${what} failed (HTTP ${res.status}).`, res.status, code);
      await res.text().catch(() => "");
      if (code !== "rate_limited" && code !== "server") throw lastError;
      const retryAfter = Number(res.headers.get("retry-after"));
      if (Number.isFinite(retryAfter) && retryAfter > 0 && attempt < 2) {
        await sleep(Math.min(30_000, retryAfter * 1000));
      }
    } catch (err) {
      if (err instanceof IaError && err.code === "invalid_keys") throw err;
      if (err instanceof IaError && err.code === "unknown") throw err;
      const aborted = (err as { name?: string })?.name === "AbortError";
      lastError = new IaError(
        aborted ? `${what} timed out.` : `${what} could not reach archive.org.`,
        undefined,
        aborted ? "timeout" : "network",
      );
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError ?? new IaError(`${what} failed.`, undefined, "unknown");
}

/** List the account's own uploads (search route, bucket fallback). */
export async function listOwnIaItems(
  account: IaBrowseAccount,
  args: { search?: string; page?: number; rows?: number } & BrowseDeps = {},
): Promise<IaBrowsePage> {
  const page = Math.max(1, Math.floor(args.page ?? 1));
  const rows = clampRows(args.rows);
  const email = iaAccountEmail(account);
  if (email) {
    const res = await iaGet(
      "Listing your Internet Archive uploads",
      advancedSearchUrl({ email, search: args.search, page, rows }),
      {},
      args,
    );
    const parsed = parseAdvancedSearch(await res.json().catch(() => null));
    return { items: parsed.items, page, rows, total: parsed.total, source: "search" };
  }
  const keys = account.keys;
  if (!keys?.access || !keys?.secret) {
    throw new IaError(
      "Connect Internet Archive in StanPress with your S3 key pair first.",
      undefined,
      "missing_keys",
    );
  }
  const res = await iaGet(
    "Listing your Internet Archive uploads",
    IA_S3_ROOT_URL,
    { Authorization: `LOW ${keys.access}:${keys.secret}`, Accept: "application/xml" },
    args,
  );
  let identifiers = parseS3BucketList(await res.text().catch(() => ""));
  const term = (args.search ?? "").trim().toLowerCase();
  if (term) identifiers = identifiers.filter((id) => id.toLowerCase().includes(term));
  identifiers.sort((a, b) => a.localeCompare(b));
  const total = identifiers.length;
  const slice = identifiers.slice((page - 1) * rows, page * rows);
  return {
    items: slice.map((identifier) => ({
      identifier,
      title: humanizeFilename(identifier) || identifier,
      mediatype: "data",
      thumbnailUrl: iaThumbnailUrl(identifier),
      detailsUrl: `https://archive.org/details/${encodeURIComponent(identifier)}`,
    })),
    page,
    rows,
    total,
    source: "buckets",
  };
}

/** Files inside one of the account's items, ready to hotlink. */
export async function listIaItemFiles(
  identifier: string,
  deps: BrowseDeps = {},
): Promise<IaItemFiles> {
  const id = identifier.trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{2,}$/.test(id)) {
    throw new IaError("That Internet Archive item name is not valid.", undefined, "invalid_identifier");
  }
  const res = await iaGet(
    "Loading that Internet Archive item",
    `${IA_METADATA_URL}/${encodeURIComponent(id)}`,
    {},
    deps,
  );
  const json = (await res.json().catch(() => null)) as { metadata?: unknown } | null;
  if (!json || typeof json !== "object" || !("metadata" in json)) {
    throw new IaError(
      "Internet Archive could not find that item. It may still be processing after upload.",
      404,
      "unknown",
    );
  }
  return parseItemFiles(id, json);
}

/**
 * Upload a NEW file to the account and return it ready to hotlink.
 * Stanley clarification (2026-12-19): uploading new media to IA with
 * automatic hotlinking must work from the media browser too, not only
 * browsing existing uploads. The host performs the S3 PUT with the
 * stored keys; the WP tab sends the file bytes over the bridge and
 * gets back the public hotlink descriptor. No local WP import happens
 * unless the user ticked "keep a local copy" (handled WP-side).
 */
export async function uploadNewIaFile(
  account: IaBrowseAccount,
  args: {
    filename: string;
    bytes: ArrayBuffer;
    contentType?: string;
    title?: string;
  } & BrowseDeps,
): Promise<IaBrowseFile> {
  const keys = account.keys;
  if (!keys?.access || !keys?.secret) {
    throw new IaError(
      "Connect Internet Archive in StanPress with your S3 key pair first.",
      undefined,
      "missing_keys",
    );
  }
  const filename = args.filename.split(/[\\/]/).pop()?.trim() ?? "";
  if (!filename) {
    throw new IaError("That file has no name to upload.", undefined, "unknown");
  }
  if (!args.bytes || args.bytes.byteLength === 0) {
    throw new IaError("That file is empty (0 bytes); Internet Archive will reject it.", undefined, "unknown");
  }
  const title = args.title?.trim() || humanizeFilename(filename) || filename;
  const identifier = await suggestIdentifier(title, {
    fetchFn: args.fetchFn,
    sleep: args.sleep,
    random: args.random,
  });
  const result = await iaUpload({
    identifier,
    filename,
    keys,
    body: args.bytes,
    contentType: args.contentType || iaFileMime(filename),
    metadata: defaultMetadata({ title, filename }),
    fetchFn: args.fetchFn,
    sleep: args.sleep,
    random: args.random,
    sizeBytes: args.bytes.byteLength,
  });
  const kind = mediaKind(filename);
  return {
    identifier: result.identifier,
    filename: result.filename,
    kind,
    format: filename.split(".").pop()?.toUpperCase() || "File",
    sizeBytes: args.bytes.byteLength,
    sizeLabel: formatBytes(args.bytes.byteLength),
    url: result.hotlink,
    thumbnailUrl: kind === "image" ? result.hotlink : iaThumbnailUrl(result.identifier),
    alt: kind === "image" ? title : humanizeFilename(filename) || title,
    title,
  };
}

/* ------------------------------------------------------- host<->WP bridge */

/**
 * postMessage protocol between the WP media-browser tab (Playground
 * iframe) and the StanPress host. Requests carry an id; responses echo
 * it. Only metadata + public hotlink URLs cross — never keys.
 */
export const IA_BRIDGE_SOURCE = "stanpress-ia-media";

export interface IaBridgeRequest {
  source: typeof IA_BRIDGE_SOURCE;
  type: "status" | "list-items" | "list-files" | "open-media-screen" | "upload-file";
  id: string;
  search?: string;
  page?: number;
  rows?: number;
  identifier?: string;
  /** upload-file payload: file bytes cross to the host, keys never cross back. */
  filename?: string;
  contentType?: string;
  title?: string;
  bytes?: ArrayBuffer;
}

export interface IaBridgeResponse {
  source: typeof IA_BRIDGE_SOURCE;
  type: "response";
  id: string;
  ok: boolean;
  /** status payload */
  signedIn?: boolean;
  accountLabel?: string;
  /** list-items payload */
  page?: IaBrowsePage;
  /** list-files payload */
  item?: IaItemFiles;
  /** upload-file payload: the new file, ready to hotlink-insert. */
  file?: IaBrowseFile;
  /** plain-language error (describeIaError rendering) */
  error?: { title: string; message: string; nextStep: string; code: string };
}

export function isIaBridgeRequest(data: unknown): data is IaBridgeRequest {
  if (!data || typeof data !== "object") return false;
  const d = data as Record<string, unknown>;
  return (
    d.source === IA_BRIDGE_SOURCE &&
    typeof d.id === "string" &&
    ["status", "list-items", "list-files", "open-media-screen", "upload-file"].includes(String(d.type))
  );
}

/**
 * Handle one bridge request host-side. `onOpenMediaScreen` lets the
 * host navigate to its Media screen to connect S3 keys. Never throws; errors
 * come back as plain language for the tab to show with a Retry button.
 */
export async function handleIaBridgeRequest(
  request: IaBridgeRequest,
  account: IaBrowseAccount | null,
  deps: BrowseDeps & { onOpenMediaScreen?: () => void } = {},
): Promise<IaBridgeResponse> {
  const base: IaBridgeResponse = { source: IA_BRIDGE_SOURCE, type: "response", id: request.id, ok: true };
  try {
    switch (request.type) {
      case "status": {
        const email = iaAccountEmail(account ?? {});
        return {
          ...base,
          signedIn: iaAccountSignedIn(account),
          accountLabel: email || undefined,
        };
      }
      case "open-media-screen":
        deps.onOpenMediaScreen?.();
        return base;
      case "list-items": {
        if (!iaAccountSignedIn(account)) {
          return { ...base, ok: false, signedIn: false };
        }
        const page = await listOwnIaItems(account ?? {}, {
          search: request.search,
          page: request.page,
          rows: request.rows,
          ...deps,
        });
        return { ...base, signedIn: true, page };
      }
      case "list-files": {
        if (!iaAccountSignedIn(account)) {
          return { ...base, ok: false, signedIn: false };
        }
        const item = await listIaItemFiles(request.identifier ?? "", deps);
        return { ...base, signedIn: true, item };
      }
      case "upload-file": {
        if (!iaAccountSignedIn(account) || !account?.keys) {
          return { ...base, ok: false, signedIn: false };
        }
        const file = await uploadNewIaFile(account, {
          filename: request.filename ?? "",
          bytes: request.bytes ?? new ArrayBuffer(0),
          contentType: request.contentType,
          title: request.title,
          ...deps,
        });
        return { ...base, signedIn: true, file };
      }
    }
  } catch (err) {
    const described = describeIaError(err);
    return {
      ...base,
      ok: false,
      signedIn: iaAccountSignedIn(account),
      error: {
        title: described.title,
        message: described.message,
        nextStep: described.nextStep,
        code: described.code,
      },
    };
  }
}

/**
 * Origins allowed to talk to the host bridge: the bundled Playground
 * loopback (deterministic 127.0.0.1:5400) and, in dev, an explicitly
 * configured remote origin. Anything else is ignored — a random page
 * in another frame must not be able to enumerate the account.
 */
export function isAllowedIaBridgeOrigin(origin: string, extraOrigins: string[] = []): boolean {
  if (origin === "http://127.0.0.1:5400") return true;
  return extraOrigins.includes(origin);
}

export type { IaRequestOptions };

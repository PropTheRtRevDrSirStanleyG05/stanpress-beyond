// GitHub client: OAuth Device Flow, PAT validation, repo browsing, and
// atomic multi-file pushes via the Git Data API (blobs -> tree -> commit ->
// ref update). Fetch is injectable for tests. GPLv2+.
//
// Robustness layer (all backwards compatible):
//  - retry with exponential backoff + jitter on 429/5xx/secondary rate
//    limits and transient network/timeout failures, honoring Retry-After
//    and x-ratelimit-reset; rate-limit state exposed via lastRateLimit
//  - per-request timeout + AbortSignal passthrough
//  - plain-language coded errors (auth_expired, rate_limited,
//    branch_not_found, empty_repo, network, timeout, push_incomplete, ...)
//    with describeGitHubError() for UI copy
//  - paginated branches, truncated-tree per-directory fallback walk
//  - binary files (base64 end-to-end) and >1MB contents via the blobs API
//  - push validation (50MB warn / 100MB GitHub hard limit, commit message)
//  - prune-remote-only deletions (opt-in), rename detection for display
//  - resumable push (resumePush) and a pure serializable PushQueue
import type {
  BranchSummary, DiffEntry, FetchFn, GitHubUser, LocalFile, PushPlan,
  PushResult, RepoSummary, TreeEntry,
} from "./types";
import { httpFetch } from "./httpFetch";

// ------------------------------------------------------------------ errors
export interface RateLimitState {
  limit: number | null;
  remaining: number | null;
  /** Epoch milliseconds when the window resets, when GitHub reports it. */
  resetAt: number | null;
  resource?: string;
  /** Server-requested wait (Retry-After), when present. */
  retryAfterMs?: number;
}

export interface GitHubErrorExtra {
  commitSha?: string;
  treeSha?: string;
  rateLimit?: RateLimitState | null;
  retryAfterMs?: number;
  /** Raw server message, when the headline message is plain-language. */
  detail?: string;
  cause?: unknown;
}

function finiteOr(n: number, fallback: number): number { return Number.isFinite(n) && n > 0 ? n : fallback; }

export class GitHubError extends Error {
  commitSha?: string;
  treeSha?: string;
  rateLimit?: RateLimitState | null;
  retryAfterMs?: number;
  detail?: string;
  cause?: unknown;
  constructor(message: string, public status?: number, public code?: string, extra?: GitHubErrorExtra) {
    super(message); this.name = "GitHubError";
    if (extra) Object.assign(this, extra);
  }
}
/** Thrown when the remote head moved since the plan was built. When the
 *  move is only noticed after our commit was created, commitSha carries
 *  that (unpublished) commit so the UI can offer resume/re-pull. */
export class ConflictError extends GitHubError {
  constructor(public expected: string, public actual: string, commitSha?: string) {
    super(`Remote head moved: expected ${expected}, found ${actual}. Re-pull before pushing.`, 409, "conflict",
      commitSha ? { commitSha } : undefined);
    this.name = "ConflictError";
  }
}
/** The commit exists on GitHub but the branch ref could not be moved, so
 *  the published site is unchanged. resumePush(plan, commitSha) finishes
 *  the job by moving only the ref — no blob re-upload. */
export class PushIncompleteError extends GitHubError {
  constructor(commitSha: string, treeSha: string | undefined, cause: unknown) {
    const status = cause instanceof GitHubError ? cause.status : undefined;
    super(
      "Your commit was created on GitHub but the branch could not be updated, " +
      "so the published site is unchanged. Retry to finish publishing — " +
      "no files need to be uploaded again.",
      status, "push_incomplete",
      { commitSha, treeSha, cause, detail: cause instanceof Error ? cause.message : String(cause) });
    this.name = "PushIncompleteError";
  }
}

export interface DescribedGitHubError {
  title: string; message: string; nextStep: string; code?: string;
}
/** Plain-language title/message/next-step for UI display. */
export function describeGitHubError(err: unknown): DescribedGitHubError {
  const e = err instanceof GitHubError ? err : undefined;
  const code = e?.code;
  const raw = err instanceof Error ? err.message : String(err);
  const byCode: Record<string, Omit<DescribedGitHubError, "code">> = {
    auth_expired: {
      title: "GitHub sign-in expired",
      message: "GitHub rejected the saved sign-in — it has expired or been revoked.",
      nextStep: "Sign in to GitHub again, then retry.",
    },
    invalid_token: {
      title: "Token not accepted",
      message: "That personal access token is empty or malformed.",
      nextStep: "Paste a valid token, or sign in with Device Flow instead.",
    },
    rate_limited: {
      title: "GitHub rate limit reached",
      message: "GitHub is asking us to slow down; too many requests in a short window.",
      nextStep: e?.retryAfterMs
        ? `Wait about ${Math.max(1, Math.ceil(e.retryAfterMs / 1000))} seconds, then retry.`
        : "Wait a few minutes, then retry. Signing in raises the limit.",
    },
    branch_not_found: {
      title: "Branch not found",
      message: raw,
      nextStep: "Pick another branch, or create this branch on GitHub first.",
    },
    empty_repo: {
      title: "Repository is empty",
      message: "This repository has no commits yet, so there is no branch to publish to.",
      nextStep: "Add an initial commit on GitHub (for example a README), then pull again.",
    },
    conflict: {
      title: "Site changed on GitHub",
      message: "Someone (or another device) pushed to this branch since you pulled.",
      nextStep: "Pull the latest version, re-apply your edits, then push again.",
    },
    network: {
      title: "Could not reach GitHub",
      message: "The connection to GitHub failed before it answered.",
      nextStep: "Check your internet connection, then retry. Your draft is safe locally.",
    },
    timeout: {
      title: "GitHub took too long",
      message: "GitHub did not answer in time.",
      nextStep: "Retry — if it keeps timing out, check your connection.",
    },
    aborted: {
      title: "Cancelled",
      message: "The GitHub request was cancelled.",
      nextStep: "Retry when you are ready; nothing was changed on GitHub.",
    },
    push_incomplete: {
      title: "Publish almost finished",
      message: "Your commit was created on GitHub but the branch was not updated, so the live site is unchanged.",
      nextStep: "Retry publishing to finish — files do not need to be uploaded again.",
    },
    file_too_large: {
      title: "File too large for GitHub",
      message: raw,
      nextStep: "Remove or shrink the file (GitHub rejects files over 100 MB), or host large media on the Internet Archive and link to it.",
    },
    invalid_commit_message: {
      title: "Commit message needed",
      message: "A short message describing this publish is required.",
      nextStep: "Write a one-line summary, then push again.",
    },
    tree_truncated: {
      title: "Repository is very large",
      message: "GitHub could not list every file in this repository.",
      nextStep: "Point the site at a sub-folder of the repo, or remove generated files from the repo.",
    },
    expired_token: {
      title: "Sign-in code expired",
      message: "The device sign-in code expired before it was approved.",
      nextStep: "Start GitHub sign-in again and enter the new code promptly.",
    },
    access_denied: {
      title: "Sign-in denied",
      message: "Sign-in was denied on GitHub.",
      nextStep: "Start sign-in again and approve it, or use a personal access token.",
    },
    no_client_id: {
      title: "GitHub sign-in not configured",
      message: "No GitHub OAuth client ID is configured.",
      nextStep: "Restore the default client ID in Settings, or paste a personal access token.",
    },
    forbidden: {
      title: "GitHub refused the request",
      message: e?.detail ?? raw,
      nextStep: "Check the token has access to this repository (repo scope / repository permissions), then retry.",
    },
    not_found: {
      title: "Not found on GitHub",
      message: e?.detail ?? raw,
      nextStep: "Check the owner, repository, branch, and file path — and that your token can see private repositories.",
    },
    commit_not_found: {
      title: "Commit not found",
      message: raw,
      nextStep: "Pull again and push from the latest version.",
    },
    validation: {
      title: "GitHub rejected the change",
      message: e?.detail ?? raw,
      nextStep: "Fix the highlighted problem and retry.",
    },
    server_error: {
      title: "GitHub is having trouble",
      message: "GitHub returned a server error.",
      nextStep: "Wait a few minutes and retry; your draft is safe locally.",
    },
  };
  if (code && byCode[code]) return { ...byCode[code]!, code };
  if (e?.status === 401) return { ...byCode.auth_expired!, code: "auth_expired" };
  if (e?.status === 403) return { ...byCode.forbidden!, code: "forbidden" };
  if (e?.status === 404) return { ...byCode.not_found!, code: "not_found" };
  if (e?.status !== undefined && e.status >= 500) return { ...byCode.server_error!, code: "server_error" };
  return {
    title: "GitHub request failed",
    message: raw,
    nextStep: "Retry; if it keeps failing, check your connection and sign-in.",
    ...(code ? { code } : {}),
  };
}

// ---------------------------------------------------------------- utilities
const enc = new TextEncoder();
export function bytesToBase64(bytes: Uint8Array): string {
  // Chunked (3-byte aligned) so a several-hundred-MB asset never needs a
  // second full-size binary string beside the base64 result.
  const CHUNK = 0x8000 * 3;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += CHUNK) {
    const slice = bytes.subarray(i, Math.min(i + CHUNK, bytes.length));
    let bin = "";
    for (let j = 0; j < slice.length; j += 0x8000)
      bin += String.fromCharCode(...slice.subarray(j, j + 0x8000));
    parts.push(btoa(bin));
  }
  return parts.join("");
}
export function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.replace(/\s/g, "");
  const CHUNK = 0x8000 * 4; // multiple of 4: decodes independently
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let at = 0;
  for (let i = 0; i < clean.length; i += CHUNK) {
    const bin = atob(clean.slice(i, i + CHUNK));
    for (let j = 0; j < bin.length; j++) out[at++] = bin.charCodeAt(j);
  }
  return out.subarray(0, at);
}
export function utf8ToBase64(text: string): string {
  return bytesToBase64(enc.encode(text));
}
export function base64ToUtf8(b64: string): string {
  return new TextDecoder().decode(base64ToBytes(b64));
}
/** UTF-8 byte length without allocating an encoded copy (large files). */
export function utf8ByteLength(text: string): number {
  let n = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < text.length) {
      const d = text.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) { n += 4; i++; } else n += 3;
    } else n += 3;
  }
  return n;
}
/** Decoded byte length of a base64 string, without decoding it. */
export function base64ByteLength(b64: string): number {
  const clean = b64.replace(/\s/g, "");
  if (clean.length === 0) return 0;
  const pad = clean.endsWith("==") ? 2 : clean.endsWith("=") ? 1 : 0;
  return Math.floor(clean.length / 4) * 3 - pad;
}

/** Pure-TS SHA-1 (needed for git blob SHAs in any webview, sync). */
export function sha1Hex(data: Uint8Array): string {
  const ml = data.length;
  const withPad = new Uint8Array(((ml + 9 + 63) >> 6) << 6);
  withPad.set(data); withPad[ml] = 0x80;
  const dv = new DataView(withPad.buffer);
  dv.setUint32(withPad.length - 4, (ml * 8) >>> 0);
  dv.setUint32(withPad.length - 8, Math.floor(ml / 0x20000000));
  let h0 = 0x67452301, h1 = 0xefcdab89, h2 = 0x98badcfe, h3 = 0x10325476, h4 = 0xc3d2e1f0;
  const w = new Uint32Array(80);
  const rol = (x: number, n: number) => (x << n) | (x >>> (32 - n));
  for (let off = 0; off < withPad.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4);
    for (let i = 16; i < 80; i++) w[i] = rol(w[i - 3]! ^ w[i - 8]! ^ w[i - 14]! ^ w[i - 16]!, 1);
    let [a, b, c, d, e] = [h0, h1, h2, h3, h4];
    for (let i = 0; i < 80; i++) {
      let f: number, k: number;
      if (i < 20) { f = (b & c) | (~b & d); k = 0x5a827999; }
      else if (i < 40) { f = b ^ c ^ d; k = 0x6ed9eba1; }
      else if (i < 60) { f = (b & c) | (b & d) | (c & d); k = 0x8f1bbcdc; }
      else { f = b ^ c ^ d; k = 0xca62c1d6; }
      const tmp = (rol(a, 5) + f + e + k + w[i]!) | 0;
      e = d; d = c; c = rol(b, 30); b = a; a = tmp;
    }
    h0 = (h0 + a) | 0; h1 = (h1 + b) | 0; h2 = (h2 + c) | 0; h3 = (h3 + d) | 0; h4 = (h4 + e) | 0;
  }
  return [h0, h1, h2, h3, h4].map((h) => (h >>> 0).toString(16).padStart(8, "0")).join("");
}

/** Git blob SHA-1: sha1("blob <byteLength>\0" + content). */
export function gitBlobSha(content: string | Uint8Array): string {
  const body = typeof content === "string" ? enc.encode(content) : content;
  const header = enc.encode(`blob ${body.length}\0`);
  const all = new Uint8Array(header.length + body.length);
  all.set(header); all.set(body, header.length);
  return sha1Hex(all);
}
export function localFileSha(f: LocalFile): string {
  if (f.base64 !== undefined) return gitBlobSha(base64ToBytes(f.base64));
  return gitBlobSha(f.content ?? "");
}
/** Byte size of a local file. An explicit `size` hint (e.g. File.size from
 *  a picker, before content is loaded) is honored when larger. */
export function localFileSize(f: LocalFile): number {
  if (f.deleted) return 0;
  const computed = f.base64 !== undefined ? base64ByteLength(f.base64)
    : f.content !== undefined ? utf8ByteLength(f.content) : 0;
  return Math.max(computed, f.size ?? 0);
}

// ------------------------------------------------------------- validation
/** GitHub warns above 50 MB and hard-rejects files over 100 MB. */
export const GITHUB_WARN_FILE_BYTES = 50 * 1024 * 1024;
export const GITHUB_MAX_FILE_BYTES = 100 * 1024 * 1024;
export const MAX_GITHUB_FILE_BYTES = GITHUB_MAX_FILE_BYTES;
export const WARN_GITHUB_FILE_BYTES = GITHUB_WARN_FILE_BYTES;

export interface PushFileIssue { path: string; size: number; message: string; code: string }
export interface PushFilesValidation {
  ok: boolean; errors: PushFileIssue[]; warnings: PushFileIssue[];
}
const mb = (n: number) => `${(n / (1024 * 1024)).toFixed(1)} MB`;

/** Pre-flight check for a push: size limits, duplicate/unsafe paths, and
 *  content/base64 exclusivity. Pure — safe to run on every keystroke. */
export function validatePushFiles(
  files: LocalFile[],
  opts: { warnBytes?: number; maxBytes?: number } = {},
): PushFilesValidation {
  const warnBytes = opts.warnBytes ?? GITHUB_WARN_FILE_BYTES;
  const maxBytes = opts.maxBytes ?? GITHUB_MAX_FILE_BYTES;
  const errors: PushFileIssue[] = []; const warnings: PushFileIssue[] = [];
  const seen = new Set<string>();
  for (const f of files) {
    const size = localFileSize(f);
    if (seen.has(f.path))
      errors.push({ path: f.path, size, code: "duplicate_path", message: `"${f.path}" appears more than once in this push.` });
    seen.add(f.path);
    if (!f.path || f.path.startsWith("/") || f.path.includes("\\") || f.path.includes("\0")
      || f.path.split("/").some((seg) => seg === ".." || seg === "." || seg === "")
      || f.path === ".git" || f.path.startsWith(".git/"))
      errors.push({ path: f.path, size, code: "unsafe_path", message: `"${f.path}" is not a safe repository-relative path.` });
    if (f.content !== undefined && f.base64 !== undefined)
      errors.push({ path: f.path, size, code: "ambiguous_content", message: `"${f.path}" has both text and binary content; keep only one.` });
    if (f.deleted) continue;
    if (size > maxBytes)
      errors.push({ path: f.path, size, code: "file_too_large", message: `"${f.path}" is ${mb(size)} — GitHub rejects files over 100 MB.` });
    else if (size > warnBytes)
      warnings.push({ path: f.path, size, code: "file_large", message: `"${f.path}" is ${mb(size)} — GitHub warns above 50 MB and pushes will be slow. Consider hosting it on the Internet Archive.` });
  }
  return { ok: errors.length === 0, errors, warnings };
}

export interface CommitMessageValidation { ok: boolean; errors: string[]; warnings: string[] }
/** Empty message is an error; a subject over 72 chars (git convention) and
 *  a body glued to the subject are warnings, not blockers. */
export function validateCommitMessage(message: string): CommitMessageValidation {
  const errors: string[] = []; const warnings: string[] = [];
  const trimmed = (message ?? "").trim();
  if (!trimmed) errors.push("Write a short commit message describing this publish.");
  const lines = trimmed.split("\n");
  const subject = lines[0] ?? "";
  if (subject.length > 72)
    warnings.push(`Subject line is ${subject.length} characters; keep it to 72 or fewer so it reads well in GitHub's history.`);
  if (lines.length > 1 && (lines[1] ?? "").trim() !== "")
    warnings.push("Leave a blank line between the subject and the longer description.");
  return { ok: errors.length === 0, errors, warnings };
}

// ------------------------------------------------------------------- diff
export interface BuildDiffOptions {
  /** Remote files absent locally become deletions. Default false (safe:
   *  a partial pull must never wipe the site); UI opts in explicitly. */
  pruneRemoteOnly?: boolean;
}
/** Compare local files against a remote tree; unchanged files are marked so
 *  atomicPush can skip uploading their blobs. */
export function buildDiff(local: LocalFile[], remoteTree: TreeEntry[], opts: BuildDiffOptions = {}): DiffEntry[] {
  const remote = new Map(remoteTree.filter((t) => t.type === "blob").map((t) => [t.path, t.sha]));
  const seen = new Set<string>(); const diff: DiffEntry[] = [];
  for (const f of local) {
    seen.add(f.path);
    const remoteSha = remote.get(f.path);
    if (f.deleted) {
      if (remoteSha) diff.push({ path: f.path, status: "deleted", remoteSha });
      continue;
    }
    const localSha = localFileSha(f);
    if (!remoteSha) diff.push({ path: f.path, status: "added", localSha });
    else if (remoteSha !== localSha) diff.push({ path: f.path, status: "modified", localSha, remoteSha });
    else diff.push({ path: f.path, status: "unchanged", localSha, remoteSha });
  }
  if (opts.pruneRemoteOnly) {
    for (const [path, sha] of remote)
      if (!seen.has(path)) diff.push({ path, status: "deleted", remoteSha: sha });
  }
  return diff;
}
export function buildPushPlan(args: {
  owner: string; repo: string; branch: string; expectedHeadSha: string;
  message: string; files: LocalFile[]; remoteTree: TreeEntry[];
  pruneRemoteOnly?: boolean;
}): PushPlan {
  const { pruneRemoteOnly, ...rest } = args;
  return {
    ...rest,
    ...(pruneRemoteOnly !== undefined ? { pruneRemoteOnly } : {}),
    diff: buildDiff(args.files, args.remoteTree, { pruneRemoteOnly }),
  };
}

export interface RenameEntry { from: string; to: string; sha: string; status: "renamed" }
/** Display helper: a deleted path and an added path with identical blob
 *  SHA are almost certainly a rename. One-to-one, in diff order. The push
 *  itself stays delete+add (git has no rename operation). */
export function detectRenames(diff: DiffEntry[], local: LocalFile[] = [], remoteTree: TreeEntry[] = []): RenameEntry[] {
  const localSha = new Map(local.filter((f) => !f.deleted).map((f) => [f.path, localFileSha(f)]));
  const remoteSha = new Map(remoteTree.filter((t) => t.type === "blob").map((t) => [t.path, t.sha]));
  const addedBySha = new Map<string, string[]>();
  for (const d of diff) {
    if (d.status !== "added") continue;
    const sha = d.localSha ?? localSha.get(d.path);
    if (!sha) continue;
    const list = addedBySha.get(sha) ?? []; list.push(d.path); addedBySha.set(sha, list);
  }
  const renames: RenameEntry[] = [];
  for (const d of diff) {
    if (d.status !== "deleted") continue;
    const sha = d.remoteSha ?? remoteSha.get(d.path);
    if (!sha) continue;
    const candidates = addedBySha.get(sha);
    const to = candidates?.shift();
    if (to && to !== d.path) renames.push({ from: d.path, to, sha, status: "renamed" });
  }
  return renames;
}


export interface DetectedSiteProfile {
  root: string;
  kind: "wordpress-static-export" | "static" | "unknown";
  theme?: string;
  /** Every theme/plugin slug present in the export tree (generic
   *  inventory — a site is never just its active theme). */
  themes: string[];
  plugins: string[];
  muPlugins: string[];
  hasWrangler: boolean;
  htmlPages: number;
  totalFiles: number;
  summary: string;
}
/** Automatic detection from a repo tree (no downloads): site root,
 *  static WordPress export markers, theme, wrangler config. */
export function detectSiteProfile(tree: TreeEntry[]): DetectedSiteProfile {
  const paths = tree.filter((t) => t.type === "blob").map((t) => t.path);
  const set = new Set(paths);
  const roots = ["", "public", "dist", "build", "out", "docs", "_site"];
  let root = roots.find((r) => set.has(r ? `${r}/index.html` : "index.html")) ?? "";
  if (!set.has(root ? `${root}/index.html` : "index.html")) {
    const idx = paths.filter((p) => p.endsWith("/index.html")).sort((a, b) => a.length - b.length)[0];
    root = idx ? idx.slice(0, -"/index.html".length) : "";
  }
  const pre = root ? `${root}/` : "";
  const themePath = paths.find((p) =>
    p.startsWith(`${pre}wp-content/themes/`) && p.endsWith("/style.css") &&
    p.slice(`${pre}wp-content/themes/`.length).split("/").length === 2);
  const theme = themePath?.match(/wp-content\/themes\/([^/]+)\//)?.[1];
  const slugsUnder = (kind: string) => [...new Set(paths
    .filter((p) => p.startsWith(`${pre}wp-content/${kind}/`))
    .map((p) => p.slice(`${pre}wp-content/${kind}/`.length).split("/")[0])
    .filter((x): x is string => Boolean(x) && x !== "index.php"))].sort();
  const themes = slugsUnder("themes");
  const plugins = slugsUnder("plugins");
  const muPlugins = slugsUnder("mu-plugins");
  const wp = Boolean(themePath) || paths.some((p) => p.startsWith(`${pre}wp-includes/`));
  const hasWrangler = paths.some((p) => /(^|\/)wrangler\.(jsonc?|toml)$/.test(p));
  const htmlPages = paths.filter((p) => /\.html?$/.test(p)).length;
  const kind = wp ? "wordpress-static-export" : htmlPages ? "static" : "unknown";
  const summary = `${kind === "wordpress-static-export" ? "WordPress static export" : kind === "static" ? "Static site" : "Site"}`
    + ` at ${root ? root + "/" : "repo root"}${theme ? `, theme ${theme}` : ""}`
    + `${hasWrangler ? ", wrangler config" : ""}, ${htmlPages} HTML pages, ${paths.length} files`
    + `${themes.length ? `; themes: ${themes.join(", ")}` : ""}`
    + `${plugins.length ? `; ${plugins.length} plugins` : ""}`;
  return { root, kind, theme, themes, plugins, muPlugins, hasWrangler, htmlPages, totalFiles: paths.length, summary };
}

// ------------------------------------------------------------- device flow
/** Public Client ID of the registered "StanPress Beyond" GitHub OAuth App
 * (Device Flow enabled). A client_id is a public identifier, not a secret:
 * Device Flow uses no client secret, so this is safe to ship built in.
 * Users/self-hosters may override it in Settings (Advanced) with the
 * client ID of their own OAuth App; an empty override means "use this". */
export const DEFAULT_GITHUB_CLIENT_ID = "Ov23liNmhEnKEPlZhkzi";

/** Effective OAuth client_id: the user's override when non-blank, else the
 * built-in StanPress Beyond default. */
export function resolveGithubClientId(override?: string | null): string {
  const trimmed = override?.trim();
  return trimmed ? trimmed : DEFAULT_GITHUB_CLIENT_ID;
}
export interface DeviceCodeResponse {
  deviceCode: string; userCode: string; verificationUri: string;
  expiresIn: number; interval: number;
}
export type DevicePollResult =
  | { status: "authorized"; accessToken: string; tokenType: string; scope: string }
  | { status: "pending" } | { status: "slow_down"; interval: number }
  | { status: "expired" } | { status: "denied" };
export type DevicePollState = "pending" | "slow_down" | "expired" | "denied" | "authorized";

// ------------------------------------------------------------------- client

export interface PullProgress {
  stage: "tree" | "files" | "done";
  filesDone: number; filesTotal: number;
  bytesDone: number; bytesTotal: number;
}
const PULL_TEXT = /\.(html?|css|m?js|jsonc?|txt|md|xml|svg|ya?ml|toml|csv|webmanifest)$/i;
/** Files worth downloading on pull. Small sites: all text. Large static
 *  exports: pages + config + theme/custom CSS + knowledge/identity files
 *  only — media, wp-includes JS/CSS bundles and plugin assets stay
 *  tree-only (diff-safe, never deleted). NEVER a whole-repo zipball:
 *  a 771 MB export buffered through native HTTP + in-WebView unzip hung
 *  Android pulls for an hour with no progress (v0.1.3 device bug). */
export function selectPullFiles(tree: TreeEntry[], maxFileBytes = 2_000_000): TreeEntry[] {
  const blobs = tree.filter((t) => t.type === "blob" && (t.size === undefined || t.size <= maxFileBytes));
  const text = blobs.filter((t) => PULL_TEXT.test(t.path));
  const totalBytes = text.reduce((a, t) => a + (t.size ?? 0), 0);
  if (text.length <= 400 && totalBytes <= 20_000_000) return text;
  const essential = (path: string): boolean => {
    const p = path.toLowerCase();
    if (/\.html?$/.test(p)) return true;
    if (/(^|\/)(wrangler\.(jsonc?|toml)|_config\.ya?ml|robots\.txt|sitemap[^/]*\.xml|[^/]*-sitemap\.xml)$/.test(p)) return true;
    if (/(^|\/)(knowledge-pack|stanpress-ai)\//.test(p) && /\.(md|txt|jsonc?|html?)$/.test(p)) return true;
    if (/(^|\/)(soul|memory|personality)\.md$/.test(p)) return true;
    // Settings profile: theme/plugin/customizer settings preserved
    // across pull/publish (.stanpress/settings.json, no secrets).
    if (/(^|\/)\.stanpress\/settings\.json$/.test(p)) return true;
    // Theme CSS (incl. the remastered bundle) + non-WP custom CSS; skip
    // wp-includes/plugin asset trees — thousands of files, never edited here.
    if (p.endsWith(".css") && !p.includes("wp-includes/") && !p.includes("wp-content/plugins/")) return true;
    if (!p.includes("/") && /\.(txt|md|xml|jsonc?|ya?ml|toml)$/.test(p)) return true;
    return false;
  };
  return blobs.filter((t) => essential(t.path));
}

export interface GitHubRequestOptions {
  signal?: AbortSignal;
  /** Per-attempt timeout; 0 disables. Default from client options (30s). */
  timeoutMs?: number;
  /** Retries after the first attempt. Default from client options (3). */
  maxRetries?: number;
}
export interface GitHubClientOptions {
  token?: string;
  fetchFn?: FetchFn;
  apiBase?: string;      // default https://api.github.com
  oauthBase?: string;    // default https://github.com
  sleep?: (ms: number) => Promise<void>;
  /** Per-request timeout in ms (default 30_000; 0 disables). */
  timeoutMs?: number;
  /** Retries after the first attempt on 429/5xx/rate-limit/network (default 3). */
  maxRetries?: number;
  retryBaseDelayMs?: number;  // default 500
  /** Cap on any single retry wait; a longer server-requested wait surfaces
   *  as rate_limited with retryAfterMs instead of sleeping (default 60s). */
  retryMaxDelayMs?: number;
  random?: () => number;      // jitter source, injectable for tests
  now?: () => number;         // clock, injectable for tests
  onRateLimit?: (state: RateLimitState) => void;
}

export type GitHubTokenKind = "fine-grained" | "classic" | "oauth" | "unknown";
export function githubTokenKind(token: string): GitHubTokenKind {
  const t = token.trim();
  if (t.startsWith("github_pat_")) return "fine-grained";
  if (t.startsWith("ghp_")) return "classic";
  if (t.startsWith("gho_")) return "oauth";
  return "unknown";
}
export interface PatTokenInfo {
  kind: GitHubTokenKind;
  /** OAuth scopes from x-oauth-scopes; null when GitHub does not report
   *  them (fine-grained tokens carry per-repository permissions instead). */
  scopes: string[] | null;
  rateLimit: RateLimitState | null;
  warnings: string[];
}
export interface ValidatePatResult {
  user: GitHubUser; tokenInfo: PatTokenInfo; warnings: string[];
}

const seg = (s: string) => encodeURIComponent(s);
const pathSegs = (p: string) => p.split("/").map(encodeURIComponent).join("/");

/** Full repo scope: required so private site repos are visible/publishable.
 *  GitHub's consent screen therefore asks for private-repository access. */
export const GITHUB_OAUTH_SCOPE = "repo";
export function hasPrivateRepoScope(scopes: string[] | null | undefined): boolean {
  return Boolean(scopes?.includes("repo"));
}
export const INSUFFICIENT_SCOPE_MESSAGE =
  "Your GitHub sign-in does not include private-repository access, so private repos are hidden. Disconnect and sign in again, approving private-repository access, to see them.";

export class GitHubClient {
  private token?: string;
  private fetchFn: FetchFn;
  private apiBase: string;
  private oauthBase: string;
  private sleep: (ms: number) => Promise<void>;
  private timeoutMs: number;
  private maxRetries: number;
  private retryBaseDelayMs: number;
  private retryMaxDelayMs: number;
  private random: () => number;
  private now: () => number;
  private onRateLimit?: (state: RateLimitState) => void;
  /** Most recent rate-limit headers seen on any response, if reported. */
  lastRateLimit: RateLimitState | null = null;

  constructor(opts: GitHubClientOptions = {}) {
    this.token = opts.token;
    this.fetchFn = opts.fetchFn ?? httpFetch;
    this.apiBase = (opts.apiBase ?? "https://api.github.com").replace(/\/$/, "");
    this.oauthBase = (opts.oauthBase ?? "https://github.com").replace(/\/$/, "");
    this.sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.timeoutMs = opts.timeoutMs ?? 30_000;
    this.maxRetries = opts.maxRetries ?? 3;
    this.retryBaseDelayMs = opts.retryBaseDelayMs ?? 500;
    this.retryMaxDelayMs = opts.retryMaxDelayMs ?? 60_000;
    this.random = opts.random ?? Math.random;
    this.now = opts.now ?? Date.now;
    this.onRateLimit = opts.onRateLimit;
  }
  setToken(t: string | undefined): void { this.token = t; }

  // ---- low-level plumbing: timeout/abort, rate-limit capture, retries
  private parseRateLimit(headers: Headers): RateLimitState | null {
    const limit = headers.get("x-ratelimit-limit");
    const remaining = headers.get("x-ratelimit-remaining");
    const reset = headers.get("x-ratelimit-reset");
    const retryAfter = headers.get("retry-after");
    if (limit === null && remaining === null && reset === null && retryAfter === null) return null;
    const num = (v: string | null) => (v === null || v === "" || Number.isNaN(Number(v)) ? null : Number(v));
    const state: RateLimitState = {
      limit: num(limit), remaining: num(remaining),
      resetAt: num(reset) === null ? null : num(reset)! * 1000,
    };
    const resource = headers.get("x-ratelimit-resource");
    if (resource) state.resource = resource;
    const ra = this.retryAfterMs(retryAfter);
    if (ra !== undefined) state.retryAfterMs = ra;
    return state;
  }
  private retryAfterMs(header: string | null): number | undefined {
    if (!header) return undefined;
    const secs = Number(header);
    if (!Number.isNaN(secs)) return Math.max(0, secs * 1000);
    const when = Date.parse(header);
    return Number.isNaN(when) ? undefined : Math.max(0, when - this.now());
  }
  private captureRateLimit(headers: Headers): RateLimitState | null {
    const state = this.parseRateLimit(headers);
    if (state) {
      this.lastRateLimit = state;
      try { this.onRateLimit?.(state); } catch { /* listener must not break requests */ }
    }
    return state;
  }
  private abortedError(): GitHubError {
    return new GitHubError("The GitHub request was cancelled.", undefined, "aborted");
  }
  private async sleepAbortable(ms: number, signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) throw this.abortedError();
    if (!signal) { await this.sleep(ms); return; }
    await Promise.race([
      this.sleep(ms),
      new Promise<never>((_, reject) =>
        signal.addEventListener("abort", () => reject(this.abortedError()), { once: true })),
    ]);
  }
  /** One fetch attempt (headers + body) with timeout + caller abort. Even
   *  a fetchFn that ignores AbortSignal cannot hang past the timeout. */
  private async fetchOnce(url: string, init: RequestInit, opts: GitHubRequestOptions):
    Promise<{ res: Response; text: string }> {
    const signal = opts.signal;
    if (signal?.aborted) throw this.abortedError();
    const timeoutMs = opts.timeoutMs ?? this.timeoutMs;
    const controller = new AbortController();
    let timedOut = false;
    const onAbort = () => controller.abort();
    signal?.addEventListener("abort", onAbort, { once: true });
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (timeoutMs > 0 && Number.isFinite(timeoutMs)) {
      timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
      (timer as unknown as { unref?: () => void }).unref?.();
    }
    try {
      return await Promise.race([
        (async () => {
          const res = await this.fetchFn(url, { ...init, signal: controller.signal });
          return { res, text: await res.text() };
        })(),
        new Promise<never>((_, reject) =>
          controller.signal.addEventListener("abort", () => reject(new Error("__aborted__")), { once: true })),
      ]);
    } catch (e) {
      if (signal?.aborted) throw this.abortedError();
      if (timedOut)
        throw new GitHubError(
          `GitHub did not answer within ${Math.round(timeoutMs / 1000)} seconds. Check your connection and try again.`,
          undefined, "timeout", { cause: e });
      if (e instanceof GitHubError) throw e;
      throw new GitHubError(
        "Could not reach GitHub. Check your internet connection and try again.",
        undefined, "network", { cause: e, detail: e instanceof Error ? e.message : String(e) });
    } finally {
      if (timer !== undefined) clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    }
  }
  private backoffMs(attempt: number): number {
    const exp = this.retryBaseDelayMs * 2 ** attempt;
    return Math.min(this.retryMaxDelayMs, exp + this.random() * this.retryBaseDelayMs);
  }

  private mapHttpError(args: {
    status: number; message: string; method: string; path: string;
    rateLimit: RateLimitState | null; rateLimited: boolean; retryAfterMs?: number;
  }): GitHubError {
    const { status, message, method, path, rateLimit, rateLimited, retryAfterMs } = args;
    const extra: GitHubErrorExtra = { detail: message, rateLimit, retryAfterMs };
    if (status === 401)
      return new GitHubError("GitHub sign-in expired or the token is invalid. Please sign in again.", status, "auth_expired", extra);
    if (rateLimited || status === 429)
      return new GitHubError("GitHub rate limit reached. Wait a bit, then try again.", status, "rate_limited", extra);
    if (status === 403)
      return new GitHubError(`GitHub refused this request: ${message}. Your token may not have access to this repository.`, status, "forbidden", extra);
    if (status === 404)
      return new GitHubError(`Not found on GitHub: ${message}`, status, "not_found", extra);
    if (status === 409 && /empty/i.test(message))
      return new GitHubError(
        "This repository is empty — it has no commits or branches yet. Add an initial commit on GitHub (for example a README), then pull again.",
        status, "empty_repo", extra);
    if (status === 409)
      return new GitHubError(`GitHub conflict: ${message}`, status, "conflict", extra);
    if (status === 422)
      return new GitHubError(`GitHub rejected the change: ${message}`, status, "validation", extra);
    if (status >= 500)
      return new GitHubError(`GitHub is having trouble (error ${status}). Wait a few minutes and try again.`, status, "server_error", extra);
    return new GitHubError(`GitHub ${method} ${path} failed (${status}): ${message}`, status, undefined, extra);
  }

  private async requestWithMeta<T>(path: string, init: RequestInit = {}, opts: GitHubRequestOptions = {}):
    Promise<{ data: T; headers: Headers; status: number }> {
    const method = init.method ?? "GET";
    const maxRetries = Math.max(0, opts.maxRetries ?? this.maxRetries);
    for (let attempt = 0; ; attempt++) {
      let res: Response; let text: string;
      try {
        ({ res, text } = await this.fetchOnce(`${this.apiBase}${path}`, {
          ...init,
          headers: {
            Accept: "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
            ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
            ...(init.body ? { "Content-Type": "application/json" } : {}),
            ...(init.headers as Record<string, string> | undefined),
          },
        }, opts));
      } catch (e) {
        const retryable = e instanceof GitHubError && (e.code === "network" || e.code === "timeout");
        if (retryable && attempt < maxRetries) {
          await this.sleepAbortable(this.backoffMs(attempt), opts.signal);
          continue;
        }
        throw e;
      }
      const rateLimit = this.captureRateLimit(res.headers);
      let json: unknown = undefined;
      try { json = text ? JSON.parse(text) : undefined; } catch { /* keep text */ }
      if (res.ok) return { data: json as T, headers: res.headers, status: res.status };
      const message = (json as { message?: string } | undefined)?.message ?? text ?? res.statusText;
      const rateLimited = res.status === 429 || (res.status === 403 && (
        rateLimit?.retryAfterMs !== undefined ||
        rateLimit?.remaining === 0 ||
        /rate limit|secondary rate|abuse/i.test(message)));
      const retryable = rateLimited || res.status === 408 ||
        res.status === 500 || res.status === 502 || res.status === 503 || res.status === 504;
      // Server-requested wait: Retry-After wins, then the reset clock.
      let waitMs = rateLimit?.retryAfterMs;
      if (waitMs === undefined && rateLimit?.remaining === 0 && rateLimit.resetAt !== null)
        waitMs = Math.max(0, rateLimit.resetAt - this.now());
      if (retryable && attempt < maxRetries) {
        const delay = waitMs ?? this.backoffMs(attempt);
        if (delay <= this.retryMaxDelayMs) {
          await this.sleepAbortable(delay, opts.signal);
          continue;
        }
        // Wait is longer than we are willing to sleep: surface it so the
        // UI/queue can schedule the retry instead of hanging.
      }
      throw this.mapHttpError({
        status: res.status, message, method, path, rateLimit, rateLimited,
        retryAfterMs: waitMs,
      });
    }
  }
  private async request<T>(path: string, init: RequestInit = {}, opts: GitHubRequestOptions = {}): Promise<T> {
    return (await this.requestWithMeta<T>(path, init, opts)).data;
  }
  /** OAuth endpoints (github.com, form-encoded). No automatic retry: the
   *  device-flow poll loop is the retry, and slow_down must be honored. */
  private async oauthPost(path: string, params: Record<string, string>, opts: GitHubRequestOptions):
    Promise<{ json: Record<string, unknown>; status: number; ok: boolean }> {
    const { res, text } = await this.fetchOnce(`${this.oauthBase}${path}`, {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(params).toString(),
    }, opts);
    this.captureRateLimit(res.headers);
    let json: Record<string, unknown> = {};
    try { json = text ? JSON.parse(text) as Record<string, unknown> : {}; } catch { /* keep {} */ }
    return { json, status: res.status, ok: res.ok };
  }

  // ---- OAuth Device Flow. Callers pass resolveGithubClientId(settings)
  // (user override or the built-in public default above); an explicitly
  // empty client_id is still refused rather than silently substituted.
  async requestDeviceCode(clientId: string, scope = GITHUB_OAUTH_SCOPE, opts: GitHubRequestOptions = {}): Promise<DeviceCodeResponse> {
    if (!clientId) throw new GitHubError("A GitHub OAuth client_id must be configured first.", undefined, "no_client_id");
    const { json: j, status, ok } = await this.oauthPost("/login/device/code", { client_id: clientId, scope }, opts);
    if (!ok || !j.device_code)
      throw new GitHubError(`Device code request failed: ${String(j.error_description ?? j.error ?? status)}`, status, String(j.error ?? ""));
    return {
      deviceCode: String(j.device_code), userCode: String(j.user_code),
      verificationUri: String(j.verification_uri ?? "https://github.com/login/device"),
      expiresIn: finiteOr(Number(j.expires_in), 900), interval: Math.max(1, finiteOr(Number(j.interval), 5)),
    };
  }

  /** Single poll; callers may drive their own loop/UI from this. */
  async pollDeviceTokenOnce(clientId: string, deviceCode: string, opts: GitHubRequestOptions = {}): Promise<DevicePollResult> {
    const { json: j, status } = await this.oauthPost("/login/oauth/access_token", {
      client_id: clientId, device_code: deviceCode,
      grant_type: "urn:ietf:params:oauth:grant-type:device_code",
    }, opts);
    if (j.access_token)
      return { status: "authorized", accessToken: String(j.access_token), tokenType: String(j.token_type ?? "bearer"), scope: String(j.scope ?? "") };
    switch (j.error) {
      case "authorization_pending": return { status: "pending" };
      case "slow_down": return { status: "slow_down", interval: Math.max(1, finiteOr(Number(j.interval), 10)) };
      case "expired_token": return { status: "expired" };
      case "access_denied": return { status: "denied" };
      default:
        throw new GitHubError(`Device flow error: ${String(j.error_description ?? j.error ?? status)}`, status, String(j.error ?? ""));
    }
  }

  /** Full polling loop honoring interval + slow_down back-off (+5s per RFC 8628
   *  when the server does not supply a new interval). Third argument keeps
   *  accepting the legacy onPending callback, or an options object with
   *  onPending/onState/signal/timeoutMs. Expiry is checked before each poll. */
  async pollDeviceToken(clientId: string, dc: DeviceCodeResponse,
    onPendingOrOpts?: ((elapsedSec: number) => void) | {
      onPending?: (elapsedSec: number) => void;
      onState?: (state: DevicePollState, info: { elapsedSec: number; intervalSec: number }) => void;
      signal?: AbortSignal; timeoutMs?: number;
    }): Promise<string> {
    const opts = typeof onPendingOrOpts === "function"
      ? { onPending: onPendingOrOpts } : (onPendingOrOpts ?? {});
    let interval = Math.max(1, finiteOr(dc.interval, 5)); const expiresIn = finiteOr(dc.expiresIn, 900);
    let elapsed = 0;
    const expired = () => {
      opts.onState?.("expired", { elapsedSec: elapsed, intervalSec: interval });
      return new GitHubError("Device code expired; restart sign-in.", undefined, "expired_token");
    };
    for (;;) {
      if (opts.signal?.aborted) throw this.abortedError();
      if (elapsed >= expiresIn) throw expired();
      await this.sleepAbortable(interval * 1000, opts.signal); elapsed += interval;
      if (elapsed >= expiresIn) throw expired(); // expired before this poll
      const r = await this.pollDeviceTokenOnce(clientId, dc.deviceCode,
        { signal: opts.signal, timeoutMs: opts.timeoutMs });
      if (r.status === "authorized") {
        opts.onState?.("authorized", { elapsedSec: elapsed, intervalSec: interval });
        this.token = r.accessToken; return r.accessToken;
      }
      if (r.status === "expired") throw expired();
      if (r.status === "denied") {
        opts.onState?.("denied", { elapsedSec: elapsed, intervalSec: interval });
        throw new GitHubError("Sign-in was denied on GitHub.", undefined, "access_denied");
      }
      if (r.status === "slow_down") interval = Math.max(interval + 5, r.interval);
      opts.onState?.(r.status, { elapsedSec: elapsed, intervalSec: interval });
      opts.onPending?.(elapsed);
    }
  }

  // ---- PAT + identity
  private async getMeWithMeta(opts: GitHubRequestOptions):
    Promise<{ user: GitHubUser; headers: Headers }> {
    const { data: j, headers } = await this.requestWithMeta<Record<string, unknown>>("/user", {}, opts);
    return {
      headers,
      user: {
        id: Number(j.id), login: String(j.login),
        name: (j.name as string | null) ?? null,
        avatarUrl: j.avatar_url as string | undefined,
        htmlUrl: j.html_url as string | undefined,
        email: (j.email as string | null) ?? null,
      },
    };
  }
  async getMe(opts: GitHubRequestOptions = {}): Promise<GitHubUser> {
    return (await this.getMeWithMeta(opts)).user;
  }
  /** Granted OAuth scopes (x-oauth-scopes), or null if GitHub omits them. */
  async getTokenScopes(opts: GitHubRequestOptions = {}): Promise<string[] | null> {
    const { headers } = await this.getMeWithMeta(opts);
    const h = headers.get("x-oauth-scopes");
    return h === null ? null : h.split(",").map((x) => x.trim()).filter(Boolean);
  }
  /** Fetch one repo (manual owner/repo validation; 404 also means a
   *  private repo the token cannot see). */
  async getRepo(owner: string, repo: string, opts: GitHubRequestOptions = {}): Promise<RepoSummary> {
    const r = await this.request<Record<string, unknown>>(`/repos/${seg(owner)}/${seg(repo)}`, {}, opts);
    return {
      id: Number(r.id), name: String(r.name), fullName: String(r.full_name),
      owner: String((r.owner as { login?: string } | undefined)?.login ?? owner),
      private: Boolean(r.private), defaultBranch: String(r.default_branch ?? "main"),
      description: (r.description as string | null) ?? null,
      htmlUrl: r.html_url as string | undefined,
      updatedAt: r.updated_at as string | undefined,
      language: (r.language as string | null) ?? null,
    };
  }
  /** Validate a PAT and report what kind it is. Keeps the token on success
   *  (like validatePat), restores the previous token on failure. */
  async validatePatDetailed(pat: string, opts: GitHubRequestOptions = {}): Promise<ValidatePatResult> {
    const token = pat.trim();
    if (!token) throw new GitHubError("Paste a personal access token first.", undefined, "invalid_token");
    const prev = this.token; this.token = token;
    try {
      const { user, headers } = await this.getMeWithMeta(opts);
      const kind = githubTokenKind(token);
      const scopesHeader = headers.get("x-oauth-scopes");
      const scopes = scopesHeader === null ? null
        : scopesHeader.split(",").map((s) => s.trim()).filter(Boolean);
      const warnings: string[] = [];
      if (kind === "unknown")
        warnings.push("This token does not look like a GitHub token (expected github_pat_…, ghp_…, or gho_…). It worked for sign-in, but double-check you pasted the right thing.");
      if ((kind === "classic" || kind === "oauth") && scopes !== null) {
        if (!scopes.includes("repo") && !scopes.includes("public_repo"))
          warnings.push("This classic token has no repo scope, so it cannot read or publish repositories. Create a token with the repo scope, or use a fine-grained token with Contents read/write.");
        else if (!scopes.includes("repo"))
          warnings.push("This token only has public_repo scope: private repositories will not be visible or publishable.");
      }
      if (kind === "fine-grained")
        warnings.push("Fine-grained token: make sure it grants Contents read/write (and Metadata read) on the repositories you publish to.");
      const tokenInfo: PatTokenInfo = {
        kind, scopes, rateLimit: this.lastRateLimit, warnings,
      };
      return { user, tokenInfo, warnings };
    } catch (e) { this.token = prev; throw e; }
  }
  /** Validate a personal access token by calling /user with it. */
  async validatePat(pat: string, opts: GitHubRequestOptions = {}): Promise<GitHubUser> {
    return (await this.validatePatDetailed(pat, opts)).user;
  }

  // ---- Repos / branches / tree / files
  async listRepos(opts: { perPage?: number; maxPages?: number } & GitHubRequestOptions = {}): Promise<RepoSummary[]> {
    const perPage = Math.min(100, opts.perPage ?? 100);
    const out: RepoSummary[] = [];
    for (let page = 1; page <= (opts.maxPages ?? 100); page++) {
      const rows = await this.request<Array<Record<string, unknown>>>(
        // visibility=all is explicit: private repos must be listed too.
        // (type=all would 422 alongside visibility/affiliation.)
        `/user/repos?per_page=${perPage}&page=${page}&sort=updated&visibility=all&affiliation=owner,collaborator,organization_member`,
        {}, opts);
      for (const r of rows) out.push({
        id: Number(r.id), name: String(r.name), fullName: String(r.full_name),
        owner: String((r.owner as { login?: string } | undefined)?.login ?? ""),
        private: Boolean(r.private), defaultBranch: String(r.default_branch ?? "main"),
        description: (r.description as string | null) ?? null,
        htmlUrl: r.html_url as string | undefined,
        updatedAt: r.updated_at as string | undefined,
        language: (r.language as string | null) ?? null,
      });
      if (rows.length < perPage) break;
    }
    return [...new Map(out.map((r) => [r.fullName.toLowerCase(), r])).values()];
  }

  async listBranches(owner: string, repo: string,
    opts: { perPage?: number; maxPages?: number } & GitHubRequestOptions = {}): Promise<BranchSummary[]> {
    const perPage = Math.min(100, opts.perPage ?? 100);
    const out: BranchSummary[] = [];
    for (let page = 1; page <= (opts.maxPages ?? 20); page++) {
      const rows = await this.request<Array<Record<string, unknown>>>(
        `/repos/${seg(owner)}/${seg(repo)}/branches?per_page=${perPage}&page=${page}`, {}, opts);
      for (const r of rows) out.push({
        name: String(r.name),
        sha: String((r.commit as { sha?: string } | undefined)?.sha ?? ""),
        protected: Boolean(r.protected),
      });
      if (rows.length < perPage) break;
    }
    return out;
  }

  async getHeadSha(owner: string, repo: string, branch: string, opts: GitHubRequestOptions = {}): Promise<string> {
    try {
      const j = await this.request<{ object: { sha: string } }>(
        `/repos/${seg(owner)}/${seg(repo)}/git/ref/heads/${pathSegs(branch)}`, {}, opts);
      return j.object.sha;
    } catch (e) {
      if (e instanceof GitHubError && e.status === 404)
        throw new GitHubError(
          `Branch "${branch}" was not found in ${owner}/${repo}. Pick another branch, or create it on GitHub first.`,
          404, "branch_not_found", { detail: e.detail, rateLimit: e.rateLimit });
      if (e instanceof GitHubError && e.status === 409 && e.code !== "empty_repo")
        throw new GitHubError(
          "This repository is empty — it has no commits or branches yet. Add an initial commit on GitHub (for example a README), then pull again.",
          409, "empty_repo", { detail: e.detail, rateLimit: e.rateLimit });
      throw e;
    }
  }
  /** Head SHA, or null when the branch/repo has no commits yet. Other
   *  failures (auth, network, rate limit) still throw. */
  async getHeadShaOrNull(owner: string, repo: string, branch: string, opts: GitHubRequestOptions = {}): Promise<string | null> {
    try { return await this.getHeadSha(owner, repo, branch, opts); }
    catch (e) {
      if (e instanceof GitHubError && (e.code === "branch_not_found" || e.code === "empty_repo")) return null;
      throw e;
    }
  }

  /** Recursive tree. When GitHub truncates the recursive listing (very
   *  large repos), falls back to walking directory-by-directory with
   *  non-recursive tree fetches, assembling full paths. Depth/entry
   *  guards fail closed with tree_truncated rather than returning a
   *  partial listing that a prune-push could mistake for deletions. */
  async getTree(owner: string, repo: string, treeish: string,
    opts: { maxDepth?: number; maxEntries?: number } & GitHubRequestOptions = {}): Promise<TreeEntry[]> {
    const maxDepth = opts.maxDepth ?? 32;
    const maxEntries = opts.maxEntries ?? 100_000;
    const mapEntry = (t: Record<string, unknown>, prefix: string): TreeEntry => ({
      path: prefix + String(t.path), type: t.type as TreeEntry["type"], sha: String(t.sha),
      size: t.size as number | undefined, mode: t.mode as string | undefined,
    });
    const first = await this.request<{ tree: Array<Record<string, unknown>>; truncated?: boolean }>(
      `/repos/${seg(owner)}/${seg(repo)}/git/trees/${seg(treeish)}?recursive=1`, {}, opts);
    if (!first.truncated) {
      if (first.tree.length > maxEntries)
        throw new GitHubError("Repository tree is too large to list safely; narrow the site path.", undefined, "tree_truncated");
      return first.tree.map((t) => mapEntry(t, ""));
    }
    const out: TreeEntry[] = [];
    const walk = async (sha: string, prefix: string, depth: number): Promise<void> => {
      if (depth > maxDepth)
        throw new GitHubError(`Repository folders nest deeper than ${maxDepth} levels; narrow the site path.`, undefined, "tree_truncated");
      const j = await this.request<{ tree: Array<Record<string, unknown>>; truncated?: boolean }>(
        `/repos/${seg(owner)}/${seg(repo)}/git/trees/${seg(sha)}`, {}, opts);
      if (j.truncated)
        throw new GitHubError("A single folder in this repository is too large for GitHub to list; narrow the site path.", undefined, "tree_truncated");
      for (const t of j.tree) {
        const entry = mapEntry(t, prefix);
        out.push(entry);
        if (out.length > maxEntries)
          throw new GitHubError("Repository tree is too large to list safely; narrow the site path.", undefined, "tree_truncated");
        if (entry.type === "tree") await walk(entry.sha, `${entry.path}/`, depth + 1);
      }
    };
    await walk(treeish, "", 0);
    return out;
  }

  /** Raw blob by SHA (Git Data API) — the path for files over the
   *  contents API's 1 MB inline limit, and for binary files. */
  async getBlobBase64(owner: string, repo: string, sha: string, opts: GitHubRequestOptions = {}):
    Promise<{ base64: string; sha: string; size: number }> {
    const j = await this.request<{ content?: string; encoding?: string; sha: string; size: number }>(
      `/repos/${seg(owner)}/${seg(repo)}/git/blobs/${seg(sha)}`, {}, opts);
    if (j.content === undefined)
      throw new GitHubError(`GitHub returned no content for blob ${sha}.`, undefined, "contents_unavailable");
    const base64 = j.encoding === "utf-8" ? utf8ToBase64(j.content) : j.content.replace(/\s/g, "");
    return { base64, sha: j.sha ?? sha, size: j.size ?? base64ByteLength(base64) };
  }

  /** File content as base64, byte-identical for binary files. Files over
   *  1 MB come back from the contents API with encoding "none" and no
   *  body; those are fetched through the blobs API by SHA. */
  async getFileContentBase64(owner: string, repo: string, path: string, ref?: string, opts: GitHubRequestOptions = {}):
    Promise<{ base64: string; sha: string; size: number }> {
    const q = ref ? `?ref=${encodeURIComponent(ref)}` : "";
    const j = await this.request<Record<string, unknown> | Array<unknown>>(
      `/repos/${seg(owner)}/${seg(repo)}/contents/${pathSegs(path)}${q}`, {}, opts);
    if (Array.isArray(j))
      throw new GitHubError(`"${path}" is a folder on GitHub, not a file.`, undefined, "is_directory");
    const sha = String(j.sha ?? "");
    const size = typeof j.size === "number" ? j.size : undefined;
    if (j.encoding === "base64" && typeof j.content === "string")
      return { base64: j.content.replace(/\s/g, ""), sha, size: size ?? base64ByteLength(j.content) };
    if (sha) {
      const blob = await this.getBlobBase64(owner, repo, sha, opts);
      return { base64: blob.base64, sha, size: size ?? blob.size };
    }
    throw new GitHubError(
      `GitHub did not return inline content for "${path}" (encoding: ${String(j.encoding)}).`,
      undefined, "contents_unavailable");
  }

  async getFileContent(owner: string, repo: string, path: string, ref?: string, opts: GitHubRequestOptions = {}):
    Promise<{ content: string; sha: string; size: number }> {
    const f = await this.getFileContentBase64(owner, repo, path, ref, opts);
    return { content: base64ToUtf8(f.base64), sha: f.sha, size: f.size };
  }


  /** Batched blob text via GraphQL aliases: ~20 files / ~3 MB per
   *  request, bounded concurrency, progress + abort. This replaces the
   *  whole-repo zipball pull (771 MB buffered on Android = hour-long
   *  hang). GraphQL point cost is per query, so a 412-page site is
   *  ~25 requests, far under rate limits. Blobs GraphQL will not inline
   *  (binary / very large) fall back to the blobs API one by one. */
  async getBlobTexts(owner: string, repo: string,
    entries: Array<{ path: string; sha: string; size?: number }>,
    opts: GitHubRequestOptions & {
      concurrency?: number;
      onProgress?: (p: PullProgress) => void;
      cache?: Map<string, string>;
    } = {}): Promise<Array<{ path: string; content: string; sha: string }>> {
    const bytesTotal = entries.reduce((a, e) => a + (e.size ?? 0), 0);
    const out = new Map<string, { path: string; content: string; sha: string }>();
    let filesDone = 0, bytesDone = 0;
    const report = () => opts.onProgress?.({ stage: "files", filesDone,
      filesTotal: entries.length, bytesDone, bytesTotal });
    const pending: typeof entries = [];
    for (const e of entries) {
      const hit = opts.cache?.get(e.sha);
      if (hit !== undefined) { out.set(e.path, { path: e.path, content: hit, sha: e.sha }); filesDone++; bytesDone += e.size ?? 0; }
      else pending.push(e);
    }
    report();
    const chunks: Array<typeof entries> = [];
    let cur: typeof entries = [], curBytes = 0;
    for (const e of pending) {
      const sz = e.size ?? 100_000;
      if (cur.length >= 20 || (cur.length > 0 && curBytes + sz > 3_000_000)) { chunks.push(cur); cur = []; curBytes = 0; }
      cur.push(e); curBytes += sz;
    }
    if (cur.length) chunks.push(cur);
    let next = 0;
    const worker = async (): Promise<void> => {
      for (;;) {
        if (opts.signal?.aborted) throw this.abortedError();
        const chunk = chunks[next++]; if (!chunk) return;
        const aliases = chunk.map((e, i) =>
          `f${i}: object(oid: "${e.sha.replace(/[^0-9a-f]/gi, "")}") { ... on Blob { text isBinary } }`).join("\n");
        const query = `query($owner:String!,$name:String!){ repository(owner:$owner,name:$name){ ${aliases} } }`;
        const j = await this.request<{ data?: { repository?: Record<string, { text?: string | null; isBinary?: boolean } | null> };
          errors?: Array<{ message?: string }> }>("/graphql",
          { method: "POST", body: JSON.stringify({ query, variables: { owner, name: repo } }) },
          { signal: opts.signal, timeoutMs: opts.timeoutMs ?? 60_000, maxRetries: opts.maxRetries ?? 2 });
        const repoData = j.data?.repository;
        for (let i = 0; i < chunk.length; i++) {
          const e = chunk[i]!; const node = repoData?.[`f${i}`];
          let content = node && !node.isBinary && typeof node.text === "string" ? node.text : undefined;
          if (content === undefined) { // large/binary: blobs API fallback
            const blob = await this.getBlobBase64(owner, repo, e.sha,
              { signal: opts.signal, timeoutMs: opts.timeoutMs ?? 60_000 });
            content = base64ToUtf8(blob.base64);
          }
          opts.cache?.set(e.sha, content);
          out.set(e.path, { path: e.path, content, sha: e.sha });
          filesDone++; bytesDone += e.size ?? 0;
        }
        report();
      }
    };
    const lanes = Math.max(1, Math.min(opts.concurrency ?? 3, chunks.length || 1));
    await Promise.all(Array.from({ length: lanes }, () => worker()));
    opts.onProgress?.({ stage: "done", filesDone, filesTotal: entries.length, bytesDone, bytesTotal });
    return entries.map((e) => out.get(e.path)!).filter(Boolean);
  }

  /** Whole-repo zipball — retained for small explicit exports only.
   *  Pull must NOT use this (see getBlobTexts). Hard timeout + abort. */
  async getZipball(owner: string, repo: string, ref: string, opts: GitHubRequestOptions = {}): Promise<Uint8Array> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 120_000);
    const onAbort = () => controller.abort();
    opts.signal?.addEventListener("abort", onAbort, { once: true });
    try {
      const res = await this.fetchFn(
        `${this.apiBase}/repos/${seg(owner)}/${seg(repo)}/zipball/${seg(ref)}`,
        { headers: { Accept: "application/vnd.github+json",
            ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}) },
          signal: controller.signal });
      if (!res.ok) throw this.mapHttpError({ status: res.status, message: res.statusText,
        method: "GET", path: "zipball", rateLimit: this.captureRateLimit(res.headers),
        rateLimited: res.status === 429 });
      return new Uint8Array(await res.arrayBuffer());
    } catch (e) {
      if (opts.signal?.aborted) throw this.abortedError();
      if (controller.signal.aborted)
        throw new GitHubError("Zipball download timed out.", undefined, "timeout", { cause: e });
      throw e;
    } finally { clearTimeout(timer); opts.signal?.removeEventListener("abort", onAbort); }
  }

  // ---- Atomic push: blobs -> tree(base_tree) -> commit -> ref update.
  // All-or-nothing from the branch's point of view: the ref only moves once
  // the complete new tree exists, so any mid-sequence failure leaves the
  // published branch untouched. If only the final ref update fails, the
  // error is PushIncompleteError carrying the commit SHA for resumePush.
  async atomicPush(plan: PushPlan,
    opts: GitHubRequestOptions & { onWarnings?: (warnings: string[]) => void } = {}): Promise<PushResult> {
    const { owner, repo, branch } = plan;
    // Refuse oversize/invalid pushes before any network traffic.
    const fileCheck = validatePushFiles(plan.files);
    if (!fileCheck.ok) {
      const tooLarge = fileCheck.errors.some((e) => e.code === "file_too_large");
      throw new GitHubError(
        fileCheck.errors.map((e) => e.message).join(" "),
        undefined, tooLarge ? "file_too_large" : "validation");
    }
    const msgCheck = validateCommitMessage(plan.message);
    if (!msgCheck.ok)
      throw new GitHubError(msgCheck.errors.join(" "), undefined, "invalid_commit_message");
    const warnings = [...fileCheck.warnings.map((w) => w.message), ...msgCheck.warnings];
    if (warnings.length > 0) opts.onWarnings?.(warnings);

    const actual = await this.getHeadSha(owner, repo, branch, opts);
    if (actual !== plan.expectedHeadSha) throw new ConflictError(plan.expectedHeadSha, actual);

    const headCommit = await this.request<{ tree: { sha: string } }>(
      `/repos/${seg(owner)}/${seg(repo)}/git/commits/${seg(actual)}`, {}, opts);
    const baseTreeSha = headCommit.tree.sha;

    const byPath = new Map(plan.files.map((f) => [f.path, f]));
    const treeEntries: Array<Record<string, unknown>> = [];
    let blobsUploaded = 0;
    for (const d of plan.diff) {
      if (d.status === "unchanged") continue;
      if (d.status === "deleted") {
        treeEntries.push({ path: d.path, mode: "100644", type: "blob", sha: null });
        continue;
      }
      const f = byPath.get(d.path);
      if (!f) throw new Error(`Push plan is inconsistent: ${d.path} is marked ${d.status} but its file content is missing. Pull again and retry — nothing was pushed.`);
      const blob = await this.request<{ sha: string }>(`/repos/${seg(owner)}/${seg(repo)}/git/blobs`, {
        method: "POST",
        body: JSON.stringify(f.base64 !== undefined
          ? { content: f.base64.replace(/\s/g, ""), encoding: "base64" }
          : { content: f.content ?? "", encoding: "utf-8" }),
      }, opts);
      blobsUploaded++;
      treeEntries.push({ path: d.path, mode: "100644", type: "blob", sha: blob.sha });
    }
    if (treeEntries.length === 0)
      return { commitSha: actual, treeSha: baseTreeSha, branch, blobsUploaded: 0 };

    const tree = await this.request<{ sha: string }>(`/repos/${seg(owner)}/${seg(repo)}/git/trees`, {
      method: "POST",
      body: JSON.stringify({ base_tree: baseTreeSha, tree: treeEntries }),
    }, opts);
    const commit = await this.request<{ sha: string }>(`/repos/${seg(owner)}/${seg(repo)}/git/commits`, {
      method: "POST",
      body: JSON.stringify({ message: plan.message, tree: tree.sha, parents: [actual] }),
    }, opts);
    // Re-check the head immediately before moving the ref (race guard).
    const nowHead = await this.getHeadSha(owner, repo, branch, opts);
    if (nowHead !== plan.expectedHeadSha)
      throw new ConflictError(plan.expectedHeadSha, nowHead, commit.sha);
    try {
      await this.request(`/repos/${seg(owner)}/${seg(repo)}/git/refs/heads/${pathSegs(branch)}`, {
        method: "PATCH",
        body: JSON.stringify({ sha: commit.sha, force: false }),
      }, opts);
    } catch (e) {
      throw new PushIncompleteError(commit.sha, tree.sha, e);
    }
    return { commitSha: commit.sha, treeSha: tree.sha, branch, blobsUploaded };
  }

  /** Finish a push whose commit was created but whose ref update failed
   *  (PushIncompleteError.commitSha). Idempotent: if the branch already
   *  points at the commit, that is success. Refuses if the head moved. */
  async resumePush(
    plan: Pick<PushPlan, "owner" | "repo" | "branch" | "expectedHeadSha">,
    commitSha: string,
    opts: GitHubRequestOptions = {},
  ): Promise<PushResult> {
    const { owner, repo, branch } = plan;
    if (!commitSha)
      throw new GitHubError("No commit SHA to resume from; push again from the start.", undefined, "validation");
    let treeSha: string;
    try {
      const commit = await this.request<{ tree: { sha: string } }>(
        `/repos/${seg(owner)}/${seg(repo)}/git/commits/${seg(commitSha)}`, {}, opts);
      treeSha = commit.tree.sha;
    } catch (e) {
      if (e instanceof GitHubError && e.status === 404)
        throw new GitHubError(
          `Commit ${commitSha} was not found in ${owner}/${repo}; it may have been garbage-collected. Push again from the start.`,
          404, "commit_not_found", { detail: e.detail, commitSha });
      throw e;
    }
    const head = await this.getHeadSha(owner, repo, branch, opts);
    if (head === commitSha)
      return { commitSha, treeSha, branch, blobsUploaded: 0 };
    if (head !== plan.expectedHeadSha)
      throw new ConflictError(plan.expectedHeadSha, head, commitSha);
    try {
      await this.request(`/repos/${seg(owner)}/${seg(repo)}/git/refs/heads/${pathSegs(branch)}`, {
        method: "PATCH",
        body: JSON.stringify({ sha: commitSha, force: false }),
      }, opts);
    } catch (e) {
      throw new PushIncompleteError(commitSha, treeSha, e);
    }
    return { commitSha, treeSha, branch, blobsUploaded: 0 };
  }
}

/** Searchable filter for repo pickers: case-insensitive, all terms must match. */
export function filterRepos(repos: RepoSummary[], query: string): RepoSummary[] {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return repos;
  return repos.filter((r) => {
    const hay = `${r.fullName} ${r.description ?? ""} ${r.language ?? ""}`.toLowerCase();
    return terms.every((t) => hay.includes(t));
  });
}

// -------------------------------------------------------------- push queue
export interface QueuedPush {
  id: string;
  owner: string; repo: string; branch: string;
  message: string;
  expectedHeadSha: string;
  /** Summary for list UI without digging into the plan. */
  fileCount: number;
  changedPaths: string[];
  enqueuedAt: number;
  attempts: number;
  lastAttemptAt?: number;
  lastError?: string;
  /** Set when a push got as far as creating its commit: retry should
   *  resumePush(plan, commitSha) instead of re-uploading. */
  commitSha?: string;
  nextRetryAt: number;
  status: "pending" | "failed";
  /** Full plan (JSON-serializable) so a persisted queue can really retry. */
  plan: PushPlan;
}
export interface PushQueueOptions {
  baseDelayMs?: number;  // first retry wait, default 30s
  maxDelayMs?: number;   // backoff cap, default 30min
  now?: () => number;
  random?: () => number;
  idFactory?: () => string;
}

/** Pure offline push queue: in-memory, JSON serialize/deserialize for the
 *  UI/storage layer to persist. Exponential backoff per entry; entries
 *  stay until markSuccess/remove. No timers, no network — the caller
 *  polls due() (e.g. on reconnect / app start) and drives atomicPush or
 *  resumePush itself. */
export class PushQueue {
  private entries: QueuedPush[] = [];
  private baseDelayMs: number;
  private maxDelayMs: number;
  private nowFn: () => number;
  private random: () => number;
  private idFactory?: () => string;
  private counter = 0;

  constructor(opts: PushQueueOptions = {}) {
    this.baseDelayMs = opts.baseDelayMs ?? 30_000;
    this.maxDelayMs = opts.maxDelayMs ?? 30 * 60_000;
    this.nowFn = opts.now ?? Date.now;
    this.random = opts.random ?? Math.random;
    this.idFactory = opts.idFactory;
  }

  get size(): number { return this.entries.length; }
  list(): QueuedPush[] { return [...this.entries]; }
  get(id: string): QueuedPush | undefined { return this.entries.find((e) => e.id === id); }

  enqueue(plan: PushPlan, opts: { id?: string; now?: number } = {}): QueuedPush {
    const now = opts.now ?? this.nowFn();
    const id = opts.id ?? this.idFactory?.() ??
      `push-${now.toString(36)}-${(++this.counter).toString(36)}-${Math.floor(this.random() * 1e9).toString(36)}`;
    const existing = this.get(id);
    if (existing) return existing; // idempotent enqueue
    const entry: QueuedPush = {
      id, owner: plan.owner, repo: plan.repo, branch: plan.branch,
      message: plan.message, expectedHeadSha: plan.expectedHeadSha,
      fileCount: plan.files.length,
      changedPaths: plan.diff.filter((d) => d.status !== "unchanged").map((d) => d.path),
      enqueuedAt: now, attempts: 0, nextRetryAt: now, status: "pending",
      plan: JSON.parse(JSON.stringify(plan)) as PushPlan,
    };
    this.entries.push(entry);
    return entry;
  }

  markAttempt(id: string, now?: number): QueuedPush | undefined {
    const e = this.get(id); if (!e) return undefined;
    e.attempts += 1;
    e.lastAttemptAt = now ?? this.nowFn();
    return e;
  }
  /** Record a failure and schedule the next retry with backoff. Carries
   *  commitSha forward when the push was PushIncomplete. */
  markFailure(id: string, error: unknown, opts: { now?: number } = {}): QueuedPush | undefined {
    const e = this.get(id); if (!e) return undefined;
    const now = opts.now ?? this.nowFn();
    if (e.attempts === 0) e.attempts = 1;
    e.status = "failed";
    e.lastError = error instanceof Error ? error.message : String(error);
    if (error instanceof GitHubError && error.commitSha) e.commitSha = error.commitSha;
    const backoff = Math.min(this.maxDelayMs, this.baseDelayMs * 2 ** (e.attempts - 1));
    e.nextRetryAt = now + backoff + Math.floor(this.random() * 1000);
    return e;
  }
  /** Success removes the entry (the queue is a to-do list, not a log). */
  markSuccess(id: string): boolean { return this.remove(id); }
  remove(id: string): boolean {
    const before = this.entries.length;
    this.entries = this.entries.filter((e) => e.id !== id);
    return this.entries.length !== before;
  }
  clear(): void { this.entries = []; }

  /** Entries whose retry time has arrived, soonest first. */
  due(now?: number): QueuedPush[] {
    const t = now ?? this.nowFn();
    return this.entries.filter((e) => e.nextRetryAt <= t)
      .sort((a, b) => a.nextRetryAt - b.nextRetryAt);
  }
  nextDueAt(): number | null {
    if (this.entries.length === 0) return null;
    return Math.min(...this.entries.map((e) => e.nextRetryAt));
  }

  serialize(): string {
    return JSON.stringify({ version: 1, entries: this.entries });
  }
  toJSON(): { version: 1; entries: QueuedPush[] } {
    return { version: 1, entries: this.entries };
  }
  static deserialize(json: string | unknown, opts: PushQueueOptions = {}): PushQueue {
    let parsed: unknown = json;
    if (typeof json === "string") {
      try { parsed = JSON.parse(json); }
      catch { throw new GitHubError("Saved push queue is corrupted (not valid JSON).", undefined, "validation"); }
    }
    const entries = (parsed as { entries?: unknown } | null)?.entries;
    if (!Array.isArray(entries))
      throw new GitHubError("Saved push queue is corrupted (missing entries).", undefined, "validation");
    const q = new PushQueue(opts);
    for (const raw of entries) {
      const e = raw as QueuedPush;
      if (!e || typeof e.id !== "string" || !e.plan || typeof e.plan !== "object")
        throw new GitHubError("Saved push queue is corrupted (bad entry).", undefined, "validation");
      q.entries.push({
        ...e,
        attempts: e.attempts ?? 0,
        status: e.status ?? "pending",
        nextRetryAt: e.nextRetryAt ?? e.enqueuedAt ?? 0,
        changedPaths: e.changedPaths ?? [],
        fileCount: e.fileCount ?? e.plan.files?.length ?? 0,
      });
    }
    return q;
  }
  static fromJSON(json: string | unknown, opts: PushQueueOptions = {}): PushQueue {
    return PushQueue.deserialize(json, opts);
  }
}

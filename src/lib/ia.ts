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
//
// Robustness notes:
// - Every failure is an IaError with a stable `code`; describeIaError()
//   turns any thrown value into plain-language {title, message, nextStep}
//   for the UI. Error messages never contain the S3 secret (server detail
//   text is scrubbed before it is quoted).
// - Uploads retry 429/5xx/network/timeout with exponential backoff +
//   jitter, honouring Retry-After, but only when the body is re-readable
//   (string/Blob/ArrayBuffer/typed array/URLSearchParams/FormData). A
//   one-shot stream body is sent exactly once.
// - Browser fetch has no upload-progress events, so onProgress only
//   reports phase changes (start/retry/done/failed). Real byte progress
//   belongs to the native (Rust) upload path.
import type { FetchFn, IaKeys } from "./types";
import { httpFetch } from "./httpFetch";
import { escapeHtml } from "./transform";

// ------------------------------------------------------------------- errors
export type IaErrorCode =
  | "bad_credentials"   // xauth rejected the email/password
  | "two_factor"        // account needs a 2FA code xauth cannot supply
  | "invalid_keys"      // S3 access/secret rejected (401/403 from S3)
  | "identifier_taken"  // item identifier already exists / collision
  | "invalid_identifier"
  | "upload_too_large"  // 413 / EntityTooLarge
  | "rate_limited"      // 429 / SlowDown / over upload limit
  | "network"           // fetch itself failed (offline, DNS, CORS, ...)
  | "timeout"           // per-attempt deadline hit
  | "cancelled"         // caller's AbortSignal fired
  | "server"            // IA 5xx
  | "unknown";

export interface IaErrorDescription {
  code: IaErrorCode;
  title: string;
  message: string;
  nextStep: string;
}

const RETRYABLE_CODES: ReadonlySet<IaErrorCode> = new Set([
  "rate_limited", "network", "timeout", "server",
]);

export function isRetryableIaCode(code: IaErrorCode): boolean {
  return RETRYABLE_CODES.has(code);
}

/** Map an HTTP status to a code. `context` disambiguates 401/403:
 *  on xauth they mean bad credentials, on S3 they mean bad keys. */
export function iaCodeFromStatus(
  status: number | undefined,
  context: "login" | "s3" | "generic" = "generic",
): IaErrorCode {
  if (status === undefined) return "unknown";
  if (status === 429) return "rate_limited";
  if (status === 413) return "upload_too_large";
  if (status === 409) return "identifier_taken";
  if (status === 408 || status === 504) return "timeout";
  if (status >= 500) return "server";
  if (status === 401 || status === 403)
    return context === "login" ? "bad_credentials" : "invalid_keys";
  return "unknown";
}

/** Map free-text reasons (xauth `reason`, S3 XML <Code>/<Message>) to a code.
 *  Returns undefined when the text carries no recognisable signal. */
export function iaCodeFromReason(text: string): IaErrorCode | undefined {
  const t = text.toLowerCase();
  if (/two[- ]?factor|2fa|totp|authenticator|one[- ]?time (code|password)|verification code/.test(t))
    return "two_factor";
  if (/slowdown|slow down|rate.?limit|too many (requests|attempts|logins)|throttl|over.?limit|bucket.?limit/.test(t))
    return "rate_limited";
  if (/bucketalreadyexists|already exists|identifier.*(taken|in use)|item.*already/.test(t))
    return "identifier_taken";
  if (/entitytoolarge|too large|file size|exceeds.*(size|limit)/.test(t))
    return "upload_too_large";
  if (/invalidaccesskey|signaturedoesnotmatch|invalid.*(access|secret) key|accessdenied|access denied/.test(t))
    return "invalid_keys";
  if (/bad password|incorrect|invalid (password|credentials|login|email)|credentials|authentication failed|login failed|no such (user|account)|account.*not found/.test(t))
    return "bad_credentials";
  if (/timed? ?out|deadline/.test(t)) return "timeout";
  if (/network|fetch failed|econn|enotfound|offline/.test(t)) return "network";
  return undefined;
}

export class IaError extends Error {
  readonly code: IaErrorCode;
  readonly retryAfterMs?: number;
  constructor(
    message: string,
    public status?: number,
    code?: IaErrorCode,
    opts?: { retryAfterMs?: number; cause?: unknown },
  ) {
    super(message);
    this.name = "IaError";
    this.code = code ?? iaCodeFromReason(message) ?? iaCodeFromStatus(status);
    if (opts?.retryAfterMs !== undefined) this.retryAfterMs = opts.retryAfterMs;
    if (opts && "cause" in opts) (this as { cause?: unknown }).cause = opts.cause;
  }
  get retryable(): boolean {
    return isRetryableIaCode(this.code);
  }
}

const ERROR_COPY: Record<IaErrorCode, { title: string; nextStep: string }> = {
  bad_credentials: {
    title: "Internet Archive sign-in was not accepted",
    nextStep: "Check the email and password and try again. If you sign in with Google or another provider on archive.org, use manual S3 keys instead.",
  },
  two_factor: {
    title: "This account needs two-factor sign-in",
    nextStep: "Password sign-in cannot complete two-factor authentication. Copy your S3 keys from https://archive.org/account/s3.php and paste them under manual S3 keys.",
  },
  invalid_keys: {
    title: "Internet Archive rejected the S3 keys",
    nextStep: "Re-copy both keys from https://archive.org/account/s3.php (access key and secret key), or sign in again to fetch fresh keys.",
  },
  identifier_taken: {
    title: "That item identifier is already taken",
    nextStep: "Pick a different identifier, or let StanPress suggest a free one (for example by adding -2).",
  },
  invalid_identifier: {
    title: "That item identifier is not valid",
    nextStep: "Use 5-100 lowercase letters, numbers, dashes, underscores or dots, starting with a letter or number.",
  },
  upload_too_large: {
    title: "The file is too large for this upload",
    nextStep: "Split the file into smaller parts, or upload it through archive.org directly and hotlink it from there.",
  },
  rate_limited: {
    title: "Internet Archive is asking us to slow down",
    nextStep: "Wait a few minutes before retrying. If several uploads are running, let them finish first.",
  },
  network: {
    title: "Could not reach Internet Archive",
    nextStep: "Check your internet connection, then retry. Nothing was uploaded yet.",
  },
  timeout: {
    title: "Internet Archive took too long to respond",
    nextStep: "Retry on a stable connection. For very large files, keep the app open until the upload finishes.",
  },
  cancelled: {
    title: "Cancelled",
    nextStep: "Start the upload again when you are ready; it will restart from the beginning.",
  },
  server: {
    title: "Internet Archive had a server problem",
    nextStep: "Wait a few minutes and retry. Your file and settings are unchanged.",
  },
  unknown: {
    title: "Internet Archive request failed",
    nextStep: "Retry once. If it keeps failing, check https://archive.org for outages and verify your S3 keys.",
  },
};

/** Plain-language rendering of any IA failure, for direct UI display. */
export function describeIaError(err: unknown): IaErrorDescription {
  let code: IaErrorCode = "unknown";
  let message = "";
  if (err instanceof IaError) {
    code = err.code;
    message = err.message;
  } else if (err instanceof Error) {
    message = err.message;
    const status = (err as { status?: unknown }).status;
    code = iaCodeFromReason(message)
      ?? iaCodeFromStatus(typeof status === "number" ? status : undefined);
    if (err.name === "AbortError") code = "cancelled";
  } else if (typeof err === "string") {
    message = err;
    code = iaCodeFromReason(err) ?? "unknown";
  }
  const copy = ERROR_COPY[code];
  return {
    code,
    title: copy.title,
    message: message.trim() || copy.title,
    nextStep: copy.nextStep,
  };
}

// ------------------------------------------------------------ request plumbing
export type IaSleepFn = (ms: number) => Promise<void>;
export interface IaRequestOptions {
  fetchFn?: FetchFn;
  /** Per-attempt deadline; 0/undefined uses the call's default. */
  timeoutMs?: number;
  signal?: AbortSignal;
  sleep?: IaSleepFn;
  /** Jitter source in [0,1); injectable for deterministic tests. */
  random?: () => number;
}

const defaultFetch: FetchFn = httpFetch;
const defaultSleep: IaSleepFn = (ms) => new Promise((r) => setTimeout(r, ms));

function resolveOpts(
  arg?: FetchFn | IaRequestOptions,
  opts?: IaRequestOptions,
): Required<Pick<IaRequestOptions, "fetchFn" | "sleep" | "random">> & IaRequestOptions {
  const fromArg: IaRequestOptions = typeof arg === "function" ? { fetchFn: arg } : (arg ?? {});
  const merged = { ...fromArg, ...(opts ?? {}) };
  return {
    ...merged,
    fetchFn: merged.fetchFn ?? defaultFetch,
    sleep: merged.sleep ?? defaultSleep,
    random: merged.random ?? Math.random,
  };
}

function cancelledError(what: string): IaError {
  return new IaError(`${what} was cancelled.`, undefined, "cancelled");
}

/**
 * fetch with a deadline + caller cancellation. Races the fetch against an
 * abort promise so the deadline holds even if the fetch implementation
 * ignores AbortSignal. Network failures become IaError("network").
 */
async function fetchWithTimeout(
  what: string,
  fetchFn: FetchFn,
  url: string,
  init: RequestInit,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<Response> {
  if (signal?.aborted) throw cancelledError(what);
  const controller = new AbortController();
  let timedOut = false;
  let externallyAborted = false;
  const onExternal = () => { externallyAborted = true; controller.abort(); };
  signal?.addEventListener("abort", onExternal, { once: true });
  const timer = timeoutMs > 0
    ? setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs)
    : undefined;
  const abortPromise = new Promise<never>((_, reject) => {
    controller.signal.addEventListener("abort", () => {
      reject(timedOut
        ? new IaError(`${what} timed out after ${Math.round(timeoutMs / 1000)}s.`, undefined, "timeout")
        : cancelledError(what));
    }, { once: true });
  });
  try {
    return await Promise.race([
      fetchFn(url, { ...init, signal: controller.signal }),
      abortPromise,
    ]);
  } catch (err) {
    if (err instanceof IaError) throw err;
    if (timedOut)
      throw new IaError(`${what} timed out after ${Math.round(timeoutMs / 1000)}s.`, undefined, "timeout", { cause: err });
    if (externallyAborted || (err instanceof Error && err.name === "AbortError"))
      throw cancelledError(what);
    const detail = err instanceof Error ? err.message : String(err);
    throw new IaError(`Could not reach Internet Archive (${detail}).`, undefined, "network", { cause: err });
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    signal?.removeEventListener("abort", onExternal);
  }
}

async function sleepAbortable(
  ms: number, sleep: IaSleepFn, signal: AbortSignal | undefined, what: string,
): Promise<void> {
  if (signal?.aborted) throw cancelledError(what);
  if (ms <= 0) return;
  if (!signal) { await sleep(ms); return; }
  let onAbort: (() => void) | undefined;
  const abortPromise = new Promise<never>((_, reject) => {
    onAbort = () => reject(cancelledError(what));
    signal.addEventListener("abort", onAbort, { once: true });
  });
  try {
    await Promise.race([sleep(ms), abortPromise]);
  } finally {
    if (onAbort) signal.removeEventListener("abort", onAbort);
  }
  if (signal.aborted) throw cancelledError(what);
}

/** Exponential backoff with jitter: half the capped delay is fixed, half
 *  is random. Retry-After (when present) wins, capped at 60s. */
export function iaBackoffMs(args: {
  attempt: number; baseMs?: number; capMs?: number;
  random?: () => number; retryAfterMs?: number;
}): number {
  if (args.retryAfterMs !== undefined && args.retryAfterMs >= 0)
    return Math.min(args.retryAfterMs, 60_000);
  const base = args.baseMs ?? 500;
  const cap = args.capMs ?? 8_000;
  const capped = Math.min(cap, base * 2 ** Math.max(0, args.attempt));
  return Math.round(capped / 2 + (args.random ?? Math.random)() * (capped / 2));
}

function parseRetryAfterMs(res: Response): number | undefined {
  const raw = res.headers?.get?.("retry-after");
  if (!raw) return undefined;
  const secs = Number(raw);
  if (Number.isFinite(secs) && secs >= 0) return secs * 1000;
  const when = Date.parse(raw);
  return Number.isNaN(when) ? undefined : Math.max(0, when - Date.now());
}

/** Scrub key material out of server detail text before quoting it. */
function scrubSecrets(text: string, keys?: IaKeys): string {
  let out = text.replace(/LOW\s+[^\s:]+:[^\s]+/gi, "LOW [redacted]");
  for (const secret of [keys?.secret, keys?.access]) {
    if (secret) out = out.split(secret).join("[redacted]");
  }
  return out;
}

// --------------------------------------------------------------------- login
export const IA_XAUTH_LOGIN_URL = "https://archive.org/services/xauthn/?op=login";
export const IA_S3_BASE = "https://s3.us.archive.org";
export const IA_METADATA_BASE = "https://archive.org/metadata";
export const IA_S3_KEYS_URL = "https://archive.org/account/s3.php";

/** Extract S3 keys from any of the known xauth response nestings. */
export function parseIaKeys(json: unknown): IaKeys {
  const root = (json ?? {}) as Record<string, unknown>;
  if (root.success === false) {
    const v = root.values as { reason?: string } | undefined;
    const reason = v?.reason ?? "invalid credentials";
    throw new IaError(
      `Internet Archive login failed: ${reason}`,
      undefined,
      iaCodeFromReason(reason) ?? "bad_credentials",
    );
  }
  const values = (root.values ?? root) as Record<string, unknown>;
  const s3 = (values.s3 ?? root.s3 ?? {}) as Record<string, unknown>;
  const access = (s3.access ?? values.access ?? values.access_key) as string | undefined;
  const secret = (s3.secret ?? values.secret ?? values.secret_key) as string | undefined;
  if (!access || !secret)
    throw new IaError(
      `Internet Archive login succeeded but no S3 keys were returned; fetch keys manually from ${IA_S3_KEYS_URL}`,
      undefined, "unknown",
    );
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
 * Times out after 30s by default; failures carry a describeIaError code
 * (bad_credentials / two_factor / rate_limited / network / timeout / ...).
 */
export async function iaLogin(
  email: string, password: string,
  fetchFn?: FetchFn | IaRequestOptions, options?: IaRequestOptions,
): Promise<IaKeys> {
  const opts = resolveOpts(fetchFn, options);
  if (!email.trim() || !password)
    throw new IaError("Enter your Internet Archive email and password.", undefined, "bad_credentials");
  let res: Response;
  try {
    res = await fetchWithTimeout("Internet Archive sign-in", opts.fetchFn, IA_XAUTH_LOGIN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams({ email, password }).toString(),
    }, opts.timeoutMs ?? 30_000, opts.signal);
  } finally {
    password = ""; // drop our reference immediately after the request
  }
  const text = await res.text().catch(() => "");
  let json: unknown;
  try { json = JSON.parse(text); }
  catch {
    throw new IaError(
      `Internet Archive login returned non-JSON (HTTP ${res.status}).`,
      res.status, iaCodeFromStatus(res.status, "login"),
      { retryAfterMs: parseRetryAfterMs(res) },
    );
  }
  // success:false carries the human reason (incl. two-factor) — let
  // parseIaKeys map it; other HTTP failures map by status.
  if ((json as { success?: boolean }).success === false) return parseIaKeys(json);
  if (!res.ok) {
    const reason = ((json as { values?: { reason?: string } }).values?.reason) ?? "";
    throw new IaError(
      `Internet Archive login failed (HTTP ${res.status})${reason ? `: ${reason}` : "."}`,
      res.status,
      iaCodeFromReason(reason) ?? iaCodeFromStatus(res.status, "login"),
      { retryAfterMs: parseRetryAfterMs(res) },
    );
  }
  return parseIaKeys(json);
}

// ------------------------------------------------------------- key validation
export interface IaKeyValidation {
  ok: boolean;
  status?: number;
  code?: IaErrorCode;
  detail: string;
}

/**
 * Check S3 keys without uploading. IA's S3 root (GET https://s3.us.archive.org/
 * with LOW auth) lists the account's buckets: valid keys get 200 (XML),
 * invalid keys get 403. Implemented defensively — any unexpected status is
 * reported as "could not confirm", never as "keys are wrong", and this
 * function never throws.
 */
export async function validateIaKeys(
  keys: IaKeys, fetchFn?: FetchFn | IaRequestOptions, options?: IaRequestOptions,
): Promise<IaKeyValidation> {
  const opts = resolveOpts(fetchFn, options);
  if (!keys?.access?.trim() || !keys?.secret?.trim())
    return { ok: false, code: "invalid_keys", detail: "Both an access key and a secret key are required." };
  try {
    const res = await fetchWithTimeout("Internet Archive key check", opts.fetchFn, `${IA_S3_BASE}/`, {
      method: "GET",
      headers: { Authorization: `LOW ${keys.access}:${keys.secret}`, Accept: "application/xml" },
    }, opts.timeoutMs ?? 15_000, opts.signal);
    await res.text().catch(() => ""); // drain; body (bucket list) is not needed
    if (res.ok) return { ok: true, status: res.status, detail: "Internet Archive accepted these S3 keys." };
    const code = iaCodeFromStatus(res.status, "s3");
    return {
      ok: false, status: res.status, code,
      detail: code === "invalid_keys"
        ? "Internet Archive rejected these S3 keys."
        : `Key check returned HTTP ${res.status}; the keys could not be confirmed.`,
    };
  } catch (err) {
    const d = describeIaError(err);
    return { ok: false, code: d.code, detail: d.message };
  }
}

export interface IaUploadLimit {
  ok: boolean;
  overLimit: boolean;
  bucketLimit?: number;
  status?: number;
  code?: IaErrorCode;
  detail: string;
}

/**
 * IA S3 upload-limit check: GET https://s3.us.archive.org/<identifier>?check_limit=1
 * returns JSON like {"bucket_limit": ..., "over_limit": 0, "detail": "..."}.
 * Parsed defensively (unknown shapes never throw); never throws at all —
 * callers decide whether a failed check blocks the upload.
 */
export async function checkUploadLimit(
  keys: IaKeys, identifier: string,
  fetchFn?: FetchFn | IaRequestOptions, options?: IaRequestOptions,
): Promise<IaUploadLimit> {
  const opts = resolveOpts(fetchFn, options);
  let id: string;
  try { id = sanitizeIdentifier(identifier); }
  catch (err) {
    return { ok: false, overLimit: false, code: "invalid_identifier", detail: describeIaError(err).message };
  }
  if (!keys?.access || !keys?.secret)
    return { ok: false, overLimit: false, code: "invalid_keys", detail: "S3 keys are required to check upload limits." };
  try {
    const res = await fetchWithTimeout(
      "Internet Archive upload-limit check", opts.fetchFn,
      `${IA_S3_BASE}/${id}?check_limit=1`,
      { method: "GET", headers: { Authorization: `LOW ${keys.access}:${keys.secret}`, Accept: "application/json" } },
      opts.timeoutMs ?? 15_000, opts.signal,
    );
    const text = await res.text().catch(() => "");
    let json: Record<string, unknown> = {};
    try {
      const parsed: unknown = JSON.parse(text);
      if (parsed && typeof parsed === "object") json = parsed as Record<string, unknown>;
    } catch { /* non-JSON body: fall through with status-only detail */ }
    const overRaw = json.over_limit ?? json.overLimit;
    const overLimit = overRaw === 1 || overRaw === true || overRaw === "1";
    const limitRaw = json.bucket_limit ?? json.bucketLimit ?? json.limit;
    const bucketLimit = typeof limitRaw === "number" ? limitRaw
      : typeof limitRaw === "string" && limitRaw.trim() !== "" && Number.isFinite(Number(limitRaw))
        ? Number(limitRaw) : undefined;
    const detailText = typeof json.detail === "string" ? json.detail
      : typeof json.message === "string" ? json.message : "";
    if (overLimit) {
      return {
        ok: false, overLimit: true, bucketLimit, status: res.status, code: "rate_limited",
        detail: detailText || "This item is over its Internet Archive upload limit right now; wait for running uploads to finish.",
      };
    }
    if (!res.ok) {
      const code = iaCodeFromStatus(res.status, "s3");
      return {
        ok: false, overLimit: false, bucketLimit, status: res.status, code,
        detail: detailText || `Upload-limit check returned HTTP ${res.status}.`,
      };
    }
    return {
      ok: true, overLimit: false, bucketLimit, status: res.status,
      detail: detailText || "Within Internet Archive upload limits.",
    };
  } catch (err) {
    const d = describeIaError(err);
    return { ok: false, overLimit: false, code: d.code, detail: d.message };
  }
}

// ------------------------------------------------------------- identifiers
/** IA identifiers: lowercase alnum, `-`, `_`, `.`; 5-100 chars, must start
 *  with an alphanumeric. Returns a sanitized identifier or throws. */
export function sanitizeIdentifier(raw: string): string {
  let id = raw.toLowerCase().trim()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/-{2,}/g, "-").replace(/^[._-]+/, "").replace(/[._-]+$/, "");
  if (id.length > 100) id = id.slice(0, 100).replace(/[._-]+$/, "");
  if (id.length < 5)
    throw new IaError(
      `Identifier "${raw}" is too short after sanitizing (min 5 chars): "${id}"`,
      undefined, "invalid_identifier",
    );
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

/**
 * Does an IA item with this identifier already exist?
 * GET https://archive.org/metadata/<id>: a missing item returns 404 or an
 * empty JSON object; an existing one returns metadata/files. Indeterminate
 * answers (429/5xx/network/non-JSON) throw, so callers never mistake
 * "could not check" for "free".
 */
export async function checkIdentifierExists(
  identifier: string, fetchFn?: FetchFn | IaRequestOptions, options?: IaRequestOptions,
): Promise<boolean> {
  const opts = resolveOpts(fetchFn, options);
  const id = sanitizeIdentifier(identifier);
  const res = await fetchWithTimeout(
    "Internet Archive identifier check", opts.fetchFn,
    `${IA_METADATA_BASE}/${encodeURIComponent(id)}`,
    { method: "GET", headers: { Accept: "application/json" } },
    opts.timeoutMs ?? 15_000, opts.signal,
  );
  if (res.status === 404) { await res.text().catch(() => ""); return false; }
  if (!res.ok) {
    await res.text().catch(() => "");
    throw new IaError(
      `Identifier check failed (HTTP ${res.status}).`, res.status,
      iaCodeFromStatus(res.status), { retryAfterMs: parseRetryAfterMs(res) },
    );
  }
  const text = await res.text().catch(() => "");
  let json: unknown;
  try { json = JSON.parse(text); }
  catch {
    throw new IaError("Identifier check returned non-JSON; existence could not be confirmed.", res.status, "unknown");
  }
  if (!json || typeof json !== "object") return false;
  const root = json as Record<string, unknown>;
  const metadata = root.metadata as Record<string, unknown> | undefined;
  if (metadata && Object.keys(metadata).length > 0) return true;
  if (Array.isArray(root.files) && root.files.length > 0) return true;
  if (typeof root.identifier === "string" && root.identifier) return true;
  return false;
}

export interface SuggestIdentifierOptions extends IaRequestOptions {
  /** Total candidates to try before giving up (default 25). */
  maxAttempts?: number;
  /** Date for the date-suffix fallback (default today). */
  date?: Date;
}

/**
 * First free identifier at or near `base`: base, base-2, base-3, ... then
 * base-YYYYMMDD, base-YYYYMMDD-2, ... bounded by maxAttempts. `existsFn`
 * is injectable; by default the live metadata check is used. Errors from
 * the existence check propagate (never guess that an id is free).
 */
export async function suggestIdentifier(
  base: string,
  existsFn?: ((id: string) => Promise<boolean>) | SuggestIdentifierOptions,
  options?: SuggestIdentifierOptions,
): Promise<string> {
  const opts: SuggestIdentifierOptions =
    typeof existsFn === "object" ? { ...existsFn, ...(options ?? {}) } : (options ?? {});
  const exists = typeof existsFn === "function"
    ? existsFn
    : (id: string) => checkIdentifierExists(id, opts);
  let clean: string;
  try { clean = sanitizeIdentifier(base); }
  catch {
    const stem = base.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    clean = sanitizeIdentifier(`${stem || "stanpress"}-item`);
  }
  const maxAttempts = Math.max(1, opts.maxAttempts ?? 25);
  const d = opts.date ?? new Date();
  const dateSuffix = `-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  const fit = (suffix: string): string =>
    `${clean.slice(0, 100 - suffix.length).replace(/[._-]+$/, "")}${suffix}`;
  const candidates: string[] = [fit("")];
  for (let n = 2; candidates.length < maxAttempts; n++) candidates.push(fit(`-${n}`));
  candidates.push(fit(dateSuffix), fit(`${dateSuffix}-2`), fit(`${dateSuffix}-3`));
  for (const candidate of candidates.slice(0, maxAttempts + 3)) {
    if (!(await exists(candidate))) return candidate;
  }
  throw new IaError(
    `Could not find a free identifier near "${clean}" after ${maxAttempts + 3} tries.`,
    undefined, "identifier_taken",
  );
}

// ------------------------------------------------------------------ metadata
export type IaMediatype = "movies" | "audio" | "image" | "texts" | "data" | "web";

export interface IaMetadata {
  title?: string;
  description?: string;
  creator?: string;
  date?: string;
  subject?: string | string[];
  collection?: string;
  mediatype?: IaMediatype;
  [key: string]: string | string[] | undefined;
}

const VIDEO_EXT = new Set(["mp4", "webm", "ogv", "mov", "m4v", "mkv", "avi"]);
const AUDIO_EXT = new Set(["mp3", "ogg", "oga", "wav", "flac", "m4a", "opus", "aac"]);
const IMAGE_EXT = new Set(["jpg", "jpeg", "png", "gif", "webp", "avif", "svg", "bmp", "tif", "tiff"]);
const TEXT_EXT = new Set(["pdf", "txt", "md", "markdown", "epub", "mobi", "doc", "docx", "odt", "rtf", "tex"]);

function fileExtension(filename: string): string {
  const base = filename.split(/[\\/]/).pop() ?? "";
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : "";
}

/** "my-cool_video.mp4" -> "My cool video" (also splits camelCase). */
export function humanizeFilename(filename: string): string {
  const base = (filename.split(/[\\/]/).pop() ?? "").replace(/\.[^.]+$/, "");
  const words = base
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[-_+]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : "";
}

/** IA mediatype from filename extension, refined by MIME type when given. */
export function inferMediatype(filename: string, contentType?: string): IaMediatype {
  const type = (contentType ?? "").toLowerCase();
  if (type.startsWith("video/")) return "movies";
  if (type.startsWith("audio/")) return "audio";
  if (type.startsWith("image/")) return "image";
  if (type === "application/pdf" || type.startsWith("text/")) return "texts";
  const ext = fileExtension(filename);
  if (VIDEO_EXT.has(ext)) return "movies";
  if (AUDIO_EXT.has(ext)) return "audio";
  if (IMAGE_EXT.has(ext)) return "image";
  if (TEXT_EXT.has(ext)) return "texts";
  return "data";
}

function formatIaDate(date: Date | string): string | undefined {
  if (typeof date === "string") return date.trim() ? date.trim().slice(0, 10) : undefined;
  if (Number.isNaN(date.getTime())) return undefined;
  return date.toISOString().slice(0, 10);
}

/**
 * Sensible upload metadata: title from the filename when not given,
 * mediatype inferred from the extension/MIME type, date today (injectable
 * for tests). No collection is set unless the caller provides one — IA
 * places collection-less S3 uploads in its community collections, whereas
 * naming e.g. opensource_movies without the right mediatype/permissions
 * can make the whole PUT fail, so the safe default is to omit it.
 */
export function defaultMetadata(args: {
  title?: string; creator?: string; filename?: string;
  date?: Date | string; description?: string;
  subject?: string | string[]; collection?: string;
  mediatype?: IaMediatype; contentType?: string;
}): IaMetadata {
  const meta: IaMetadata = {};
  const title = args.title?.trim() || (args.filename ? humanizeFilename(args.filename) : "");
  meta.title = title || "Untitled";
  if (args.creator?.trim()) meta.creator = args.creator.trim();
  const date = formatIaDate(args.date ?? new Date());
  if (date) meta.date = date;
  meta.mediatype = args.mediatype
    ?? (args.filename ? inferMediatype(args.filename, args.contentType) : "data");
  if (args.description?.trim()) meta.description = args.description.trim();
  if (args.subject !== undefined) meta.subject = args.subject;
  if (args.collection?.trim()) meta.collection = args.collection.trim();
  return meta;
}

export interface IaMetadataValidation {
  ok: boolean;
  warnings: string[];
  errors: string[];
}

const KNOWN_MEDIATYPES: ReadonlySet<string> = new Set(
  ["movies", "audio", "image", "texts", "data", "web"],
);

/** Plain-language metadata sanity check. `ok` is false only on errors
 *  (values IA would reject); warnings are quality nudges. */
export function validateMetadata(meta: IaMetadata): IaMetadataValidation {
  const warnings: string[] = [];
  const errors: string[] = [];
  if (!meta.title?.trim()) warnings.push("No title set; the item will be hard to find on archive.org.");
  else if (meta.title.length > 500) errors.push("Title is over 500 characters; shorten it.");
  if (!meta.creator?.trim()) warnings.push("No creator set; consider adding who made this.");
  if (!meta.mediatype) warnings.push("No mediatype set; Internet Archive may file this under the wrong section.");
  else if (!KNOWN_MEDIATYPES.has(meta.mediatype))
    errors.push(`Mediatype "${meta.mediatype}" is not one Internet Archive recognises (movies, audio, image, texts, data, web).`);
  if (meta.date !== undefined) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(meta.date) || Number.isNaN(Date.parse(meta.date)))
      errors.push(`Date "${meta.date}" is not a valid YYYY-MM-DD date.`);
    else if (Date.parse(meta.date) > Date.now() + 86_400_000)
      warnings.push("Date is in the future; check it is the publication date you mean.");
  }
  if (meta.collection !== undefined && !/^[a-z0-9][a-z0-9_-]*$/i.test(meta.collection))
    errors.push(`Collection "${meta.collection}" contains characters Internet Archive does not allow.`);
  if (meta.description !== undefined && meta.description.length > 10_000)
    warnings.push("Description is very long (over 10,000 characters); IA may truncate it.");
  const subjects = Array.isArray(meta.subject) ? meta.subject : meta.subject ? [meta.subject] : [];
  if (subjects.some((s) => !s.trim())) warnings.push("A subject tag is empty; remove it.");
  return { ok: errors.length === 0, warnings, errors };
}

// -------------------------------------------------------------- file guidance
export const IA_LARGE_FILE_BYTES = 100 * 1024 * 1024; // 100 MiB: check_limit first
export const IA_VERY_LARGE_FILE_BYTES = 2 * 1024 * 1024 * 1024; // 2 GiB

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "unknown size";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit++; }
  return `${unit === 0 ? value : value.toFixed(value >= 100 ? 0 : 1)} ${units[unit]}`;
}

export type MediaKind = "video" | "audio" | "image" | "pdf" | "file";

export function mediaKind(filename: string): MediaKind {
  const ext = fileExtension(filename);
  if (ext === "pdf") return "pdf";
  if (VIDEO_EXT.has(ext)) return "video";
  if (AUDIO_EXT.has(ext)) return "audio";
  if (IMAGE_EXT.has(ext)) return "image";
  return "file";
}

export interface IaFileGuidance {
  kind: MediaKind;
  mediatype: IaMediatype;
  extension: string;
  sizeBytes?: number;
  sizeLabel: string;
  warnings: string[];
}

const EXECUTABLE_EXT = new Set(["exe", "dll", "bat", "cmd", "sh", "msi", "com", "scr", "ps1"]);

/** What the UI should tell the user about a file before uploading it. */
export function describeFileForUpload(file: {
  name: string; size?: number; type?: string;
}): IaFileGuidance {
  const kind = mediaKind(file.name);
  const mediatype = inferMediatype(file.name, file.type);
  const extension = fileExtension(file.name);
  const warnings: string[] = [];
  if (file.size === 0) warnings.push("This file is empty (0 bytes); Internet Archive will reject it.");
  if (file.size !== undefined && file.size > IA_VERY_LARGE_FILE_BYTES)
    warnings.push(`This file is ${formatBytes(file.size)}. Very large single files often fail over a browser upload and are slow to hotlink; consider splitting it or uploading through archive.org directly.`);
  else if (file.size !== undefined && file.size > IA_LARGE_FILE_BYTES)
    warnings.push(`This file is ${formatBytes(file.size)}. StanPress will check your Internet Archive upload limit first; keep the app open until it finishes.`);
  if (EXECUTABLE_EXT.has(extension))
    warnings.push("Executable files may be rejected or flagged by Internet Archive, and visitors are wary of downloading them.");
  else if (kind === "file")
    warnings.push("This file type will not play or display inline; the embed will be a download link only.");
  if (!extension) warnings.push("The filename has no extension, so Internet Archive cannot tell what type of file this is.");
  if (/\s/.test(file.name)) warnings.push("The filename contains spaces; the hotlink URL will percent-encode them.");
  if (file.name.length > 200) warnings.push("The filename is very long; consider shortening it before uploading.");
  return {
    kind, mediatype, extension,
    sizeBytes: file.size,
    sizeLabel: file.size === undefined ? "unknown size" : formatBytes(file.size),
    warnings,
  };
}

// ------------------------------------------------------------------ upload
export interface IaUploadRequest {
  url: string;
  method: "PUT";
  headers: Record<string, string>;
}

/** Build the S3 PUT request (pure; testable without network). */
/** Reject traversal/empty segments — ".." must never reach an IA URL. */
export function sanitizeIaFilename(filename: string): string {
  const parts = String(filename).replace(/\\/g, "/").split("/");
  if (parts.some((p) => p === "" || p === "." || p === ".." || p.includes("\0"))) {
    throw new Error(`Unsafe Internet Archive filename: ${filename}`);
  }
  return parts.map(encodeURIComponent).join("/");
}

export function buildUploadRequest(args: {
  identifier: string; filename: string; keys: IaKeys;
  metadata?: IaMetadata; contentType?: string; makeBucket?: boolean;
}): IaUploadRequest {
  const id = sanitizeIdentifier(args.identifier);
  const file = sanitizeIaFilename(args.filename);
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

export interface IaUploadProgress {
  phase: "start" | "retry" | "done" | "failed";
  attempt: number;
  totalBytes?: number;
  /** Delay before the next attempt (phase "retry" only). */
  retryInMs?: number;
}

export interface IaUploadResult {
  identifier: string;
  filename: string;
  url: string;
  hotlink: string;
  attempts: number;
  warnings: string[];
}

function bodySizeBytes(body: BodyInit, explicit?: number): number | undefined {
  if (explicit !== undefined) return explicit;
  if (typeof body === "string") return new TextEncoder().encode(body).length;
  if (typeof Blob !== "undefined" && body instanceof Blob) return body.size;
  if (body instanceof ArrayBuffer) return body.byteLength;
  if (ArrayBuffer.isView(body)) return body.byteLength;
  return undefined;
}

function isReReadableBody(body: BodyInit): boolean {
  return typeof body === "string"
    || (typeof Blob !== "undefined" && body instanceof Blob)
    || body instanceof ArrayBuffer
    || ArrayBuffer.isView(body)
    || (typeof URLSearchParams !== "undefined" && body instanceof URLSearchParams)
    || (typeof FormData !== "undefined" && body instanceof FormData);
}

/** Parse an S3 XML error body into {code, message} when present. */
function parseS3Error(detail: string): { code?: string; message?: string } {
  const code = /<Code>([^<]+)<\/Code>/.exec(detail)?.[1];
  const message = /<Message>([^<]+)<\/Message>/.exec(detail)?.[1];
  return { code, message };
}

/**
 * Upload one file to an IA item (creating it via auto-make-bucket).
 * Retries 429/5xx/network/timeout with backoff+jitter (Retry-After
 * honoured) when the body is re-readable; never retries 403/409/413.
 * Files over 100 MiB get a check_limit pre-flight (option `checkLimit`:
 * "auto" default, true always, false never): over-limit and bad-key
 * results fail plainly before any bytes move, other check failures only
 * warn. Cancel via `signal`; per-attempt deadline via `timeoutMs`
 * (default 30 min, 0 = none). onProgress reports phases only — browser
 * fetch cannot report upload bytes; real progress is the Rust path.
 */
export async function iaUpload(args: {
  identifier: string; filename: string; keys: IaKeys;
  body: BodyInit; metadata?: IaMetadata; contentType?: string;
  fetchFn?: FetchFn; signal?: AbortSignal; timeoutMs?: number;
  maxRetries?: number; retryBaseMs?: number; retryCapMs?: number;
  sleep?: IaSleepFn; random?: () => number;
  checkLimit?: boolean | "auto"; sizeBytes?: number;
  onProgress?: (p: IaUploadProgress) => void;
  onRetry?: (err: IaError, attempt: number, delayMs: number) => void;
  onWarning?: (warning: string) => void;
}): Promise<IaUploadResult> {
  const opts = resolveOpts(args.fetchFn, args);
  const req = buildUploadRequest(args);
  const id = sanitizeIdentifier(args.identifier);
  const warnings: string[] = [];
  const warn = (w: string) => { warnings.push(w); args.onWarning?.(w); };
  if (args.signal?.aborted) throw cancelledError("Internet Archive upload");

  const sizeBytes = bodySizeBytes(args.body, args.sizeBytes);
  const wantsCheck = args.checkLimit === true
    || ((args.checkLimit === undefined || args.checkLimit === "auto")
      && sizeBytes !== undefined && sizeBytes > IA_LARGE_FILE_BYTES);
  if (wantsCheck) {
    const limit = await checkUploadLimit(args.keys, id, {
      fetchFn: opts.fetchFn, signal: args.signal, timeoutMs: 15_000,
    });
    if (limit.overLimit)
      throw new IaError(limit.detail, limit.status, "rate_limited");
    if (!limit.ok && limit.code === "invalid_keys")
      throw new IaError(limit.detail, limit.status, "invalid_keys");
    if (!limit.ok) warn(`Upload-limit check did not confirm headroom (${limit.detail}); continuing anyway.`);
  }

  const reReadable = isReReadableBody(args.body);
  let maxRetries = Math.max(0, args.maxRetries ?? 3);
  if (!reReadable && maxRetries > 0) {
    warn("This upload body is a one-shot stream, so it cannot be retried automatically.");
    maxRetries = 0;
  }

  let lastError: IaError | undefined;
  for (let attempt = 1; attempt <= maxRetries + 1; attempt++) {
    if (args.signal?.aborted) throw cancelledError("Internet Archive upload");
    args.onProgress?.({ phase: "start", attempt, totalBytes: sizeBytes });
    try {
      const res = await fetchWithTimeout(
        "Internet Archive upload", opts.fetchFn, req.url,
        { method: "PUT", headers: req.headers, body: args.body },
        args.timeoutMs ?? 30 * 60_000, args.signal,
      );
      if (res.ok) {
        await res.text().catch(() => "");
        args.onProgress?.({ phase: "done", attempt, totalBytes: sizeBytes });
        return {
          identifier: id, filename: args.filename, url: req.url,
          hotlink: hotlinkUrl(id, args.filename), attempts: attempt, warnings,
        };
      }
      const detail = scrubSecrets(await res.text().catch(() => ""), args.keys);
      const s3 = parseS3Error(detail);
      const code = iaCodeFromReason(`${s3.code ?? ""} ${s3.message ?? ""}`)
        ?? iaCodeFromStatus(res.status, "s3");
      lastError = new IaError(
        `IA upload failed (HTTP ${res.status})${s3.message ? `: ${s3.message}` : detail ? `: ${detail.slice(0, 300)}` : "."}`,
        res.status, code, { retryAfterMs: parseRetryAfterMs(res) },
      );
    } catch (err) {
      if (err instanceof IaError) {
        lastError = err;
      } else {
        const d = describeIaError(err);
        lastError = new IaError(d.message, undefined, d.code, { cause: err });
      }
      if (lastError.code === "cancelled") {
        args.onProgress?.({ phase: "failed", attempt, totalBytes: sizeBytes });
        throw lastError;
      }
    }
    if (!lastError.retryable || attempt > maxRetries) break;
    const delay = iaBackoffMs({
      attempt: attempt - 1, baseMs: args.retryBaseMs, capMs: args.retryCapMs,
      random: opts.random, retryAfterMs: lastError.retryAfterMs,
    });
    args.onProgress?.({ phase: "retry", attempt, totalBytes: sizeBytes, retryInMs: delay });
    args.onRetry?.(lastError, attempt, delay);
    await sleepAbortable(delay, opts.sleep, args.signal, "Internet Archive upload");
  }
  args.onProgress?.({ phase: "failed", attempt: maxRetries + 1, totalBytes: sizeBytes });
  throw lastError ?? new IaError("IA upload failed.", undefined, "unknown");
}

// ------------------------------------------------------------ hotlink/embed
export function hotlinkUrl(identifier: string, filename: string): string {
  const file = sanitizeIaFilename(filename);
  return `https://archive.org/download/${sanitizeIdentifier(identifier)}/${file}`;
}
export function detailsUrl(identifier: string): string {
  return `https://archive.org/details/${sanitizeIdentifier(identifier)}`;
}

export interface IaHotlinkVerification {
  ok: boolean;
  status: number;
  attempts: number;
  url: string;
  detail: string;
}

/**
 * Wait for a hotlink to actually serve. Fresh IA uploads propagate slowly:
 * the download URL may 404 (or redirect to a node that 404s) for a while,
 * so HEAD is retried with backoff (redirects followed, as browsers do).
 * Falls back to a 1-byte ranged GET when HEAD is refused (405/501).
 * Never throws except on caller cancellation.
 */
export async function verifyHotlink(
  url: string,
  options?: IaRequestOptions & { retries?: number; retryBaseMs?: number; retryCapMs?: number },
): Promise<IaHotlinkVerification> {
  const opts = resolveOpts(options);
  let parsed: URL;
  try { parsed = new URL(url); }
  catch { return { ok: false, status: 0, attempts: 0, url, detail: "That is not a valid URL." }; }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:")
    return { ok: false, status: 0, attempts: 0, url, detail: "Only http(s) hotlinks can be verified." };

  const retries = Math.max(0, options?.retries ?? 4);
  let status = 0;
  let detail = "No attempt was made.";
  for (let attempt = 1; attempt <= retries + 1; attempt++) {
    let retryAfterMs: number | undefined;
    try {
      let res = await fetchWithTimeout(
        "Hotlink check", opts.fetchFn, url, { method: "HEAD", redirect: "follow" },
        opts.timeoutMs ?? 15_000, opts.signal,
      );
      if (res.status === 405 || res.status === 501) {
        res = await fetchWithTimeout(
          "Hotlink check", opts.fetchFn, url,
          { method: "GET", redirect: "follow", headers: { Range: "bytes=0-0" } },
          opts.timeoutMs ?? 15_000, opts.signal,
        );
      }
      status = res.status;
      retryAfterMs = parseRetryAfterMs(res);
      await res.text().catch(() => "");
      if (res.ok || status === 206)
        return { ok: true, status, attempts: attempt, url, detail: "Hotlink is live." };
      detail = status === 404
        ? "Not visible yet (HTTP 404); Internet Archive may still be propagating the file."
        : `Hotlink returned HTTP ${status}.`;
      const retryableStatus = status === 403 || status === 404 || status === 408
        || status === 425 || status === 429 || status >= 500
        || (status >= 300 && status < 400);
      if (!retryableStatus)
        return { ok: false, status, attempts: attempt, url, detail };
    } catch (err) {
      if (err instanceof IaError && err.code === "cancelled") throw err;
      status = 0;
      detail = describeIaError(err).message;
    }
    if (attempt > retries) break;
    await sleepAbortable(
      iaBackoffMs({
        attempt: attempt - 1, baseMs: options?.retryBaseMs ?? 2_000,
        capMs: options?.retryCapMs ?? 30_000, random: opts.random, retryAfterMs,
      }),
      opts.sleep, opts.signal, "Hotlink check",
    );
  }
  return { ok: false, status, attempts: retries + 1, url, detail };
}

export function buildEmbedMarkup(args: {
  identifier: string; filename: string; alt?: string; poster?: string;
  width?: number; height?: number; caption?: string;
  /** Accessible title; defaults to alt, then the humanized filename. */
  title?: string;
  /** IA mediatype override for kind inference (movies/audio/image/texts). */
  mediatype?: IaMediatype;
  kind?: MediaKind;
  /** Download fallback link under video/audio/pdf (default true). */
  downloadFallback?: boolean;
}): string {
  const url = escapeHtml(hotlinkUrl(args.identifier, args.filename));
  const kind: MediaKind = args.kind ?? (args.mediatype
    ? args.mediatype === "movies" ? "video"
      : args.mediatype === "audio" ? "audio"
      : args.mediatype === "image" ? "image"
      : args.mediatype === "texts" && fileExtension(args.filename) === "pdf" ? "pdf"
      : "file"
    : mediaKind(args.filename));
  const titleText = args.title?.trim() || args.alt?.trim() || humanizeFilename(args.filename) || args.filename;
  const titleAttr = ` title="${escapeHtml(titleText)}"`;
  const dims = `${args.width ? ` width="${args.width}"` : ""}${args.height ? ` height="${args.height}"` : ""}`;
  const fallback = args.downloadFallback === false ? ""
    : `<p><a href="${url}" download>Download ${escapeHtml(args.filename)}</a></p>`;
  let inner: string;
  if (kind === "video") {
    const poster = args.poster ? ` poster="${escapeHtml(args.poster)}"` : "";
    inner = `<video preload="metadata" controls${poster}${dims} src="${url}"${titleAttr}></video>${fallback}`;
  } else if (kind === "audio") {
    inner = `<audio preload="metadata" controls src="${url}"${titleAttr}></audio>${fallback}`;
  } else if (kind === "pdf") {
    const pdfDims = dims || ` width="100%" height="600"`;
    inner = `<iframe src="${url}"${titleAttr} loading="lazy"${pdfDims}></iframe>${fallback}`;
  } else if (kind === "image") {
    const alt = escapeHtml(args.alt ?? humanizeFilename(args.filename).toLowerCase());
    const imgTitle = args.title?.trim() ? titleAttr : "";
    inner = `<img src="${url}" alt="${alt}"${imgTitle} loading="lazy"${dims} onerror="this.onerror=null;this.src='${escapeHtml(detailsUrl(args.identifier))}';">`;
  } else {
    inner = `<a href="${url}" download>${escapeHtml(args.alt ?? titleText)}</a>`;
  }
  return args.caption
    ? `<figure>${inner}<figcaption>${escapeHtml(args.caption)}</figcaption></figure>`
    : inner;
}

// -------------------------------------------------------------- upload queue
export type IaQueueStatus = "queued" | "uploading" | "done" | "failed" | "cancelled";

export interface IaQueueItem {
  id: string;
  identifier: string;
  filename: string;
  sizeBytes?: number;
  contentType?: string;
  metadata?: IaMetadata;
  status: IaQueueStatus;
  /** Upload tries started. */
  attempts: number;
  /** Retries beyond the first try (attempts - 1 once started). */
  retryCount: number;
  createdAt: string;
  updatedAt: string;
  hotlink?: string;
  url?: string;
  error?: { code: IaErrorCode; message: string };
}

export interface IaQueueEnqueueInput {
  id?: string;
  identifier: string;
  filename: string;
  sizeBytes?: number;
  contentType?: string;
  metadata?: IaMetadata;
  createdAt?: string;
}

const QUEUE_STATUSES: ReadonlySet<string> = new Set(
  ["queued", "uploading", "done", "failed", "cancelled"],
);

/**
 * Pure, serializable upload queue for the UI to persist (localStorage /
 * secret-free settings). File bodies are NOT stored — after a reload the
 * UI re-attaches each File by filename/id. Items found "uploading" at
 * deserialize time were interrupted and return to "queued".
 */
export class IaUploadQueue {
  #items: IaQueueItem[] = [];
  #counter = 0;

  constructor(items: IaQueueItem[] = []) {
    this.#items = items.map((i) => ({ ...i }));
    this.#counter = items.length;
  }

  get size(): number { return this.#items.length; }
  get items(): IaQueueItem[] { return this.#items.map((i) => ({ ...i })); }

  enqueue(input: IaQueueEnqueueInput): IaQueueItem {
    const now = input.createdAt ?? new Date().toISOString();
    const item: IaQueueItem = {
      id: input.id ?? `ia-${(++this.#counter).toString(36)}-${Date.now().toString(36)}`,
      identifier: input.identifier,
      filename: input.filename,
      sizeBytes: input.sizeBytes,
      contentType: input.contentType,
      metadata: input.metadata,
      status: "queued",
      attempts: 0,
      retryCount: 0,
      createdAt: now,
      updatedAt: now,
    };
    this.#items.push(item);
    return { ...item };
  }

  get(id: string): IaQueueItem | undefined {
    const item = this.#items.find((i) => i.id === id);
    return item ? { ...item } : undefined;
  }

  list(status?: IaQueueStatus): IaQueueItem[] {
    return this.items.filter((i) => status === undefined || i.status === status);
  }

  /** Next item to upload (oldest queued), without changing its state. */
  next(): IaQueueItem | undefined {
    const item = this.#items.find((i) => i.status === "queued");
    return item ? { ...item } : undefined;
  }

  #touch(item: IaQueueItem): IaQueueItem {
    item.updatedAt = new Date().toISOString();
    return { ...item };
  }

  markUploading(id: string): IaQueueItem | undefined {
    const item = this.#items.find((i) => i.id === id);
    if (!item) return undefined;
    item.status = "uploading";
    item.attempts += 1;
    item.retryCount = Math.max(0, item.attempts - 1);
    item.error = undefined;
    return this.#touch(item);
  }

  markDone(id: string, result?: { hotlink?: string; url?: string }): IaQueueItem | undefined {
    const item = this.#items.find((i) => i.id === id);
    if (!item) return undefined;
    item.status = "done";
    item.hotlink = result?.hotlink;
    item.url = result?.url;
    item.error = undefined;
    return this.#touch(item);
  }

  markFailed(id: string, err: unknown): IaQueueItem | undefined {
    const item = this.#items.find((i) => i.id === id);
    if (!item) return undefined;
    const d = describeIaError(err);
    item.status = "failed";
    item.error = { code: d.code, message: d.message };
    return this.#touch(item);
  }

  /** Requeue a failed/cancelled item. retryCount rises on its next try. */
  retry(id: string): boolean {
    const item = this.#items.find((i) => i.id === id);
    if (!item || (item.status !== "failed" && item.status !== "cancelled")) return false;
    item.status = "queued";
    item.error = undefined;
    this.#touch(item);
    return true;
  }

  cancel(id: string): boolean {
    const item = this.#items.find((i) => i.id === id);
    if (!item || item.status === "done" || item.status === "cancelled") return false;
    item.status = "cancelled";
    this.#touch(item);
    return true;
  }

  remove(id: string): boolean {
    const before = this.#items.length;
    this.#items = this.#items.filter((i) => i.id !== id);
    return this.#items.length !== before;
  }

  clearDone(): number {
    const before = this.#items.length;
    this.#items = this.#items.filter((i) => i.status !== "done");
    return before - this.#items.length;
  }

  clear(): void { this.#items = []; }

  toJSON(): { version: 1; items: IaQueueItem[] } {
    return { version: 1, items: this.items };
  }

  serialize(): string {
    return JSON.stringify(this.toJSON());
  }

  /** Accepts serialize() output, its parsed form, or a bare item array.
   *  Malformed entries are skipped; unparseable input throws IaError. */
  static deserialize(data: string | unknown): IaUploadQueue {
    let parsed: unknown = data;
    if (typeof data === "string") {
      try { parsed = JSON.parse(data); }
      catch {
        throw new IaError("Saved upload queue is corrupted and could not be read.", undefined, "unknown");
      }
    }
    const rawItems: unknown[] = Array.isArray(parsed)
      ? parsed
      : Array.isArray((parsed as { items?: unknown })?.items)
        ? (parsed as { items: unknown[] }).items
        : [];
    const items: IaQueueItem[] = [];
    for (const raw of rawItems) {
      if (!raw || typeof raw !== "object") continue;
      const r = raw as Record<string, unknown>;
      if (typeof r.identifier !== "string" || typeof r.filename !== "string") continue;
      const status = typeof r.status === "string" && QUEUE_STATUSES.has(r.status)
        ? (r.status as IaQueueStatus) : "queued";
      const attempts = typeof r.attempts === "number" && r.attempts >= 0 ? Math.floor(r.attempts) : 0;
      const now = new Date().toISOString();
      items.push({
        id: typeof r.id === "string" && r.id ? r.id : `ia-restored-${items.length + 1}`,
        identifier: r.identifier,
        filename: r.filename,
        sizeBytes: typeof r.sizeBytes === "number" ? r.sizeBytes : undefined,
        contentType: typeof r.contentType === "string" ? r.contentType : undefined,
        metadata: r.metadata && typeof r.metadata === "object"
          ? (r.metadata as IaMetadata) : undefined,
        // An upload in flight when the app closed never finished.
        status: status === "uploading" ? "queued" : status,
        attempts,
        retryCount: typeof r.retryCount === "number" && r.retryCount >= 0
          ? Math.floor(r.retryCount) : Math.max(0, attempts - 1),
        createdAt: typeof r.createdAt === "string" ? r.createdAt : now,
        updatedAt: typeof r.updatedAt === "string" ? r.updatedAt : now,
        hotlink: typeof r.hotlink === "string" ? r.hotlink : undefined,
        url: typeof r.url === "string" ? r.url : undefined,
        error: r.error && typeof r.error === "object"
          && typeof (r.error as { message?: unknown }).message === "string"
          ? {
              code: ((r.error as { code?: string }).code ?? "unknown") as IaErrorCode,
              message: (r.error as { message: string }).message,
            }
          : undefined,
      });
    }
    return new IaUploadQueue(items);
  }
}

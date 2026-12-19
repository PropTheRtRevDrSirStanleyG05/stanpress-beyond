// GitHub client: OAuth Device Flow, PAT validation, repo browsing, and
// atomic multi-file pushes via the Git Data API (blobs -> tree -> commit ->
// ref update). Fetch is injectable for tests. GPLv2+.
import type {
  BranchSummary, DiffEntry, FetchFn, GitHubUser, LocalFile, PushPlan,
  PushResult, RepoSummary, TreeEntry,
} from "./types";

export class GitHubError extends Error {
  constructor(message: string, public status?: number, public code?: string) {
    super(message); this.name = "GitHubError";
  }
}
/** Thrown when the remote head moved since the plan was built. */
export class ConflictError extends GitHubError {
  constructor(public expected: string, public actual: string) {
    super(`Remote head moved: expected ${expected}, found ${actual}. Re-pull before pushing.`, 409, "conflict");
    this.name = "ConflictError";
  }
}

// ---------------------------------------------------------------- utilities
const enc = new TextEncoder();
export function utf8ToBase64(text: string): string {
  const bytes = enc.encode(text); let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
export function base64ToUtf8(b64: string): string {
  const bin = atob(b64.replace(/\s/g, ""));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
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
  if (f.base64 !== undefined) {
    const bin = atob(f.base64.replace(/\s/g, ""));
    return gitBlobSha(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
  }
  return gitBlobSha(f.content ?? "");
}

/** Compare local files against a remote tree; unchanged files are marked so
 *  atomicPush can skip uploading their blobs. */
export function buildDiff(local: LocalFile[], remoteTree: TreeEntry[]): DiffEntry[] {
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
  void seen;
  return diff;
}
export function buildPushPlan(args: {
  owner: string; repo: string; branch: string; expectedHeadSha: string;
  message: string; files: LocalFile[]; remoteTree: TreeEntry[];
}): PushPlan {
  return { ...args, diff: buildDiff(args.files, args.remoteTree) };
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

export interface GitHubClientOptions {
  token?: string;
  fetchFn?: FetchFn;
  apiBase?: string;      // default https://api.github.com
  oauthBase?: string;    // default https://github.com
  sleep?: (ms: number) => Promise<void>;
}

export class GitHubClient {
  private token?: string;
  private fetchFn: FetchFn;
  private apiBase: string;
  private oauthBase: string;
  private sleep: (ms: number) => Promise<void>;
  constructor(opts: GitHubClientOptions = {}) {
    this.token = opts.token;
    this.fetchFn = opts.fetchFn ?? ((u, i) => fetch(u, i));
    this.apiBase = (opts.apiBase ?? "https://api.github.com").replace(/\/$/, "");
    this.oauthBase = (opts.oauthBase ?? "https://github.com").replace(/\/$/, "");
    this.sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }
  setToken(t: string | undefined): void { this.token = t; }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const res = await this.fetchFn(`${this.apiBase}${path}`, {
      ...init,
      headers: {
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
        ...(init.body ? { "Content-Type": "application/json" } : {}),
        ...(init.headers as Record<string, string> | undefined),
      },
    });
    const text = await res.text();
    let json: unknown = undefined;
    try { json = text ? JSON.parse(text) : undefined; } catch { /* keep text */ }
    if (!res.ok) {
      const msg = (json as { message?: string } | undefined)?.message ?? text ?? res.statusText;
      throw new GitHubError(`GitHub ${init.method ?? "GET"} ${path} failed (${res.status}): ${msg}`, res.status);
    }
    return json as T;
  }

  // ---- OAuth Device Flow. Callers pass resolveGithubClientId(settings)
  // (user override or the built-in public default above); an explicitly
  // empty client_id is still refused rather than silently substituted.
  async requestDeviceCode(clientId: string, scope = "repo"): Promise<DeviceCodeResponse> {
    if (!clientId) throw new GitHubError("A GitHub OAuth client_id must be configured first.", undefined, "no_client_id");
    const res = await this.fetchFn(`${this.oauthBase}/login/device/code`, {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: clientId, scope }).toString(),
    });
    const j = (await res.json()) as Record<string, unknown>;
    if (!res.ok || !j.device_code)
      throw new GitHubError(`Device code request failed: ${String(j.error_description ?? j.error ?? res.status)}`, res.status, String(j.error ?? ""));
    return {
      deviceCode: String(j.device_code), userCode: String(j.user_code),
      verificationUri: String(j.verification_uri ?? "https://github.com/login/device"),
      expiresIn: Number(j.expires_in ?? 900), interval: Number(j.interval ?? 5),
    };
  }

  /** Single poll; callers may drive their own loop/UI from this. */
  async pollDeviceTokenOnce(clientId: string, deviceCode: string): Promise<DevicePollResult> {
    const res = await this.fetchFn(`${this.oauthBase}/login/oauth/access_token`, {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: clientId, device_code: deviceCode,
        grant_type: "urn:ietf:params:oauth:grant-type:device_code",
      }).toString(),
    });
    const j = (await res.json()) as Record<string, unknown>;
    if (j.access_token)
      return { status: "authorized", accessToken: String(j.access_token), tokenType: String(j.token_type ?? "bearer"), scope: String(j.scope ?? "") };
    switch (j.error) {
      case "authorization_pending": return { status: "pending" };
      case "slow_down": return { status: "slow_down", interval: Number(j.interval ?? 10) };
      case "expired_token": return { status: "expired" };
      case "access_denied": return { status: "denied" };
      default:
        throw new GitHubError(`Device flow error: ${String(j.error_description ?? j.error ?? res.status)}`, res.status, String(j.error ?? ""));
    }
  }

  /** Full polling loop honoring interval + slow_down back-off (+5s per RFC 8628
   *  when the server does not supply a new interval). */
  async pollDeviceToken(clientId: string, dc: DeviceCodeResponse,
    onPending?: (elapsedSec: number) => void): Promise<string> {
    let interval = Math.max(1, dc.interval);
    let elapsed = 0;
    for (;;) {
      if (elapsed >= dc.expiresIn) throw new GitHubError("Device code expired; restart sign-in.", undefined, "expired_token");
      await this.sleep(interval * 1000); elapsed += interval;
      const r = await this.pollDeviceTokenOnce(clientId, dc.deviceCode);
      if (r.status === "authorized") { this.token = r.accessToken; return r.accessToken; }
      if (r.status === "expired") throw new GitHubError("Device code expired; restart sign-in.", undefined, "expired_token");
      if (r.status === "denied") throw new GitHubError("Sign-in was denied on GitHub.", undefined, "access_denied");
      if (r.status === "slow_down") interval = Math.max(interval + 5, r.interval);
      onPending?.(elapsed);
    }
  }

  // ---- PAT + identity
  /** Validate a personal access token by calling /user with it. */
  async validatePat(pat: string): Promise<GitHubUser> {
    const prev = this.token; this.token = pat;
    try { const u = await this.getMe(); return u; }
    catch (e) { this.token = prev; throw e; }
  }
  async getMe(): Promise<GitHubUser> {
    const j = await this.request<Record<string, unknown>>("/user");
    return {
      id: Number(j.id), login: String(j.login),
      name: (j.name as string | null) ?? null,
      avatarUrl: j.avatar_url as string | undefined,
      htmlUrl: j.html_url as string | undefined,
      email: (j.email as string | null) ?? null,
    };
  }

  // ---- Repos / branches / tree / files
  async listRepos(opts: { perPage?: number; maxPages?: number } = {}): Promise<RepoSummary[]> {
    const perPage = Math.min(100, opts.perPage ?? 100);
    const out: RepoSummary[] = [];
    for (let page = 1; page <= (opts.maxPages ?? 20); page++) {
      const rows = await this.request<Array<Record<string, unknown>>>(
        `/user/repos?per_page=${perPage}&page=${page}&sort=updated&affiliation=owner,collaborator,organization_member`);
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
    return out;
  }

  async listBranches(owner: string, repo: string): Promise<BranchSummary[]> {
    const rows = await this.request<Array<Record<string, unknown>>>(
      `/repos/${owner}/${repo}/branches?per_page=100`);
    return rows.map((r) => ({
      name: String(r.name),
      sha: String((r.commit as { sha?: string } | undefined)?.sha ?? ""),
      protected: Boolean(r.protected),
    }));
  }

  async getHeadSha(owner: string, repo: string, branch: string): Promise<string> {
    const j = await this.request<{ object: { sha: string } }>(
      `/repos/${owner}/${repo}/git/ref/heads/${encodeURIComponent(branch)}`);
    return j.object.sha;
  }

  async getTree(owner: string, repo: string, treeish: string): Promise<TreeEntry[]> {
    const j = await this.request<{ tree: Array<Record<string, unknown>>; truncated?: boolean }>(
      `/repos/${owner}/${repo}/git/trees/${encodeURIComponent(treeish)}?recursive=1`);
    if (j.truncated) throw new GitHubError("Repository tree is too large (truncated by GitHub); narrow the site path.", undefined, "tree_truncated");
    return j.tree.map((t) => ({
      path: String(t.path), type: t.type as TreeEntry["type"], sha: String(t.sha),
      size: t.size as number | undefined, mode: t.mode as string | undefined,
    }));
  }

  async getFileContent(owner: string, repo: string, path: string, ref?: string):
    Promise<{ content: string; sha: string; size: number }> {
    const q = ref ? `?ref=${encodeURIComponent(ref)}` : "";
    const j = await this.request<{ content?: string; encoding?: string; sha: string; size: number }>(
      `/repos/${owner}/${repo}/contents/${path.split("/").map(encodeURIComponent).join("/")}${q}`);
    if (j.encoding !== "base64" || j.content === undefined)
      throw new GitHubError(`Unexpected contents encoding for ${path}: ${String(j.encoding)}`);
    return { content: base64ToUtf8(j.content), sha: j.sha, size: j.size };
  }

  // ---- Atomic push: blobs -> tree(base_tree) -> commit -> ref update.
  // All-or-nothing from the branch's point of view: the ref only moves once
  // the complete new tree exists.
  async atomicPush(plan: PushPlan): Promise<PushResult> {
    const { owner, repo, branch } = plan;
    const actual = await this.getHeadSha(owner, repo, branch);
    if (actual !== plan.expectedHeadSha) throw new ConflictError(plan.expectedHeadSha, actual);

    const headCommit = await this.request<{ tree: { sha: string } }>(
      `/repos/${owner}/${repo}/git/commits/${actual}`);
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
      if (!f) continue;
      const blob = await this.request<{ sha: string }>(`/repos/${owner}/${repo}/git/blobs`, {
        method: "POST",
        body: JSON.stringify(f.base64 !== undefined
          ? { content: f.base64, encoding: "base64" }
          : { content: f.content ?? "", encoding: "utf-8" }),
      });
      blobsUploaded++;
      treeEntries.push({ path: d.path, mode: "100644", type: "blob", sha: blob.sha });
    }
    if (treeEntries.length === 0)
      return { commitSha: actual, treeSha: baseTreeSha, branch, blobsUploaded: 0 };

    const tree = await this.request<{ sha: string }>(`/repos/${owner}/${repo}/git/trees`, {
      method: "POST",
      body: JSON.stringify({ base_tree: baseTreeSha, tree: treeEntries }),
    });
    const commit = await this.request<{ sha: string }>(`/repos/${owner}/${repo}/git/commits`, {
      method: "POST",
      body: JSON.stringify({ message: plan.message, tree: tree.sha, parents: [actual] }),
    });
    // Re-check the head immediately before moving the ref (race guard).
    const nowHead = await this.getHeadSha(owner, repo, branch);
    if (nowHead !== plan.expectedHeadSha) throw new ConflictError(plan.expectedHeadSha, nowHead);
    await this.request(`/repos/${owner}/${repo}/git/refs/heads/${encodeURIComponent(branch)}`, {
      method: "PATCH",
      body: JSON.stringify({ sha: commit.sha, force: false }),
    });
    return { commitSha: commit.sha, treeSha: tree.sha, branch, blobsUploaded };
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

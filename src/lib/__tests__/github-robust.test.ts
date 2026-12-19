import { describe, expect, it, vi } from "vitest";
import {
  ConflictError, GITHUB_MAX_FILE_BYTES, GITHUB_WARN_FILE_BYTES, GitHubClient,
  GitHubError, PushIncompleteError, PushQueue, base64ToBytes, buildDiff,
  buildPushPlan, bytesToBase64, describeGitHubError, detectRenames,
  gitBlobSha, githubTokenKind, localFileSha, validateCommitMessage,
  validatePushFiles,
} from "../github";

type Handler = (url: string, init?: RequestInit) => Response | Promise<Response>;
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });

function mockFetch(handler: Handler) {
  const calls: Array<{ url: string; method: string; body?: string }> = [];
  const fn = vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, method: init?.method ?? "GET", body: init?.body as string | undefined });
    return handler(url, init);
  });
  return { fn, calls };
}
const noSleep = async () => undefined;
const recorder = () => {
  const sleeps: number[] = [];
  return { sleeps, sleep: async (ms: number) => { sleeps.push(ms); } };
};

describe("retry / backoff / rate limits", () => {
  it("retries 5xx with exponential backoff + jitter, then succeeds", async () => {
    let n = 0;
    const { fn, calls } = mockFetch(() =>
      ++n < 3 ? json({ message: "boom" }, 502) : json({ id: 1, login: "stanley" }));
    const { sleeps, sleep } = recorder();
    const gh = new GitHubClient({ token: "t", fetchFn: fn, sleep, random: () => 0, retryBaseDelayMs: 100 });
    expect((await gh.getMe()).login).toBe("stanley");
    expect(calls).toHaveLength(3);
    expect(sleeps).toEqual([100, 200]); // base * 2^attempt, zero jitter
  });

  it("honors Retry-After on 429", async () => {
    let n = 0;
    const { fn } = mockFetch(() =>
      ++n === 1 ? json({ message: "slow down" }, 429, { "retry-after": "2" })
        : json({ id: 1, login: "stanley" }));
    const { sleeps, sleep } = recorder();
    const gh = new GitHubClient({ token: "t", fetchFn: fn, sleep, random: () => 0 });
    await gh.getMe();
    expect(sleeps).toEqual([2000]);
  });

  it("secondary rate limit: 403 + remaining=0 waits until x-ratelimit-reset", async () => {
    const now = 1_700_000_000_000;
    let n = 0;
    const { fn } = mockFetch(() =>
      ++n === 1
        ? json({ message: "You have exceeded a secondary rate limit" }, 403, {
            "x-ratelimit-limit": "5000", "x-ratelimit-remaining": "0",
            "x-ratelimit-reset": String(now / 1000 + 3),
          })
        : json({ id: 1, login: "stanley" }));
    const { sleeps, sleep } = recorder();
    const gh = new GitHubClient({ token: "t", fetchFn: fn, sleep, now: () => now, random: () => 0 });
    await gh.getMe();
    expect(sleeps).toEqual([3000]);
  });

  it("exhausted rate limit throws rate_limited and exposes lastRateLimit + onRateLimit", async () => {
    const seen: unknown[] = [];
    const { fn, calls } = mockFetch(() =>
      json({ message: "API rate limit exceeded" }, 403, {
        "x-ratelimit-limit": "60", "x-ratelimit-remaining": "0",
        "x-ratelimit-reset": "1700003600", "x-ratelimit-resource": "core",
        "retry-after": "5",
      }));
    const gh = new GitHubClient({
      token: "t", fetchFn: fn, sleep: noSleep, maxRetries: 1,
      onRateLimit: (s) => seen.push(s),
    });
    const err = await gh.getMe().catch((e: unknown) => e) as GitHubError;
    expect(err).toBeInstanceOf(GitHubError);
    expect(err.code).toBe("rate_limited");
    expect(err.retryAfterMs).toBe(5000);
    expect(calls).toHaveLength(2); // first + 1 retry
    expect(gh.lastRateLimit).toEqual({
      limit: 60, remaining: 0, resetAt: 1700003600000, resource: "core", retryAfterMs: 5000,
    });
    expect(seen.length).toBeGreaterThan(0);
    expect(describeGitHubError(err).title).toMatch(/rate limit/i);
  });

  it("does not sleep past retryMaxDelayMs; surfaces retryAfterMs instead", async () => {
    const { fn, calls } = mockFetch(() =>
      json({ message: "rate limited" }, 429, { "retry-after": "3600" }));
    const { sleeps, sleep } = recorder();
    const gh = new GitHubClient({ token: "t", fetchFn: fn, sleep, retryMaxDelayMs: 60_000 });
    const err = await gh.getMe().catch((e: unknown) => e) as GitHubError;
    expect(err.code).toBe("rate_limited");
    expect(err.retryAfterMs).toBe(3_600_000);
    expect(calls).toHaveLength(1);
    expect(sleeps).toEqual([]);
  });

  it("plain 403 (no rate-limit signals) is forbidden and not retried", async () => {
    const { fn, calls } = mockFetch(() => json({ message: "Resource not accessible by token" }, 403));
    const gh = new GitHubClient({ token: "t", fetchFn: fn, sleep: noSleep });
    const err = await gh.getMe().catch((e: unknown) => e) as GitHubError;
    expect(err.code).toBe("forbidden");
    expect(calls).toHaveLength(1);
  });

  it("401 is auth_expired with re-login copy, not retried", async () => {
    const { fn, calls } = mockFetch(() => json({ message: "Bad credentials" }, 401));
    const gh = new GitHubClient({ token: "t", fetchFn: fn, sleep: noSleep });
    const err = await gh.getMe().catch((e: unknown) => e) as GitHubError;
    expect(err.code).toBe("auth_expired");
    expect(err.message).toMatch(/sign in again/i);
    expect(err.detail).toBe("Bad credentials");
    expect(calls).toHaveLength(1);
    expect(describeGitHubError(err).nextStep).toMatch(/sign in/i);
  });

  it("network failure retries, then reports code network", async () => {
    const fn = vi.fn(async () => { throw new TypeError("fetch failed"); });
    const { sleeps, sleep } = recorder();
    const gh = new GitHubClient({ token: "t", fetchFn: fn, sleep, random: () => 0, retryBaseDelayMs: 10, maxRetries: 2 });
    const err = await gh.getMe().catch((e: unknown) => e) as GitHubError;
    expect(err.code).toBe("network");
    expect(fn).toHaveBeenCalledTimes(3);
    expect(sleeps).toEqual([10, 20]);
  });

  it("per-request timeout fires even if fetch ignores the signal", async () => {
    const fn = vi.fn(() => new Promise<Response>(() => undefined)); // hangs forever
    const gh = new GitHubClient({ token: "t", fetchFn: fn, sleep: noSleep, maxRetries: 0 });
    const err = await gh.getMe({ timeoutMs: 10 }).catch((e: unknown) => e) as GitHubError;
    expect(err.code).toBe("timeout");
  });

  it("caller AbortSignal aborts (pre-aborted and mid-retry-sleep)", async () => {
    const { fn } = mockFetch(() => json({ id: 1, login: "x" }));
    const gh = new GitHubClient({ token: "t", fetchFn: fn, sleep: noSleep });
    const pre = new AbortController(); pre.abort();
    const err1 = await gh.getMe({ signal: pre.signal }).catch((e: unknown) => e) as GitHubError;
    expect(err1.code).toBe("aborted");

    const { fn: fn500 } = mockFetch(() => json({ message: "boom" }, 500));
    const gh2 = new GitHubClient({
      token: "t", fetchFn: fn500,
      sleep: () => new Promise<void>(() => undefined), // retry wait hangs
    });
    const ctl = new AbortController();
    const p = gh2.getMe({ signal: ctl.signal }).catch((e: unknown) => e) as Promise<GitHubError>;
    setTimeout(() => ctl.abort(), 10);
    expect((await p).code).toBe("aborted");
  });
});

describe("branches / head / empty repo", () => {
  it("paginates listBranches", async () => {
    const branch = (name: string) => ({ name, commit: { sha: `sha-${name}` }, protected: false });
    const { fn, calls } = mockFetch((url) =>
      json(url.includes("page=1") ? [branch("main"), branch("dev")] : [branch("feature/x")]));
    const gh = new GitHubClient({ token: "t", fetchFn: fn });
    const branches = await gh.listBranches("o", "r", { perPage: 2 });
    expect(branches.map((b) => b.name)).toEqual(["main", "dev", "feature/x"]);
    expect(calls).toHaveLength(2);
    expect(calls[0]!.url).toContain("per_page=2&page=1");
  });

  it("404 branch => branch_not_found; getHeadShaOrNull returns null", async () => {
    const { fn } = mockFetch(() => json({ message: "Not Found" }, 404));
    const gh = new GitHubClient({ token: "t", fetchFn: fn, sleep: noSleep });
    const err = await gh.getHeadSha("o", "r", "nope").catch((e: unknown) => e) as GitHubError;
    expect(err.code).toBe("branch_not_found");
    expect(err.message).toContain('"nope"');
    expect(await gh.getHeadShaOrNull("o", "r", "nope")).toBeNull();
  });

  it("empty repo 409 => empty_repo with guidance; OrNull returns null", async () => {
    const { fn } = mockFetch(() => json({ message: "Git Repository is empty." }, 409));
    const gh = new GitHubClient({ token: "t", fetchFn: fn, sleep: noSleep });
    const err = await gh.getHeadSha("o", "r", "main").catch((e: unknown) => e) as GitHubError;
    expect(err.code).toBe("empty_repo");
    expect(err.message).toMatch(/initial commit/i);
    expect(await gh.getHeadShaOrNull("o", "r", "main")).toBeNull();
    expect(describeGitHubError(err).title).toMatch(/empty/i);
  });

  it("getHeadShaOrNull still throws on auth failure", async () => {
    const { fn } = mockFetch(() => json({ message: "Bad credentials" }, 401));
    const gh = new GitHubClient({ token: "t", fetchFn: fn, sleep: noSleep });
    await expect(gh.getHeadShaOrNull("o", "r", "main")).rejects.toMatchObject({ code: "auth_expired" });
  });
});

describe("tree truncation fallback", () => {
  it("walks per-directory when the recursive tree is truncated", async () => {
    const { fn, calls } = mockFetch((url) => {
      if (url.includes("recursive=1"))
        return json({ truncated: true, tree: [{ path: "partial.html", type: "blob", sha: "p" }] });
      if (url.endsWith("/git/trees/head1"))
        return json({ truncated: false, tree: [
          { path: "index.html", type: "blob", sha: "a", size: 3 },
          { path: "docs", type: "tree", sha: "tree-docs" },
        ] });
      if (url.endsWith("/git/trees/tree-docs"))
        return json({ truncated: false, tree: [
          { path: "guide.html", type: "blob", sha: "b", size: 4 },
          { path: "deep", type: "tree", sha: "tree-deep" },
        ] });
      if (url.endsWith("/git/trees/tree-deep"))
        return json({ truncated: false, tree: [{ path: "x.html", type: "blob", sha: "c" }] });
      throw new Error(`unexpected ${url}`);
    });
    const gh = new GitHubClient({ token: "t", fetchFn: fn });
    const tree = await gh.getTree("o", "r", "head1");
    expect(tree.map((t) => `${t.type}:${t.path}`)).toEqual([
      "blob:index.html", "tree:docs", "blob:docs/guide.html",
      "tree:docs/deep", "blob:docs/deep/x.html",
    ]);
    expect(calls).toHaveLength(4); // recursive + 3 directories, partial discarded
  });

  it("entry guard fails closed instead of returning a partial tree", async () => {
    const { fn } = mockFetch((url) => url.includes("recursive=1")
      ? json({ truncated: true, tree: [] })
      : json({ truncated: false, tree: [
          { path: "a", type: "blob", sha: "1" }, { path: "b", type: "blob", sha: "2" },
          { path: "c", type: "blob", sha: "3" },
        ] }));
    const gh = new GitHubClient({ token: "t", fetchFn: fn });
    await expect(gh.getTree("o", "r", "head1", { maxEntries: 2 }))
      .rejects.toMatchObject({ code: "tree_truncated" });
  });
});

describe("binary + large files", () => {
  const allBytes = new Uint8Array(256).map((_, i) => i);
  const b64 = bytesToBase64(allBytes);

  it("base64 helpers round-trip every byte value", () => {
    expect(base64ToBytes(b64)).toEqual(allBytes);
    expect(localFileSha({ path: "bin.dat", base64: b64 })).toBe(gitBlobSha(allBytes));
  });

  it("getFileContentBase64 returns bytes untouched; push uploads identical base64", async () => {
    const { fn: pullFn } = mockFetch(() =>
      json({ content: b64, encoding: "base64", sha: gitBlobSha(allBytes), size: 256 }));
    const gh = new GitHubClient({ token: "t", fetchFn: pullFn });
    const got = await gh.getFileContentBase64("o", "r", "bin.dat", "main");
    expect(got.base64).toBe(b64);
    expect(base64ToBytes(got.base64)).toEqual(allBytes);
    // Unchanged against its own remote SHA => diff knows it is identical.
    const diff = buildDiff([{ path: "bin.dat", base64: got.base64 }],
      [{ path: "bin.dat", type: "blob", sha: got.sha }]);
    expect(diff[0]!.status).toBe("unchanged");

    const { fn, calls } = mockFetch((url, init) => {
      const method = init?.method ?? "GET";
      if (url.includes("/git/ref/heads/")) return json({ object: { sha: "head1" } });
      if (url.includes("/git/commits/") && method === "GET") return json({ tree: { sha: "basetree" } });
      if (url.endsWith("/git/blobs")) return json({ sha: gitBlobSha(allBytes) });
      if (url.endsWith("/git/trees")) return json({ sha: "newtree" });
      if (url.endsWith("/git/commits")) return json({ sha: "newcommit" });
      if (url.includes("/git/refs/heads/")) return json({});
      throw new Error(`unexpected ${method} ${url}`);
    });
    const plan = buildPushPlan({
      owner: "o", repo: "r", branch: "main", expectedHeadSha: "head1",
      message: "Add binary", files: [{ path: "bin.dat", base64: b64 }], remoteTree: [],
    });
    const gh2 = new GitHubClient({ token: "t", fetchFn: fn });
    await gh2.atomicPush(plan);
    const blobBody = JSON.parse(calls.find((c) => c.url.endsWith("/git/blobs"))!.body!) as
      { content: string; encoding: string };
    expect(blobBody).toEqual({ content: b64, encoding: "base64" }); // byte-identical
  });

  it("contents API encoding=none (>1MB) falls back to the blobs API by SHA", async () => {
    const bigText = "héllo ".repeat(1000);
    const bigB64 = Buffer.from(bigText, "utf8").toString("base64");
    const { fn, calls } = mockFetch((url) => {
      if (url.includes("/contents/"))
        return json({ content: "", encoding: "none", sha: "bigsha", size: 2_000_000, download_url: "https://example.invalid/x" });
      if (url.endsWith("/git/blobs/bigsha"))
        return json({ content: bigB64, encoding: "base64", sha: "bigsha", size: 2_000_000 });
      throw new Error(`unexpected ${url}`);
    });
    const gh = new GitHubClient({ token: "t", fetchFn: fn });
    const got = await gh.getFileContentBase64("o", "r", "big.html", "main");
    expect(got).toEqual({ base64: bigB64, sha: "bigsha", size: 2_000_000 });
    const text = await gh.getFileContent("o", "r", "big.html", "main");
    expect(text.content).toBe(bigText);
    expect(calls.some((c) => c.url.endsWith("/git/blobs/bigsha"))).toBe(true);
  });

  it("validatePushFiles: >50MB warns, >100MB errors, duplicates/unsafe paths error", () => {
    expect(GITHUB_WARN_FILE_BYTES).toBe(50 * 1024 * 1024);
    expect(GITHUB_MAX_FILE_BYTES).toBe(100 * 1024 * 1024);
    const v = validatePushFiles([
      { path: "ok.html", content: "hi" },
      { path: "warn.bin", base64: "AAAA", size: GITHUB_WARN_FILE_BYTES + 1 },
      { path: "huge.bin", base64: "AAAA", size: GITHUB_MAX_FILE_BYTES + 1 },
      { path: "ok.html", content: "dupe" },
      { path: "../escape.html", content: "x" },
      { path: "gone.bin", deleted: true, size: GITHUB_MAX_FILE_BYTES + 1 },
    ]);
    expect(v.ok).toBe(false);
    expect(v.warnings.map((w) => w.path)).toEqual(["warn.bin"]);
    expect(v.errors.map((e) => e.code)).toEqual(
      expect.arrayContaining(["file_too_large", "duplicate_path", "unsafe_path"]));
    expect(v.errors.some((e) => e.path === "gone.bin")).toBe(false); // deletions exempt
  });

  it("atomicPush refuses >100MB before any network call", async () => {
    const { fn, calls } = mockFetch(() => json({}));
    const gh = new GitHubClient({ token: "t", fetchFn: fn });
    const plan = buildPushPlan({
      owner: "o", repo: "r", branch: "main", expectedHeadSha: "head1",
      message: "Too big",
      files: [{ path: "huge.bin", base64: "AAAA", size: GITHUB_MAX_FILE_BYTES + 1 }],
      remoteTree: [],
    });
    const err = await gh.atomicPush(plan).catch((e: unknown) => e) as GitHubError;
    expect(err.code).toBe("file_too_large");
    expect(err.message).toContain("huge.bin");
    expect(calls).toHaveLength(0);
  });
});

describe("deletions, renames, commit message", () => {
  const remote = [
    { path: "keep.html", type: "blob" as const, sha: gitBlobSha("keep") },
    { path: "remote-only.html", type: "blob" as const, sha: gitBlobSha("orphan") },
  ];
  it("pruneRemoteOnly defaults off (safe), opt-in deletes remote-only files", () => {
    const local = [{ path: "keep.html", content: "keep" }];
    expect(buildDiff(local, remote).map((d) => d.status)).toEqual(["unchanged"]);
    const pruned = buildDiff(local, remote, { pruneRemoteOnly: true });
    expect(pruned).toContainEqual(
      { path: "remote-only.html", status: "deleted", remoteSha: gitBlobSha("orphan") });
    const plan = buildPushPlan({
      owner: "o", repo: "r", branch: "main", expectedHeadSha: "h",
      message: "Prune", files: local, remoteTree: remote, pruneRemoteOnly: true,
    });
    expect(plan.pruneRemoteOnly).toBe(true);
    expect(plan.diff.some((d) => d.status === "deleted")).toBe(true);
  });

  it("detectRenames matches deleted+added by identical SHA, one-to-one", () => {
    const local = [
      { path: "new-name.html", content: "same body" },
      { path: "copy.html", content: "same body" },
      { path: "fresh.html", content: "brand new" },
    ];
    const remoteTree = [
      { path: "old-name.html", type: "blob" as const, sha: gitBlobSha("same body") },
      { path: "gone.html", type: "blob" as const, sha: gitBlobSha("gone") },
    ];
    const diff = buildDiff(
      [...local, { path: "old-name.html", deleted: true }, { path: "gone.html", deleted: true }],
      remoteTree);
    const renames = detectRenames(diff, local, remoteTree);
    expect(renames).toEqual([
      { from: "old-name.html", to: "new-name.html", sha: gitBlobSha("same body"), status: "renamed" },
    ]);
  });

  it("validateCommitMessage: empty errors, >72 subject warns", () => {
    expect(validateCommitMessage("  ").ok).toBe(false);
    expect(validateCommitMessage("Short subject")).toEqual({ ok: true, errors: [], warnings: [] });
    const long = validateCommitMessage("x".repeat(80));
    expect(long.ok).toBe(true);
    expect(long.warnings[0]).toMatch(/72/);
    expect(validateCommitMessage("Subject\nbody without blank").warnings).toHaveLength(1);
    expect(validateCommitMessage("Subject\n\nBody.").warnings).toHaveLength(0);
  });
});

describe("device flow states", () => {
  const dc = { deviceCode: "dc", userCode: "X", verificationUri: "u", expiresIn: 900, interval: 5 };
  it("onState reports pending -> slow_down -> authorized", async () => {
    const responses = [
      { error: "authorization_pending" },
      { error: "slow_down", interval: 10 },
      { access_token: "tok", token_type: "bearer", scope: "repo" },
    ];
    let i = 0;
    const { fn } = mockFetch(() => json(responses[i++]));
    const states: string[] = [];
    const gh = new GitHubClient({ fetchFn: fn, sleep: noSleep });
    const token = await gh.pollDeviceToken("cid", dc, { onState: (s) => states.push(s) });
    expect(token).toBe("tok");
    expect(states).toEqual(["pending", "slow_down", "authorized"]);
  });

  it("expired check happens before polling (no fetch when already expired)", async () => {
    const { fn, calls } = mockFetch(() => json({ access_token: "tok" }));
    const states: string[] = [];
    const gh = new GitHubClient({ fetchFn: fn, sleep: noSleep });
    await expect(gh.pollDeviceToken("cid", { ...dc, expiresIn: 5, interval: 5 },
      { onState: (s) => states.push(s) })).rejects.toMatchObject({ code: "expired_token" });
    expect(calls).toHaveLength(0);
    expect(states).toEqual(["expired"]);
  });

  it("denied reports onState and throws access_denied; abort stops polling", async () => {
    const { fn } = mockFetch(() => json({ error: "access_denied" }));
    const states: string[] = [];
    const gh = new GitHubClient({ fetchFn: fn, sleep: noSleep });
    await expect(gh.pollDeviceToken("cid", dc, { onState: (s) => states.push(s) }))
      .rejects.toMatchObject({ code: "access_denied" });
    expect(states).toEqual(["denied"]);

    const ctl = new AbortController(); ctl.abort();
    await expect(gh.pollDeviceToken("cid", dc, { signal: ctl.signal }))
      .rejects.toMatchObject({ code: "aborted" });
  });
});

describe("PAT detail", () => {
  it("classifies token kinds by prefix", () => {
    expect(githubTokenKind("github_pat_abc")).toBe("fine-grained");
    expect(githubTokenKind("ghp_abc")).toBe("classic");
    expect(githubTokenKind("gho_abc")).toBe("oauth");
    expect(githubTokenKind("whatever")).toBe("unknown");
  });

  it("classic token without repo scope warns; scopes parsed from header", async () => {
    const { fn } = mockFetch(() => json({ id: 7, login: "stanley" }, 200,
      { "x-oauth-scopes": "read:user, gist", "x-ratelimit-limit": "5000", "x-ratelimit-remaining": "4999", "x-ratelimit-reset": "1700003600" }));
    const gh = new GitHubClient({ fetchFn: fn });
    const r = await gh.validatePatDetailed("ghp_secret");
    expect(r.user.login).toBe("stanley");
    expect(r.tokenInfo.kind).toBe("classic");
    expect(r.tokenInfo.scopes).toEqual(["read:user", "gist"]);
    expect(r.tokenInfo.rateLimit?.remaining).toBe(4999);
    expect(r.warnings.join(" ")).toMatch(/no repo scope/);
    // validatePat keeps its old shape.
    expect((await gh.validatePat("ghp_secret")).login).toBe("stanley");
  });

  it("classic with repo scope: no scope warning; fine-grained: scopes null + permission hint", async () => {
    const { fn } = mockFetch(() => json({ id: 7, login: "stanley" }, 200, { "x-oauth-scopes": "repo" }));
    const gh = new GitHubClient({ fetchFn: fn });
    expect((await gh.validatePatDetailed("ghp_x")).warnings).toEqual([]);

    const { fn: fn2 } = mockFetch(() => json({ id: 7, login: "stanley" }));
    const gh2 = new GitHubClient({ fetchFn: fn2 });
    const fg = await gh2.validatePatDetailed("github_pat_x");
    expect(fg.tokenInfo.kind).toBe("fine-grained");
    expect(fg.tokenInfo.scopes).toBeNull();
    expect(fg.warnings.join(" ")).toMatch(/Contents read\/write/);
  });

  it("failed validation restores the previous token", async () => {
    const auths: Array<string | undefined> = [];
    const { fn } = mockFetch((_url, init) => {
      auths.push((init?.headers as Record<string, string>)?.Authorization);
      return auths.length === 1
        ? json({ message: "Bad credentials" }, 401)
        : json({ id: 1, login: "stanley" });
    });
    const gh = new GitHubClient({ token: "old-token", fetchFn: fn, sleep: noSleep });
    await expect(gh.validatePatDetailed("ghp_bad")).rejects.toMatchObject({ code: "auth_expired" });
    await gh.getMe();
    expect(auths).toEqual(["Bearer ghp_bad", "Bearer old-token"]);
  });
});

describe("push failure + resume", () => {
  const plan = () => buildPushPlan({
    owner: "o", repo: "r", branch: "main", expectedHeadSha: "head1",
    message: "Edit", files: [{ path: "index.html", content: "<h1>New</h1>" }],
    remoteTree: [{ path: "index.html", type: "blob", sha: gitBlobSha("<h1>Old</h1>") }],
  });
  function pushHandler(failAt: string, head = "head1") {
    return (url: string, init?: RequestInit): Response => {
      const method = init?.method ?? "GET";
      if (url.includes("/git/ref/heads/")) return json({ object: { sha: head } });
      if (url.includes("/git/commits/") && method === "GET") return json({ tree: { sha: "basetree" } });
      if (url.endsWith("/git/blobs"))
        return failAt === "blob" ? json({ message: "boom" }, 500) : json({ sha: "blobsha" });
      if (url.endsWith("/git/trees"))
        return failAt === "tree" ? json({ message: "boom" }, 500) : json({ sha: "newtree" });
      if (url.endsWith("/git/commits"))
        return failAt === "commit" ? json({ message: "boom" }, 500) : json({ sha: "newcommit" });
      if (url.includes("/git/refs/heads/"))
        return failAt === "ref" ? json({ message: "Update is not a fast forward" }, 422) : json({});
      throw new Error(`unexpected ${method} ${url}`);
    };
  }

  it.each(["blob", "tree", "commit"])(
    "mid-sequence failure at %s leaves the branch untouched (no ref update)", async (failAt) => {
      const { fn, calls } = mockFetch(pushHandler(failAt));
      const gh = new GitHubClient({ token: "t", fetchFn: fn, sleep: noSleep, maxRetries: 0 });
      await expect(gh.atomicPush(plan())).rejects.toBeInstanceOf(GitHubError);
      expect(calls.some((c) => c.method === "PATCH")).toBe(false);
    });

  it("ref-update failure => push_incomplete carrying commitSha; resumePush finishes it", async () => {
    const { fn } = mockFetch(pushHandler("ref"));
    const gh = new GitHubClient({ token: "t", fetchFn: fn, sleep: noSleep, maxRetries: 0 });
    const err = await gh.atomicPush(plan()).catch((e: unknown) => e) as GitHubError;
    expect(err).toBeInstanceOf(PushIncompleteError);
    expect(err.code).toBe("push_incomplete");
    expect(err.commitSha).toBe("newcommit");
    expect(err.treeSha).toBe("newtree");
    expect(describeGitHubError(err).nextStep).toMatch(/retry/i);

    // Resume against a now-healthy GitHub: commit lookup + head check + PATCH only.
    const { fn: fn2, calls: calls2 } = mockFetch(pushHandler("none"));
    const gh2 = new GitHubClient({ token: "t", fetchFn: fn2, sleep: noSleep });
    const result = await gh2.resumePush(plan(), err.commitSha!);
    expect(result).toEqual({ commitSha: "newcommit", treeSha: "basetree", branch: "main", blobsUploaded: 0 });
    expect(calls2.map((c) => c.method)).toEqual(["GET", "GET", "PATCH"]);
  });

  it("resumePush is idempotent when the branch already points at the commit", async () => {
    const { fn, calls } = mockFetch(pushHandler("none", "newcommit"));
    const gh = new GitHubClient({ token: "t", fetchFn: fn, sleep: noSleep });
    const result = await gh.resumePush(plan(), "newcommit");
    expect(result.commitSha).toBe("newcommit");
    expect(calls.some((c) => c.method === "PATCH")).toBe(false);
  });

  it("resumePush refuses when the head moved (ConflictError carries commitSha)", async () => {
    const { fn, calls } = mockFetch(pushHandler("none", "someone-else"));
    const gh = new GitHubClient({ token: "t", fetchFn: fn, sleep: noSleep });
    const err = await gh.resumePush(plan(), "newcommit").catch((e: unknown) => e) as ConflictError;
    expect(err).toBeInstanceOf(ConflictError);
    expect(err.commitSha).toBe("newcommit");
    expect(calls.some((c) => c.method === "PATCH")).toBe(false);
  });
});

describe("PushQueue", () => {
  const plan = () => buildPushPlan({
    owner: "o", repo: "r", branch: "main", expectedHeadSha: "head1",
    message: "Edit offline",
    files: [{ path: "index.html", content: "new" }, { path: "same.html", content: "same" }],
    remoteTree: [
      { path: "index.html", type: "blob", sha: gitBlobSha("old") },
      { path: "same.html", type: "blob", sha: gitBlobSha("same") },
    ],
  });

  it("enqueue summarizes, due() gates on backoff, failure carries commitSha", () => {
    let now = 1_000_000;
    const q = new PushQueue({ baseDelayMs: 30_000, now: () => now, random: () => 0 });
    const entry = q.enqueue(plan());
    expect(entry.changedPaths).toEqual(["index.html"]); // unchanged excluded
    expect(entry.fileCount).toBe(2);
    expect(q.due()).toHaveLength(1); // due immediately

    q.markAttempt(entry.id);
    const incomplete = new PushIncompleteError("commit9", "tree9", new Error("ref failed"));
    q.markFailure(entry.id, incomplete);
    expect(q.get(entry.id)?.commitSha).toBe("commit9");
    expect(q.get(entry.id)?.status).toBe("failed");
    expect(q.due()).toHaveLength(0); // backing off
    expect(q.nextDueAt()).toBe(now + 30_000);

    now += 30_000;
    expect(q.due()).toHaveLength(1);
    q.markAttempt(entry.id);
    q.markFailure(entry.id, new Error("still offline"));
    expect(q.nextDueAt()).toBe(now + 60_000); // exponential: 30s -> 60s

    expect(q.markSuccess(entry.id)).toBe(true);
    expect(q.size).toBe(0);
    expect(q.nextDueAt()).toBeNull();
  });

  it("serialize/deserialize round-trips entries and plans", () => {
    const q = new PushQueue({ now: () => 42, random: () => 0 });
    const entry = q.enqueue(plan(), { id: "fixed-id" });
    q.markAttempt(entry.id, 50);
    q.markFailure(entry.id, new PushIncompleteError("c1", "t1", new Error("x")), { now: 60 });

    const restored = PushQueue.deserialize(q.serialize(), { random: () => 0 });
    expect(restored.size).toBe(1);
    const e = restored.get("fixed-id")!;
    expect(e.attempts).toBe(1);
    expect(e.commitSha).toBe("c1");
    expect(e.plan).toEqual(plan());
    expect(e.nextRetryAt).toBe(entry.nextRetryAt);
    expect(restored.due(e.nextRetryAt)).toHaveLength(1);
    // Enqueue with the same id is idempotent.
    expect(restored.enqueue(plan(), { id: "fixed-id" })).toBe(e);
    expect(restored.size).toBe(1);
  });

  it("deserialize rejects corrupted payloads", () => {
    expect(() => PushQueue.deserialize("not json")).toThrow(/corrupted/);
    expect(() => PushQueue.deserialize("{}")).toThrow(/corrupted/);
    expect(() => PushQueue.deserialize('{"entries":[{"id":1}]}')).toThrow(/corrupted/);
  });
});

describe("describeGitHubError", () => {
  it("maps codes and unknown errors to plain copy", () => {
    expect(describeGitHubError(new ConflictError("a", "b")).title).toMatch(/changed/i);
    expect(describeGitHubError(new GitHubError("x", undefined, "network")).title).toMatch(/reach/i);
    expect(describeGitHubError(new GitHubError("x", 503)).code).toBe("server_error");
    const unknown = describeGitHubError(new Error("weird"));
    expect(unknown.message).toBe("weird");
    expect(unknown.nextStep).toBeTruthy();
  });
});

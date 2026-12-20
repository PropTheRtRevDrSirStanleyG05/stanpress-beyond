import { describe, expect, it, vi } from "vitest";
import {
  ConflictError, DEFAULT_GITHUB_CLIENT_ID, GitHubClient, buildDiff,
  buildPushPlan, filterRepos, GITHUB_OAUTH_SCOPE, gitBlobSha, hasPrivateRepoScope, resolveGithubClientId, sha1Hex,
} from "../github";
import type { RepoSummary } from "../types";

type Handler = (url: string, init?: RequestInit) => Response;
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function mockFetch(handler: Handler) {
  const calls: Array<{ url: string; method: string; body?: string }> = [];
  const fn = vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, method: init?.method ?? "GET", body: init?.body as string | undefined });
    return handler(url, init);
  });
  return { fn, calls };
}

describe("sha1 / git blob sha", () => {
  it("matches known SHA-1 vector", () => {
    expect(sha1Hex(new TextEncoder().encode("abc")))
      .toBe("a9993e364706816aba3e25717850c26c9cd0d89d");
  });
  it("matches git hash-object for 'hello\\n'", () => {
    expect(gitBlobSha("hello\n")).toBe("ce013625030ba8dba906f756967f9e9ca394464a");
  });
});

describe("buildDiff", () => {
  it("classifies added/modified/deleted/unchanged", () => {
    const diff = buildDiff(
      [
        { path: "a.html", content: "same" },
        { path: "b.html", content: "new" },
        { path: "c.html", content: "added" },
        { path: "d.html", deleted: true },
      ],
      [
        { path: "a.html", type: "blob", sha: gitBlobSha("same") },
        { path: "b.html", type: "blob", sha: gitBlobSha("old") },
        { path: "d.html", type: "blob", sha: gitBlobSha("gone") },
      ]);
    expect(diff.map((d) => [d.path, d.status])).toEqual([
      ["a.html", "unchanged"], ["b.html", "modified"],
      ["c.html", "added"], ["d.html", "deleted"],
    ]);
  });
});

describe("device flow", () => {
  it("requests a device code with the configured client_id", async () => {
    const { fn, calls } = mockFetch(() => json({
      device_code: "dc", user_code: "ABCD-1234",
      verification_uri: "https://github.com/login/device", expires_in: 900, interval: 5,
    }));
    const gh = new GitHubClient({ fetchFn: fn });
    const dc = await gh.requestDeviceCode("my-client-id");
    expect(dc.userCode).toBe("ABCD-1234");
    expect(calls[0]!.url).toBe("https://github.com/login/device/code");
    expect(calls[0]!.body).toContain("client_id=my-client-id");
    // Full repo scope so private site repos are visible/publishable.
    expect(GITHUB_OAUTH_SCOPE).toBe("repo");
    expect(calls[0]!.body).toContain("scope=repo");
  });
  it("ships the registered StanPress Beyond client ID as the overridable default", () => {
    expect(DEFAULT_GITHUB_CLIENT_ID).toBe("Ov23liNmhEnKEPlZhkzi");
    expect(resolveGithubClientId()).toBe(DEFAULT_GITHUB_CLIENT_ID);
    expect(resolveGithubClientId("")).toBe(DEFAULT_GITHUB_CLIENT_ID);
    expect(resolveGithubClientId("   ")).toBe(DEFAULT_GITHUB_CLIENT_ID);
    expect(resolveGithubClientId(" my-own-app ")).toBe("my-own-app");
  });
  it("refuses an explicitly empty client_id at the request layer", async () => {
    const gh = new GitHubClient({ fetchFn: mockFetch(() => json({})).fn });
    await expect(gh.requestDeviceCode("")).rejects.toThrow(/client_id/);
  });
  it("polls through pending + slow_down to authorized, backing off", async () => {
    const responses = [
      { error: "authorization_pending" },
      { error: "slow_down", interval: 10 },
      { access_token: "tok123", token_type: "bearer", scope: "repo" },
    ];
    let i = 0;
    const { fn, calls } = mockFetch(() => json(responses[i++]));
    const sleeps: number[] = [];
    const gh = new GitHubClient({ fetchFn: fn, sleep: async (ms) => { sleeps.push(ms); } });
    const token = await gh.pollDeviceToken("cid",
      { deviceCode: "dc", userCode: "X", verificationUri: "u", expiresIn: 900, interval: 5 });
    expect(token).toBe("tok123");
    expect(sleeps).toEqual([5000, 5000, 10000]); // slow_down raised interval
    expect(calls[0]!.url).toBe("https://github.com/login/oauth/access_token");
    expect(calls[0]!.body).toContain("grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Adevice_code");
  });
  it("surfaces expired_token and access_denied", async () => {
    for (const err of ["expired_token", "access_denied"]) {
      const gh = new GitHubClient({
        fetchFn: mockFetch(() => json({ error: err })).fn,
        sleep: async () => undefined,
      });
      await expect(gh.pollDeviceToken("cid",
        { deviceCode: "dc", userCode: "X", verificationUri: "u", expiresIn: 900, interval: 1 }))
        .rejects.toThrow(err === "expired_token" ? /expired/ : /denied/);
    }
  });
});

describe("PAT / repos", () => {
  it("validates PAT via /user and keeps token on success", async () => {
    const { fn, calls } = mockFetch(() => json({ id: 7, login: "stanley" }));
    const gh = new GitHubClient({ fetchFn: fn });
    const user = await gh.validatePat("ghp_secret");
    expect(user.login).toBe("stanley");
    expect(calls[0]!.url).toContain("/user");
  });
  it("paginates listRepos", async () => {
    const repo = (n: number) => ({
      id: n, name: `r${n}`, full_name: `o/r${n}`, owner: { login: "o" },
      private: false, default_branch: "main",
    });
    const { fn, calls } = mockFetch((url) =>
      json(url.includes("page=1") ? [repo(1), repo(2)] : [repo(3)]));
    const gh = new GitHubClient({ token: "t", fetchFn: fn });
    const repos = await gh.listRepos({ perPage: 2 });
    expect(repos.map((r) => r.name)).toEqual(["r1", "r2", "r3"]);
    expect(calls).toHaveLength(2);
  });
  it("lists private repos explicitly (visibility=all, all affiliations, deduped)", async () => {
    const repo = (n: string, priv: boolean) => ({
      id: n.length, name: n, full_name: `o/${n}`, owner: { login: "o" },
      private: priv, default_branch: "main",
    });
    const { fn, calls } = mockFetch((url) =>
      json(url.includes("page=1") ? [repo("stanbeyond", true), repo("pub", false)] : [repo("stanbeyond", true)]));
    const gh = new GitHubClient({ token: "t", fetchFn: fn });
    const repos = await gh.listRepos({ perPage: 2 });
    expect(repos.map((r) => [r.name, r.private])).toEqual([["stanbeyond", true], ["pub", false]]);
    expect(calls[0]!.url).toContain("visibility=all");
    expect(calls[0]!.url).toContain("affiliation=owner,collaborator,organization_member");
    expect(calls[0]!.url).not.toContain("type=");
  });
  it("getRepo validates a private repo; token scopes detect missing repo scope", async () => {
    const { fn } = mockFetch((url) => url.endsWith("/user")
      ? new Response(JSON.stringify({ id: 1, login: "o" }),
          { headers: { "x-oauth-scopes": "public_repo, read:user" } })
      : json({ id: 2, name: "stanbeyond", full_name: "o/stanbeyond",
          owner: { login: "o" }, private: true, default_branch: "main" }));
    const gh = new GitHubClient({ token: "t", fetchFn: fn });
    expect((await gh.getRepo("o", "stanbeyond")).private).toBe(true);
    const scopes = await gh.getTokenScopes();
    expect(scopes).toEqual(["public_repo", "read:user"]);
    expect(hasPrivateRepoScope(scopes)).toBe(false);
    expect(hasPrivateRepoScope(["repo"])).toBe(true);
    expect(hasPrivateRepoScope(null)).toBe(false);
  });
  it("filterRepos matches all terms case-insensitively", () => {
    const repos = [
      { fullName: "o/My-Site", description: "blog", language: "HTML" },
      { fullName: "o/other", description: "api", language: "Rust" },
    ] as RepoSummary[];
    expect(filterRepos(repos, "my html")).toHaveLength(1);
    expect(filterRepos(repos, "")).toHaveLength(2);
    expect(filterRepos(repos, "nope")).toHaveLength(0);
  });
  it("decodes base64 file content (UTF-8)", async () => {
    const b64 = Buffer.from("<h1>héllo</h1>", "utf8").toString("base64");
    const gh = new GitHubClient({
      token: "t",
      fetchFn: mockFetch(() => json({ content: b64, encoding: "base64", sha: "s", size: 14 })).fn,
    });
    const f = await gh.getFileContent("o", "r", "index.html", "main");
    expect(f.content).toBe("<h1>héllo</h1>");
    expect(f.sha).toBe("s");
  });
});

describe("atomicPush", () => {
  function pushMocks(headSha: string) {
    return mockFetch((url, init) => {
      const method = init?.method ?? "GET";
      if (url.includes("/git/ref/heads/")) return json({ object: { sha: headSha } });
      if (url.includes("/git/commits/") && method === "GET") return json({ tree: { sha: "basetree" } });
      if (url.endsWith("/git/blobs")) return json({ sha: "blobsha" });
      if (url.endsWith("/git/trees")) return json({ sha: "newtree" });
      if (url.endsWith("/git/commits")) return json({ sha: "newcommit" });
      if (url.includes("/git/refs/heads/")) return json({});
      throw new Error(`unexpected ${method} ${url}`);
    });
  }
  const plan = () => buildPushPlan({
    owner: "o", repo: "r", branch: "main", expectedHeadSha: "head1",
    message: "Edit via StanPress Beyond",
    files: [
      { path: "index.html", content: "<h1>New</h1>" },
      { path: "same.html", content: "same" },
      { path: "old.html", deleted: true },
    ],
    remoteTree: [
      { path: "index.html", type: "blob", sha: gitBlobSha("<h1>Old</h1>") },
      { path: "same.html", type: "blob", sha: gitBlobSha("same") },
      { path: "old.html", type: "blob", sha: gitBlobSha("old") },
    ],
  });

  it("runs blobs -> tree(base_tree) -> commit -> ref update, skipping unchanged", async () => {
    const { fn, calls } = pushMocks("head1");
    const gh = new GitHubClient({ token: "t", fetchFn: fn });
    const result = await gh.atomicPush(plan());
    expect(result.commitSha).toBe("newcommit");
    expect(result.blobsUploaded).toBe(1); // only index.html; same.html skipped
    const seq = calls.map((c) => `${c.method} ${c.url.replace("https://api.github.com/repos/o/r", "")}`);
    expect(seq).toEqual([
      "GET /git/ref/heads/main",
      "GET /git/commits/head1",
      "POST /git/blobs",
      "POST /git/trees",
      "POST /git/commits",
      "GET /git/ref/heads/main",
      "PATCH /git/refs/heads/main",
    ]);
    const treeBody = JSON.parse(calls[3]!.body as string) as {
      base_tree: string; tree: Array<{ path: string; sha: string | null }>;
    };
    expect(treeBody.base_tree).toBe("basetree");
    expect(treeBody.tree).toContainEqual(
      { path: "old.html", mode: "100644", type: "blob", sha: null });
    const commitBody = JSON.parse(calls[4]!.body as string) as { parents: string[]; tree: string };
    expect(commitBody.parents).toEqual(["head1"]);
    expect(commitBody.tree).toBe("newtree");
  });

  it("conflict guard: moved head throws ConflictError before any upload", async () => {
    const { fn, calls } = pushMocks("moved-head");
    const gh = new GitHubClient({ token: "t", fetchFn: fn });
    await expect(gh.atomicPush(plan())).rejects.toBeInstanceOf(ConflictError);
    expect(calls).toHaveLength(1); // only the head check
  });
});

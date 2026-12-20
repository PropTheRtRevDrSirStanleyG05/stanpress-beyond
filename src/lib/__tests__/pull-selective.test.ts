// Android pull-hang regression (v0.1.3): pulling the 10,821-file /
// 771 MB stanbeyond export downloaded the whole-repo zipball buffered
// through native HTTP with no timeout/progress — hour-long hang.
// Pull must be selective + batched + progress + cancel + resumable.
import { describe, expect, it } from "vitest";
import { GitHubClient, selectPullFiles, gitBlobSha } from "../github";
import type { TreeEntry } from "../types";

function stanbeyondTree(): TreeEntry[] {
  const out: TreeEntry[] = [];
  const add = (path: string, size: number) =>
    out.push({ path, type: "blob", sha: gitBlobSha(path), size });
  for (let i = 0; i < 412; i++) add(`public/page-${i}/index.html`, 170_000);
  for (let i = 0; i < 546; i++) add(`public/wp-content/uploads/img-${i}.jpg`, 615_000);
  for (let i = 0; i < 3098; i++) add(`public/wp-includes/js/mod-${i}.js`, 57_000);
  for (let i = 0; i < 2762; i++) add(`public/wp-content/plugins/p${i % 50}/style-${i}.css`, 12_000);
  for (let i = 0; i < 4000; i++) add(`public/wp-content/uploads/misc-${i}.png`, 20_000);
  add("public/wp-content/themes/blocksy/style.css", 2_000);
  add("public/wp-content/themes/blocksy/static/bundle/main.min.css", 116_000);
  add("public/wrangler.jsonc", 500);
  add("public/robots.txt", 200);
  return out;
}

describe("selective pull (no zipball)", () => {
  it("stanbeyond profile: pages+theme css+config only, ~71 MB not 771 MB", () => {
    const tree = stanbeyondTree();
    expect(tree.length).toBeGreaterThan(10_000);
    const sel = selectPullFiles(tree);
    const bytes = sel.reduce((a, t) => a + (t.size ?? 0), 0);
    expect(sel.filter((t) => t.path.endsWith(".html")).length).toBe(412);
    expect(sel.some((t) => t.path.endsWith("main.min.css"))).toBe(true);
    expect(sel.some((t) => t.path.endsWith("wrangler.jsonc"))).toBe(true);
    expect(sel.some((t) => /\.(jpg|png|js)$/.test(t.path))).toBe(false);
    expect(sel.some((t) => t.path.includes("wp-content/plugins/"))).toBe(false);
    expect(bytes).toBeLessThan(75_000_000);
  });

  it("small sites still pull all text", () => {
    const tree: TreeEntry[] = [
      { path: "index.html", type: "blob", sha: "a".repeat(40), size: 100 },
      { path: "app.js", type: "blob", sha: "b".repeat(40), size: 100 },
      { path: "logo.png", type: "blob", sha: "c".repeat(40), size: 100 },
    ];
    expect(selectPullFiles(tree).map((t) => t.path)).toEqual(["index.html", "app.js"]);
  });

  it("GraphQL batches with progress, cache resume, and cancel", async () => {
    let calls = 0;
    const fetchFn = async (_url: string, init?: RequestInit) => {
      calls++;
      const body = JSON.parse(String(init?.body)) as { query: string };
      const aliases = [...body.query.matchAll(/f(\d+):/g)].map((m) => m[1]);
      const repository: Record<string, unknown> = {};
      for (const a of aliases) repository[`f${a}`] = { text: `<html>${a}</html>`, isBinary: false };
      return new Response(JSON.stringify({ data: { repository } }),
        { status: 200, headers: { "content-type": "application/json" } });
    };
    const gh = new GitHubClient({ token: "t", fetchFn: fetchFn as never, sleep: async () => {} });
    const entries = Array.from({ length: 412 }, (_, i) => ({
      path: `public/page-${i}/index.html`, sha: gitBlobSha(`p${i}`), size: 170_000,
    }));
    const progress: number[] = [];
    const cache = new Map<string, string>();
    const files = await gh.getBlobTexts("o", "r", entries, {
      cache, onProgress: (p) => progress.push(p.filesDone),
    });
    expect(files.length).toBe(412);
    expect(calls).toBeLessThan(40); // batched, not 412 contents calls
    expect(progress[progress.length - 1]).toBe(412);
    // Resume: fully cached → zero network.
    calls = 0;
    const again = await gh.getBlobTexts("o", "r", entries, { cache });
    expect(again.length).toBe(412);
    expect(calls).toBe(0);
    // Cancel: aborted signal rejects, never hangs.
    const controller = new AbortController();
    controller.abort();
    await expect(gh.getBlobTexts("o", "r", entries.slice(0, 5),
      { signal: controller.signal, cache: new Map() })).rejects.toThrow(/cancel/i);
  });
});

import { PullTaskManager } from "../pullTask";
describe("pull task manager persistence/resume", () => {
  it("persists progress, interrupted on relaunch, resumes, cancels", async () => {
    const mem = new Map<string, unknown>();
    const store = { backend: "memory",
      async get<T>(k: string) { return mem.get(k) as T; },
      async set<T>(k: string, v: T) { mem.set(k, v); },
      async delete(k: string) { mem.delete(k); } };
    const meta = { siteId: "s1", owner: "o", repo: "stanbeyond", branch: "main" };
    // Simulate app killed mid-pull: record left "running" in store.
    await store.set("pull-task:current", { ...meta, status: "running",
      progress: { stage: "files", filesDone: 100, filesTotal: 412, bytesDone: 17_000_000, bytesTotal: 70_000_000 },
      startedAt: "2026-12-20T00:00:00Z", updatedAt: "2026-12-20T00:01:00Z" });
    const mgr = new PullTaskManager<string>(store);
    const loaded = await mgr.loadPersisted();
    expect(loaded?.status).toBe("interrupted");
    expect(loaded?.progress?.filesDone).toBe(100);
    const seen: string[] = [];
    mgr.subscribe((r) => { if (r) seen.push(r.status); });
    const out = await mgr.resume(async (_signal, onProgress) => {
      onProgress({ stage: "files", filesDone: 412, filesTotal: 412, bytesDone: 70_000_000, bytesTotal: 70_000_000 });
      return "pulled";
    });
    expect(out).toBe("pulled");
    expect(mgr.record?.status).toBe("done");
    expect(seen).toContain("running");
    // Cancel path.
    const mgr2 = new PullTaskManager<string>(store);
    const p = mgr2.start(meta, (signal) => new Promise<string>((_res, rej) =>
      signal.addEventListener("abort", () => rej(new Error("aborted")), { once: true })));
    mgr2.cancel();
    await expect(p).rejects.toThrow(/cancel|aborted/i);
    expect(mgr2.record?.status).toBe("cancelled");
  });
});

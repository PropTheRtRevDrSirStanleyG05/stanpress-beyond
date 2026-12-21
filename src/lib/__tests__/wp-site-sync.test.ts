// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  buildImportPhp, buildPageImportBatch, buildPageImports, importCheckpointKey,
  ImportCancelledError, mapExportsToDraft, orderedPageFiles, parseImportCheckpoint,
  runChunkedImport, runSiteImport, type ImportCheckpoint, type ImportProgress,
} from "../wpSiteSync";

const files = [
  { path: "public/about/index.html", content: "<!DOCTYPE html><html><head><title>About</title></head><body class=\"page\"><h1>About</h1><p>Old</p></body></html>" },
  { path: "public/index.html", content: "<!DOCTYPE html><html><head><title>Home</title><meta property=\"og:title\" content=\"Home\"></head><body class=\"home\"><h1>Home</h1></body></html>" },
  { path: "public/style.css", content: "body{}" },
  { path: "public/img.png", content: "", base64: "AA==" },
];

describe("whole-site WP sync", () => {
  it("imports every HTML page, homepage first, no assets", () => {
    const pages = buildPageImports(files);
    expect(pages.map((p) => p.path)).toEqual(["public/index.html", "public/about/index.html"]);
    expect(pages[0]!.blocks).toContain("wp:heading");
  });
  it("excludes wp-includes/wp-json placeholders from pages (412 files -> real pages)", () => {
    const many = [
      { path: "public/index.html", content: "<html><head><title>H</title></head><body>x</body></html>" },
      ...Array.from({ length: 161 }, (_, i) => ({ path: `public/wp-includes/js/x${i}/index.html`, content: "" })),
      ...Array.from({ length: 46 }, (_, i) => ({ path: `public/wp-json/wp/v2/r${i}/index.html`, content: "" })),
    ];
    expect(orderedPageFiles(many).map((f) => f.path)).toEqual(["public/index.html"]);
  });
  it("import PHP upserts by _stanpress_path and prunes stale", () => {
    const php = buildImportPhp(buildPageImports(files), "Site");
    expect(php).toContain("_stanpress_path");
    expect(php).toContain("wp_delete_post");
    expect(php).not.toContain("public/index.html"); // payload is base64
  });
  it("unedited WP pages produce no draft change; edited preserve shell", () => {
    const pages = buildPageImports(files);
    const unedited = pages.map((p) => ({ ...p, baseline: p.blocks }));
    expect(mapExportsToDraft(unedited, files)).toEqual({});
    const edited = unedited.map((p) => p.path.includes("about")
      ? { ...p, blocks: p.blocks.replace("Old", "New") } : p);
    const changes = mapExportsToDraft(edited, files);
    expect(Object.keys(changes)).toEqual(["public/about/index.html"]);
    expect(changes["public/about/index.html"]).toContain("New");
    expect(changes["public/about/index.html"]).toContain('class="page"');
  });
  it("exports title-only WordPress edits", () => {
    const [page] = buildPageImports(files);
    const unchangedBlocks = { ...page!, baseline: page!.blocks, title: "Updated Home" };
    const changes = mapExportsToDraft([unchangedBlocks], files);
    expect(Object.keys(changes)).toEqual(["public/index.html"]);
    expect(changes["public/index.html"]).toContain("<title>Updated Home</title>");
    expect(changes["public/index.html"]).toContain('<meta property="og:title" content="Home">');
  });
  it("chunked import: simulated 412 pages, homepage first, 17 batches + finalize", async () => {
    const many = [
      ...Array.from({ length: 411 }, (_, i) => ({
        path: `public/2025/post-${i}/index.html`,
        content: `<html><head><title>P${i}</title></head><body><p>Post ${i}</p></body></html>`,
      })),
      { path: "public/index.html", content: "<html><head><title>Home</title></head><body><h1>Home</h1></body></html>" },
    ];
    const pageFiles = orderedPageFiles(many);
    expect(pageFiles[0]!.path).toBe("public/index.html");
    const phpCalls: string[] = [];
    const progress: ImportProgress[] = [];
    const checkpoints: Array<ImportCheckpoint | null> = [];
    const result = await runChunkedImport({
      totalPages: pageFiles.length,
      allPaths: pageFiles.map((f) => f.path),
      siteName: "Site",
      getBatch: (b) => buildPageImportBatch(pageFiles.slice(b * 25, (b + 1) * 25)),
      runPhp: async (php) => {
        phpCalls.push(php);
        // Decode payload to prove batch sizes + homepage in batch 1.
        const payload = JSON.parse(Buffer.from(
          /base64_decode\('([^']+)'\)/.exec(php)![1]!, "base64").toString());
        if (payload.paths) return JSON.stringify({ total: payload.paths.length, home: 1 });
        expect(payload.pages.length).toBeLessThanOrEqual(25);
        if (phpCalls.length === 1) expect(payload.pages[0].path).toBe("public/index.html");
        return JSON.stringify({ imported: payload.pages.length, failed: [] });
      },
      onProgress: (p) => progress.push(p),
      onCheckpoint: (c) => checkpoints.push(c),
      checkpointKey: "k",
      sleep: async () => {},
    });
    expect(result).toEqual({ imported: 412, batches: 17 });
    expect(phpCalls.length).toBe(18); // 17 batches + finalize, never one giant call
    expect(progress.at(-1)).toMatchObject({ phase: "done", donePages: 412, totalPages: 412 });
    expect(checkpoints.at(-1)).toBeNull(); // cleared on completion
    expect(checkpoints.filter(Boolean).length).toBe(17);
  });

  it("chunked import retries a failed batch, then cancel + resume skips done batches", async () => {
    const pageFiles = orderedPageFiles(Array.from({ length: 60 }, (_, i) => ({
      path: `public/p${i}/index.html`, content: `<html><body><p>${i}</p></body></html>`,
    })));
    const base = {
      totalPages: 60, allPaths: pageFiles.map((f) => f.path), siteName: "S",
      getBatch: (b: number) => buildPageImportBatch(pageFiles.slice(b * 25, (b + 1) * 25)),
      sleep: async () => {},
    };
    // Batch 2 fails once (transport), succeeds on retry.
    let calls = 0;
    const retried = await runChunkedImport({
      ...base,
      runPhp: async (php) => {
        calls++;
        if (calls === 2) throw new Error("WebView hiccup");
        const payload = JSON.parse(Buffer.from(
          /base64_decode\('([^']+)'\)/.exec(php)![1]!, "base64").toString());
        return payload.paths
          ? JSON.stringify({ total: 60, home: 1 })
          : JSON.stringify({ imported: payload.pages.length, failed: [] });
      },
    });
    expect(retried.imported).toBe(60);
    expect(calls).toBe(5); // 3 batches + 1 retry + finalize

    // Cancel after batch 1, checkpoint saved; resume runs batches 2-3 only.
    const abort = new AbortController();
    let saved: ImportCheckpoint | null = null;
    await expect(runChunkedImport({
      ...base, signal: abort.signal, checkpointKey: "k2",
      onCheckpoint: (c) => { saved = c; if (c?.nextBatch === 1) abort.abort(); },
      runPhp: async (php) => {
        const payload = JSON.parse(Buffer.from(
          /base64_decode\('([^']+)'\)/.exec(php)![1]!, "base64").toString());
        return JSON.stringify({ imported: payload.pages.length, failed: [] });
      },
    })).rejects.toBeInstanceOf(ImportCancelledError);
    expect(saved).toMatchObject({ nextBatch: 1, imported: 25, batches: 3 });

    const resumedBatches: number[] = [];
    const resumed = await runChunkedImport({
      ...base, startBatch: saved!.nextBatch, alreadyImported: saved!.imported,
      getBatch: (b) => { resumedBatches.push(b); return base.getBatch(b); },
      runPhp: async (php) => {
        const payload = JSON.parse(Buffer.from(
          /base64_decode\('([^']+)'\)/.exec(php)![1]!, "base64").toString());
        return payload.paths
          ? JSON.stringify({ total: 60, home: 1 })
          : JSON.stringify({ imported: payload.pages.length, failed: [] });
      },
    });
    expect(resumedBatches).toEqual([1, 2]);
    expect(resumed.imported).toBe(60);
  });

  it("checkpoint only resumes for the same site version + page set", () => {
    const key = importCheckpointKey("site:abc", ["public/index.html", "public/a/index.html"]);
    const raw = JSON.stringify({ key, nextBatch: 1, batches: 2, totalPages: 30, imported: 25 });
    expect(parseImportCheckpoint(raw, key)?.nextBatch).toBe(1);
    expect(parseImportCheckpoint(raw, importCheckpointKey("site:def", ["public/index.html"]))).toBeNull();
    expect(parseImportCheckpoint("garbage", key)).toBeNull();
    expect(parseImportCheckpoint(null, key)).toBeNull();
  });

  it("single payload primary; failure/timeout/oversize silently fall back to chunked (412 pages, no dupes)", async () => {
    const many = [
      ...Array.from({ length: 411 }, (_, i) => ({
        path: `public/2025/post-${i}/index.html`,
        content: `<html><head><title>P${i}</title></head><body><p>Post ${i}</p></body></html>`,
      })),
      { path: "public/index.html", content: "<html><head><title>Home</title></head><body><h1>Home</h1></body></html>" },
    ];
    const pageFiles = orderedPageFiles(many);
    const decode = (php: string) => JSON.parse(Buffer.from(
      /base64_decode\('([^']+)'\)/.exec(php)![1]!, "base64").toString());
    const base = {
      totalPages: 412, allPaths: pageFiles.map((f) => f.path), siteName: "Site",
      getAllPages: () => buildPageImports(many),
      getBatch: (b: number) => buildPageImportBatch(pageFiles.slice(b * 25, (b + 1) * 25)),
      sleep: async () => {},
    };
    // Primary succeeds: exactly one call, zero progress events.
    let calls = 0; const progress: ImportProgress[] = [];
    const single = await runSiteImport({ ...base,
      onProgress: (p) => progress.push(p),
      runPhp: async (php) => { calls++; expect(decode(php).pages.length).toBe(412);
        expect(decode(php).pages[0].path).toBe("public/index.html");
        return JSON.stringify({ imported: 412, home: 1 }); } });
    expect(single).toEqual({ imported: 412, batches: 1, mode: "single" });
    expect(calls).toBe(1); expect(progress).toEqual([]);

    // Primary fails -> chunked fallback: 17 batches + finalize, every
    // path upserted exactly once in fallback, homepage first, progress on.
    const seen: string[] = []; progress.length = 0; let first = true;
    const fb = await runSiteImport({ ...base,
      onProgress: (p) => progress.push(p),
      runPhp: async (php) => {
        if (first) { first = false; throw new Error("payload died"); }
        const payload = decode(php);
        if (payload.paths) return JSON.stringify({ total: 412, home: 1 });
        seen.push(...payload.pages.map((x: { path: string }) => x.path));
        return JSON.stringify({ imported: payload.pages.length, failed: [] });
      } });
    expect(fb).toEqual({ imported: 412, batches: 17, mode: "chunked-fallback" });
    expect(seen.length).toBe(412); expect(new Set(seen).size).toBe(412);
    expect(seen[0]).toBe("public/index.html");
    expect(progress.at(-1)).toMatchObject({ phase: "done", donePages: 412 });

    // Timeout -> fallback. Oversize -> fallback without a single call.
    const timed = await runSiteImport({ ...base, singleTimeoutMs: 5,
      runPhp: async (php) => {
        const payload = decode(php);
        if (payload.pages?.length === 412) return new Promise<string>(() => {});
        return payload.paths ? JSON.stringify({ total: 412, home: 1 })
          : JSON.stringify({ imported: payload.pages.length, failed: [] });
      } });
    expect(timed.mode).toBe("chunked-fallback"); expect(timed.imported).toBe(412);

    let singleCalls = 0;
    const over = await runSiteImport({ ...base, singleMaxBytes: 10,
      runPhp: async (php) => { const payload = decode(php);
        if (payload.pages?.length === 412) singleCalls++;
        return payload.paths ? JSON.stringify({ total: 412, home: 1 })
          : JSON.stringify({ imported: payload.pages.length, failed: [] }); } });
    expect(over.mode).toBe("chunked-fallback"); expect(singleCalls).toBe(0);
  });

  it("Editor tab has no host file selector or per-page tabs", () => {
    const editor = readFileSync(join(process.cwd(), "src/components/EditorScreen.tsx"), "utf8");
    for (const banned of ["Filter files", "page-list", "Visual editor", "Code (HTML)", "Blocks (advanced)", "onSelectPath", "Import into draft"])
      expect(editor).not.toContain(banned);
    expect(editor).toContain("Review &amp; publish");
    expect(editor).toContain("syncToDraft");
    expect(editor).toContain("Cancel import");
    expect(editor).toContain("Resume import");
    expect(editor).toContain("queue-progress");
  });
});

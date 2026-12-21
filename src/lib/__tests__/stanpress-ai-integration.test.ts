// Integration: lazy modules in export, static-host compliance
// (GitHub Pages + Cloudflare Pages free tiers), subpath-safe paths.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
import {
  augmentExportWithAi,
  stanpressAiModuleBytes,
  STATIC_HOST_FILE_LIMIT,
} from "../stanpressAi";
import type { LocalSiteFile } from "../localSite";

const site: LocalSiteFile[] = [
  { path: "index.html", content: "<html><body><h1>Home</h1><p>Stanley builds static sites.</p></body></html>" },
  { path: "blog/post.html", content: "<html><body><p>Nested page about chimera layers.</p></body></html>" },
];

describe("static-host export compliance", () => {
  const out = augmentExportWithAi(site, { enabled: true, siteName: "Test" });
  const paths = out.map((f) => f.path);

  it("ships core + all lazy modules + knowledge + chat page + .nojekyll", () => {
    for (const p of [
      "stanpress-ai/stanpress-ai.js",
      "stanpress-ai/stanpress-ai-reason.js",
      "stanpress-ai/stanpress-ai-kb.js",
      "stanpress-ai/stanpress-ai-fluency.js",
      "stanpress-ai/stanpress-ai-symbolic.js",
      "stanpress-ai/stanpress-ai-ml.js",
      "stanpress-ai/knowledge.json",
      "ai-chat.html",
      ".nojekyll",
    ]) expect(paths).toContain(p);
  });

  it("every AI asset is under the Cloudflare Pages 25 MiB per-file limit", () => {
    for (const [name, bytes] of Object.entries(stanpressAiModuleBytes())) {
      expect(bytes, name).toBeLessThan(STATIC_HOST_FILE_LIMIT);
      expect(bytes, name).toBeGreaterThan(0);
    }
  });

  it("no server code, no absolute paths, case-sensitive lowercase asset paths", () => {
    for (const p of paths.filter((x) => x.startsWith("stanpress-ai/"))) {
      // Identity files keep their canonical uppercase names (SOUL.md…).
      expect(p).toMatch(/^stanpress-ai\/([a-z0-9.-]+|SOUL\.md|MEMORY\.md|PERSONALITY\.md)$/);
      expect(p).not.toMatch(/\.(php|py|rb|pl|cgi)$/);
    }
  });

  it("widget script src is relative at root and nested depths (project-pages subpath safe)", () => {
    const home = out.find((f) => f.path === "index.html")!.content!;
    const nested = out.find((f) => f.path === "blog/post.html")!.content!;
    expect(home).toContain('src="stanpress-ai/stanpress-ai.js"');
    expect(nested).toContain('src="../stanpress-ai/stanpress-ai.js"');
    expect(home).not.toContain('src="/stanpress-ai');
  });

  it("disabled = zero footprint incl. no .nojekyll added", () => {
    expect(augmentExportWithAi(site, { enabled: false })).toEqual(site);
  });
});

describe("core routing with lazy modules loaded", () => {
  const assets = join(__dirname, "../../../wordpress/plugins/stanpress-ai/assets");
  const sandbox: Record<string, unknown> = { console, TextEncoder, TextDecoder };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  for (const f of ["stanpress-ai.js", "stanpress-ai-kb.js", "stanpress-ai-fluency.js", "stanpress-ai-symbolic.js"]) {
    vm.runInContext(readFileSync(join(assets, f), "utf8"), sandbox);
  }
  const api = (sandbox as any).StanPressAI;
  const kb = new api.KnowledgeBase({
    version: 1,
    chunks: [{ url: "index.html", title: "Home", source: "site", text: "Stanley builds static websites with StanPress Beyond." }],
  });

  it("KB fact answer routes through core answer()", () => {
    const r = kb.answer("What is the capital of France?");
    expect(r.answered).toBe(true);
    expect(r.text.toLowerCase()).toContain("paris");
  });

  it("symbolic payload routes through core answer()", () => {
    const r = kb.answer("sat: (a or b) and (not a)");
    expect(r.answered).toBe(true);
  });

  it("exposes bounded natural-route inspection through the core API", async () => {
    const report = await api.inspectNaturalRouteAsync("could you check the spelling of teh recieve?");
    expect(report.outcome).toBe("routed");
    expect(report.selected.canonical).toBe("spellcheck: teh recieve?");
    expect(report.candidates[0].reason).toBe("spelling imperative + payload");
    expect(report.minimumConfidence).toBe(0.8);
    expect(JSON.stringify(report.candidates)).not.toContain("teh recieve");

    const ambiguous = await api.inspectNaturalRouteAsync("fix the spelling and grammar of teh cat");
    expect(ambiguous.outcome).toBe("ambiguous");
    expect(ambiguous.declineReason).toBe("competing-intents-within-margin");
  });

  it("site retrieval still answers with citations", () => {
    const r = kb.answer("What does Stanley build?");
    expect(r.answered).toBe(true);
    expect(r.citations.length).toBeGreaterThan(0);
  });
});

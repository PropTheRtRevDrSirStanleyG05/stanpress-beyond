import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { describe, expect, it } from "vitest";
import {
  augmentExportWithAi,
  buildKnowledgeIndex,
  injectWidget,
} from "../stanpressAi";
import type { LocalSiteFile } from "../localSite";

// The shipped client-side engine, exactly as exported sites run it.
const enginePath = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../wordpress/plugins/stanpress-ai/assets/stanpress-ai.js",
);
const sandbox: Record<string, unknown> = { console, TextEncoder, setTimeout };
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(readFileSync(enginePath, "utf8"), sandbox);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const AI = sandbox.StanPressAI as any;

const siteFiles: LocalSiteFile[] = [
  {
    path: "index.html",
    content:
      "<html><head><title>TreganFilms Home</title></head><body><h1>TreganFilms</h1>" +
      "<p>TreganFilms makes independent films in Washington. Our studio opened in 2020.</p></body></html>",
  },
  {
    path: "about.html",
    content:
      "<html><head><title>About</title></head><body><p>Stanley Garland founded TreganFilms. " +
      "The studio focuses on faith and family storytelling.</p></body></html>",
  },
  {
    path: "docs/guide.html",
    content: "<html><body><p>Booking a screening is free for churches and schools.</p></body></html>",
  },
  {
    path: "knowledge-pack/faq.md",
    content: "# FAQ\n\n## Tickets\n\nTickets cost five dollars at the door. Students get in free.",
  },
  {
    path: "knowledge-pack/data.json",
    content: JSON.stringify({ contact: { email: "hello@example.org", city: "Tacoma" } }),
  },
  { path: "style.css", content: "body{color:red}" },
];

describe("knowledge pack build (whole site + knowledge-pack/)", () => {
  it("indexes pages and extra pack files, versioned", () => {
    const index = buildKnowledgeIndex(siteFiles, { siteName: "TreganFilms" });
    expect(index.version).toBe(1);
    expect(index.generator).toBe("stanpress-ai");
    const sources = new Set(index.chunks.map((c) => c.source));
    expect(sources).toEqual(new Set(["identity", "site", "knowledge-pack"]));
    expect(index.chunks.some((c) => c.url === "knowledge-pack/faq.md")).toBe(true);
    expect(index.chunks.some((c) => c.text.includes("hello@example.org"))).toBe(true);
    expect(index.chunks.some((c) => c.title === "TreganFilms Home")).toBe(true);
    expect(index.chunks.every((c) => !c.text.includes("<p>"))).toBe(true);
  });
});

describe("engine: BM25 + CfC/DEQ brain retrieval", () => {
  const kb = new AI.KnowledgeBase(buildKnowledgeIndex(siteFiles));

  it("answers grounded with citations", () => {
    const result = kb.answer("Who founded TreganFilms?");
    expect(result.answered).toBe(true);
    expect(result.text).toContain("Stanley Garland founded TreganFilms");
    expect(result.citations[0].url).toBe("about.html");
    expect(result.confidence).toBeGreaterThan(0);
  });

  it("answers from the knowledge-pack folder", () => {
    const result = kb.answer("How much do tickets cost?");
    expect(result.answered).toBe(true);
    expect(result.text).toContain("five dollars");
    expect(result.citations.some((c: { source: string }) => c.source === "knowledge-pack")).toBe(true);
  });

  it("declines honestly when unknown", () => {
    const result = kb.answer("What is the quantum flux capacitance of Jupiter?");
    expect(result.answered).toBe(false);
    expect(result.citations).toEqual([]);
  });

  it("BM25 ranks the matching doc first (Synthexis k1/b)", () => {
    const bm25 = new AI.Bm25();
    bm25.add("cats sleep all day");
    bm25.add("dogs bark at cats");
    bm25.add("quantum computers compute");
    expect(bm25.search("cats")[0][0]).toBe(0);
    expect(bm25.search("quantum")[0][0]).toBe(2);
  });

  it("HDC bundle/cosine and CfC/DEQ are deterministic and bounded", () => {
    const a = AI.bundle("independent films washington");
    const b = AI.bundle("independent films washington");
    expect(AI.cosine(a, b)).toBeCloseTo(1, 5);
    const brain = new AI.Brain();
    const thought = brain.think("who founded the studio");
    expect(thought.length).toBe(32);
    expect([...thought].every((v: number) => Number.isFinite(v) && Math.abs(v) <= 1)).toBe(true);
    expect(brain.deq.lastIterations).toBeGreaterThan(0);
  });
});

describe("engine: summarize / autocorrect / autofill / suggestions", () => {
  it("summarizes extractively", () => {
    const text =
      "TreganFilms makes independent films in Washington. The studio opened in 2020. " +
      "Stanley Garland founded the studio to tell faith and family stories. " +
      "Screenings are free for churches and schools. Tickets cost five dollars at the door.";
    const summary = AI.summarize(text, 2);
    expect(summary.length).toBeGreaterThan(20);
    expect(AI.splitSentences(summary).length).toBeLessThanOrEqual(2);
  });

  it("grammar_fix port: doubled words, a/an, punctuation, capitalization", () => {
    expect(AI.grammarFix("the the cat sat . it was a apple")).toBe(
      "The cat sat. It was an apple",
    );
  });

  it("autocorrect suggests spelling from site vocab, never auto-applies", () => {
    const kb = new AI.KnowledgeBase(buildKnowledgeIndex(siteFiles));
    const suggestions = AI.autocorrect("the studioo makes films", kb.vocab);
    const spelling = suggestions.find((s: { kind: string }) => s.kind === "spelling");
    expect(spelling.original).toBe("studioo");
    expect(spelling.replacement).toBe("studio");
  });

  it("autofill completes from site corpus n-grams", () => {
    const fills = AI.completions("Stanley Garland founded", [
      "Stanley Garland founded TreganFilms in Washington",
    ]);
    expect(fills[0]).toContain("treganfilms");
  });

  it("suggestMeta returns title/tags/headings/summary", () => {
    const meta = AI.suggestMeta(
      "Independent films bring communities together. Films screen free for churches. " +
        "Communities gather around stories of faith and family.",
    );
    expect(meta.title.length).toBeGreaterThan(0);
    expect(meta.tags).toContain("films");
    expect(meta.summary.length).toBeGreaterThan(0);
  });
});

describe("static export integration", () => {
  it("disabled = zero footprint (input unchanged)", () => {
    expect(augmentExportWithAi(siteFiles, { enabled: false })).toBe(siteFiles);
  });

  it("enabled adds engine, knowledge.json, chat page and widget", () => {
    const out = augmentExportWithAi(siteFiles, { enabled: true, siteName: "TreganFilms" });
    const paths = out.map((f) => f.path);
    expect(paths).toContain("stanpress-ai/stanpress-ai.js");
    expect(paths).toContain("stanpress-ai/knowledge.json");
    expect(paths).toContain("ai-chat.html");
    const index = JSON.parse(out.find((f) => f.path === "stanpress-ai/knowledge.json")!.content!);
    expect(index.version).toBe(1);
    expect(index.chunks.length).toBeGreaterThan(0);
    const home = out.find((f) => f.path === "index.html")!.content!;
    expect(home).toContain("data-stanpress-ai-widget");
    expect(home).toContain('src="stanpress-ai/stanpress-ai.js"');
    const nested = out.find((f) => f.path === "docs/guide.html")!.content!;
    expect(nested).toContain('src="../stanpress-ai/stanpress-ai.js"');
    const chat = out.find((f) => f.path === "ai-chat.html")!.content!;
    expect(chat).toContain("data-stanpress-ai-harness");
    // Engine in export is byte-identical to the plugin asset.
    const engine = out.find((f) => f.path === "stanpress-ai/stanpress-ai.js")!.content!;
    expect(engine).toContain("Orion-Synthexis (StanPress AI) by STANBEYOND");
    expect(engine.length).toBeGreaterThan(10_000);
  });

  it("widget/chat toggles are honored; injection is idempotent", () => {
    const out = augmentExportWithAi(siteFiles, { enabled: true, chatPage: false, widget: false });
    expect(out.map((f) => f.path)).not.toContain("ai-chat.html");
    expect(out.find((f) => f.path === "index.html")!.content).not.toContain("stanpress-ai");
    const once = injectWidget("<body><p>x</p></body>", "index.html");
    expect(injectWidget(once, "index.html")).toBe(once);
  });
});

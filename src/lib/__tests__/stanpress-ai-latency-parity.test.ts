// @ts-nocheck — indexes into untyped JS module results
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

// Latency + interconnection parity round (2026-12-26), StanPress side
// of the KeimKern corpus-load fix: Bm25 inverted index (was O(N^2)
// build + linear-scan search), batch MC bonuses (question retrieval
// once, identical values), CorpusIndex batch + binary-search
// postings, and finalize stage parity with KeimKern pseudo_brain.rs
// (citation stage, diverse calculator candidate in voting,
// reasoning-checkpoint penalty, router-after-evidence).
const assetsDir = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../wordpress/plugins/stanpress-ai/assets",
);
function load(files: string[]): any {
  const sandbox: Record<string, unknown> = {
    console, TextEncoder, TextDecoder, setTimeout, clearTimeout,
    performance, WebAssembly, atob, Buffer, Blob, Response, URL,
    STANPRESS_AI_CONFIG: {},
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  for (const f of files) {
    vm.runInContext(readFileSync(join(assetsDir, f), "utf8"), sandbox);
  }
  return sandbox;
}

describe("latency: Bm25 inverted index is exact", () => {
  it("matches a brute-force linear-scan BM25 including ties", () => {
    const S = load(["stanpress-ai.js"]);
    const docs = [
      "the red planet mars has iron oxide dust",
      "venus is the hottest planet with thick clouds",
      "mars mars mars repeated term document here",
      "the red planet mars has iron oxide dust",
      "oceans cover most of the earth surface area",
      "planet planet planet",
    ];
    const bm = new S.StanPressAI.Bm25();
    docs.forEach((d) => bm.add(d));
    // Brute force: the pre-fix algorithm.
    const words = (t: string) =>
      t.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    const brute = (q: string) => {
      const k1 = 1.5, b = 0.75, n = docs.length;
      const tfs = docs.map((d) => {
        const tf: Record<string, number> = {};
        words(d).forEach((w) => { tf[w] = (tf[w] || 0) + 1; });
        return tf;
      });
      const avg = tfs.reduce(
        (s, tf) => s + Object.values(tf).reduce((a, c) => a + c, 0), 0) / n;
      const scores: Array<[number, number]> = [];
      tfs.forEach((tf, i) => {
        const len = Object.values(tf).reduce((a, c) => a + c, 0);
        let score = 0;
        words(q).forEach((w) => {
          const f = tf[w] || 0;
          if (!f) return;
          const df = tfs.filter((m) => m[w]).length;
          const idf = Math.log((n - df + 0.5) / (df + 0.5) + 1.0);
          score += idf * f * (k1 + 1) /
            (f + k1 * (1 - b + b * len / Math.max(1, avg)));
        });
        if (score > 0) scores.push([i, score]);
      });
      return scores.sort((a, c) => c[1] - a[1]);
    };
    for (const q of ["red planet", "mars planet mars", "hottest clouds",
      "nonexistentterm", "the"]) {
      expect(bm.search(q)).toEqual(brute(q));
    }
  });

  it("index build is linear-time in practice (no O(N^2) total)", () => {
    const S = load(["stanpress-ai.js"]);
    const bm = new S.StanPressAI.Bm25();
    const t0 = performance.now();
    for (let i = 0; i < 4000; i++) {
      bm.add(`document ${i} about topic ${i % 50} with several ` +
        `content words alpha beta gamma delta epsilon zeta`);
    }
    const buildMs = performance.now() - t0;
    const t1 = performance.now();
    const hits = bm.search("alpha topic");
    const searchMs = performance.now() - t1;
    expect(hits.length).toBe(4000);
    // Generous bounds: the old O(N^2) add + linear search were
    // orders of magnitude slower at this size on this host class.
    expect(buildMs).toBeLessThan(5000);
    expect(searchMs).toBeLessThan(1000);
  });
});

describe("latency: batch MC bonuses identical to per-choice", () => {
  const docs = [
    { url: "a.html", title: "Mars",
      text: "Mars is the fourth planet from the Sun. It is often " +
        "called the Red Planet because iron oxide gives its " +
        "surface a reddish colour." },
    { url: "b.html", title: "Venus",
      text: "Venus is the second planet from the Sun and the " +
        "hottest planet because its thick atmosphere traps heat." },
    { url: "c.html", title: "France",
      text: "France is a country in Western Europe. Paris is " +
        "the capital city of France." },
  ];
  it("KnowledgeBase.mcBonuses == mcBonus per choice", () => {
    const S = load(["stanpress-ai.js"]);
    const kb = new S.StanPressAI.KnowledgeBase(
      S.StanPressAI.buildIndex(docs));
    const q = "Which planet is known as the Red Planet?";
    const choices = ["Mars", "Venus", "France", "Jupiter"];
    const batch = kb.mcBonuses(q, choices, { corpusOnly: true });
    const single = choices.map((c) =>
      kb.mcBonus(q, c, { corpusOnly: true }));
    expect(batch).toEqual(single);
    expect(batch[0]).toBeGreaterThan(batch[1]);
  });

  it("CorpusIndex.mcBonuses == mcBonus per choice", () => {
    const S = load(["stanpress-ai.js", "stanpress-ai-ml.js"]);
    const idx = S.StanPressAIML.CorpusIndex.fromDocuments(
      docs.map((d) => [d.title, d.text]));
    const q = "Which planet is known as the Red Planet?";
    const choices = ["Mars", "Venus", "France", "Jupiter"];
    expect(idx.mcBonuses(q, choices)).toEqual(
      choices.map((c) => idx.mcBonus(q, c)));
  });
});

describe("parity: finalize citation stage + router-after-evidence", () => {
  it("drops passage-unsupported sentences, keeps supported", () => {
    const S = load(["stanpress-ai.js", "stanpress-ai-ml.js",
      "stanpress-ai-additions.js"]);
    const brain = new S.StanPressAI.Brain({});
    const exec = S.StanPressAIML.createExecutive(brain);
    const query = "Passage: The Zorblax warranty lasts two years " +
      "for every registered owner in the country.\n" +
      "Question: How long is the warranty?";
    const draft = "The Zorblax warranty lasts two years for " +
      "registered owners. The warranty also includes free " +
      "interplanetary shipping to Mars colonies.";
    const out = exec.finalizeAnswer(query, draft, "retrieval", 0.9);
    expect(out.citation).toContain("citation-hybrid[");
    expect(out.text).toContain("two years");
    expect(out.text).not.toContain("interplanetary");
  });

  it("exact payload citation check hedges in metadata only, surface intact", () => {
    const S = load(["stanpress-ai.js", "stanpress-ai-ml.js"]);
    const brain = new S.StanPressAI.Brain({});
    const exec = S.StanPressAIML.createExecutive(brain);
    const query = "Passage: The Zorblax warranty lasts two years " +
      "for every registered owner in the country.\n" +
      "Question: What does it cover?";
    const out = exec.finalizeAnswer(query, "lifetime repairs",
      "retrieval", 0.9);
    // Regression (KeimKern run4): prefixing short-form answers
    // ("Based on the passage, neutral") broke one-word scorers.
    expect(out.text).toBe("lifetime repairs");
    expect(out.citation).toContain("hedged=true exact=true");
    const nli = "Premise: A man in a blue shirt is standing on a " +
      "ladder cleaning a window on a tall building downtown.\n" +
      "Hypothesis: The man is asleep in bed at home right now.\n" +
      "Answer with one word: entailment, neutral, or contradiction?";
    for (const label of ["neutral", "entailment", "contradiction",
      "yes", "no", "B. asleep", "42"]) {
      const o = exec.finalizeAnswer(nli, label, "nli", 0.75);
      expect(o.text).toBe(label);
      expect(o.citation).toContain("hedged=true exact=true");
    }
  });

  it("router final reflects evidence, not just provisional", () => {
    const S = load(["stanpress-ai.js", "stanpress-ai-ml.js",
      "stanpress-ai-plus.js"]);
    const brain = new S.StanPressAI.Brain({});
    const exec = S.StanPressAIML.createExecutive(brain);
    const out = exec.finalizeAnswer("What is 6 * 7?",
      "The answer is 42.", "calculator", 0.95);
    expect(out.evidenceVerified).toBe(true);
    expect(out.routerFinal.evidenceVerified).toBe(true);
    expect(out.routerFinal.abstain).toBe(false);
    expect(out.routerStatus).toContain("final[evidence-verified=true]");
  });
});

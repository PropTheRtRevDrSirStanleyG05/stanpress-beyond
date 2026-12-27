// @ts-nocheck — indexes into untyped JS module results
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

// Selection seam S1: MC parsed before kb-fact/fluency, calculator
// exact-match + kb-fact mapping + independent-path votes in
// solveMc, candidate scoring with the Brain.process decision
// latent + citation support, verifyCitations rerank of extractive
// sentences/citations, and code-verify repair/flag (not
// label-only).
const assetsDir = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../wordpress/plugins/stanpress-ai/assets",
);
function load(files: string[], config?: Record<string, unknown>): any {
  const sandbox: Record<string, unknown> = {
    console, TextEncoder, TextDecoder, setTimeout, clearTimeout,
    performance, WebAssembly, atob, Buffer,
    STANPRESS_AI_CONFIG: config ?? {},
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  for (const f of files) {
    vm.runInContext(readFileSync(join(assetsDir, f), "utf8"), sandbox);
  }
  return sandbox;
}
const CORE = ["stanpress-ai.js", "stanpress-ai-kb.js",
  "stanpress-ai-fluency.js"];
const docs = [
  { url: "a.html", title: "Zorblax",
    text: "The Zorblax warranty is 2 years. " +
      "The Zorblax price is 30 dollars. " +
      "Zorblax covers water damage for owners." },
  { url: "b.html", title: "Other",
    text: "The moon is made of green cheese according to folklore tales." },
];
function kbWith(files: string[], config?: Record<string, unknown>): any {
  const S = load(files, config);
  return new S.StanPressAI.KnowledgeBase(
    S.StanPressAI.buildIndex(docs));
}

describe("selection: MC before kb-fact/fluency, calc + kb paths", () => {
  it("numeric MC 17*24 picks (B) 408 via calculator exact match", () => {
    const kb = kbWith(CORE);
    const r = kb.answer(
      "What is 17*24? (A) 400 (B) 408 (C) 428 (D) 384");
    expect(r.answered).toBe(true);
    expect(r.text).toBe("Answer: (B) 408");
    expect(r.paths.calc).toBe("B");
    // Corpus path abstains on the numeric tie instead of voting
    // for the top-3 distinct letters (the old inert vote).
    expect(r.paths.corpus).toBeNull();
    expect(r.vote.answer).toBe("B");
    const b = r.scores.find((c: any) => c.letter === "B");
    const a = r.scores.find((c: any) => c.letter === "A");
    expect(b.calcExact).toBe(true);
    expect(a.calcBonus).toBeLessThan(0);
    expect(r.selection.winner).toBe("mc");
    expect(r.selection.latentUsed).toBe(true);
  });

  it("capital MC maps the kb-fact to its letter, not bare Paris", () => {
    const kb = kbWith(CORE);
    const r = kb.answer(
      "What is the capital of France? " +
      "(A) London (B) Paris (C) Rome (D) Berlin");
    expect(r.text).toBe("Answer: (B) Paris");
    expect(r.mechanism).not.toBe("kb-fact");
    expect(r.paths.kb).toBe("B");
    const b = r.scores.find((c: any) => c.letter === "B");
    expect(b.kbFactMatch).toBe(true);
    // Non-MC capital still answers from the kb-fact candidate.
    const plain = kb.answer("What is the capital of France?");
    expect(plain.answered).toBe(true);
    expect(plain.text.toLowerCase()).toContain("paris");
    expect(plain.selection.candidates.length).toBeGreaterThan(0);
  });

  it("calculator toggle flips the numeric MC selection", () => {
    const q = "What is 17*24? (A) 400 (B) 408 (C) 428 (D) 384";
    const off = kbWith(CORE, { calculatorGroundingEnabled: false });
    const on = kbWith(CORE, { calculatorGroundingEnabled: true });
    expect(off.answer(q).text).toBe("Answer: (A) 400");
    expect(on.answer(q).text).toBe("Answer: (B) 408");
  });

  it("seam scores extractive vs calculator with decision latent", () => {
    const kb = kbWith([...CORE, "stanpress-ai-additions.js"]);
    const math = kb.answer("what is 17 * 24?");
    expect(math.text).toContain("408");
    expect(math.selection.winner).toBe("calculator");
    const hit = kb.answer("What is the Zorblax warranty?");
    expect(hit.text).toContain("warranty is 2 years");
    expect(hit.selection.winner).toBe("extractive");
    expect(hit.selection.latentUsed).toBe(true);
    expect(hit.selection.citationVerifierUsed).toBe(true);
    const cand = hit.selection.candidates
      .find((c: any) => c.mechanism === "extractive");
    expect(cand.citationSupport).toBeGreaterThan(0.5);
    expect(typeof cand.latentCosine).toBe("number");
  });
});

describe("selection: one unified executive, tiers are generators", () => {
  it("exact generators and competitive candidates share selection", () => {
    const kb = kbWith(CORE);
    const identity = kb.answer("who are you?");
    expect(identity.mechanism).toBe("identity-soul");
    expect(identity.selection.winner).toBe("identity-soul");
    expect(identity.selection.candidates).toHaveLength(1);
    // Perception/calculator + Chimera/reasoning are stages of the
    // same decision that scored the candidates, not bolt-ons.
    expect(identity.selection.executive.perception)
      .toContain("calculator-grounding=");
    expect(identity.selection.executive.chimeraTopBranch)
      .toBeTruthy();
    expect(identity.selection.executive.reasoning).toBeTruthy();
    const mc = kb.answer(
      "What is 17*24? (A) 400 (B) 408 (C) 428 (D) 384");
    expect(mc.selection.executive.calculations).toBe(1);
    expect(mc.selection.winner).toBe("mc");
    expect(mc.selection.candidates.length).toBeGreaterThanOrEqual(1);
    // Chimera shared-memory stage: one Brain/Chimera accumulates
    // across identity -> MC -> extractive surfaces of the session.
    expect(identity.selection.executive.sharedMemoryStage)
      .toBe("chimera-titans");
    expect(mc.selection.executive.chimeraCalls)
      .toBeGreaterThan(identity.selection.executive.chimeraCalls);
    const extractive = kb.answer("What is the Zorblax warranty?");
    expect(extractive.selection.executive.chimeraCalls)
      .toBeGreaterThan(mc.selection.executive.chimeraCalls);
    // Disclosures intact through the unified executive.
    expect(identity.text).toContain("Educational AI Technology");
    expect(identity.text).toContain("never harvests");
  });
});

describe("selection: citation rerank when additions are loaded", () => {
  it("drops unsupported sentences and their citations", () => {
    const kb = kbWith([...CORE, "stanpress-ai-additions.js"]);
    const candidate = {
      mechanism: "extractive", baseScore: 0.5,
      sentences: [
        { text: "The Zorblax warranty is 2 years.", url: "a.html",
          title: "Zorblax", source: "site" },
        { text: "The moon is made of green cheese.", url: "b.html",
          title: "Other", source: "site" },
      ],
      sources: [
        { id: "a.html#0",
          text: "The Zorblax warranty is 2 years. " +
            "The Zorblax price is 30 dollars." },
        { id: "b.html#1", text: "Folklore tales mention the moon." },
      ],
      result: { answered: true,
        text: "The Zorblax warranty is 2 years. " +
          "The moon is made of green cheese.",
        citations: [
          { url: "a.html", title: "Zorblax", source: "site" },
          { url: "b.html", title: "Other", source: "site" },
        ],
        confidence: 0.8 },
    };
    const out = kb.rerankCandidateByCitations(candidate);
    expect(out.result.text).toBe("The Zorblax warranty is 2 years.");
    expect(out.result.citations.map((c: any) => c.url))
      .toEqual(["a.html"]);
    expect(out.result.citationVerification.droppedSentences).toBe(1);
    expect(out.result.citationVerification.droppedCitations).toBe(1);
    expect(out.citationSupport).toBeGreaterThan(0);
    expect(out.citationSupport).toBeLessThan(1);
  });

  it("extractive answer drops citations supporting no sentence", () => {
    const withAdditions = kbWith(
      [...CORE, "stanpress-ai-additions.js"]);
    const hit = withAdditions.answer("What is the Zorblax warranty?");
    expect(hit.citations.map((c: any) => c.url)).toEqual(["a.html"]);
    expect(hit.citationVerification).toBeTruthy();
    const without = kbWith(CORE);
    const plain = without.answer("What is the Zorblax warranty?");
    expect(plain.citations.length).toBeGreaterThan(1);
    expect(plain.citationVerification).toBeUndefined();
  });
});

describe("calculator stage: step claims anywhere in the draft", () => {
  it("corrects a wrong step claim not in the first sentence", () => {
    const S = load(["stanpress-ai.js"]);
    const G = S.StanPressAI.CalculatorGrounding;
    const r = G.groundAnswer("what is 17*6",
      "Blue. The total is 17 * 6 = 999 widgets.", true);
    expect(r.text).toBe("Blue. The total is 17 * 6 = 102 widgets.");
    expect(r.report.corrected).toEqual(
      [["17 * 6 = 999", "17 * 6 = 102"]]);
    const multi = G.groundAnswer("calc",
      "First 2+2=5. Then 3*3=10! Pi is 3.14 and 2 * 3 = 7.", true);
    expect(multi.text).toBe(
      "First 2+2=4. Then 3*3=9! Pi is 3.14 and 2 * 3 = 6.");
    const exact = G.groundAnswer("calc",
      "The value 1.5 * 2 = 3 exactly.", true);
    expect(exact.text).toBe("The value 1.5 * 2 = 3 exactly.");
    expect(exact.report.corrected).toEqual([]);
  });
});

describe("selection: code verify failure repairs or flags in text", () => {
  const CODE_FILES = ["stanpress-ai.js", "stanpress-ai-verify.js",
    "stanpress-ai-verify-langs.js", "stanpress-ai-skills.js"];
  const wrongAdd = () => ({ answered: true,
    text: "Here:\n```js\nfunction add(a, b) { return a - b; }\n```",
    citations: [], confidence: 0.8 });

  it("bounded repair replaces failed code with verified code", async () => {
    const S = load(CODE_FILES);
    const kb = new S.StanPressAI.KnowledgeBase(
      { version: 1, chunks: [] });
    kb.answer = wrongAdd;
    const r = await kb.answerAsync("write add", {
      codeVerify: { examples: [
        { args: [2, 3], expected: 5 },
        { args: [10, 1], expected: 11 },
      ] },
    });
    expect(r.codeRepair.attempted).toBe(true);
    expect(r.codeRepair.verified).toBe(true);
    expect(r.codeVerifyLabel).toBe("repaired-verified");
    expect(r.text).toContain("return a + b");
    expect(r.text).toContain("repaired version above passed");
  });

  it("failed unrepairable code drives re-selection of runner-up",
    async () => {
      const S = load(CODE_FILES);
      const kb = new S.StanPressAI.KnowledgeBase(
        { version: 1, chunks: [] });
      const decision = kb.brain.process("write add", true);
      const winner = kb.selectCandidates("write add", [
        { mechanism: "codegen", baseScore: 0.9, sources: [],
          result: { answered: true, mechanism: "codegen",
            text: "Here:\n```js\nfunction add(a, b) " +
              "{ return a - b; }\n```",
            citations: [], confidence: 0.8 } },
        { mechanism: "extractive", baseScore: 0.5, sources: [],
          result: { answered: true, mechanism: "extractive",
            text: "Use addition for the total.",
            citations: [], confidence: 0.6 } },
      ], decision);
      expect(winner.mechanism).toBe("codegen");
      kb.answer = () => winner;
      const r = await kb.answerAsync("write add", {
        codeVerify: { examples: [
          { args: [2, 3], expected: 999 },
          { args: [10, 1], expected: 888 },
        ] },
      });
      expect(r.codeRepair.attempted).toBe(true);
      expect(r.codeRepair.verified).toBe(false);
      expect(r.codeVerifyLabel).toBe("rejected-failed-reselected");
      expect(r.mechanism).toBe("extractive");
      expect(r.text).toContain("Use addition for the total.");
      expect(r.text).toContain("re-selected the runner-up");
      expect(r.text).not.toContain("```");
      expect(r.selection.winner).toBe("extractive");
      expect(r.selection.codeVerificationRejected.label)
        .toBe("failed");
    });

  it("no oracle: failure is flagged in the answer text", async () => {
    const S = load(CODE_FILES);
    const kb = new S.StanPressAI.KnowledgeBase(
      { version: 1, chunks: [] });
    kb.answer = wrongAdd;
    const r = await kb.answerAsync("write add", {});
    expect(r.codeVerifyLabel).toBe("unverified");
    expect(r.text).toContain("Code verification: unverified");
    expect(r.text).toContain("treat it as untested");
  });
});

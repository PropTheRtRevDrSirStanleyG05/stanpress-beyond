// @ts-nocheck — indexes into untyped JS module results
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

// Architecture interconnection audit (Stanley: math should have
// changed more from calculator presence; ordering mismatch
// suspected). Stage order now: MC/format parse + calculator
// perception (ledger/equation/LaTeX/primary trace) BEFORE
// generation; generators submit candidates and compete with
// the calculator candidate; MC paths (corpus / kb-fact /
// kb-table / calculator / reason / latent) vote independently;
// citation support is centered and unsupported citations drop;
// code answers are fenced, oracle examples come from the
// prompt, verifier findings feed repair, repairs re-verify.
const assetsDir = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../wordpress/plugins/stanpress-ai/assets",
);
function load(files: string[], config?: Record<string, unknown>): any {
  const sandbox: Record<string, unknown> = {
    console, TextEncoder, TextDecoder, setTimeout, clearTimeout,
    performance, WebAssembly, atob, Buffer, Blob, Response, URL,
    STANPRESS_AI_CONFIG: config ?? {},
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  for (const f of files) {
    vm.runInContext(readFileSync(join(assetsDir, f), "utf8"), sandbox);
  }
  return sandbox;
}
const FULL = ["stanpress-ai.js", "stanpress-ai-kb.js",
  "stanpress-ai-fluency.js", "stanpress-ai-reason.js",
  "stanpress-ai-symbolic.js", "stanpress-ai-extra.js",
  "stanpress-ai-additions.js", "stanpress-ai-skills.js",
  "stanpress-ai-verify.js", "stanpress-ai-verify-langs.js"];
const docs = [
  { url: "a.html", title: "Zorblax",
    text: "The Zorblax warranty is 2 years. " +
      "Paris is the capital city of France." },
  { url: "b.html", title: "Other",
    text: "The moon is made of green cheese according to folklore." },
];
function kbWith(files: string[]): any {
  const S = load(files);
  return { S, kb: new S.StanPressAI.KnowledgeBase(
    S.StanPressAI.buildIndex(docs)) };
}

describe("interconnection: word-problem ledger perception", () => {
  it("multi-step word problems compose the full ledger", () => {
    const { kb } = kbWith(FULL);
    const cases: Array<[string, string]> = [
      ["Janet has 3 bags with 12 marbles in each bag. " +
        "She gives away 5 marbles. How many marbles does " +
        "she have left?", "31"],
      ["A baker makes 4 trays of 15 rolls. He sells 38 " +
        "rolls, then bakes 10 more. How many rolls does " +
        "he have now?", "32"],
      ["Sara reads 20 pages every day for 6 days. Her " +
        "book has 200 pages. How many pages remain?", "80"],
      ["Tom has 48 apples packed equally into 6 boxes. " +
        "He sells 2 boxes. How many apples did he sell?",
        "16"],
      ["Maria has 50 stickers. She buys 12 more and " +
        "gives away 7. How many stickers does she have " +
        "now?", "55"],
    ];
    for (const [q, want] of cases) {
      const r = kb.answer(q);
      expect(r.answered, q).toBe(true);
      expect(r.text, q).toContain(want);
      // The ledger expression is shown, not a bare guess.
      expect(r.text, q).toContain("=");
    }
  });

  it("ledger abstains when a numeral is unaccounted for", () => {
    const { S } = kbWith(FULL);
    const G = S.StanPressAI.CalculatorGrounding;
    const traces = G.perceive(
      "Janet has 3 bags with 12 marbles in each bag and " +
      "9 ribbons. She gives away 5 marbles. How many " +
      "marbles does she have left?");
    expect(traces.some((t: any) => t.kind === "word-problem"))
      .toBe(false);
  });

  it("generator partial answer loses to the exact ledger", () => {
    const { kb } = kbWith(FULL);
    const r = kb.answer(
      "Janet has 3 bags with 12 marbles in each bag. " +
      "She gives away 5 marbles. How many marbles does " +
      "she have left?");
    expect(r.selection.winner).toBe("calculator");
    expect(r.selection.candidates.length)
      .toBeGreaterThanOrEqual(2);
  });
});

describe("interconnection: MC ordering and paths", () => {
  const battery: Array<[string, string]> = [
    ["What is 17*24? (A) 400 (B) 408 (C) 428 (D) 384", "B"],
    ["Janet has 3 bags with 12 marbles in each bag. She " +
      "gives away 5 marbles. How many marbles does she " +
      "have left? (A) 31 (B) 36 (C) 41 (D) 30", "A"],
    ["What is $\\frac{3}{4} + \\frac{1}{2}$? " +
      "(A) $\\frac{5}{4}$ (B) $\\frac{4}{6}$ (C) $1$ " +
      "(D) $\\frac{3}{8}$", "A"],
    ["What is 15% of 200? (A) 20 (B) 30 (C) 35 (D) 15", "B"],
    ["Which is largest? (A) 0.5 (B) 1/3 (C) 2/5 " +
      "(D) 0.45 (E) 3/4", "E"],
    ["What is 2 + 3 * 4? (A) 20 (B) 14 (C) 24 (D) 9", "B"],
    ["If x + 5 = 12, what is x? (A) 5 (B) 7 (C) 12 (D) 17",
      "B"],
    ["What is $17 \\times 24$? (A) 400 (B) 408 " +
      "(C) 428 (D) 384", "B"],
    ["What is 10 / 2? (A) 5/4 (B) 5 (C) 4 (D) 2", "B"],
    ["If 3 * 4 = 12, what is 12 + 5? (A) 12 (B) 17 " +
      "(C) 20 (D) 7", "B"],
    ["What is the capital of France? (A) London " +
      "(B) Paris (C) Rome (D) Berlin", "B"],
  ];

  it("MC battery: letters kept, calculator path fires", () => {
    const { kb } = kbWith(FULL);
    let calcPath = 0;
    let correct = 0;
    for (const [q, want] of battery) {
      const r = kb.answer(q);
      if (r.text.startsWith(`Answer: (${want})`)) correct++;
      if (r.paths && r.paths.calc) calcPath++;
      expect(r.text, q).toMatch(/^Answer: \([A-F]\)/);
    }
    expect(correct).toBe(battery.length);
    // Calculator path fires on every numeric MC except the
    // capital question (kb path) — mechanism count, not vibes.
    expect(calcPath).toBe(battery.length - 1);
  });

  it("reason votes inside MC instead of preempting the letter", () => {
    const { kb } = kbWith(FULL);
    const r = kb.answer(battery[1][0]);
    expect(r.text).toBe("Answer: (A) 31");
    expect(r.paths.calc).toBe("A");
    // The reason head's partial 36 is a recorded vote for B,
    // outvoted by the exact ledger — diversity with receipts.
    expect(r.paths.reason).toBe("B");
  });

  it("negated stem penalizes the computed match", () => {
    const { kb } = kbWith(FULL);
    const r = kb.answer(
      "Which is NOT equal to 2 + 2? (A) 4 (B) 5 (C) 6 (D) 7");
    expect(r.text).not.toContain("(A)");
  });

  it("fraction choice asserts its value, not its components", () => {
    const { S } = kbWith(FULL);
    const G = S.StanPressAI.CalculatorGrounding;
    expect(G.choiceValues("5/4")).toEqual([1.25]);
    expect(G.choiceValues("$\\frac{5}{4}$")).toEqual([1.25]);
    expect(G.choiceValues("1 1/2")).toEqual([1.5]);
    expect(G.choiceValues("$1,250")).toEqual([1250]);
  });

  it("unsupported MC citations drop; supported ones stay", () => {
    const { kb } = kbWith(FULL);
    const math = kb.answer(battery[0][0]);
    expect(math.citations).toEqual([]);
    const capital = kb.answer(battery[10][0]);
    expect(capital.text).toBe("Answer: (B) Paris");
    expect(capital.citations.map((c: any) => c.url))
      .toEqual(["a.html"]);
  });

  it("identity chunks are not extractive evidence", () => {
    const { kb } = kbWith(FULL);
    const r = kb.answer(
      "A baker makes 4 trays of 15 rolls. He sells 38 " +
      "rolls, then bakes 10 more. How many rolls does he " +
      "have now?");
    expect(r.text).not.toContain("Have opinions");
    expect(r.citations.map((c: any) => c.url))
      .not.toContain("identity://PERSONALITY.md");
  });
});

describe("interconnection: code generation -> verify -> repair", () => {
  it("prompt examples are the repair oracle (no options)", async () => {
    const { S } = kbWith(FULL);
    const kb = new S.StanPressAI.KnowledgeBase(
      { version: 1, chunks: [] });
    kb.answer = () => ({ answered: true,
      text: "Here:\n```js\nfunction add(a, b) " +
        "{ return a - b; }\n```",
      citations: [], confidence: 0.8 });
    const r = await kb.answerAsync(
      "Write a JavaScript function add(a, b). " +
      "Examples: add(2, 3) = 5, add(10, 1) = 11.");
    expect(r.codeRepair.attempted).toBe(true);
    expect(r.codeRepair.verified).toBe(true);
    expect(r.codeVerifyLabel).toBe("repaired-verified");
    expect(r.text).toContain("return a + b");
  });

  it("unfenced template code is fenced and verified", async () => {
    const { kb } = kbWith(FULL);
    const r = await kb.answerAsync(
      "Write code to compute gcd in javascript");
    expect(r.text).toContain("```python");
    expect(r.codeVerifyLabel).toBe("static-verified");
  });

  it("code request is not a long-form essay request", async () => {
    const { kb } = kbWith(FULL);
    const r = await kb.answerAsync(
      "Write a JavaScript function add(a, b) that returns " +
      "the sum. Examples: add(2, 3) = 5.");
    expect(r.mechanism).not.toBe("longform");
    expect(r.text).not.toContain("structured look");
  });
});

describe("interconnection: harness + finalize surfaces", () => {
  it("harness MC and word problem use structured stages", () => {
    const S = load(["stanpress-ai.js", "stanpress-ai-ml.js",
      "stanpress-ai-harness.js"]);
    const index = new S.StanPressAIHarness.LayeredIndex(
      [{ url: "index.html", title: "Home", source: "site",
        text: "The frobnicate widget is blue." }], []);
    const mc = index.answer(
      "What is 17*24? (A) 400 (B) 408 (C) 428 (D) 384");
    expect(mc.text).toBe("Answer: (B) 408");
    const word = index.answer(
      "Janet has 3 bags with 12 marbles in each bag. " +
      "She gives away 5 marbles. How many marbles does " +
      "she have left?");
    expect(word.text).toContain("31");
    const retrieval = index.answer(
      "What color is the frobnicate widget?");
    expect(retrieval.mechanism).toBe("layered-retrieval");
    expect(retrieval.citations.length).toBe(1);
  });

  it("finalize variation cannot change MC letter or step claims", () => {
    const S = load(["stanpress-ai.js", "stanpress-ai-ml.js",
      "stanpress-ai-fluency.js"]);
    const ml = new S.StanPressAIML.MlBrain();
    const mc = ml.finalizeAnswer(
      "What is 17*24? (A) 400 (B) 408 (C) 428 (D) 384",
      "Answer: (B) 408", "mc-corpus-bonus", 0.97);
    expect(mc.text).toContain("(B) 408");
    const step = ml.finalizeAnswer("what is 17*6",
      "The total is 17 * 6 = 999 widgets and that is the " +
      "final count for the whole shipment today.",
      "retrieval", 0.8);
    expect(step.text).toContain("17 * 6 = 102");
    expect(step.text).not.toContain("999");
  });

  it("Brain.process perception feeds the decision primary trace", () => {
    const { S } = kbWith(FULL);
    const brain = new S.StanPressAI.Brain();
    const decision = brain.process(
      "Janet has 3 bags with 12 marbles in each bag. " +
      "She gives away 5 marbles. How many marbles does " +
      "she have left?", true);
    expect(decision.grounding.primary.kind)
      .toBe("word-problem");
    expect(decision.grounding.primary.value).toBe(31);
    expect(decision.chimera.calls).toBeGreaterThan(0);
  });
});

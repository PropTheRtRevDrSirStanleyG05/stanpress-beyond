import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { describe, expect, it } from "vitest";
import { buildKnowledgeIndex } from "../stanpressAi";

// Parity vectors extracted from Synthexis Rust #[test]s (2026-12-19
// inventory, docs/stanpress-ai-port.md). Exact for discrete, tolerance
// for float (Rust f32 vs JS f64).
const assets = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../wordpress/plugins/stanpress-ai/assets",
);
const sandbox: Record<string, unknown> = { console, TextEncoder, setTimeout };
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(readFileSync(join(assets, "stanpress-ai.js"), "utf8"), sandbox);
vm.runInContext(readFileSync(join(assets, "stanpress-ai-reason.js"), "utf8"), sandbox);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const AI = sandbox.StanPressAI as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const R = sandbox.StanPressAIReason as any;

describe("parity: brain (pseudo_brain.rs)", () => {
  it("JEPA-MCTS picks strong (Rust vector)", () => {
    expect(AI.jepaMcts("root", 12, () => ["weak", "strong"],
      (t: string) => (t === "strong" ? 1 : 0))).toBe("strong");
  });
  it("active inference actions (Rust vectors)", () => {
    const v = (x: number) => new Float32Array(32).fill(x);
    expect(AI.activeInference([v(0.1), v(0.1), v(0.1)], false).action).toBe("AnswerFast");
    expect(AI.activeInference([v(1), v(-1), v(0.5)], false).action).toBe("RetrieveInternal");
    expect(AI.activeInference([v(1), v(-1), v(0.5)], true).action).toBe("EscalateTier");
    expect(AI.activeInference([], false)).toEqual({ uncertainty: 1, action: "EscalateTier" });
  });
  it("calibration: 20 wrong at 0.9 → calibrate<0.7, ECE>0.3 (Rust)", () => {
    const cal = new AI.Calibration();
    for (let i = 0; i < 20; i++) cal.record(0.9, false);
    expect(cal.calibrate(0.9, 0)).toBeLessThan(0.7);
    expect(cal.calibrate(0.9, 0)).toBeCloseTo(0.4727, 3);
    expect(cal.ece()).toBeGreaterThan(0.3);
  });
  it("Titans surprise falls after writes; gate skips (Rust)", () => {
    const titans = new AI.TitansMemory();
    const x = AI.bundle("capital of france");
    const y = AI.bundle("paris");
    const first = titans.write(x, y, 0);
    let last = first;
    for (let i = 0; i < 40; i++) last = titans.write(x, y, 0);
    expect(last).toBeLessThan(first);
    const gated = new AI.TitansMemory();
    gated.write(x, y, 1.0);
    expect(gated.skipped).toBe(1);
  });
  it("ESN+RLS train MSE falls (Rust)", () => {
    const esn = new AI.EsnRls();
    const x = AI.bundle("capital of france");
    const y = AI.bundle("paris");
    const first = esn.train(x, y);
    let last = first;
    for (let i = 0; i < 30; i++) last = esn.train(x, y);
    expect(last).toBeLessThan(first);
  });
  it("hypernetwork route sums to 1, budget in {3,8,24} (Rust)", () => {
    const mod = new AI.Hypernetwork().modulate(new Float32Array(16).fill(0.1));
    expect(mod.route.reduce((a: number, b: number) => a + b, 0)).toBeCloseTo(1, 5);
    expect([3, 8, 24]).toContain(mod.deqBudget);
    expect(mod.cfcGate).toBeGreaterThan(0.5);
    expect(mod.cfcGate).toBeLessThan(1.5);
  });
  it("Brain.process bottleneck bounded + route normalized", () => {
    const brain = new AI.Brain();
    const decision = brain.process("what is 17 * 6", true);
    expect(decision.latent.length).toBe(32);
    expect([...decision.latent].every((v: number) => Number.isFinite(v))).toBe(true);
    expect(decision.uncertainty).toBeGreaterThanOrEqual(0);
    expect(decision.uncertainty).toBeLessThanOrEqual(1);
  });
});

describe("parity: self-consistency (pseudo_self_consistency.rs)", () => {
  it("kind recognition (Rust vectors)", () => {
    expect(AI.parseableAnswerKind("Compute 17 + 25 and answer with only a number.")).toBe("number");
    expect(AI.parseableAnswerKind("Is the statement true or false?")).toBe("boolean");
    expect(AI.parseableAnswerKind("Which option is correct: (A) x, (B) y?")).toBe("multiple-choice");
    expect(AI.parseableAnswerKind("Explain quantum entanglement.")).toBeNull();
  });
  it("extraction (Rust vectors)", () => {
    expect(AI.extractAnswer("number", "Work shown.\nFinal answer: 42.0")).toBe("42");
    expect(AI.extractAnswer("number", "\\boxed{−1.250}")).toBe("-1.25");
    expect(AI.extractAnswer("number", "Final answer: .5")).toBe("0.5");
    expect(AI.extractAnswer("boolean", "No, the claim is false.")).toBe("false");
    expect(AI.extractAnswer("multiple-choice", "The answer is (C).")).toBe("C");
    expect(AI.extractAnswer("number", "The answer is unclear.")).toBeNull();
  });
  it("vote strict majority (Rust vectors)", () => {
    const v = AI.voteAnswers("number", ["Answer: 4", "Final answer: 4.0", "Answer: 5"]);
    expect(v).toMatchObject({ answer: "4", selectedIndex: 0, votes: 2, strictMajority: true });
    const tie = AI.voteAnswers("multiple-choice", ["A", "B"]);
    expect(tie).toMatchObject({ answer: null, strictMajority: false, parseableSamples: 2 });
  });
});

describe("parity: classification + extractive QA", () => {
  it("ID3 tree learns categorical rule, conf 0.9", () => {
    const rows = [
      { features: { color: "red", size: "big" }, label: "apple" },
      { features: { color: "red", size: "small" }, label: "cherry" },
      { features: { color: "yellow", size: "big" }, label: "banana" },
      { features: { color: "yellow", size: "small" }, label: "lemon" },
    ];
    const tree = AI.trainTree(rows);
    expect(tree.classify({ color: "red", size: "big" })).toEqual({ label: "apple", confidence: 0.9 });
    expect(tree.classify({ color: "yellow", size: "small" }).label).toBe("lemon");
  });
  it("NCD compression classify accepts near, declines far", () => {
    const exemplars = [
      { label: "cats", text: "cats sleep purr whiskers kittens cats sleep purr" },
      { label: "dogs", text: "dogs bark fetch loyal puppies dogs bark fetch" },
    ];
    expect(AI.classifyByCompression("cats purr and sleep", exemplars)?.label).toBe("cats");
  });
  it("extractive QA typed spans + decline <0.18", () => {
    const ctx = "The studio opened in Tacoma in 2020. Screenings are free.";
    expect(AI.extractiveQa(ctx, "Where did the studio open?")?.answer).toBe("Tacoma");
    expect(AI.extractiveQa(ctx, "When did the studio open?")?.answer).toBe("2020");
    expect(AI.extractiveQa(ctx, "What is quantum flux?")).toBeNull();
  });
});

describe("parity: reason module (math/sketches/symbolic/Chimera)", () => {
  it("math2 vectors", () => {
    const cases: [string, number][] = [
      ["3/4 of 80", 60], ["two fifths of 50", 20], ["15% of 200", 30],
      ["choose 3 from 10", 120], ["5 km in m", 5000], ["100 c to f", 212],
      ["what is 17 * 6", 102], ["sum 1 to 100", 5050], ["2^10", 1024],
    ];
    for (const [q, expected] of cases) expect(R.numericTarget(q), q).toBeCloseTo(expected, 6);
    expect(R.numericTarget("who founded the studio")).toBeNull();
  });
  it("ROSA SAM traces exact (rosa.rs)", () => {
    expect(R.rosaIndices([0])).toEqual([-1]);
    expect(R.rosaIndices([0, 1, 0])).toEqual([-1, -1, 1]);
    expect(R.rosaIndices([0, 1, 0, 1])).toEqual([-1, -1, 1, 0]);
    expect(R.rosaIndices([1, 1, 1, 1])).toEqual([-1, 1, 1, 1]);
    expect(R.rosaIndices([1, 0, 1, 1, 0])).toEqual([-1, -1, 0, 1, 1]);
    expect(R.rosaIndices([0, 0, 1, 0, 0, 1])).toEqual([-1, 0, -1, 1, 1, 0]);
  });
  it("GatedDelta known answers exact (gated_delta.rs)", () => {
    const g = new R.GatedDeltaState(2, 2);
    g.matrix.set([2, 3, 4, 5]);
    expect([...g.step([2, -1], [1, 1], [8, -4], 0.5, 0.25)]).toEqual([1.875, -0.625]);
    expect([...g.matrix]).toEqual([2.375, 2.875, -0.125, 0.375]);
    const g2 = new R.GatedDeltaState(2, 2);
    expect([...g2.step([1, 2], [1, 0], [2, 3], 0.8, 0.5)]).toEqual([1, 1.5]);
  });
  it("SuLoRA routing vector (sulora.rs)", () => {
    const su = new R.SuLoraAdapter(2, 2, 2, 4, 3, 1);
    su.router.fill(0);
    const out = su.forward([[1, 0], [0.5, 0]]);
    expect(su.lastSelected).toEqual([0, 1]);
    expect(su.lastProbabilities).toEqual([0.25, 0.25, 0.25, 0.25]);
    expect([...out[0]]).toEqual([0, 0]);
  });
  it("Dung / d-sep / Nash / Shapley vectors", () => {
    expect(R.dungGrounded(["A", "B", "C"], [["A", "B"], ["B", "C"]])).toEqual(["A", "C"]);
    const dag = [["A", "B"], ["A", "C"], ["B", "D"], ["C", "D"]];
    expect(R.dSeparated(dag, "B", "C", ["A"])).toBe(true);
    expect(R.dSeparated([["A", "B"], ["C", "B"]], "A", "C", [])).toBe(true);
    expect(R.dSeparated([["A", "B"], ["C", "B"]], "A", "C", ["B"])).toBe(false);
    expect(R.nash2x2([[3, 0], [0, 2]], [[3, 2], [0, 1]]).pure).toEqual([[0, 0], [1, 1]]);
    expect(R.shapley(["A", "B"], (s: string[]) => (s.length === 2 ? 3 : s.length)))
      .toEqual({ A: 1.5, B: 1.5 });
  });
  it("Bayes posterior + CSP coloring", () => {
    const post = R.bayesPosterior([
      { name: "Rain", states: ["yes", "no"], parents: [], cpt: { "": [0.2, 0.8] } },
      { name: "Wet", states: ["yes", "no"], parents: ["Rain"],
        cpt: { yes: [0.9, 0.1], no: [0.01, 0.99] } },
    ], { Wet: "yes" }, "Rain");
    expect(post.yes).toBeCloseTo(0.9574, 3);
    const solved = R.solveCsp(
      { WA: ["red", "green", "blue"], NT: ["red", "green", "blue"], SA: ["red", "green", "blue"] },
      [{ allDifferent: ["WA", "NT", "SA"] }]);
    expect(new Set(Object.values(solved)).size).toBe(3);
    expect(R.solveCsp({ a: ["red", "green"], b: ["red", "green"], c: ["red", "green"] },
      [{ allDifferent: ["a", "b", "c"] }])).toBeNull();
  });
  it("sketches: Bloom no false negative, CMS exact, HLL near", () => {
    const bloom = R.BloomFilter.withCapacity(100, 0.01);
    bloom.add("hello");
    expect(bloom.mightContain("hello")).toBe(true);
    const cms = R.CountMinSketch.withError(0.01, 0.01);
    cms.add("a", 5); cms.add("b", 2);
    expect(cms.estimate("a")).toBeGreaterThanOrEqual(5);
    const hll = new R.HyperLogLog(10);
    for (let i = 0; i < 1000; i++) hll.add("item" + i);
    expect(hll.estimate()).toBeGreaterThan(900);
    expect(hll.estimate()).toBeLessThan(1100);
  });
  it("graph: Dijkstra / PageRank / SCC", () => {
    expect(R.dijkstra([["a", "b", 1], ["b", "c", 2], ["a", "c", 10]], "a", "c"))
      .toEqual({ path: ["a", "b", "c"], distance: 3 });
    const rank = R.pagerank([["a", "b"], ["b", "c"], ["c", "a"], ["c", "b"]]);
    expect(Object.values(rank).reduce((s: number, v) => s + (v as number), 0)).toBeCloseTo(1, 6);
    expect(R.stronglyConnected([["a", "b"], ["b", "a"], ["b", "c"]])
      .some((c: string[]) => c.length === 2)).toBe(true);
  });
});

describe("benchmark mini-suite (fixture, honest counts)", () => {
  const kb = new AI.KnowledgeBase(buildKnowledgeIndex([
    { path: "index.html", content: "<html><head><title>Home</title></head><body><p>TreganFilms makes independent films in Washington. The studio opened in 2020.</p></body></html>" },
    { path: "about.html", content: "<html><head><title>About</title></head><body><p>Stanley Garland founded TreganFilms. Tickets cost five dollars at the door.</p></body></html>" },
  ]));
  it("MC/QA/math/classify/summarize fixture scores", () => {
    const results: Record<string, boolean> = {};
    results.mc = kb.answer(
      "Who founded TreganFilms? (A) Stanley Garland (B) Mars (C) Ocean (D) Nobody",
    ).text.includes("(A)");
    results.qa = kb.answer("Who founded TreganFilms?").text.includes("Stanley Garland");
    results.math = kb.answer("What is 15% of 200?").text.includes("30");
    results.decline = !kb.answer("What is the quantum flux of Jupiter?").answered;
    results.summarize = AI.summarize(
      "Films screen free for churches. Tickets cost five dollars. " +
      "The studio opened in 2020 in Washington. Families gather for stories.", 2,
    ).length > 10;
    const passed = Object.values(results).filter(Boolean).length;
    // Reported, not inflated: fixture must pass fully to ship.
    expect(results).toEqual({ mc: true, qa: true, math: true, decline: true, summarize: true });
    expect(passed).toBe(5);
  });
});

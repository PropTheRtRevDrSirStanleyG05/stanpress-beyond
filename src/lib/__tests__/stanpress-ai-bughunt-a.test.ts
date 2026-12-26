// @ts-nocheck — indexes into untyped JS module results
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

// Bug-hunt batch A regressions: calculator perception/gate,
// skill re-grounding, Titans/Chimera poisoning, reasoning
// persistence, weight-editor budgets/import/optimizer/session,
// and Brain reasoning-cache freshness.
const assetsDir = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../wordpress/plugins/stanpress-ai/assets",
);
function load(files: string[]): any {
  const sandbox: Record<string, unknown> = {
    console, TextEncoder, TextDecoder, setTimeout, clearTimeout,
    performance, WebAssembly, atob, btoa, Buffer,
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  for (const f of files) {
    vm.runInContext(readFileSync(join(assetsDir, f), "utf8"), sandbox);
  }
  return sandbox;
}
const S = load([
  "stanpress-ai.js", "stanpress-ai-reasoning.js",
  "stanpress-ai-frontier-weights.js",
]);
const AI = S.StanPressAI;
const G = AI.CalculatorGrounding;
const R = S.StanPressAIReasoningCore;
const W = S.StanPressAIFrontierWeights;

function canonical(value: any): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value === undefined ? null : value);
  }
  if (Array.isArray(value)) {
    return "[" + value.map(canonical).join(",") + "]";
  }
  return "{" + Object.keys(value).sort().map((k) =>
    JSON.stringify(k) + ":" + canonical(value[k])).join(",") + "}";
}
const f32b64 = (arr: number[]) => {
  const f = Float32Array.from(arr);
  return Buffer.from(f.buffer, f.byteOffset, f.byteLength)
    .toString("base64");
};
function sealAdapter(deltas: any[], kind = "weight-delta"): any {
  const adapter: any = {
    magic: "STANPRESS-FRONTIER-WEIGHTS-ADAPTER-1", version: 1,
    siteId: "", userId: "", kind, sulora: null,
    suloraCarriesDeltas: true, deltas, proofTrace: null,
    disclosures: { educational: "e", local: "l" },
  };
  adapter.crc = W.crc32(canonical(adapter));
  adapter.sizeBytes = Buffer.byteLength(JSON.stringify(adapter));
  return adapter;
}
const deltaEntry = (name: string, values: number[]) => ({
  name, kind: "vector", layer: null, expert: null, rows: 1,
  cols: values.length, length: values.length,
  deltaB64: f32b64(values),
  deltaNorm: Math.sqrt(values.reduce((a, v) => a + v * v, 0)),
});
function crc32Utf8(text: string): number {
  const bytes = new TextEncoder().encode(text);
  let c = 0xffffffff;
  for (const b of bytes) {
    c ^= b;
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

describe("batch A1: calculator perception excludes non-arithmetic", () => {
  it("dates, phones, versions are not subtraction", () => {
    for (const q of [
      "what is 2026-12-25", "release 2026-12-25 notes",
      "my phone is 555-123-4567", "call +1-555-123-4567 now",
      "version 1.2.3", "what is version 2.0.1",
      "2026/12/25", "12/25/2026", "2026-12-25 + 5",
      "555-123-4567 + 5",
    ]) {
      expect(G.perceive(q), q).toEqual([]);
      expect(G.looksLikeMath(q), q).toBe(false);
    }
    // Bare percent-of still perceives (skills mechanism path).
    expect(G.perceive("15% of 200")[0].value).toBe(30);
    expect(G.looksLikeMath("15% of 200")).toBe(true);
    expect(G.perceive("50% of 80")[0].value).toBe(40);
    // Explicit spaced subtraction still computes.
    expect(G.perceive("what is 2026 - 12 - 25")[0].value).toBe(1989);
  });

  it("invalid calendar dates produce no date-diff trace", () => {
    expect(G.perceive(
      "how many days between 2026-02-30 and 2026-03-01?")).toEqual([]);
    expect(G.perceive(
      "how many days between 2023-02-29 and 2023-03-01?")).toEqual([]);
    expect(G.perceive(
      "how many days between 2026-13-01 and 2026-13-02?")).toEqual([]);
    expect(G.perceive(
      "how many days between 2024-02-29 and 2024-03-01?")[0].value)
      .toBe(1);
    expect(G.perceive(
      "how many days between 2026-01-01 and 2026-12-25?")[0].value)
      .toBe(358);
  });

  it("declined answers are not overridden by date/phone traces", () => {
    const kb = new AI.KnowledgeBase({ version: 1, chunks: [] });
    for (const q of ["what is 2026-12-25", "what is 555-123-4567"]) {
      const r = kb.answer(q);
      expect(r.answered, q).toBe(false);
      expect(r.confidence, q).not.toBe(0.99);
    }
  });
});

describe("batch A2: skill-library text passes the calculator gate", () => {
  it("wrong step claim from a skill is corrected before replacing", () => {
    const s2 = load(["stanpress-ai.js"]);
    s2.StanPressAISkills = {
      createSkills: () => ({
        library: {
          loadAsync: async () => true,
          learnFromTrace: () => ({ id: "learned" }),
          record: () => {},
          retrieve: () => [{ patternMatch: true, score: 0.9,
            skill: { id: "s1" } }],
          apply: () => ({ ok: true, text: "sqrt(16) = 5" }),
        },
        retriever: null,
      }),
    };
    const kb = new s2.StanPressAI.KnowledgeBase(
      { version: 1, chunks: [] });
    const r = kb.answer("flibberty gibbet wombat");
    expect(r.mechanism).toBe("skill-library");
    expect(r.text).toBe("sqrt(16) = 4");
    expect(r.grounding.corrected.length).toBe(1);
  });
});

describe("batch A3: numeric gate strictness", () => {
  it("query numerals do not count as verified answer numerals", () => {
    const out = G.groundAnswer("what is 2+2", "2 + 2 = 4", true);
    expect(out.report.verifiedNumerals).toBe(1); // only the 4
    expect(out.report.untraced).toContain("2");
  });

  it("word, fullwidth, scientific and hex numerals are detected", () => {
    expect(G.numeralsIn("forty-two ４２ 1e3 0x10 50%"))
      .toEqual(["forty-two", "42", "1e3", "0x10", "50%"]);
    expect(G.groundAnswer("what is 40+2", "forty-two", true).text)
      .toBe("forty-two");
    expect(G.groundAnswer("what is 40+2", "４２", true).text)
      .toBe("４２");
    expect(G.groundAnswer("what is 40+2", "forty-one", true).text)
      .toBe("42");
    expect(G.perceive("what is 0x10+1")[0].value).toBe(17);
    expect(G.perceive("what is 1e3+1").length).toBe(1);
    expect(G.perceive("what is 1e3+1")[0].value).toBe(1001);
    expect(G.groundAnswer("what is 1000+1", "1.001e3", true).text)
      .toBe("1.001e3");
    expect(G.groundAnswer("what is 16+1", "0x11", true).text)
      .toBe("0x11");
  });

  it("bare-answer check is strict about actual value", () => {
    expect(G.groundAnswer("what is 1/1", "1/999", true).text).toBe("1");
    expect(G.groundAnswer("what is 2+2", "4 999", true).text).toBe("4");
    expect(G.groundAnswer("what is 2+2", "4%", true).text).toBe("4");
    expect(G.groundAnswer("what is 1/2", "1/2", true).text).toBe("1/2");
  });

  it("correct percent is not corrected; wrong percent is", () => {
    const ok = G.groundAnswer("what is 1/2", "50%", true);
    expect(ok.text).toBe("50%");
    expect(ok.report.corrected).toEqual([]);
    expect(G.groundAnswer("explain", "1/2 = 50%", true).text)
      .toBe("1/2 = 50%");
    expect(G.groundAnswer("explain", "2+2 = 4%", true).text)
      .toBe("2+2 = 4");
  });

  it("step claims with functions are verified or flagged", () => {
    expect(G.groundAnswer("explain", "sqrt(16) = 5", true).text)
      .toBe("sqrt(16) = 4");
    expect(G.groundAnswer("explain", "sqrt(16) = 4", true)
      .report.verifiedNumerals).toBe(1);
    const flagged = G.groundAnswer("explain", "sqrt(-1) = 5", true);
    expect(flagged.report.hedged.length).toBeGreaterThan(0);
  });

  it("tolerance is sane at large scale (integers exact)", () => {
    const q = "what is 1000000000000+1";
    expect(G.perceive(q)[0].value).toBe(1000000000001);
    expect(G.groundAnswer(q, "1000000000002", true).text)
      .toBe("1000000000001");
    expect(G.groundAnswer(q, "1000000000001", true).text)
      .toBe("1000000000001");
  });
});

describe("batch A4: step-claim verification is not quadratic", () => {
  it("140k chars of '=' verify in under a second", () => {
    const draft = "17*24=400. " + "=".repeat(140000);
    const t0 = Date.now();
    const out = G.groundAnswer("compute", draft, true);
    const ms = Date.now() - t0;
    expect(out.text.startsWith("17*24=408.")).toBe(true);
    expect(ms).toBeLessThan(1000);
  });
});

describe("batch A5: Titans/Chimera poisoning guards", () => {
  it("NaN/Infinity/short train and write inputs stay finite", () => {
    const titans = new AI.TitansMemory();
    const bad = new Float32Array(32).fill(NaN);
    bad[0] = Infinity;
    const surprise = titans.write(bad, [1, NaN], NaN);
    expect(Number.isFinite(surprise)).toBe(true);
    expect([...titans.read([NaN])].every(Number.isFinite)).toBe(true);
    expect([...titans.w1].every(Number.isFinite)).toBe(true);
    expect([...titans.w2].every(Number.isFinite)).toBe(true);

    const c = new AI.ChimeraLayer({});
    c.step(bad);
    c.train([NaN, Infinity], bad, { lr: NaN, gate: NaN });
    c.trainVerified([1], [NaN]);
    const out = c.step(new Float32Array(32).fill(0.1));
    expect([...out.output].every(Number.isFinite)).toBe(true);
    expect([...c.serializePack()].every(Number.isFinite)).toBe(true);
  });

  it("corrupt pack (3e38) is rejected whole, attribution cleared", () => {
    const c = new AI.ChimeraLayer({});
    c.step(new Float32Array(32).fill(0.2));
    expect(c.attribution().weights).not.toBeNull();
    const before = Array.from(c.serializePack());
    const corrupt = Float32Array.from(before);
    corrupt[10] = 3e38;
    expect(() => c.loadPack(corrupt)).toThrow();
    expect(Array.from(c.serializePack())).toEqual(before);
    const nanPack = Float32Array.from(before);
    nanPack[10] = NaN;
    expect(() => c.loadPack(nanPack)).toThrow();
    expect(Array.from(c.serializePack())).toEqual(before);
    // Valid load clears stale attribution.
    c.loadPack(Float32Array.from(before));
    expect(c.attribution().weights).toBeNull();
    expect(c.attribution().topBranch).toBeNull();
    // Reset does the same.
    c.step(new Float32Array(32).fill(0.2));
    expect(c.attribution().weights).not.toBeNull();
    c.resetState();
    expect(c.attribution().weights).toBeNull();
  });

  it("JEPA energyEma is honest across reset", () => {
    const c = new AI.ChimeraLayer({});
    const x = new Float32Array(32).fill(0.3);
    c.step(x);
    c.step(x);
    const ema = c.branches.jepa.latentStats().energyEma;
    expect(Number.isFinite(ema)).toBe(true);
    c.resetState();
    expect(c.branches.jepa.latentStats().energyEma).toBe(0);
    c.step(x); // first step after reset measures no energy yet
    expect(c.branches.jepa.latentStats().energyEma).toBe(0);
    c.step(x); // first measured energy seeds the EMA
    expect(c.branches.jepa.latentStats().energyEma)
      .toBeGreaterThan(0);
  });
});

describe("batch A6: reasoning persistence and validation", () => {
  function reseal(core: any, mutate: (p: any) => void): string {
    const outer = JSON.parse(core.serializeState());
    const payload = JSON.parse(outer.body);
    mutate(payload);
    outer.body = JSON.stringify(payload);
    outer.crc = crc32Utf8(outer.body);
    return JSON.stringify(outer);
  }

  it("loadState validates fully before mutating, strict types", () => {
    const src = new R.ReasoningCore(R.tinyConfig());
    src.trainVerifiedTrace("q", "a", new Float32Array(32));
    const cases: Array<(p: any) => void> = [
      (p) => { p.resU[0] = null; },        // NaN round-trip shape
      (p) => { p.resU[0] = "0.5"; },
      (p) => { p.resV[0] = null; },
      (p) => { p.trainedSteps = "3"; },
      (p) => { p.trainedSteps = null; },
      (p) => { p.trainedSteps = -1; },
      (p) => { p.negative = [new Array(64).fill(null)]; },
      (p) => { p.negative = [[1, 2, 3]]; }, // short latent
      (p) => { p.negative = "nope"; },
      (p) => { p.config.experts = 999; },
      (p) => { p.resU = p.resU.slice(1); },
    ];
    for (const mutate of cases) {
      const fresh = new R.ReasoningCore(R.tinyConfig());
      expect(fresh.readout.resU).toBeNull();
      expect(fresh.loadState(reseal(src, mutate))).toBe(false);
      // Nothing mutated: residual never even allocated.
      expect(fresh.readout.resU).toBeNull();
      expect(fresh.trainedSteps).toBe(0);
      expect(fresh.negativeLatents.length).toBe(0);
    }
    // NaN residual serialize -> load is rejected, not zeroed.
    const poisoned = new R.ReasoningCore(R.tinyConfig());
    poisoned.readout.ensureResidual();
    poisoned.readout.resU[0] = NaN;
    const fresh2 = new R.ReasoningCore(R.tinyConfig());
    expect(fresh2.loadState(poisoned.serializeState())).toBe(false);
    // And a clean round-trip still works.
    const ok = new R.ReasoningCore(R.tinyConfig());
    expect(ok.loadState(src.serializeState())).toBe(true);
    expect(ok.trainedSteps).toBe(src.trainedSteps);
  });

  it("anchor and negative options are type-checked", () => {
    const core = new R.ReasoningCore(R.tinyConfig());
    const anchor = core.embed("hello", new Float32Array(32));
    const nanAnchor = Float32Array.from(anchor);
    nanAnchor[0] = NaN;
    expect(() => core.reason(nanAnchor, "off", {})).toThrow();
    expect(() => core.reason(new Float32Array(3), "off", {}))
      .toThrow();
    expect(() => core.reason(anchor, "off",
      { negative: anchor })).toThrow();
    expect(() => core.reason(anchor, "off",
      { negative: [[1, 2]] })).toThrow();
    expect(() => core.addNegative([NaN])).toThrow();
  });

  it("passesExecuted counts actual branches after rejection", () => {
    const core = new R.ReasoningCore(R.tinyConfig());
    const anchor = core.embed("what is 17 + 25",
      new Float32Array(32));
    // Negative latent = branch 0's state after loop 1 (replicated
    // with the core's own blockForward), so rejection fires.
    let st = Float32Array.from(anchor);
    for (const blk of core.blocks) {
      st = core.blockForward(blk, st, 1, -0.01).state;
    }
    for (let j = 0; j < st.length; j++) {
      st[j] = Math.tanh(st[j] + anchor[j] * 0.2);
    }
    const norm = Math.sqrt(st.reduce((x, v) => x + v * v, 0));
    for (let j = 0; j < st.length; j++) st[j] /= norm;
    const out = core.reason(anchor, "1b", { negative: [st] });
    expect(out.report.branchesRejectedNegative).toBeGreaterThan(0);
    expect(out.report.passesExecuted).toBeLessThan(
      out.report.loopsRun * out.report.branches);
    expect(out.report.passesExecuted).toBeLessThanOrEqual(
      out.report.passCap);
  });

  it("PRESETS frozen; embed capped; parameterCount guarded", () => {
    expect(Object.isFrozen(R.PRESETS)).toBe(true);
    expect(Object.isFrozen(R.PRESETS["1b"])).toBe(true);
    expect(() => { R.PRESETS["1b"].loops = 99; }).toThrow();
    expect(R.PRESETS["1b"].loops).toBe(5);
    const core = new R.ReasoningCore(R.tinyConfig());
    const capped = core.embed("a".repeat(100000),
      new Float32Array(32));
    const exact = core.embed("a".repeat(8192),
      new Float32Array(32));
    expect([...capped].every(Number.isFinite)).toBe(true);
    expect(Array.from(capped)).toEqual(Array.from(exact));
    expect(() => R.parameterCount(null)).toThrow();
    expect(() => R.parameterCount({})).toThrow();
    expect(() => R.parameterCount(
      { ...R.tinyConfig(), dim: NaN })).toThrow();
    expect(() => R.parameterCount(
      { ...R.tinyConfig(), dim: "64" })).toThrow();
    expect(() => R.parameterCount(
      { ...R.tinyConfig(), topK: 99 })).toThrow();
    expect(R.parameterCount(R.tinyConfig())).toBeGreaterThan(0);
  });
});

describe("batch A7: weight editor", () => {
  it("branchBudget 0 is frozen in optimizer and import", () => {
    const targets = [{ name: "chimera.liv.inW", kind: "chimera-liv",
      branch: "liv", data: new Float32Array(8) }];
    const evaluator = (view: any) => {
      let score = 0;
      view[0].data.forEach((v: number) => { score -= (v - 1) ** 2; });
      return { score, canary: score };
    };
    const res = W.optimizeWeights(targets, { evaluator,
      settings: { maxEvaluations: 60, maxDeltaNorm: 5,
        branchBudget: 0, seed: 3 } });
    expect(res.committed).toBe(false);
    expect(res.candidateDeltaNorm).toBe(0);
    expect([...targets[0].data]).toEqual(new Array(8).fill(0));
    expect(res.branchDeltas.liv.budget).toBe(0);

    const fresh = new AI.ChimeraLayer({});
    const before = Array.from(fresh.serializePack());
    const adapter = sealAdapter(
      [deltaEntry("chimera.titans.w1",
        new Array(2048).fill(0.001))], "chimera-layer-delta");
    const imp = W.importChimeraDelta(fresh, adapter,
      { settings: { branchBudget: 0 } });
    expect(imp.ok).toBe(false);
    expect(imp.reason).toContain("branch budget exceeded");
    expect(Array.from(fresh.serializePack())).toEqual(before);
  });

  it("import aggregates duplicates vs budget, clamps, overflow", () => {
    const mk = () => [{ name: "t", kind: "vector", branch: "liv",
      data: new Float32Array([0, 0]) }];
    const dup = sealAdapter([deltaEntry("t", [0.3, 0]),
      deltaEntry("t", [0.3, 0])]);
    const over = W.importAdapterDelta(mk(), dup,
      { settings: { branchBudget: 0.5 } });
    expect(over.ok).toBe(false); // aggregated 0.6 > 0.5
    const t2 = mk();
    const ok = W.importAdapterDelta(t2, dup, {});
    expect(ok.ok).toBe(true);
    expect(t2[0].data[0]).toBeCloseTo(0.6, 6);
    expect(ok.targets).toEqual(["t"]); // deduped

    const clamped = [{ name: "t", kind: "vector", clamp: [0, 1],
      data: new Float32Array([0.9]) }];
    const impClamp = W.importAdapterDelta(clamped,
      sealAdapter([deltaEntry("t", [0.2])]), {});
    expect(impClamp.ok).toBe(false);
    expect(clamped[0].data[0]).toBeCloseTo(0.9, 6);

    const big = [{ name: "t", kind: "vector",
      data: new Float32Array([3e38]) }];
    expect(W.importAdapterDelta(big,
      sealAdapter([deltaEntry("t", [3e38])]), {}).ok).toBe(false);
    expect(big[0].data[0]).toBe(Math.fround(3e38));
    const scaled = [{ name: "t", kind: "vector",
      data: new Float32Array([0]) }];
    expect(W.importAdapterDelta(scaled,
      sealAdapter([deltaEntry("t", [1e38])]),
      { scale: 10 }).ok).toBe(false);
  });

  it("import is atomic when onWrite throws", () => {
    const a = { name: "a", kind: "vector",
      data: new Float32Array([1]) };
    const b = { name: "b", kind: "vector",
      data: new Float32Array([2]),
      onWrite: () => { throw new Error("boom"); } };
    const adapter = sealAdapter([deltaEntry("a", [5]),
      deltaEntry("b", [5])]);
    const res = W.importAdapterDelta([a, b], adapter, {});
    expect(res.ok).toBe(false);
    expect(a.data[0]).toBe(1);
    expect(b.data[0]).toBe(2);
  });

  it("applyChimeraBranchEdit rejects NaN budget/factor, caps coords", () => {
    const c = new AI.ChimeraLayer({});
    expect(() => W.applyChimeraBranchEdit(c, "liv", "scale",
      { factor: 1.1, budget: NaN })).toThrow();
    expect(() => W.applyChimeraBranchEdit(c, "liv", "scale",
      { factor: NaN, budget: 1 })).toThrow();
    expect(() => W.applyChimeraBranchEdit(c, "liv", "scale",
      { factor: 1.1, budget: -1 })).toThrow();
    const frozen = W.applyChimeraBranchEdit(c, "liv", "scale",
      { factor: 2, budget: 0 });
    expect(frozen.branchDeltaNorm).toBe(0);
    const capped = W.applyChimeraBranchEdit(c, "liv", "scale",
      { factor: 2, budget: 10, maxCoordinatesPerBranch: 1 });
    const nonzero = capped.deltas.reduce((n: number, d: any) =>
      n + [...d.delta].filter((v) => v !== 0).length, 0);
    expect(nonzero).toBeLessThanOrEqual(1);
  });

  it("__proto__/constructor branches: no pollution, cap enforced", () => {
    const targets = [
      { name: "a", kind: "vector", branch: "__proto__",
        data: new Float32Array(10).fill(0.5) },
      { name: "b", kind: "vector", branch: "constructor",
        data: new Float32Array(10).fill(0.5) },
    ];
    const sel = W.selectCoordinates(
      W.normalizeTargets(targets), 100, 2);
    expect(sel.total).toBe(4); // 2 per branch, cap holds
    const budgets = JSON.parse('{"__proto__":0,"constructor":0}');
    const evaluator = (view: any) => {
      let score = 0;
      view.forEach((t: any) => t.data.forEach(
        (v: number) => { score -= (v - 1) ** 2; }));
      return { score, canary: score };
    };
    const res = W.optimizeWeights(targets, { evaluator,
      settings: { maxEvaluations: 40, maxDeltaNorm: 5,
        branchBudgets: budgets, seed: 1 } });
    expect(res.committed).toBe(false);
    expect(res.branchDeltas["__proto__"].budget).toBe(0);
    expect(({} as any).polluted).toBeUndefined();
    expect(Object.prototype.polluted).toBeUndefined();
  });

  it("byte-exact rollback for plain arrays, honest verified flag", () => {
    const data = [0.1, 0.2, 0.3];
    const targets = [{ name: "t", kind: "vector", data }];
    const evaluator = () => ({ score: -1, canary: -1 });
    const res = W.optimizeWeights(targets, { evaluator,
      settings: { maxEvaluations: 30, seed: 2 } });
    expect(res.committed).toBe(false);
    expect(res.rollbackVerified).toBe(true);
    expect(Object.is(data[0], 0.1)).toBe(true);
    expect(Object.is(data[1], 0.2)).toBe(true);
    expect(Object.is(data[2], 0.3)).toBe(true);
    // Snapshot keeps the original plain-array values.
    const snap = W.snapshotTargets(W.normalizeTargets(targets));
    expect(snap[0].rawData).toEqual([0.1, 0.2, 0.3]);
  });

  it("canary-aware best selection commits the eligible candidate", () => {
    const targets = [{ name: "t", kind: "vector",
      data: new Float32Array([0]) }];
    const evaluator = (view: any) => {
      const x = view[0].data[0];
      return { score: x * 10, canary: x > 0.75 ? -100 : 0 };
    };
    const opt = W.createOptimizer(targets, { evaluator,
      settings: { maxEvaluations: 20, maxDeltaNorm: 5,
        canaryTolerance: 0.01, seed: 1 } });
    opt.evaluate(new Float32Array([0]), "identity");
    opt.evaluate(new Float32Array([1]), "gaussian");   // canary bad
    opt.evaluate(new Float32Array([0.5]), "gaussian"); // eligible
    const res = opt.finish({});
    expect(res.committed).toBe(true);
    expect(targets[0].data[0]).toBeCloseTo(0.5, 6);
  });

  it("confirmation NaN rejects commit; NaN latency/RAM rejected", () => {
    const targets = [{ name: "t", kind: "vector",
      data: new Float32Array([0]) }];
    let calls = 0;
    const evaluator = (view: any) => {
      calls++;
      if (calls >= 3) return { score: NaN, canary: NaN };
      return { score: view[0].data[0], canary: 0 };
    };
    const opt = W.createOptimizer(targets, { evaluator,
      settings: { maxEvaluations: 20, maxDeltaNorm: 5, seed: 1 } });
    opt.evaluate(new Float32Array([0]), "identity");
    opt.evaluate(new Float32Array([1]), "gaussian");
    const res = opt.finish({});
    expect(res.committed).toBe(false);
    expect(res.reason).toContain("confirmation");
    expect(targets[0].data[0]).toBe(0);

    for (const bad of [{ latencyMs: NaN }, { ramBytes: NaN }]) {
      const t2 = [{ name: "t", kind: "vector",
        data: new Float32Array([0]) }];
      const r2 = W.optimizeWeights(t2, {
        evaluator: () => ({ score: 1, canary: 1, ...bad }),
        settings: { maxEvaluations: 20, seed: 1 } });
      expect(r2.committed).toBe(false);
      expect(r2.rejected).toBeGreaterThan(0);
    }
  });

  it("canary evaluations counted; circular components safe", () => {
    let canaryCalls = 0;
    const targets = [{ name: "t", kind: "vector",
      data: new Float32Array([0, 0]) }];
    const circular: any = { note: "x" };
    circular.self = circular;
    const res = W.optimizeWeights(targets, {
      evaluator: (view: any) => ({
        score: -((view[0].data[0] - 0.5) ** 2),
        components: circular,
      }),
      canaryEvaluator: () => { canaryCalls++; return { score: 0 }; },
      settings: { maxEvaluations: 40, seed: 5 },
    });
    expect(canaryCalls).toBeGreaterThan(0);
    expect(res.canaryEvaluations).toBe(canaryCalls);
    expect(() => JSON.stringify(res.proofTrace)).not.toThrow();
    expect(typeof res.proofTrace.crc).toBe("number");
  });

  it("maxMs is enforced during initPopulation", () => {
    const targets = [{ name: "t", kind: "vector",
      data: new Float32Array(4) }];
    const evaluator = () => {
      const end = Date.now() + 3;
      while (Date.now() < end) { /* busy */ }
      return { score: 0, canary: 0 };
    };
    const opt = W.createOptimizer(targets, { evaluator,
      settings: { maxEvaluations: 100, maxMs: 1,
        populationSize: 12, seed: 1 } });
    opt.step(24);
    expect(opt.evaluations).toBeLessThan(12);
    expect(opt.budgetExhausted).toBe("time");
  });

  it("worker result while paused does not commit until resume",
    async () => {
      const targets = [{ name: "t", kind: "vector",
        data: new Float32Array([0]) }];
      const evaluator = (view: any) => {
        const score = -((view[0].data[0] - 0.5) ** 2);
        return { score, canary: score };
      };
      let worker: any = null;
      const session = W.createSession(targets, {
        evaluator, evaluatorSource: "src",
        settings: { useWorker: true, maxEvaluations: 20,
          maxDeltaNorm: 5, seed: 1 },
        workerFactory: () => {
          worker = { onmessage: null, onerror: null,
            postMessage: () => {} };
          return worker;
        },
      });
      const promise = session.start();
      expect(session.pause()).toBe(true);
      worker.onmessage({ data: { type: "result",
        deltas: [{ name: "t", deltaB64: f32b64([0.5]) }] } });
      expect(session.state).toBe("paused");
      expect(session.result).toBeNull();
      expect(targets[0].data[0]).toBe(0);
      expect(session.resume()).toBe(true);
      const res = await promise;
      expect(session.state).toBe("done");
      expect(res.committed).toBe(true);
      expect(targets[0].data[0]).toBeCloseTo(0.5, 6);
    });

  it("cancel-before-start resets; later start runs normally",
    async () => {
      const targets = [{ name: "t", kind: "vector",
        data: new Float32Array([0]) }];
      const session = W.createSession(targets, {
        evaluator: (view: any) => {
          const score = -((view[0].data[0] - 0.5) ** 2);
          return { score, canary: score };
        },
        settings: { maxEvaluations: 60, maxDeltaNorm: 2, seed: 4 },
      });
      expect(session.cancel()).toBe(false);
      expect(session.state).toBe("idle");
      const res = await session.start();
      expect(res.cancelled).toBe(false);
    });

  it("export matches base snapshot by name, not index", () => {
    const a = { name: "a", kind: "vector",
      data: new Float32Array([10]) };
    const b = { name: "b", kind: "vector",
      data: new Float32Array([20]) };
    const snapA = W.snapshotTargets(W.normalizeTargets(
      [{ name: "a", kind: "vector", data: new Float32Array([1]) }]));
    const snapB = W.snapshotTargets(W.normalizeTargets(
      [{ name: "b", kind: "vector", data: new Float32Array([2]) }]));
    const adapter = W.exportAdapterDelta([a, b],
      [...snapB, ...snapA], {}); // reversed order
    const byName = Object.fromEntries(
      adapter.deltas.map((d: any) => [d.name, d]));
    const decode = (d: any) => {
      const buf = Buffer.from(d.deltaB64, "base64");
      return new Float32Array(buf.buffer, buf.byteOffset,
        buf.byteLength / 4)[0];
    };
    expect(decode(byName.a)).toBe(9);
    expect(decode(byName.b)).toBe(18);
  });

  it("settings 'false', CRC UTF-8, saveState cap, storage proto key",
    async () => {
      expect(W.normalizeSettings({ enabled: "false" }).enabled)
        .toBe(false);
      expect(W.normalizeSettings({ chimeraEnabled: "false" })
        .chimeraEnabled).toBe(false);
      expect(W.normalizeSettings({ useWorker: "false" }).useWorker)
        .toBe(false);
      expect(W.settingsFromGlobalConfig(
        { weightEditorEnabled: "false" }).enabled).toBe(false);
      const brain = new AI.Brain({ skillLibraryEnabled: "false",
        calculatorGroundingEnabled: "false" });
      expect(brain.architecture.skillLibraryEnabled).toBe(false);
      expect(brain.calculatorGroundingEnabled).toBe(false);
      expect(W.crc32("123456789")).toBe(0xcbf43926);
      expect(W.crc32("Ā")).not.toBe(W.crc32("\0"));
      const storage = new W.MemoryStorage();
      expect((await W.saveState(storage, "k", { a: 1 },
        { maxBytes: NaN })).ok).toBe(true);
      expect((await W.saveState(storage, "k", { a: 1 },
        { maxBytes: "bogus" })).ok).toBe(true);
      expect((await W.saveState(storage, "k", { a: 1 },
        { maxBytes: 1 })).ok).toBe(false);
      await storage.set("__proto__", "v");
      expect(await storage.get("__proto__")).toBe("v");
      await storage.remove("__proto__");
      expect(await storage.get("__proto__")).toBeNull();
      expect(({} as any).polluted).toBeUndefined();
    });

  it("normalizeTargets proto names, string data rejected", () => {
    const ok = W.normalizeTargets([
      { name: "__proto__", kind: "vector", data: [1, 2] },
      { name: "constructor", kind: "vector", data: [3] },
    ]);
    expect(ok.map((t: any) => t.name))
      .toEqual(["__proto__", "constructor"]);
    expect(() => W.normalizeTargets([
      { name: "__proto__", data: [1] },
      { name: "__proto__", data: [2] },
    ])).toThrow();
    expect(() => W.normalizeTargets(
      [{ name: "t", data: "123" }])).toThrow();
    expect(() => W.normalizeTargets(
      [{ name: "t", data: [1, null] }])).toThrow();
    expect(() => W.normalizeTargets(
      [{ name: "t", data: ["0.5"] }])).toThrow();
  });

  it("operator NaN guards", () => {
    const delta = new Float32Array([3, 4]);
    expect(W.projectDelta(delta, NaN).norm).toBe(0);
    expect([...delta]).toEqual([0, 0]);
    const delta2 = new Float32Array([NaN, 1]);
    W.projectDelta(delta2, 10);
    expect([...delta2]).toEqual([0, 1]);
    for (const logits of [[NaN, 1, 2], [Infinity, 1],
      [NaN, NaN], [-Infinity, -Infinity]]) {
      const out = W.softmax(logits);
      expect([...out].every(Number.isFinite)).toBe(true);
      expect([...out].reduce((a, v) => a + v, 0)).toBeCloseTo(1, 6);
    }
    expect(() => W.pruneWeights(new Float32Array([1, 2]),
      { threshold: NaN })).toThrow();
    const imp = W.importanceScores(
      { data: new Float32Array([NaN, 2]) });
    expect([...imp].every(Number.isFinite)).toBe(true);
  });

  it("DEFAULTS and DISCLOSURES are frozen", () => {
    expect(Object.isFrozen(W.DEFAULTS)).toBe(true);
    expect(Object.isFrozen(W.DISCLOSURES)).toBe(true);
    expect(() => { W.DEFAULTS.branchBudget = 99; }).toThrow();
    expect(W.DEFAULTS.branchBudget).toBe(0.35);
  });
});

describe("batch A8: brain cache freshness + chimera current input", () => {
  it("reasoning cache key includes brain state; report cloned", () => {
    const brain = new AI.Brain(
      { reasoningConfig: R.tinyConfig() });
    const d1 = brain.process("what is 17 + 25", true);
    const calls1 = brain.reasoningCore.calls;
    d1.reasoning.preset = "mutated";
    const d2 = brain.process("what is 17 + 25", true);
    // Same query + relevant state: cache hit, but the report
    // object handed out is a clone, never the cached object.
    expect(brain.reasoningCore.calls).toBe(calls1);
    expect(d2.reasoning).not.toBe(d1.reasoning);
    expect(d2.reasoning.preset).not.toBe("mutated");
    expect(brain.lastReasoning.report.preset).not.toBe("mutated");
  });

  it("chimera train uses the current input, not a stale stream", () => {
    const c = new AI.ChimeraLayer({});
    const a = new Float32Array(32).fill(0.9);
    const b = new Float32Array(32).fill(-0.4);
    c.step(a);
    const streamA = Float32Array.from(c._lastStream);
    c.train(b, new Float32Array(32).fill(0.1), { lr: 0.05 });
    expect(Array.from(c._lastInput)).toEqual(Array.from(b));
    expect(Array.from(c._lastStream)).not.toEqual(
      Array.from(streamA));
  });
});

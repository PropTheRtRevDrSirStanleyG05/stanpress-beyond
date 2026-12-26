// @ts-nocheck — indexes into untyped JS module results
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { describe, expect, it } from "vitest";
import { normalizeChimeraMode, personaConfigScript } from "../stanpressAi";

// Full Chimera+TITANs (Stanley, 2026-12-25): composed gated branch
// mix in core, wired into every answer; Titans full-MLP write with
// MAC/MAG/MAL; LIV/TTT-E2E unseeded mechanisms; SuLoRA trained from
// verified traces; KEIMBRN1 chimera-tail persistence.
const assetsDir = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../wordpress/plugins/stanpress-ai/assets",
);
function load(files: string[]): any {
  const sandbox: Record<string, unknown> = {
    console, TextEncoder, TextDecoder, setTimeout, performance,
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  for (const f of files) {
    vm.runInContext(readFileSync(join(assetsDir, f), "utf8"), sandbox);
  }
  return sandbox;
}
const S = load(["stanpress-ai.js", "stanpress-ai-ml.js", "stanpress-ai-extra.js"]);
const AI = S.StanPressAI;
const ML = S.StanPressAIML;
const X = S.StanPressAIExtra;

const mse = (a: ArrayLike<number>, b: ArrayLike<number>) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += (a[i] - b[i]) ** 2;
  return s / a.length;
};
const norm = (a: ArrayLike<number>) => Math.hypot(...Array.from(a as any));

describe("chimera: wiring on every answer", () => {
  it("Brain.process runs all 8 branches, weights sum to 1", () => {
    const brain = new AI.Brain();
    const d = brain.process("what is the capital of france", true);
    expect(d.chimera.enabled).toBe(true);
    expect(d.chimera.calls).toBe(1);
    expect(Object.keys(d.chimera.weights).sort()).toEqual(
      [...AI.CHIMERA_BRANCHES].sort());
    const sum = Object.values(d.chimera.weights)
      .reduce((a: number, b: number) => a + b, 0);
    expect(sum).toBeCloseTo(1, 5);
    for (const name of AI.CHIMERA_BRANCHES) {
      expect(brain.chimera.branches[name === "titans" ? "liv" : name])
        .toBeDefined();
    }
    expect(brain.chimera.branches.ttt.scalars[3]).toBe(1); // TTT updates
    expect([...d.latent].every(Number.isFinite)).toBe(true);
    const d2 = brain.process("and the eiffel tower?", true);
    expect(d2.chimera.calls).toBe(2);
    expect(d2.chimera.trainCalls).toBe(2);
  });

  it("retrieval answer AND honest decline both run Chimera", () => {
    const kb = new AI.KnowledgeBase({
      version: 1,
      chunks: [{
        url: "a", title: "Paris", source: "site",
        text: "Paris is the capital of France. It has the Eiffel Tower.",
      }],
    });
    const hit = kb.answer("What is the capital of France?");
    expect(hit.answered).toBe(true);
    expect(hit.chimera.calls).toBe(1);
    const miss = kb.answer("zzzqqq unknown topic xyzzy");
    expect(miss.answered).toBe(false);
    expect(miss.chimera.calls).toBe(2);
  });

  it("MlBrain.finalizeAnswer runs Chimera into the DEQ bottleneck", () => {
    const brain = new ML.MlBrain();
    const out = brain.finalizeAnswer(
      "what is the capital of france", "Paris", "retrieval", 0.9);
    expect(out.chimera.enabled).toBe(true);
    expect(out.chimera.calls).toBe(1);
    expect(out.attribution).toContain("chimera=mal/");
    const out2 = brain.finalizeAnswer("capital?", "Paris", "retrieval", 0.9);
    expect(out2.chimera.calls).toBe(2);
  });

  it("chimera can be disabled by config; mode normalizes", () => {
    const off = new AI.Brain({ chimera: false });
    expect(off.process("hello", true).chimera.enabled).toBe(false);
    expect(AI.normalizeChimeraMode("MAC")).toBe("mac");
    expect(AI.normalizeChimeraMode("bogus")).toBe("mal");
    expect(normalizeChimeraMode("mag")).toBe("mag");
    expect(personaConfigScript(
      { personaName: "Ada", personaVoice: "" },
      { chimeraMode: "mac" })).toContain('"chimeraMode":"mac"');
  });
});

describe("titans: full MLP write, recall, gate, forgetting, modes", () => {
  it("write updates w1 AND w2 + biases; surprise falls; recall holds under interference", () => {
    const t = new AI.TitansMemory();
    const x = AI.bundle("capital of france");
    const y = AI.bundle("paris");
    const w1Before = Array.from(t.w1);
    const b2Before = Array.from(t.b2);
    const first = t.write(x, y, 0);
    let last = first;
    for (let i = 0; i < 40; i++) last = t.write(x, y, 0);
    expect(last).toBeLessThan(first);
    expect(w1Before.some((v, i) => v !== t.w1[i])).toBe(true);
    expect(b2Before.some((v, i) => v !== t.b2[i])).toBe(true);
    const recallBefore = mse(t.read(x), y);
    expect(recallBefore).toBeLessThan(first);
    // Interference: write other associations, recall must survive.
    for (const [q, a] of [["capital of germany", "berlin"],
      ["capital of italy", "rome"], ["capital of spain", "madrid"]]) {
      for (let i = 0; i < 10; i++) t.write(AI.bundle(q), AI.bundle(a), 0);
    }
    expect(mse(t.read(x), y)).toBeLessThan(first);
    expect(t.surpriseEma).toBeGreaterThan(0);
    expect(norm(t.persistentMean())).toBeGreaterThan(0);
  });

  it("surprise gate skips predictable writes", () => {
    const t = new AI.TitansMemory();
    t.write(AI.bundle("a"), AI.bundle("b"), 1.0);
    expect(t.skipped).toBe(1);
    expect(t.updates).toBe(0);
  });

  it("MAC/MAG/MAL modes all run and differ", () => {
    const x = AI.bundle("capital of france");
    const outs: Record<string, number[]> = {};
    for (const mode of ["mac", "mag", "mal"]) {
      const c = new AI.ChimeraLayer({ mode });
      const r = c.step(x);
      expect(r.mode).toBe(mode);
      expect(norm(r.output)).toBeGreaterThan(0.05);
      expect([...r.output].every(Number.isFinite)).toBe(true);
      outs[mode] = Array.from(r.output);
    }
    expect(mse(outs.mac, outs.mal)).toBeGreaterThan(0);
    expect(mse(outs.mag, outs.mal)).toBeGreaterThan(0);
  });

  it("chimera output trains toward target (ablation: no-train stays worse)", () => {
    const x = AI.bundle("capital of france");
    const y = AI.bundle("paris");
    const trained = new AI.ChimeraLayer({ mode: "mal" });
    const frozen = new AI.ChimeraLayer({ mode: "mal" });
    let first = 0;
    for (let i = 0; i < 40; i++) {
      const r = trained.step(x);
      if (i === 0) first = mse(r.output, y);
      trained.train(x, y, { lr: 0.1, gate: 0 });
      frozen.step(x);
    }
    const trainedErr = mse(trained.step(x).output, y);
    const frozenErr = mse(frozen.step(x).output, y);
    expect(trainedErr).toBeLessThan(first);
    expect(trainedErr).toBeLessThan(frozenErr);
  });
});

describe("chimera branches: LIV / TTT-E2E / SuLoRA / ROSA / JEPA", () => {
  it("LIV state is input-varying and trains toward target", () => {
    const liv = new AI.LivBranch(0);
    const x = AI.bundle("alpha"), y = AI.bundle("beta");
    const a = liv.step(x);
    liv.reset();
    const b = liv.step(AI.bundle("gamma delta epsilon"));
    expect(mse(a, b)).toBeGreaterThan(0);
    let first = 0, last = 0;
    liv.reset();
    for (let i = 0; i < 40; i++) {
      liv.step(x);
      const e = liv.train(x, y, 0.5);
      if (i === 0) first = e;
      last = e;
    }
    expect(last).toBeLessThan(first * 0.5);
  });

  it("TTT-E2E inner loop cuts prediction error on repeated support", () => {
    const ttt = new AI.TttBranch(0);
    const x = AI.bundle("capital of france");
    const before = ttt.predictionError(x);
    for (let i = 0; i < 10; i++) ttt.step(x);
    expect(ttt.predictionError(x)).toBeLessThan(before * 0.1);
    expect(ttt.scalars[3]).toBe(10);
  });

  it("SuLoRA is identity before training, non-identity + routed after", () => {
    const su = new AI.SuLoraBranch(0);
    const x = AI.bundle("capital of france");
    const y = AI.bundle("paris");
    expect(su.subspaceNorm()).toBe(0);
    expect(norm(su.step(x))).toBe(0);
    const residual = y.map((v: number, i: number) => v - x[i]);
    let first = 0, last = 0;
    for (let i = 0; i < 60; i++) {
      const e = su.train(x, residual, 0.5);
      if (i === 0) first = e;
      last = e;
    }
    expect(last).toBeLessThan(first * 0.01);
    expect(su.subspaceNorm()).toBeGreaterThan(0);
    expect(norm(su.step(x))).toBeGreaterThan(0.1);
    expect(su._cache.selected).toHaveLength(su.rank);
    const probSum = su._cache.probs.reduce((a: number, b: number) => a + b, 0);
    expect(probSum).toBeCloseTo(1, 5);
  });

  it("verified traces train SuLoRA through TeacherDistiller", () => {
    const brain = new ML.MlBrain();
    brain.finalizeAnswer("capital?", "Paris", "retrieval", 0.9);
    const before = brain.core.chimera.branches.sulora.subspaceNorm();
    brain.ensureTeacher().ingest({
      prompt: "what is the capital city of france",
      response: "Paris", verified: true,
    });
    expect(brain.core.chimera.branches.sulora.subspaceNorm())
      .toBeGreaterThan(before);
    // Unverified traces never train.
    const mid = brain.core.chimera.branches.sulora.subspaceNorm();
    expect(brain.ensureTeacher().ingest({
      prompt: "x", response: "y", verified: false,
    })).toBe(false);
    expect(brain.core.chimera.branches.sulora.subspaceNorm()).toBe(mid);
  });

  it("ROSA pattern codes learn a repeating sequence; JEPA energy falls", () => {
    const rosa = new AI.RosaBranch(0);
    const seq = ["alpha beta", "gamma delta"];
    const errs: number[] = [];
    for (let rep = 0; rep < 20; rep++) {
      for (const s of seq) {
        const v = AI.bundle(s);
        rosa.step(v);
        errs.push(rosa.train(v, v, 0.5));
      }
    }
    expect(errs[errs.length - 1]).toBeLessThan(errs[0] * 0.2);
    expect(rosa.nextBitProb(0)).toBeGreaterThanOrEqual(0);
    expect(rosa.nextBitProb(0)).toBeLessThanOrEqual(1);

    // JEPA is a first-class Chimera branch (Stanley 2026-12-25):
    // context encoder + EMA target encoder + predictor + SIGReg.
    const jepa = new AI.JepaBranch(0);
    const seq4 = ["alpha beta", "gamma delta", "epsilon zeta", "eta theta"]
      .map((t) => AI.bundle(t));
    const early: number[] = [], late: number[] = [];
    for (let rep = 0; rep < 60; rep++) {
      for (const v of seq4) {
        jepa.step(v);
        if (rep < 3) early.push(jepa._cache.energy);
        if (rep >= 57) late.push(jepa._cache.energy);
      }
    }
    const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
    expect(avg(late)).toBeLessThan(avg(early) * 0.2);
    const stats = jepa.latentStats();
    expect(stats.steps).toBe(240);
    // Anti-collapse: prediction latent keeps real variance, mean ~0.
    expect(stats.predVariance).toBeGreaterThan(0.01);
    expect(stats.predVariance).toBeLessThan(1);
    expect(stats.predMeanAbs).toBeLessThan(0.1);
    expect(Number.isFinite(stats.sigreg)).toBe(true);
    // EMA target encoder tracks context encoder but is not identical.
    expect(mse(jepa.targetW, jepa.contextW)).toBeGreaterThan(0);
    expect(mse(jepa.targetW, jepa.contextW)).toBeLessThan(0.1);
    // Runs per answer with nonzero mix weight; Plugins toggle works.
    const brain = new AI.Brain();
    const d = brain.process("what is the capital of france", true);
    expect(d.chimera.jepaEnabled).toBe(true);
    expect(d.chimera.weights.jepa).toBeGreaterThan(0);
    expect(d.chimera.jepa.steps).toBeGreaterThanOrEqual(1);
    const off = new AI.Brain({ jepaEnabled: false });
    expect(off.process("capital?", true).chimera.weights.jepa).toBe(0);
  });

  it("State Matrix + Gated DeltaNet branches carry state across steps", () => {
    const x = AI.bundle("alpha beta gamma");
    const sm = new AI.StateMatrixBranch(0);
    const smOut1 = sm.step(x);
    const smOut2 = sm.step(x);
    expect(mse(smOut1, smOut2)).toBeGreaterThan(0); // state evolved
    const gd = new AI.GatedDeltaBranch(0);
    let gdOut = gd.step(x);
    for (let i = 0; i < 20; i++) gdOut = gd.step(x);
    expect(norm(gdOut)).toBeGreaterThan(norm(new AI.GatedDeltaBranch(0).step(x)));
  });
});

describe("chimera persistence", () => {
  it("serializePack/loadPack round-trips mode, counters, SuLoRA, Titans", () => {
    const c = new AI.ChimeraLayer({ mode: "mac" });
    const x = AI.bundle("capital of france"), y = AI.bundle("paris");
    c.trainVerified(x, y);
    const pack = c.serializePack();
    const restored = new AI.ChimeraLayer({});
    restored.loadPack(pack);
    expect(restored.mode).toBe("mac");
    expect(restored.scalars[0]).toBe(c.scalars[0]);
    expect(restored.branches.sulora.subspaceNorm())
      .toBeCloseTo(c.branches.sulora.subspaceNorm(), 5);
    expect(restored.titans.updates).toBe(c.titans.updates);
    expect(mse(restored.titans.read(x), c.titans.read(x))).toBeCloseTo(0, 8);
    expect(() => restored.loadPack(new Float32Array(4)))
      .toThrow("chimera pack version unsupported");
  });

  it("KEIMBRN1 chimera tail round-trips; pre-Chimera states still load", () => {
    const brain = new ML.MlBrain();
    brain.ensureTeacher().ingest({
      prompt: "what is the capital city of france",
      response: "Paris", verified: true,
    });
    brain.finalizeAnswer("capital?", "Paris", "retrieval", 0.9);
    const bytes = brain.saveState();
    expect(new TextDecoder().decode(bytes.subarray(0, 8))).toBe("KEIMBRN1");
    const restored = new ML.MlBrain();
    restored.loadState(bytes);
    expect(restored.core.chimera.scalars[0])
      .toBe(brain.core.chimera.scalars[0]);
    expect(restored.core.chimera.branches.sulora.subspaceNorm())
      .toBeCloseTo(brain.core.chimera.branches.sulora.subspaceNorm(), 5);
    expect(restored.core.titans.updates).toBe(brain.core.titans.updates);

    // Legacy state without the tail (serialize without chimeraPack).
    const legacy = ML.serializeBrainState({
      titansW2: Array.from(brain.core.titans.w2),
      esnReadout: Array.from(brain.core.esn.readout),
      teacher: [], negativeActions: [], skills: {},
      calibrationBins: [], discourseEntities: [], finalizedAnswers: 3,
    });
    const legacyBrain = new ML.MlBrain();
    const state = legacyBrain.loadState(legacy);
    expect(state.finalizedAnswers).toBe(3);
    expect(state.chimeraPack).toEqual([]);
  });

  it("UnifiedSession blobs carry real Chimera/TTT/JEPA state", () => {
    const s = new X.UnifiedSession("s1", "orion");
    const attr = s.absorbChimera("Paris is the capital of France");
    expect(attr.calls).toBe(1);
    expect(s.tttUpdates).toBe(1);
    expect(s.chimera.length).toBeGreaterThan(100000);
    expect(s.tttBlob.length).toBeGreaterThan(10000);
    expect(s.jepaBlob.length).toBeGreaterThan(1000);
    const loaded = X.UnifiedSession.fromBytes(s.toBytes());
    const layer = loaded.restoreChimera();
    expect(layer.scalars[0]).toBe(1);
    expect(loaded.absorbChimera("The Eiffel Tower is in Paris").calls).toBe(2);
  });
});

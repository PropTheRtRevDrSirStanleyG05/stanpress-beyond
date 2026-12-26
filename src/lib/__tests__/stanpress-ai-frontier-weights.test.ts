// @ts-nocheck — indexes into untyped JS module results
import { readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

// Frontier-gap: Weight-Space Editor/Maximizer (Stanley
// 2026-12-25). Fixture/unit evidence only — held-out verified
// curriculum/canary fixtures, NO benchmark suite (protocol:
// pre-memory preset Off, post-memory preset 9B, only when
// Stanley orders benchmarking). Worker path is exercised with
// an injected fake worker; a real browser Worker + IndexedDB
// need real-browser validation.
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
  "stanpress-ai-reasoning.js",
  "stanpress-ai-frontier-training.js",
  "stanpress-ai-frontier-weights.js",
]);
const W = S.StanPressAIFrontierWeights;
const R = S.StanPressAIReasoningCore;
const tick = (ms = 10) => new Promise((r) => setTimeout(r, ms));

/* Known-optimum fixture: held-out score is negative squared
 * distance to a known optimum over two targets (a reasoning-
 * residual-shaped matrix + a SuLoRA router vector); canary is
 * the same distance on a disjoint coordinate subset. Any gain
 * is therefore measured, from edits alone. */
function optimumFixture(canarySign = 1) {
  const optA = Float32Array.from({ length: 24 }, (_, i) =>
    Math.sin(i * 1.7) * 0.6);
  const optB = Float32Array.from({ length: 8 }, (_, i) =>
    Math.cos(i * 2.3) * 0.5);
  const targets = [
    { name: "reasoning-residual-U", kind: "reasoning-residual",
      rows: 6, cols: 4, data: new Float32Array(24) },
    { name: "sulora-router", kind: "sulora-router", expert: 0,
      data: new Float32Array(8) },
  ];
  const opts = [optA, optB];
  const evaluator = (view: any) => {
    let score = 0, canary = 0;
    view.forEach((t: any, ti: number) => {
      for (let i = 0; i < t.data.length; i++) {
        const d = t.data[i] - opts[ti][i];
        score -= d * d;
        if (i % 3 === 0) {
          const cd = t.data[i] - canarySign * opts[ti][i];
          canary -= cd * cd;
        }
      }
    });
    return { score, canary };
  };
  evaluator.gradient = (view: any) => view.map((t: any, ti: number) => ({
    name: t.name,
    data: Float32Array.from(t.data, (v: number, i: number) =>
      -2 * (v - opts[ti][i])),
  }));
  return { targets, evaluator, opts };
}
const f32b64 = (arr: Float32Array) =>
  Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength)
    .toString("base64");

describe("frontier weights: module + settings", () => {
  it("lazy asset exists, disclosures true, defaults normalize", () => {
    const bytes = statSync(join(assetsDir,
      "stanpress-ai-frontier-weights.js")).size;
    console.log(`frontier-weights lazy asset bytes=${bytes}`);
    expect(bytes).toBeGreaterThan(10000);
    // Lazy chat-open module; grew with Chimera Memory Layer
    // weight programming (2026-12-25), still far under the
    // static-host per-file limit.
    expect(bytes).toBeLessThan(112 * 1024);
    expect(W.DISCLOSURE).toContain("never harvested");
    expect(W.DISCLOSURES.clientSideOnly).toBe(true);
    expect(W.DISCLOSURES.serverExecution).toBe(false);
    expect(W.DISCLOSURES.gguf).toBe(false);
    expect(W.DISCLOSURES.seed).toBe(false);
    expect(W.DEFAULTS.enabled).toBe(true);
    const n = W.normalizeSettings({ maxEvaluations: 999999999,
      maxDeltaNorm: -5, populationSize: 1 });
    expect(n.maxEvaluations).toBeLessThanOrEqual(100000);
    expect(n.maxDeltaNorm).toBeGreaterThan(0);
    expect(n.populationSize).toBeGreaterThanOrEqual(2);
    expect(W.normalizeSettings().maxEvaluations)
      .toBe(W.DEFAULTS.maxEvaluations);
  });

  it("disabled settings: no evaluations, weights untouched", () => {
    const { targets, evaluator } = optimumFixture();
    const before = targets.map((t) => Array.from(t.data));
    const res = W.optimizeWeights(targets, { evaluator,
      settings: { enabled: false } });
    expect(res.committed).toBe(false);
    expect(res.evaluations).toBe(0);
    expect(targets.map((t) => Array.from(t.data))).toEqual(before);
  });
});

describe("frontier weights: edit operators", () => {
  it("per-row scaling + scalar scaling, input not mutated", () => {
    const data = new Float32Array([1, 2, 3, 4, 5, 6]);
    const scaled = W.scaleWeights(data, [2, 0.5], 2, 3);
    expect(Array.from(scaled)).toEqual([2, 4, 6, 2, 2.5, 3]);
    expect(Array.from(data)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(Array.from(W.scaleWeights(data, 3)))
      .toEqual([3, 6, 9, 12, 15, 18]);
  });

  it("low-rank delta has the claimed rank (minors vanish)", () => {
    const rng = W.mulberry32(42);
    const lr = W.makeLowRankDelta(6, 5, 1, rng, 0.3);
    expect(lr.rank).toBe(1);
    const d = lr.delta;
    for (let i = 0; i < 5; i++) {
      for (let j = 0; j < 4; j++) {
        const minor = d[i * 5 + j] * d[(i + 1) * 5 + j + 1] -
          d[i * 5 + j + 1] * d[(i + 1) * 5 + j];
        expect(Math.abs(minor)).toBeLessThan(1e-6);
      }
    }
    const u = [new Float32Array([1, 0, 2]), new Float32Array([0, 1, 1])];
    const v = [new Float32Array([3, 4]), new Float32Array([5, 6])];
    const lr2 = W.lowRankDelta(3, 2, u, v);
    expect(Array.from(lr2.delta)).toEqual([3, 4, 5, 6, 11, 14]);
    expect(() => W.lowRankDelta(3, 2, u, [v[0]])).toThrow();
  });

  it("ternary threshold tuning beats fixed thresholds", () => {
    const rng = W.mulberry32(9);
    const data = Float32Array.from({ length: 400 }, () =>
      (rng() - 0.5) * 2 + (rng() < 0.1 ? 2 : 0));
    const tuned = W.tuneTernaryThreshold(data);
    expect(tuned.mse).toBeLessThanOrEqual(
      W.ternaryQuantize(data, 0).mse + 1e-12);
    expect(tuned.mse).toBeLessThanOrEqual(
      W.ternaryQuantize(data, 1.5).mse + 1e-12);
    for (const c of tuned.codes) expect([-1, 0, 1]).toContain(c);
    expect(tuned.sparsity).toBeGreaterThan(0);
    expect(tuned.sparsity).toBeLessThan(1);
    console.log(`ternary tuned threshold=${tuned.threshold.toFixed(4)} ` +
      `mse=${tuned.mse.toFixed(5)} sparsity=${tuned.sparsity.toFixed(3)}`);
  });

  it("pruning sparsity + smallest magnitudes zeroed", () => {
    const data = Float32Array.from({ length: 100 }, (_, i) => i + 1);
    const p = W.pruneWeights(data, { fraction: 0.3 });
    expect(p.prunedCount).toBeGreaterThanOrEqual(28);
    expect(p.prunedCount).toBeLessThanOrEqual(34);
    expect(p.sparsity).toBeCloseTo(p.prunedCount / 100, 6);
    expect(p.pruned[0]).toBe(0);
    expect(p.pruned[99]).toBe(100);
    expect(data[0]).toBe(1); // input untouched
  });

  it("task-vector arithmetic: add/subtract/scale/merge", () => {
    const a = new Float32Array([1, 2]);
    const b = new Float32Array([3, -1]);
    expect(Array.from(W.taskVectorArithmetic(null, [a, b], [1, 1], "add")))
      .toEqual([4, 1]);
    expect(Array.from(
      W.taskVectorArithmetic(null, [a, b], [1, 1], "subtract")))
      .toEqual([-2, 3]);
    expect(Array.from(
      W.taskVectorArithmetic(new Float32Array([10, 10]), [a], [2], "add")))
      .toEqual([12, 14]);
    const merged = W.taskVectorArithmetic(null, [a, b], [1, 3], "merge");
    expect(merged[0]).toBeCloseTo(0.25 * 1 + 0.75 * 3, 6);
    expect(merged[1]).toBeCloseTo(0.25 * 2 + 0.75 * -1, 6);
  });

  it("SuLoRA router/subspace edit; softmax renormalizes", () => {
    const router = new Float32Array([0.1, -0.2, 0.3, 0.4, -0.1, 0.2]);
    const sub = new Float32Array(12).fill(0.05);
    const edit = W.suloraEdit(router, sub, { experts: 2,
      temperature: 0.5, expertShift: [0.2, -0.1],
      subspaceScale: 0.05, dim: 6, seed: 3 });
    expect(edit.router[0]).toBeCloseTo(0.1 / 0.5 + 0.2, 6);
    expect(edit.router[3]).toBeCloseTo(0.4 / 0.5 - 0.1, 6);
    expect(edit.deltaNorm).toBeGreaterThan(0);
    const probs = W.softmax(edit.router);
    const sum = Array.from(probs).reduce((x, y) => x + y, 0);
    expect(sum).toBeCloseTo(1, 6);
    expect(router[0]).toBeCloseTo(0.1, 6); // untouched
  });

  it("activation-guided importance selects edit coordinates", () => {
    const target = { name: "t", kind: "vector",
      data: new Float32Array([0.1, 0.1, 0.1, 0.1]),
      activations: new Float32Array([1, 0.01, 0.5, 0.01]),
      gradients: new Float32Array([2, 1, 0.1, 1]) };
    const imp = W.importanceScores(target);
    expect(imp[0]).toBeCloseTo(1, 6); // |2*1| is max
    expect(imp[1]).toBeLessThan(imp[2]);
    const sel = W.selectCoordinates(
      W.normalizeTargets([target]), 2);
    expect(sel.total).toBe(2);
    expect(Array.from(sel.coords[0].indices)).toContain(0);
    expect(Array.from(sel.coords[0].indices)).not.toContain(3);
  });
});

describe("frontier weights: measured held-out gain + gate", () => {
  it("evolutionary + gradient search gains from edits alone", () => {
    const { targets, evaluator, opts } = optimumFixture();
    const t0 = performance.now();
    const res = W.optimizeWeights(targets, { evaluator,
      settings: { maxEvaluations: 400, maxMs: 20000,
        maxDeltaNorm: 5, populationSize: 14, seed: 1234 } });
    const ms = performance.now() - t0;
    console.log(`known-optimum gain: objective ` +
      `${res.objectiveBefore.toFixed(4)} -> ` +
      `${res.objectiveAfter.toFixed(4)} ` +
      `(improvement ${res.improvement.toFixed(4)}), ` +
      `canary ${res.canaryBefore.toFixed(4)} -> ` +
      `${res.canaryAfter.toFixed(4)}, evals=${res.evaluations}, ` +
      `generations=${res.generations}, ` +
      `deltaNorm=${res.deltaNorm.toFixed(3)}, ms=${ms.toFixed(1)}`);
    expect(res.committed).toBe(true);
    expect(res.improvement).toBeGreaterThan(1);
    // most of the distance to the known optimum is closed
    expect(res.objectiveAfter).toBeGreaterThan(
      res.objectiveBefore * 0.25);
    expect(res.canaryAfter).toBeGreaterThanOrEqual(
      res.canaryBefore - 0.01);
    expect(res.deltaNorm).toBeLessThanOrEqual(5 + 1e-6);
    // live weights actually moved toward the optimum
    let dist = 0;
    targets.forEach((t, ti) => {
      for (let i = 0; i < t.data.length; i++) {
        dist += (t.data[i] - opts[ti][i]) ** 2;
      }
    });
    expect(dist).toBeLessThan(-res.objectiveBefore * 0.25);
    // proof trace completeness
    const trace = res.proofTrace;
    expect(trace.seed).toBe(1234);
    expect(trace.operators.length).toBeGreaterThan(1);
    expect(trace.edits.length).toBeGreaterThan(0);
    expect(trace.edits[0]).toHaveProperty("operator");
    expect(trace.edits[0]).toHaveProperty("deltaNorm");
    expect(trace.objectiveBefore).toBeCloseTo(res.objectiveBefore, 9);
    expect(trace.objectiveAfter).toBeCloseTo(res.objectiveAfter, 9);
    expect(trace.snapshotHash).not.toBe(trace.finalHash);
    expect(typeof trace.crc).toBe("number");
    expect(trace.disclosures.local).toContain("never");
  });

  it("finite-difference path gains without an analytic gradient", () => {
    const { targets, evaluator } = optimumFixture();
    const bare = (view: any) => evaluator(view); // no .gradient
    const res = W.optimizeWeights(targets, { evaluator: bare,
      settings: { maxEvaluations: 600, maxMs: 20000,
        maxDeltaNorm: 5, populationSize: 12, seed: 77,
        finiteDifference: true, finiteDifferenceCoords: 16 } });
    console.log(`finite-difference gain: ` +
      `${res.objectiveBefore.toFixed(4)} -> ` +
      `${res.objectiveAfter.toFixed(4)}, evals=${res.evaluations}, ` +
      `operators=${res.proofTrace.operators.join(",")}`);
    expect(res.improvement).toBeGreaterThan(0.5);
    expect(res.committed).toBe(true);
    expect(res.proofTrace.operatorCounts["finite-difference"])
      .toBeGreaterThan(0);
  });

  it("deterministic: same seed, same result hash", () => {
    const run = () => {
      const { targets, evaluator } = optimumFixture();
      return W.optimizeWeights(targets, { evaluator,
        settings: { maxEvaluations: 150, maxDeltaNorm: 5,
          seed: 555 } });
    };
    const a = run(), b = run();
    expect(a.finalHash).toBe(b.finalHash);
    expect(a.objectiveAfter).toBe(b.objectiveAfter);
    expect(a.evaluations).toBe(b.evaluations);
  });

  it("canary regression -> byte-exact rollback, hash verified", () => {
    const { targets, evaluator } = optimumFixture(-1);
    const before = targets.map((t) => Array.from(t.data));
    const res = W.optimizeWeights(targets, { evaluator,
      settings: { maxEvaluations: 300, maxMs: 20000,
        maxDeltaNorm: 5, canaryTolerance: 0.001, seed: 31 } });
    console.log(`canary-regression: objective ` +
      `${res.objectiveBefore.toFixed(4)} -> ` +
      `${res.objectiveAfter.toFixed(4)}, canary ` +
      `${res.canaryBefore.toFixed(4)} -> ` +
      `${res.canaryAfter.toFixed(4)}, committed=${res.committed}`);
    expect(res.objectiveAfter).toBeGreaterThan(res.objectiveBefore);
    expect(res.canaryAfter).toBeLessThan(res.canaryBefore - 0.001);
    expect(res.committed).toBe(false);
    expect(res.rollbackVerified).toBe(true);
    expect(res.finalHash).toBe(res.snapshotHash);
    expect(targets.map((t) => Array.from(t.data))).toEqual(before);
  });

  it("budgets enforced: evaluations, delta norm, latency, RAM", () => {
    const f1 = optimumFixture();
    const r1 = W.optimizeWeights(f1.targets, {
      evaluator: f1.evaluator,
      settings: { maxEvaluations: 60, maxDeltaNorm: 0.05,
        seed: 5 } });
    expect(r1.evaluations).toBeLessThanOrEqual(60);
    expect(r1.candidateDeltaNorm).toBeLessThanOrEqual(0.05 + 1e-6);
    expect(r1.deltaNorm).toBeLessThanOrEqual(0.05 + 1e-6);

    const f2 = optimumFixture();
    const slow = (view: any) => ({ ...f2.evaluator(view),
      latencyMs: 9999 });
    const r2 = W.optimizeWeights(f2.targets, { evaluator: slow,
      settings: { maxEvaluations: 80, maxDeltaNorm: 5,
        latencyBudgetMs: 10, seed: 5 } });
    expect(r2.committed).toBe(false);
    expect(r2.rejected).toBeGreaterThan(0);
    expect(r2.rollbackVerified).toBe(true);

    const f3 = optimumFixture();
    const fat = (view: any) => ({ ...f3.evaluator(view),
      ramBytes: 10 ** 12 });
    const r3 = W.optimizeWeights(f3.targets, { evaluator: fat,
      settings: { maxEvaluations: 80, maxDeltaNorm: 5, seed: 5 } });
    expect(r3.committed).toBe(false);
    expect(r3.rejected).toBeGreaterThan(0);
    expect(r3.rollbackVerified).toBe(true);
  });

  it("default evaluator: frontier curriculum + synthetic fallback", () => {
    const ev = W.makeDefaultEvaluator({ seed: 2026 });
    expect(ev.source).toBe("frontier-training-curriculum");
    const { targets } = optimumFixture();
    const out = ev(targets.map((t) => ({ ...t })));
    expect(Number.isFinite(out.score)).toBe(true);
    expect(Number.isFinite(out.canary)).toBe(true);
    expect(out.heldOutTasks).toBeGreaterThan(0);

    const solo = load(["stanpress-ai-frontier-weights.js"]);
    const ev2 = solo.StanPressAIFrontierWeights
      .makeDefaultEvaluator({ seed: 2026 });
    expect(ev2.source).toBe("internal-synthetic-verified");
    expect(Number.isFinite(ev2(targets).score)).toBe(true);

    // gate invariant under the default objective, bounded evals
    const f = optimumFixture();
    const res = W.optimizeWeights(f.targets, {
      settings: { maxEvaluations: 200, maxMs: 20000,
        maxDeltaNorm: 1, seed: 2026 } });
    console.log(`default-evaluator session: ` +
      `${res.objectiveBefore.toFixed(5)} -> ` +
      `${res.objectiveAfter.toFixed(5)}, committed=${res.committed}, ` +
      `evals=${res.evaluations}, source=` +
      `${res.proofTrace.evaluatorSource}`);
    expect(res.evaluations).toBeLessThanOrEqual(200);
    if (res.committed) {
      expect(res.improvement).toBeGreaterThan(0);
    } else {
      expect(res.rollbackVerified).toBe(true);
    }
  });

  it("reasoning-core residual targets are editable in place", () => {
    const core = new R.ReasoningCore(R.tinyConfig());
    const targets = W.targetsFromReasoningCore(core);
    expect(targets.map((t) => t.name)).toEqual(
      ["reasoning-residual-U", "reasoning-residual-V"]);
    const opt = targets.map((t) =>
      Float32Array.from(t.data, (_, i) => Math.sin(i) * 0.05));
    const evaluator = (view: any) => {
      let score = 0;
      view.forEach((t: any, ti: number) => {
        for (let i = 0; i < t.data.length; i++) {
          score -= (t.data[i] - opt[ti][i]) ** 2;
        }
      });
      return { score, canary: score };
    };
    const res = W.optimizeWeights(targets, { evaluator,
      settings: { maxEvaluations: 300, maxMs: 20000,
        maxDeltaNorm: 2, maxCoordinates: 256, seed: 8 } });
    console.log(`reasoning-residual gain: ` +
      `${res.objectiveBefore.toFixed(4)} -> ` +
      `${res.objectiveAfter.toFixed(4)}, coords=` +
      `${res.proofTrace.coordinatesEdited}/` +
      `${res.proofTrace.totalWeights}`);
    expect(res.improvement).toBeGreaterThan(0);
    expect(res.committed).toBe(true);
    // committed edit is in the core's live residual arrays
    expect(core.readout.resU).toBe(targets[0].data);
  });
});

describe("frontier weights: session controller + worker honesty", () => {
  it("idle session: progress, pause/resume, commit", async () => {
    const { targets, evaluator } = optimumFixture();
    const progress: any[] = [];
    const session = W.createSession(targets, { evaluator,
      settings: { maxEvaluations: 250, maxMs: 20000,
        maxDeltaNorm: 5, seed: 99 },
      onProgress: (p: any) => progress.push(p) });
    const promise = session.start();
    expect(session.pause()).toBe(true);
    await tick(30);
    expect(session.state).toBe("paused");
    expect(session.resume()).toBe(true);
    const res = await promise;
    expect(session.state).toBe("done");
    expect(res.committed).toBe(true);
    expect(res.improvement).toBeGreaterThan(0);
    expect(res.path).toContain("main-thread-idle-fallback");
    expect(progress.length).toBeGreaterThan(0);
    expect(progress[progress.length - 1].evaluations)
      .toBeGreaterThan(0);
  });

  it("cancel rolls back byte-exact", async () => {
    const { targets, evaluator } = optimumFixture();
    const before = targets.map((t) => Array.from(t.data));
    const session = W.createSession(targets, { evaluator,
      settings: { maxEvaluations: 5000, maxMs: 60000,
        maxDeltaNorm: 5, seed: 99, chunkMs: 1 } });
    const promise = session.start();
    await tick(25);
    expect(session.cancel()).toBe(true);
    const res = await promise;
    expect(res.cancelled).toBe(true);
    expect(res.committed).toBe(false);
    expect(res.rollbackVerified).toBe(true);
    expect(targets.map((t) => Array.from(t.data))).toEqual(before);
  });

  it("worker path via injected factory; fallback labeled honestly",
    async () => {
      const { targets, evaluator, opts } = optimumFixture();
      let posted: any = null;
      const fakeWorker: any = {
        onmessage: null, onerror: null,
        postMessage(msg: any) {
          posted = msg;
          // worker "searches": returns half the optimum as delta
          const deltas = opts.map((opt, ti) => ({
            name: targets[ti].name,
            deltaB64: f32b64(Float32Array.from(opt, (v) => v * 0.5)),
          }));
          setTimeout(() => fakeWorker.onmessage(
            { data: { type: "result", deltas } }), 0);
        },
      };
      const session = W.createSession(targets, { evaluator,
        settings: { useWorker: true, maxDeltaNorm: 5, seed: 1 },
        workerFactory: () => fakeWorker,
        evaluatorSource: "(view) => ({ score: 0 })" });
      const res = await session.start();
      expect(posted.type).toBe("optimize");
      expect(res.path).toBe("worker");
      expect(res.committed).toBe(true);
      expect(res.improvement).toBeGreaterThan(0);

      const f2 = optimumFixture();
      const s2 = W.createSession(f2.targets, {
        evaluator: f2.evaluator,
        settings: { useWorker: true, maxEvaluations: 60,
          maxDeltaNorm: 5, seed: 1 } });
      const r2 = await s2.start();
      expect(r2.path).toContain("fallback");
      expect(r2.path).not.toBe("worker");
    });
});

describe("frontier weights: adapter + persistence integrity", () => {
  it("adapter delta export/import round-trip, sulora shape", () => {
    const { targets, evaluator } = optimumFixture();
    const base = W.snapshotTargets(W.normalizeTargets(targets));
    const res = W.optimizeWeights(targets, { evaluator,
      settings: { maxEvaluations: 250, maxDeltaNorm: 5, seed: 4 } });
    expect(res.committed).toBe(true);
    const adapter = W.exportAdapterDelta(targets, base,
      { siteId: "site-1", userId: "user-1",
        proofTrace: res.proofTrace });
    expect(adapter.magic).toBe("STANPRESS-FRONTIER-WEIGHTS-ADAPTER-1");
    expect(adapter.sulora.router).toBeTruthy();
    expect(adapter.suloraCarriesDeltas).toBe(true);
    expect(adapter.sizeBytes).toBe(
      Buffer.byteLength(JSON.stringify(adapter), "utf8"));

    const fresh = [
      { name: "reasoning-residual-U", kind: "reasoning-residual",
        rows: 6, cols: 4, data: new Float32Array(24) },
      { name: "sulora-router", kind: "sulora-router",
        data: new Float32Array(8) },
    ];
    const imp = W.importAdapterDelta(fresh,
      JSON.stringify(adapter), { siteId: "site-1" });
    expect(imp.ok).toBe(true);
    fresh.forEach((t, ti) => {
      for (let i = 0; i < t.data.length; i++) {
        expect(t.data[i]).toBeCloseTo(targets[ti].data[i], 6);
      }
    });
  });

  it("corrupt adapter import fails closed, targets unchanged", () => {
    const { targets, evaluator } = optimumFixture();
    const base = W.snapshotTargets(W.normalizeTargets(targets));
    W.optimizeWeights(targets, { evaluator,
      settings: { maxEvaluations: 150, maxDeltaNorm: 5, seed: 4 } });
    const adapter = W.exportAdapterDelta(targets, base, {});
    const fresh = [
      { name: "reasoning-residual-U", kind: "reasoning-residual",
        rows: 6, cols: 4, data: new Float32Array(24).fill(0.25) },
      { name: "sulora-router", kind: "sulora-router",
        data: new Float32Array(8).fill(-0.5) },
    ];
    const before = fresh.map((t) => Array.from(t.data));
    const tampered = JSON.parse(JSON.stringify(adapter));
    tampered.deltas[0].deltaB64 =
      (tampered.deltas[0].deltaB64[0] === "A" ? "B" : "A") +
      tampered.deltas[0].deltaB64.slice(1);
    expect(W.importAdapterDelta(fresh, tampered).ok).toBe(false);
    expect(W.importAdapterDelta(fresh,
      { ...adapter, magic: "nope" }).ok).toBe(false);
    expect(W.importAdapterDelta(fresh, adapter,
      { siteId: "other" }).ok).toBe(false);
    expect(W.importAdapterDelta(fresh, "not json").ok).toBe(false);
    expect(fresh.map((t) => Array.from(t.data))).toEqual(before);
  });

  it("persistence round-trip via injected storage, corrupt closed",
    async () => {
      const storage = new W.MemoryStorage();
      const state = { settings: W.normalizeSettings({ seed: 12 }),
        note: "session", values: [1, 2, 3] };
      const saved = await W.saveState(storage, "s1", state);
      expect(saved.ok).toBe(true);
      expect(saved.bytes).toBeGreaterThan(0);
      const loaded = await W.loadState(storage, "s1");
      expect(loaded.ok).toBe(true);
      expect(loaded.state).toEqual(state);

      await storage.set("s1", "{\"magic\":\"x\"}");
      const corrupt = await W.loadState(storage, "s1");
      expect(corrupt.ok).toBe(false);
      expect(corrupt.state).toBeNull();

      const sealed = W.sealState(state);
      await storage.set("s2", sealed.replace("session", "sessioX"));
      expect((await W.loadState(storage, "s2")).ok).toBe(false);

      const oversize = await W.saveState(storage, "big",
        { blob: "x".repeat(10000) }, { maxBytes: 1024 });
      expect(oversize.ok).toBe(false);

      // localStorage-like injected storage also works
      const lsMap: Record<string, string> = {};
      const ls = { getItem: (k: string) => lsMap[k] ?? null,
        setItem: (k: string, v: string) => { lsMap[k] = v; },
        removeItem: (k: string) => { delete lsMap[k]; } };
      expect((await W.saveState(ls, "k", state)).ok).toBe(true);
      expect((await W.loadState(ls, "k")).state).toEqual(state);
    });
});

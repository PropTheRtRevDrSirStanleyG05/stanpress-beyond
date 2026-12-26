// @ts-nocheck — indexes into untyped JS module results
import { readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { IDBFactory } from "fake-indexeddb";
import { describe, expect, it } from "vitest";
import { personaConfigScript } from "../stanpressAi";

// Chimera Memory Layer weight programming (Stanley 2026-12-25):
// the Weight-Space Editor explicitly optimizes every Chimera
// memory branch parameter in the core layer, per-branch delta
// budgets, memory-specific verified fixture objective + disjoint
// canary, snapshot/canary-gate/byte-exact rollback, proof trace,
// delta export/import + IndexedDB persistence. Fixture evidence
// only — NO benchmark suite (protocol: pre-memory preset Off,
// post-memory preset 9B, only when Stanley orders benchmarking).
// IndexedDB is exercised via fake-indexeddb; a real browser
// Worker + IndexedDB still need real-browser validation.
const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const assetsDir = join(root, "wordpress/plugins/stanpress-ai/assets");
function load(files: string[], extra: Record<string, unknown> = {}): any {
  const sandbox: Record<string, unknown> = {
    console, TextEncoder, TextDecoder, setTimeout, clearTimeout,
    performance, WebAssembly, atob, btoa, Buffer,
    indexedDB: new IDBFactory(),
    ...extra,
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  for (const f of files) {
    vm.runInContext(readFileSync(join(assetsDir, f), "utf8"), sandbox);
  }
  return sandbox;
}
const S = load([
  "stanpress-ai.js",
  "stanpress-ai-ml.js",
  "stanpress-ai-frontier-weights.js",
]);
const AI = S.StanPressAI;
const ML = S.StanPressAIML;
const W = S.StanPressAIFrontierWeights;

const packOf = (c: any) => Array.from(c.serializePack());
const TINY = {
  fixtureOptions: { pairs: 2, distractors: 2, chains: 1 },
  canaryFixtureOptions: { pairs: 2, distractors: 2, chains: 1 },
  writes: 1,
};

describe("chimera weights: parameter inventory", () => {
  it("every memory branch addressable; RMA/constants documented", () => {
    const c = new AI.ChimeraLayer({});
    const inv = W.chimeraBranchInventory(c);
    console.log(`chimera inventory dim=${inv.dim} ` +
      `totalParameters=${inv.totalParameters} ` +
      Object.entries(inv.branches).map(([b, v]: any) =>
        `${b}:${v.totalParameters}`).join(" "));
    expect(inv.dim).toBe(32);
    for (const b of W.CHIMERA_MEMORY_BRANCHES) {
      expect(inv.branches[b].present, b).toBe(true);
      expect(inv.branches[b].totalParameters, b).toBeGreaterThan(0);
      expect(inv.branches[b].excluded.length, b).toBeGreaterThan(0);
    }
    // RMA: no such branch in the plugin layer — documented, not faked.
    expect(inv.branches.rma.present).toBe(false);
    expect(inv.branches.rma.totalParameters).toBe(0);
    expect(inv.branches.rma.excluded[0].reason).toContain("KeimKern");
    // Titans eta/theta/alpha are code constants, not parameters.
    expect(inv.branches.titans.excluded.some((e: any) =>
      e.reason.includes("code constants"))).toBe(true);

    const targets = W.targetsFromChimera(c);
    expect(targets).toHaveLength(54);
    expect(targets.reduce((a: number, t: any) =>
      a + t.data.length, 0)).toBe(inv.totalParameters);
    const names = targets.map((t: any) => t.name);
    for (const required of [
      "chimera.stateMatrix.keyW", "chimera.stateMatrix.writeBias",
      "chimera.liv.tauInW", "chimera.ttt.projK", "chimera.ttt.eta",
      "chimera.sulora.basis", "chimera.sulora.router",
      "chimera.sulora.subspaces", "chimera.sulora.alpha",
      "chimera.rosa.codes", "chimera.gatedDelta.gateW",
      "chimera.titans.w1", "chimera.titans.w2",
      "chimera.titans.persistent", "chimera.jepa.contextW",
      "chimera.jepa.predW", "chimera.jepa.targetW",
      "chimera.gate.gateW", "chimera.gate.gateBias",
      "chimera.liv.gain", "chimera.titans.gain",
    ]) expect(names).toContain(required);
    // Live state / counters / optimizer state are never targets.
    for (const banned of [".state", ".counts", ".history",
      ".momentum", ".prev", ".scalars", ".w"]) {
      expect(names.some((n: string) => n.endsWith(banned)),
        banned).toBe(false);
    }
    // Matrix shapes are real (low-rank operators need them).
    const w1 = targets.find((t: any) =>
      t.name === "chimera.titans.w1");
    expect([w1.rows, w1.cols]).toEqual([64, 32]);
    const codes = targets.find((t: any) =>
      t.name === "chimera.rosa.codes");
    expect([codes.rows, codes.cols]).toEqual([256, 32]);
    const eta = targets.find((t: any) =>
      t.name === "chimera.ttt.eta");
    expect(eta.clamp).toEqual([0.05, 0.9]);
    expect(eta.data[0]).toBeCloseTo(0.35, 6);
    // Activation-guided importance inputs are attached.
    expect(targets.every((t: any) => t.activations &&
      t.gradients)).toBe(true);
    // Branch filter + Brain helper include Titans (previously missed).
    expect(W.targetsFromChimera(c, { branches: ["titans"] })
      .every((t: any) => t.branch === "titans")).toBe(true);
    const brain = new AI.Brain();
    brain.ensure();
    const brainNames = W.targetsFromBrain(brain)
      .map((t: any) => t.name);
    expect(brainNames).toContain("chimera.titans.w1");
    expect(brainNames).toContain("chimera.jepa.predW");
    const bytes = statSync(join(assetsDir,
      "stanpress-ai-frontier-weights.js")).size;
    console.log(`frontier-weights lazy asset bytes=${bytes}`);
    expect(bytes).toBeLessThan(112 * 1024);
  });
});

describe("chimera weights: per-branch operators + budgets", () => {
  it("all operators respect the per-branch budget, live untouched", () => {
    const c = new AI.ChimeraLayer({});
    const before = packOf(c);
    const gainsBefore = { ...c.branchGains };
    for (const branch of W.CHIMERA_MEMORY_BRANCHES) {
      for (const op of ["scale", "low-rank", "gate", "ternary",
        "prune", "gaussian"]) {
        const r = W.applyChimeraBranchEdit(c, branch, op,
          { seed: 7, budget: 0.2 });
        expect(r.branch, `${branch}/${op}`).toBe(branch);
        expect(r.branchDeltaNorm, `${branch}/${op}`)
          .toBeLessThanOrEqual(0.2 + 1e-6);
        expect(r.deltas.length).toBeGreaterThan(0);
        for (const d of r.deltas) {
          expect([...d.delta].every(Number.isFinite)).toBe(true);
        }
      }
    }
    const sulora = W.applyChimeraBranchEdit(c, "sulora", "sulora",
      { seed: 7, budget: 0.2 });
    expect(sulora.branchDeltaNorm).toBeLessThanOrEqual(0.2 + 1e-6);
    // Task-vector arithmetic per branch.
    const scaled = W.applyChimeraBranchEdit(c, "titans", "scale",
      { factor: 1.1, budget: 10 });
    const vectors: Record<string, any> = {};
    for (const d of scaled.deltas) vectors[d.name] = d.delta;
    const tv = W.applyChimeraBranchEdit(c, "titans", "task-vector",
      { vectors, coefficient: 0.5, budget: 10 });
    expect(tv.branchDeltaNorm)
      .toBeCloseTo(scaled.branchDeltaNorm * 0.5, 5);
    // Pure by default: nothing moved.
    expect(packOf(c)).toEqual(before);
    expect(c.branchGains).toEqual(gainsBefore);
    // Applied gate edit keeps scalar/gain clamps.
    const c2 = new AI.ChimeraLayer({});
    W.applyChimeraBranchEdit(c2, "ttt", "gate",
      { seed: 3, budget: 5, temperature: 0.05, shift: 5,
        apply: true });
    expect(c2.branches.ttt.scalars[2]).toBeLessThanOrEqual(0.9);
    expect(c2.branches.ttt.scalars[2]).toBeGreaterThanOrEqual(0.05);
    expect(c2.branchGains.ttt).toBeLessThanOrEqual(24);
    W.applyChimeraBranchEdit(c2, "sulora", "gate",
      { seed: 3, budget: 50, temperature: 0.05, shift: 50,
        apply: true });
    expect(c2.branches.sulora.alpha).toBeLessThanOrEqual(64);
    expect(() => W.applyChimeraBranchEdit(c, "rma", "scale"))
      .toThrow();
    expect(() => W.applyChimeraBranchEdit(c, "liv", "bogus"))
      .toThrow();
  });

  it("optimizer enforces branch budgets + coordinate caps", () => {
    const c = new AI.ChimeraLayer({});
    const res = W.optimizeChimeraMemory(c, {
      seed: 5, ...TINY,
      settings: { maxEvaluations: 48, maxMs: 120000,
        maxDeltaNorm: 1, branchBudget: 0.05,
        maxCoordinatesPerBranch: 64, populationSize: 8,
        seed: 5, finiteDifferenceCoords: 6 },
    });
    console.log(`budget session committed=${res.committed} ` +
      `objective ${res.objectiveBefore.toFixed(4)} -> ` +
      `${res.objectiveAfter.toFixed(4)} evals=${res.evaluations}`);
    for (const [b, v] of Object.entries<any>(res.branchDeltas)) {
      expect(v.candidateDeltaNorm, b).toBeLessThanOrEqual(0.05 + 1e-6);
      expect(v.coordinates, b).toBeLessThanOrEqual(64);
      expect(v.budget, b).toBe(0.05);
    }
    expect(res.candidateDeltaNorm).toBeLessThanOrEqual(1 + 1e-6);
    if (!res.committed) expect(res.rollbackVerified).toBe(true);
  }, 180000);
});

describe("chimera weights: memory objective", () => {
  it("components exact/deterministic, fixtures disjoint", () => {
    const c = new AI.ChimeraLayer({});
    const ev = W.makeChimeraMemoryEvaluator(c, { seed: 42 });
    const a = ev(null);
    const b = ev(null);
    console.log(`objective baseline score=${a.score.toFixed(4)} ` +
      `canary=${a.canary.toFixed(4)} components=` +
      JSON.stringify(a.components));
    expect(a.score).toBe(b.score);
    expect(a.components).toEqual(b.components);
    expect(a.source).toBe("chimera-memory-fixtures");
    const comp = a.components;
    for (const k of ["recallMse", "delayedMse", "hopMse",
      "contradictionMargin"]) {
      expect(Number.isFinite(comp[k]), k).toBe(true);
    }
    for (const k of ["recallExact", "delayedExact", "hopExact",
      "contradictionExact", "traceFidelity"]) {
      expect(comp[k], k).toBeGreaterThanOrEqual(0);
      expect(comp[k], k).toBeLessThanOrEqual(1);
    }
    expect(comp.traceFidelity).toBeGreaterThan(0.99);
    expect(W.CHIMERA_MEMORY_BRANCHES.concat(["titans"]))
      .toContain(comp.traceTopBranch);
    expect(a.score).toBeCloseTo(
      W.chimeraObjectiveScore(comp), 12);
    // Objective/canary fixture texts are disjoint.
    const held = new Set(Object.keys(ev.fixtures.texts));
    for (const t of Object.keys(ev.canaryFixtures.texts)) {
      expect(held.has(t)).toBe(false);
    }
    // Evaluation never touches the live layer.
    const before = packOf(c);
    ev(null);
    expect(packOf(c)).toEqual(before);
    // A destructive candidate scores worse (objective is real).
    const view = W.targetsFromChimera(c).map((t: any) => ({
      name: t.name, data: Float32Array.from(t.data,
        (v: number) => v * 3),
    }));
    expect(ev(view).score).toBeLessThan(a.score);
  }, 120000);
});

describe("chimera weights: sessions commit / rollback", () => {
  it("all-branch session commits with measured gain", () => {
    const c = new AI.ChimeraLayer({});
    const t0 = performance.now();
    const res = W.optimizeChimeraMemory(c, {
      seed: 42,
      fixtureOptions: { pairs: 4, distractors: 5, chains: 1 },
      settings: { maxEvaluations: 140, maxMs: 300000,
        maxDeltaNorm: 1, branchBudget: 0.35,
        maxCoordinatesPerBranch: 256, populationSize: 10,
        seed: 99, finiteDifferenceCoords: 10 },
    });
    const ms = performance.now() - t0;
    console.log(`all-branch session ms=${ms.toFixed(0)} ` +
      `objective ${res.objectiveBefore.toFixed(4)} -> ` +
      `${res.objectiveAfter.toFixed(4)} canary ` +
      `${res.canaryBefore.toFixed(4)} -> ` +
      `${res.canaryAfter.toFixed(4)} evals=${res.evaluations} ` +
      `committed=${res.committed}`);
    for (const [b, v] of Object.entries<any>(res.branchDeltas)) {
      console.log(`  branch ${b} deltaNorm=` +
        `${v.deltaNorm.toFixed(4)} budget=${v.budget} ` +
        `coords=${v.coordinates}`);
      expect(v.deltaNorm, b).toBeLessThanOrEqual(0.35 + 1e-6);
    }
    console.log(`components before=${JSON.stringify(res.componentsBefore)}`);
    console.log(`components after=${JSON.stringify(res.componentsAfter)}`);
    expect(res.committed).toBe(true);
    expect(res.improvement).toBeGreaterThan(0);
    expect(res.canaryAfter)
      .toBeGreaterThanOrEqual(res.canaryBefore - 0.01);
    expect(res.chimeraBranches.sort()).toEqual(
      [...W.CHIMERA_MEMORY_BRANCHES].sort());
    const trace = res.proofTrace;
    expect(trace.branches.titans.deltaNorm).toBeGreaterThan(0);
    expect(trace.objectiveComponentsBefore.recallMse)
      .toBeCloseTo(res.componentsBefore.recallMse, 12);
    expect(Object.keys(trace.operatorCountsByBranch).length)
      .toBeGreaterThan(0);
    expect(trace.edits.some((e: any) => e.branch)).toBe(true);
    expect(typeof trace.crc).toBe("number");
    expect([...c.serializePack()].every(Number.isFinite)).toBe(true);
    expect(c.branchGains.liv).toBeGreaterThanOrEqual(0.1);
    expect(c.branchGains.liv).toBeLessThanOrEqual(24);
  }, 300000);

  it("per-branch sessions: gate invariant + measured evidence", () => {
    for (const branch of W.CHIMERA_MEMORY_BRANCHES) {
      const c = new AI.ChimeraLayer({});
      const before = packOf(c);
      const gainsBefore = { ...c.branchGains };
      const res = W.optimizeChimeraMemory(c, {
        seed: 42, branches: [branch], ...TINY,
        settings: { maxEvaluations: 56, maxMs: 300000,
          maxDeltaNorm: 1, branchBudget: 0.35,
          maxCoordinatesPerBranch: 256, populationSize: 8,
          seed: 99, finiteDifferenceCoords: 6 },
      });
      console.log(`branch-session ${branch}: ` +
        `${res.objectiveBefore.toFixed(4)} -> ` +
        `${res.objectiveAfter.toFixed(4)} canary ` +
        `${res.canaryBefore.toFixed(4)} -> ` +
        `${res.canaryAfter.toFixed(4)} committed=` +
        `${res.committed} deltaNorm=` +
        `${res.branchDeltas[branch].deltaNorm.toFixed(4)}`);
      expect(Object.keys(res.branchDeltas)).toEqual([branch]);
      expect(res.branchDeltas[branch].candidateDeltaNorm)
        .toBeLessThanOrEqual(0.35 + 1e-6);
      if (res.committed) {
        expect(res.improvement).toBeGreaterThan(0);
        expect(res.canaryAfter)
          .toBeGreaterThanOrEqual(res.canaryBefore - 0.01);
      } else {
        expect(res.rollbackVerified).toBe(true);
        expect(packOf(c)).toEqual(before);
        expect(c.branchGains).toEqual(gainsBefore);
      }
    }
  }, 300000);

  it("canary regression rolls back byte-exact (Titans branch)", () => {
    const c = new AI.ChimeraLayer({});
    const before = packOf(c);
    const gainsBefore = { ...c.branchGains };
    const inner = W.makeChimeraMemoryEvaluator(c,
      { seed: 42, ...TINY });
    // Adversarial canary: any objective gain regresses it.
    const evaluator = (view: any) => {
      const r = inner(view);
      return { ...r, canary: -r.score };
    };
    evaluator.source = "chimera-memory-fixtures";
    const res = W.optimizeChimeraMemory(c, {
      branches: ["titans"], evaluator,
      settings: { maxEvaluations: 80, maxMs: 300000,
        maxDeltaNorm: 1, branchBudget: 0.35,
        maxCoordinatesPerBranch: 256, populationSize: 8,
        seed: 99, canaryTolerance: 0.0001,
        finiteDifferenceCoords: 6 },
    });
    console.log(`rollback session objective ` +
      `${res.objectiveBefore.toFixed(4)} -> ` +
      `${res.objectiveAfter.toFixed(4)} committed=` +
      `${res.committed} reason=${res.reason}`);
    expect(res.objectiveAfter).toBeGreaterThan(res.objectiveBefore);
    expect(res.committed).toBe(false);
    expect(res.rollbackVerified).toBe(true);
    expect(res.finalHash).toBe(res.snapshotHash);
    expect(packOf(c)).toEqual(before);
    expect(c.branchGains).toEqual(gainsBefore);
  }, 300000);

  it("disabled in settings: no evaluations, weights untouched", () => {
    const c = new AI.ChimeraLayer({});
    const before = packOf(c);
    const res = W.optimizeChimeraMemory(c, {
      settings: { chimeraEnabled: false },
    });
    expect(res.committed).toBe(false);
    expect(res.evaluations).toBe(0);
    expect(packOf(c)).toEqual(before);
    const brain = new AI.Brain({ chimeraWeightEditorEnabled: false });
    const viaBrain = brain.optimizeChimeraMemory({});
    expect(viaBrain.committed).toBe(false);
    expect(viaBrain.evaluations).toBe(0);
    const ml = new ML.MlBrain();
    expect(typeof ml.optimizeChimeraMemory).toBe("function");
  }, 120000);

  it("idle session controller runs chimera session", async () => {
    const c = new AI.ChimeraLayer({});
    const progress: any[] = [];
    const session = W.createChimeraMemorySession(c, {
      seed: 42, branches: ["gate", "titans"], ...TINY,
      settings: { maxEvaluations: 48, maxMs: 300000,
        branchBudget: 0.35, maxCoordinatesPerBranch: 128,
        populationSize: 8, seed: 3, finiteDifferenceCoords: 6 },
      onProgress: (p: any) => progress.push(p),
    });
    const res = await session.start();
    console.log(`idle chimera session path=${res.path} ` +
      `committed=${res.committed} evals=${res.evaluations}`);
    expect(res.path).toContain("main-thread-idle-fallback");
    expect(res.evaluations).toBeGreaterThan(0);
    expect(progress.length).toBeGreaterThan(0);
    if (!res.committed) expect(res.rollbackVerified).toBe(true);
  }, 300000);
});

describe("chimera weights: delta export/import + persistence", () => {
  function editedChimera() {
    const c = new AI.ChimeraLayer({});
    const base = W.snapshotTargets(
      W.normalizeTargets(W.targetsFromChimera(c)));
    W.applyChimeraBranchEdit(c, "titans", "scale",
      { factor: 1.05, budget: 0.3, apply: true });
    W.applyChimeraBranchEdit(c, "liv", "gate",
      { seed: 4, budget: 0.2, apply: true });
    return { c, base };
  }

  it("export/import round-trip incl. gains, branch summary", () => {
    const { c, base } = editedChimera();
    const adapter = W.exportChimeraDelta(c, base,
      { siteId: "site-1", userId: "user-1" });
    expect(adapter.kind).toBe("chimera-layer-delta");
    expect(adapter.branches.titans.deltaNorm).toBeGreaterThan(0);
    expect(adapter.branches.titans.deltaNorm)
      .toBeLessThanOrEqual(0.3 + 1e-6);
    expect(adapter.sulora.router).toBeTruthy();
    const fresh = new AI.ChimeraLayer({});
    const imp = W.importChimeraDelta(fresh,
      JSON.stringify(adapter), { siteId: "site-1" });
    expect(imp.ok).toBe(true);
    expect(packOf(fresh)).toEqual(packOf(c));
    expect(fresh.branchGains.liv).toBeCloseTo(c.branchGains.liv, 6);
  });

  it("corrupt / over-budget import fails closed, byte-identical", () => {
    const { c, base } = editedChimera();
    const adapter = W.exportChimeraDelta(c, base, {});
    const fresh = new AI.ChimeraLayer({});
    const before = packOf(fresh);
    const tampered = JSON.parse(JSON.stringify(adapter));
    tampered.deltas[0].deltaB64 =
      (tampered.deltas[0].deltaB64[0] === "A" ? "B" : "A") +
      tampered.deltas[0].deltaB64.slice(1);
    expect(W.importChimeraDelta(fresh, tampered).ok).toBe(false);
    expect(W.importChimeraDelta(fresh,
      { ...adapter, kind: "nope" }).ok).toBe(false);
    const over = W.importChimeraDelta(fresh, adapter,
      { settings: { branchBudget: 0.01 } });
    expect(over.ok).toBe(false);
    expect(over.reason).toContain("branch budget exceeded");
    expect(packOf(fresh)).toEqual(before);
  });

  it("IndexedDB persistence round-trip; corrupt fails closed",
    async () => {
      const { c, base } = editedChimera();
      // Default storage: IndexedDB (fake-indexeddb in sandbox).
      const saved = await W.persistChimeraDelta(null, c, base, {});
      expect(saved.ok).toBe(true);
      expect(saved.backend).toContain("indexeddb");
      const fresh = new AI.ChimeraLayer({});
      const restored = await W.restoreChimeraDelta(null, fresh, {});
      expect(restored.ok).toBe(true);
      expect(packOf(fresh)).toEqual(packOf(c));

      const storage = new W.MemoryStorage();
      expect((await W.persistChimeraDelta(storage, c, base, {}))
        .ok).toBe(true);
      await storage.set("chimera-delta", "{\"magic\":\"x\"}");
      const fresh2 = new AI.ChimeraLayer({});
      const before2 = packOf(fresh2);
      const corrupt = await W.restoreChimeraDelta(storage, fresh2,
        {});
      expect(corrupt.ok).toBe(false);
      expect(packOf(fresh2)).toEqual(before2);
      const missing = await W.restoreChimeraDelta(
        new W.MemoryStorage(), fresh2, {});
      expect(missing.ok).toBe(false);
    });
});

describe("chimera weights: settings plumbing", () => {
  it("PHP defaults/sanitize/inline + host mirror + export config", () => {
    const php = readFileSync(join(root,
      "wordpress/plugins/stanpress-ai/stanpress-ai.php"), "utf8");
    for (const snake of ["chimera_weight_editor_enabled",
      "chimera_weight_branch_budget",
      "chimera_weight_max_coordinates_per_branch"]) {
      expect(php).toContain(snake);
    }
    for (const camel of ["chimeraWeightEditorEnabled",
      "chimeraWeightBranchBudget",
      "chimeraWeightMaxCoordinatesPerBranch"]) {
      expect(php).toContain(camel);
    }
    const on = personaConfigScript(
      { personaName: "Orion-Synthexis", personaVoice: "" }, {});
    expect(on).toContain('"chimeraWeightEditorEnabled":true');
    expect(on).toContain('"chimeraWeightBranchBudget":0.35');
    expect(on).toContain(
      '"chimeraWeightMaxCoordinatesPerBranch":512');
    const off = personaConfigScript(
      { personaName: "Orion-Synthexis", personaVoice: "" },
      { chimeraWeightEditorEnabled: false,
        chimeraWeightBranchBudget: 99,
        chimeraWeightMaxCoordinatesPerBranch: 99999 });
    expect(off).toContain('"chimeraWeightEditorEnabled":false');
    expect(off).toContain('"chimeraWeightBranchBudget":10');
    expect(off).toContain(
      '"chimeraWeightMaxCoordinatesPerBranch":8192');
    for (const rel of ["src/lib/stanpressAi.ts",
      "src/components/model.ts", "src/lib/types.ts",
      "src/components/libAdapter.ts",
      "src/components/EditorScreen.tsx"]) {
      const text = readFileSync(join(root, rel), "utf8");
      expect(text, rel).toContain("chimeraWeightEditorEnabled");
      expect(text, rel).toContain("chimeraWeightBranchBudget");
    }
    const core = readFileSync(join(assetsDir, "stanpress-ai.js"),
      "utf8");
    expect(core).toContain("optimizeChimeraMemory");
    expect(core).toContain("chimeraWeightBranchBudget");
    // JS settings normalization + global config mapping.
    const fromCfg = W.settingsFromGlobalConfig({
      weightEditorEnabled: true, weightEditorMaxEvaluations: 10,
      chimeraWeightEditorEnabled: false,
      chimeraWeightBranchBudget: 0.5,
      chimeraWeightMaxCoordinatesPerBranch: 128,
    });
    expect(fromCfg.maxEvaluations).toBe(10);
    expect(fromCfg.chimeraEnabled).toBe(false);
    expect(fromCfg.branchBudget).toBe(0.5);
    expect(fromCfg.maxCoordinatesPerBranch).toBe(128);
    expect(W.normalizeSettings({ branchBudget: -1 }).branchBudget)
      .toBe(0);
    expect(W.normalizeSettings({
      branchBudgets: { titans: 0.1, bogus: "x" },
    }).branchBudgets).toEqual({ titans: 0.1 });
  });
});

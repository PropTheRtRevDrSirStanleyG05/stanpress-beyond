// @ts-nocheck — indexes into untyped JS module results
import { readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

// Frontier-gap items 1 (reasoning-core training) + 7 (WebGPU
// latency), Stanley 2026-12-25. Fixture/unit tests only — no
// benchmark suite (protocol: pre-memory OFF, post-memory 9B,
// only when Stanley orders benchmarking). WebGPU cannot run in
// Node: fallback correctness + attribution honesty are tested;
// the GPU dispatch path needs real-browser validation.
const assetsDir = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../wordpress/plugins/stanpress-ai/assets",
);
function load(files: string[]): any {
  const sandbox: Record<string, unknown> = {
    console, TextEncoder, TextDecoder, setTimeout, clearTimeout,
    performance, WebAssembly, atob, Buffer,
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
]);
const R = S.StanPressAIReasoningCore;
const F = S.StanPressAIFrontierTraining;
const tick = () => new Promise((r) => setTimeout(r, 10));

describe("frontier training: curriculum", () => {
  it("lazy asset exists and stays small", () => {
    const bytes = statSync(
      join(assetsDir, "stanpress-ai-frontier-training.js")).size;
    console.log(`frontier-training lazy asset bytes=${bytes}`);
    expect(bytes).toBeGreaterThan(10000);
    expect(bytes).toBeLessThan(96 * 1024);
    expect(F.DISCLOSURE).toContain("never harvested");
  });

  it("deterministic seeded RNG; disjoint train/held-out split", () => {
    const a = F.generateCurriculum({ seed: 42, trainCount: 70, heldOutCount: 35 });
    const b = F.generateCurriculum({ seed: 42, trainCount: 70, heldOutCount: 35 });
    const c = F.generateCurriculum({ seed: 43, trainCount: 70, heldOutCount: 35 });
    expect(a.train.map((t) => t.prompt)).toEqual(b.train.map((t) => t.prompt));
    expect(a.heldOut.map((t) => t.answer)).toEqual(b.heldOut.map((t) => t.answer));
    expect(a.train.map((t) => t.prompt)).not.toEqual(c.train.map((t) => t.prompt));
    const trainPrompts = new Set(a.train.map((t) => t.prompt));
    for (const t of a.heldOut) expect(trainPrompts.has(t.prompt)).toBe(false);
    const kinds = new Set([...a.train, ...a.heldOut].map((t) => t.kind));
    expect([...kinds].sort()).toEqual([...F.TASK_KINDS].sort());
  });

  it("exact verifiers accept true answers, reject wrong ones, all kinds", () => {
    for (const kind of F.TASK_KINDS) {
      const cur = F.generateCurriculum({
        seed: 99, trainCount: 12, heldOutCount: 6, kinds: [kind],
      });
      for (const t of [...cur.train, ...cur.heldOut]) {
        expect(t.kind).toBe(kind);
        expect(F.verifyTask(t, t.answer)).toBe(true);
        expect(F.verifyTask(t, "definitely-wrong-zzz")).toBe(false);
        if (/^-?\d+$/.test(t.answer)) {
          expect(F.verifyTask(t, String(Number(t.answer) + 1))).toBe(false);
        }
        if (t.answer === "true" || t.answer === "false") {
          expect(F.verifyTask(t, t.answer === "true" ? "false" : "true"))
            .toBe(false);
        }
      }
    }
    expect(F.verifyTask(null, "1")).toBe(false);
    expect(F.verifyTask({ kind: "nope", params: {} }, "1")).toBe(false);
  });
});

describe("frontier training: distillation terms guard", () => {
  it("accepts recorded allowed bases, refuses the rest with reasons", () => {
    const intake = new F.DistillationIntake();
    const ok = [
      { prompt: "q1", answer: "a1", source: "synthetic generator v1", basis: "synthetic" },
      { prompt: "q2", answer: "a2", source: "own model output", basis: "self-generated" },
      { prompt: "q3", answer: "a3", source: "Stanley notes", basis: "user-owned" },
      { prompt: "q4", answer: "a4", source: "open dataset X", basis: "permissive-license", licenseName: "MIT" },
      { prompt: "q5", answer: "a5", source: "old textbook", basis: "public-domain" },
    ];
    for (const t of ok) expect(intake.submit(t).accepted).toBe(true);
    const bad: any[] = [
      { prompt: "q", answer: "a", basis: "synthetic" }, // no source
      { prompt: "q", answer: "a", source: "somewhere" }, // no basis
      { prompt: "q", answer: "a", source: "x", basis: "unknown" },
      { prompt: "q", answer: "a", source: "x", basis: "proprietary" },
      { prompt: "q", answer: "a", source: "x", basis: "terms-prohibit-training" },
      { prompt: "q", answer: "a", source: "x", basis: "scraped" },
      { prompt: "q", answer: "a", source: "x", basis: "permissive-license" }, // no license name
      { prompt: "q", answer: "a", source: "x", basis: "permissive-license", licenseName: "SomeCustomEULA" },
      { prompt: "", answer: "a", source: "x", basis: "synthetic" },
      null,
    ];
    for (const t of bad) {
      const v = intake.submit(t);
      expect(v.accepted).toBe(false);
      expect(v.reason.length).toBeGreaterThan(5);
    }
    expect(intake.counts()).toEqual({ accepted: 5, refused: bad.length, total: 5 + bad.length });
    expect(intake.acceptedTraces().length).toBe(5);
    const ledger = intake.ledger();
    expect(ledger.filter((e) => e.status === "refused")
      .every((e) => e.reason.length > 5)).toBe(true);
    console.log("terms-guard ledger:", JSON.stringify(intake.counts()));
  });
});

describe("frontier training: session controller", () => {
  it("bounded run on reasoning core improves held-out (measured)", async () => {
    const core = new R.ReasoningCore(R.tinyConfig());
    const progress: any[] = [];
    const session = new F.TrainingSession({
      core, seed: 20261225, trainCount: 64, heldOutCount: 32,
      maxSteps: 80, maxMs: 60000, lr: 0.2, chunkSteps: 10,
      sliceMs: 60000, onProgress: (s) => progress.push(s),
    });
    const stats = await session.start();
    console.log(
      `core training held-out MSE ${stats.heldOutBefore} -> ` +
      `${stats.heldOutAfter} (improvement ${stats.heldOutImprovement}, ` +
      `steps=${stats.stepsDone}, trainer=${stats.trainer})`);
    expect(stats.trainer).toBe("reasoning-core");
    expect(stats.stepsDone).toBe(80);
    expect(stats.stopReason).toBe("step-budget");
    expect(Number.isFinite(stats.heldOutBefore)).toBe(true);
    expect(Number.isFinite(stats.heldOutAfter)).toBe(true);
    expect(stats.heldOutAfter).toBeLessThan(stats.heldOutBefore);
    expect(progress.length).toBeGreaterThan(0);
    expect(core.trainedSteps).toBe(80);
  }, 60000);

  it("internal latent head fallback (no core) also improves held-out", async () => {
    const session = new F.TrainingSession({
      seed: 7, trainCount: 48, heldOutCount: 24,
      maxSteps: 40, chunkSteps: 8, sliceMs: 60000,
    });
    const stats = await session.start();
    console.log(
      `internal-head held-out MSE ${stats.heldOutBefore} -> ${stats.heldOutAfter}`);
    expect(stats.trainer).toBe("internal-latent-head");
    expect(stats.heldOutAfter).toBeLessThan(stats.heldOutBefore);
  }, 60000);

  it("pause freezes steps; resume finishes; cancel stops", async () => {
    const session = new F.TrainingSession({
      seed: 3, trainCount: 16, heldOutCount: 8,
      maxSteps: 12, chunkSteps: 1, sliceMs: 60000,
      onProgress: (s) => { if (s.stepsDone === 3) session.pause(); },
    });
    const done = session.start();
    await tick(); await tick();
    expect(session.state).toBe("paused");
    const frozen = session.stepsDone;
    await tick();
    expect(session.stepsDone).toBe(frozen);
    const stats = await session.resume();
    expect(stats.stepsDone).toBe(12);
    expect(await done).toEqual(stats);

    const s2 = new F.TrainingSession({
      seed: 3, trainCount: 16, heldOutCount: 8,
      maxSteps: 100, chunkSteps: 1, sliceMs: 60000,
      onProgress: (s) => { if (s.stepsDone === 2) s2.cancel(); },
    });
    const cancelled = await s2.start();
    expect(cancelled.state).toBe("cancelled");
    expect(cancelled.stepsDone).toBeLessThan(100);
  }, 60000);

  it("persistence round-trip via injected storage; corrupt fails closed", async () => {
    const storage = new F.MemoryStorage();
    const session = new F.TrainingSession({
      seed: 11, trainCount: 24, heldOutCount: 12,
      maxSteps: 6, chunkSteps: 3, sliceMs: 60000, storage,
      traces: [
        { prompt: "what is 2 + 2?", answer: "4", source: "unit fixture", basis: "synthetic" },
        { prompt: "secret", answer: "x", source: "?", basis: "proprietary" },
      ],
    });
    const stats = await session.start();
    expect(stats.distillation).toEqual({ accepted: 1, refused: 1, total: 2 });
    expect(await session.save()).toBe(true);

    const restored = new F.TrainingSession({
      seed: 11, trainCount: 24, heldOutCount: 12, storage,
    });
    expect(await restored.load()).toBe(true);
    expect(restored.stepsDone).toBe(6);
    expect(restored.intake.acceptedTraces().length).toBe(1);
    expect(Math.abs(restored.heldOutMse() - stats.heldOutAfter)).toBeLessThan(1e-9);

    const text = session.serialize();
    const bad = JSON.parse(text);
    bad.body = bad.body.replace("stepsDone", "stepsD0ne");
    const beforeSteps = restored.stepsDone;
    expect(restored.restore(JSON.stringify(bad))).toBe(false);
    expect(restored.stepsDone).toBe(beforeSteps); // no partial mutation
    expect(restored.restore(text.replace("STANPRESS-FRONTIER", "OLD"))).toBe(false);
    expect(restored.restore("not json")).toBe(false);
  }, 60000);
});

describe("frontier webgpu: fallback + attribution + tiles", () => {
  it("WGSL shader structure present", () => {
    const w = F.WGSL_MATVEC;
    expect(w).toContain("@compute");
    expect(w).toContain("@workgroup_size(64)");
    expect(w).toContain("@binding(0)");
    expect(w).toContain("array<i32>");
    expect(w).toContain("array<f32>");
    expect(w).toContain("global_invocation_id");
  });

  it("fallback matvec equals reference; attribution never claims webgpu in Node", async () => {
    const gpu = new F.GpuMatvec();
    const probe = await gpu.probe();
    console.log("webgpu probe (Node):", JSON.stringify(probe));
    expect(probe.available).toBe(false);
    const rows = 37, cols = 53;
    const codes = F.makeTernaryCodes(rows, cols, 5);
    // int8-range codes beyond ternary also work on the fallback
    codes[0] = 100; codes[1] = -128;
    const x = new Float32Array(cols);
    for (let i = 0; i < cols; i++) x[i] = Math.sin(i) * 0.5;
    const out = await gpu.matvec(codes, x, rows, cols, { scale: 0.25 });
    const ref = F.matvecReference(codes, x, rows, cols, 0.25);
    for (let i = 0; i < rows; i++) {
      expect(Math.abs(out.y[i] - ref[i])).toBeLessThan(1e-5);
    }
    expect(out.attribution.path).not.toBe("webgpu");
    expect(["wasm", "js"]).toContain(out.attribution.path);
    console.log("fallback attribution:", JSON.stringify(out.attribution));
  });

  it("tile cache is bounded LRU with eviction accounting", () => {
    const cache = new F.TileCache(1024);
    const evicted: string[] = [];
    for (let i = 0; i < 10; i++) {
      cache.put("t" + i, { i }, 256, () => evicted.push("t" + i));
    }
    const st = cache.stats();
    console.log("tile cache:", JSON.stringify(st));
    expect(st.bytes).toBeLessThanOrEqual(1024);
    expect(st.evictions).toBeGreaterThan(0);
    expect(evicted.length).toBe(st.evictions);
    expect(cache.get("t9")).toEqual({ i: 9 });
    expect(cache.get("t0")).toBeNull();
    expect(cache.stats().hits).toBe(1);
    expect(cache.stats().misses).toBe(1);
  });

  it("latency harness returns labeled preset rows (fixture size)", async () => {
    const rows = await F.latencyHarness({ dim: 64, seed: 7 });
    console.log("latency rows:", JSON.stringify(rows));
    expect(rows.map((r) => r.preset)).toEqual(["off", "1b", "4b", "9b"]);
    expect(rows.map((r) => r.passCap)).toEqual([1, 10, 40, 90]);
    for (const r of rows) {
      expect(r.passesExecuted).toBe(r.passCap);
      expect(r.path).not.toContain("webgpu"); // Node: honest label
      expect(Number.isFinite(r.ms)).toBe(true);
      expect(Number.isFinite(r.checksum)).toBe(true);
    }
  }, 60000);
});

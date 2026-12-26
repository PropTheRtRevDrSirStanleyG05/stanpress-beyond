// @ts-nocheck — indexes into untyped JS module results
import { readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { describe, expect, it } from "vitest";
import {
  normalizeReasoningPreset,
  personaConfigScript,
  stanpressAiModuleBytes,
  STATIC_HOST_FILE_LIMIT,
} from "../stanpressAi";

// Recurrent Reasoning Core (Stanley, 2026-12-25): 100M-class
// latent reasoning brain, lazy client-side module, presets
// Off/1B(default)/4B/9B effective reasoning compute.
const assetsDir = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../wordpress/plugins/stanpress-ai/assets",
);
function load(files: string[]): any {
  const sandbox: Record<string, unknown> = {
    console, TextEncoder, TextDecoder, setTimeout, performance,
    WebAssembly, atob, Buffer,
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  for (const f of files) {
    vm.runInContext(readFileSync(join(assetsDir, f), "utf8"), sandbox);
  }
  return sandbox;
}
const S = load([
  "stanpress-ai.js", "stanpress-ai-reasoning.js", "stanpress-ai-ml.js",
]);
const AI = S.StanPressAI;
const R = S.StanPressAIReasoningCore;

describe("reasoning core: parameter budget + presets", () => {
  it("full config matches KeimKern 104M breakdown", () => {
    const rows = R.parameterBreakdown(R.fullConfig());
    expect(rows).toEqual([
      ["concept/Chimera bridge", 6881280],
      ["Gated DeltaNet/TTT-E2E/Chimera mixers", 36028416],
      ["JEPA predictors", 21233664],
      ["SuLoRA MoE router/micro-experts", 39223296],
      ["readout/value/plan heads", 592896],
    ]);
    expect(R.parameterCount(R.fullConfig())).toBe(103959552);
    expect(R.packedBytes(R.fullConfig())).toBe(24950292);
    expect(R.q8Bytes(R.fullConfig())).toBe(103959552);
    expect(R.fullConfig().dim).toBe(768);
    expect(R.fullConfig().blocks).toBe(12);
  });

  it("preset caps Off=1, 1B=10 default, 4B=40, 9B=90", () => {
    expect(R.PRESETS.off.passCap).toBe(1);
    expect(R.PRESETS["1b"].passCap).toBe(10);
    expect(R.PRESETS["4b"].passCap).toBe(40);
    expect(R.PRESETS["9b"].passCap).toBe(90);
    expect(R.normalizePreset(undefined)).toBe("1b");
    expect(R.normalizePreset("bogus")).toBe("1b");
    expect(R.normalizePreset("OFF")).toBe("off");
    expect(normalizeReasoningPreset(undefined)).toBe("1b");
    expect(normalizeReasoningPreset("9")).toBe("9b");
  });

  it("lazy asset is small; no weight download in payload", () => {
    const bytes = statSync(join(assetsDir, "stanpress-ai-reasoning.js")).size;
    console.log(`reasoning lazy asset bytes=${bytes} compute=${R.computePath()}`);
    expect(bytes).toBeLessThan(64 * 1024);
    expect(stanpressAiModuleBytes()["stanpress-ai-reasoning.js"]).toBe(bytes);
    expect(bytes).toBeLessThan(STATIC_HOST_FILE_LIMIT);
  });

  it("settings export: default 1b, explicit 9b, invalid -> 1b", () => {
    const persona = { personaName: "Orion-Synthexis", personaVoice: "" };
    expect(personaConfigScript(persona)).toContain('"reasoningPreset":"1b"');
    expect(personaConfigScript(persona, { reasoningPreset: "9b" }))
      .toContain('"reasoningPreset":"9b"');
    expect(personaConfigScript(persona, { reasoningPreset: "bogus" }))
      .toContain('"reasoningPreset":"1b"');
  });
});

describe("reasoning core: execution (tiny config)", () => {
  const core = new R.ReasoningCore(R.tinyConfig());
  const anchor = core.embed("what is 17 + 25", new Float32Array(32));

  it("presets execute within caps with attribution", () => {
    for (const preset of ["off", "1b", "4b", "9b"]) {
      const out = core.reason(anchor, preset, { expectedNumeric: 42 });
      expect(out.report.passesExecuted).toBeGreaterThanOrEqual(1);
      expect(out.report.passesExecuted).toBeLessThanOrEqual(out.report.passCap);
      expect(out.latent.length).toBe(64);
      expect(R.statusLine(out.report)).toContain(`preset=${preset}`);
      expect(R.statusLine(out.report))
        .toContain("effective reasoning compute, not stored knowledge");
      console.log(R.statusLine(out.report));
    }
  });

  it("scratchpad isolation: anchor + persistent state untouched", () => {
    const before = Float32Array.from(anchor);
    const steps = core.trainedSteps;
    const negBefore = core.negativeLatents.length;
    core.reason(anchor, "4b", { expectedNumeric: 42 });
    expect(Array.from(anchor)).toEqual(Array.from(before));
    expect(core.trainedSteps).toBe(steps);
    expect(core.negativeLatents.length).toBe(negBefore);
  });

  it("calculator checkpoint correction mid-loop re-anchors scratch", () => {
    let calls = 0;
    const out = core.reason(anchor, "1b", {
      calcCheckpoint: () => {
        calls++;
        return { passed: false, correctedNumeric: 42 };
      },
    });
    expect(calls).toBeGreaterThanOrEqual(1);
    expect(out.report.calcCheckpointsFailed).toBe(calls);
    expect(out.report.calcCheckpointsCorrected).toBe(calls);
    const ok = core.reason(anchor, "1b", {
      calcCheckpoint: () => ({ passed: true }),
    });
    expect(ok.report.calcCheckpointsPassed).toBeGreaterThanOrEqual(1);
    expect(ok.report.calcCheckpointsCorrected).toBe(0);
  });

  it("negative-memory branch rejection runs", () => {
    const out = core.reason(anchor, "4b", { negative: [anchor] });
    expect(out.report.passesExecuted).toBeLessThanOrEqual(40);
    expect(out.latent.every(Number.isFinite)).toBe(true);
  });

  it("curriculum training improves held-out; subset Off vs 1B", () => {
    const c = new R.ReasoningCore(R.tinyConfig());
    const cur = R.syntheticCurriculum(c, 64, 32);
    const trained = c.trainCurriculum(cur.train, cur.heldOut, 200, 0.2);
    console.log(`curriculum held-out MSE ${trained.before} -> ${trained.after}`);
    expect(trained.after).toBeLessThan(trained.before);
    const subsetMse = (preset: string) => {
      let mse = 0;
      for (const ex of cur.heldOut) {
        const o = c.reason(ex[0], preset, {});
        let s = 0;
        for (let i = 0; i < ex[1].length; i++) {
          const d = o.latent[i] - ex[1][i];
          s += d * d;
        }
        mse += s / ex[1].length;
      }
      return mse / cur.heldOut.length;
    };
    const off = subsetMse("off");
    const oneB = subsetMse("1b");
    console.log(`reasoning subset latent MSE off=${off} 1b=${oneB}`);
    expect(oneB).toBeLessThan(off);
  });

  it("persistence round-trip; corrupt + legacy fail closed", async () => {
    const c = new R.ReasoningCore(R.tinyConfig());
    const cur = R.syntheticCurriculum(c, 16, 8);
    c.trainCurriculum(cur.train, cur.heldOut, 5, 0.1);
    c.addNegative(c.embed("failed branch", new Float32Array(32)));
    const text = c.serializeState();
    const loaded = new R.ReasoningCore(R.tinyConfig());
    expect(loaded.loadState(text)).toBe(true);
    expect(loaded.trainedSteps).toBe(c.trainedSteps);
    expect(loaded.negativeLatents.length).toBe(1);
    const a = c.reason(anchor, "1b", {});
    const b = loaded.reason(anchor, "1b", {});
    expect(Math.abs(a.score - b.score)).toBeLessThan(1e-6);
    expect(loaded.loadState(text.replace("STANPRESS-REASONING-1", "OLD")))
      .toBe(false);
    const bad = JSON.parse(text);
    bad.body = bad.body.replace("trainedSteps", "trainedStepz");
    expect(loaded.loadState(JSON.stringify(bad))).toBe(false);
    expect(loaded.loadState("not json")).toBe(false);
    // IndexedDB/localStorage store: resolves boolean either way
    // in Node test env (no IDB unless fake-indexeddb loaded).
    expect(typeof await R.ReasoningStore.save(c)).toBe("boolean");
  });
});

describe("reasoning core: Brain + MlBrain wiring", () => {
  it("Brain.process runs preset, caches per query, attribution", () => {
    const brain = new AI.Brain({
      reasoningPreset: "1b",
      reasoningConfig: R.tinyConfig(),
    });
    const decision = brain.process("what is 17 + 25?", true);
    expect(decision.reasoning).toBeTruthy();
    expect(decision.reasoning.preset).toBe("1b");
    expect(decision.reasoning.passesExecuted).toBeLessThanOrEqual(10);
    expect(decision.reasoningStatus).toContain("reasoning-core preset=1b");
    expect(decision.strategy).toBeTruthy();
    const calls = brain.reasoningCore.calls;
    brain.process("what is 17 + 25?", true);
    expect(brain.reasoningCore.calls).toBe(calls); // cached
    console.log(decision.reasoningStatus);
  });

  it("MlBrain.finalizeAnswer attribution carries reasoning", () => {
    const brain = new AI.Brain({
      reasoningPreset: "4b",
      reasoningConfig: R.tinyConfig(),
    });
    brain.process("what is 17 + 25?", true);
    const ml = new S.StanPressAIML.MlBrain(brain);
    const fin = ml.finalizeAnswer("what is 17 + 25?", "42", "calc", 0.9);
    expect(fin.attribution).toContain("reasoning-core preset=4b");
    expect(fin.reasoning.preset).toBe("4b");
    expect(fin.text).toContain("42");
  });

  it("full config Off + 1B latency/resident measured (Node env)", () => {
    const full = new R.ReasoningCore(R.fullConfig());
    const fa = full.embed("what is 17 + 25 and explain", new Float32Array(32));
    const results: Record<string, number> = {};
    for (const preset of ["off", "1b"]) {
      const t = performance.now();
      const out = full.reason(fa, preset, { expectedNumeric: 42 });
      results[preset] = performance.now() - t;
      expect(out.report.passesExecuted).toBe(out.report.passCap);
      console.log(
        `full ${preset} latencyMs=${results[preset].toFixed(1)} ` +
        `residentMB=${(full.residentBytes() / 1048576).toFixed(1)} ` +
        R.statusLine(out.report));
    }
    expect(full.residentBytes()).toBeLessThan(128 * 1024 * 1024);
  }, 60000);
});

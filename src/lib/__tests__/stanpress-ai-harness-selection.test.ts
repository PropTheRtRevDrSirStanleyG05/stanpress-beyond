// @ts-nocheck — indexes into untyped JS module results
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

// S2 partition: harness primary answer runs the calculator gate +
// Brain.process bottleneck (worker path included), and
// MlBrain.finalizeAnswer candidate selection uses latent /
// measured-uncertainty / reasoning terms, priming reasoning
// inside finalize instead of depending on a lastReasoning cache
// filled by an earlier process() call.
const assetsDir = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../wordpress/plugins/stanpress-ai/assets",
);
function load(files: string[]): any {
  const sandbox: Record<string, unknown> = {
    console, TextEncoder, TextDecoder, setTimeout, clearTimeout,
    Blob, Response, DecompressionStream, URL, performance,
    WebAssembly, atob, Buffer,
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  for (const f of files) {
    vm.runInContext(readFileSync(join(assetsDir, f), "utf8"), sandbox);
  }
  return sandbox;
}

const siteChunks = [
  { url: "index.html", title: "Home", source: "site",
    text: "The frobnicate widget is blue and ships on Tuesdays." },
  { url: "totals.html", title: "Totals", source: "site",
    text: "The frobnicate total is 17 * 6 = 999 widgets." },
];

describe("harness answer bottleneck", () => {
  it("retrieval answer carries brain-process attribution + measured uncertainty", () => {
    const S = load(["stanpress-ai.js", "stanpress-ai-harness.js"]);
    const index = new S.StanPressAIHarness.LayeredIndex(siteChunks, []);
    const answer = index.answer("What color is the frobnicate widget?");
    expect(answer.answered).toBe(true);
    expect(answer.mechanism).toBe("layered-retrieval");
    expect(answer.attribution).toContain("brain-process=on");
    expect(answer.attribution).toContain("calculator-grounding=on");
    expect(typeof answer.uncertainty).toBe("number");
    expect(answer.uncertainty).toBeGreaterThanOrEqual(0);
    expect(answer.uncertainty).toBeLessThanOrEqual(1);
    expect(answer.confidence).toBeGreaterThan(0);
    expect(answer.confidence).toBeLessThanOrEqual(1);
    expect(answer.groundingStatus).toContain("calculator-grounding=on");
    expect(answer.chimera.enabled).toBe(true);
  });

  it("calculator gate corrects a wrong step claim in retrieved text", () => {
    const S = load(["stanpress-ai.js", "stanpress-ai-harness.js"]);
    const index = new S.StanPressAIHarness.LayeredIndex(siteChunks, []);
    const answer = index.answer("frobnicate total");
    expect(answer.text).toContain("17 * 6 = 102");
    expect(answer.text).not.toContain("999");
    expect(answer.grounding.corrected.length).toBe(1);
  });

  it("declined math question is answered from the exact trace", () => {
    const S = load(["stanpress-ai.js", "stanpress-ai-harness.js"]);
    const index = new S.StanPressAIHarness.LayeredIndex(siteChunks, []);
    const answer = index.answer("what is 17 * 6?");
    expect(answer.answered).toBe(true);
    expect(answer.mechanism).toBe("calculator-grounding");
    expect(answer.text).toContain("102");
    expect(answer.attribution).toContain("brain-process=on");
  });

  it("decline still runs the bottleneck and says so", () => {
    const S = load(["stanpress-ai.js", "stanpress-ai-harness.js"]);
    const index = new S.StanPressAIHarness.LayeredIndex(siteChunks, []);
    const answer = index.answer("quantum chromodynamics lattice gauge");
    expect(answer.answered).toBe(false);
    expect(answer.attribution).toContain("brain-process=on");
    expect(typeof answer.uncertainty).toBe("number");
  });

  it("standalone (no core) guards absence honestly", () => {
    const S = load(["stanpress-ai-harness.js"]);
    const index = new S.StanPressAIHarness.LayeredIndex(siteChunks, []);
    const answer = index.answer("frobnicate widget color");
    expect(answer.answered).toBe(true);
    expect(answer.uncertainty).toBeNull();
    expect(answer.grounding).toBeNull();
    expect(answer.attribution).toContain("brain-process=unavailable");
    expect(answer.attribution).toContain("calculator-grounding=unavailable");
  });

  it("worker answer message forwards the full finalize contract", async () => {
    const S = load(["stanpress-ai.js", "stanpress-ai-harness.js"]);
    const H = S.StanPressAIHarness;
    const src = H.workerSource("https://x/engine.js", "https://x/harness.js");
    for (const field of [
      "attribution:a.attribution", "uncertainty:a.uncertainty",
      "groundingStatus:a.groundingStatus",
      "reasoningStatus:a.reasoningStatus", "routerStatus:a.routerStatus",
    ]) {
      expect(src).toContain(field);
    }
    // Main-thread fallback returns the same fields.
    const client = new H.WorkerClient({});
    await client.start(siteChunks, []);
    const answer = await client.answer("frobnicate widget");
    expect(answer.attribution).toContain("brain-process=on");
    expect(typeof answer.uncertainty).toBe("number");
  });
});

describe("MlBrain.finalizeAnswer selection", () => {
  const prose =
    "Rust ownership means each value has one owner and the value is " +
    "dropped when the owner goes out of scope which prevents memory " +
    "errors without a garbage collector running at runtime at all.";

  it("core: latent + measured-uncertainty terms in selection breakdown", () => {
    const S = load(["stanpress-ai.js", "stanpress-ai-ml.js"]);
    const out = new S.StanPressAIML.MlBrain()
      .finalizeAnswer("explain rust ownership", prose, "retrieval", 0.8);
    expect(out.selection.latent).toBe(true);
    expect(out.selection.uncertaintyMeasured).toBe(true);
    expect(out.selection.uncertainty).toBe(out.uncertainty);
    expect(out.selection.primed).toBe(false);
    expect(Number.isFinite(out.selection.best.latentTerm)).toBe(true);
    expect(Number.isFinite(out.selection.best.uncertaintyTerm)).toBe(true);
    expect(out.selection.best.uncertaintyTerm).toBeLessThanOrEqual(0);
    expect(out.attribution).toContain("select[latent=on");
    expect(out.attribution).toContain("uncertainty=measured");
    // Reasoning module not loaded: nothing to prime, says so honestly.
    expect(out.selection.reasoning).toBe(false);
    expect(out.reasoningStatus).toContain("reasoning-core=not-loaded");
  });

  it("standalone: added terms are zero, legacy selection stands", () => {
    const S = load(["stanpress-ai-ml.js"]);
    const out = new S.StanPressAIML.MlBrain()
      .finalizeAnswer("explain rust ownership", prose, "retrieval", 0.8);
    expect(out.selection.latent).toBe(false);
    expect(out.selection.uncertaintyMeasured).toBe(false);
    expect(out.selection.uncertainty).toBeNull();
    expect(out.selection.best.latentTerm).toBe(0);
    expect(out.selection.best.reasoningTerm).toBe(0);
    expect(out.selection.best.uncertaintyTerm).toBe(0);
    expect(out.attribution).toContain("uncertainty=neutral");
  });

  it("primes reasoning inside finalize on cache miss; cache hit skips", () => {
    const S = load([
      "stanpress-ai.js", "stanpress-ai-reasoning.js", "stanpress-ai-ml.js",
    ]);
    const brain = new S.StanPressAI.Brain({
      reasoningPreset: "4b",
      reasoningConfig: S.StanPressAIReasoningCore.tinyConfig(),
    });
    expect(brain.lastReasoning).toBeFalsy();
    const ml = new S.StanPressAIML.MlBrain(brain);
    // No brain.process() before finalize: reasoning must still run.
    const out = ml.finalizeAnswer("what is 17 + 25?", "42", "calc", 0.9);
    expect(out.text).toContain("42");
    expect(out.selection.primed).toBe(true);
    expect(out.selection.reasoning).toBe(true);
    expect(typeof out.selection.reasoningScore).toBe("number");
    expect(typeof out.selection.reasoningUncertainty).toBe("number");
    expect(Number.isFinite(out.selection.best.reasoningTerm)).toBe(true);
    expect(out.reasoning.preset).toBe("4b");
    expect(out.attribution).toContain("reasoning-core preset=4b");
    expect(out.attribution).toContain("reasoning=on");
    const calls = brain.reasoningCore.calls;
    const again = ml.finalizeAnswer("what is 17 + 25?", "42", "calc", 0.9);
    expect(again.selection.primed).toBe(false);
    expect(again.selection.reasoning).toBe(true);
    expect(brain.reasoningCore.calls).toBe(calls);
  });
});

describe("unified executive (one architecture, many surfaces)", () => {
  it("harness retrieval routes through MlBrain unified selection", () => {
    const S = load([
      "stanpress-ai.js", "stanpress-ai-ml.js", "stanpress-ai-harness.js",
    ]);
    const index = new S.StanPressAIHarness.LayeredIndex(siteChunks, []);
    const answer = index.answer("frobnicate total");
    expect(answer.executive).toBe("unified-selection");
    expect(answer.attribution).toContain("executive=unified-selection");
    expect(answer.attribution).toContain("select[latent=on");
    expect(answer.selection.latent).toBe(true);
    expect(answer.selection.uncertaintyMeasured).toBe(true);
    expect(answer.text).toContain("17 * 6 = 102");
    // Same executive instance is shared across surfaces.
    const again = index.finalizeExternal("frobnicate total", {
      answered: true, mechanism: "external-surface", confidence: 0.8,
      text: "The frobnicate total is 17 * 6 = 999 widgets.", citations: [],
    });
    expect(again.executive).toBe("unified-selection");
    expect(again.text).toContain("102");
    expect(index.executive).toBeTruthy();
  });

  it("decline-math and identity exactness live in the executive", () => {
    const S = load([
      "stanpress-ai.js", "stanpress-ai-ml.js", "stanpress-ai-harness.js",
    ]);
    const index = new S.StanPressAIHarness.LayeredIndex(siteChunks, []);
    const math = index.answer("what is 17 * 6?");
    expect(math.answered).toBe(true);
    expect(math.mechanism).toBe("calculator-grounding");
    expect(math.executive).toBe("unified-selection");
    const disclosure =
      "I am Orion-Synthexis, an Educational AI Technology developed " +
      "by STANBEYOND. Your packs stay on your device and are never " +
      "harvested by the website you are visiting.";
    const id = index.finalizeExternal("who are you", {
      answered: true, mechanism: "identity-soul", confidence: 0.95,
      text: disclosure, citations: [],
    });
    expect(id.text).toBe(disclosure);
    expect(id.executive).toBe("unified-selection");
    // selectAnswer is the same executive selection as finalizeAnswer.
    const exec = S.StanPressAIML.createExecutive();
    const declined = exec.selectAnswer(
      "what is 17 * 6?", "I could not find that.", "decline", 0);
    expect(declined.answered).toBe(true);
    expect(declined.mechanism).toBe("calculator-grounding");
    expect(declined.text).toContain("102");
  });

  it("worker loads the full executive stack + Plugins settings", () => {
    const S = load(["stanpress-ai.js", "stanpress-ai-harness.js"]);
    const H = S.StanPressAIHarness;
    const client = new H.WorkerClient({
      engineUrl: "https://x/stanpress-ai.js",
      harnessUrl: "https://x/stanpress-ai-harness.js",
      config: { reasoningPreset: "off" },
    });
    expect(client.mlUrl).toBe("https://x/stanpress-ai-ml.js");
    expect(client.reasoningUrl).toBe("https://x/stanpress-ai-reasoning.js");
    expect(client.plusUrl).toBe("https://x/stanpress-ai-plus.js");
    expect(client.config).toEqual({ reasoningPreset: "off" });
    const src = H.workerSource(
      client.engineUrl, client.harnessUrl, client.mlUrl,
      client.reasoningUrl, client.plusUrl);
    expect(src).toContain(
      'importScripts("https://x/stanpress-ai.js",' +
      '"https://x/stanpress-ai-reasoning.js",' +
      '"https://x/stanpress-ai-plus.js",' +
      '"https://x/stanpress-ai-ml.js",' +
      '"https://x/stanpress-ai-harness.js")');
    expect(src).toContain("globalThis.STANPRESS_AI_CONFIG=m.config");
    expect(src).toContain("finalizeExternal");
    expect(src).toContain("selection:a.selection");
  });

  it("core-only realm is labeled degraded, not a separate path", () => {
    const S = load(["stanpress-ai.js", "stanpress-ai-harness.js"]);
    const index = new S.StanPressAIHarness.LayeredIndex(siteChunks, []);
    const answer = index.answer("frobnicate widget color");
    expect(answer.executive).toBe("core-fallback");
    expect(answer.attribution).toContain("executive=core-fallback");
    expect(answer.attribution).toContain("brain-process=on");
    expect(answer.selection).toBeNull();
  });
});

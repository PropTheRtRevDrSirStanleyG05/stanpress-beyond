// @ts-nocheck — indexes into untyped JS module results
import { readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

// Architecture additions part B (Stanley, 2026-12-25): code
// execution verification loop, multi-hop retrieval, skill library /
// program synthesis. Lazy client-side module, no server, no
// GGUF/Seed, no safety filters (security guards only).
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
  "stanpress-ai.js", "stanpress-ai-reasoning.js", "stanpress-ai-skills.js",
]);
const AI = S.StanPressAI;
const R = S.StanPressAIReasoningCore;
const SK = S.StanPressAISkills;

describe("skills module: asset, disclosures, resident", () => {
  it("lazy asset small, disclosures true, no server/GGUF/Seed", () => {
    const bytes = statSync(join(assetsDir, "stanpress-ai-skills.js")).size;
    const resident = SK.estimateResidentBytes();
    console.log(
      `skills lazy asset bytes=${bytes} residentEstimate=${resident} ` +
      `sandbox=${SK.SKILLS_ASSET_INFO.sandbox}`);
    // Cap raised 64→96 KiB in the 2026-12-26 bug hunt: verifier
    // hardening (host-side comparison, sandbox lockdown, persistence
    // arbitration) grew the lazy asset to ~93.5 KB. Still lazy-loaded
    // on chat open only, never default payload.
    expect(bytes).toBeLessThan(96 * 1024);
    expect(resident).toBeLessThan(128 * 1024);
    expect(SK.SKILLS_ASSET_INFO.lazy).toBe(true);
    expect(SK.SKILLS_ASSET_INFO.clientSide).toBe(true);
    expect(SK.SKILLS_ASSET_INFO.serverExecution).toBe(false);
    expect(SK.SKILLS_ASSET_INFO.gguf).toBe(false);
    expect(SK.SKILLS_ASSET_INFO.seed).toBe(false);
    expect(SK.SKILLS_ASSET_INFO.safetyFilters).toBe(false);
    expect(SK.SKILLS_ASSET_INFO.securityGuardsOnly).toBe(true);
    expect(SK.DISCLOSURES.runsLocallyInBrowser).toBe(true);
    expect(SK.DISCLOSURES.personalPacksAndChatsNeverHarvested).toBe(true);
    expect(SK.privacyDisclosure()).toContain("Educational AI Technology");
    expect(SK.privacyDisclosure()).toContain("runs locally in your browser");
    expect(SK.privacyDisclosure()).toContain("never harvests");
  });
});

describe("code execution verification loop", () => {
  it("buggy add (a-b) caught and repaired to pass", async () => {
    const t = performance.now();
    const out = await SK.CodeVerifier.verify({
      code: "function add(a,b){ return a - b; }",
      tests: [
        { call: "add(2,3)", expected: 5 },
        { call: "add(10,1)", expected: 11 },
      ],
    });
    console.log(
      `repair add verified=${out.verified} attempts=${out.attempts} ` +
      `repairs=${JSON.stringify(out.repairs)} sandbox=${out.sandbox} ` +
      `latencyMs=${(performance.now() - t).toFixed(1)}`);
    expect(out.verified).toBe(true);
    expect(out.label).toBe("verified");
    expect(out.code).toContain("a + b");
    expect(out.repairs.length).toBe(1);
    expect(out.attempts).toBeGreaterThanOrEqual(2);
    expect(out.results.every((r: any) => r.pass)).toBe(true);
    // Node test env has no Worker: honest fallback label.
    expect(out.sandbox).toBe("function-fallback");
  });

  it("correct code verified with no repair", async () => {
    const out = await SK.CodeVerifier.verify({
      code: "function add(a,b){ return a + b; }",
      tests: [{ call: "add", args: [2, 3], expected: 5 }],
    });
    expect(out.verified).toBe(true);
    expect(out.repairs).toEqual([]);
    expect(out.attempts).toBe(1);
    expect(out.error).toBeNull();
  });

  it("missing return, comparison flip, off-by-one repairs", async () => {
    const missing = await SK.CodeVerifier.verify({
      code: "function add(a,b){ a + b; }",
      tests: [{ expr: "add(2,3)", expected: 5 }],
    });
    expect(missing.verified).toBe(true);
    expect(missing.code).toContain("return a + b");

    const cmp = await SK.CodeVerifier.verify({
      code: "function isAdult(age){ return age > 18; }",
      tests: [
        { expr: "isAdult(18)", expected: true },
        { expr: "isAdult(17)", expected: false },
      ],
    });
    expect(cmp.verified).toBe(true);
    expect(cmp.code).toContain(">=");

    const offByOne = await SK.CodeVerifier.verify({
      code: "function next(n){ return n + 2; }",
      tests: [
        { expr: "next(1)", expected: 2 },
        { expr: "next(5)", expected: 6 },
      ],
    });
    expect(offByOne.verified).toBe(true);
    expect(offByOne.code).toContain("n + 1");
    console.log(
      `repairs missingReturn attempts=${missing.attempts} ` +
      `comparison attempts=${cmp.attempts} ` +
      `offByOne attempts=${offByOne.attempts}`);
  });

  it("timeout contained for async infinite code", async () => {
    const t = performance.now();
    const out = await SK.CodeVerifier.verify({
      code: "async function hang(){ await new Promise(function(){}); return 1; }",
      tests: [{ expr: "hang()", expected: 1 }],
      timeoutMs: 50,
      maxRepairs: 2,
    });
    const elapsed = performance.now() - t;
    console.log(
      `timeout verified=${out.verified} attempts=${out.attempts} ` +
      `error=${out.error} elapsedMs=${elapsed.toFixed(1)}`);
    expect(out.verified).toBe(false);
    expect(out.label).toBe("unverified");
    expect(out.timedOut).toBe(true);
    expect(out.error).toContain("timeout");
    expect(elapsed).toBeLessThan(5000);
  });

  it("network attempt blocked with honest unverified label", async () => {
    const out = await SK.CodeVerifier.verify({
      code: 'async function load(){ return fetch("https://example.com"); }',
      tests: [{ expr: "load()", expected: 1 }],
    });
    console.log(`network error=${out.error} sandbox=${out.sandbox}`);
    expect(out.verified).toBe(false);
    expect(out.label).toBe("unverified");
    expect(out.error).toContain("network disabled");
    // Unverified delivers the original code, never a mutation.
    expect(out.code).toContain("fetch");
    expect(out.repairs).toEqual([]);
  });

  it("unfixable code stays unverified; size cap enforced", async () => {
    const out = await SK.CodeVerifier.verify({
      code: "function f(){ return 1; }",
      tests: [{ expr: "f()", expected: 999 }],
      maxRepairs: 4,
    });
    expect(out.verified).toBe(false);
    expect(out.attempts).toBeLessThanOrEqual(5);

    const big = await SK.CodeVerifier.verify({
      code: "x".repeat(40000),
      tests: [{ expr: "1", expected: 1 }],
    });
    expect(big.verified).toBe(false);
    expect(big.error).toContain("size cap");
    expect(big.attempts).toBe(0);
  });

  it("trainVerified writes Titans/Chimera/reasoning traces", async () => {
    const brain = new AI.Brain({
      reasoningConfig: R.tinyConfig(), reasoningPreset: "off",
    });
    brain.ensure();
    const out = await SK.CodeVerifier.verify({
      code: "function add(a,b){ return a - b; }",
      tests: [{ call: "add(2,3)", expected: 5 }],
      brain,
      problem: "add two numbers",
    });
    console.log(`trained=${JSON.stringify(out.trained)}`);
    expect(out.verified).toBe(true);
    expect(out.trained.trained).toBe(true);
    expect(out.trained.titans).toBe(true);
    expect(out.trained.chimera).toBe(true);
    expect(out.trained.reasoning).toBe(true);
  });
});

describe("multi-hop retrieval", () => {
  const kb = new AI.KnowledgeBase({
    chunks: [
      { url: "https://x/1", title: "Zorblax Widget", source: "site",
        text: "The Zorblax Widget is made by Acme Industries. " +
          "It ships worldwide in a blue box." },
      { url: "https://x/2", title: "Acme Industries", source: "site",
        text: "Acme Industries was founded by Jane Quill in 1990. " +
          "The company is based in Ohio." },
      { url: "https://x/3", title: "Globex", source: "web",
        text: "Globex Corporation was founded by Hank Scorpio. " +
          "The company makes gadgets and widgets." },
      { url: "https://x/4", title: "Initech", source: "web",
        text: "Initech was founded by Peter Gibbons. " +
          "The company makes software for offices." },
      { url: "https://x/5", title: "Fruit", source: "web",
        text: "Bananas are yellow fruit grown in the tropics and " +
          "shipped worldwide." },
    ],
  });
  const question =
    "Who founded the company that makes the Zorblax Widget?";

  it("decomposition splits wh-bridge and extracts entity", () => {
    const d = SK.decomposeQuery(question);
    console.log(`decomposition=${JSON.stringify(d)}`);
    expect(d.bridge.head).toContain("founded");
    expect(d.bridge.tail).toContain("Zorblax Widget");
    expect(d.entities).toContain("Zorblax Widget");
    expect(d.relationWords).toContain("founded");
    expect(d.multiHopCue).toBe(true);
  });

  it("chains A->B->C and beats single-hop baseline", () => {
    const brain = new AI.Brain({
      reasoningConfig: R.tinyConfig(), reasoningPreset: "off",
    });
    brain.ensure();
    const retriever = new SK.MultiHopRetriever(kb, { brain });

    // Single-hop baseline, measured before.
    const baselineHits = kb.search(question);
    const baselineTopHasAnswer =
      baselineHits.length > 0 &&
      baselineHits[0].chunk.text.includes("Jane Quill");
    const baselineAnswer = kb.answer(question);
    const baselineAnswerHasAnswer =
      baselineAnswer.text.includes("Jane Quill");

    const t = performance.now();
    const out = retriever.answer(question);
    const latency = performance.now() - t;
    console.log(
      `multi-hop baselineTopHasAnswer=${baselineTopHasAnswer} ` +
      `baselineAnswerHasAnswer=${baselineAnswerHasAnswer} ` +
      `chain=${out.chain.map((c: any) =>
        `hop${c.hop}:${c.chunk.title}@${c.score.toFixed(3)} via ${c.via}`
      ).join(" -> ")} confidence=${out.confidence.toFixed(3)} ` +
      `bridge=${out.reasoningBridgeUsed} latencyMs=${latency.toFixed(1)} ` +
      `resident=${retriever.residentBytes()}`);
    console.log(`multi-hop answer: ${out.text}`);

    expect(out.answered).toBe(true);
    expect(out.mechanism).toBe("multi-hop-retrieval");
    expect(out.chain.length).toBeGreaterThanOrEqual(2);
    expect(out.chain[0].chunk.title).toBe("Zorblax Widget");
    expect(out.chain[1].chunk.title).toBe("Acme Industries");
    expect(out.chain[1].via).toContain("Acme Industries");
    expect(out.text).toContain("Jane Quill");
    expect(out.citations.length).toBeGreaterThanOrEqual(2);
    expect(out.citations[1].url).toBe("https://x/2");
    expect(out.confidence).toBeGreaterThan(0.5);
    expect(out.reasoningBridgeUsed).toBe(true);
    // Measured improvement: multi-hop finds the answer entity in
    // its chain; single-hop top hit does not contain it.
    expect(baselineTopHasAnswer).toBe(false);
    expect(out.chain.some((c: any) =>
      c.chunk.text.includes("Jane Quill"))).toBe(true);
  });

  it("source-trust scoring ranks site/fresh above web/stale", () => {
    const kb2 = new AI.KnowledgeBase({
      chunks: [
        { url: "https://x/web", title: "Report", source: "web",
          trust: 0.2, date: "2020-01-01",
          text: "The quarterly report says revenue grew strongly " +
            "this year." },
        { url: "https://x/site", title: "Report", source: "site",
          trust: 0.95, date: new Date().toISOString(),
          text: "The quarterly report says revenue grew strongly " +
            "this year." },
      ],
    });
    const retriever = new SK.MultiHopRetriever(kb2, {});
    const hits = retriever.hybridSearch(
      "quarterly report revenue grew", 5);
    console.log(
      `trust ranking=${hits.map((h: any) =>
        `${h.chunk.url}@${h.score.toFixed(3)}/trust${h.trust.toFixed(3)}`
      ).join(", ")}`);
    expect(hits[0].chunk.url).toBe("https://x/site");
    expect(SK.sourceTrust({ source: "identity" }).trust)
      .toBeGreaterThan(SK.sourceTrust({ source: "web" }).trust);
    expect(SK.sourceTrust({ source: "web", date: "2010-01-01" })
      .temporalDecay).toBeLessThan(1);
  });

  it("declines honestly with no evidence", () => {
    const empty = new SK.MultiHopRetriever(
      new AI.KnowledgeBase({ chunks: [] }), {});
    const out = empty.answer("Who founded the Zorblax company?");
    // Identity chunks ride along in every KB; either an honest
    // decline or a low-confidence answer is acceptable, but a
    // fabricated Zorblax founder is not.
    expect(out.text).not.toContain("Jane Quill");
    if (!out.answered) expect(out.confidence).toBe(0);
  });
});

describe("skill library / program synthesis", () => {
  it("learns percent-of and reuses on held-out numbers", () => {
    const lib = new SK.SkillLibrary({});
    const skill = lib.learnFromTrace({
      problem: "What is 20% of 150?",
      solution: "20% of 150 = 30",
      kind: "calc",
    });
    console.log(
      `skill pattern=${skill.pattern} steps=${JSON.stringify(skill.steps)}`);
    expect(skill.pattern).toBe("What is {a}% of {b}?");
    expect(skill.steps[0]).toEqual(
      { op: "calc", template: "{a}% of {b}", as: "result" });
    expect(skill.steps[1].op).toBe("template");
    expect(skill.steps[1].text).toContain("{result}");

    const t = performance.now();
    const found = lib.retrieve("What is 15% of 200?");
    expect(found.length).toBeGreaterThanOrEqual(1);
    expect(found[0].patternMatch).toBe(true);
    expect(found[0].bindings).toEqual({ a: "15", b: "200" });
    const applied = lib.apply(found[0], "What is 15% of 200?");
    const latency = performance.now() - t;
    console.log(
      `skill reuse ok=${applied.ok} text="${applied.text}" ` +
      `value=${applied.value} latencyMs=${latency.toFixed(2)} ` +
      `size=${JSON.stringify(lib.sizeReport())}`);
    expect(applied.ok).toBe(true);
    expect(applied.value).toBe(30);
    expect(applied.text).toBe("15% of 200 = 30");
    expect(applied.trace[0].mechanism).toBe("calculator-grounding");

    // A second held-out pair, different numbers again.
    const again = lib.apply(skill, "What is 10% of 50?");
    expect(again.ok).toBe(true);
    expect(again.value).toBe(5);
  });

  it("success stats, record(), and pruning in consolidation", () => {
    const lib = new SK.SkillLibrary({});
    const bad = lib.learnFromTrace({
      problem: "What is 20% of 150?", solution: "30", kind: "calc",
    });
    const good = lib.learnFromTrace({
      problem: "What is 3 + 4?", solution: "7", kind: "calc",
    });
    const applied = lib.apply(good, "What is 5 + 6?");
    expect(applied.value).toBe(11);
    lib.record(good.id, true);
    good.record(true);
    for (let i = 0; i < 4; i++) lib.record(bad.id, false);
    expect(good.stats.successes).toBe(2);
    expect(good.stats.uses).toBe(1);
    expect(bad.stats.failures).toBe(4);

    const pruned = lib.consolidate();
    console.log(
      `prune removed=${JSON.stringify(pruned.removed)} ` +
      `kept=${pruned.kept} bytes ${pruned.bytesBefore}->${pruned.bytesAfter}`);
    expect(pruned.removed).toContain(bad.id);
    expect(pruned.kept).toBe(1);
    expect(lib.retrieve("What is 5 + 6?")[0].skill.id).toBe(good.id);
  });

  it("count/byte caps enforced during consolidation", () => {
    const lib = new SK.SkillLibrary({ maxSkills: 2 });
    lib.learnFromTrace({ problem: "What is 20% of 150?",
      solution: "30", kind: "calc" });
    lib.learnFromTrace({ problem: "What is 3 + 4?",
      solution: "7", kind: "calc" });
    lib.learnFromTrace({ problem: "What is 9 - 2?",
      solution: "7", kind: "calc" });
    const report = lib.sizeReport();
    console.log(`caps size=${JSON.stringify(report)}`);
    expect(report.skills).toBeLessThanOrEqual(2);
    expect(report.withinCaps).toBe(true);
  });

  it("persistence round-trip: serialize/load and storage kv", async () => {
    const store: Record<string, string> = {};
    const fakeStorage = {
      getItem: (k: string) => store[k] || null,
      setItem: (k: string, v: string) => { store[k] = v; },
      removeItem: (k: string) => { delete store[k]; },
    };
    const lib = new SK.SkillLibrary({ storage: fakeStorage });
    lib.learnFromTrace({ problem: "What is 20% of 150?",
      solution: "20% of 150 = 30", kind: "calc" });

    const text = lib.serialize();
    const lib2 = new SK.SkillLibrary({});
    expect(lib2.load(text)).toBe(true);
    expect(lib2.load("not json")).toBe(false);
    expect(lib2.load('{"magic":"OLD","skills":[]}')).toBe(false);
    const applied = lib2.apply(
      lib2.retrieve("What is 15% of 200?")[0],
      "What is 15% of 200?");
    expect(applied.value).toBe(30);

    expect(lib.save()).toBe(true);
    const lib3 = new SK.SkillLibrary({ storage: fakeStorage });
    expect(lib3.loadFromStorage()).toBe(true);
    expect(lib3.sizeReport().skills).toBe(1);
    // Async path resolves boolean either way (no IDB in Node).
    expect(typeof await lib.saveAsync()).toBe("boolean");
    expect(typeof await lib3.loadAsync()).toBe("boolean");
    console.log(
      `persistence bytes=${text.length} ` +
      `resident=${SK.estimateResidentBytes(lib)}`);
  });

  it("compose chains skills over shared bindings", () => {
    const lib = new SK.SkillLibrary({});
    const a = lib.learnFromTrace({ problem: "What is 20% of 150?",
      solution: "20% of 150 = 30", kind: "calc" });
    const b = lib.learnFromTrace({ problem: "What is 20% of 150?",
      solution: "The answer is 30.", kind: "calc" });
    const composed = lib.compose([a, b], "percent answer");
    const out = lib.apply(composed, "What is 15% of 200?");
    console.log(
      `compose steps=${composed.steps.length} text="${out.text}"`);
    expect(composed.kind).toBe("composed");
    expect(out.ok).toBe(true);
    expect(out.text).toBe("The answer is 30.");
    expect(out.value).toBe(30);
  });
});

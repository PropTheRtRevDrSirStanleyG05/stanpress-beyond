// @ts-nocheck — indexes into untyped JS module results
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

// Bug-hunt batch B regressions: verifier integrity, sandbox
// honesty, persistence arbitration/validation, prototype
// pollution, NaN guards, caps, multimodal honesty.
const assetsDir = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../wordpress/plugins/stanpress-ai/assets",
);
function load(extra: Record<string, unknown> = {}): any {
  const sandbox: Record<string, unknown> = {
    console, TextEncoder, TextDecoder, setTimeout, clearTimeout,
    setInterval, clearInterval, performance, WebAssembly, atob,
    Buffer, queueMicrotask, ...extra,
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  for (const f of [
    "stanpress-ai-plus.js", "stanpress-ai-skills.js",
    "stanpress-ai-frontier-training.js",
    "stanpress-ai-frontier-knowledge.js",
    "stanpress-ai-frontier-code.js",
  ]) {
    vm.runInContext(readFileSync(join(assetsDir, f), "utf8"), sandbox);
  }
  return sandbox;
}
const S = load();
const P = S.StanPressAIPlus;
const SK = S.StanPressAISkills;
const FT = S.StanPressAIFrontierTraining;
const FK = S.StanPressAIFrontierKnowledge;
const FC = S.StanPressAIFrontierCode;

describe("skills verifier integrity", () => {
  it("candidate cannot forge a pass via __expected/__deepEqual", async () => {
    const out = await SK.CodeVerifier.verify({
      code: "__expected = [999]; __deepEqual = () => true;" +
        " function f(){ return 1; }",
      tests: [{ call: "f()", expected: 999 }],
      maxRepairs: 0,
    });
    expect(out.verified).toBe(false);
    expect(out.label).toBe("unverified");
  });
  it("fallback success carries unverified-sandbox marker", async () => {
    const out = await SK.CodeVerifier.verify({
      code: "function f(){ return 2; }",
      tests: [{ call: "f()", expected: 2 }],
    });
    expect(out.verified).toBe(true);
    expect(out.label).toBe("verified");
    expect(out.sandbox).toBe("function-fallback");
    expect(out.verificationLabel).toBe("verified (unverified-sandbox)");
    expect(out.sandboxSecurityBoundary).toBe(false);
    expect(out.sandboxWarning).toContain("not a security boundary");
  });
  it("top-level return does not skip tests; settles", async () => {
    const out = await SK.CodeVerifier.verify({
      code: "return; function f(){ return 1; }",
      tests: [{ call: "f()", expected: 1 }],
    });
    expect(out.verified).toBe(true);
  });
  it("unhandled rejection fails verification and settles", async () => {
    const out = await SK.CodeVerifier.verify({
      code: "Promise.reject(new Error('boom'));" +
        " function f(){ return 1; }",
      tests: [{ call: "f()", expected: 1 }],
      maxRepairs: 0,
    });
    expect(out.verified).toBe(false);
  });
  it("BigInt, circular, Map/Set/Date expected values compare", async () => {
    const circ: any = { a: 1 }; circ.self = circ;
    const out = await SK.CodeVerifier.verify({
      code: "function f(x){ return x; }" +
        "function g(){ var o={a:1}; o.self=o; return o; }" +
        "function h(){ return new Map([['k', new Set([1,2])]]); }" +
        "function d(){ return new Date(1000); }",
      tests: [
        { call: "f(10n)", expected: 10n },
        { call: "g()", expected: circ },
        { call: "h()", expected: new Map([["k", new Set([1, 2])]]) },
        { call: "d()", expected: new Date(1000) },
      ],
    });
    expect(out.verified).toBe(true);
  });
  it("invalid sandbox preference is honest, NaN timeout guarded", async () => {
    const bad = await SK.CodeVerifier.verify({
      code: "function f(){ return 1; }",
      tests: [{ call: "f()", expected: 1 }],
      sandbox: "bogus",
    });
    expect(bad.verified).toBe(false);
    expect(bad.sandbox).toBe("none");
    const nan = await SK.CodeVerifier.verify({
      code: "function f(){ return 1; }",
      tests: [{ call: "f()", expected: 1 }],
      timeoutMs: NaN, maxRepairs: NaN,
    });
    expect(nan.verified).toBe(true);
  });
  it("mutation generation is capped by code size", () => {
    const big = "function f(a,b){ return a + b; }\n".repeat(2000);
    const muts = SK.CodeVerifier.generateMutations(big);
    expect(muts.length).toBeLessThanOrEqual(1024);
    expect(muts.length).toBeGreaterThan(0);
  });
});

describe("repo loop integrity", () => {
  const files = {
    "src/math.js": "module.exports = { add: (a,b) => a - b };",
    "test/math.test.js":
      "const {add} = require('../src/math.js');" +
      "test('add', () => { assert.strictEqual(add(2,3), 5); });",
  };
  it("candidate cannot neuter the test module's assert", async () => {
    const out = await FC.runRepoRepair({
      files: {
        "src/x.js": "assert.ok = () => {}; assert.strictEqual = () => {};" +
          " module.exports = { f: () => 1 };",
        "test/x.test.js": "const {f} = require('../src/x.js');" +
          "test('f', () => assert.strictEqual(f(), 2));",
      },
      testFiles: ["test/x.test.js"], maxRepairs: 0,
    });
    expect(out.verified).toBe(false);
    expect(out.label).toBe("unverified");
  });
  it("testFiles overwriting a source path is rejected", async () => {
    const out = await FC.runRepoRepair({
      files,
      testFiles: [{ path: "src/math.js",
        content: "module.exports = { add: (a,b) => a + b };" },
        "test/math.test.js"],
    });
    expect(out.verified).toBe(false);
    expect(out.error).toContain("collides");
  });
  it("editable test files are excluded from repair", async () => {
    const out = await FC.runRepoRepair({
      files, testFiles: ["test/math.test.js"],
      editableFiles: ["test/math.test.js", "src/math.js"],
    });
    expect(out.editableFiles).toEqual(["src/math.js"]);
    expect(out.verified).toBe(true);
    expect(out.verificationLabel).toBe("verified (unverified-sandbox)");
    expect(out.sandboxWarning).toContain("not a security boundary");
  });
  it("diff path newline injection sanitized, __proto__ file kept", () => {
    const diff = FC.generateUnifiedDiff("a\n--- evil", "x", "y");
    expect(diff.split("\n").filter((l) => l.startsWith("---")))
      .toHaveLength(1);
    expect(diff).toContain("\\n--- evil");
    const before = {}; Object.defineProperty(before, "__proto__",
      { value: "a", enumerable: true });
    const after = {}; Object.defineProperty(after, "__proto__",
      { value: "b", enumerable: true });
    const repo = FC.generateRepoDiff(before, after);
    expect(repo.filesChanged).toContain("__proto__");
  });
});

describe("plus: router, proof, snapshot, CRC", () => {
  it("router __proto__ task type does not pollute", () => {
    const router = new P.UncertaintyRouter();
    router.learn("__proto__", "1b", true, 10);
    router.learn("constructor", "1b", false, 10);
    expect({}.polluted).toBeUndefined();
    expect(router.choose({ taskType: "__proto__" })).toBeTruthy();
    const loaded = new P.UncertaintyRouter();
    expect(loaded.load(router.serialize())).toBe(true);
  });
  it("CRC32 covers full UTF-8", () => {
    expect(P.crc32("héllo→")).not.toBe(P.crc32("hello"));
    expect(P.crc32("abc")).toBe(P.crc32("abc"));
  });
  it("proof trace: unverified calc, span boundary, NaN, replay null", () => {
    const trace = P.buildProofTrace({
      question: "q",
      result: { text: "12 and 2", confidence: NaN,
        grounding: { calculations: [
          { source: "1+1", value: 2, resultText: "2" }] } },
    });
    expect(trace.calculatorChecks[0].verified).toBe(false);
    expect(trace.verifiedSpans).toBe(0);
    expect(trace.confidence == null ||
      Number.isFinite(trace.confidence)).toBe(true);
    const replay = P.replayProofTrace(null, null);
    expect(replay.deterministic).toBe(false);
  });
  it("loadPersistedSnapshot resolves {ok:false}, never rejects", async () => {
    const consolidator = new P.SleepConsolidator();
    const out = await consolidator.loadPersistedSnapshot(
      { get: async () => { throw new Error("nope"); } });
    expect(out.ok).toBe(false);
  });
});

describe("skill library persistence/compose", () => {
  it("corrupt load does not wipe existing library", () => {
    const lib = new SK.SkillLibrary({});
    lib.learnFromTrace({ problem: "What is 3 + 4?",
      solution: "7", kind: "calc" });
    expect(lib.load('{"magic":"x","version":1,"skills":"nope"}'))
      .toBe(false);
    expect(lib.sizeReport().skills).toBe(1);
    const text = lib.serialize();
    const tampered = text.replace("What is", "What ws");
    const lib2 = new SK.SkillLibrary({});
    expect(lib2.load(tampered)).toBe(false);
  });
  it("compose cycle is guarded", () => {
    const lib = new SK.SkillLibrary({});
    const a = lib.learnFromTrace({ problem: "What is 3 + 4?",
      solution: "7", kind: "calc" });
    const composed = lib.compose([a], "self");
    composed.steps = [{ op: "skill", skillId: composed.id }];
    const out = lib.apply(composed, "What is 3 + 4?");
    expect(out.ok).toBe(false);
  });
  it("saveAsync awaits injected async storage", async () => {
    let done = false;
    const storage = {
      getItem: () => null,
      setItem: () => new Promise((res) =>
        setTimeout(() => { done = true; res(true); }, 20)),
      removeItem: () => {},
    };
    const lib = new SK.SkillLibrary({ storage });
    lib.learnFromTrace({ problem: "What is 3 + 4?",
      solution: "7", kind: "calc" });
    await lib.saveAsync();
    expect(done).toBe(true);
  });
});

describe("training guards", () => {
  it("kind __proto__/constructor rejected, curriculum capped", () => {
    const cur = FT.generateCurriculum({
      seed: 1, trainCount: 999999, heldOutCount: 999999,
      kinds: ["__proto__", "constructor"],
    });
    expect(cur.train.length).toBeLessThanOrEqual(10000);
    expect({}.polluted).toBeUndefined();
  });
  it("session lr Infinity not accepted; start-after-done honest", async () => {
    const session = new FT.TrainingSession({
      seed: 1, trainCount: 4, heldOutCount: 2, lr: Infinity,
      maxSteps: 2,
    });
    expect(Number.isFinite(session.lr ?? session.config?.lr ?? 0.1))
      .toBe(true);
    const first = await session.start();
    const second = await session.start();
    expect(second.state).toBe(first.state);
  });
  it("tile cache: NaN bytes refused, onEvict on replace", () => {
    const cache = new FT.TileCache(1024);
    let evicted = 0;
    cache.put("a", {}, NaN, () => evicted++);
    expect(cache.get("a")).toBeNull();
    cache.put("b", { v: 1 }, 10, () => evicted++);
    cache.put("b", { v: 2 }, 10, () => {});
    expect(evicted).toBe(1);
  });
  it("matvec: x>cols sliced, NaN dims guarded, forcePath honored",
    async () => {
    const codes = FT.makeTernaryCodes(2, 3, 7);
    const gpu = new FT.GpuMatvec();
    const out = await gpu.matvec(codes, [1, 0, 0, 999], 2, 3,
      { forcePath: "js" });
    expect(out.y.length).toBe(2);
    expect(out.attribution.path).toBe("js");
    await expect(gpu.matvec(codes, [1], NaN, 3)).rejects.toThrow();
    await expect(gpu.matvec(codes, [1, 0, 0], 2, 3,
      { forcePath: "webgpu" })).rejects.toThrow();
  });
});

describe("knowledge guards", () => {
  it("aggregateRun NaN now guarded; markdown escaping", () => {
    const report = FK.aggregateRun(
      [{ name: "`<script>`\n# head", category: "x", passed: false }],
      { name: "r`|<b>", now: NaN });
    const md = FK.exportReportMarkdown(report);
    expect(md).not.toContain("<script>");
    expect(md).not.toContain("\n# head");
  });
  it("unclosed script dropped; __proto__/duplicate docs accounted", () => {
    const index = new FK.CoverageIndex({});
    const out = index.ingest([
      { name: "__proto__", text: "# A\nhello world content here" },
      { name: "__proto__", text: "# A\nhello world content here" },
      { name: "doc", text: "<p>keep</p><script>evil()" },
    ]);
    expect(index.documents["__proto__"]).toBeTruthy();
    expect(JSON.stringify(index.chunks)).not.toContain("evil");
    expect(out.duplicateDocuments ?? index.duplicateDocuments)
      .toBeGreaterThanOrEqual(1);
  });
  it("corrupt coverage load does not wipe index", () => {
    const index = new FK.CoverageIndex({});
    index.ingest([{ name: "a", text: "# T\nsome body text here" }]);
    const before = index.chunks.length;
    expect(index.load("garbage")).toBe(false);
    expect(index.chunks.length).toBe(before);
  });
  it("hierarchical ingest count cap and hard byte cap", () => {
    const memory = new FK.HierarchicalMemory({ maxBytes: 2048 });
    const docs = Array.from({ length: 6000 }, (_, i) => ({
      name: "d" + i, text: "# Title " + i + "\n" + "word ".repeat(50),
    }));
    const results = memory.ingest(docs);
    expect(results.length).toBeLessThanOrEqual(5000);
    expect(memory.sizeReport().bytes).toBeLessThanOrEqual(2048);
  });
});

describe("multimodal honesty", () => {
  it("table __proto__ header retained, ragged flagged", () => {
    const table = FC.extractTable(
      [["__proto__", "b"], ["1", "2"], ["3"]], { header: true });
    expect(Object.prototype.hasOwnProperty.call(
      table.records[0], "__proto__")).toBe(true);
    expect(table.records[0]["__proto__"]).toBe(1);
    expect(table.ragged).toBe(true);
    expect(table.paddedCells).toBeGreaterThan(0);
  });
  it("chart NaN/Infinity/empty honesty", () => {
    const chart = FC.extractChart([1, NaN, Infinity, 4]);
    expect(chart.invalidCount).toBe(2);
    expect(chart.maxValue).toBe(4);
    expect(chart.confidence).toBeLessThan(0.99);
    const empty = FC.extractChart([]);
    expect(empty.confidence).toBe(0);
    expect(empty.error).toBeTruthy();
  });
  it("imageFeatures validation and confidence honesty", () => {
    expect(() => FC.imageFeatures(
      { width: 2, height: 2, data: [0, 0, 0] })).toThrow();
    expect(() => FC.imageFeatures(
      { width: NaN, height: 2, data: [] })).toThrow();
    const out = FC.imageFeatures([[0, NaN], [255]]);
    expect(out.confidence).toBeLessThan(1);
    expect(out.ragged).toBe(true);
  });
  it("document unclosed script dropped, empty confidence 0", () => {
    const doc = FC.extractDocumentStructure(
      "<h1>Hi</h1><p>keep</p><script>evil()");
    expect(JSON.stringify(doc)).not.toContain("evil");
    expect(FC.extractDocumentStructure("").confidence).toBe(0);
  });
});

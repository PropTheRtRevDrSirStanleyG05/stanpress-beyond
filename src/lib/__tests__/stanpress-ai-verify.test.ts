// @ts-nocheck — indexes into untyped JS module results
import { readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

// Phase-2 part 1: twelve-mechanism internal code verification
// (active Pseudo-AI part, not a callable tool) + dependency /
// license audit. Lazy client-side module, no server, no
// GGUF/Seed, no safety filters (security guards only),
// fail-closed labeling, hash-sealed deterministic proof traces.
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
const S = load(["stanpress-ai.js", "stanpress-ai-verify.js"]);
const V = S.StanPressAIVerify;

const B = {
  fuzzCases: 32, propertyCases: 16, differentialCases: 16,
  contractsCases: 16, coverageCases: 16, mutants: 16,
  complexitySizes: [64, 256, 1024],
};
const CLAMP =
  "function clamp(x, lo, hi) { if (x < lo) { return lo; } " +
  "if (x > hi) { return hi; } return x; }";
const CLAMP_EXAMPLES = [
  { args: [5, 0, 10], expected: 5 },
  { args: [-3, 0, 10], expected: 0 },
  { args: [99, 0, 10], expected: 10 },
  { args: [0, 0, 10], expected: 0 },
  { args: [10, 0, 10], expected: 10 },
];
const statuses = (r: any) =>
  Object.fromEntries(
    Object.entries(r.mechanisms).map(([k, v]: any) => [k, v.status]));

describe("verify module: asset, disclosures, sandbox honesty", () => {
  it("lazy asset bounded, disclosures true, internal not a tool", () => {
    const bytes = statSync(
      join(assetsDir, "stanpress-ai-verify.js")).size;
    console.log(
      `verify lazy asset bytes=${bytes} ` +
      `residentEstimate=${V.estimateResidentBytes()} ` +
      `sandbox=${V.VERIFY_ASSET_INFO.sandbox}`);
    expect(bytes).toBeLessThan(128 * 1024);
    expect(V.estimateResidentBytes()).toBeLessThan(96 * 1024);
    expect(V.VERIFY_ASSET_INFO.lazy).toBe(true);
    expect(V.VERIFY_ASSET_INFO.clientSide).toBe(true);
    expect(V.VERIFY_ASSET_INFO.serverExecution).toBe(false);
    expect(V.VERIFY_ASSET_INFO.gguf).toBe(false);
    expect(V.VERIFY_ASSET_INFO.seed).toBe(false);
    expect(V.VERIFY_ASSET_INFO.safetyFilters).toBe(false);
    expect(V.VERIFY_ASSET_INFO.securityGuardsOnly).toBe(true);
    expect(V.VERIFY_ASSET_INFO.internalVerificationNotCallableTool)
      .toBe(true);
    expect(V.MECHANISMS).toHaveLength(13);
    expect(V.DISCLOSURES.runsLocallyInBrowser).toBe(true);
    expect(V.DISCLOSURES.personalPacksAndChatsNeverHarvested).toBe(true);
    expect(V.privacyDisclosure()).toContain("Educational AI Technology");
    expect(V.privacyDisclosure()).toContain("never harvests");
  });

  it("Node fallback is honestly labeled unverified-sandbox", async () => {
    const r = await V.verifyCode({
      code: "function add(a, b) { return a + b; }",
      examples: [{ args: [2, 3], expected: 5 }],
      budgets: B,
    });
    console.log(
      `sandbox=${r.sandbox} warning=${r.sandboxWarning} ` +
      `label=${r.label} latencyMs=${r.latencyMs}`);
    expect(r.sandbox).toBe("function-fallback");
    expect(r.sandboxVerified).toBe(false);
    expect(r.sandboxWarning).toContain("unverified-sandbox");
  });
});

describe("clean fixture: verified with zero false positives", () => {
  it("full pipeline on clean clamp: verified, no findings", async () => {
    const t = performance.now();
    const r = await V.verifyCode({
      code: CLAMP,
      language: "js",
      examples: CLAMP_EXAMPLES,
      spec: {
        properties: [{
          name: "in-range",
          check: "lo > hi || (result >= lo && result <= hi)",
        }],
        assert: "lo > hi || (result >= lo && result <= hi)",
        complexity: { expected: "O(1)" },
      },
      contracts: { post: ["lo > hi || result >= lo"] },
      reference:
        "function clamp(x, lo, hi) { if (x < lo) { return lo; } " +
        "return x > hi ? hi : x; }",
      manifest: {
        license: "MIT",
        dependencies: { leftpad: "1.3.0" },
        licenses: { leftpad: "MIT" },
      },
      budgets: B,
    });
    console.log(
      `clean clamp label=${r.label} evals=${r.evalsUsed} ` +
      `latencyMs=${(performance.now() - t).toFixed(1)} ` +
      `statuses=${JSON.stringify(statuses(r))}`);
    expect(r.label).toBe("verified");
    expect(r.verified).toBe(true);
    // zero false positives on the clean fixture
    expect(r.mechanisms.static.findings).toEqual([]);
    expect(r.mechanisms.types.findings).toEqual([]);
    expect(r.mechanisms.taint.findings).toEqual([]);
    expect(r.mechanisms.dependencyAudit.findings).toEqual([]);
    for (const name of V.MECHANISMS) {
      expect(r.mechanisms[name].status, name).toBe("pass");
    }
    expect(r.mechanisms.mutation.score).toBe(1);
    expect(r.mechanisms.coverage.coverage).toBeGreaterThan(0);
    expect(r.mechanisms.coverage.canary.ok).toBe(true);
    expect(r.proofTrace.hash).toMatch(/^[0-9a-f]{16}$/);
  });

  it("clean linear sum: verified, O(n) estimate", async () => {
    const r = await V.verifyCode({
      code: "function sum(a) { let s = 0; " +
        "for (let i = 0; i < a.length; i++) { s += a[i]; } return s; }",
      examples: [{ args: [[1, 2, 3]], expected: 6 },
        { args: [[]], expected: 0 }],
      spec: { complexity: { expected: "O(n)" } },
      budgets: B,
    });
    console.log(
      `clean sum label=${r.label} bigO=${r.mechanisms.complexity.bigO} ` +
      `slope=${r.mechanisms.complexity.slope} latencyMs=${r.latencyMs}`);
    expect(r.label).toBe("verified");
    expect(r.mechanisms.complexity.bigO).toBe("O(n)");
    expect(r.mechanisms.static.findings).toEqual([]);
  });
});

describe("1 static analysis", () => {
  it("eval seeded bug caught as error", async () => {
    const r = await V.verifyCode({
      code: "function f(x) { return eval(x); }",
      examples: [{ args: ["1+1"], expected: 2 }],
      budgets: B,
    });
    expect(r.mechanisms.static.status).toBe("fail");
    expect(r.mechanisms.static.findings.some(
      (f: any) => f.rule === "no-eval")).toBe(true);
    expect(r.label).toBe("failed");
  });

  it("loose equality and unbalanced brackets caught", () => {
    const f1 = V.staticAnalysis(
      "function f(a, b) { return a == b; }", "js");
    expect(f1.some((f: any) => f.rule === "eqeqeq" &&
      f.severity === "error")).toBe(true);
    const f2 = V.staticAnalysis("function f(a) { return a; ", "js");
    expect(f2.some((f: any) => f.rule === "unbalanced")).toBe(true);
    // == null idiom is not flagged
    const f3 = V.staticAnalysis(
      "function f(a) { return a == null; }", "js");
    expect(f3.filter((f: any) => f.rule === "eqeqeq")).toEqual([]);
  });

  it("var + unused + unreachable are warnings, not errors", () => {
    const f = V.staticAnalysis(
      "function f(x) { var unusedThing = 1; return x; x + 1; }", "js");
    const rules = f.map((x: any) => x.rule);
    expect(rules).toContain("no-var");
    expect(rules).toContain("unused");
    expect(rules).toContain("unreachable");
    expect(f.every((x: any) => x.severity === "warn")).toBe(true);
  });

  it("duplicate function declaration caught", () => {
    const f = V.staticAnalysis(
      "function f(x) { return x; } function f(x) { return x + 1; }",
      "js");
    expect(f.some((x: any) => x.rule === "duplicate-function"))
      .toBe(true);
  });
});

describe("2 type / shape inference", () => {
  it("JSDoc return-type mismatch caught", async () => {
    const r = await V.verifyCode({
      code: "/** @param {number} x @returns {number} */\n" +
        "function f(x) { return \"nope\"; }",
      examples: [{ args: [1], expected: "nope" }],
      budgets: B,
    });
    expect(r.mechanisms.types.status).toBe("fail");
    expect(r.mechanisms.types.findings.some(
      (f: any) => f.rule === "return-type")).toBe(true);
    expect(r.label).toBe("failed");
  });

  it("literal inference: reassignment type change caught", () => {
    const r = V.typeCheck(
      "function f(x) { let y = 1; y = \"s\"; return x + y; }",
      [], "f");
    expect(r.findings.some((f: any) => f.rule === "type-mismatch"))
      .toBe(true);
  });

  it("example arg shape vs JSDoc param mismatch caught", async () => {
    const r = await V.verifyCode({
      code: "/** @param {number} x @returns {number} */\n" +
        "function f(x) { return x; }",
      examples: [{ args: ["x"], expected: "x" }],
      budgets: B,
    });
    expect(r.mechanisms.types.status).toBe("fail");
    expect(r.mechanisms.types.findings.some(
      (f: any) => f.rule === "arg-type")).toBe(true);
  });

  it("TypeScript annotations stripped and executed", async () => {
    const r = await V.verifyCode({
      code: "function add(a: number, b: number): number " +
        "{ return a + b; }",
      language: "ts",
      examples: [{ args: [2, 3], expected: 5 },
        { args: [-1, 1], expected: 0 }],
      budgets: B,
    });
    console.log(`ts label=${r.label} statuses=` +
      JSON.stringify(statuses(r)));
    expect(r.mechanisms.unit.status).toBe("pass");
    expect(r.mechanisms.types.declaredParams.a).toBe("number");
    expect(r.label).toBe("verified");
  });
});

describe("3 generated unit tests", () => {
  it("buggy add (a-b) caught, label failed", async () => {
    const r = await V.verifyCode({
      code: "function add(a, b) { return a - b; }",
      examples: [{ args: [2, 3], expected: 5 }],
      budgets: B,
    });
    expect(r.mechanisms.unit.status).toBe("fail");
    expect(r.mechanisms.unit.failures[0].got).toBe(-1);
    expect(r.label).toBe("failed");
    expect(r.verified).toBe(false);
  });

  it("call-string examples parsed without evaluation", async () => {
    const r = await V.verifyCode({
      code: "function add(a, b) { return a + b; }",
      examples: [{ call: "add(2, 3)", expected: 5 },
        { call: "add(-1, 1)", expected: 0 }],
      budgets: B,
    });
    expect(r.mechanisms.unit.status).toBe("pass");
    expect(r.mechanisms.unit.tests).toBe(2);
    expect(r.label).toBe("verified");
  });

  it("fail-closed: no oracle means unverified, never verified",
    async () => {
      const r = await V.verifyCode({
        code: "function add(a, b) { return a + b; }",
        budgets: B,
      });
      console.log(`no-oracle label=${r.label} statuses=` +
        JSON.stringify(statuses(r)));
      expect(r.mechanisms.unit.status).toBe("skipped");
      expect(r.label).toBe("unverified");
      expect(r.verified).toBe(false);
    });
});

describe("4 property-based testing with shrinking", () => {
  it("commutativity violation caught and shrunk", async () => {
    const r = await V.verifyCode({
      code: "function sub(a, b) { return a - b; }",
      examples: [{ args: [5, 3], expected: 2 }],
      spec: { properties: ["commutative"] },
      budgets: { ...B, mutants: 0 },
    });
    expect(r.mechanisms.property.status).toBe("fail");
    const cx = r.mechanisms.property.failures[0].counterexample;
    console.log(`commutative counterexample=${JSON.stringify(cx)}`);
    expect(Math.abs(cx.args[0])).toBeLessThanOrEqual(2);
    expect(Math.abs(cx.args[1])).toBeLessThanOrEqual(2);
    expect(r.label).toBe("failed");
  });

  it("nonnegative property catches sign bug", async () => {
    const r = await V.verifyCode({
      code: "function abs(x) { return x; }",
      examples: [{ args: [3], expected: 3 }],
      spec: { properties: ["nonnegative"] },
      budgets: { ...B, mutants: 0 },
    });
    expect(r.mechanisms.property.status).toBe("fail");
    expect(r.mechanisms.property.failures[0].counterexample.args[0])
      .toBeLessThan(0);
  });
});

describe("5 bounded seeded fuzzing", () => {
  it("NaN-on-negative seeded bug caught", async () => {
    const r = await V.verifyCode({
      code: "function f(x) { if (x < 0) { return NaN; } return x; }",
      examples: [{ args: [3], expected: 3 }],
      budgets: { ...B, mutants: 0 },
    });
    expect(r.mechanisms.unit.status).toBe("pass");
    expect(r.mechanisms.fuzz.status).toBe("fail");
    expect(r.mechanisms.fuzz.failures[0].error)
      .toContain("non-finite");
    expect(r.label).toBe("failed");
  });

  it("crash on negative input captured", async () => {
    const r = await V.verifyCode({
      code: "function f(x) { if (x < 0) { throw new Error('neg'); } " +
        "return x; }",
      examples: [{ args: [3], expected: 3 }],
      budgets: { ...B, mutants: 0, propertyCases: 0 },
    });
    expect(r.mechanisms.fuzz.status).toBe("fail");
    expect(r.mechanisms.fuzz.throws).toBeGreaterThan(0);
  });

  it("async hang captured by per-call timeout", async () => {
    const t = performance.now();
    const r = await V.verifyCode({
      code: "async function f(x) { if (x < 0) { " +
        "await new Promise(function () {}); } return x; }",
      examples: [{ args: [1], expected: 1 }],
      budgets: {
        fuzzCases: 16, propertyCases: 0, differentialCases: 0,
        contractsCases: 0, coverageCases: 0, mutants: 0,
        callTimeoutMs: 25, complexitySizes: [16, 64],
      },
    });
    console.log(
      `hang fuzz=${r.mechanisms.fuzz.status} ` +
      `latencyMs=${(performance.now() - t).toFixed(1)}`);
    expect(r.mechanisms.fuzz.status).toBe("fail");
    expect(r.mechanisms.fuzz.failures.some(
      (f: any) => f.timedOut)).toBe(true);
  });
});

describe("loop guard (fallback hang protection)", () => {
  it("synchronous infinite loop throws at cap, does not hang",
    async () => {
      const t = performance.now();
      const r = await V.verifyCode({
        code: "function f(x) { let i = 0; while (i >= 0) { i++; } " +
          "return i; }",
        examples: [{ args: [1], expected: 1 }],
        budgets: { ...B, mutants: 0, propertyCases: 0,
          fuzzCases: 4, coverageCases: 0, loopCap: 100000 },
      });
      console.log(
        `loop-guard label=${r.label} unit=${r.mechanisms.unit.status} ` +
        `latencyMs=${(performance.now() - t).toFixed(1)}`);
      expect(r.mechanisms.unit.status).toBe("fail");
      expect(r.mechanisms.unit.failures[0].error)
        .toContain("loop_guard");
      expect(performance.now() - t).toBeLessThan(10000);
    });
});

describe("6 differential vs reference", () => {
  it("behavior drift from reference caught", async () => {
    const r = await V.verifyCode({
      code: "function add(a, b) { return a + b + 1; }",
      examples: [{ args: [2, 3], expected: 6 }],
      reference: "function add(a, b) { return a + b; }",
      budgets: { ...B, mutants: 0 },
    });
    expect(r.mechanisms.differential.status).toBe("fail");
    expect(r.mechanisms.differential.mismatches.length)
      .toBeGreaterThan(0);
    expect(r.label).toBe("failed");
  });

  it("equivalent rewrite passes differential", async () => {
    const r = await V.verifyCode({
      code: "function add(a, b) { return b + a; }",
      examples: [{ args: [2, 3], expected: 5 }],
      reference: "function add(a, b) { return a + b; }",
      budgets: B,
    });
    expect(r.mechanisms.differential.status).toBe("pass");
    expect(r.label).toBe("verified");
  });
});

describe("7 mutation testing", () => {
  it("weak tests leave surviving mutants and fail the gate",
    async () => {
      const r = await V.verifyCode({
        code: "function f(a, b) { if (a > 0 && b > 0) " +
          "{ return a + b * 2; } if (a < 0) { return a - b; } " +
          "return a * b + 1; }",
        examples: [{ args: [2, 3], expected: 8 }],
        budgets: { ...B, mutationThreshold: 0.9 },
      });
      console.log(
        `mutation score=${r.mechanisms.mutation.score} ` +
        `killed=${r.mechanisms.mutation.killed}/` +
        `${r.mechanisms.mutation.mutants} ` +
        `survived=${JSON.stringify(r.mechanisms.mutation.survived)}`);
      expect(r.mechanisms.mutation.status).toBe("fail");
      expect(r.mechanisms.mutation.survived.length).toBeGreaterThan(0);
      expect(r.mechanisms.mutation.score).toBeLessThan(0.9);
    });

  it("strong examples kill all clamp mutants", async () => {
    const r = await V.verifyCode({
      code: CLAMP, examples: CLAMP_EXAMPLES, budgets: B,
    });
    expect(r.mechanisms.mutation.status).toBe("pass");
    expect(r.mechanisms.mutation.score).toBe(1);
  });
});

describe("8 contracts", () => {
  it("postcondition violation caught during execution", async () => {
    const r = await V.verifyCode({
      code: "function inc(x) { return x - 1; }",
      examples: [{ args: [1], expected: 0 }],
      contracts: { post: [{ name: "increases", check: "result > x" }] },
      budgets: { ...B, mutants: 0 },
    });
    expect(r.mechanisms.contracts.status).toBe("fail");
    expect(r.mechanisms.contracts.failures[0].contract)
      .toBe("increases");
    expect(r.label).toBe("failed");
  });

  it("precondition excludes out-of-domain inputs", async () => {
    const r = await V.verifyCode({
      code: "function inv(x) { return 10 / x; }",
      examples: [{ args: [2], expected: 5 }],
      contracts: {
        pre: ["x !== 0"],
        post: ["Number.isFinite(result)"],
      },
      budgets: { ...B, mutants: 0, fuzzCases: 0 },
    });
    expect(r.mechanisms.contracts.status).toBe("pass");
    expect(r.mechanisms.contracts.preExcluded).toBeGreaterThan(0);
    expect(r.mechanisms.contracts.checked).toBeGreaterThan(0);
  });
});

describe("9 symbolic execution / bounded solving", () => {
  it("abs sign bug refuted with counterexample inside bounds",
    async () => {
      const r = await V.verifyCode({
        code: "function abs(x) { if (x < 0) { return x; } return x; }",
        examples: [{ args: [3], expected: 3 },
          { args: [0], expected: 0 }],
        spec: { assert: "result >= 0" },
        budgets: { ...B, mutants: 0 },
      });
      const sym = r.mechanisms.symbolic;
      console.log(
        `symbolic status=${sym.status} paths=${sym.pathsExplored} ` +
        `feasible=${sym.pathsFeasible} solver=${sym.solver} ` +
        `calcUsed=${sym.calculatorGroundingUsed} ` +
        `cx=${JSON.stringify(sym.counterexamples)}`);
      expect(sym.status).toBe("fail");
      expect(sym.counterexamples[0].args[0]).toBeLessThan(0);
      expect(sym.bounds.maxPaths).toBe(32);
      expect(sym.bounds.maxVars).toBe(6);
      expect(sym.pathsExplored).toBeLessThanOrEqual(32);
      // core module loaded: CalculatorGrounding arithmetic used
      expect(sym.calculatorGroundingUsed).toBe(true);
      expect(r.label).toBe("failed");
    });

  it("symbolic plan: intervals mark infeasible paths", () => {
    const plan = V.symbolicPlan(
      "function f(x) { if (x > 10) { if (x < 0) { return 1; } } " +
      "return 0; }", ["x"], {});
    expect(plan.conditions).toHaveLength(2);
    expect(plan.pathsInfeasible).toBeGreaterThan(0);
    expect(plan.candByVar.x).toContain(11);
    expect(plan.candByVar.x).toContain(-1);
  });
});

describe("10 taint / security scan", () => {
  it("location.search taint reaching innerHTML caught", async () => {
    const r = await V.verifyCode({
      code: "function render() { const q = location.search; " +
        "document.body.innerHTML = q; return 1; }",
      examples: [{ args: [], expected: 1 }],
      budgets: { ...B, fuzzCases: 0, propertyCases: 0, mutants: 0 },
    });
    expect(r.mechanisms.taint.status).toBe("fail");
    expect(r.mechanisms.taint.findings.some(
      (f: any) => f.rule === "taint-flow")).toBe(true);
    expect(r.label).toBe("failed");
  });

  it("hardcoded secret and SQL concatenation caught", () => {
    const f = V.taintScan(
      "const api_key = \"sk-1234567890abcdef\";\n" +
      "function q(db, id) { return db.query(\"SELECT \" + id); }");
    const rules = f.map((x: any) => x.rule);
    expect(rules).toContain("secret-literal");
    expect(rules).toContain("sql-concat");
  });

  it("prototype-pollution assignment caught", () => {
    const f = V.taintScan(
      "function merge(o, k, v) { o.__proto__ = v; return o; }");
    expect(f.some((x: any) => x.rule === "proto-pollution")).toBe(true);
  });
});

describe("11 complexity / resource profiling", () => {
  it("quadratic code claiming O(n) caught by op-count slope",
    async () => {
      const r = await V.verifyCode({
        code: "function pairs(a) { let s = 0; " +
          "for (let i = 0; i < a.length; i++) { " +
          "for (let j = 0; j < a.length; j++) { s += a[i] * a[j]; } } " +
          "return s; }",
        examples: [{ args: [[1, 2]], expected: 9 }],
        spec: { complexity: { expected: "O(n)" } },
        budgets: { ...B, mutants: 0, fuzzCases: 8, propertyCases: 4 },
      });
      const cx = r.mechanisms.complexity;
      console.log(
        `quadratic bigO=${cx.bigO} slope=${cx.slope} ` +
        `points=${JSON.stringify(cx.points.map((p: any) =>
          [p.size, p.opsPerCall]))}`);
      expect(cx.status).toBe("fail");
      expect(cx.bigO).toBe("O(n^2)");
      expect(cx.slope).toBeGreaterThan(1.6);
      expect(cx.loopNestingDepth).toBe(2);
      expect(r.label).toBe("failed");
    });
});

describe("12 coverage, canary, proof trace", () => {
  it("branch coverage estimate and canary on clean clamp", async () => {
    const r = await V.verifyCode({
      code: CLAMP, examples: CLAMP_EXAMPLES, budgets: B,
    });
    expect(r.mechanisms.coverage.branches).toBe(2);
    expect(r.mechanisms.coverage.coverage).toBe(1);
    expect(r.mechanisms.coverage.canary.ok).toBe(true);
  });

  it("regression canary mismatch fails coverage mechanism",
    async () => {
      const r = await V.verifyCode({
        code: "function add(a, b) { return a + b; }",
        examples: [{ args: [2, 3], expected: 5 }],
        spec: { canary: { args: [10, 1], expected: 999 } },
        budgets: B,
      });
      expect(r.mechanisms.coverage.status).toBe("fail");
      expect(r.mechanisms.coverage.canary.ok).toBe(false);
      expect(r.label).toBe("failed");
    });

  it("minCoverage gate fails one-sided tests", async () => {
    const r = await V.verifyCode({
      code: CLAMP,
      examples: [{ args: [5, 0, 10], expected: 5 }],
      budgets: { ...B, coverageCases: 0, minCoverage: 0.9,
        mutants: 0 },
    });
    expect(r.mechanisms.coverage.status).toBe("fail");
    expect(r.mechanisms.coverage.coverage).toBeLessThan(0.9);
  });

  it("proof trace replays deterministically to same verdict",
    async () => {
      const r = await V.verifyCode({
        code: CLAMP, examples: CLAMP_EXAMPLES,
        spec: { assert: "lo > hi || result >= lo" },
        budgets: B,
      });
      const replay = await V.replayProof(r.proofTrace);
      console.log(`replay=${JSON.stringify(replay)}`);
      expect(replay.ok).toBe(true);
      expect(replay.hashVerified).toBe(true);
      expect(replay.replayLabel).toBe("verified");
      expect(replay.mismatches).toEqual([]);
    });

  it("tampered proof trace rejected by hash seal", async () => {
    const r = await V.verifyCode({
      code: "function add(a, b) { return a - b; }",
      examples: [{ args: [2, 3], expected: 5 }],
      budgets: B,
    });
    const forged = { ...r.proofTrace, label: "verified" };
    const replay = await V.replayProof(forged);
    expect(replay.ok).toBe(false);
    expect(replay.reason).toContain("hash mismatch");
  });

  it("same seed reproduces identical statuses and proof hash",
    async () => {
      const input = {
        code: CLAMP, examples: CLAMP_EXAMPLES,
        budgets: { ...B, seed: 424242 },
      };
      const a = await V.verifyCode(input);
      const b = await V.verifyCode(input);
      expect(statuses(a)).toEqual(statuses(b));
      expect(a.proofTrace.hash).toBe(b.proofTrace.hash);
      expect(a.evalsUsed).toBe(b.evalsUsed);
    });
});

describe("dependency / license audit", () => {
  it("unpinned, copyleft, unknown-license flags raised", () => {
    const r = V.auditManifest({
      license: "MIT",
      dependencies: {
        a: "^1.0.0", b: "*", c: "1.2.3",
        d: "git+https://example.invalid/x.git",
      },
      licenses: { a: "MIT", c: "GPL-3.0" },
    });
    console.log(`deps summary=${JSON.stringify(r.summary)}`);
    expect(r.summary.total).toBe(4);
    expect(r.summary.unpinned).toBeGreaterThanOrEqual(2);
    expect(r.summary.copyleft).toBe(1);
    expect(r.summary.licenseUnknown).toBeGreaterThanOrEqual(2);
    const flags = r.dependencies.flatMap((d: any) => d.flags);
    expect(flags).toContain("unpinned-range");
    expect(flags).toContain("unpinned-wildcard");
    expect(flags).toContain("non-registry-source");
  });

  it("pinned permissive manifest is clean; bad JSON fails", () => {
    const ok = V.auditManifest({
      license: "MIT",
      dependencies: { a: "1.0.0" },
      licenses: { a: "Apache-2.0" },
    });
    expect(ok.status).toBe("pass");
    expect(ok.findings).toEqual([]);
    const bad = V.auditManifest("{not json");
    expect(bad.status).toBe("fail");
  });
});

describe("static-only languages and budgets", () => {
  it("clean Python is static-verified, never verified", async () => {
    const r = await V.verifyCode({
      code: "def add(a, b):\n    return a + b\n",
      language: "python",
    });
    console.log(`python label=${r.label} statuses=` +
      JSON.stringify(statuses(r)));
    expect(r.label).toBe("static-verified");
    expect(r.verified).toBe(false);
    expect(r.staticVerified).toBe(true);
    expect(r.mechanisms.unit.status).toBe("skipped");
  });

  it("Python eval fails static verification", async () => {
    const r = await V.verifyCode({
      code: "def f(x):\n    return eval(x)\n",
      language: "python",
    });
    expect(r.label).toBe("failed");
    expect(r.mechanisms.static.status).toBe("fail");
  });

  it("tiny eval budget blocks verified label (fail-closed)",
    async () => {
      const r = await V.verifyCode({
        code: CLAMP, examples: CLAMP_EXAMPLES,
        budgets: { ...B, maxEvals: 5 },
      });
      console.log(`budget label=${r.label} evals=${r.evalsUsed} ` +
        `exceeded=${r.budgetExceeded}`);
      expect(r.label).not.toBe("verified");
      expect(r.verified).toBe(false);
      expect(r.evalsUsed).toBeLessThanOrEqual(5);
    });

  it("oversize code refused as unverified", async () => {
    const r = await V.verifyCode({
      code: "function f(x) { return x; } // " + "x".repeat(70000),
      examples: [{ args: [1], expected: 1 }],
    });
    expect(r.label).toBe("unverified");
    expect(r.mechanisms.static.reason).toContain("exceeds cap");
  });

  it("NaN budgets fall back to defaults, still verified", async () => {
    const r = await V.verifyCode({
      code: "function add(a, b) { return a + b; }",
      examples: [{ args: [2, 3], expected: 5 }],
      budgets: { seed: NaN, maxEvals: NaN, fuzzCases: NaN,
        timeoutMs: Infinity },
    });
    expect(r.label).toBe("verified");
    expect(Number.isFinite(r.seed)).toBe(true);
  });

  it("prototype-pollution-shaped inputs do not pollute", async () => {
    const r = await V.verifyCode({
      code: "function f(o) { return 1; }",
      examples: [{ args: [{ ["__proto__"]: { polluted: 1 } }],
        expected: 1 }],
      manifest: {
        license: "MIT",
        dependencies: { ["__proto__"]: "*", a: "1.0.0" },
        licenses: { a: "MIT" },
      },
      budgets: B,
    });
    expect(({} as any).polluted).toBeUndefined();
    expect(r.mechanisms.dependencyAudit.dependencies
      .map((d: any) => d.name)).toEqual(["a"]);
  });

  it("arrow-function and module.exports entries resolve", async () => {
    const arrow = await V.verifyCode({
      code: "const add = (a, b) => a + b;",
      examples: [{ args: [2, 3], expected: 5 }],
      budgets: B,
    });
    expect(arrow.entry).toBe("add");
    expect(arrow.label).toBe("verified");
    const cjs = await V.verifyCode({
      code: "function add(a, b) { return a + b; }\n" +
        "module.exports = add;",
      examples: [{ args: [2, 3], expected: 5 }],
      budgets: B,
    });
    expect(cjs.mechanisms.unit.status).toBe("pass");
  });
});

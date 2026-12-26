// @ts-nocheck — indexes into untyped JS module results
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { describe, expect, it } from "vitest";
import { personaConfigScript } from "../stanpressAi";

// Calculator grounding (Stanley, 2026-12-25): STANBEYOND Labs
// Calculator embedded in core as an active Pseudo-AI mechanism —
// numeric perception, exact compute, DEQ latent + protected
// values, verification gate, Titans verified traces. Not a tool.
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
const S = load([
  "stanpress-ai.js", "stanpress-ai-reason.js", "stanpress-ai-symbolic.js",
  "stanpress-ai-kb.js", "stanpress-ai-fluency.js", "stanpress-ai-ml.js",
  "stanpress-ai-extra.js",
]);
const AI = S.StanPressAI;
const ML = S.StanPressAIML;
const G = AI.CalculatorGrounding;
const E = G.engines;

describe("calculator grounding: perception + exact compute", () => {
  it("perceives expression, percent, word numbers, units, dates", () => {
    expect(G.perceive("what is 17 * 24?")[0].value).toBe(408);
    expect(G.perceive("what is 15% of 240?")[0].value).toBe(36);
    expect(G.perceive("one plus one")[0].value).toBe(2);
    const unit = G.perceive("convert 5 km to mi")[0];
    expect(unit.value).toBeCloseTo(3.1068559611866697, 12);
    expect(unit.answerText).toContain("mi");
    expect(G.perceive("convert 100 F to C")[0].value)
      .toBeCloseTo(37.77777777777778, 10);
    const dates = G.perceive(
      "how many days between 2026-01-01 and 2026-12-25?");
    expect(dates[0].value).toBe(358);
  });

  it("symbolic traces: derivative, integral, expand", () => {
    expect(G.perceive("derivative of x^3")[0].resultText).toContain("x^2");
    expect(G.perceive("integrate x^2 from 0 to 1")[0].value)
      .toBeCloseTo(1 / 3, 9);
    expect(G.perceive("expand (x+1)^2")[0].answerText).toContain("x*x");
  });

  it("embedded engines: units/matrix/stats/NT/TVM/elements", () => {
    expect(E.ToolsEngine.convertUnits(5, "km", "mi", "Length"))
      .toBeCloseTo(3.1068559611866697, 12);
    expect(E.ToolsEngine.mDet([[1, 2], [3, 4]])).toBeCloseTo(-2, 12);
    expect(E.ToolsEngine.sMean([1, 2, 3, 4])).toBe(2.5);
    expect(E.ToolsEngine.isPrime(97)).toBe(true);
    expect(E.ToolsEngine.isPrime(91)).toBe(false);
    const tvm = E.ToolsEngine.tvmSolve(
      { n: 12, iy: 1, pv: -1000, pmt: 0, fv: null });
    expect(Math.abs(tvm.fv ?? tvm)).toBeGreaterThan(1000);
    expect(E.CalcEngine.evaluate("2+2*3")).toBe(8);
    expect(E.CalcEngine.formatResult(0.1 + 0.2)).toBe("0.3");
    expect(() => E.CalcEngine.evaluate("5/0")).toThrow();
    expect(() => E.CalcEngine.evaluate("bogus(1)")).toThrow();
  });

  it("differential fuzz: 2600 generated expressions, 0 mismatches", () => {
    let seed = 123456789;
    const rnd = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    let mismatches = 0;
    for (let i = 0; i < 2600; i++) {
      const a = Math.floor(rnd() * 200) - 100;
      const b = Math.floor(rnd() * 50) + 1;
      const c = Math.floor(rnd() * 20);
      const op = ["+", "-", "*", "/"][i % 4];
      const expr = `(${a} ${op} ${b}) + ${c} * 2`;
      const base = op === "+" ? a + b : op === "-" ? a - b
        : op === "*" ? a * b : a / b;
      const expected = base + c * 2;
      const got = E.CalcEngine.evaluate(expr);
      if (Math.abs(got - expected) > 1e-9 * Math.max(1, Math.abs(expected))) {
        mismatches++;
      }
    }
    expect(mismatches).toBe(0);
  });

  it("symbolic differential: 40 derivatives checked numerically", () => {
    let mismatches = 0;
    for (let n = 1; n <= 40; n++) {
      const d = E.DiffEngine.differentiate(`x^${n}`).text;
      const x = 1.3;
      const got = E.CalcEngine.evaluate(d.replace(/x/g, `(${x})`));
      const expected = n * Math.pow(x, n - 1);
      if (Math.abs(got - expected) > 1e-6 * Math.max(1, Math.abs(expected))) {
        mismatches++;
      }
    }
    expect(mismatches).toBe(0);
  });
});

describe("calculator grounding: verification gate", () => {
  it("corrects wrong step claim and restated answer", () => {
    const out = G.groundAnswer(
      "compute 17*24", "17 * 24 = 400, so the answer is 400.", true);
    expect(out.text).toContain("408");
    expect(out.text).not.toContain("400");
    expect(out.report.corrected.length).toBe(1);
  });

  it("wrong-draft battery 4/4 through MlBrain.finalizeAnswer", () => {
    const ml = new ML.MlBrain();
    const cases: Array<[string, string, string]> = [
      ["what is 17 * 24?", "400", "408"],
      ["what is 15% of 240?", "35", "36"],
      ["compute 99*99", "99 * 99 = 9701", "9801"],
      ["what is 5 / 0?", "5", "can't compute that exactly"],
    ];
    for (const [q, draft, want] of cases) {
      const r = ml.finalizeAnswer(q, draft, "test", 0.9);
      expect(r.text).toContain(want);
      expect(r.attribution).toContain("calculator-grounding=on");
      expect(r.groundingStatus).toContain("calculations=");
    }
  });

  it("keeps correct drafts and prose/knowledge numerals untouched", () => {
    expect(G.groundAnswer("what is 17 * 24?", "408", true).text).toBe("408");
    const prose = "The treaty was signed in 1848 and ratified later.";
    const out = G.groundAnswer("when was the treaty signed?", prose, true);
    expect(out.text).toBe(prose);
    expect(out.report.corrected.length).toBe(0);
    expect(out.report.untraced).toContain("1848");
  });

  it("disabled gate is identity; status line says off", () => {
    const out = G.groundAnswer("what is 2+2?", "5", false);
    expect(out.text).toBe("5");
    expect(G.statusLine(out.report)).toBe("calculator-grounding=off");
    const brain = new AI.Brain({ calculatorGroundingEnabled: false });
    const d = brain.process("what is 17 * 24?", true);
    expect(d.groundingStatus).toBe("calculator-grounding=off");
    expect(d.grounding.calculations.length).toBe(0);
  });

  it("fail-closed in KnowledgeBase.answer, no guessed numeral", () => {
    const kb = new AI.KnowledgeBase({ version: 1, chunks: [] });
    const r = kb.answer("what is 5 / 0?");
    expect(r.text).toContain("can't compute that exactly");
    expect(r.mechanism).toBe("calculator-grounding");
    expect(r.grounding.hedged.length).toBe(1);
  });
});

describe("calculator grounding: wiring on every answer", () => {
  it("Brain.process perceives, injects, writes Titans traces deduped", () => {
    const brain = new AI.Brain();
    const d = brain.process("what is 17 * 24?", true);
    expect(d.grounding.calculations[0].value).toBe(408);
    expect(d.groundingStatus).toContain("calculator-grounding=on");
    expect(brain.titans.updates).toBeGreaterThan(0);
    const updatesAfterFirst = brain.titans.updates;
    brain.process("what is 17 * 24?", true);
    // Same trace deduped: only the normal chimera/train write adds.
    expect(brain.titans.updates).toBeLessThanOrEqual(updatesAfterFirst + 1);
    expect(Object.keys(brain.calcTraceKeys).length).toBe(1);
  });

  it("declined math question answered from exact trace; retrieval gated", () => {
    const kb = new AI.KnowledgeBase({
      version: 1,
      chunks: [{
        url: "a", title: "Paris", source: "site",
        text: "Paris is the capital of France. It has the Eiffel Tower.",
      }],
    });
    const math = kb.answer("what is 17 * 24?");
    expect(math.answered).toBe(true);
    expect(math.text).toContain("408");
    expect(math.groundingStatus).toContain("calculator-grounding=on");
    const hit = kb.answer("What is the capital of France?");
    expect(hit.answered).toBe(true);
    expect(hit.grounding.enabled).toBe(true);
    const miss = kb.answer("zzzqqq unknown topic xyzzy");
    expect(miss.answered).toBe(false);
    expect(miss.grounding.enabled).toBe(true);
  });

  it("numeric QA 30q through Pseudo-AI: OFF 29/30, ON 30/30, hallucinated 0/0", () => {
    const QA: Array<[string, number]> = [
      ["what is 17 * 24?", 408], ["what is 15% of 240?", 36],
      ["what is 99 * 99?", 9801], ["what is 144 / 12?", 12],
      ["what is 2^10?", 1024], ["what is sqrt(144)?", 12],
      ["one plus one", 2], ["what is 7 + 8 * 3?", 31],
      ["what is (7 + 8) * 3?", 45], ["what is 100 - 37?", 63],
      ["what is 6 * 7?", 42], ["what is 81 / 9?", 9],
      ["what is 20% of 150?", 30], ["what is 3^4?", 81],
      ["what is 5! ?", 120], ["convert 5 km to mi", 3.10685596119],
      ["convert 100 F to C", 37.7777777778],
      ["convert 2 kg to lb", 4.4092452437],
      ["what is 0.1 + 0.2?", 0.3], ["what is 123 + 456?", 579],
      ["what is 1000 / 8?", 125], ["what is 9 * 9 * 9?", 729],
      ["what is 50% of 86?", 43], ["what is 2.5 * 4?", 10],
      ["what is 18 - 5 - 3?", 10], ["what is 4^3?", 64],
      ["what is 360 / 12?", 30], ["what is 11 * 11?", 121],
      ["what is 75% of 200?", 150], ["what is 1 / 4?", 0.25],
    ];
    const run = (enabled: boolean) => {
      const kb = new AI.KnowledgeBase({ version: 1, chunks: [] });
      kb.brain.calculatorGroundingEnabled = enabled;
      let correct = 0, hallucinated = 0;
      for (const [q, exp] of QA) {
        const r = kb.answer(q);
        const nums = G.numeralsIn(r.text).map(Number);
        const ok = nums.some((v: number) =>
          Math.abs(v - exp) <= 1e-6 * Math.max(1, Math.abs(exp)));
        if (ok) correct++;
        else if (r.answered && nums.length) hallucinated++;
      }
      return { correct, hallucinated };
    };
    // Existing exact tiers already answer 29/30 with grounding off
    // (word numbers are the miss); grounding closes it to 30/30.
    expect(run(false)).toEqual({ correct: 29, hallucinated: 0 });
    expect(run(true)).toEqual({ correct: 30, hallucinated: 0 });
  });

  it("settings plumbing: persona config carries the toggle, default on", () => {
    expect(personaConfigScript({ personaName: "Ada", personaVoice: "" }))
      .toContain('"calculatorGroundingEnabled":true');
    expect(personaConfigScript(
      { personaName: "Ada", personaVoice: "" },
      { calculatorGroundingEnabled: false }))
      .toContain('"calculatorGroundingEnabled":false');
  });
});

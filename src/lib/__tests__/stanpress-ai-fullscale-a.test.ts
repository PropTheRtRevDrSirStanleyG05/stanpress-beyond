// @ts-nocheck — parity vectors index into untyped JS module results
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

// Full-scale replacement pass A parity vectors:
// pseudo_symbolic2.rs (Reservoir/CfC/DEQ/FF), pseudo_everywhere.rs,
// paradigms_*.rs harness reports, pseudo_math2.rs (all 144 Rust test
// vectors), editor.js appendFallback.
const assets = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../wordpress/plugins/stanpress-ai/assets",
);
function load(...files: string[]) {
  const sandbox: Record<string, unknown> = {
    console, TextEncoder, TextDecoder, setTimeout,
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  for (const f of files)
    vm.runInContext(readFileSync(join(assets, f), "utf8"), sandbox);
  return sandbox;
}
const S = load("stanpress-ai-symbolic.js").StanPressAISymbolic as any;
const R = load("stanpress-ai-reason.js").StanPressAIReason as any;

describe("pseudo_symbolic2.rs full-scale structures", () => {
  it("constants exact (LIQUID/DEQ/FF/reservoir)", () => {
    expect(S.LIQUID_WIDTH).toBe(8);
    expect(S.LIQUID_HORIZONS).toEqual([0.25, 1, 4]);
    expect(S.DEQ_WIDTH).toBe(16);
    expect(S.DEQ_SYMBOLIC_LANES).toBe(2);
    expect([S.DEQ_MIN_ITERATIONS, S.DEQ_MAX_ITERATIONS]).toEqual([4, 32]);
    expect([S.FF_WIDTH, S.FF_LAYERS, S.FF_MARGIN, S.FF_LEARNING_RATE])
      .toEqual([16, 2, 0.25, 0.003]);
    expect(S.RESERVOIR_FORGETTING).toBe(0.99);
    expect(S.MAX_RESERVOIR_WIDTH).toBe(128);
    expect(S.RESERVOIR_RIDGE).toBe(0.01);
    expect(S.crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
  });
  it("CfC 4 dense 8x8 matrices, coeff formula, [3][8] state, RMS step", () => {
    const c = new S.CfcCell();
    expect(c.width).toBe(8);
    expect(c.states).toHaveLength(3);
    expect(c.states[0]).toHaveLength(8);
    const coeff = (i: number, scale: number) =>
      (((i * 13 + 7) % 17) - 8) * scale / 8;
    for (const [mat, off, scale] of [
      [c.inputWeights, 0, 0.12], [c.recurrentWeights, 5, 0.08],
      [c.tauInputWeights, 9, 0.16], [c.tauRecurrentWeights, 3, 0.06],
    ] as const) {
      expect(mat).toHaveLength(64);
      mat.forEach((v: number, i: number) =>
        expect(v).toBeCloseTo(coeff(i + off, scale), 12));
    }
    expect(c.bias).toEqual(new Array(8).fill(0));
    expect(c.tauBias).toEqual(new Array(8).fill(0.5));
    const rms = c.step(new Float32Array(8).fill(0.5), 1);
    expect(rms).toHaveLength(3);
    // Faster horizon moves less than slower for same input from zero.
    expect(rms[0]).toBeLessThan(rms[1]);
    expect(rms[1]).toBeLessThan(rms[2]);
    expect(c.surpriseThresholdScale()).toBeGreaterThanOrEqual(0.8);
    expect(c.surpriseThresholdScale()).toBeLessThanOrEqual(1.2);
    const c2 = new S.CfcCell();
    c2.observeText("the cat sat on the mat");
    expect([...c2.states[1]].some((v: number) => v !== 0)).toBe(true);
    expect(S.specialistFeatureGains("unrelated")).toHaveLength(8);
  });
  it("DenseDeq width16 lanes2 iterations 4..32 default 4, exact weights", () => {
    const d = new S.DenseDeq();
    expect(d.width).toBe(16);
    expect(d.iterations).toBe(4);
    expect(d.setIterations(3)).toBe(false);
    expect(d.setIterations(33)).toBe(false);
    expect(d.setIterations(32)).toBe(true);
    expect(d.setIterations(4)).toBe(true);
    d.recurrentWeights.forEach((v: number, i: number) => {
      const row = Math.floor(i / 16), col = i % 16;
      expect(v).toBeCloseTo((((row * 7 + col * 11) % 13) - 6) * 0.002, 12);
    });
    d.inputWeights.forEach((v: number, i: number) => {
      const row = Math.floor(i / 16), col = i % 16;
      expect(v).toBeCloseTo((((row * 5 + col * 3 + 2) % 11) - 5) * 0.012, 12);
    });
    const [state, residual] = d.solveWithMicrocall(
      new Float32Array(16).fill(0.5),
      (iteration: number) => iteration === 0 ? [0.06, -0.06] : null);
    expect(state).toHaveLength(16);
    expect([...state].every((v: number) => Math.abs(v) <= 1)).toBe(true);
    expect(residual).toBeGreaterThanOrEqual(0);
    expect(d.residual).toBe(residual);
  });
  it("LocalForwardForward FF_WIDTH=16 layered, biases 0.05, mean-square goodness", () => {
    const ff = new S.LocalForwardForward();
    expect(ff.dim).toBe(16);
    expect(ff.weights).toHaveLength(2);
    expect(ff.weights[0]).toHaveLength(256);
    expect(ff.biases[0]).toEqual(new Array(16).fill(0.05));
    ff.weights.forEach((layer: number[], l: number) =>
      layer.forEach((v, i) => {
        const row = Math.floor(i / 16), col = i % 16;
        expect(v).toBeCloseTo(
          (((row * 11 + col * 7 + l * 5) % 17) - 8) * 0.012, 12);
      }));
    const feats = S.LocalForwardForward.features("hello");
    expect(feats).toHaveLength(16);
    expect(ff.goodness(feats)).toBeGreaterThanOrEqual(0);
    expect(ff.hasVerifiedUpdates()).toBe(false);
    ff.learnPair("verified query about a system",
      "verified answer with the supporting facts");
    expect([ff.positiveUpdates, ff.negativeUpdates]).toEqual([1, 1]);
    expect(ff.hasVerifiedUpdates()).toBe(true);
    const hint = S.forwardForwardHint(ff, "query", "verified answer");
    expect(Math.abs(hint)).toBeLessThanOrEqual(0.05);
    const restored = S.LocalForwardForward.fromState(ff.state());
    expect(restored.positiveUpdates).toBe(1);
    expect(S.LocalForwardForward.fromState(
      { weights: [[9]], biases: [[0]], positive_updates: 0,
        negative_updates: 0 })).toBeNull();
    const soft = new S.LocalForwardForward();
    expect(soft.learnSoftCandidates("prompt",
      [[["a", 0.9], ["b", 0.1]], [["c", 1]]])).toBe(3);
  });
  it("Reservoir lambda 0.99 MAX128, deterministic taps/win, RLS, binary state", () => {
    const r = new S.Reservoir(32);
    expect(r.lambda).toBe(0.99);
    expect(r.source).toHaveLength(96);
    expect(r.win[0]).toBeCloseTo((5 % 31 - 15) / 15, 12);
    expect(() => new S.Reservoir(129)).toThrow(/width out of bounds/);
    expect(() => new S.Reservoir(0)).toThrow(/width out of bounds/);
    // learnOne returns pre-update prediction (Rust), error tracked apart.
    expect(r.learnOne(0.5, 0.5)).toBe(0);
    const trained = new S.Reservoir(32);
    for (let i = 0; i < 200; i++)
      trained.learnOne(Math.sin(i * 0.1), Math.sin((i + 1) * 0.1));
    expect(Math.abs(trained.lastError)).toBeLessThan(0.05);
    const bytes = trained.toBytes();
    expect(new TextDecoder().decode(bytes.subarray(0, 8))).toBe("RLSRSV1\0");
    const restored = S.Reservoir.fromBytes(bytes);
    expect(restored.n).toBe(32);
    expect([...restored.state]).toEqual([...trained.state]);
    const corrupt = Uint8Array.from(bytes); corrupt[20] ^= 0xff;
    expect(S.Reservoir.fromBytes(corrupt)).toBeNull();
    // Disjoint doubling growth to the 128 cap.
    const g = new S.Reservoir(32);
    expect(g.growDisjoint()).toBe(32); expect(g.n).toBe(64);
    expect(g.growDisjoint()).toBe(64); expect(g.n).toBe(128);
    expect(g.growDisjoint()).toBe(0); expect(g.n).toBe(128);
  });
});

describe("pseudo_everywhere.rs (all surfaces exported + functional)", () => {
  it("Rust test vectors: registry/code/memory/routing/training/agents", () => {
    const reg = new S.TierRegistry();
    reg.record(S.attributionPseudo("chat", "symbolic-math", 1, 1024));
    reg.record({ surface: "chat", tier: "orion-synthexis",
      mechanism: "generated", confidence: null, expert_wakes: 1,
      resident_bytes: 1 << 30, latency_us: 5000 });
    expect(reg.coverage("chat")).toBe(0.5);
    expect(reg.totalWakesSaved()).toBe(1);
    expect(S.attributionJson(S.attributionPseudo("api", "bm25", 0.9, 10)))
      .toContain('"expert_wakes":0');
    expect(S.attributionJson(S.attributionPseudo("api", "bm25", 0.9, 10)))
      .toContain('"confidence":0.900');
    expect(reg.markdown()).toContain("| chat | 2 | 1 |");
    expect(S.Surface.ALL).toHaveLength(11);
    expect(S.sortImports("use b;\nuse a;\nuse a;\nfn x() {}"))
      .toBe("use a;\nuse b;\nfn x() {}");
    expect(S.renameIdentifier("foo + foobar + foo", "foo", "bar"))
      .toEqual(["bar + foobar + bar", 2]);
    expect(S.boilerplate("rust-test", "works")).toContain("#[test]");
    expect(S.boilerplate("nope", "x")).toBeNull();
    expect(S.explainError("error: borrow of moved value")).not.toBeNull();
    expect(S.regexCheck("(.+)+")).toHaveLength(1);
    expect(S.regexCheck("^[a-z]+$")).toEqual([]);
    const facts = new S.FactStore();
    expect(facts.put("Capital", "Paris", null)).toBeNull();
    expect(facts.put("capital", "Paris", null)).toBeNull();
    expect(facts.put("capital", "Lyon", null)).toContain("contradiction");
    facts.put("temp", "x", 10);
    expect(facts.get("temp", 11)).toBeNull();
    expect(facts.pruneExpired(11)).toBe(1);
    expect(S.routeCheapest(
      [["expert", 0.99, 1000000], ["pseudo-ai", 0.9, 100]], 0.8))
      .toBe("pseudo-ai");
    expect(S.routeCheapest([["pseudo-ai", 0.5, 100]], 0.8)).toBeNull();
    expect(S.seedifyRecommend(true, true, "Q1_0")[0]).toBe("native-bpw");
    expect(S.seedifyRecommend(false, true, "Q4_K_M")[1]).not.toBeNull();
    expect(S.seedifyRecommend(false, false, "Q4_K_M")[0])
      .toBe("archive quality_3bpw_v2");
    const [mlp, emb, attn] = S.sensitivityBpw(3.24);
    expect(mlp).toBeGreaterThan(emb); expect(emb).toBeGreaterThan(attn);
    const docs = ["the quick brown fox jumps",
      "the quick brown fox jumps",
      "completely different text here now", "I can't help with that"];
    const [keep, removed] = S.dedupeDataset(docs, 0.8);
    expect([keep.length, removed]).toEqual([3, 1]);
    expect(S.refusalAudit(docs)).toEqual([3]);
    expect(S.curriculumOrder(docs)).toHaveLength(4);
    const checklist = S.Checklist.fromTemplate("bugfix");
    expect(checklist.next()).toBe("reproduce");
    expect(checklist.complete("reproduce")).toBe(true);
    expect(checklist.progress()).toEqual([1, 5]);
    expect(S.Checklist.fromTemplate("feature").next()).toBe("spec");
    expect(S.Checklist.fromTemplate("release").next()).toBe("tests green");
    expect(S.Checklist.fromTemplate("nope")).toBeNull();
  });
});

describe("paradigms_*.rs harness reports", () => {
  it("byte accounting pinned (Rust matched_byte_accounting)", () => {
    expect(new S.DynPredictiveCoder(32, 16, 0.18, 1).bytes()).toBe(32 * 16 * 4);
    expect(new S.DynMlp(2, 20, 2, 1).params()).toBe(102);
    expect(new S.DynMlp(16, 32, 1, 1).params()).toBe(577);
    expect(new S.DynMlp(8, 7, 64, 1).params()).toBe(575);
    expect(new S.DynDiagonalSsm(8, 3, 2, 1).params()).toBe(8 + 24 + 16);
    expect(S.dynKoopmanLift([2, 3])).toEqual(
      [1, 2, 3, 4, 6, 9, 8, 12, 18, 27]);
    for (const fn of ["ablatePredictiveCoding", "ablateActiveInference",
      "ablateKoopman", "ablateOdeSsm", "ablateEbm", "runEsAblation",
      "runCurriculumAblation", "runSyntheticAblation", "runModAblation",
      "runSparseAblation"])
      expect(typeof S[fn], fn).toBe("function");
  });
  it("ablate_active_inference report (EFE beats greedy exploring)", () => {
    const report = S.ablateActiveInference();
    expect(report.bytes).toBe(64);
    expect(report.explore_regime).toHaveLength(7);
    expect(report.exploit_regime).toHaveLength(5);
    const greedy = report.explore_regime[0];
    const efe = report.explore_regime.find(
      (r: any) => r.name === "EFE beta=4");
    expect(efe.regret).toBeLessThan(greedy.regret);
  }, 60000);
  it("ablate_predictive_coding report (PC beats encoder in-dist)", () => {
    const report = S.ablatePredictiveCoding();
    expect(report.pc_bytes).toBe(2048);
    expect(report.regimes).toHaveLength(4);
    expect(report.iter_curve.map((c: any) => c[0])).toEqual([1, 5, 20, 80]);
    expect(report.regimes[0][1]).toBeLessThan(report.regimes[0][3]);
  }, 60000);
  it("run_mod_ablation matched steps; wins heterogeneous, loses homogeneous", () => {
    const het = S.runModAblation(1, true, 0.35);
    expect(het.total_steps).toBe(3 * het.tokens);
    expect(het.fixed_deep_steps).toBe(8 * het.tokens);
    expect(het.mod_router).toBeLessThan(het.fixed);
    expect(het.oracle).toBeLessThanOrEqual(het.mod_router + 1e-6);
    const hom = S.runModAblation(1, false, 0.35);
    expect(hom.mod_router).toBeGreaterThan(hom.fixed);
  }, 60000);
  it("run_curriculum/synthetic ablation report shapes", () => {
    const curr = S.runCurriculumAblation(1);
    expect(curr.steps).toBe(9000);
    expect(curr.curriculum).toHaveLength(5);
    expect(curr.shuffled).toHaveLength(5);
    expect(curr.anti).toHaveLength(5);
    const synth = S.runSyntheticAblation(1);
    expect([synth.steps, synth.real_n, synth.synth_n]).toEqual([6000, 240, 4000]);
    expect(synth.real_plus_synth[3]).toBeLessThan(synth.real_only[3]);
    expect(synth.real_plus_shifted[3]).toBeGreaterThan(synth.real_only[3]);
  }, 60000);
});

// All 144 close/none vectors from pseudo_math2.rs #[test]s.
const MATH_VECTORS: [string, number | null][] = [
  ["What is 3/4 of 80?", 60.0],
  ["Find two fifths of 50.", 20.0],
  ["What is half of 96?", 48.0],
  ["Three quarters of 100 students passed. How many passed?", 75.0],
  ["Marta ate 2/5 of 50 grapes. How many grapes are left?", 30.0],
  ["He spent a third of 90 dollars. How much money is left?", 60.0],
  ["3/4 of a number is 27. What is the number?", 36.0],
  ["What is 1 1/2 of 20?", 30.0],
  ["What is 15% of 200?", 30.0],
  ["Increase 80 by 25%. What is the new value?", 100.0],
  ["Decrease 80 by 25 percent. What is the result?", 60.0],
  ["A jacket costs 80 dollars with a 25% discount. What is the price?", 60.0],
  ["A jacket costs 80 dollars with a 25% discount. How much is the discount amount?", 20.0],
  ["A meal costs 50 dollars plus 10% tax. What is the total?", 55.0],
  ["Sales rose from 80 to 100. What is the percent increase?", 25.0],
  ["Sales fell from 100 to 80. What is the percent decrease?", 20.0],
  ["What percent of 200 is 50?", 25.0],
  ["50 is what percent of 200?", 25.0],
  ["After a 20% increase, the price is 120 dollars. What was the original price?", 100.0],
  ["20% of a number is 14. What is the number?", 70.0],
  ["Ana can paint a fence in 6 hours and Ben can paint it in 3 hours. Working together, how long will they take?", 2.0],
  ["One pipe can fill a tank in 4 hours and another pipe can empty the tank in 6 hours. If both are open, how long will it take to fill the tank?", 12.0],
  ["A machine produces 12 widgets per hour. How many widgets does it produce in 5 hours?", 60.0],
  ["A cyclist travels 240 miles in 4 hours. What is her speed in miles per hour?", 60.0],
  ["A father is 3 times as old as his son. Together their ages sum to 48. How old is the son?", 12.0],
  ["A father is 3 times as old as his son. Together their ages sum to 48. How old is the father?", 36.0],
  ["Maria is twice as old as Leo. The sum of their ages is 36. How old is Maria?", 24.0],
  ["A mother is 5 years older than her daughter and their ages sum to 45. How old is the daughter?", 20.0],
  ["In 5 years, a father will be twice as old as his son. The father is 40 years old now. How old is the son now?", 17.5],
  ["Mia is 14 years old. How old will she be in 6 years?", 20.0],
  ["Tom is 20 years old. How old was he 6 years ago?", 14.0],
  ["Two numbers sum to 50 and their difference is 10. What is the larger number?", 30.0],
  ["Two numbers sum to 50 and their difference is 10. What is the smaller number?", 20.0],
  ["Together Ana and Ben have 50 marbles. Ana has 10 more than Ben. How many marbles does Ana have?", 30.0],
  ["Together Ana and Ben have 50 marbles. Ana has 10 more than Ben. How many marbles does Ben have?", 20.0],
  ["x + y = 30, x - y = 8. Find x.", 19.0],
  ["x + y = 30, x - y = 8. Find y.", 11.0],
  ["2x + 3y = 12, x - y = 1. What is x?", 3.0],
  ["The sum of three consecutive integers is 51. What is the smallest integer?", 16.0],
  ["The sum of three consecutive integers is 51. What is the largest integer?", 18.0],
  ["The sum of 4 consecutive even integers is 52. What is the smallest?", 10.0],
  ["The product of two consecutive integers is 72. What is the larger integer?", 9.0],
  ["The smallest of 4 consecutive integers is 7. What is their sum?", 34.0],
  ["Convert 5 kilometers to meters.", 5000.0],
  ["How many minutes are in 3 hours?", 180.0],
  ["How many centimeters are in 2.5 meters?", 250.0],
  ["Convert 100 degrees Celsius to Fahrenheit.", 212.0],
  ["Convert 32 degrees Fahrenheit to Celsius.", 0.0],
  ["How many cents are in 7 dollars?", 700.0],
  ["How many eggs are in 3 dozen?", 36.0],
  ["Convert 2 kilograms to grams.", 2000.0],
  ["How many seconds are in 2 minutes?", 120.0],
  ["In how many ways can a committee of 3 be chosen from 10 people?", 120.0],
  ["How many permutations are there of 7 items taken 4 at a time?", 840.0],
  ["In how many ways can 5 books be arranged on a shelf?", 120.0],
  ["What is 10 choose 3?", 120.0],
  ["What is the factorial of 6?", 720.0],
  ["A bag has 3 red marbles and 7 blue marbles. What is the probability of drawing a red marble?", 0.3],
  ["A bag has 3 red marbles and 7 blue marbles. What is the probability of drawing a blue marble?", 0.7],
  ["What is the probability of rolling a 6 on a fair die?", 0.16666666666666666],
  ["What is the probability of rolling an even number on a fair die?", 0.5],
  ["What is the probability of getting heads when flipping a coin?", 0.5],
  ["What is the probability of drawing an ace from a standard deck of cards?", 0.07692307692307693],
  ["An arithmetic sequence has first term 3 and common difference 4. What is the 10th term?", 39.0],
  ["A geometric sequence has first term 2 and common ratio 3. What is the 5th term?", 162.0],
  ["What is the next term in the sequence 3, 7, 11, 15, ...?", 19.0],
  ["What is the next term in the sequence 2, 6, 18, 54, ...?", 162.0],
  ["What is the sum of the integers from 1 to 100?", 5050.0],
  ["What is the sum of the first 20 positive integers?", 210.0],
  ["What is the sum of the first 10 even numbers?", 110.0],
  ["Solve x^2 - 5x + 6 = 0. What is the larger root?", 3.0],
  ["Solve x^2 - 5x + 6 = 0. What is the smaller root?", 2.0],
  ["What is the sum of the roots of x^2 - 5x + 6 = 0?", 5.0],
  ["What is the product of the roots of x^2 - 5x + 6 = 0?", 6.0],
  ["Solve 3x + 5 = 20 for x.", 5.0],
  ["Solve 2(x + 3) = 14.", 4.0],
  ["Solve x/4 = 6.", 24.0],
  ["What is the discriminant of x^2 + 3x + 2?", 1.0],
  ["What is 2^10?", 1024.0],
  ["What is 3 squared?", 9.0],
  ["What is 4 cubed?", 64.0],
  ["What is the square root of 144?", 12.0],
  ["What is the cube root of 27?", 3.0],
  ["What is log base 2 of 32?", 5.0],
  ["What is log base 10 of 1000?", 3.0],
  ["If 2^x = 32, what is x?", 5.0],
  ["What is 2 to the power of 8?", 256.0],
  ["A rectangle has length 8 and width 5. What is its area?", 40.0],
  ["A rectangle has length 8 and width 5. What is its perimeter?", 26.0],
  ["A square has side 9. What is its area?", 81.0],
  ["A triangle has base 10 and height 6. What is its area?", 30.0],
  ["A circle has radius 7. What is its circumference in terms of pi?", 14.0],
  ["A circle has radius 3. What is its area in terms of pi?", 9.0],
  ["A cube has side 4. What is its volume?", 64.0],
  ["A box has length 3, width 4, and height 5. What is its volume?", 60.0],
  ["A right triangle has legs of 3 and 4. What is the hypotenuse?", 5.0],
  ["What is the sum of the interior angles of a hexagon?", 720.0],
  ["What is the supplement of a 70 degree angle?", 110.0],
  ["What is the complement of a 35 degree angle?", 55.0],
  ["A cylinder has radius 2 and height 5. What is its volume in terms of pi?", 20.0],
  ["What is the remainder when 100 is divided by 7?", 2.0],
  ["What is 100 mod 7?", 2.0],
  ["What is the greatest common divisor of 24 and 36?", 12.0],
  ["What is the least common multiple of 4 and 6?", 12.0],
  ["50 items are packed in boxes of 6. How many full boxes are there?", 8.0],
  ["50 items are packed in boxes of 6. How many items are left over?", 2.0],
  ["How many numbers between 1 and 50 are divisible by 7?", 7.0],
  ["How many factors does 36 have?", 9.0],
  ["What is the sum of the digits of 472?", 13.0],
  ["10 liters of a 20% solution are mixed with 30 liters of a 40% solution. What is the concentration of the mixture?", 35.0],
  ["How many liters of a 10% solution must be added to 20 liters of a 50% solution to get a 30% solution?", 20.0],
  ["Water is added to 10 liters of a 40% solution to get a 25% solution. How much water was added?", 6.0],
  ["What is the simple interest on 1000 dollars at 5% per year for 3 years?", 150.0],
  ["1000 dollars is invested at 10% interest compounded annually for 2 years. What is the total amount?", 1210.0],
  ["500 dollars earns simple interest at 4% for 2 years. How much interest is earned?", 40.0],
  ["A car travels at 60 mph for 3 hours. How far does it go?", 180.0],
  ["A car travels 240 miles at 60 mph. How long does the trip take?", 4.0],
  ["Two cars are 300 miles apart and drive toward each other at 40 mph and 60 mph. In how many hours do they meet?", 3.0],
  ["A train travels 90 kilometers per hour for 2 hours. What distance does it cover?", 180.0],
  ["There are 5 boxes with 12 apples in each box. How many apples are there in total?", 60.0],
  ["Each ticket costs 15 dollars. How much do 4 tickets cost in total?", 60.0],
  ["48 cookies are shared equally among 6 children. How many cookies does each child get?", 8.0],
  ["A recipe needs 3 cups of flour per batch. How many cups are needed for 7 batches in total?", 21.0],
  ["6 items cost 18 dollars. What is the cost per item?", 3.0],
  ["Sam buys 3 notebooks at $4 each and a pen for $2. He pays with $20. How much change does he get?", 6.0],
  ["An item costs 18 dollars. You pay with 50 dollars. How much change do you get?", 32.0],
  ["Lena has 100 dollars and buys 3 items at 12 dollars each. How much money does she have left?", 64.0],
  ["A baker starts with 40 rolls, uses 6 for samples and 4 for a display, and sells the remainder for $3 each. How much money does she make?", 90.0],
  ["Jo has 50 apples, gives away 12, then buys 8 more. How many apples does Jo have now?", 46.0],
  ["A class needs 100 chairs and has 37 chairs. How many more chairs are needed?", 63.0],
  ["The ratio of red to blue pens is 3:5. There are 40 pens in total. How many pens are in the larger part?", 25.0],
  ["What is the mean of 4, 8, 15, and 9?", 9.0],
  ["What is the median of 3, 7, 9, 15, 21?", 9.0],
  ["What is the sum of 17 and 25?", 42.0],
  ["Twice a number plus 5 equals 21. What is the number?", 8.0],
  ["Three times a number minus 4 is 20. What is the number?", 8.0],
  ["What is (12 + 8) / 4?", 5.0],
  ["Calculate 7 * 8 + 3.", 59.0],
  ["", null],
  ["What is the capital of France?", null],
  ["Explain why the sky is blue.", null],
  ["Solve x^2 - 5x + 6 = 0.", null],
  ["A farmer has 17 fields and 3 barns near a river. Describe the farm.", null],
  ["Is 144 divisible by 12?", null],];

describe("pseudo_math2.rs all 23 handlers (144 Rust vectors, both modules)", () => {
  it("reason numericTarget passes every Rust vector standalone", () => {
    expect(MATH_VECTORS).toHaveLength(144);
    for (const [q, expected] of MATH_VECTORS) {
      const got = R.numericTarget(q);
      if (expected === null) expect(got, q).toBeNull();
      else expect(got, q).toBeCloseTo(expected, 6);
    }
  });
  it("symbolic numericTarget2Extra passes every Rust vector standalone", () => {
    for (const [q, expected] of MATH_VECTORS) {
      const got = S.numericTarget2Extra(q);
      if (expected === null) expect(got, q).toBeNull();
      else expect(got, q).toBeCloseTo(expected, 6);
    }
  });
  it("fixture fails fixed: train distance + Sara/Ben age sum", () => {
    for (const solve of [(q: string) => R.numericTarget(q),
      (q: string) => S.numericTarget2Extra(q)]) {
      expect(solve(
        "A train travels at 60 mph for 2.5 hours. How far does it travel?"))
        .toBe(150);
      expect(solve(
        "Sara is twice as old as Ben. Their ages sum to 36. How old is Sara?"))
        .toBe(24);
      expect(solve(
        "Sara is twice Ben and their sum is 36. How old is Sara?")).toBe(24);
      expect(solve(
        "Sara is twice as old as Ben. Their ages sum to 36. How old is Ben?"))
        .toBe(12);
    }
  });
});

describe("editor.js appendFallback", () => {
  function loadEditor(blocks: any[], selectedId: string, fix: any) {
    let plugin: any = null;
    let mockState: any = null;
    const inserted: any[] = [];
    const sandbox: Record<string, unknown> = {
      console, TextEncoder, TextDecoder, setTimeout,
    };
    sandbox.globalThis = sandbox;
    sandbox.window = sandbox;
    sandbox.StanPressAI = {
      normalizePersona: () => ({ personaName: "Orion-Synthexis", personaVoice: "" }),
      KnowledgeBase: class { chunks = []; vocab = []; },
      htmlToText: (s: string) => s,
      autocorrect: () => [fix],
      completions: () => [],
      suggestMeta: () => null,
    };
    sandbox.wp = {
      element: {
        createElement: (type: any, props: any, ...children: any[]) =>
          ({ type, props: props || {}, children: children.flat(9) }),
        useState: (init: any) => [mockState ?? init,
          (v: any) => { mockState = v; }],
      },
      plugins: { registerPlugin: (_name: string, cfg: any) => { plugin = cfg; } },
      editPost: { PluginSidebar: "PluginSidebar" },
      blocks: { createBlock: (name: string, attributes: any) =>
        ({ name, attributes, clientId: "new-block" }) },
      data: {
        select: () => ({
          getBlocks: () => blocks,
          getSelectedBlockClientId: () => selectedId,
          getBlock: (id: string) => blocks.find(b => b.clientId === id),
        }),
        dispatch: () => ({
          updateBlockAttributes: (id: string, attrs: any) => {
            const block = blocks.find(b => b.clientId === id);
            Object.assign(block.attributes, attrs);
          },
          insertBlock: (block: any, index?: number) => {
            inserted.push([block, index]);
            blocks.splice(index ?? blocks.length, 0, block);
          },
          editPost: () => {},
        }),
      },
    };
    vm.createContext(sandbox);
    vm.runInContext(readFileSync(join(assets, "editor.js"), "utf8"), sandbox);
    const findButtons = (node: any, out: any[] = []): any[] => {
      if (!node || typeof node !== "object") return out;
      if (typeof node.type === "function")
        return findButtons(node.type(node.props), out);
      if (node.type === "button") out.push(node);
      (node.children || []).forEach((c: any) => findButtons(c, out));
      return out;
    };
    const renderPanel = () => {
      const sidebar = plugin.render();
      const panel = sidebar.children.find(
        (c: any) => typeof c?.type === "function");
      return panel.type();
    };
    // Check writing -> refresh -> Accept first fix.
    let tree = renderPanel();
    findButtons(tree).find(b => b.children.includes("Check writing"))
      .props.onClick();
    tree = renderPanel();
    findButtons(tree).find(b => b.children.includes("Accept"))
      .props.onClick();
    return { blocks, inserted, note: mockState.note };
  }
  it("grammar fix replaces original in the block that actually has it", () => {
    const blocks = [
      { clientId: "1", attributes: { content: "hello world" } },
      { clientId: "2", attributes: { content: "teh cat sat" } },
    ];
    const { note } = loadEditor(blocks, "1",
      { kind: "grammar", original: "teh cat", replacement: "the cat",
        reason: "spelling", alternatives: [] });
    expect(blocks[1].attributes.content).toBe("the cat sat");
    expect(note).toBe("Applied.");
  });
  it("grammar fix inserts corrected paragraph after selected when original absent", () => {
    const blocks = [
      { clientId: "1", attributes: { content: "hello world" } },
      { clientId: "2", attributes: { content: "other text" } },
    ];
    const { inserted, note } = loadEditor(blocks, "1",
      { kind: "grammar", original: "teh dog", replacement: "the <dog>",
        reason: "spelling", alternatives: [] });
    expect(inserted).toHaveLength(1);
    expect(inserted[0][1]).toBe(1);
    expect(inserted[0][0].name).toBe("core/paragraph");
    expect(inserted[0][0].attributes.content).toBe("the &lt;dog&gt;");
    expect(note).toBe("Applied.");
  });
});

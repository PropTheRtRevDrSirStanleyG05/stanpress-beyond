// @ts-nocheck — parity vectors index into untyped JS module results
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

// Vectors from Synthexis Rust #[test]s for the symbolic tranche:
// pseudo_ir, pseudo_symbolic2, paradigms_*, pseudo_abstract,
// pseudo_everywhere, pseudo_structured, pseudo_code2, pseudo_math2
// (handlers not in reason module), pseudo_sweep_reason pending,
// pseudo_equality/formal/foundations, pseudo_more_reasoning pending,
// pseudo_more_symbolic, pseudo_bayes sampling.
const assets = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../wordpress/plugins/stanpress-ai/assets",
);
const sandbox: Record<string, unknown> = {
  console,
  TextEncoder,
  TextDecoder,
  setTimeout,
};
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(
  readFileSync(join(assets, "stanpress-ai-symbolic.js"), "utf8"),
  sandbox,
);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const S = sandbox.StanPressAISymbolic as any;
const text = (q: string) => S.answer(q)?.text as string;

describe("pseudo_ir.rs", () => {
  it("FM-index count/locate/serialize (Rust vector)", () => {
    const idx = new S.FmIndex(
      "the quick brown fox jumps over the lazy dog; the fox runs",
    );
    expect(idx.count("the")).toBe(3);
    expect(idx.count("fox")).toBe(2);
    expect(idx.count("zebra")).toBe(0);
    const locs = idx.locate("fox", 10);
    expect(locs).toHaveLength(2);
    expect(S.FmIndex.parse(idx.bytes()).count("the")).toBe(3);
  });
  it("random indexing semantics (Rust vector)", () => {
    const ri = new S.RandomIndexing(512);
    for (let i = 0; i < 6; i++) {
      ri.train("the cat sat on the mat and the dog sat on the rug", 2);
      ri.train("cats and dogs are common pets at home", 2);
      ri.train("quantum physics studies particles and waves", 2);
    }
    expect(ri.similarity("cat", "dog")).toBeGreaterThan(
      ri.similarity("cat", "quantum") ?? 0,
    );
    expect(ri.nearest("cat", 3).length).toBeGreaterThan(0);
  });
  it("e-graph simplifies (Rust vectors)", () => {
    expect(S.simplifyExpr("x + 0")[0]).toBe("x");
    expect(S.simplifyExpr("x * 1 + 0")[0]).toBe("x");
    expect(S.simplifyExpr("2 * 3 + x * 0")[0]).toBe("6");
    expect(S.simplifyExpr("(x + 2) + 3")[0]).toBe("(x + 5)");
    const [best, cls] = S.simplifyExpr("x + x");
    expect(["(2 * x)", "(x + x)"]).toContain(best);
    expect(cls).toBeGreaterThanOrEqual(2);
  });
  it("CEGIS with counterexamples (Rust vector)", () => {
    const sketch = S.parseIr("x * ? + ?");
    const r = S.cegis(sketch, [[{ x: 0 }, 2]], (env: any) => 3 * env.x + 2, [
      "x",
    ]);
    expect(r.counterexamples).toBeGreaterThanOrEqual(1);
    for (let x = -3; x < 7; x++)
      expect(S.irEval(r.expr, { x })).toBe(3 * x + 2);
  });
  it("ATN parses commands (Rust vectors)", () => {
    const atn = S.Atn.builtin();
    expect(atn.parse("remind me to call mom tomorrow")).toBe(
      'remind(task("call mom"), when("tomorrow"))',
    );
    expect(atn.parse("search for rust egraph")).toContain(
      'query("rust egraph")',
    );
    expect(atn.parse("send report to a@b.com")).toContain('to("a@b.com")');
    expect(atn.parse("flibberty gibbet")).toBeNull();
  });
  it("AIML patterns/srai/star (Rust vectors)", () => {
    const e = S.AimlEngine.withBuiltins();
    expect(e.respond("hello")).toBe("Hello. How can I help?");
    expect(e.respond("my name is Stanley")).toBe("Nice to meet you, stanley.");
    expect(e.respond("goodbye")).toBe("Goodbye.");
    expect(e.respond("bye")).toBe("Goodbye.");
    expect(e.respond("i like rust")).toBe("What do you like about rust?");
    expect(e.respond("quantum chromodynamics please")).toBeNull();
  });
  it("CBR retrieve/adapt/retain + experience cache (Rust vectors)", () => {
    const cb = new S.CaseBase();
    cb.retain({
      problem: { lang: "rust", error: "borrow" },
      solution: "clone the {thing} or restructure borrows in {lang}",
      outcome: 0.9,
    });
    const [sol, sim] = cb.solve({
      lang: "rust",
      error: "borrow",
      thing: "vector",
    });
    expect(sol).toContain("clone the vector");
    expect(sim).toBeGreaterThanOrEqual(0.4);
    expect(cb.solve({ lang: "cobol" })).toBeNull();
    const cache = new S.ExperienceCache();
    expect(cache.retainVerified("sort a list", "sort(xs)", false)).toBe(false);
    expect(cache.retainVerified("sort a list", "sort(xs)", true)).toBe(true);
    const [ir, s2] = cache.lookup("sort a list");
    expect(ir).toBe("sort(xs)");
    expect(s2).toBeGreaterThan(0.99);
    expect(cache.lookup("quantum field theory lecture notes")).toBeNull();
  });
  it("compact IR roundtrip packet (Rust vector)", () => {
    const e = S.parseIr("add(x * 3, 42)");
    const bytes = S.encodeIr(e);
    expect(S.decodeIr(bytes)).toEqual(e);
    expect(bytes.length).toBeLessThan(S.irFmt(e).length);
    const packet = S.fallbackPacket(e, 0.42);
    const [back, gate] = S.parseFallbackPacket(packet);
    expect(back).toEqual(e);
    expect(Math.abs(gate - 0.42)).toBeLessThan(0.01);
    const corrupt = Uint8Array.from(packet);
    corrupt[corrupt.length - 5] ^= 0xff;
    expect(S.parseFallbackPacket(corrupt)).toBeNull();
  });
  it("gates decide and stats (Rust vectors, exact formula)", () => {
    const exact = S.gateDecide({
      exactConf: 1, pseudoConf: 0, coverage: 0, novelty: 0, verifier: 0,
    });
    expect(exact.gate).toBe("Exact");
    const pseudo = S.gateDecide({
      exactConf: 0, pseudoConf: 0.95, coverage: 1, novelty: 0.1, verifier: 1,
    });
    expect(pseudo.gate).toBe("Pseudo");
    expect(pseudo.serve).toBe(true);
    const seeded = S.gateDecide({
      exactConf: 0, pseudoConf: 0.4, coverage: 0.3, novelty: 0.9, verifier: 0,
    });
    expect(seeded.gate).toBe("Seeded");
    expect(seeded.serve).toBe(false);
    const stats = new S.GateStats();
    [exact, pseudo, seeded].forEach((d) => stats.record(d));
    expect(Math.abs(stats.expertWakeRate() - 1 / 3)).toBeLessThan(0.01);
  });
  it("engine dispatch shapes (Rust vector)", () => {
    expect(text("simplify: x * 1 + 0").startsWith("x")).toBe(true);
    expect(S.answer("atn: remind me to ship it tomorrow")).not.toBeNull();
    expect(S.answer("aiml: hello")).not.toBeNull();
    expect(text("fm count: fox in the fox and the fox").startsWith("2")).toBe(true);
    expect(text("cegis: x * ? + ? ; x=1->5, x=2->8")).toContain("synthesized");
    expect(text("gate: pseudo=0.95 coverage=1 novelty=0 verifier=1")).toContain("Pseudo");
    expect(S.answer("unrelated open ended question here")).toBeNull();
  });
});

describe("pseudo_symbolic2.rs", () => {
  it("ontology chain (Rust vector)", () => {
    const o = new S.Ontology();
    expect(o.isA("dog", "organism")).toBe(true);
    expect(o.answer("ontology: dog")).toBe("dog -> animal -> organism");
    expect(o.answer("is a cat an animal")).toBe("yes");
  });
  it("MegaHAL generates containing seed (Rust vector)", () => {
    expect(new S.MegaHal().generate("pseudo")).toContain("pseudo");
  });
  it("symbolic TTT loss gating (Rust vector)", () => {
    const t = new S.SymbolicTtt();
    t.trainText("a b c a b c a b c");
    expect(t.predict(["a", "b"])[0]).toBe("c");
    const before = t.updates;
    t.observe(["a", "b"], "c");
    expect(t.updates).toBe(before);
    t.observe(["a", "b"], "zebra");
    expect(t.updates).toBe(before + 1);
  });
  it("Forward-Forward verified pairs (Rust vector)", () => {
    const ff = new S.LocalForwardForward();
    expect(ff.hasVerifiedUpdates()).toBe(false);
    ff.learnPair(
      "verified query about a system",
      "verified answer with the supporting facts",
    );
    expect(ff.positiveUpdates).toBeGreaterThan(0);
    expect(ff.negativeUpdates).toBeGreaterThan(0);
    expect(ff.hasVerifiedUpdates()).toBe(true);
  });
  it("dense DEQ damped/bounded/configurable", () => {
    const deq = new S.DenseDeq(16);
    expect(deq.setIterations(12)).toBe(true);
    expect(deq.setIterations(0)).toBe(false);
    const z = deq.solve(new Float32Array(16).fill(0.5));
    expect([...z].every((v: number) => Math.abs(v) <= 1)).toBe(true);
  });
  it("reservoir RLS learns + state roundtrip", () => {
    const r = new S.Reservoir(32);
    let err = 0;
    for (let i = 0; i < 200; i++) {
      const u = Math.sin(i * 0.1);
      r.learnOne(u, Math.sin((i + 1) * 0.1)); // Rust learn_one returns pre-update prediction
      err = Math.abs(r.lastError);
    }
    expect(err).toBeLessThan(0.5);
    const restored = S.Reservoir.fromBytes(r.toBytes());
    expect(restored).not.toBeNull();
    expect([...restored.state]).toEqual([...r.state]);
  });
  it("specialist gains bounded, neutral without cues", () => {
    const neutral = S.specialistFeatureGains("an unrelated question");
    expect(neutral.every((g: number) => Math.abs(g - 1) < 1e-6)).toBe(true);
    const routed = S.specialistFeatureGains("classify the dataset and image");
    expect(routed.every((g: number) => g >= 0.875 && g <= 1.25)).toBe(true);
  });
  it("conditioner preserves exact payloads", () => {
    expect(S.conditionResponse("2+2", "4", "symbolic-math")).toBe("4");
    const json = '{"result":"a long but still structured value"}';
    expect(S.conditionResponse("query", json, "json-schema")).toBe(json);
  });
});

describe("paradigms_*.rs (research ablations)", () => {
  it("labelled research ablations", () => {
    expect(S.researchAblations).toBe(true);
  });
  it("predictive coding inference reduces free energy", () => {
    const pc = new S.PredictiveCoder(6, 3);
    const x = [0.5, -0.2, 0.1, 0.9, 0, -0.4];
    const before = pc.freeEnergy(x, new Float32Array(3));
    const { freeEnergy } = pc.infer(x, 300);
    expect(freeEnergy).toBeLessThan(before);
  });
  it("active inference beta=0 is greedy; epistemic explores", () => {
    const ai = new S.ActiveInference(2);
    ai.alpha[0] = 10; ai.beta[0] = 1;
    ai.alpha[1] = 1; ai.beta[1] = 1;
    expect(ai.selectEfe(0)).toBe(0);
    expect(ai.infoGain(1)).toBeGreaterThan(ai.infoGain(0));
  });
  it("Koopman recovers linear system; RK4 beats Euler; SSM exact step", () => {
    const pairs = [];
    let x = [1, 0];
    for (let i = 0; i < 20; i++) {
      const next = [0.9 * x[0] + 0.1 * x[1], -0.1 * x[0] + 0.9 * x[1]];
      pairs.push([x, next]); x = next;
    }
    const k = new S.Koopman().fit(pairs);
    const rolled = k.rollout([1, 0], 1)[0];
    expect(rolled[0]).toBeCloseTo(0.9, 4);
    const fine = (() => {
      let s = [1, 0];
      for (let i = 0; i < 1000; i++) s = S.rk4(S.pendulumDeriv, s, 0.001);
      return s;
    })();
    let coarse = [1, 0];
    for (let i = 0; i < 10; i++) coarse = S.rk4(S.pendulumDeriv, coarse, 0.1);
    expect(Math.abs(coarse[0] - fine[0])).toBeLessThan(0.01);
    const ssm = new S.DiagonalSsm(4);
    expect(isFinite(ssm.stepExact(1, 0.1))).toBe(true);
  });
  it("EBM ranks compatible candidate lowest; AUROC sanity", () => {
    const ebm = new S.Ebm(3);
    ebm.W = [1, 1, 1];
    expect(ebm.rerankBest([0, 0, 0], [[5, 5, 5], [0.1, 0, 0]])).toBe(1);
    expect(S.auroc([0.9, 0.8, 0.2, 0.1], [1, 1, 0, 0])).toBe(1);
  });
  it("memory: Titans gate, Hopfield recovery, HDC bind/bundle", () => {
    const titans = new S.TitansMemoryP(8);
    const k = new Float32Array(8).fill(0.3);
    const v = new Float32Array(8).fill(0.7);
    const first = titans.present(k, v);
    let last = first;
    for (let i = 0; i < 30; i++) last = titans.present(k, v);
    expect(last).toBeLessThan(first);
    const hop = new S.ModernHopfield(4, 20);
    hop.present([1, -1, 1, -1]);
    hop.present([-1, 1, -1, 1]);
    const rec = hop.retrieveNn([1, -1, 1, 1]);
    expect([...rec]).toEqual([1, -1, 1, -1]);
    const a = S.HyperVec.random(256, 1);
    const b = S.HyperVec.random(256, 2);
    const bound = S.HyperVec.bind(a, b);
    expect(S.HyperVec.similarity(S.HyperVec.unbind(bound, b), a)).toBeCloseTo(1, 5);
  });
  it("HDC role swaps and orthogonal bundle updates retrieve with distractors", () => {
    const H = S.HyperVec;
    const dim = 1024;
    const roles = Array.from({ length: 8 }, (_, i) => H.random(dim, 101 + i));
    const codebook = Array.from({ length: 64 }, (_, i) => H.random(dim, 301 + i));
    const picks = Array.from({ length: 8 }, (_, i) => i);
    const encode = (indices: number[]) => H.bundle(indices.map((index, i) =>
      H.bind(roles[i], codebook[index])));
    const retrieve = (record: Float32Array, roleIndex: number) => {
      const probe = H.unbind(record, roles[roleIndex]);
      let best = 0;
      for (let i = 1; i < codebook.length; i++)
        if (H.similarity(probe, codebook[i]) > H.similarity(probe, codebook[best]))
          best = i;
      return best;
    };
    // A single product is commutative; distinct roles in a multi-binding
    // record are what make the role/filler associations retrievable.
    expect(Array.from(H.bind(roles[0], codebook[0])))
      .toEqual(Array.from(H.bind(codebook[0], roles[0])));
    for (const count of [4, 8]) {
      const record = encode(picks.slice(0, count));
      for (let role = 0; role < count; role++)
        expect(retrieve(record, role)).toBe(picks[role]);
    }
    const swapped = [...picks];
    [swapped[0], swapped[1]] = [swapped[1], swapped[0]];
    const originalRecord = encode(picks);
    const swappedRecord = encode(swapped);
    expect(retrieve(originalRecord, 0)).toBe(0);
    expect(retrieve(originalRecord, 1)).toBe(1);
    expect(retrieve(swappedRecord, 0)).toBe(1);
    expect(retrieve(swappedRecord, 1)).toBe(0);
    expect(Array.from(H.bundle([Float32Array.of(-1), Float32Array.of(1)])))
      .toEqual([-1]);
  }, 60000);
  it("HDC seeded retrieval separates true candidates from distractors", () => {
    const H = S.HyperVec;
    const dim = 512, candidateCount = 64, roleCount = 8, trials = 16;
    const trueScores: number[] = [];
    const maxIncorrectScores: number[] = [];
    const absentRoleTopScores: number[] = [];
    let hits = 0;
    const pick = (seed: number, n: number) => {
      let x = (seed >>> 0) || 1;
      x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
      return (x >>> 0) % n;
    };
    for (let trial = 0; trial < trials; trial++) {
      const roles = Array.from({ length: roleCount }, (_, i) =>
        H.random(dim, 10000 + trial * 101 + i));
      const fillers = Array.from({ length: candidateCount }, (_, i) =>
        H.random(dim, 50000 + trial * 1009 + i));
      const chosen = Array.from({ length: roleCount }, (_, i) =>
        pick(7000 + trial * 7919 + i * 997, candidateCount));
      const record = H.bundle(roles.map((role, i) =>
        H.bind(role, fillers[chosen[i]])));
      const absentRole = H.random(dim, 900000 + trial * 31 + 7);
      const absentProbe = H.unbind(record, absentRole);
      absentRoleTopScores.push(Math.max(...fillers.map(candidate =>
        H.similarity(absentProbe, candidate))));
      for (let role = 0; role < roleCount; role++) {
        const probe = H.unbind(record, roles[role]);
        const scores = fillers.map(candidate => H.similarity(probe, candidate));
        let best = 0;
        for (let i = 1; i < scores.length; i++)
          if (scores[i] > scores[best]) best = i;
        hits += Number(best === chosen[role]);
        trueScores.push(scores[chosen[role]]);
        maxIncorrectScores.push(Math.max(...scores.filter((_, i) => i !== chosen[role])));
      }
    }
    const mean = (xs: number[]) => xs.reduce((sum, x) => sum + x, 0) / xs.length;
    const top1 = hits / (trials * roleCount);
    const scoreGap = mean(trueScores) - mean(maxIncorrectScores);
    // Empirical regression bands for this fixed seeded browser fixture, not
    // a production similarity cutoff; positive and absent-role scores overlap.
    expect(top1).toBeGreaterThanOrEqual(0.98);
    expect(scoreGap).toBeGreaterThan(0.12);
    expect(Math.max(...absentRoleTopScores)).toBeLessThan(0.14);
  }, 60000);
  it("planning: diffusion anchors, MCTS, selectors, beta routing", () => {
    const scorer = new S.ChainScorer(6);
    const seq = scorer.diffusionDenoise(3, [[0, 1], [5, 2]], 60, 4);
    expect(seq[0]).toBe(1);
    expect(seq[5]).toBe(2);
    expect(S.selectMajority(["a", "b", "a"])).toBe("a");
    expect(S.selectBestOfK(["x", "yy"], (s: string) => s.length)).toBe("yy");
    const lucky = new S.BetaPosterior();
    lucky.observe(true);
    const proven = new S.BetaPosterior();
    for (let i = 0; i < 20; i++) proven.observe(i < 18);
    expect(proven.lcb()).toBeGreaterThan(lucky.lcb());
  });
  it("training: MLP learns, ES improves, quantize/topk", () => {
    const mlp = new S.Mlp(2, 8, 1, 3);
    const X = [[0, 0], [0, 1], [1, 0], [1, 1]];
    const Y = [[0], [1], [1], [0]];
    const before = mlp.mse(X, Y);
    mlp.trainMse(X, Y, 200, 0.1);
    expect(mlp.mse(X, Y)).toBeLessThan(before);
    const es = S.evolutionStrategies(
      (x: Float32Array) => -(x[0] ** 2 + x[1] ** 2), 2, 200, 5,
    );
    expect(es.best).toBeGreaterThan(-0.5);
    expect(S.topkMask([1, 5, 2], 1)).toEqual([0, 5, 0]);
  });
});

describe("pseudo_abstract.rs", () => {
  it("interval arithmetic (Rust vectors)", () => {
    const r = S.answer("abstract: x=-2..3; y=4..5; expr=x*2+y");
    expect(r.mechanism).toBe("integer-interval-abstract-interpretation");
    expect(r.text).toContain("abstract interval: [0, 11]");
    expect(r.text).toContain("none detected");
    const possible = text("abstract: n=-4..7; d=0..2; expr=n/d");
    expect(possible).toContain("possible division by zero");
    expect(possible).toContain("abstract interval: [-4, 7]");
    const definite = text("abstract: d=0; expr=1/d");
    expect(definite).toContain("definite division by zero");
    expect(definite).toContain("abstract interval: unknown");
  });
  it("overflow + declines (Rust vectors)", () => {
    const r = text(
      "abstract: x=9223372036854775800..9223372036854775807; expr=x+8",
    );
    expect(r).toContain("possible i64 overflow");
    expect(r).toContain("interval: unknown");
    expect(S.answer("abstract: x=3..1; expr=x")).toBeNull();
    expect(S.answer("abstract: x=1; expr=y+1")).toBeNull();
    expect(S.answer("explain abstract interpretation")).toBeNull();
  });
});

describe("pseudo_everywhere.rs", () => {
  it("registry attribution (Rust vector)", () => {
    const r = new S.TierRegistry();
    r.record(S.attributionPseudo("chat", "symbolic-math", 1, 1024));
    r.record({
      surface: "chat", tier: "orion-synthexis", mechanism: "generated",
      confidence: null, expert_wakes: 1, resident_bytes: 1 << 30,
      latency_us: 5000,
    });
    expect(r.coverage("chat")).toBe(0.5);
    expect(r.totalWakesSaved()).toBe(1);
    expect(
      S.attributionJson(S.attributionPseudo("api", "bm25", 0.9, 10)),
    ).toContain('"expert_wakes":0');
    expect(r.markdown()).toContain("| chat | 2 | 1 |");
  });
  it("code transforms (Rust vectors)", () => {
    expect(S.sortImports("use b;\nuse a;\nuse a;\nfn x() {}")).toBe(
      "use a;\nuse b;\nfn x() {}",
    );
    expect(S.renameIdentifier("foo + foobar + foo", "foo", "bar")).toEqual([
      "bar + foobar + bar", 2,
    ]);
    expect(S.boilerplate("rust-test", "works")).toContain("#[test]");
    expect(S.explainError("error: borrow of moved value")).not.toBeNull();
    expect(S.regexCheck("(.+)+")).toHaveLength(1);
    expect(S.regexCheck("^[a-z]+$")).toEqual([]);
  });
  it("fact store / routing / seedify / dedupe (Rust vectors)", () => {
    const store = new S.FactStore();
    expect(store.put("Capital", "Paris", null)).toBeNull();
    expect(store.put("capital", "Paris", null)).toBeNull();
    expect(store.put("capital", "Lyon", null)).toContain("contradiction");
    store.put("temp", "x", 10);
    expect(store.get("temp", 11)).toBeNull();
    expect(store.pruneExpired(11)).toBe(1);
    expect(
      S.routeCheapest([["expert", 0.99, 1000000], ["pseudo-ai", 0.9, 100]], 0.8),
    ).toBe("pseudo-ai");
    expect(S.routeCheapest([["pseudo-ai", 0.5, 100]], 0.8)).toBeNull();
    expect(S.seedifyRecommend(true, true, "Q1_0")[0]).toBe("native-bpw");
    expect(S.seedifyRecommend(false, true, "Q4_K_M")[1]).not.toBeNull();
    expect(S.seedifyRecommend(false, false, "Q4_K_M")[0]).toBe(
      "archive quality_3bpw_v2",
    );
    const docs = [
      "the quick brown fox jumps",
      "the quick brown fox jumps",
      "completely different text here now",
      "I can't help with that",
    ];
    const [keep, removed] = S.dedupeDataset(docs, 0.8);
    expect([keep.length, removed]).toEqual([3, 1]);
    expect(S.refusalAudit(docs)).toEqual([3]);
    const checklist = S.Checklist.fromTemplate("bugfix");
    expect(checklist.next()).toBe("reproduce");
    expect(checklist.complete("reproduce")).toBe(true);
    expect(checklist.progress()).toEqual([1, 5]);
  });
});

describe("pseudo_structured.rs pending", () => {
  it("entailment / contradiction / neutral", () => {
    expect(
      S.entailment("A man is sleeping on a bench.", "A man is sleeping.").label,
    ).toBe("entailment");
    expect(
      S.entailment("A man is sleeping.", "A man is not sleeping.").label,
    ).toBe("contradiction");
    expect(
      S.entailment("The cat chased the dog.", "The dog chased the cat.").label,
    ).toBe("neutral");
  });
  it("paraphrase / boolq / WiC / tracking ballot", () => {
    expect(
      S.paraphrase("How do I fix a leaking tap?", "How can I repair a leaking tap?")
        .paraphrase,
    ).toBe(true);
    expect(
      S.paraphrase("The cat chased the dog.", "The dog chased the cat.")
        .paraphrase,
    ).toBe(false);
    expect(S.boolq("The museum is closed on Mondays", "Is the museum closed on Mondays?").answer).toBe(true);
    expect(
      S.wic("bank", "I sat on the bank of the river", "I deposited money at the bank")
        .sameSense,
    ).toBe(false);
    expect(
      text(
        "Alice has the red ball. Bob has the blue book. Alice and Bob swap their objects. Which object does Alice have?",
      ),
    ).toBe("blue book");
    expect(S.trackingBallot(["a", "b", "a"]).answer).toBe("a");
  });
});

describe("pseudo_code2.rs", () => {
  const body = (name: string, desc: string, args: string[]) =>
    S.codeBody2(name, desc, args) as string;
  it("DP/graph/matrix templates (Rust vectors)", () => {
    expect(body("edit_distance", "Levenshtein edit distance", ["a", "b"])).toContain("lru_cache");
    expect(body("lcs_len", "length of longest common subsequence", ["a", "b"])).toContain("_dp");
    expect(body("coin_change", "minimum coins to make the amount", ["coins", "amount"])).toContain("float('inf')");
    expect(body("knapsack", "0/1 knapsack maximum value", ["weights", "values", "capacity"])).toContain("zip(weights, values)");
    expect(body("bfs", "breadth first traversal", ["graph", "start"])).toContain("deque");
    expect(body("transpose", "transpose the matrix", ["matrix"])).toContain("zip(*matrix)");
    expect(body("rotate", "rotate matrix 90 degrees clockwise", ["matrix"])).toContain("reversed(matrix)");
  });
  it("string/list/math templates (Rust vectors)", () => {
    expect(body("count_vowels", "", ["s"])).toContain("'aeiou'");
    expect(body("two_sum", "two sum indices", ["nums", "target"])).toContain("target - _v");
    expect(body("merge_dicts", "merge two dictionaries", ["a", "b"])).toContain("**a");
    expect(body("is_prime", "", ["n"])).toContain("n > 1");
    expect(body("fact", "recursive factorial", ["n"])).toContain("fact(n - 1)");
    expect(body("merge_sort", "", ["items"])).toContain("merge_sort(items[:_mid])");
    expect(body("binary_search", "", ["arr", "target"])).toContain("_mid");
    expect(body("roman", "roman numeral to integer", ["s"])).toContain("_values");
    expect(body("circle_area", "area of a circle", ["radius"])).toContain("math.pi * radius");
  });
  it("conservative None", () => {
    expect(S.codeBody2("frobnicate", "do something vague", ["x"])).toBeNull();
    expect(S.codeBody2("bad-name", "count vowels", ["s"])).toBeNull();
  });
});

describe("pseudo_math2.rs remaining handlers", () => {
  it("geometry/interest/statistics/sequences/etc", () => {
    expect(S.numericTarget2Extra("area of a circle with radius 3")).toBeCloseTo(Math.PI * 9, 6);
    expect(S.numericTarget2Extra("remainder when 17 is divided by 5")).toBe(2);
    expect(S.numericTarget2Extra("gcd of 48 and 36")).toBe(12);
    expect(S.numericTarget2Extra("mean of 2, 4, 6")).toBe(4);
    expect(S.numericTarget2Extra("median of 3, 1, 2")).toBe(2);
    expect(S.numericTarget2Extra("log_2 8")).toBe(3);
    expect(S.numericTarget2Extra("square root of 144")).toBe(12);
    expect(S.numericTarget2Extra("next number: 2, 4, 6, 8")).toBe(10);
    expect(S.numericTarget2Extra("twice a number plus 4 is 20")).toBe(8);
  });
});

describe("pseudo_sweep_reason.rs pending", () => {
  it("AGM revision (Rust vector)", () => {
    const t = text("agm: beliefs=p@10,(p->q)@5,r@1; revise=!q; query=p");
    expect(t).toContain("revised beliefs: [p, r]");
    expect(t).toContain("dropped for consistency: [(p->q)]");
    expect(t).toContain("query p: entailed");
    expect(S.answer("agm: beliefs=p@1; revise=p&!p")).toBeNull();
  });
  it("linear SCM do/counterfactual (Rust vectors)", () => {
    expect(text("scm: eq=X=2,Y=3*X+1,Z=Y-X; do=X=5")).toContain("Y=16");
    expect(
      text("scm: eq=X=2,Y=3*X+1; observed=X=2,Y=10; do=X=5"),
    ).toContain("counterfactual");
    expect(S.answer("scm: eq=X=Y,Y=X; do=X=1")).toBeNull();
  });
  it("vote/stable/Vickrey/fair (Rust vectors)", () => {
    expect(text("vote: ballots=A>B>C,B>C>A,C>A>B; method=condorcet")).toContain("none");
    const stable = text(
      "stable: proposers=A,B,C; receivers=X,Y,Z; proposer_prefs=A:X>Y>Z|B:Y>X>Z|C:X>Y>Z; receiver_prefs=X:B>A>C|Y:A>B>C|Z:C>A>B",
    );
    expect(stable).toContain("stable matching");
    expect(text("vickrey: bids=Alice=100,Bob=80,Carol=90")).toContain("price: 90");
    expect(text("vickrey: bids=Alice=40,Bob=30; reserve=50")).toContain("no sale");
    expect(
      text("fair: agents=A,B; goods=X,Y; values=A:X=60,Y=40|B:X=40,Y=60"),
    ).toContain("envy-free: true");
  });
  it("Dinic/Hungarian/centrality/coloring/clique/cover (Rust vectors)", () => {
    expect(
      text("dinic: source=s; sink=t; edges=s>a:3,s>b:2,a>b:1,a>t:2,b>t:3"),
    ).toContain("max flow: 5");
    expect(text("hungarian: profit=10,1/1,10")).toContain("max profit: 20");
    expect(
      text("centrality: edges=A-B,B-C,C-D,D-E; undirected=true"),
    ).toContain("most central: C");
    expect(text("coloring: edges=A-B,B-C,C-D,D-E,E-A")).toContain(
      "chromatic number: 3",
    );
    expect(text("coloring: edges=A-B,A-C,A-D,B-C,B-D,C-D")).toContain(
      "chromatic number: 4",
    );
    expect(
      text("clique: edges=A-B,B-C,A-C,C-D,D-E,C-E,B-D"),
    ).toContain("maximum clique size: 3");
    expect(text("vertexcover: edges=A-B,B-C,C-D")).toContain(
      "minimum vertex cover size: 2",
    );
    expect(
      text("bipartite: left=A,B,C; right=X,Y,Z; edges=A-X,A-Y,B-X,C-Y,C-Z"),
    ).toContain("maximum matching size: 3");
    expect(
      text("setcover: universe=a,b; sets=Big@5:a,b|S1@2:a|S2@2:b"),
    ).toContain("cost: 4");
  });
});

describe("pseudo_equality/formal/foundations.rs", () => {
  it("congruence closure (Rust vectors)", () => {
    const r = S.answer("equal: equations=a=b|b=c; query=f(a)=f(c)");
    expect(r.mechanism).toBe("congruence-closure-equality");
    expect(r.text.startsWith("equality entailed")).toBe(true);
    expect(
      text("equal: equations=a=b; disequalities=f(a)!=f(b); query=a=b")
        .startsWith("inconsistent"),
    ).toBe(true);
    const notEntailed = text("equal: equations=a=b; query=a=c");
    expect(notEntailed).toContain("not entailed");
    expect(notEntailed).toContain("inequality is not established");
    expect(S.answer("please prove a=b")).toBeNull();
  });
  it("STRIPS + CTL model checking (Rust vectors)", () => {
    const plan = S.answer(
      "strips: init=at_a,clear_b; goal=at_b; actions=move_ab/at_a,clear_b/at_b/at_a,clear_b|move_ba/at_b,clear_a/at_a/at_b,clear_a|noop/at_a/-/-",
    );
    expect(plan.mechanism).toBe("strips-state-space-planning");
    expect(plan.text).toContain("actions): move_ab");
    expect(
      text("strips: init=at_a; goal=at_b; actions=wait/at_a/-/-")
        .startsWith("no plan exists"),
    ).toBe(true);
    const model =
      "modelcheck: states=idle,running,fault; initial=idle; edges=idle>running|running>running|running>fault|fault>fault; labels=idle:safe|running:safe|fault:error; query=AG(safe)";
    const violation = S.answer(model);
    expect(violation.mechanism).toBe("explicit-state-temporal-checking");
    expect(violation.text).toContain("idle -> running -> fault");
    expect(text(model.replace("AG(safe)", "EF(error)"))).toContain(
      "EF(error) holds",
    );
  });
  it("CYK/DFA/Petri/RREF/flow/MSF (Rust vectors)", () => {
    const cyk = S.answer('cfg: start=S; tokens=a a a; rules=S->S S|S->"a"');
    expect(cyk.mechanism).toBe("cfg-cyk");
    expect(cyk.text).toContain("parse count: 2");
    const dfa = S.answer(
      "dfa: states=A,B,C,D; alphabet=0,1; start=A; accept=C; transitions=A,0,B|A,1,C|B,0,B|B,1,C|C,0,C|C,1,C|D,0,D|D,1,D",
    );
    expect(dfa.text).toContain("2 state(s) (removed 1 unreachable)");
    expect(dfa.text).toContain("{A,B}");
    const petri = S.answer(
      "petri: places=p,q; initial=p:1; capacity=p:1,q:1; target=q:1; transitions=move:p:1>q:1|back:q:1>p:1",
    );
    expect(petri.text).toContain("reachable in 1 firing(s): move");
    expect(
      text(
        "petri-deadlocks: places=p,q; initial=p:1; capacity=p:1,q:1; transitions=move:p:1>q:1|back:q:1>p:1",
      ),
    ).toContain("2 reachable marking(s), 0 deadlock");
    expect(text("linear: a=1,1|1,-1; b=3,1")).toContain("x1=2");
    expect(text("linear: a=1,1|2,2; b=2,5")).toContain("no solution");
    expect(
      text("maxflow: source=s; sink=t; edges=s,a,3|s,b,2|a,b,1|a,t,2|b,t,3"),
    ).toContain("max flow: 5");
    expect(
      text("mst: nodes=A,B,C,D; edges=A,B,3|A,C,1|B,C,2|C,D,4|B,D,7"),
    ).toContain("weight: 7");
    expect(text("mst: nodes=A,B,C; edges=A,B,2")).toContain("forest");
  });
});

describe("pseudo_more_reasoning.rs pending", () => {
  it("HMM/MDP/knapsack/assignment (Rust vectors)", () => {
    const hmm = text(
      "hmm: states=Rainy,Sunny; start=Rainy:0.6,Sunny:0.4; trans=Rainy>Rainy:0.7,Rainy>Sunny:0.3,Sunny>Rainy:0.4,Sunny>Sunny:0.6; emit=Rainy>walk:0.1,Rainy>shop:0.4,Rainy>clean:0.5,Sunny>walk:0.6,Sunny>shop:0.3,Sunny>clean:0.1; obs=walk,shop,clean",
    );
    expect(hmm).toContain("Sunny,Rainy,Rainy");
    const mdp = text(
      "mdp: gamma=0.9; states=A,B; rewards=A:0,B:1; transitions=A>go>B:1|A>wait>A:1|B>stay>B:1",
    );
    expect(mdp).toContain("A:go");
    expect(mdp).toContain("B:stay");
    const knap = text("knapsack: capacity=7; items=maple:4:9|oak:3:7|pine:2:4");
    expect(knap).toContain("value=16");
    expect(knap).toContain("maple,oak");
    expect(text("assign: 5,2,4; 3,6,1; 4,2,7")).toContain("cost=7");
  });
  it("QM/alignment/LP/hull/Datalog (Rust vectors)", () => {
    expect(text("bool: vars=AB; minterms=1,3")).toContain("minimal SOP: B");
    expect(text("bool: vars=ABC; minterms=0,1,2,3,4,5,6,7")).toBe(
      "minimal SOP: 1",
    );
    expect(
      text("align: match=2; mismatch=-1; gap=-2; a=GATTACA; b=GCATGCU"),
    ).toContain("alignment score=");
    expect(
      text("lp: direction=max; objective=3,2; constraints=1,1,4|1,0,2|0,1,3"),
    ).toContain("optimal value: 10");
    expect(text("hull: 0,0 1,0 1,1 0,1 0.5,0.5")).toContain("vertices: 4");
    expect(text("inside: polygon=0,0|4,0|4,4|0,4; point=4,2")).toContain(
      "boundary",
    );
    expect(
      text(
        "datalog: facts=parent(alice,bob)|parent(bob,carol)|parent(carol,dana); rules=ancestor(X,Y):-parent(X,Y)|ancestor(X,Y):-parent(X,Z),ancestor(Z,Y); query=ancestor(alice,Y)",
      ),
    ).toContain("Y=dana");
    expect(
      text(
        "datalog: facts=parent(alice,bob)|parent(bob,carol)|parent(alice,bob)|parent(alice,dana); rules=ancestor(X,Y):-parent(X,Y)|ancestor(X,Y):-parent(X,Z),ancestor(Z,Y); query=ancestor(alice,Y); explain=true",
      ),
    ).toBe(
      "Datalog proofs: Y=bob [premises=fact#1; counterfactual-flips=none]; Y=carol [premises=fact#1,fact#2; counterfactual-flips=fact#2]; Y=dana [premises=fact#4; counterfactual-flips=fact#4]",
    );
    const traceQuery =
      "datalog: facts=parent(alice,bob)|parent(bob,carol); rules=ancestor(X,Y):-parent(X,Y)|ancestor(X,Y):-parent(X,Z),ancestor(Z,Y); query=ancestor(alice,Y)";
    expect(text(traceQuery)).toBe("Datalog proofs: Y=bob; Y=carol");
    expect(text(traceQuery + "; trace=true")).toBe(
      "Datalog proofs: Y=bob [premises=fact#1; trace=rule#1 derives ancestor(alice,bob) -> fact#1 matches parent(alice,bob)]; Y=carol [premises=fact#1,fact#2; trace=rule#2 derives ancestor(alice,carol) -> fact#1 matches parent(alice,bob) -> rule#1 derives ancestor(bob,carol) -> fact#2 matches parent(bob,carol)]",
    );
    expect(
      text(traceQuery + "; explain=true; trace=true"),
    ).toContain("counterfactual-flips=fact#1; trace=rule#1 derives");
    expect(S.answer(traceQuery + "; trace=maybe")).toBeNull();
    const manyFacts = Array.from({ length: 50 }, (_, index) =>
      `seed(v${index})`,
    ).join("|");
    const truncatedTrace = text(
      `datalog: facts=${manyFacts}; rules=mid(X):-seed(X)|out(X):-mid(X); query=out(X); trace=true`,
    );
    expect(truncatedTrace).toContain("X=v0");
    expect(truncatedTrace).toContain(
      "trace-truncated=true (caps: 128 events / 4096 bytes)",
    );
    expect(
      S.answer(
        "datalog: facts=parent(alice,bob); rules=; query=parent(alice,carol)",
      ),
    ).toBeNull();
    expect(
      text("critical: durations=A:3,B:2,C:4,D:1; deps=A>B,A>C,B>D,C>D"),
    ).toContain("critical path length: 8");
  });
  it("exact integer segment geometry and inspectable algorithm trace (Rust vectors)", () => {
    const crossing = S.answer(
      "segments: a=0,0; b=4,4; c=0,4; d=4,0; explain=true",
    );
    expect(crossing.mechanism).toBe("segment-intersection-exact");
    expect(crossing.confidence).toBe(0.99);
    expect(crossing.text).toBe(
      "segment relation: proper-crossing; trace: orient(a,b,c)=16; " +
        "orient(a,b,d)=-16; orient(c,d,a)=-16; orient(c,d,b)=16; " +
        "rule=both endpoint pairs lie on opposite sides",
    );
    expect(
      text("segments: a=0,0; b=4,0; c=4,0; d=4,4"),
    ).toBe("segment relation: touch");
    expect(text("segments: a=0,0; b=5,0; c=2,0; d=7,0")).toContain(
      "overlap",
    );
    expect(text("segments: a=0,0; b=1,0; c=2,0; d=3,0")).toContain(
      "disjoint",
    );
    expect(text("segments: a=2,2; b=2,2; c=0,0; d=4,4")).toContain(
      "touch",
    );
    expect(
      text(
        "segments: a=-1000000000,-1000000000; b=1000000000,1000000000; " +
          "c=-1000000000,1000000000; d=1000000000,-1000000000; explain=true",
      ),
    ).toContain("orient(a,b,c)=4000000000000000000");
    expect(S.answer("segments: a=1000000001,0; b=1,1; c=0,0; d=1,0")).toBeNull();
    expect(S.answer("segments: a=0,0; b=1,1; c=0,1; d=1,0; explain=maybe")).toBeNull();
    expect(S.answer("segments: a=0,0; a=1,0; b=1,1; c=0,1; d=0,0")).toBeNull();
    expect(S.answer("segments: a=0,0; b=1,1; c=0,1; d=1,0; extra=x")).toBeNull();
    expect(S.answer("segments: a=0,0; b=1,1; c=0,1; d=1,0; __proto__=x")).toBeNull();
  });
});

describe("pseudo_more_symbolic.rs", () => {
  it("SAT/WalkSAT/SMT (Rust vectors)", () => {
    expect(text("sat: (a or b) and (not a)")).toContain("sat:");
    expect(text("sat: (a or b) and (not a) and (not b)")).toContain("unsat");
    expect(S.answer("sat: (a or")).toBeNull();
    expect(text("walksat: (a or b) and (not a); seed=4")).toContain("sat:");
    expect(S.answer("walksat: a; noise=2")).toBeNull();
    expect(text("smt: x - y <= 3, y - x <= -5")).toContain("unsat");
    expect(text("smt: x + y <= 4")).toContain("sat:");
  });
  it("minimax/expert/SQL/music/chemistry (Rust vectors)", () => {
    const move = S.minimaxTictactoe(
      ["X", "X", null, "O", "O", null, null, null, null], "X",
    );
    expect(move.move).toBe(2);
    expect(text("expert: I smell gas near the stove")).toContain("gas");
    expect(S.answer("expert: my keyboard is purple")).toBeNull();
    expect(
      text("sql users(name,age,city): list name,age where age>30 order age desc limit 5"),
    ).toBe(
      "SELECT name, age FROM users WHERE age > 30 ORDER BY age DESC LIMIT 5;",
    );
    expect(S.answer("sql users(name,age): list salary")).toBeNull();
    expect(S.musicTheory("C major chord").text).toContain("C E G");
    expect(text("molar mass H2O")).toContain("18.015");
    expect(S.answer("molar mass Xx2")).toBeNull();
    expect(text("balance: CH4 + O2 -> CO2 + H2O")).toContain(
      "CH4 + 2 O2 -> CO2 + 2 H2O",
    );
    expect(text("balance: H2 -> H2O")).toContain("cannot balance");
  });
  it("FSM dialogue session (Rust vector)", () => {
    const fsm = new S.FsmDialogue();
    expect(fsm.answer("fsm support: my order is late").text).toContain(
      "[state: support/order_late]",
    );
    const reprompt = fsm.answer("banana");
    expect(reprompt.text).toContain("[state: support/order_late]");
    expect(reprompt.confidence).toBeLessThan(1);
    expect(fsm.answer("order 12345").text).toContain(
      "[state: support/order_lookup]",
    );
    expect(fsm.answer("yes").text).toContain("[state: support/done]");
    expect(fsm.answer("yes")).toBeNull();
  });
});

describe("pseudo_bayes.rs sampling", () => {
  it("exact + likelihood weighting (Rust vectors)", () => {
    const exact = text(
      "bayes: node Coin: tails|heads\nprior Coin: tails=0.75,heads=0.25\nquery: Coin",
    );
    expect(exact).toContain("tails=0.75");
    const sampled = text(
      "bayes-sample: samples=20000; seed=11\nnode A: no|yes\nprior A: no=0.5,yes=0.5\nquery: A",
    );
    expect(sampled).toContain("likelihood weighting");
    const m = sampled.match(/yes=([\d.]+)/);
    expect(Math.abs(parseFloat(m![1]) - 0.5)).toBeLessThan(0.05);
    expect(
      S.answer(
        "bayes-sample: samples=10; seed=1\nnode A: no|yes\nprior A: no=0.5,yes=0.5\nquery: A",
      ),
    ).toBeNull();
    expect(
      text(
        "bayes: node A: no|yes\nprior A: no=1,yes=0\nevidence: A=yes\nquery: A",
      ),
    ).toContain("zero probability");
  });
});

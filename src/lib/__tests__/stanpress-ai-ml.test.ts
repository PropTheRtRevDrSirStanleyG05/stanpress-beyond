// @ts-nocheck — parity vectors index into untyped JS module results
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { IDBFactory } from "fake-indexeddb";
import { describe, expect, it } from "vitest";

// stanpress-ai-ml.js: lazy ML/brain module ported from Synthexis Rust
// (pseudo_sweep_ml, pseudo_more_ml, pseudo_sweep_nlp, pseudo_tools,
// pseudo_multimodal, pseudo_more_media, entity_graph, pseudo_brain,
// pseudo_hypernet, pseudo_corpus, jepa, jepa_bridge, gated_delta,
// rosa, state_matrix, sulora). Loaded exactly as shipped sites run it.
const assetsDir = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../wordpress/plugins/stanpress-ai/assets",
);

function loadMl(withCore: boolean): any {
  const sandbox: Record<string, unknown> = {
    console,
    TextEncoder,
    TextDecoder,
    setTimeout,
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  if (withCore) {
    vm.runInContext(readFileSync(join(assetsDir, "stanpress-ai.js"), "utf8"), sandbox);
  }
  vm.runInContext(readFileSync(join(assetsDir, "stanpress-ai-ml.js"), "utf8"), sandbox);
  return sandbox.StanPressAIML as any;
}

const ML = loadMl(true);
const Standalone = loadMl(false);

const X = [
  [0, 0],
  [0.1, 0],
  [1, 1],
  [0.9, 1],
];
const Y = [0, 0, 1, 1];

describe("module loading", () => {
  it("exposes the ported surface with and without the core engine", () => {
    expect(ML.version).toBe("0.1.0");
    expect(Object.keys(ML).length).toBeGreaterThan(200);
    // Standalone: formula-identical HDC fallback, no core required.
    expect(Standalone.porterStem("relational")).toBe("relat");
    const mix = Standalone.generateExpertMix("show me this picture");
    expect(mix.media).toBeGreaterThan(mix.symbolic);
    const brain = new Standalone.MlBrain();
    expect(brain.process("hello", []).action).toBeDefined();
  });
});

describe("pseudo_sweep_ml: online classifiers", () => {
  it("logistic + FTRL separate the classes", () => {
    for (const Ctor of [ML.OnlineLogistic, ML.Ftrl]) {
      const m = new Ctor(2);
      for (let epoch = 0; epoch < 50; epoch++) {
        X.forEach((x, i) => m.update(x, Y[i]));
      }
      expect(m.predictProba([1, 1])).toBeGreaterThan(0.7);
      expect(m.predictProba([0, 0])).toBeLessThan(0.5);
    }
  });

  it("perceptron / passive-aggressive / Pegasos score by sign", () => {
    for (const Ctor of [ML.Perceptron, ML.PassiveAggressive, ML.PegasosSvm]) {
      const m = new Ctor(2);
      for (let epoch = 0; epoch < 50; epoch++) {
        X.forEach((x, i) => m.update(x, Y[i]));
      }
      expect(m.score([1, 1])).toBeGreaterThan(0);
      expect(m.score([0, 0])).toBeLessThan(0);
    }
  });

  it("kNN and naive Bayes classify", () => {
    expect(new ML.Knn(X, Y, 1).predict([0.95, 1]).label).toBe(1);
    expect(ML.GaussianNb.fit(X, Y).predict([1, 1]).label).toBe(1);
    const mnb = ML.MultinomialNb.fit(
      [
        [3, 0],
        [0, 3],
        [2, 0],
        [0, 2],
      ],
      [0, 1, 0, 1],
    );
    expect(mnb.predict([5, 0]).label).toBe(0);
  });

  it("random forest and GBDT fit separable data deterministically", () => {
    const rf = ML.RandomForest.fit(X, Y, 15, 4, 7);
    expect(rf.predict([1, 1]).label).toBe(1);
    const gb = ML.Gbdt.fit(X, Y, 30, 0.3, 2);
    expect(gb.predictProba([1, 1])).toBeGreaterThan(0.9);
    expect(gb.predictProba([0, 0])).toBeLessThan(0.1);
  });
});

describe("pseudo_sweep_ml: clustering / kernels / calibration", () => {
  it("GMM, DBSCAN, spectral, label propagation, isolation forest", () => {
    const blobs = [
      [0, 0],
      [0.1, 0.1],
      [-0.1, 0],
      [5, 5],
      [5.1, 4.9],
      [4.9, 5.1],
    ];
    const gmm = ML.Gmm.fit(blobs, 2);
    expect(gmm.predict([5, 5])).not.toBe(gmm.predict([0, 0]));
    expect(ML.dbscan([[0, 0], [0.1, 0], [0, 0.1], [9, 9]], 0.5, 2)).toEqual([0, 0, 0, -1]);
    expect(ML.spectralClustering([[0, 0], [0.1, 0], [5, 5], [5.1, 5]], 2)).toEqual([0, 0, 1, 1]);
    const lp = ML.labelPropagation([[0, 0], [0.1, 0], [5, 5], [5.1, 5]], [0, null, 1, null]);
    expect(lp.labels).toEqual([0, 0, 1, 1]);
    const iso = ML.IsolationForest.fit([[0], [0.1], [-0.1], [0.05], [-0.05], [0.02]], 50, 6, 3);
    expect(iso.score([10])).toBeGreaterThan(iso.score([0]));
  });

  it("kernel ridge interpolates; GP variance grows away from data", () => {
    const kr = ML.KernelRidge.fit([[0], [1], [2]], [0, 1, 4], { kind: "rbf", gamma: 0.5 }, 0.01);
    expect(kr.predict([1])).toBeCloseTo(1, 1);
    const gp = ML.GaussianProcess.fit([[0], [1]], [0, 1], { kind: "rbf", gamma: 0.5 }, 0.001);
    const mid = gp.predict([0.5]);
    expect(mid.mean).toBeGreaterThan(0.3);
    expect(mid.mean).toBeLessThan(0.7);
    expect(gp.predict([5]).variance).toBeGreaterThan(mid.variance);
    expect(Number.isFinite(gp.logMarginalLikelihood)).toBe(true);
  });

  it("conformal quantile is the finite-sample rank; isotonic is monotone", () => {
    expect(ML.conformalQuantile([1, 2, 3, 4, 5], 0.2)).toBe(5);
    expect(ML.conformalInterval(10, [1, 2, 3, 4, 5], 0.2)).toEqual({ lo: 5, hi: 15, q: 5 });
    const iso = ML.Isotonic.fit([0, 1, 2, 3], [0, 0.9, 0.2, 1]);
    expect(iso.predict(1.5)).toBeCloseTo(0.55, 6);
    expect(iso.predict(3)).toBeGreaterThanOrEqual(iso.predict(0));
    const platt = ML.Platt.fit([-2, -1, 1, 2], [0, 0, 1, 1]);
    expect(platt.predict(2)).toBeGreaterThan(platt.predict(-2));
  });

  it("Mahalanobis flags OOD; identical distributions have zero drift", () => {
    const mah = ML.Mahalanobis.fit([[0, 0], [0.1, 0.1], [-0.1, 0], [0, 0.1], [0.05, -0.05]]);
    expect(mah.distance2([5, 5])).toBeGreaterThan(mah.distance2([0, 0]));
    expect(mah.isOod([5, 5])).toBe(true);
    expect(ML.drift([0.5, 0.5], [0.5, 0.5])).toEqual({
      psi: 0,
      kl: 0,
      js: 0,
      totalVariation: 0,
    });
  });
});

describe("pseudo_sweep_ml: HMM / Kalman / bandits", () => {
  it("HMM forward + Viterbi match hand-computed values", () => {
    const hmm = new ML.Hmm([0.6, 0.4], [[0.7, 0.3], [0.4, 0.6]], [[0.9, 0.1], [0.2, 0.8]]);
    const fwd = hmm.forward([0, 1, 0]);
    expect(fwd.logLikelihood).toBeCloseTo(-2.217, 3);
    expect(hmm.viterbi([0, 1, 0]).path).toEqual([0, 1, 0]);
    const train = new ML.Hmm([0.5, 0.5], [[0.5, 0.5], [0.5, 0.5]], [[0.9, 0.1], [0.1, 0.9]]);
    const seq = [0, 0, 0, 1, 1, 1, 0, 0, 1, 1];
    const before = train.forward(seq).logLikelihood;
    train.trainBaumWelch(seq, 20);
    expect(train.forward(seq).logLikelihood).toBeGreaterThan(before);
  });

  it("Kalman converges to a constant; particle filter tracks", () => {
    const k = new ML.Kalman1d(0, 1, 0.01, 0.1);
    let est = 0;
    for (let i = 0; i < 20; i++) est = k.step(5);
    expect(est).toBeCloseTo(5, 2);
    const p = new ML.ParticleFilter(0, 1, 200, 0.1, 0.5, 42);
    let mean = 0;
    for (let i = 0; i < 10; i++) mean = p.step(3).mean;
    expect(mean).toBeCloseTo(3, 0);
  });

  it("beta posterior, LinUCB, Q-learning", () => {
    const bp = new ML.BetaPosterior(1, 1);
    bp.update(8, 2);
    expect(bp.mean()).toBeCloseTo(0.75, 6);
    const [lo, hi] = bp.credibleInterval(0.95);
    expect(lo).toBeLessThan(0.75);
    expect(hi).toBeGreaterThan(0.75);
    const ucb = new ML.LinUcb(2, 1);
    ucb.update([1, 0], 1);
    expect(ucb.choose([[1, 0], [0, 1]])).toBe(0);
    const q = new ML.QLearning(2, 2, 0.5, 0.9);
    for (let i = 0; i < 50; i++) {
      q.update(0, 1, 1, 1);
      q.update(1, 0, 0, 0);
    }
    expect(q.policy()).toEqual([1, 0]);
  });
});

describe("pseudo_sweep_ml: optimizers / signal", () => {
  const sphere = { kind: "sphere", target: [0, 0, 0] };

  it("every optimizer finds the sphere optimum, deterministically", { timeout: 60000 }, () => {
    for (const name of [
      "simulatedAnnealing",
      "tabuSearch",
      "particleSwarm",
      "differentialEvolution",
      "cmaLite",
    ]) {
      const a = ML[name](sphere, 3, 1, 3000);
      const b = ML[name](sphere, 3, 1, 3000);
      expect(a.value, name).toBeLessThan(0.01);
      expect(a.x).toEqual(b.x);
    }
  });

  it("LP simplex and symbolic regression recover exact answers", () => {
    const lp = ML.lpSimplex([3, 2], [[1, 1], [2, 1]], [4, 5]);
    expect(lp.x).toEqual([1, 3]);
    expect(lp.objective).toBe(9);
    const sym = ML.symbolicRegression([0, 1, 2, 3, 4], [1, 3, 5, 7, 9]);
    expect(sym.expression).toBe("1 + 2*x");
    expect(sym.r2).toBeCloseTo(1, 6);
  });

  it("FFT / DCT / Haar round-trips and autocorrelation", () => {
    expect(ML.fft([1, 0, 0, 0]).map((c: any) => c.re)).toEqual([1, 1, 1, 1]);
    expect(ML.fft([1, 1, 1, 1])[0].re).toBe(4);
    ML.idct(ML.dct([1, 2, 3, 4])).forEach((v: number, i: number) =>
      expect(v).toBeCloseTo(i + 1, 9),
    );
    ML.haarIdwt(ML.haarDwt([1, 2, 3, 4])).forEach((v: number, i: number) =>
      expect(v).toBeCloseTo(i + 1, 9),
    );
    expect(ML.autocorrelation([1, 2, 3, 4], 2)[0]).toBe(1);
  });

  it("LSH nearest, t-digest quantiles, reservoir sampling", () => {
    const lsh = new ML.HyperplaneLsh([[0, 0], [0.1, 0], [5, 5]], 8, 3);
    expect(lsh.nearest([0.05, 0], 1).index).toBe(1);
    const td = new ML.TDigest(100);
    for (let i = 0; i < 1000; i++) td.add(i);
    expect(td.quantile(0.5)).toBeCloseTo(499.5, 0);
    expect(td.quantile(0.99)).toBeGreaterThan(980);
    const sample = ML.reservoirSample([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 3, 42);
    expect(sample).toHaveLength(3);
    expect(ML.reservoirSample([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 3, 42)).toEqual(sample);
    const weighted = ML.weightedReservoirSample([[1, 1], [2, 1], [3, 1], [4, 100]], 2, 42);
    expect(weighted).toContain(4);
  });
});

describe("pseudo_more_ml", () => {
  it("anomaly, forecast, recommend, language-id", () => {
    const anom = ML.anomalies([1, 1, 1, 50, 1, 1]);
    expect(anom.hits).toEqual([{ index: 3, value: 50 }]);
    expect(ML.forecast([1, 2, 3, 4, 5, 6]).next[0]).toBeCloseTo(7, 6);
    const rec = ML.recommend(
      "ratings alice:book1=5,book2=1 bob:book1=5,book2=1,book3=5 " +
        "carol:book1=1,book2=5,book3=1 for alice",
    );
    expect(rec.predictions[0].item).toBe("book3");
    expect(
      ML.identifyLanguage(
        "Bonjour le monde, comment allez-vous aujourd hui? Je vais tres bien merci beaucoup.",
      ).code,
    ).toBe("fr");
  });

  it("LDA separates topics; kmeans answer; PCA; PPM", () => {
    const lda = ML.ldaTopics(
      ["cat dog cat pet dog", "stock bond stock market bond", "cat pet dog cat", "market stock bond market"],
      2,
    );
    const flat = lda.topics.flat();
    expect(flat).toContain("cat");
    expect(flat).toContain("stock");
    expect(lda.docTopics[0]).toBe(lda.docTopics[2]);
    expect(lda.docTopics[0]).not.toBe(lda.docTopics[1]);
    const km = ML.kmeansAnswer([[0, 0], [0.1, 0], [5, 5], [5.1, 5]], 2);
    expect(km.assignments).toEqual([0, 0, 1, 1]);
    expect(ML.pca([[0, 0], [1, 1], [2, 2], [3, 3]]).explained).toBeCloseTo(1, 6);
    expect(ML.ppmPredict("abababab").next).toBe("a");
  });

  it("moreMlAnswer prefix dispatcher declines unknown prefixes", () => {
    expect(ML.moreMlAnswer("anomalies: 1,1,1,50,1,1").hits[0].index).toBe(3);
    expect(ML.moreMlAnswer("hello world")).toBeNull();
  });
});

describe("pseudo_sweep_nlp", () => {
  it("porter stemmer and syllable counter", () => {
    expect(ML.porterStem("relational")).toBe("relat");
    expect(ML.porterStem("running")).toBe("run");
    expect(ML.countSyllables("beautiful")).toBe(3);
    expect(ML.countSyllables("queue")).toBe(1);
  });

  it("readability, POS, NER, chunking", () => {
    const read = ML.readability("The cat sat on the mat. The dog ran fast.");
    expect(read.words).toBe(10);
    expect(read.fleschReadingEase).toBeGreaterThan(100);
    expect(ML.posTag("The cat sat quickly").map((t: any) => t.tag)).toEqual([
      "DT",
      "NN",
      "VB",
      "RB",
    ]);
    const entities = ML.extractEntities(
      "Stanley Garland visited Paris on 2026-12-19 and paid $42.",
    );
    expect(entities).toContainEqual({ text: "Stanley Garland", type: "PERSON" });
    expect(entities).toContainEqual({ text: "Paris", type: "GPE" });
    expect(entities).toContainEqual({ text: "2026-12-19", type: "DATE" });
    const chunk = ML.chunkText("The big cat sat on the mat");
    expect(chunk.relations).toContain("nsubj(sat, cat)");
  });

  it("NLI entailment / contradiction / neutral", () => {
    expect(ML.nli("The cat is on the mat", "The cat is on the mat").label).toBe("entailment");
    expect(ML.nli("The cat is on the mat", "The cat is not on the mat").label).toBe(
      "contradiction",
    );
    expect(ML.nli("The cat is on the mat", "Quantum chromodynamics is hard").label).toBe(
      "neutral",
    );
  });

  it("stance, emotion, thesaurus, translate, cloze, rhyme", () => {
    expect(
      ML.stance("renewable energy", "I strongly support renewable energy because it works")
        .label,
    ).toBe("in favor");
    expect(ML.emotion("I am so happy and joyful today").dominant).toBe("joy");
    expect(ML.thesaurus("happy", 0).text).toContain("glad");
    expect(ML.thesaurus("happy", 1).text).toContain("sad");
    expect(ML.translate("the cat", "es").text).toContain("gato");
    expect(ML.cloze("The capital of France is ___", ["London", "Paris", "Berlin"]).text).toContain(
      "Paris",
    );
    expect(ML.rhyme("cat").matches).toContain("hat");
  });

  it("code / security / data handlers", () => {
    expect(ML.semverCmp("1.2.3", "1.10.0")).toBeLessThan(0);
    expect(ML.semverCmp("2.0.0-alpha", "2.0.0")).toBeLessThan(0);
    expect(ML.redactPii("mail me at a@b.com or 555-123-4567").text).toBe(
      "mail me at [EMAIL] or [PHONE]",
    );
    const fairness = ML.fairnessMetrics([
      { name: "a", tp: 40, fp: 10, tn: 40, fn: 10 },
      { name: "b", tp: 20, fp: 5, tn: 60, fn: 15 },
    ]);
    expect(fairness.disparateImpactRatio).toBeCloseTo(0.5, 6);
    expect(fairness.fourFifthsPass).toBe(false);
    expect(ML.dpNoise(100, 1, 1, 42)).toEqual(ML.dpNoise(100, 1, 1, 42));
    expect(ML.licenseScan("Licensed under the MIT License. Permission is hereby granted")[0].license).toBe("MIT");
    expect(ML.secretScan('key = "AKIAIOSFODNN7EXAMPLE"')[0].kind).toBe("AWS access key id");
    expect(ML.bigO("for i in range(n):\n  for j in range(n):\n    print(i,j)").estimate).toBe(
      "O(n^2)",
    );
    expect(ML.cyclomaticComplexity("if (a && b) { while (c) {} }").total).toBe(4);
    expect(ML.jsonpathEval("$.a.b[1]", JSON.stringify({ a: { b: [1, 2] } }))).toEqual([2]);
    expect(ML.csvProfile("a,b\n1,x\n2,y\n").columns[0].type).toBe("numeric");
  });

  it("nlpAnswer prefix dispatcher declines unprefixed text", () => {
    expect(ML.nlpAnswer("stem: relational").text).toBe("relational -> relat");
    expect(ML.nlpAnswer("hello world")).toBeNull();
  });
});

describe("pseudo_tools (client parts, no fetch)", () => {
  it("plans Rust-vector intents and declines non-tool requests", () => {
    const router = ML.ToolRouter.withBuiltins();
    const fetchPlan = router.plan("fetch https://example.com/page");
    expect(fetchPlan.steps[0].tool).toBe("fetch_url");
    expect(fetchPlan.steps[0].args).toContainEqual(["url", "https://example.com/page"]);
    const weather = router.plan("weather in Tacoma");
    expect(weather.steps[0].tool).toBe("weather");
    expect(weather.steps[0].args).toContainEqual(["location", "Tacoma"]);
    const calc = router.plan("calculate 12 * 9 + 3");
    expect(calc.steps[0].tool).toBe("calculate");
    expect(calc.steps[0].args).toContainEqual(["expression", "12 * 9 + 3"]);
    expect(router.plan("write a poem about the moon").steps).toEqual([]);
    const kv = router.plan("search query=keimkern count=5");
    expect(kv.steps[0].args).toContainEqual(["query", "keimkern"]);
    expect(kv.steps[0].args).toContainEqual(["count", "5"]);
  });

  it("chains search -> summarize with $prev dataflow", () => {
    const router = ML.ToolRouter.withBuiltins();
    const plan = router.plan("search for keimkern and then summarize the results");
    expect(plan.steps.map((s: any) => s.tool)).toEqual(["web_search", "summarize_results"]);
    expect(plan.steps[1].args).toContainEqual(["text", "$prev"]);
  });

  it("slot filling asks, rejects invalid, then is ready", () => {
    const router = ML.ToolRouter.withBuiltins();
    const session = new ML.ToolSession();
    expect(session.start(router, "send an email")).toMatchObject({ type: "ask", slot: "to" });
    const bad = session.fill(router, "not-an-email");
    expect(bad.type).toBe("invalid");
    expect(bad.error).toContain("to:");
    const s2 = new ML.ToolSession();
    expect(s2.start(router, "send email to a@b.com")).toMatchObject({
      type: "ask",
      slot: "subject",
    });
    expect(s2.fill(router, "Hello there")).toMatchObject({ type: "ask", slot: "text" });
    const ready = s2.fill(router, "Body text here");
    expect(ready.type).toBe("ready");
    expect(ready.call.tool).toBe("send_email");
  });

  it("validation is path-qualified", () => {
    const router = ML.ToolRouter.withBuiltins();
    expect(
      ML.validateToolCall(router.spec("weather"), {
        tool: "weather",
        args: [
          ["location", "Tacoma"],
          ["date", "2026-02-31"],
        ],
      }),
    ).toEqual(["date: expected date, got '2026-02-31'"]);
    expect(ML.validateToolCall(router.spec("weather"), { tool: "weather", args: [] })).toEqual([
      "location: required",
    ]);
  });

  it("execution policy: transient retry, fallback, non-idempotent no-retry", () => {
    let calls = 0;
    const r1 = ML.ToolRouter.withBuiltins();
    const out = r1.executePlan(r1.plan("search for keimkern"), () => {
      calls++;
      if (calls === 1) throw new Error("503 temporarily unavailable");
      return "results [1]";
    });
    expect(out.attempts).toBe(2);
    expect(out.backoffMs).toEqual([100]);

    const r2 = ML.ToolRouter.withBuiltins();
    const fell = r2.executePlan(r2.plan("search for keimkern"), (call: any) => {
      if (call.tool === "web_search") throw new Error("hard failure");
      return "bm25 results";
    });
    expect(fell.toolUsed).toBe("bm25_search");
    expect(fell.fellBack).toBe(true);

    let emailCalls = 0;
    const r3 = ML.ToolRouter.withBuiltins();
    expect(() =>
      r3.executePlan(r3.plan("send email to a@b.com subject=Hi text=Hello"), () => {
        emailCalls++;
        throw new Error("503 temporarily unavailable");
      }),
    ).toThrow(/send_email failed after 1 attempt/);
    expect(emailCalls).toBe(1);
  });

  it("verifyResult shapes, credibility, publisher keys, query planning", () => {
    expect(ML.verifyResult("calculate", "42").ok).toBe(true);
    expect(ML.verifyResult("calculate", "no digits").ok).toBe(false);
    expect(ML.verifyResult("web_search", "Error: boom").ok).toBe(false);
    expect(ML.scoreSource({ url: "https://www.nasa.gov/page", title: "NASA" }).score).toBeGreaterThan(0.7);
    expect(
      ML.scoreSource({ url: "http://randomblog.example.com/post", title: "You wont believe this shocking trick" })
        .score,
    ).toBeLessThan(0.35);
    expect(ML.publisherKey("https://news.bbc.co.uk/story")).toBe("bbc.co.uk");
    expect(ML.publisherKey("https://www.bbc.co.uk/other")).toBe("bbc.co.uk");
    const queries = ML.planQueries("latest keimkern release notes", 2026);
    expect(queries.some((q: any) => q.purpose === "fresh")).toBe(true);
    const deduped = ML.dedupeResults([
      { title: "A", url: "https://x.com/a?utm_source=z", snippet: "s" },
      { title: "A", url: "https://www.x.com/a", snippet: "s" },
    ]);
    expect(deduped.dropped).toBe(1);
    const synth = ML.synthesizeAnswer("how long is the bridge", [
      { title: "Bridge", snippet: "The bridge is 100 meters long.", url: "https://a.gov/1" },
      { title: "Bridge", snippet: "The bridge is 100 meters long.", url: "https://b.edu/2" },
    ]);
    expect(synth.consensusDomains).toBe(2);
    expect(synth.confidence).toBeGreaterThan(0.5);
  });

  it("adaptive stats round-trip through text", () => {
    const router = ML.ToolRouter.withBuiltins();
    router.record("web_search", true);
    router.record("web_search", false);
    const text = router.statsToText();
    const restored = ML.ToolRouter.withBuiltins();
    restored.statsFromText(text);
    expect(restored.statsToText()).toBe(text);
    const mcp = ML.mcpDiscover("srv", {
      tools: [
        {
          name: "echo",
          description: "Echo text",
          inputSchema: {
            type: "object",
            properties: { text: { type: "string" } },
            required: ["text"],
          },
        },
      ],
    });
    expect(mcp[0].name).toBe("srv__echo");
  });
});

describe("pseudo_multimodal / pseudo_more_media (browser seams)", () => {
  it("image stats + caption scaffold are statistical, no vision claim", () => {
    const solid = {
      width: 4,
      height: 4,
      data: new Array(64).fill(0).map((_, i) => (i % 4 === 3 ? 255 : 200)),
    };
    const stats = ML.imageStats(solid);
    expect(stats.meanLuminance).toBe(200);
    expect(stats.entropyBits).toBe(0);
    expect(stats.edgeDensity).toBe(0);
    const caption = ML.captionScaffold(solid);
    expect(caption).toContain("no vision model");
  });

  it("OCR-lite reads rendered glyph templates", () => {
    const glyphs: Record<string, string[]> = {
      H: ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
      I: ["01110", "00100", "00100", "00100", "00100", "00100", "01110"],
    };
    const scale = 3;
    const width = 11 * scale;
    const height = 7 * scale;
    const data = new Array(width * height * 4).fill(255);
    ["H", "I"].forEach((ch, ci) => {
      glyphs[ch].forEach((row, y) => {
        row.split("").forEach((bit, x) => {
          if (bit !== "1") return;
          for (let dy = 0; dy < scale; dy++) {
            for (let dx = 0; dx < scale; dx++) {
              const offset = ((y * scale + dy) * width + (ci * 6 + x) * scale + dx) * 4;
              data[offset] = data[offset + 1] = data[offset + 2] = 0;
            }
          }
        });
      });
    });
    expect(ML.ocrLite({ width, height, data }).text).toBe("HI");
  });

  it("audio: padded sine pitch/VAD, fingerprint self-match, WAV decode", () => {
    const sr = 8000;
    const pad = new Array(4000).fill(0);
    const sine = Array.from({ length: sr }, (_, i) => Math.sin((2 * Math.PI * 440 * i) / sr) * 0.5);
    const analysis = ML.analyzeAudio(pad.concat(sine, pad), sr);
    expect(analysis.silenceFraction).toBeCloseTo(0.5, 1);
    expect(analysis.medianPitchHz).toBeCloseTo(440, -1);
    expect(ML.noteName(440).note).toBe("A4");
    expect(
      ML.fingerprintMatchScore(ML.audioFingerprint(sine, sr), ML.audioFingerprint(sine, sr)),
    ).toBe(1);

    const n = 800;
    const buffer = new ArrayBuffer(44 + n * 2);
    const dv = new DataView(buffer);
    const wstr = (o: number, s: string) => {
      for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i));
    };
    wstr(0, "RIFF");
    dv.setUint32(4, 36 + n * 2, true);
    wstr(8, "WAVE");
    wstr(12, "fmt ");
    dv.setUint32(16, 16, true);
    dv.setUint16(20, 1, true);
    dv.setUint16(22, 1, true);
    dv.setUint32(24, 8000, true);
    dv.setUint32(28, 16000, true);
    dv.setUint16(32, 2, true);
    dv.setUint16(34, 16, true);
    wstr(36, "data");
    dv.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) {
      dv.setInt16(44 + i * 2, Math.round(Math.sin((2 * Math.PI * 440 * i) / 8000) * 16000), true);
    }
    const wav = ML.decodeWav(new Uint8Array(buffer));
    expect(wav.sampleRate).toBe(8000);
    expect(wav.samples).toHaveLength(800);
  });

  it("table QA, chart series, frames, CSV cleaning, charts, physics", () => {
    const table = ML.parseTable("| name | score |\n|---|---|\n| ann | 3 |\n| bob | 7 |");
    expect(ML.tableQa(table, "what is the sum of score")).toBe("sum of score = 10");
    expect(ML.tableQa(table, "who has the max score")).toContain("bob");
    expect(ML.extractChartSeries("apples | #### 4\npears | ## 2")).toEqual([
      { label: "apples", value: 4 },
      { label: "pears", value: 2 },
    ]);
    const frame = (v: number) => ({
      width: 2,
      height: 2,
      data: [v, v, v, 255, v, v, v, 255, v, v, v, 255, v, v, v, 255],
    });
    expect(ML.analyzeFrames([frame(10), frame(10), frame(200), frame(200)]).sceneCuts).toEqual([3]);
    const cleaned = ML.cleanCsv("a,b\n1,2\n1,2\n3,\n");
    expect(cleaned.report.duplicatesRemoved).toBe(1);
    expect(cleaned.report.cellsFilled).toBe(1);
    expect(ML.asciiBarChart([{ label: "a", value: 3 }])).toContain("a |");
    expect(ML.svgBarChart([{ label: "a", value: 2 }])).toContain("<svg");
    expect(ML.projectile(20, 45).range).toBeCloseTo(40.77, 1);
    expect(ML.pendulumPeriod(1)).toBeCloseTo(2.006, 2);
    expect(ML.fileMetadataStats({ name: "photo.png", size: 2048, type: "image/png" }).humanSize).toBe(
      "2.0 KB",
    );
    expect(ML.templateMatch([[0, 0, 0], [0, 9, 0], [0, 0, 0]], [[9]])).toMatchObject({
      row: 1,
      col: 1,
      score: 1,
    });
  });
});

describe("entity_graph", () => {
  it("insert conflicts, query, paths, as-of, byte round-trip", () => {
    const graph = new ML.EntityEventGraph();
    expect(
      graph.insert({
        subject: "A", relation: "knows", object: "B", polarity: "supports",
        validAt: "2026-01-01", source: "s1", recordedAtUnix: 1,
      }),
    ).toEqual({ type: "inserted", index: 0, conflictsWith: [] });
    const conflict = graph.insert({
      subject: "A", relation: "knows", object: "C", polarity: "supports",
      validAt: "2026-01-01", source: "s2", recordedAtUnix: 2,
    });
    expect(conflict.conflictsWith).toEqual([0]);
    graph.insert({
      subject: "B", relation: "knows", object: "D", polarity: "supports",
      validAt: null, source: "s1", recordedAtUnix: 3,
    });
    expect(graph.query("a", "KNOWS", null, null)).toHaveLength(2);
    expect(graph.pathsBetween("A", "D", 4)).toContainEqual([0, 2]);
    expect(graph.queryAsOf("A", "knows", "2026-06-01")).toHaveLength(2);

    const bytes = graph.toBytes();
    const restored = ML.EntityEventGraph.fromBytes(bytes);
    expect(restored.query(null, null, null, null)).toHaveLength(3);
    const corrupt = Uint8Array.from(bytes);
    corrupt[corrupt.length - 5] ^= 0xff;
    expect(() => ML.EntityEventGraph.fromBytes(corrupt)).toThrow(/checksum/);
  });
});

describe("pseudo_brain pending mechanisms", () => {
  it("widening needs a 3-streak of verified surprise", () => {
    const widening = new ML.Widening();
    expect(widening.observeSurprise(0.9, true)).toBe(false);
    expect(widening.observeSurprise(0.9, true)).toBe(false);
    expect(widening.observeSurprise(0.9, true)).toBe(true);
    expect(widening.observeSurprise(0.9, false)).toBe(false);
  });

  it("predictive coding descends, negative memory repels same action", () => {
    const state = new Array(32).fill(0);
    const target = new Array(32).fill(1);
    const e1 = ML.predictiveCodingStep(state, target, 0.5, false);
    const e2 = ML.predictiveCodingStep(state, target, 0.5, false);
    expect(e2).toBeLessThan(e1);
    const negative = new ML.NegativeMemory();
    negative.recordFailure("send spam to everyone now", "spam");
    expect(negative.repulsion("send spam to everyone now", "spam")).toBeGreaterThan(0.9);
    expect(negative.repulsion("send spam to everyone now", "other")).toBe(0);
  });

  it("teacher distiller recalls verified, rejects unverified", () => {
    const brain = new ML.MlBrain();
    const teacher = brain.ensureTeacher();
    teacher.ingest({ prompt: "what is the capital city of france", response: "Paris", verified: true });
    teacher.ingest({ prompt: "unverified thing", response: "nope", verified: false });
    expect(teacher.rejectedUnverified).toBe(1);
    expect(teacher.recall("what is the capital city of france", 0.5).response).toBe("Paris");
  });

  it("RSI gating, skill expansion, MapElites, denoising, scratchpad", () => {
    const rsi = new ML.RsiLoop();
    expect(rsi.cycle("candidate-a", () => true, () => true)).toBe(true);
    expect(rsi.cycle("candidate-b", () => true, () => false)).toBe(false);
    expect(rsi.promoted).toEqual(["candidate-a"]);
    const skills = new ML.SkillGraph();
    skills.learn("deploy", ["build", "test", "ship"]);
    expect(skills.expand("deploy")).toEqual(["build", "test", "ship"]);
    const elites = new ML.MapElites();
    expect(elites.insert("warm bright gentle story", 0.5)).toBe(true);
    expect(elites.insert("warm bright gentle story", 0.4)).toBe(false);
    expect(ML.denoisingRewrite("In today's world, delve into it")).toBe("now, examine it");
    expect(ML.scratchpadMicrocall("what is 17 * 6")).toEqual({ text: "17 * 6 = 102", value: 102 });
  });

  it("discourse coreference, protected spans, finalize exact vs prose", () => {
    const brain = new ML.MlBrain();
    brain.discourse.observe("Tell me about Rust ownership");
    const resolved = brain.discourse.resolveCoreference("what about it in practice?");
    expect(resolved.entity.toLowerCase()).toContain("rust");
    expect(ML.protectedSpans("see https://example.com/x and value 42 [1]")).toEqual(
      expect.arrayContaining(["42", "[1]", "https://example.com/x"]),
    );
    const exact = brain.finalizeAnswer("what is 17 * 6", "102", "arithmetic", 0.9);
    expect(exact.text).toBe("102");
    expect(exact.plan).toBe("exact");
    expect(exact.attribution).toContain("cfc-deq-brain");
    const prose = brain.finalizeAnswer(
      "explain rust ownership",
      "Rust ownership means each value has one owner and the value is dropped when the " +
        "owner goes out of scope which prevents memory errors without a garbage collector " +
        "running at runtime at all.",
      "retrieval",
      0.8,
    );
    expect(prose.plan).not.toBe("exact");
    expect(prose.candidatesScored).toBeGreaterThan(1);
  });

  it("processChecked enforces Rust input guards", () => {
    const brain = new ML.MlBrain();
    expect(() => brain.processChecked("")).toThrow("empty query");
    expect(() => brain.processChecked("a\0b")).toThrow("query contains NUL");
    expect(brain.processChecked("hello there", []).action).toBeDefined();
  });
});

describe("pseudo_hypernet specialist mix (DIM=128)", () => {
  it("unrelated query is uniform; cues route to their specialist", () => {
    const uniform = ML.generateExpertMix("hello there friend");
    expect(uniform.symbolic).toBeCloseTo(1 / 3, 9);
    expect(uniform.mlData).toBeCloseTo(1 / 3, 9);
    expect(uniform.media).toBeCloseTo(1 / 3, 9);
    const media = ML.generateExpertMix("show me this picture");
    expect(media.media).toBeGreaterThan(media.symbolic);
    expect(media.media).toBeGreaterThan(media.mlData);
    const forecast = ML.generateExpertMix("predict the future", "forecast");
    expect(forecast.mlData).toBeGreaterThan(forecast.symbolic);
    expect(forecast.symbolic + forecast.mlData + forecast.media).toBeCloseTo(1, 9);
  });

  it("compareCandidates breaks near-ties by expert weight", () => {
    const mix = { symbolic: 0.1, mlData: 0.8, media: 0.1 };
    const ranked = ML.compareCandidates(
      [
        { confidence: 0.8, expert: "symbolic" },
        { confidence: 0.82, expert: "mlData" },
      ],
      mix,
    );
    expect(ranked[0].expert).toBe("mlData");
  });
});

describe("pseudo_corpus client scoring over knowledge pack", () => {
  const index = ML.CorpusIndex.fromKnowledgePack({
    chunks: [
      { title: "Mars", text: "Mars is the fourth planet from the Sun. Mars has two small moons.", url: "u1" },
      { title: "Venus", text: "Venus is the second planet and the hottest.", url: "u2" },
    ],
  });

  it("title-boosted BM25 search and conservative fact answer", () => {
    expect(index.search("Mars planet", 2)[0].title).toBe("Mars");
    expect(index.factAnswer("What is Mars")).toBe("Mars is the fourth planet from the Sun.");
    expect(index.factAnswer("What is the airspeed of a swallow")).toBeNull();
  });

  it("MC bonus rewards supported choice, flips under negation", () => {
    const supported = index.mcBonus("Which planet is fourth from the Sun", "Mars");
    const unsupported = index.mcBonus("Which planet is fourth from the Sun", "Venus");
    expect(supported).toBeGreaterThan(unsupported);
    const negated = index.mcBonus("Which planet is not fourth from the Sun", "Mars");
    expect(negated).toBeLessThan(supported);
  });
});

describe("jepa / jepa_bridge CPU math + bounded training", () => {
  it("predictor pair training lowers energy deterministically", () => {
    const ctxs: number[][] = [];
    const tgts: number[][] = [];
    for (let i = 0; i < 20; i++) {
      const x = [Math.sin(i), Math.cos(i), 0.1 * i];
      ctxs.push(x);
      tgts.push([x[0] * 0.5, x[1] * 0.5, x[2] * 0.5]);
    }
    const a = ML.trainPredictorPairs(ctxs, tgts, 200, 8, 0.05, 42);
    const b = ML.trainPredictorPairs(ctxs, tgts, 200, 8, 0.05, 42);
    expect(a.finalEnergy).toBeLessThan(a.initialEnergy);
    expect(a.finalEnergy).toBe(b.finalEnergy);
  });

  it("SIGReg, ridge adapter, latent predictor, energy gate", () => {
    const sig = ML.sigregPenalty(new Array(64).fill(0.1), 8, 8, 16, 42);
    expect(Number.isFinite(sig.penalty)).toBe(true);
    const xs = [[1, 0], [0, 1], [1, 1], [2, 1]];
    const ys = xs.map((x) => [2 * x[0] + x[1], x[0] - x[1]]);
    const adapted = ML.applyAdapter(ML.fitRidgeAdapter(xs, ys, 1e-6), [3, 2]);
    expect(adapted[0]).toBeCloseTo(8, 4);
    expect(adapted[1]).toBeCloseTo(1, 4);

    const lp = new ML.LatentPredictor(4, 42);
    const ctx: number[] = [];
    const tgt: number[] = [];
    for (let i = 0; i < 16; i++) {
      const c = [Math.sin(i), Math.cos(i * 2), 0.3, (0.1 * i) / 16];
      ctx.push(...c);
      tgt.push(c[0] + 0.5 * c[1], c[1] + 0.5 * c[2], c[2] + 0.5 * c[3], c[3] + 0.5 * c[0]);
    }
    const e0 = lp.energy(ctx, tgt);
    for (let s = 0; s < 300; s++) lp.trainBatch(ctx, tgt, 0.05);
    expect(lp.energy(ctx, tgt)).toBeLessThan(0.3 * e0);

    const gate = new ML.EnergyGate(2, 0.01, 3);
    expect([gate.decide(1), gate.decide(1), gate.decide(1), gate.decide(0.1), gate.decide(10)])
      .toEqual([true, true, true, false, true]);
    expect(gate.writeFraction()).toBeCloseTo(0.8, 9);
  });

  it("masked-span, future-state, switch detector, alignment grad FD", () => {
    const masked = new ML.MaskedSpanJepa(50, 8, 42, 0.99);
    const energy = masked.trainStep([[1, 2, 3, 4, 5, 6], [2, 3, 4, 5, 6, 7]], 0.05, new ML.BridgeRng(7));
    expect(Number.isFinite(energy)).toBe(true);
    expect(masked.embeddingStats().meanNorm).toBeGreaterThan(0);

    const future = new ML.FutureStateJepa(2, {}, 42);
    const mk = (o: number) => Array.from({ length: 16 }, (_, i) => Math.sin(i + o) * 0.5);
    const states = [[mk(0), mk(1)], [mk(2), mk(3)]];
    const inputs = [new Array(16).fill(0.1), new Array(16).fill(-0.1)];
    const targets = states.map((b) => b.map((s) => s.map((v) => v * 0.9)));
    const out = future.trainStep(states, inputs, targets);
    expect(Number.isFinite(out.energy)).toBe(true);
    expect(out.gradStates.flat(2).every(Number.isFinite)).toBe(true);

    const detector = new ML.SwitchDetector(4, 3, 42);
    let detected = false;
    for (let i = 0; i < 20; i++) {
      detected = detector.observe([0.1, 0.2, 0.3, 0.4], [0.1, 0.2, 0.3, 0.4], 0.05).detected || detected;
    }
    expect(detected).toBe(false);
    expect(detector.observe([5, -5, 5, -5], [5, -5, 5, -5], 0.05).detected).toBe(true);

    const lp = new ML.LatentPredictor(3, 42);
    const adapted = [0.5, -0.2, 0.3, 0.1, 0.4, -0.6];
    const futureVec = [0.6, 0, 0.2, 0, 0.5, -0.4];
    const { grad } = ML.alignmentLossGrad(lp, adapted, futureVec);
    const eps = 1e-6;
    adapted.forEach((_, i) => {
      const a = adapted.slice();
      const b = adapted.slice();
      a[i] += eps;
      b[i] -= eps;
      const fd =
        (ML.alignmentLossGrad(lp, a, futureVec).loss -
          ML.alignmentLossGrad(lp, b, futureVec).loss) /
        (2 * eps);
      expect(Math.abs(fd - grad[i])).toBeLessThan(1e-6);
    });
  });

  it("caller-driven JEPA training on knowledge-pack chunks (uncapped, Rust train_predictor_pairs)", () => {
    const chunks = [
      { title: "A", text: "cats sleep all day long" },
      { title: "B", text: "dogs bark at night loudly" },
      { title: "C", text: "cats and dogs are pets" },
    ];
    const trained = ML.trainJepaOnKnowledgePack(chunks, { updates: 50 });
    expect(trained.updates).toBe(50);
    expect(trained.finalEnergy).toBeLessThan(trained.initialEnergy);
    // No invented caps: counts above the old 2000/32/4096 clamps run as asked.
    const uncapped = ML.trainJepaOnKnowledgePack(chunks, { updates: 2001, batch: 64 });
    expect(uncapped.updates).toBe(2001);
    expect(ML.trainJepaOnKnowledgePack([{ title: "only", text: "one" }], {})).toBeNull();
  }, 60000);

  it("embedding offset layout guard", () => {
    // Recompute the replicated layout total; exact match yields the
    // embedding offset, off-by-one declines.
    const vocab = 100, hidden = 16, layers = 2, basisK = 4, rank = 2;
    const embDim = 8, convWidth = 3, roles = 4, roleDim = 8, alphaHyper = 16;
    const spec = (rows: number, cols: number) => rows * basisK + rows * rank + cols * rank + rows;
    let off = 3 * (3 * spec(hidden, hidden) + spec(2, hidden));
    off += spec(8, hidden) + spec(vocab, hidden);
    off += hidden * convWidth + hidden;
    off += 16 * 16 * 8 + 8 * 32 + 4 + 1;
    const embOff = off;
    off += vocab * embDim + hidden + roles * roleDim;
    off += roleDim * 2 * layers + 2 * layers + 8 * 2 * layers + alphaHyper;
    const args = [vocab, hidden, layers, basisK, rank, embDim, convWidth, roles, roleDim, alphaHyper];
    expect(ML.embeddingOffset(off, ...args)).toBe(embOff);
    expect(ML.embeddingOffset(off + 1, ...args)).toBeNull();
  });
});

describe("mixer backward passes (finite-difference checked)", () => {
  const inputs = [
    [0.3, -0.2, 0.5],
    [0.1, 0.4, -0.3],
    [-0.2, 0.2, 0.6],
  ];
  const upstream = [
    [0.7, -0.4],
    [0.2, 0.9],
    [-0.5, 0.3],
  ];

  function fdWorst(
    loss: () => number,
    params: number[],
    grads: number[],
    eps = 1e-5,
  ): number {
    let worst = 0;
    for (let i = 0; i < params.length; i++) {
      const orig = params[i];
      params[i] = orig + eps;
      const lp = loss();
      params[i] = orig - eps;
      const lm = loss();
      params[i] = orig;
      const fd = (lp - lm) / (2 * eps);
      worst = Math.max(worst, Math.abs(fd - grads[i]) / (1 + Math.abs(fd)));
    }
    return worst;
  }

  it("gated_delta BPTT gradients match finite differences", () => {
    const mixer = new ML.GatedDeltaMixer(42, 3, 2);
    const loss = () =>
      mixer.forward(inputs).outputs.flat().reduce(
        (s: number, v: number, i: number) => s + v * upstream.flat()[i],
        0,
      );
    const { cache } = mixer.forward(inputs);
    const grads = mixer.backward(cache, upstream);
    expect(fdWorst(loss, mixer.qkvProjection, grads.qkvProjection)).toBeLessThan(1e-4);
    expect(fdWorst(loss, mixer.qkvBias, grads.qkvBias)).toBeLessThan(1e-4);
    expect(fdWorst(loss, mixer.alphaProjection, grads.alphaProjection)).toBeLessThan(1e-6);
    expect(fdWorst(loss, mixer.betaProjection, grads.betaProjection)).toBeLessThan(1e-6);
    const inp = inputs.map((r) => r.slice());
    const lossIn = () =>
      mixer.forward(inp).outputs.flat().reduce(
        (s: number, v: number, i: number) => s + v * upstream.flat()[i],
        0,
      );
    expect(fdWorst(lossIn, inp[0], grads.inputs[0])).toBeLessThan(1e-6);
    expect(fdWorst(lossIn, inp[2], grads.inputs[2])).toBeLessThan(1e-6);
  });

  it("state_matrix BPTT gradients match finite differences", () => {
    const mixer = new ML.StateMatrixMixer(42, 3, 2);
    const loss = () =>
      mixer.forward(inputs).outputs.flat().reduce(
        (s: number, v: number, i: number) => s + v * upstream.flat()[i],
        0,
      );
    const { cache } = mixer.forward(inputs);
    const grads = mixer.backward(cache, upstream);
    for (const field of [
      "keyProjection", "valueProjection", "queryProjection",
      "rowRetentionProjection", "columnRetentionProjection", "writeProjection",
      "initialState", "readoutProjection", "skipProjection",
      "keyBias", "valueBias", "queryBias",
      "rowRetentionBias", "columnRetentionBias", "outputBias",
    ]) {
      expect(fdWorst(loss, mixer[field], grads[field]), field).toBeLessThan(1e-6);
    }
    const inp = inputs.map((r) => r.slice());
    const lossIn = () =>
      mixer.forward(inp).outputs.flat().reduce(
        (s: number, v: number, i: number) => s + v * upstream.flat()[i],
        0,
      );
    expect(fdWorst(lossIn, inp[1], grads.inputs[1])).toBeLessThan(1e-6);
  });

  it("sulora backward gradients match finite differences", () => {
    const mixer = new ML.SuLoraAdapter(42, 4, 3, { rank: 2, expertCount: 5, alpha: 4 });
    mixer.subspaces = mixer.subspaces.map((_: number, i: number) => Math.sin(i * 1.7) * 0.3);
    const inp = [
      [0.3, -0.2, 0.5, 0.1],
      [0.1, 0.4, -0.3, 0.2],
    ];
    const up = [
      [0.7, -0.4, 0.2],
      [0.2, 0.9, -0.5],
    ];
    const loss = () =>
      mixer.forward(inp).outputs.flat().reduce(
        (s: number, v: number, i: number) => s + v * up.flat()[i],
        0,
      );
    const { cache } = mixer.forward(inp);
    const grads = mixer.backward(inp, cache, up);
    expect(fdWorst(loss, mixer.subspaces, grads.subspaces)).toBeLessThan(1e-6);
    expect(fdWorst(loss, mixer.router, grads.router)).toBeLessThan(1e-6);
    expect(fdWorst(loss, inp[0], grads.inputs[0])).toBeLessThan(1e-6);
  });

  it("rosa SAM indices are Rust vectors; embedding grads are exact", () => {
    expect(ML.rosaIndices([false])).toEqual([-1]);
    expect(ML.rosaIndices([false, true, false])).toEqual([-1, -1, 1]);
    expect(ML.rosaIndices([false, true, false, true])).toEqual([-1, -1, 1, 0]);
    expect(ML.rosaIndices([true, true, true, true])).toEqual([-1, 1, 1, 1]);
    expect(ML.rosaIndices([true, false, true, true, false])).toEqual([-1, -1, 0, 1, 1]);
    expect(ML.rosaIndices([false, false, true, false, false, true])).toEqual([-1, 0, -1, 1, 1, 0]);

    const mixer = new ML.RosaAdapter(2);
    mixer.embeddingZero = [0.01, -0.02];
    mixer.embeddingOne = [0.03, 0.005];
    const inp = [
      [0.5, -0.3],
      [-0.2, 0.4],
      [0.6, 0.1],
      [0.2, -0.5],
    ];
    const up = [
      [0.7, -0.4],
      [0.2, 0.9],
      [-0.5, 0.3],
      [0.1, 0.6],
    ];
    const loss = () =>
      mixer.forward(inp).outputs.flat().reduce(
        (s: number, v: number, i: number) => s + v * up.flat()[i],
        0,
      );
    const { cache } = mixer.forward(inp);
    const grads = mixer.backward(cache, up);
    // Embedding gradients are exact; the input gradient is Rust's
    // counterfactual bit-flip estimator over a discontinuous SAM,
    // so it is checked for the identity-residual structure instead
    // of naive finite differences.
    expect(fdWorst(loss, mixer.embeddingZero, grads.embeddingZero, 1e-6)).toBeLessThan(1e-6);
    expect(fdWorst(loss, mixer.embeddingOne, grads.embeddingOne, 1e-6)).toBeLessThan(1e-6);
    expect(grads.input).toHaveLength(4);
    expect(grads.input.flat().every(Number.isFinite)).toBe(true);
  });
});

describe("brain persistence (KEIMBRN1 + on-device store)", () => {
  it("serialize/deserialize round-trips teacher, skills, calibration", () => {
    const brain = new ML.MlBrain();
    brain.ensureTeacher().ingest({
      prompt: "what is the capital city of france",
      response: "Paris",
      verified: true,
    });
    brain.skills.learn("deploy", ["build", "test", "ship"]);
    brain.finalizeAnswer("what is 17 * 6", "102", "arithmetic", 0.9);
    const bytes = brain.saveState();
    expect(new TextDecoder().decode(bytes.subarray(0, 8))).toBe("KEIMBRN1");

    const restored = new ML.MlBrain();
    restored.loadState(bytes);
    expect(restored.ensureTeacher().recall("what is the capital city of france", 0.5).response)
      .toBe("Paris");
    expect(restored.skills.expand("deploy")).toEqual(["build", "test", "ship"]);
    expect(restored.finalizedAnswers).toBe(1);
  });

  it("load is fail-closed: checksum, magic, dimension mismatch", () => {
    const brain = new ML.MlBrain();
    const bytes = brain.saveState();
    const corrupt = Uint8Array.from(bytes);
    corrupt[20] ^= 0xff;
    expect(() => new ML.MlBrain().loadState(corrupt)).toThrow("brain state checksum mismatch");
    expect(() => ML.deserializeBrainState(new Uint8Array([1, 2, 3]))).toThrow(
      "bad brain state magic",
    );
    expect(() => ML.deserializeBrainState(bytes, { titansW2: 7 })).toThrow(
      "brain state dimension mismatch",
    );
  });

  it("BrainStore saves/restores/clears via IndexedDB and localStorage", async () => {
    const brain = new ML.MlBrain();
    const bytes = brain.saveState();

    const idbStore = new ML.BrainStore({ indexedDB: new IDBFactory() });
    expect(await idbStore.save(bytes)).toBe("indexeddb");
    const fromIdb = await idbStore.restore();
    expect(Array.from(fromIdb)).toEqual(Array.from(bytes));
    await idbStore.clear();
    expect(await idbStore.restore()).toBeNull();

    const backing = new Map<string, string>();
    const localStorageStub = {
      getItem: (k: string) => backing.get(k) ?? null,
      setItem: (k: string, v: string) => void backing.set(k, v),
      removeItem: (k: string) => void backing.delete(k),
    };
    const lsStore = new ML.BrainStore({ indexedDB: null, localStorage: localStorageStub });
    expect(await lsStore.save(bytes)).toBe("localstorage");
    expect(Array.from(await lsStore.restore())).toEqual(Array.from(bytes));
    await lsStore.clear();
    expect(await lsStore.restore()).toBeNull();
  });
});

describe("pseudo_sweep_ml.rs answer() prefix dispatcher", () => {
  const data = "0,0=0 0,1=0 1,0=0 1,1=0 5,5=1 5,6=1 6,5=1 6,6=1";
  it("classifiers (Rust answer_dispatch_classifiers)", () => {
    for (const prefix of ["logistic", "perceptron", "pa", "ftrl", "svm", "naivebayes", "forest", "gbdt"]) {
      const a = ML.sweepMlAnswer(`${prefix}: ${data} ? 6,6`);
      expect(a.text, prefix).toContain("class 1");
      expect(a.confidence).toBeGreaterThan(0.5);
    }
    const knn = ML.sweepMlAnswer(`knn 3: ${data} ? 0,0`);
    expect(knn.text).toContain("class 0");
    expect(knn.mechanism).toBe("knn");
  });

  it("clustering/density (Rust answer_dispatch_clustering_density)", () => {
    expect(ML.sweepMlAnswer("gmm 2: 0,0 0,1 1,0 10,10 10,11 11,10").text).toContain("gmm k=2");
    const db = ML.sweepMlAnswer("dbscan 1.5 2: 0,0 0,1 1,0 10,10 10,11 50,50").text;
    expect(db).toContain("2 clusters");
    expect(db).toContain("1 noise");
    expect(ML.sweepMlAnswer("spectral 2: 0,0 0,1 1,0 1,1 10,10 10,11 11,10 11,11").text).toContain("spectral");
    expect(ML.sweepMlAnswer("labelprop: 0,0=0 0.5,0=? 10,10=1 9.5,10=?").text).toContain("0(seed)");
    expect(ML.sweepMlAnswer("isolation: 0,0 0,1 1,0 1,1 0.5,0.5 50,50").text.startsWith("isolation scores")).toBe(true);
  });

  it("probabilistic (Rust answer_dispatch_probabilistic)", () => {
    expect(ML.sweepMlAnswer("conformal 0.1 10: 0.5,1,1.5,2,0.2,0.8,1.2,0.4,0.9,1.1").text).toContain("conformal interval");
    expect(ML.sweepMlAnswer("isotonic: 0.1,0 0.2,1 0.3,0 0.9,1").text).toContain("0.2->0.5");
    expect(ML.sweepMlAnswer("platt: -2=0 -1=0 1=1 2=1 ? 2").text).toContain("calibrated p=");
    expect(ML.sweepMlAnswer("mahalanobis: 0,0 1,0 0,1 1,1 0.5,0.5 ? 10,10").text).toContain("OOD");
    expect(ML.sweepMlAnswer("drift: 0.5,0.5 | 0.9,0.1").text).toContain("significant drift");
    expect(ML.sweepMlAnswer("gp: 0=0 1=0.84 2=0.91 3=0.14 ? 1.5").text).toContain("prediction");
    expect(ML.sweepMlAnswer("kernelridge: 0=0 1=1 2=4 3=9 ? 2").text).toContain("prediction");
  });

  it("state space + Bayes (Rust answer_dispatch_state_space_and_bayes)", () => {
    const hmm = ML.sweepMlAnswer("hmm: pi=0.6,0.4 a=0.7,0.3;0.4,0.6 b=0.9,0.1;0.2,0.8 obs=0,1,0");
    expect(hmm.text).toContain("viterbi path [0, 1, 0]");
    expect(hmm.mechanism).toBe("hmm");
    expect(ML.sweepMlAnswer("kalman: x0=0 p0=1 q=0.01 r=0.1 obs=1,1.2,0.9,1.1").text).toContain("kalman estimates");
    expect(ML.sweepMlAnswer("particle: x0=0 q=0.1 r=0.5 n=500 seed=7 obs=1,2,3").text).toContain("particle filter");
    expect(ML.sweepMlAnswer("beta: a=1 b=1 successes=7 failures=3").text).toContain("mean 0.666667");
    expect(ML.sweepMlAnswer("dirichlet: alpha=1,1,1 counts=5,2,1").text).toContain("means=[0.545455");
  });

  it("bandit/RL/opt/LP/symreg (Rust answer_dispatch_bandit_rl_opt_lp_symreg)", () => {
    expect(ML.sweepMlAnswer("linucb: alpha=1 history=1,0:2;1,0:2;0,1:0 arms=1,0;0,1").text).toContain("choose arm 0");
    expect(
      ML.sweepMlAnswer(
        "qlearn: states=3 actions=2 gamma=0.9 transitions=0,0,0,1;0,1,0,0;1,0,5,2;1,1,0,1;2,0,0,2;2,1,0,2",
      ).text,
    ).toContain("policy=[0, 0");
    for (const prefix of ["anneal", "tabu", "pso", "de", "cma"]) {
      const text = ML.sweepMlAnswer(`${prefix}: target=3,-2`).text;
      expect(text.includes("optimum x=[3") || text.includes("optimum x=[2.9"), `${prefix}: ${text}`).toBe(true);
    }
    expect(ML.sweepMlAnswer("lp: max 3,2 subject 1,1<=4;2,1<=5").text).toContain("objective=9");
    const sym = ML.sweepMlAnswer("symreg: 0->1 1->3 2->5 3->7 4->9").text;
    expect(sym.includes("2*x + 1") || sym.includes("1 + 2*x")).toBe(true);
  });

  it("sketches/signal (Rust answer_dispatch_sketches_signal)", () => {
    const bloom = ML.sweepMlAnswer("bloom: add=apple,banana query=apple,grape").text;
    expect(bloom).toContain("apple=maybe-present");
    expect(bloom).toContain("grape=absent");
    const cm = ML.sweepMlAnswer("countmin: stream=a,b,a,c,a query=a,c,z").text;
    expect(cm).toContain("a~3");
    expect(cm).toContain("c~1");
    expect(ML.sweepMlAnswer("hll: a,b,c,a,d,e,b").text).toContain("cardinality estimate 5");
    expect(ML.sweepMlAnswer("minhash: set1=a,b,c set2=b,c,d").text).toContain("exact 0.5");
    expect(ML.sweepMlAnswer("lsh: 1,0 0.9,0.1 -1,0 ? 1,0.05").text).toContain("nearest point");
    expect(ML.sweepMlAnswer("tdigest 0.5,0.9: 1,2,3,4,5,6,7,8,9,10").text).toContain("q0.5=");
    expect(ML.sweepMlAnswer("reservoir 3: 1,2,3,4,5,6,7,8,9,10").text).toContain("reservoir sample (k=3 of 10)");
    expect(ML.sweepMlAnswer("fft: 1,0,0,0").text).toContain("magnitudes [1,1,1,1]");
    expect(ML.sweepMlAnswer("dct: 2,2,2,2").text).toContain("[4,0,0,0]");
    expect(ML.sweepMlAnswer("haar: 1,2,3,4").text).toContain("haar coefficients");
    expect(ML.sweepMlAnswer("autocorr: 1,2,3,4,3,2,1,2,3,4").text).toContain("autocorrelation [1");
  });

  it("declines garbage (Rust answer_declines_garbage)", () => {
    expect(ML.sweepMlAnswer("")).toBeNull();
    expect(ML.sweepMlAnswer("hello world")).toBeNull();
    expect(ML.sweepMlAnswer("unknownprefix: 1,2,3")).toBeNull();
    expect(ML.sweepMlAnswer("logistic: not numbers")).toBeNull();
    expect(ML.sweepMlAnswer("knn 3: 0,0=0")).toBeNull();
    expect(ML.sweepMlAnswer("hmm: pi=0.5,0.5")).toBeNull();
    expect(ML.sweepMlAnswer("x".repeat(16385))).toBeNull();
  });
});

describe("pseudo_multimodal.rs decode_image + answer() dispatcher", () => {
  const b64 = (bytes: Uint8Array | Buffer) => Buffer.from(bytes).toString("base64");
  const ppm = (w: number, h: number, fill: (x: number, y: number) => number[]) => {
    const px: number[] = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) px.push(...fill(x, y));
    return Buffer.concat([Buffer.from(`P6\n${w} ${h}\n255\n`), Buffer.from(px)]);
  };

  it("PNM/BMP decode (Rust bmp_and_pgm_ascii_decode + scaling/16-bit)", () => {
    const bmp = new Uint8Array(54 + 16);
    bmp[0] = 66; bmp[1] = 77; bmp[10] = 54; bmp[14] = 40;
    bmp[18] = 2; bmp[22] = 2; bmp[26] = 1; bmp[28] = 24;
    bmp.set([255, 0, 0, 255, 255, 255, 0, 0], 54);
    bmp.set([0, 0, 255, 0, 255, 0, 0, 0], 62);
    expect(ML.decodeImage(bmp).rgb).toEqual([[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 255]]);
    expect(ML.decodeImage(new TextEncoder().encode("P2\n# comment\n2 1\n15\n0 15\n")).rgb)
      .toEqual([[0, 0, 0], [255, 255, 255]]);
    const p5 = Buffer.concat([Buffer.from("P5\n2 1\n65535\n"), Buffer.from([0, 0, 255, 255])]);
    expect(ML.decodeImage(p5).rgb).toEqual([[0, 0, 0], [255, 255, 255]]);
    expect(ML.decodeImage(new TextEncoder().encode("P3\n1 1\n255\n10 20 30\n")).rgb).toEqual([[10, 20, 30]]);
    // PNG/JPEG bytes and truncated PNM decline (host decoder seam).
    expect(ML.decodeImage(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]))).toBeNull();
    expect(ML.decodeImage(new TextEncoder().encode("P6\n4 4\n255\nabc"))).toBeNull();
    expect(ML.decodeImage(new TextEncoder().encode("P5\n1 1\n0\nx"))).toBeNull();
  });

  it("image stats/caption/hash + declines (Rust mechanisms_and_declines)", () => {
    const bytes = ppm(16, 8, (x) => (x < 8 ? [255, 0, 0] : [0, 0, 255]));
    const stats = ML.multimodalAnswer(`image stats: ${b64(bytes)}`);
    expect(stats.mechanism).toBe("image-stats");
    expect(stats.text).toContain("16x8 image");
    expect(stats.text).toContain("red rgb(255,0,0) 50.0%");
    expect(stats.text).toContain("blue rgb(0,0,255) 50.0%");
    const cap = ML.multimodalAnswer(`image caption: data:image/x-portable-pixmap;base64,${b64(bytes)}`);
    expect(cap.mechanism).toBe("image-caption-scaffold");
    expect(cap.text).toContain("landscape 16x8");
    expect(cap.text).toContain("no vision model");
    expect(ML.multimodalAnswer(`image hash: ${b64(bytes)}`).text).toContain("aHash ");
    expect(ML.multimodalAnswer("pseudo multimodal:").text).toContain("no vision/ASR model");
    expect(ML.multimodalAnswer("what is the capital of France?")).toBeNull();
    expect(ML.multimodalAnswer("image stats: not-base64!!!")).toBeNull();
    expect(ML.multimodalAnswer("ocr: aGVsbG8=")).toBeNull();
    // file: payloads decline in static hosting (no filesystem).
    expect(ML.multimodalAnswer("image stats: file:/tmp/x.ppm")).toBeNull();
  });

  it("OCR-lite over base64 PGM (Rust ocr_lite_known_answers shape)", () => {
    const glyphs: Record<string, string[]> = {
      H: ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
      I: ["01110", "00100", "00100", "00100", "00100", "00100", "01110"],
    };
    const scale = 3, width = 13 * scale, height = 10 * scale;
    const px = new Uint8Array(width * height).fill(255);
    ["H", "I"].forEach((ch, ci) => {
      glyphs[ch].forEach((row, y) => {
        row.split("").forEach((bit, x) => {
          if (bit !== "1") return;
          for (let dy = 0; dy < scale; dy++)
            for (let dx = 0; dx < scale; dx++)
              px[((y + 1) * scale + dy) * width + (ci * 6 + 1 + x) * scale + dx] = 0;
        });
      });
    });
    const pgm = Buffer.concat([Buffer.from(`P5\n${width} ${height}\n255\n`), Buffer.from(px)]);
    const a = ML.multimodalAnswer(`ocr: ${b64(pgm)}`);
    expect(a.mechanism).toBe("ocr-lite");
    expect(a.text).toContain("HI");
    expect(a.text).toContain("not a general OCR engine");
    // JS ocrLite meanScore runs below Rust on this fixture; dispatcher conf formula is Rust's.
    expect(a.confidence).toBeGreaterThan(0.85);
  });

  it("audio pitch/VAD + transcribe honesty (Rust audio_pitch_vad_tempo_known_answers)", () => {
    const sr = 16000;
    const samples = [
      ...new Array(sr / 2).fill(0),
      ...Array.from({ length: sr }, (_, i) => 0.5 * Math.sin((2 * Math.PI * 440 * i) / sr)),
      ...new Array(sr / 2).fill(0),
    ];
    const wav = Buffer.alloc(44 + samples.length * 2);
    wav.write("RIFF", 0); wav.writeUInt32LE(36 + samples.length * 2, 4);
    wav.write("WAVEfmt ", 8); wav.writeUInt32LE(16, 16);
    wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
    wav.writeUInt32LE(sr, 24); wav.writeUInt32LE(sr * 2, 28);
    wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
    wav.write("data", 36); wav.writeUInt32LE(samples.length * 2, 40);
    samples.forEach((s, i) => wav.writeInt16LE(Math.round(s * 32767), 44 + 2 * i));
    const a = ML.multimodalAnswer(`audio analyze: ${b64(wav)}`);
    expect(a.mechanism).toBe("audio-analysis");
    expect(a.text).toContain("2.00s audio at 16000 Hz");
    expect(a.text).toContain("440");
    expect(a.text).toContain("A4");
    expect(ML.multimodalAnswer(`transcribe: ${b64(wav)}`).text).toContain("No ASR model");
  });

  it("video scene cuts (Rust video_scene_cuts_known_answer)", () => {
    const dark = b64(ppm(8, 8, () => [10, 10, 10]));
    const bright = b64(ppm(8, 8, () => [240, 240, 240]));
    const payload = [dark, dark, dark, dark, bright, bright, bright, bright, dark, dark].join(" ||| ");
    const a = ML.multimodalAnswer(`video analyze: ${payload}`);
    expect(a.mechanism).toBe("video-analysis");
    expect(a.text).toContain("10 frames");
    expect(a.text).toContain("scene cut(s) before frame(s) 5, 9");
    expect(a.text).toContain("frame 5 mostly white");
    const still = ML.multimodalAnswer(`video frames: ${dark} ||| ${dark} ||| ${dark}`);
    expect(still.text).toContain("no scene cuts");
    expect(still.text).toContain("100% static");
  });

  it("table QA/profile, chart, document (Rust known answers)", () => {
    const csv = "name,score,age\\nAlice,90,30\\nBob,70,25\\nCarol,80,35";
    for (const [q, want] of [
      ["how many rows", "3 rows"],
      ["how many columns", "columns: name, score, age"],
      ["sum of score", "sum of score = 240"],
      ["average score", "average score = 80"],
      ["median age", "median age = 30"],
      ["count where score > 75", "2 of 3 rows have score > 75"],
      ["list name", "name: Alice, Bob, Carol"],
    ] as const) {
      const a = ML.multimodalAnswer(`table qa: ${q} ||| ${csv}`);
      expect(a.mechanism).toBe("table-qa");
      expect(a.text, q).toContain(want);
    }
    const profile = ML.multimodalAnswer(`table profile: ${csv}`);
    expect(profile.text).toContain("3 rows x 3 columns");
    expect(profile.text).toContain("score: numeric, min 70, max 90, mean 80");
    expect(ML.multimodalAnswer(`table qa: why is the sky blue ||| ${csv}`)).toBeNull();

    const chart = ML.multimodalAnswer("chart data: apples | ######## 40\npears | ##### 25\nplums | ############ 60");
    expect(chart.mechanism).toBe("chart-extract");
    expect(chart.text).toContain("apples=40, pears=25, plums=60");
    expect(chart.text).toContain("max plums = 60");
    expect(chart.text).toContain("min pears = 25");
    const bars = ML.multimodalAnswer("chart extract: jan: ##\nfeb: ####\nmar: ######");
    expect(bars.text).toContain("jan=2, feb=4, mar=6");
    expect(bars.text).toContain("monotonically increasing");
    expect(ML.multimodalAnswer('chart data: <svg><text>cats</text><rect height="30"/><text>dogs</text><rect height="50"/></svg>').text)
      .toContain("cats=30, dogs=50");
    expect(ML.multimodalAnswer("chart data: month,sales\\njan,10\\nfeb,30").text).toContain("jan=10, feb=30");

    const doc =
      "# Report\n## Findings\nThe reservoir model retained accuracy on long sequences. " +
      "Cats sleep for most of the day in warm places. " +
      "The reservoir used a frozen connectome as its recurrent core.";
    const qa = ML.multimodalAnswer(`document qa: what did the reservoir model retain ||| ${doc}`);
    expect(qa.mechanism).toBe("document-qa");
    expect(qa.text).toContain("retained accuracy on long sequences");
    expect(ML.multimodalAnswer(`document qa: quantum chromodynamics lattice gauge ||| ${doc}`)).toBeNull();
    const outline = ML.multimodalAnswer(`document outline: ${doc}`);
    expect(outline.text).toContain("Report");
    expect(outline.text).toContain("  Findings");
    const summary = ML.multimodalAnswer(`document summary: ${doc}`);
    expect(summary.text).toContain("Extractive summary:");
    expect(summary.text).toContain("reservoir");
  });
});

describe("pseudo_tools.rs MCP catalog / rank_with_context / api_* seams", () => {
  const GITHUB_TOOLS = JSON.stringify({
    jsonrpc: "2.0", id: 1,
    result: { tools: [
      { name: "list_issues", description: "List issues",
        inputSchema: { type: "object",
          properties: {
            owner: { type: "string", description: "Repo owner" },
            repo: { type: "string" },
            state: { type: "string", enum: ["open", "closed", "all"] },
            limit: { type: "integer" },
          }, required: ["owner", "repo"] },
        annotations: { readOnlyHint: true } },
      { name: "create_issue", description: "Create issue",
        inputSchema: { type: "object",
          properties: {
            owner: { type: "string" }, repo: { type: "string" },
            title: { type: "string" }, body: { type: "string" },
          }, required: ["owner", "repo", "title"] },
        annotations: { destructiveHint: false } },
    ] },
  });
  const FS_TOOLS = JSON.stringify({ tools: [
    { name: "read_file", description: "Read a file",
      inputSchema: { type: "object",
        properties: { path: { type: "string" } }, required: ["path"] },
      annotations: { readOnlyHint: true } },
    { name: "write_file", description: "Write a file",
      inputSchema: { type: "object",
        properties: { path: { type: "string" }, contents: { type: "string" } },
        required: ["path", "contents"] },
      annotations: { destructiveHint: true } },
  ] });

  it("discovery schema adaptation (Rust mcp_discovery_schema_adaptation)", () => {
    const specs = ML.mcpDiscover("github", GITHUB_TOOLS);
    expect(specs.map((s: any) => s.name)).toEqual(["github__list_issues", "github__create_issue"]);
    expect(specs[0].idempotent).toBe(true);
    expect(specs[1].idempotent).toBe(false);
    const byName = Object.fromEntries(specs[0].params.map((p: any) => [p.name, p]));
    expect(byName.owner.required).toBe(true);
    expect(byName.owner.prompt).toBe("Repo owner (owner)?");
    expect(byName.state.kind).toBe("enum");
    expect(byName.state.choices).toEqual(["open", "closed", "all"]);
    expect(byName.limit.kind).toBe("integer");
    expect(byName.limit.required).toBe(false);
    const fs = ML.mcpDiscover("fs", FS_TOOLS);
    expect(fs[0].params[0].kind).toBe("path");
    expect(fs[1].idempotent).toBe(false);
    expect(() => ML.mcpDiscover("x", "{}")).toThrow("tools/list: no tools array");
    expect(() => ML.mcpDiscover("x", '{"tools":[]}')).toThrow("zero usable tools");
  });

  it("catalog plan/build/parse/execute (Rust mcp_catalog_plan_build_parse_execute)", () => {
    const cat = new ML.McpCatalog(true);
    expect(cat.registerServer("github", GITHUB_TOOLS)).toBe(2);
    expect(cat.registerServer("fs", FS_TOOLS)).toBe(2);
    const plan = cat.plan("list issues owner=stanley repo=keimkern");
    expect(plan.steps[0].tool).toBe("github__list_issues");
    expect(plan.missing).toEqual([]);
    const req = JSON.parse(cat.buildCall({
      tool: "github__list_issues",
      args: [["owner", "stanley"], ["repo", "keimkern"], ["limit", "5"], ["state", "open"]],
      confidence: 0.9,
    }));
    expect(req.method).toBe("tools/call");
    expect(req.params.name).toBe("list_issues");
    expect(req.params.arguments.limit).toBe(5);
    expect(req.params._server).toBe("github");
    const outputs = cat.executePlan(plan, () =>
      JSON.stringify({ jsonrpc: "2.0", id: 1, result: {
        content: [{ type: "text", text: "3 open issues found in the repo." }], isError: false } }));
    expect(outputs[0]).toContain("3 open issues");
    expect(cat.router.stats["github__list_issues"].success).toBe(1);
    expect(() => cat.executePlan(plan, () =>
      JSON.stringify({ jsonrpc: "2.0", id: 2, error: { code: -1, message: "rate limited" } })))
      .toThrow("MCP error: rate limited");
    expect(cat.router.stats["github__list_issues"].failure).toBe(1);
  });

  it("$prev chaining (Rust mcp_chain_prev_and_verification_gate)", () => {
    const cat = new ML.McpCatalog(false);
    cat.registerServer("fs", FS_TOOLS);
    cat.registerServer("github", GITHUB_TOOLS);
    const plan = {
      steps: [
        { tool: "fs__read_file", args: [["path", "notes.txt"]], confidence: 0.9 },
        { tool: "github__create_issue",
          args: [["owner", "stanley"], ["repo", "keimkern"], ["title", "$prev"]], confidence: 0.9 },
      ],
      missing: [], confidence: 0.9, reason: "chain",
    };
    const requests: string[] = [];
    const outputs = cat.executePlan(plan, (req: string) => {
      requests.push(req);
      const text = requests.length === 1
        ? "parser drops trailing tokens in long inputs"
        : "issue created successfully in the repository";
      return JSON.stringify({ result: { content: [{ type: "text", text }], isError: false } });
    });
    expect(outputs).toHaveLength(2);
    expect(requests[1]).toContain("parser drops");
  });

  it("context reranking (Rust context_reranking)", () => {
    const cat = new ML.McpCatalog(true);
    cat.registerServer("github", GITHUB_TOOLS);
    cat.registerServer("fs", FS_TOOLS);
    const viaFs = ML.rankWithContext(cat.router, "read file via fs path=notes.txt", [], null);
    expect(viaFs.every((e: any) => !e.name.startsWith("github__"))).toBe(true);
    expect(viaFs.some((e: any) => e.name === "fs__read_file")).toBe(true);
    const base = ML.rankWithContext(cat.router, "read file path=notes.txt", [], null);
    const penalized = ML.rankWithContext(cat.router, "read file path=notes.txt",
      [["fs__read_file", false]], null);
    const score = (rows: any[]) => rows.find((e) => e.name === "fs__read_file").score;
    expect(score(penalized)).toBeLessThan(score(base));
    const boosted = ML.rankWithContext(cat.router, "read file path=notes.txt",
      [["fs__read_file", true]], null);
    expect(score(boosted)).toBeGreaterThan(score(base));
  });

  it("api seams (Rust api_seam); supplied rows only, no fetch", () => {
    const router = ML.ToolRouter.withBuiltins();
    const planned = ML.apiPlanTool(router, "search for rust");
    expect(planned.tier).toBe("pseudo-ai");
    expect(planned.mechanism).toBe("tool-planner");
    expect(planned.json).toContain("web_search");
    expect(JSON.parse(planned.json).ready).toBe(true);
    expect(ML.apiPlanTool(router, "write a poem about the moon").json).toContain("declined");
    const defs = ML.apiToolDefinitionsJson();
    expect(defs).toContain("plan_tool");
    expect(defs).toContain("abstain");
    expect(() => JSON.parse(defs)).not.toThrow();
    const summary = ML.apiSummarizeWeb("seeded weights", [[
      "Seeded weights", "https://example.com/a",
      "Seeded weights retain accuracy on long sequences without any training at all.", "",
    ]], 3);
    expect(summary.mechanism).toBe("web-summary");
    expect(summary.json).toContain("[1]");
    expect(summary.json).toContain('"claim_evidence":[');
    expect(summary.json).toContain('"assessment":"single_source"');
    expect(summary.json).toContain('"decision":"qualify"');
    expect(() => JSON.parse(summary.json)).not.toThrow();
    const cat = new ML.McpCatalog(false);
    cat.registerServer("github", GITHUB_TOOLS);
    expect(ML.apiMcpPlan(cat, "list issues owner=stanley repo=keimkern").json)
      .toContain("github__list_issues");
  });
});

describe("finalize candidate-vary: fluency Voice when present, local fallback", () => {
  const raw =
    "The reservoir model retained accuracy on long sequences because the frozen " +
    "connectome provides a rich recurrent core for the readout layer to use.";
  it("uses StanPressAIFluency Voice (dynamic lookup, Rust seed/style)", () => {
    const sandbox: Record<string, unknown> = { console, TextEncoder, TextDecoder, setTimeout };
    sandbox.globalThis = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(readFileSync(join(assetsDir, "stanpress-ai-fluency.js"), "utf8"), sandbox);
    vm.runInContext(readFileSync(join(assetsDir, "stanpress-ai-ml.js"), "utf8"), sandbox);
    const WithFluency = sandbox.StanPressAIML as any;
    const out = new WithFluency.MlBrain(null).finalizeAnswer(
      "explain the reservoir model", raw, "retrieval", 0.8);
    expect(out.varySource).toBe("fluency-voice");
    expect(out.attribution).toContain("vary=fluency-voice");
    // Exact payloads still pass through untouched.
    const exact = new WithFluency.MlBrain(null).finalizeAnswer("what is 2+2", "4", "arithmetic", 0.99);
    expect(exact.text).toBe("4");
    expect(exact.varySource).toBe("none");
  });

  it("falls back to the local deterministic vary without fluency", () => {
    const out = new Standalone.MlBrain(null).finalizeAnswer(
      "explain the reservoir model", raw, "retrieval", 0.8);
    expect(out.varySource).toBe("local");
    expect(out.attribution).toContain("vary=local");
    expect(out.candidatesScored).toBeGreaterThan(1);
  });
});

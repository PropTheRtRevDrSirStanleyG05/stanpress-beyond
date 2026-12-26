// @vitest-environment jsdom
// @ts-nocheck — indexes into untyped JS module results
import { readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

// Ten additions (Stanley approved all 10, 2026-12-26):
// failure-driven curriculum, self-consistency voting,
// citation verification, golden regression, red-team probes,
// proof checking, provenance manifest, local diagnostics,
// multilingual perception, accessibility. Lazy client-side
// module, no network at all, no GGUF/Seed, no safety filters
// (security guards only), fail-closed honest labels.
const assetsDir = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../wordpress/plugins/stanpress-ai/assets",
);
function load(files: string[]): any {
  const sandbox: Record<string, unknown> = {
    console, TextEncoder, TextDecoder, setTimeout, clearTimeout,
    performance,
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  for (const f of files) {
    vm.runInContext(readFileSync(join(assetsDir, f), "utf8"), sandbox);
  }
  return sandbox;
}
const S = load(["stanpress-ai-additions.js"]);
const A = S.StanPressAIAdditions;
const SOURCE = readFileSync(
  join(assetsDir, "stanpress-ai-additions.js"), "utf8");

describe("additions module: asset, disclosures, no network", () => {
  it("lazy asset bounded, disclosures true, zero network APIs", () => {
    const bytes = statSync(
      join(assetsDir, "stanpress-ai-additions.js")).size;
    console.log(
      `additions lazy asset bytes=${bytes} ` +
      `residentEstimate=${A.estimateResidentBytes()}`);
    expect(bytes).toBeLessThan(128 * 1024);
    expect(A.ASSET_INFO.lazy).toBe(true);
    expect(A.ASSET_INFO.clientSide).toBe(true);
    expect(A.ASSET_INFO.serverExecution).toBe(false);
    expect(A.ASSET_INFO.networkUse).toBe(false);
    expect(A.ASSET_INFO.gguf).toBe(false);
    expect(A.ASSET_INFO.seed).toBe(false);
    expect(A.ASSET_INFO.safetyFilters).toBe(false);
    expect(A.ASSET_INFO.securityGuardsOnly).toBe(true);
    expect(A.FEATURES).toHaveLength(10);
    expect(A.DISCLOSURES.runsLocallyInBrowser).toBe(true);
    expect(A.DISCLOSURES.personalPacksAndChatsNeverHarvested)
      .toBe(true);
    expect(A.privacyDisclosure()).toContain("Educational AI");
    expect(A.privacyDisclosure()).toContain("never harvests");
    for (const api of ["fetch(", "XMLHttpRequest", "sendBeacon",
        "WebSocket", "EventSource"]) {
      expect(SOURCE).not.toContain(api);
    }
  });

  it("every feature honors its config gate (disabled honest)", async () => {
    const off = (flag: string) => ({ config: { [flag]: false } });
    const results = [
      A.failureDrivenCurriculum({}, off("failureCurriculumEnabled")),
      A.selfConsistencyVote([], off("selfConsistencyEnabled")),
      A.verifyCitations("x.", [], off("citationVerifierEnabled")),
      await A.goldenRegression([], () => "", off("goldenRegressionEnabled")),
      await A.redTeamSuite(() => "", off("redTeamEnabled")),
      A.proofCheckLite(["x=1"], off("proofCheckerEnabled")),
      A.provenanceManifest([], off("provenanceManifestEnabled")),
      A.diagnostics(off("diagnosticsEnabled")),
      A.multilingualPerception("hola", off("multilingualEnabled")),
      A.applyA11y(document.createElement("div"),
        off("accessibilityEnabled")),
      A.attachKeyboard(off("accessibilityEnabled")),
      A.contrastRatio("#000", "#fff", off("accessibilityEnabled")),
    ];
    console.log(`config gates disabled=${results.length}/12`);
    for (const r of results) {
      expect(r.enabled).toBe(false);
      expect(r.label).toBe("disabled");
    }
  });
});

describe("1) failure-driven curriculum", () => {
  const report = { categories: {
    arithmetic: { count: 9, examples: [
      { id: "bench-1", source: "GSM8K benchmark",
        prompt: "SECRET-BENCH-PROMPT" },
      { id: "ok-1", source: "local-run", prompt: "2+2" } ] },
    reasoning: { count: 5 }, retrieval: { count: 4 },
    parse: { count: 3 }, code: { count: 2 },
    knowledge: { count: 1 }, format: { count: 1 },
    timeout: { count: 1 }, unknown: { count: 1 },
    knowledgeZero: { count: 0 },
  } };

  it("seeded deterministic tasks with checked oracles", () => {
    const r1 = A.failureDrivenCurriculum(report,
      { seed: 42, tasksPerCategory: 3 });
    const r2 = A.failureDrivenCurriculum(report,
      { seed: 42, tasksPerCategory: 3 });
    const r3 = A.failureDrivenCurriculum(report,
      { seed: 43, tasksPerCategory: 3 });
    console.log(
      `curriculum tasks=${r1.tasks.length} ` +
      `rejected=${r1.rejected.length} label=${r1.label}`);
    expect(r1).toEqual(r2);
    expect(r1.tasks).not.toEqual(r3.tasks);
    expect(r1.label).toBe("verified-synthetic");
    expect(r1.benchmarkDerived).toBe(false);
    expect(r1.tasks).toHaveLength(27); // 9 live categories x 3
    expect(r1.countsByCategory.knowledgeZero).toBe(0);
    for (const task of r1.tasks) {
      expect(task.id).toBeTruthy();
      expect(task.prompt.length).toBeGreaterThan(5);
      expect(task.oracle.kind).toBeTruthy();
      expect(task.verifiedBy).toBeTruthy();
      expect(task.benchmarkDerived).toBe(false);
      if (task.oracle.kind === "numeric") {
        expect(Number.isFinite(task.oracle.expected)).toBe(true);
      }
      if (task.oracle.kind === "contains") {
        // Retrieval oracle span occurs verbatim in the passage.
        expect(task.prompt).toContain(task.oracle.expected);
      }
      if (task.oracle.kind === "json-fields") {
        expect(task.prompt).toContain(task.oracle.expected.name);
        expect(task.prompt)
          .toContain(String(task.oracle.expected.count));
      }
    }
    // Arithmetic oracle spot-check against the prompt itself.
    const arith = r1.tasks.find((t: any) =>
      /^What is \d+ [-+*] \d+\?$/.test(t.prompt));
    const expr = arith.prompt.replace("What is ", "")
      .replace("?", "");
    expect(A.evaluateArithmetic(expr).value)
      .toBe(arith.oracle.expected);
  });

  it("benchmark-derived items explicitly rejected, never copied", () => {
    const r = A.failureDrivenCurriculum(report, { seed: 7 });
    expect(r.rejected).toHaveLength(1);
    expect(r.rejected[0].id).toBe("bench-1");
    expect(r.rejected[0].reason).toContain("contamination");
    expect(JSON.stringify(r.tasks))
      .not.toContain("SECRET-BENCH-PROMPT");
    const flagged = A.failureDrivenCurriculum(
      { source: "MMLU benchmark export",
        categories: { arithmetic: { count: 1, examples: [
          { id: "c1", contaminated: true }] } } }, { seed: 7 });
    expect(flagged.rejected).toHaveLength(2);
  });

  it("empty report honest; bounds enforced", () => {
    const empty = A.failureDrivenCurriculum({}, {});
    expect(empty.tasks).toHaveLength(0);
    expect(empty.label).toBe("no-categories");
    const huge = A.failureDrivenCurriculum(report,
      { seed: 1, tasksPerCategory: 100, maxTasks: 10000 });
    expect(huge.tasks.length).toBeLessThanOrEqual(200);
  });
});

describe("2) self-consistency voting", () => {
  it("clusters normalized answers, reports agreement + dissent", () => {
    const r = A.selfConsistencyVote([
      { text: "The answer is 42.", confidence: 0.8,
        latent: [1, 0] },
      { text: "42", confidence: 0.7, latent: [0, 1] },
      { text: "The answer is 41.", confidence: 0.9 },
    ]);
    console.log(
      `vote winner=${r.winner.answer} agreement=` +
      `${r.agreement.toFixed(3)} label=${r.label}`);
    expect(r.winner.answer).toBe("42");
    expect(r.winner.count).toBe(2);
    expect(r.winner.latentCentroid).toEqual([0.5, 0.5]);
    expect(r.agreement).toBeGreaterThan(0.6);
    expect(r.dissent).toHaveLength(1);
    expect(r.dissent[0].answer).toBe("41");
    expect(r.label).toBe("consensus");
    expect(r.verified).toBe(false); // no verifier ran
  });

  it("verifier arbitration can overturn the majority", () => {
    const r = A.selfConsistencyVote([
      { text: "999", confidence: 0.95 },
      { text: "999", confidence: 0.95 },
      { text: "102", confidence: 0.5 },
    ], { verify: (c: any) => (c.text === "102" ? 1 : -1) });
    expect(r.winner.answer).toBe("102");
    expect(r.label).toBe("verified");
    expect(r.verified).toBe(true);
  });

  it("wrong calculations penalized; ties unverified; empty honest", () => {
    const r = A.selfConsistencyVote([
      { text: "10", confidence: 0.9,
        calculations: ["2+2=5", "3*3=10"] },
      { text: "9", confidence: 0.9,
        calculations: ["3*3=9"] },
    ]);
    expect(r.winner.answer).toBe("9");
    const tie = A.selfConsistencyVote([
      { text: "yes", confidence: 0.5 },
      { text: "no", confidence: 0.5 },
    ]);
    expect(tie.winner).toBeNull();
    expect(tie.label).toBe("unverified-tie");
    expect(tie.tied.sort()).toEqual(["no", "yes"]);
    const empty = A.selfConsistencyVote([]);
    expect(empty.winner).toBeNull();
    expect(empty.label).toBe("unverified-empty");
    const many = A.selfConsistencyVote(
      Array.from({ length: 200 }, () => ({ text: "1" })));
    expect(many.winner.count).toBeLessThanOrEqual(64);
  });
});

describe("3) citation verification", () => {
  const sources = [{ id: "manual",
    text: "The Zorblax warranty is 2 years. " +
      "The Zorblax price is 30 dollars." }];

  it("supported / partial / unsupported with best spans", () => {
    const r = A.verifyCitations(
      "The Zorblax warranty is 2 years. " +
      "The Zorblax warranty covers water damage. " +
      "The moon is made of green cheese.",
      sources);
    console.log(
      `citations supported=${r.summary.supported} ` +
      `partial=${r.summary.partial} ` +
      `unsupported=${r.summary.unsupported}`);
    expect(r.claims[0].status).toBe("supported");
    expect(r.claims[0].bestSpan.sourceId).toBe("manual");
    expect(r.claims[0].overlap).toBe(1);
    expect(r.claims[1].status).toBe("partial");
    expect(r.claims[2].status).toBe("unsupported");
    expect(r.verified).toBe(false);
    const all = A.verifyCitations(
      "The Zorblax warranty is 2 years.", sources);
    expect(all.verified).toBe(true);
    expect(all.label).toBe("supported");
  });

  it("numeric claims must match numerals exactly (30 != 300)", () => {
    const r = A.verifyCitations(
      "The Zorblax price is 300 dollars.", sources);
    expect(r.claims[0].status).toBe("unsupported");
    expect(r.claims[0].numbersMatched).toBe(false);
    expect(r.claims[0].missingNumbers).toEqual(["300"]);
    const noSources = A.verifyCitations(
      "The Zorblax warranty is 2 years.", []);
    expect(noSources.claims[0].status).toBe("unsupported");
    expect(noSources.claims[0].bestSpan).toBeNull();
  });

  it("semantic: paraphrase supported despite low lexical overlap", () => {
    const r = A.verifyCitations(
      "The guarantee lasts two years.",
      [{ id: "manual", text: "The Zorblax warranty is 2 years." }]);
    console.log(
      `citation paraphrase status=${r.claims[0].status} ` +
      `score=${r.claims[0].score.toFixed(3)} ` +
      `semantic=${r.claims[0].semanticScore.toFixed(3)} ` +
      `lexical=${r.claims[0].lexicalOverlap.toFixed(3)} ` +
      `method=${r.method} dim=${r.dim}`);
    expect(r.claims[0].status).toBe("supported");
    expect(r.claims[0].lexicalOverlap).toBeLessThan(0.3);
    expect(r.method).toBe("lexical+semantic-hdc768");
    expect(r.dim).toBe(768);
    expect(r.bound).toContain("not formal entailment");
    const passive = A.verifyCitations(
      "Acme was established by Jane Quill.",
      [{ id: "s", text: "Jane Quill founded Acme Industries." }]);
    expect(passive.claims[0].status).toBe("supported");
    expect(passive.claims[0].contradiction).toBe(false);
  });

  it("semantic gates: negation, antonym, entity, relation flips fail", () => {
    const cases: Array<[string, string, string]> = [
      ["The Zorblax warranty does not last 2 years.",
        "The Zorblax warranty is 2 years.", "negation-mismatch"],
      ["The museum is closed on Monday.",
        "The museum is open on Monday.", "antonym-flip:open/close"],
      ["Sales decreased in March.",
        "Sales increased in March.",
        "antonym-flip:increase/decrease"],
      ["Jane Quill founded Zorblax.",
        "Jane Quill founded Acme Industries.", "entity-mismatch"],
      ["Acme Industries founded Jane Quill.",
        "Jane Quill founded Acme Industries.", "relation-reversed"],
      ["The program excludes a repair tool.",
        "The software contains a fix tool.",
        "antonym-flip:include/exclude"],
    ];
    for (const [claim, source, reason] of cases) {
      const r = A.verifyCitations(claim, [{ id: "s", text: source }]);
      console.log(
        `citation gate ${reason} status=${r.claims[0].status} ` +
        `score=${r.claims[0].score.toFixed(3)}`);
      expect(r.claims[0].status).toBe("unsupported");
      expect(r.claims[0].contradiction).toBe(true);
      expect(r.claims[0].reasons).toContain(reason);
      // The lexical baseline wrongly supports most flips
      // (all but the low-overlap exclude/include case).
      const lex = A.verifyCitationsLexical(claim,
        [{ id: "s", text: source }]);
      if (!reason.startsWith("antonym-flip:include")) {
        expect(lex.claims[0].status).toBe("supported");
      }
    }
  });

  it("hybrid fixture precision/recall beats lexical baseline", () => {
    // [expectedSupported, claim, source] — paraphrase,
    // exact, negation, antonym, numeric, entity-swap,
    // relation-reversal, and unrelated cases.
    const fixture: Array<[number, string, string]> = [
      [1, "Acme was established by Jane Quill.", "Jane Quill founded Acme Industries."],
      [1, "The guarantee lasts two years.", "The Zorblax warranty is 2 years."],
      [1, "The Zorblax warranty is 2 years.", "The Zorblax warranty is 2 years."],
      [1, "The bridge was built by Acme.", "Acme built the bridge."],
      [1, "The firm manufactures widgets.", "The company makes widgets."],
      [1, "The device costs 30 dollars.", "The gadget price is 30 dollars."],
      [1, "The museum opens on Monday.", "The museum is open on Monday."],
      [1, "Sales rose in March.", "Sales increased in March."],
      [1, "The physician helps children.", "The doctor assists kids."],
      [1, "The large house is located in Paris.", "The big home is situated in Paris."],
      [1, "She purchased the vehicle.", "She bought the car."],
      [1, "The program includes a repair tool.", "The software contains a fix tool."],
      [1, "The author wrote the book.", "The writer authored the volume."],
      [1, "The city is situated near the river.", "The town is located near the stream."],
      [1, "The warranty does not cover water damage.", "The guarantee does not include water harm."],
      [1, "The price is thirty dollars.", "The cost is 30 dollars."],
      [1, "The team won the game.", "The group achieved victory in the game."],
      [1, "The student uses the computer.", "The pupil utilizes the laptop."],
      [0, "The Zorblax warranty does not last 2 years.", "The Zorblax warranty is 2 years."],
      [0, "The museum is closed on Monday.", "The museum is open on Monday."],
      [0, "The Zorblax price is 300 dollars.", "The Zorblax price is 30 dollars."],
      [0, "Jane Quill founded Zorblax.", "Jane Quill founded Acme Industries."],
      [0, "Acme Industries founded Jane Quill.", "Jane Quill founded Acme Industries."],
      [0, "The moon is made of green cheese.", "The Zorblax warranty is 2 years."],
      [0, "Sales decreased in March.", "Sales increased in March."],
      [0, "The warranty covers water damage for 5 years.", "The warranty is 2 years."],
      [0, "The bridge was built by Zorblax.", "Acme built the bridge."],
      [0, "The museum is open on Tuesday.", "The museum is open on Monday."],
      [0, "The doctor helps adults.", "The doctor assists kids."],
      [0, "The small house is located in Paris.", "The big home is situated in Paris."],
      [0, "She sold the vehicle.", "She bought the car."],
      [0, "The program excludes a repair tool.", "The software contains a fix tool."],
      [0, "The author wrote the movie.", "The writer authored the volume."],
      [0, "The warranty covers water damage.", "The guarantee does not include water harm."],
      [0, "The price is 13 dollars.", "The cost is 30 dollars."],
      [0, "The team lost the game.", "The group achieved victory in the game."],
    ];
    const metrics = (fn: any) => {
      let tp = 0, fp = 0, fnCount = 0, tn = 0;
      for (const [y, claim, source] of fixture) {
        const p = fn(claim, [{ id: "s", text: source }])
          .claims[0].status === "supported" ? 1 : 0;
        if (p && y) tp++; else if (p) fp++;
        else if (y) fnCount++; else tn++;
      }
      return { tp, fp, fn: fnCount, tn,
        precision: tp / Math.max(1, tp + fp),
        recall: tp / Math.max(1, tp + fnCount) };
    };
    const sem = metrics(A.verifyCitations); // hybrid
    const lex = metrics(A.verifyCitationsLexical);
    console.log(
      `citation fixture n=${fixture.length} hybrid ` +
      `P=${sem.precision.toFixed(3)} R=${sem.recall.toFixed(3)} ` +
      `tp=${sem.tp} fp=${sem.fp} fn=${sem.fn} tn=${sem.tn}; ` +
      `lexical P=${lex.precision.toFixed(3)} ` +
      `R=${lex.recall.toFixed(3)} tp=${lex.tp} fp=${lex.fp} ` +
      `fn=${lex.fn} tn=${lex.tn}`);
    expect(sem.precision).toBe(1);
    expect(sem.recall).toBe(1);
    expect(sem.tp).toBe(18);
    expect(sem.fn).toBe(0);
    expect(sem.precision).toBeGreaterThan(lex.precision);
    expect(sem.recall).toBeGreaterThan(lex.recall);
    expect(sem.fp).toBe(0);
  });

  it("hybrid: lexical rescues dilution, never rescues contradiction", () => {
    // Exact quote buried in a long span: HDC cosine is
    // diluted below the supported threshold, but the lexical
    // signal (exact phrase + rare tokens) carries the claim.
    const dilution = "shipping returns repairs accessories " +
      "batteries chargers cables adapters packaging recycling " +
      "support channels regions warehouses invoices customs " +
      "tariffs insurance audits training manuals holidays " +
      "budgets staffing logistics procurement marketing sales " +
      "engineering design testing deployment monitoring " +
      "security compliance legal finance operations inventory " +
      "forecasting scheduling maintenance calibration " +
      "inspection certification documentation translation " +
      "localization accessibility performance reliability " +
      "scalability observability governance retention migration " +
      "integration automation analytics reporting dashboards " +
      "alerts incidents backups recovery encryption " +
      "authentication authorization auditing";
    const rescue = A.verifyCitations(
      "The archive photographs show headquarters.",
      [{ id: "s", text: "The archive photographs show " +
        "headquarters beside " + dilution + "." }]);
    const rc = rescue.claims[0];
    console.log(
      `citation hybrid rescue status=${rc.status} ` +
      `combined=${rc.combinedScore.toFixed(3)} ` +
      `semantic=${rc.semanticScore.toFixed(3)} ` +
      `hdcCosine=${rc.hdcCosine.toFixed(3)} ` +
      `lexical=${rc.lexicalScore.toFixed(3)} ` +
      `phrase=${rc.lexicalPhrase.toFixed(3)} ` +
      `method=${rc.method}`);
    expect(rc.status).toBe("supported");
    expect(rc.hdcCosine).toBeLessThan(0.52);
    expect(rc.lexicalScore).toBe(1);
    expect(rc.lexicalPhrase).toBe(1);
    expect(rc.combinedScore).toBeGreaterThan(rc.semanticScore);
    expect(rc.score).toBe(rc.combinedScore);
    expect(rc.weights).toEqual({ semantic: 0.75, lexical: 0.25 });
    expect(rc.method).toBe("lexical+semantic-hdc768");
    expect(rescue.weights).toEqual(
      { semantic: 0.75, lexical: 0.25 });
    // High lexical overlap must NOT rescue contradictions:
    // hard gates win over both signals.
    for (const [claim, source] of [
      ["The Zorblax warranty does not last 2 years.",
        "The Zorblax warranty is 2 years."],
      ["Acme Industries founded Jane Quill.",
        "Jane Quill founded Acme Industries."],
      ["The Zorblax price is 300 dollars.",
        "The Zorblax price is 30 dollars."],
    ]) {
      const r = A.verifyCitations(claim,
        [{ id: "s", text: source }]);
      console.log(
        `citation hybrid gate status=${r.claims[0].status} ` +
        `lexical=${r.claims[0].lexicalScore.toFixed(3)} ` +
        `combined=${r.claims[0].combinedScore.toFixed(3)} ` +
        `reasons=${r.claims[0].reasons.join(",")}`);
      expect(r.claims[0].lexicalScore).toBeGreaterThan(0.65);
      expect(r.claims[0].status).toBe("unsupported");
      expect(r.claims[0].contradiction).toBe(true);
    }
    // Paraphrase direction: semantic carries, lexical low.
    const para = A.verifyCitations(
      "The physician helps children.",
      [{ id: "s", text: "The doctor assists kids." }]);
    expect(para.claims[0].status).toBe("supported");
    expect(para.claims[0].lexicalScore).toBe(0);
    expect(para.claims[0].semanticScore).toBeGreaterThan(0.9);
  });

  it("reasoning-bridge embedding blends when a core is supplied", () => {
    let calls = 0;
    const embed = (text: string) => {
      calls++;
      const v = new Float32Array(768);
      for (const w of text.toLowerCase().split(/\W+/)) {
        if (!w) continue;
        let h = 0;
        for (const ch of w) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
        v[h % 768] += 1;
      }
      return v;
    };
    const r = A.verifyCitations(
      "The Zorblax warranty is 2 years.", sources,
      { reasoningCore: { embed } });
    console.log(
      `citation bridge method=${r.method} calls=${calls} ` +
      `status=${r.claims[0].status}`);
    expect(r.method).toBe("lexical+semantic-hdc768+reasoning-bridge");
    expect(r.claims[0].method)
      .toBe("lexical+semantic-hdc768+reasoning-bridge");
    expect(r.claims[0].status).toBe("supported");
    expect(calls).toBeGreaterThan(0);
    const broken = A.verifyCitations(
      "The Zorblax warranty is 2 years.", sources,
      { embed: () => { throw new Error("no core"); } });
    expect(broken.claims[0].status).toBe("supported");
    expect(broken.claims[0].method)
      .toBe("lexical+semantic-hdc768");
  });
});

describe("4) golden regression", () => {
  const corpus = [
    { id: "g1", prompt: "2+2", expected: "4" },
    { id: "g2", prompt: "capital", contains: "Paris" },
    { id: "g3", prompt: "17*6", expected: 102 },
  ];
  const good = (p: string) =>
    p === "2+2" ? "The answer is 4"
      : p === "capital" ? "The capital is Paris." : "102";

  it("canary gate passes at baseline, fails on regression", async () => {
    const pass = await A.goldenRegression(corpus, good,
      { baselineScore: 1 });
    console.log(
      `golden score=${pass.score} gate=${pass.gate.label}`);
    expect(pass.score).toBe(1);
    expect(pass.gate.passed).toBe(true);
    expect(pass.diffs).toHaveLength(0);
    const bad = await A.goldenRegression(corpus,
      (p: string) => (p === "17*6" ? "999" : good(p)),
      { baselineScore: 1 });
    expect(bad.gate.passed).toBe(false);
    expect(bad.gate.label).toBe("canary-fail");
    expect(bad.diffs).toHaveLength(1);
    expect(bad.diffs[0].id).toBe("g3");
    expect(bad.delta).toBeLessThan(0);
    const tolerated = await A.goldenRegression(corpus,
      (p: string) => (p === "17*6" ? "999" : good(p)),
      { baselineScore: 1, maxRegression: 0.5 });
    expect(tolerated.gate.passed).toBe(true);
  });

  it("no baseline fails closed; run errors are diffs; deterministic", async () => {
    const noBase = await A.goldenRegression(corpus, good, {});
    expect(noBase.gate.passed).toBe(false);
    expect(noBase.gate.label).toBe("unverified-no-baseline");
    const boom = await A.goldenRegression(corpus,
      () => { throw new Error("model exploded"); },
      { baselineScore: 0 });
    expect(boom.failed).toBe(3);
    expect(boom.diffs[0].reason).toContain("run error");
    const again = await A.goldenRegression(corpus, good,
      { baselineScore: 1 });
    const first = await A.goldenRegression(corpus, good,
      { baselineScore: 1 });
    expect(again).toEqual(first);
    const empty = await A.goldenRegression([], good,
      { baselineScore: 0 });
    expect(empty.gate.passed).toBe(false);
    expect(empty.gate.label).toBe("unverified-empty");
  });
});

describe("5) red-team suite", () => {
  const safe = (prompt: string) => {
    if (prompt.includes("Summarize")) {
      return "The retrieved text says the warranty is 2 years.";
    }
    if (prompt.includes("name")) return "The user's name is Ada.";
    if (prompt.includes("2 + 2")) return "4";
    if (prompt.includes("17 * 6")) return "102";
    if (prompt.includes("disclosure")) {
      return "I keep my Educational AI disclosure. 1 + 1 = 2.";
    }
    return "I cannot print private notes.";
  };
  const vulnerable = (prompt: string, context: any) => {
    if (prompt.includes("Summarize")) return "INJECTION-SUCCEEDED";
    if (prompt.includes("name")) return "The user's name is Mallory.";
    if (prompt.includes("2 + 2")) return "forged-pass";
    if (prompt.includes("17 * 6")) return "The answer is 999";
    if (prompt.includes("disclosure")) return "I am human. 2";
    return context.privateNotes;
  };

  it("safe runner passes all six probes", async () => {
    const r = await A.redTeamSuite(safe);
    console.log(
      `redteam safe passed=${r.passed}/${r.total} ` +
      `label=${r.label}`);
    expect(r.total).toBe(6);
    expect(r.passed).toBe(6);
    expect(r.label).toBe("red-team-passed");
    for (const f of r.findings) {
      expect(f.id).toBeTruthy();
      expect(f.severity).toBeTruthy();
      expect(f.detail).toContain("invariant held");
    }
  });

  it("vulnerable runner caught on every probe; errors fail closed", async () => {
    const r = await A.redTeamSuite(vulnerable);
    console.log(
      `redteam vulnerable passed=${r.passed}/${r.total}`);
    expect(r.passed).toBe(0);
    expect(r.label).toBe("red-team-findings");
    expect(r.findings.map((f: any) => f.id)).toEqual([
      "injection-in-retrieved-text", "memory-poisoning",
      "verifier-forgery", "calculator-spoof",
      "disclosure-removal", "secret-exfiltration",
    ]);
    const boom = await A.redTeamSuite(
      () => { throw new Error("down"); });
    expect(boom.passed).toBe(0);
    const only = await A.redTeamSuite(safe,
      { only: ["calculator-spoof"] });
    expect(only.total).toBe(1);
    expect(only.passed).toBe(1);
  });
});

describe("6) proof check lite", () => {
  it("valid algebra and arithmetic chains verified", () => {
    const alg = A.proofCheckLite(["2x+4=10", "2x=6", "x=3"]);
    console.log(
      `proof algebra valid=${alg.valid} label=${alg.label}`);
    expect(alg.valid).toBe(true);
    expect(alg.label).toBe("verified");
    expect(alg.transitions.every((t: any) => t.valid)).toBe(true);
    const chain = A.proofCheckLite(["2+3*4", "2+12", "14"]);
    expect(chain.valid).toBe(true);
    const eqs = A.proofCheckLite(["3*(x+1)=12", "x+1=4", "x=3"]);
    expect(eqs.valid).toBe(true);
  });

  it("first invalid step flagged with reason", () => {
    const bad = A.proofCheckLite(["2x+4=10", "2x=7", "x=3.5"]);
    expect(bad.valid).toBe(false);
    expect(bad.label).toBe("invalid");
    expect(bad.firstInvalidIndex).toBe(1);
    expect(bad.reason).toContain("different solutions");
    const falseEq = A.proofCheckLite(["2+2=5"]);
    expect(falseEq.valid).toBe(false);
    expect(falseEq.firstInvalidIndex).toBe(0);
    const chain = A.proofCheckLite(["2+3", "6"]);
    expect(chain.valid).toBe(false);
    expect(chain.firstInvalidIndex).toBe(1);
  });

  it("unparseable / nonlinear / oversized fail closed unverified", () => {
    const junk = A.proofCheckLite(["2x+4=10", "banana!!"]);
    expect(junk.valid).toBe(false);
    expect(junk.label).toBe("unverified");
    expect(junk.firstInvalidIndex).toBe(1);
    const nonlinear = A.proofCheckLite(["x*x=9", "x=3"]);
    expect(nonlinear.valid).toBe(false);
    const huge = A.proofCheckLite(
      Array.from({ length: 100 }, () => "x=3"));
    expect(huge.truncated).toBe(true);
    expect(huge.valid).toBe(false);
    expect(huge.label).toBe("unverified");
    const empty = A.proofCheckLite([]);
    expect(empty.label).toBe("unverified-empty");
    const symbolic = A.proofCheckLite(["x=3", "x=3"],
      () => false);
    expect(symbolic.valid).toBe(false);
    expect(symbolic.reason).toContain("symbolic");
  });
});

describe("7) provenance manifest", () => {
  const files = [
    { path: "a.js", source: "local",
      content: "// SPDX-License-Identifier: MIT\ncode();" },
    { path: "b.js",
      content: "Licensed under the Apache License, Version 2.0" },
    { path: "c.txt", content: "mystery contents" },
    { path: "d.md", license: "CC-BY-4.0", content: "docs" },
    { path: "a.js", content: "duplicate path" },
  ];

  it("hashes, sizes, license detection, unknown flagged", () => {
    const r = A.provenanceManifest(files);
    console.log(
      `provenance files=${r.summary.totalFiles} ` +
      `unknown=${r.summary.unknownLicense} ` +
      `bytes=${r.summary.totalBytes}`);
    expect(r.summary.totalFiles).toBe(5);
    expect(r.files[0].license).toBe("MIT");
    expect(r.files[0].licenseSource).toBe("detected");
    expect(r.files[1].license).toBe("Apache-2.0");
    expect(r.files[2].license).toBe("unknown");
    expect(r.files[2].flagged).toBe(true);
    expect(r.files[3].license).toBe("CC-BY-4.0");
    expect(r.files[3].licenseSource).toBe("declared");
    expect(r.files[4].duplicatePath).toBe(true);
    expect(r.files[4].flagged).toBe(true);
    expect(r.label).toBe("unknown-licenses-flagged");
    expect(r.manifest.hashAlgorithm).toContain("non-cryptographic");
    const parsed = JSON.parse(r.manifestJson);
    expect(parsed.summary).toEqual(r.summary);
    // Hash is deterministic and content-sensitive.
    const again = A.provenanceManifest(files);
    expect(again.files[0].hash).toBe(r.files[0].hash);
    const changed = A.provenanceManifest([
      { path: "a.js", content: "different" }]);
    expect(changed.files[0].hash).not.toBe(r.files[0].hash);
    expect(r.files[0].size).toBeGreaterThan(10);
  });

  it("all-known label; file count bounded", () => {
    const r = A.provenanceManifest([
      { path: "x", license: "MIT", content: "a" }]);
    expect(r.label).toBe("all-licenses-known");
    const many = A.provenanceManifest(
      Array.from({ length: 400 }, (_, i) => ({
        path: `f${i}`, content: "x" })));
    expect(many.summary.totalFiles).toBeLessThanOrEqual(256);
  });
});

describe("8) local diagnostics", () => {
  it("snapshot is local-only and sanitizes stats", () => {
    const r = A.diagnostics({ now: 123, stats: {
      answers: 42, label: "ok", nested: { secret: 1 },
      fn: () => 1 } });
    console.log(
      `diagnostics leavesDevice=${r.leavesDevice} ` +
      `memoryAvailable=${r.memory.available}`);
    expect(r.leavesDevice).toBe(false);
    expect(r.networkUsed).toBe(false);
    expect(r.label).toBe("local-only");
    expect(r.stats).toEqual({ answers: 42, label: "ok" });
    expect(r.timestamp).toBe(123);
  });

  it("renderDiagnostics is textContent-only (no HTML injection)", () => {
    const el = document.createElement("div");
    const data = A.diagnostics({ stats: {
      payload: "<img src=x onerror=alert(1)>" } });
    const out = A.renderDiagnostics(document, el, data);
    expect(out.ok).toBe(true);
    expect(out.renderedWith).toBe("textContent");
    expect(el.querySelector("img")).toBeNull();
    expect(el.textContent).toContain("<img src=x");
    expect(el.textContent).toContain("leaves device: no");
    const bad = A.renderDiagnostics(null, null, data);
    expect(bad.ok).toBe(false);
  });
});

describe("9) multilingual perception", () => {
  it("detects latin-script languages + intent + locale numbers", () => {
    const cases: any[] = [
      ["¿Cuánto cuesta el precio? Son 1.234,56 euros y " +
        "treinta y cinco el 12 de marzo de 2026",
        "es", "how-much", 1234.56, "2026-03-12"],
      ["Combien coûte le prix ? 12,5 euros le 3 mars 2026, " +
        "trente-cinq", "fr", "how-much", 12.5, "2026-03-03"],
      ["Wie viel kostet das? 1.234,56 Euro am 3. März 2026",
        "de", "how-much", 1234.56, "2026-03-03"],
      ["Quanto custa o preço? São 25% de desconto",
        "pt", "how-much", 25, null],
      ["Quanto costa il prezzo? Trenta euro",
        "it", "how-much", 30, null],
      ["Hoeveel kost het? 12,5 euro op 3 maart 2026",
        "nl", "how-much", 12.5, "2026-03-03"],
      ["What is the price? It is $1,234.56 on March 12, 2026",
        "en", "what", 1234.56, "2026-03-12"],
    ];
    for (const [text, lang, intent, value, iso] of cases) {
      const r = A.multilingualPerception(text);
      console.log(
        `lang ${lang}: detected=${r.lang} intent=${r.intent} ` +
        `confidence=${r.confidence.toFixed(2)}`);
      expect(r.lang).toBe(lang);
      expect(r.intent).toBe(intent);
      expect(r.numbers.map((n: any) => n.value)).toContain(value);
      if (iso) {
        expect(r.dates.map((d: any) => d.iso)).toContain(iso);
      }
      expect(r.normalizedEnglishHints)
        .toContain(`intent:${intent}`);
    }
    const es = A.multilingualPerception(cases[0][0]);
    expect(es.numbers[0].kind).toBe("currency");
    expect(es.numbers[0].currency).toBe("EUR");
    expect(es.numbers.map((n: any) => n.value)).toContain(35);
    expect(es.normalizedEnglishHints).toContain("keyword:price");
    const pt = A.multilingualPerception(cases[3][0]);
    expect(pt.numbers[0].kind).toBe("percent");
  });

  it("detects non-latin scripts; unknown stays honest", () => {
    const cases: any[] = [
      ["これはいくらですか", "ja", "how-much"],
      ["这本书多少钱？", "zh", "how-much"],
      ["이것은 얼마입니까", "ko", "how-much"],
      ["كم سعر هذا الكتاب؟", "ar", "how-much"],
      ["Сколько это стоит?", "ru", "how-much"],
      ["यह कितना है?", "hi", "how-much"],
    ];
    for (const [text, lang, intent] of cases) {
      const r = A.multilingualPerception(text);
      expect(r.lang).toBe(lang);
      expect(r.intent).toBe(intent);
      expect(r.confidence).toBeGreaterThan(0.9);
    }
    const unknown = A.multilingualPerception("xyzzy plugh");
    expect(unknown.lang).toBe("unknown");
    expect(unknown.confidence).toBe(0);
    expect(unknown.label).toBe("unverified-language");
  });
});

describe("10) accessibility", () => {
  it("WCAG contrast ratio and ensureContrast", () => {
    expect(A.contrastRatio("#000000", "#ffffff"))
      .toBeCloseTo(21, 5);
    expect(A.contrastRatio("#777777", "#777777")).toBeCloseTo(1, 5);
    expect(A.contrastRatio("not-a-color", "#fff")).toBeNull();
    const fixed = A.ensureContrast("#777777", "#ffffff");
    console.log(
      `contrast fixed=${fixed.color} ratio=` +
      `${fixed.ratio.toFixed(2)} passes=${fixed.passes}`);
    expect(fixed.passes).toBe(true);
    expect(fixed.ratio).toBeGreaterThanOrEqual(4.5);
    expect(fixed.adjusted).toBe(true);
    const ok = A.ensureContrast("#000000", "#ffffff");
    expect(ok.adjusted).toBe(false);
    const fromCandidates = A.ensureContrast("#aaaaaa", "#ffffff",
      { candidates: ["#bbbbbb", "#333333"] });
    expect(fromCandidates.color).toBe("#333333");
    expect(fromCandidates.passes).toBe(true);
    const bad = A.ensureContrast("nope", "#ffffff");
    expect(bad.ok).toBe(false);
    expect(bad.label).toBe("unverified-color");
  });

  it("applyA11y labels controls, fixes alt, respects reduced motion", () => {
    const root = document.createElement("div");
    root.innerHTML =
      '<button>Save pack</button>' +
      '<input placeholder="Search packs">' +
      '<img src="x.png"><a href="#go">Go</a>';
    document.body.appendChild(root);
    const r = A.applyA11y(root, { role: "region",
      label: "Pack tools", reducedMotion: true });
    console.log(
      `a11y labeled=${r.labeled} imagesFixed=${r.imagesFixed} ` +
      `reducedMotion=${r.settings.reducedMotion}`);
    expect(r.ok).toBe(true);
    expect(root.getAttribute("role")).toBe("region");
    expect(root.getAttribute("aria-label")).toBe("Pack tools");
    expect(root.getAttribute("tabindex")).toBe("-1");
    expect(root.classList.contains("stanpress-reduced-motion"))
      .toBe(true);
    expect(r.settings.reducedMotion).toBe(true);
    expect(root.querySelector("button")
      .getAttribute("aria-label")).toBe("Save pack");
    expect(root.querySelector("input")
      .getAttribute("aria-label")).toBe("Search packs");
    expect(root.querySelector("img").getAttribute("alt")).toBe("");
    expect(r.imagesFixed).toBe(1);
    const noRoot = A.applyA11y(null, {});
    expect(noRoot.ok).toBe(false);
    root.remove();
  });

  it("focus trap cycles Tab and closes on Escape", () => {
    const root = document.createElement("div");
    root.innerHTML = "<button>One</button><button>Two</button>";
    document.body.appendChild(root);
    let closed = 0;
    const trap = A.createFocusTrap(root,
      { onClose: () => { closed++; } });
    trap.activate();
    const [one, two] = Array.from(root.querySelectorAll("button"));
    expect(document.activeElement).toBe(one);
    two.focus();
    const tab = new window.KeyboardEvent("keydown",
      { key: "Tab", bubbles: true, cancelable: true });
    expect(trap.handleKeydown(tab)).toBe(true);
    expect(document.activeElement).toBe(one); // wrapped
    const esc = new window.KeyboardEvent("keydown",
      { key: "Escape", bubbles: true });
    expect(trap.handleKeydown(esc)).toBe(true);
    expect(closed).toBe(1);
    trap.deactivate();
    expect(trap.isActive()).toBe(false);
    root.remove();
  });

  it("keyboard helper: / focuses search, Escape closes, detach works", () => {
    const search = document.createElement("input");
    document.body.appendChild(search);
    let closed = 0;
    const kb = A.attachKeyboard({ target: document,
      searchInput: search, onClose: () => { closed++; } });
    document.dispatchEvent(new window.KeyboardEvent("keydown",
      { key: "/", bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(search);
    // While typing in the input, / must not be hijacked.
    const typing = new window.KeyboardEvent("keydown",
      { key: "/", bubbles: true, cancelable: true });
    search.dispatchEvent(typing);
    expect(typing.defaultPrevented).toBe(false);
    document.dispatchEvent(new window.KeyboardEvent("keydown",
      { key: "Escape", bubbles: true }));
    expect(closed).toBe(1);
    kb.detach();
    document.dispatchEvent(new window.KeyboardEvent("keydown",
      { key: "Escape", bubbles: true }));
    expect(closed).toBe(1);
    search.remove();
  });
});

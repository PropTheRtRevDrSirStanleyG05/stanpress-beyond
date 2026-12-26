// @ts-nocheck — indexes into untyped JS module results
import { readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

// Frontier-gap items 5 + 6 (Stanley, 2026-12-25): repo-level
// coding loop + multimodal tiny encoders, one lazy client-side
// module, no server/GGUF/Seed, no safety filters (security guards
// only). Fixture tests only — no benchmark suite in this round
// (benchmark protocol: pre-memory preset OFF, post-memory preset
// 9B, only when Stanley orders benchmarking).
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
// Skills sibling loaded first: the repo loop must reuse its
// CodeVerifier mutations. A second standalone load proves the
// internal fallback when the sibling is absent.
const S = load(["stanpress-ai-skills.js", "stanpress-ai-frontier-code.js"]);
const F = S.StanPressAIFrontierCode;
const FAlone = load(["stanpress-ai-frontier-code.js"])
  .StanPressAIFrontierCode;

// Calculator-grounding stub: records expressions, evaluates only
// arithmetic characters (the module's check expressions).
function makeCalc() {
  const calls: string[] = [];
  const calc = (expr: string) => {
    calls.push(expr);
    if (!/^[\d\s.+\-*/()]+$/.test(expr)) throw new Error("bad expr");
    return Function(`"use strict"; return (${expr});`)();
  };
  return { calc, calls };
}

describe("frontier-code module: asset, disclosures, resident", () => {
  it("lazy asset, disclosures true, no server/GGUF/Seed", () => {
    const bytes = statSync(
      join(assetsDir, "stanpress-ai-frontier-code.js")).size;
    const resident = F.estimateResidentBytes();
    console.log(
      `frontier-code lazy asset bytes=${bytes} ` +
      `residentEstimate=${resident} ` +
      `sandbox=${F.FRONTIER_CODE_ASSET_INFO.sandbox} ` +
      `caps=${JSON.stringify(F.CAPS)}`);
    expect(bytes).toBeLessThan(128 * 1024);
    expect(resident).toBeLessThan(64 * 1024);
    expect(F.FRONTIER_CODE_ASSET_INFO.lazy).toBe(true);
    expect(F.FRONTIER_CODE_ASSET_INFO.clientSide).toBe(true);
    expect(F.FRONTIER_CODE_ASSET_INFO.serverExecution).toBe(false);
    expect(F.FRONTIER_CODE_ASSET_INFO.gguf).toBe(false);
    expect(F.FRONTIER_CODE_ASSET_INFO.seed).toBe(false);
    expect(F.FRONTIER_CODE_ASSET_INFO.safetyFilters).toBe(false);
    expect(F.FRONTIER_CODE_ASSET_INFO.securityGuardsOnly).toBe(true);
    expect(F.FRONTIER_CODE_ASSET_INFO.features).toEqual([
      "repo-level-coding-loop", "multimodal-tiny-encoders"]);
    expect(F.DISCLOSURES.runsLocallyInBrowser).toBe(true);
    expect(F.DISCLOSURES.personalPacksAndChatsNeverHarvested).toBe(true);
    expect(F.privacyDisclosure()).toContain("Educational AI Technology");
    expect(F.privacyDisclosure()).toContain("runs locally in your browser");
    expect(F.privacyDisclosure()).toContain("never harvests");
    // Node has no Worker/canvas: honest labels, real-browser
    // checks named rather than claimed.
    expect(F.RepoCodingLoop.sandboxKind()).toBe("function-fallback");
    expect(F.FRONTIER_CODE_ASSET_INFO.realBrowserChecksNeeded.length)
      .toBeGreaterThanOrEqual(2);
    expect(() => F.imageDataFromCanvas(null))
      .toThrow(/real-browser canvas check needed/);
  });
});

describe("item 5: repo-level coding loop", () => {
  it("3-file repo: bug in one file repaired, diff + trace", async () => {
    const traces: any[] = [];
    const t = performance.now();
    const out = await F.runRepoRepair({
      repo: { files: {
        "src/math.js":
          "function add(a, b) { return a - b; }\n" +
          "module.exports = { add };\n",
        "src/label.js":
          'const { add } = require("./math.js");\n' +
          'function label(a, b) { return "sum=" + add(a, b); }\n' +
          "module.exports = { label };\n",
        "src/index.js":
          'const { label } = require("./label.js");\n' +
          "module.exports = { label };\n",
        "test/math.test.js":
          'const { add } = require("../src/math.js");\n' +
          'const { label } = require("../src/index.js");\n' +
          'test("add", () => { expect(add(2, 3)).toBe(5); ' +
          "assert.strictEqual(add(10, 1), 11); });\n" +
          'test("label", () => { expect(label(2, 3)).toBe("sum=5"); });\n',
      } },
      task: { description: "fix add",
        testFiles: ["test/math.test.js"] },
      onVerifiedTrace: (trace: any) => traces.push(trace),
    });
    console.log(
      `repo repair verified=${out.verified} attempts=${out.attempts} ` +
      `repairsTried=${out.repairsTried} iterations=${out.iterations} ` +
      `repairs=${JSON.stringify(out.repairs)} sandbox=${out.sandbox} ` +
      `mutationSource=${out.mutationSource} ` +
      `latencyMs=${(performance.now() - t).toFixed(1)}`);
    console.log(`repo diff:\n${out.diff}`);
    expect(out.verified).toBe(true);
    expect(out.label).toBe("verified");
    expect(out.sandbox).toBe("function-fallback");
    expect(out.mutationSource).toBe("stanpress-ai-skills");
    expect(out.filesChanged).toEqual(["src/math.js"]);
    expect(out.files["src/math.js"]).toContain("a + b");
    expect(out.proposedPatch).toContain("--- a/src/math.js");
    expect(out.proposedPatch).toContain("-function add(a, b) { return a - b; }");
    expect(out.proposedPatch).toContain("+function add(a, b) { return a + b; }");
    expect(out.results.every((r: any) => r.pass)).toBe(true);
    expect(out.traceEmitted).toBe(true);
    expect(traces.length).toBe(1);
    expect(traces[0].kind).toBe("repo-repair-verified");
    expect(traces[0].diff).toBe(out.diff);
    expect(traces[0].testsPassed).toBe(2);
  });

  it("multi-file two-bug repair across iterations", async () => {
    const out = await F.runRepoRepair({
      files: {
        "src/a.js":
          "function add(a, b) { return a - b; }\n" +
          "module.exports = { add };\n",
        "src/b.js":
          "function isAdult(age) { return age > 18; }\n" +
          "module.exports = { isAdult };\n",
        "test/both.test.js":
          'const { add } = require("../src/a.js");\n' +
          'const { isAdult } = require("../src/b.js");\n' +
          'test("add", () => expect(add(2, 3)).toBe(5));\n' +
          'test("adult", () => { expect(isAdult(18)).toBe(true); ' +
          "expect(isAdult(17)).toBe(false); });\n",
      },
      testFiles: ["test/both.test.js"],
      maxRepairs: 160,
    });
    console.log(
      `multi-file verified=${out.verified} attempts=${out.attempts} ` +
      `iterations=${out.iterations} ` +
      `repairs=${JSON.stringify(out.repairs)} ` +
      `changed=${JSON.stringify(out.filesChanged)}`);
    expect(out.verified).toBe(true);
    expect(out.filesChanged.sort()).toEqual(["src/a.js", "src/b.js"]);
    expect(out.repairs.length).toBe(2);
    expect(out.diff).toContain("a + b");
    expect(out.diff).toContain(">=");
  });

  it("missing-export repair; standalone internal mutations", async () => {
    const repo = {
      files: {
        "src/greet.js":
          'function greet(name) { return "hi " + name; }\n',
        "test/greet.test.js":
          'const { greet } = require("../src/greet.js");\n' +
          'test("greet", () => expect(greet("Stan")).toBe("hi Stan"));\n',
      },
      testFiles: ["test/greet.test.js"],
    };
    const out = await F.runRepoRepair(repo);
    console.log(
      `missing-export verified=${out.verified} ` +
      `repairs=${JSON.stringify(out.repairs)}`);
    expect(out.verified).toBe(true);
    expect(out.repairDetails[0].kind).toBe("missing-export");
    expect(out.diff).toContain("+module.exports.greet = greet;");

    // Without the skills sibling, internal mutation fallback.
    const alone = await FAlone.runRepoRepair({
      files: {
        "src/math.js":
          "function add(a, b) { return a - b; }\n" +
          "module.exports = { add };\n",
        "test/math.test.js":
          'const { add } = require("../src/math.js");\n' +
          'test("add", () => expect(add(2, 3)).toBe(5));\n',
      },
      testFiles: ["test/math.test.js"],
    });
    expect(alone.verified).toBe(true);
    expect(alone.mutationSource).toBe("internal-fallback");
  });

  it("correct ESM-flavored repo verified with no patch", async () => {
    const out = await F.runRepoRepair({
      files: {
        "src/util.js":
          "export function double(n) { return n * 2; }\n",
        "test/util.test.js":
          'import { double } from "../src/util.js";\n' +
          'test("double", () => expect(double(21)).toBe(42));\n',
      },
      testFiles: ["test/util.test.js"],
    });
    expect(out.verified).toBe(true);
    expect(out.repairs).toEqual([]);
    expect(out.proposedPatch).toBe("");
    expect(out.attempts).toBe(1);
  });

  it("unfixable repo: unverified, original files, no patch", async () => {
    const files = {
      "src/f.js": "function f() { return 1; }\nmodule.exports = { f };\n",
      "test/f.test.js":
        'const { f } = require("../src/f.js");\n' +
        'test("f", () => expect(f()).toBe(999));\n',
    };
    const out = await F.runRepoRepair({
      files, testFiles: ["test/f.test.js"], maxRepairs: 6,
    });
    console.log(
      `unfixable verified=${out.verified} attempts=${out.attempts} ` +
      `failing=${JSON.stringify(out.failingOutput)}`);
    expect(out.verified).toBe(false);
    expect(out.label).toBe("unverified");
    expect(out.proposedPatch).toBeNull();
    expect(out.diff).toBe("");
    expect(out.files).toEqual(files);
    expect(out.failingOutput).toContain("FAIL f");
    expect(out.failingOutput).toContain("999");
  });

  it("async timeout contained and labeled", async () => {
    const t = performance.now();
    const out = await F.runRepoRepair({
      files: {
        "src/hang.js":
          "async function hang() { " +
          "await new Promise(() => {}); return 1; }\n" +
          "module.exports = { hang };\n",
        "test/hang.test.js":
          'const { hang } = require("../src/hang.js");\n' +
          'test("hang", async () => ' +
          "expect(await hang()).toBe(1));\n",
      },
      testFiles: ["test/hang.test.js"],
      timeoutMs: 50, maxRepairs: 2,
    });
    const elapsed = performance.now() - t;
    console.log(
      `timeout verified=${out.verified} timedOut=${out.timedOut} ` +
      `error=${out.error} attempts=${out.attempts} ` +
      `elapsedMs=${elapsed.toFixed(1)} sandbox=${out.sandbox}`);
    expect(out.verified).toBe(false);
    expect(out.timedOut).toBe(true);
    expect(out.error).toContain("timeout");
    expect(out.proposedPatch).toBeNull();
    expect(elapsed).toBeLessThan(5000);
  });

  it("network blocked; caps enforced", async () => {
    const net = await F.runRepoRepair({
      files: {
        "src/load.js":
          'async function load() { return fetch("https://example.com"); }\n' +
          "module.exports = { load };\n",
        "test/load.test.js":
          'const { load } = require("../src/load.js");\n' +
          'test("load", async () => expect(await load()).toBe(1));\n',
      },
      testFiles: ["test/load.test.js"], maxRepairs: 2,
    });
    console.log(`network error=${net.error}`);
    expect(net.verified).toBe(false);
    expect(net.error).toContain("network disabled");
    expect(net.files["src/load.js"]).toContain("fetch");

    const noTests = await F.runRepoRepair({
      files: { "src/a.js": "module.exports = {};\n" },
    });
    expect(noTests.verified).toBe(false);
    expect(noTests.error).toContain("no test files");
    expect(noTests.attempts).toBe(0);

    const many: Record<string, string> = {};
    for (let i = 0; i < 40; i++) many[`src/f${i}.js`] = "module.exports={};";
    const capped = await F.runRepoRepair({
      files: many, testFiles: ["test/x.test.js"],
    });
    expect(capped.verified).toBe(false);
    expect(capped.error).toContain("file count cap");
  });
});

describe("item 6a: table encoder", () => {
  it("CSV typed rows, total row, calculator-verified sums", () => {
    const { calc, calls } = makeCalc();
    const out = F.extractTable(
      "item,qty,price\napple,2,$10\npear,3,$20\nTotal,5,$30\n",
      { calc, expectedAverages: { qty: 2.5, price: 15 } });
    console.log(
      `table headers=${JSON.stringify(out.headers)} ` +
      `rows=${JSON.stringify(out.rows)} ` +
      `checks=${out.checks.map((c: any) =>
        `${c.column}:${c.kind}=${c.computed} pass=${c.pass} ` +
        `by=${c.verifiedBy}`).join(", ")} calcCalls=${calls.length}`);
    expect(out.headers).toEqual(["item", "qty", "price"]);
    expect(out.records[0]).toEqual({ item: "apple", qty: 2, price: 10 });
    expect(out.columns[1].type).toBe("number");
    expect(out.columns[1].sum).toBe(5);
    expect(out.columns[2].avg).toBe(15);
    expect(out.totalRowIndex).toBe(2);
    const sumChecks = out.checks.filter((c: any) => c.kind === "sum");
    expect(sumChecks.every((c: any) => c.pass === true)).toBe(true);
    expect(sumChecks[0].source).toBe("total-row");
    expect(out.checks.every((c: any) =>
      c.verifiedBy === "injected-calculator")).toBe(true);
    expect(out.checks.every((c: any) => c.pass === true)).toBe(true);
    expect(calls.length).toBe(out.checks.length);
    expect(out.confidence).toBeGreaterThan(0.9);
  });

  it("TSV, aligned, markdown, and grid inputs", () => {
    const tsv = F.extractTable("name\tscore\nana\t10\nbo\t20\n");
    expect(tsv.provenance.delimiter).toBe("tab");
    expect(tsv.columns[1].sum).toBe(30);

    const aligned = F.extractTable(
      "name   score\nana    10\nbo     20\n");
    expect(aligned.provenance.source).toBe("aligned-text");
    expect(aligned.columns[1].avg).toBe(15);

    const md = F.extractTable(
      "| a | b |\n|---|---|\n| 1 | 2 |\n| 3 | 4 |\n");
    expect(md.provenance.source).toBe("markdown-table");
    expect(md.columns[0].sum).toBe(4);
    expect(md.columns[1].sum).toBe(6);

    const grid = F.extractTable([["x", "y"], ["1", "2"]]);
    expect(grid.rows).toEqual([[1, 2]]);

    // Wrong total is caught, not smoothed over.
    const wrong = F.extractTable("n,v\na,1\nb,2\nTotal,99\n");
    const sumCheck = wrong.checks.find((c: any) => c.kind === "sum");
    expect(sumCheck.pass).toBe(false);
    expect(sumCheck.computed).toBe(3);
    expect(sumCheck.expected).toBe(99);
  });
});

describe("item 6b: chart encoder", () => {
  function barPixels(values: number[], maxValue: number) {
    const width = 200, height = 120, plotTop = 20;
    const plotH = height - plotTop;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < width * height; i++) {
      data[i * 4] = 255; data[i * 4 + 1] = 255;
      data[i * 4 + 2] = 255; data[i * 4 + 3] = 255;
    }
    values.forEach((v, bi) => {
      const barH = Math.round((v / maxValue) * plotH);
      const x0 = 20 + bi * 60;
      for (let y = height - barH; y < height; y++) {
        for (let x = x0; x < x0 + 30; x++) {
          const i = (y * width + x) * 4;
          data[i] = 30; data[i + 1] = 90; data[i + 2] = 200;
        }
      }
    });
    return { width, height, data };
  }

  it("bar-chart pixels: values approx, confidence, calc checks", () => {
    const { calc, calls } = makeCalc();
    const out = F.extractChart(barPixels([25, 50, 100], 100), {
      maxValue: 100, labels: ["a", "b", "c"], calc,
      plotArea: { x0: 0, y0: 20, x1: 200, y1: 120 },
    });
    console.log(
      `chart pixels values=${JSON.stringify(out.values)} ` +
      `confidence=${out.confidence} ` +
      `bars=${out.bars.map((b: any) =>
        `${b.label}:${b.value}@${b.confidence}`).join(", ")}`);
    expect(out.chartType).toBe("bar");
    expect(out.bars.length).toBe(3);
    expect(out.values[0]).toBeCloseTo(25, 0);
    expect(out.values[1]).toBeCloseTo(50, 0);
    expect(out.values[2]).toBeCloseTo(100, 0);
    expect(out.labels).toEqual(["a", "b", "c"]);
    expect(out.scaleKnown).toBe(true);
    expect(out.confidence).toBeGreaterThan(0.8);
    expect(out.checks.every((c: any) => c.pass === true)).toBe(true);
    expect(calls.length).toBe(2);
  });

  it("series input exact; pixel input without scale is normalized", () => {
    const series = F.extractChart(
      { values: [3, 1, 4], labels: ["x", "y", "z"] });
    expect(series.values).toEqual([3, 1, 4]);
    expect(series.maxValue).toBe(4);
    expect(series.confidence).toBeGreaterThan(0.9);

    const normalized = F.extractChart(barPixels([50], 100), {
      plotArea: { x0: 0, y0: 20, x1: 200, y1: 120 },
    });
    expect(normalized.scaleKnown).toBe(false);
    expect(normalized.valueUnit).toBe("normalized");
    expect(normalized.values[0]).toBeCloseTo(0.5, 1);
    expect(normalized.provenance.note).toContain("normalized");
  });
});

describe("item 6c: OCR-lite + document structure", () => {
  it("digits fixture rendered from templates recognized", () => {
    const { calc, calls } = makeCalc();
    const bmp = F.renderBitmapText("0123456789", { scale: 2 });
    const out = F.ocrLite(bmp, { charset: "digits" });
    console.log(
      `ocr digits text=${JSON.stringify(out.text)} ` +
      `confidence=${out.confidence} ` +
      `distances=${out.characters.map((c: any) => c.distance).join(",")}`);
    expect(out.text).toBe("0123456789");
    expect(out.confidence).toBeGreaterThan(0.95);
    expect(out.scope).toContain("not general OCR");

    const mixed = F.ocrLite(F.renderBitmapText("HELLO 42", { scale: 3 }));
    console.log(
      `ocr mixed text=${JSON.stringify(mixed.text)} ` +
      `confidence=${mixed.confidence}`);
    expect(mixed.text).toBe("HELLO 42");

    const numeric = F.ocrLite(F.renderBitmapText("420", { scale: 2 }),
      { charset: "digits", calc });
    expect(numeric.text).toBe("420");
    expect(numeric.checks.length).toBeGreaterThanOrEqual(1);
    expect(numeric.checks.every((c: any) => c.pass === true)).toBe(true);
    expect(calls.length).toBeGreaterThanOrEqual(1);

    // ImageData-like input path (black on white).
    const small = F.renderBitmapText("7", { scale: 2 });
    const data = new Uint8ClampedArray(small.width * small.height * 4);
    small.rows.forEach((row: string, y: number) => {
      row.split("").forEach((ch: string, x: number) => {
        const i = (y * small.width + x) * 4;
        const v = ch === "#" ? 0 : 255;
        data[i] = v; data[i + 1] = v; data[i + 2] = v; data[i + 3] = 255;
      });
    });
    const fromPixels = F.ocrLite(
      { width: small.width, height: small.height, data },
      { charset: "digits" });
    expect(fromPixels.text).toBe("7");
  });

  it("document structure from HTML and markdown", () => {
    const html = F.extractDocumentStructure(
      "<html><head><title>Report</title></head><body>" +
      "<h1>Report</h1><p>Intro paragraph.</p>" +
      "<h2>Items</h2><ul><li>one</li><li>two</li></ul>" +
      "<table><tr><th>n</th><th>v</th></tr>" +
      "<tr><td>a</td><td>1</td></tr>" +
      "<tr><td>b</td><td>2</td></tr></table></body></html>");
    console.log(
      `doc html title=${html.title} ` +
      `headings=${JSON.stringify(html.headings)} ` +
      `lists=${JSON.stringify(html.lists)} ` +
      `tableSum=${html.tables[0].columns[1].sum}`);
    expect(html.title).toBe("Report");
    expect(html.headings).toEqual([
      { level: 1, text: "Report" }, { level: 2, text: "Items" }]);
    expect(html.outline[0].children[0].text).toBe("Items");
    expect(html.lists[0].items).toEqual(["one", "two"]);
    expect(html.tables[0].columns[1].sum).toBe(3);
    expect(html.paragraphs).toContain("Intro paragraph.");

    const md = F.extractDocumentStructure(
      "# Title\n\nIntro text.\n\n- one\n- two\n\n" +
      "| a | b |\n|---|---|\n| 1 | 2 |\n");
    expect(md.headings[0]).toEqual({ level: 1, text: "Title" });
    expect(md.lists[0].items).toEqual(["one", "two"]);
    expect(md.tables[0].rows).toEqual([[1, 2]]);
    expect(md.paragraphs).toContain("Intro text.");
  });
});

describe("item 6d: image features", () => {
  function splitImage(shift: number, invert = false) {
    const width = 32, height = 32;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4;
        let v = x < 16 ? 40 : 210;
        if (invert) v = 255 - v;
        data[i] = Math.min(255, v + shift);
        data[i + 1] = v; data[i + 2] = v; data[i + 3] = 255;
      }
    }
    return { width, height, data };
  }

  it("deterministic features, d=768 bridge, hash closeness", () => {
    const a = F.imageFeatures(splitImage(0));
    const again = F.imageFeatures(splitImage(0));
    const similar = F.imageFeatures(splitImage(4));
    const inverted = F.imageFeatures(splitImage(0, true));
    const norm = Math.sqrt(Array.from(a.bridgeVector as Float32Array)
      .reduce((s: number, v: number) => s + v * v, 0));
    console.log(
      `image hash=${a.perceptualHash} similar=${similar.perceptualHash} ` +
      `distSimilar=${F.hashDistance(a.perceptualHash, similar.perceptualHash)} ` +
      `distInverted=${F.hashDistance(a.perceptualHash, inverted.perceptualHash)} ` +
      `edge=${a.edgeDensity} dominant=${JSON.stringify(a.dominantColors)} ` +
      `bridgeDim=${a.bridgeVector.length} norm=${norm.toFixed(4)}`);
    expect(a.featureVector.length).toBe(64);
    expect(a.bridgeVector.length).toBe(768);
    expect(a.dimension).toBe(768);
    expect(norm).toBeCloseTo(1, 3);
    // Deterministic: identical input, identical vector + hash.
    expect(Array.from(again.bridgeVector)).toEqual(
      Array.from(a.bridgeVector));
    expect(again.perceptualHash).toBe(a.perceptualHash);
    // Similar image: close hash; inverted: far hash.
    expect(F.hashDistance(a.perceptualHash, similar.perceptualHash))
      .toBeLessThanOrEqual(4);
    expect(F.hashDistance(a.perceptualHash, inverted.perceptualHash))
      .toBeGreaterThan(32);
    const histSum = a.luminance.histogram16
      .reduce((s: number, v: number) => s + v, 0);
    expect(histSum).toBeCloseTo(1, 3);
    expect(a.dominantColors.length).toBeGreaterThanOrEqual(2);
    expect(a.dominantColors[0].fraction).toBeCloseTo(0.5, 2);
    expect(a.edgeDensity).toBeGreaterThan(0);
    expect(a.edgeDensity).toBeLessThan(0.1);
    expect(a.confidence).toBe(1);
  });
});

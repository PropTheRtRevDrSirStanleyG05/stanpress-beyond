// @ts-nocheck — indexes into untyped JS module results
import { readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

// Frontier-gap items 2/3/4 (Stanley, 2026-12-25): error-taxonomy
// tooling, knowledge-coverage ingestion, long-document hierarchical
// memory, as ONE lazy client-side module. Fixtures only — no
// benchmark suite runs in this round (protocol: pre-memory preset
// OFF, post-memory preset 9B, only when Stanley orders it).
const assetsDir = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../wordpress/plugins/stanpress-ai/assets",
);
function load(files: string[]): any {
  const sandbox: Record<string, unknown> = {
    console, TextEncoder, TextDecoder, setTimeout, clearTimeout,
    performance, atob, Buffer,
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  for (const f of files) {
    vm.runInContext(readFileSync(join(assetsDir, f), "utf8"), sandbox);
  }
  return sandbox;
}
// Standalone: the lazy module must work without core loaded.
const S = load(["stanpress-ai-frontier-knowledge.js"]);
const FK = S.StanPressAIFrontierKnowledge;

function corruptSealed(text: string): string {
  const outer = JSON.parse(text);
  const body = outer.body as string;
  const mid = Math.floor(body.length / 2);
  const flipped = body[mid] === "a" ? "b" : "a";
  outer.body = body.slice(0, mid) + flipped + body.slice(mid + 1);
  return JSON.stringify(outer);
}

describe("frontier-knowledge module: asset, disclosures, protocol", () => {
  it("lazy asset bounded, disclosures true, no server/GGUF/Seed/network", () => {
    const path = join(assetsDir, "stanpress-ai-frontier-knowledge.js");
    const bytes = statSync(path).size;
    const source = readFileSync(path, "utf8");
    const resident = FK.estimateResidentBytes();
    console.log(
      `frontier-knowledge lazy asset bytes=${bytes} ` +
      `residentEstimate=${resident}`);
    expect(bytes).toBeLessThan(80 * 1024);
    expect(resident).toBeLessThan(64 * 1024);
    expect(FK.ASSET_INFO.lazy).toBe(true);
    expect(FK.ASSET_INFO.clientSide).toBe(true);
    expect(FK.ASSET_INFO.serverExecution).toBe(false);
    expect(FK.ASSET_INFO.gguf).toBe(false);
    expect(FK.ASSET_INFO.seed).toBe(false);
    expect(FK.ASSET_INFO.safetyFilters).toBe(false);
    expect(FK.ASSET_INFO.securityGuardsOnly).toBe(true);
    expect(FK.DISCLOSURES.runsLocallyInBrowser).toBe(true);
    expect(FK.DISCLOSURES.personalPacksAndChatsNeverHarvested).toBe(true);
    expect(FK.privacyDisclosure()).toContain("Educational AI Technology");
    expect(FK.privacyDisclosure()).toContain("runs locally in your browser");
    expect(FK.privacyDisclosure()).toContain("never harvests");
    // No network surface at all in the module source.
    expect(source).not.toContain("fetch(");
    expect(source).not.toContain("XMLHttpRequest");
    expect(source).not.toContain("WebSocket");
    // Benchmark protocol recorded, not run (Stanley, 2026-12-25).
    expect(FK.ASSET_INFO.benchmarkProtocol.runInThisRound).toBe(false);
    expect(FK.ASSET_INFO.benchmarkProtocol.fixturesOnly).toBe(true);
    expect(FK.ASSET_INFO.benchmarkProtocol.preMemoryPreset).toBe("off");
    expect(FK.ASSET_INFO.benchmarkProtocol.postMemoryPreset).toBe("9b");
    expect(FK.ASSET_INFO.benchmarkProtocol.onlyWhenOrderedByOwner)
      .toBe(true);
  });
});

describe("item 2: error taxonomy (fixtures only)", () => {
  it("classifies one fixture per category with rule evidence", () => {
    const expected: Record<string, string> = {
      "fx-parse": "parse", "fx-knowledge": "knowledge",
      "fx-reasoning": "reasoning", "fx-arithmetic": "arithmetic",
      "fx-format": "format", "fx-retrieval": "retrieval",
      "fx-code": "code", "fx-timeout": "timeout",
      "fx-unknown": "unknown", "fx-pass": "none",
    };
    for (const fixture of FK.TAXONOMY_FIXTURES) {
      const result = FK.classifyFailure(fixture);
      console.log(
        `taxonomy ${fixture.id} -> ${result.category} ` +
        `confidence=${result.confidence.toFixed(2)} ` +
        `evidence=${result.evidence.map((e: any) => e.rule).join(",")}`);
      expect(result.category).toBe(expected[fixture.id]);
      expect(result.evidence.length).toBeGreaterThanOrEqual(1);
      expect(result.evidence[0].detail.length).toBeGreaterThan(0);
      expect(result.isFailure).toBe(fixture.id !== "fx-pass");
    }
    // Every declared category is covered by a fixture.
    expect(FK.CATEGORIES).toEqual([
      "parse", "knowledge", "reasoning", "arithmetic", "format",
      "retrieval", "code", "timeout", "unknown",
    ]);
  });

  it("aggregate counts, rates, capped examples", () => {
    const report = FK.aggregateRun(FK.TAXONOMY_FIXTURES,
      { name: "fixtures" });
    console.log(
      `aggregate total=${report.total} passed=${report.passed} ` +
      `failed=${report.failed} passRate=${report.passRate}`);
    expect(report.total).toBe(10);
    expect(report.passed).toBe(1);
    expect(report.failed).toBe(9);
    expect(report.passRate).toBeCloseTo(0.1);
    for (const cat of FK.CATEGORIES) {
      expect(report.categories[cat].count).toBe(1);
      expect(report.categories[cat].rateOfTotal).toBeCloseTo(0.1);
      expect(report.categories[cat].rateOfFailures).toBeCloseTo(1 / 9);
      expect(report.categories[cat].examples.length).toBe(1);
    }
    // Example cap is enforced per category.
    const many = Array.from({ length: 5 }, (_, i) => ({
      id: `arith-${i}`, question: "What is 20% of 150?",
      expected: "30", actual: "35", passed: false,
    }));
    const capped = FK.aggregateRun(many,
      { name: "many", maxExamplesPerCategory: 2 });
    expect(capped.categories.arithmetic.count).toBe(5);
    expect(capped.categories.arithmetic.examples.length).toBe(2);
  });

  it("compareRuns deltas and JSON/markdown export", () => {
    const runA = FK.aggregateRun(FK.TAXONOMY_FIXTURES, { name: "A" });
    const runB = FK.aggregateRun([
      { id: "b1", question: "What is 20% of 150?", expected: "30",
        actual: "35", passed: false },
      { id: "b2", question: "What is 10% of 50?", expected: "5",
        actual: "6", passed: false },
      { id: "b3", question: "Who founded Acme Industries?",
        expected: "Jane Quill", actual: "Hank Scorpio",
        passed: false },
      { id: "b4", question: "What is 2 + 2?", expected: "4",
        actual: "4", passed: true },
      { id: "b5", question: "What is 3 + 3?", expected: "6",
        actual: "6", passed: true },
    ], { name: "B" });
    const cmp = FK.compareRuns(runA, runB);
    console.log(
      `compare passRate ${cmp.passRateA}->${cmp.passRateB} ` +
      `improved=${cmp.improved.join(",")} ` +
      `worsened=${cmp.worsened.join(",")}`);
    expect(cmp.categories.arithmetic.countDelta).toBe(1);
    expect(cmp.categories.parse.countDelta).toBe(-1);
    expect(cmp.worsened).toEqual(["arithmetic"]);
    expect(cmp.improved).toContain("parse");
    expect(cmp.improved).toContain("timeout");
    expect(cmp.unchanged).toContain("knowledge");
    expect(cmp.passRateDelta).toBeCloseTo(0.4 - 0.1);
    expect(cmp.failureDelta).toBe(3 - 9);
    // Raw record arrays are accepted too.
    expect(FK.compareRuns(FK.TAXONOMY_FIXTURES, []).totalB).toBe(0);

    const json = JSON.parse(FK.exportReportJSON(runB));
    expect(json.kind).toBe("taxonomy-run-report");
    expect(json.categories.arithmetic.count).toBe(2);
    const md = FK.exportReportMarkdown(runB, cmp);
    expect(md).toContain("# Error taxonomy report: B");
    expect(md).toContain("| arithmetic | 2 |");
    expect(md).toContain("## Comparison: A -> B");
    expect(md).toContain("Improved:");
    expect(md).toContain("Educational AI Technology");
    expect(md).toContain("never harvests");
  });

  it("persistence round-trip via injected adapter; corrupt fails closed", async () => {
    const backing: Record<string, string> = {};
    const storage = {
      getItem: (k: string) => backing[k] ?? null,
      setItem: (k: string, v: string) => { backing[k] = v; },
      removeItem: (k: string) => { delete backing[k]; },
    };
    const store = new FK.TaxonomyStore({ storage });
    store.addRun("fixtures", FK.TAXONOMY_FIXTURES);
    expect(store.save()).toBe(true);

    const restored = new FK.TaxonomyStore({ storage });
    expect(restored.loadFromStorage()).toBe(true);
    expect(restored.listRuns()).toHaveLength(1);
    expect(restored.getRun("fixtures").failed).toBe(9);
    expect(restored.compare("fixtures", "fixtures").failureDelta).toBe(0);
    expect(restored.compare("fixtures", "missing")).toBeNull();

    // Corrupt body -> CRC mismatch -> load refused, state untouched.
    const sealed = store.serialize();
    expect(restored.load(corruptSealed(sealed))).toBe(false);
    expect(restored.getRun("fixtures").failed).toBe(9);
    // Wrong version and wrong kind also fail closed.
    const wrongVersion = JSON.parse(sealed);
    wrongVersion.version = 99;
    expect(restored.load(JSON.stringify(wrongVersion))).toBe(false);
    expect(restored.load("not json")).toBe(false);
    expect(restored.load("")).toBe(false);

    // Async adapter shape {get,set} (Promise-based).
    const asyncBacking: Record<string, string> = {};
    const asyncStorage = {
      get: async (k: string) => asyncBacking[k] ?? null,
      set: async (k: string, v: string) => { asyncBacking[k] = v; },
      delete: async (k: string) => { delete asyncBacking[k]; },
    };
    const asyncStore = new FK.TaxonomyStore({ storage: asyncStorage });
    asyncStore.addRun("fixtures", FK.TAXONOMY_FIXTURES);
    expect(await asyncStore.saveAsync()).toBe(true);
    const asyncRestored = new FK.TaxonomyStore(
      { storage: asyncStorage });
    expect(await asyncRestored.loadAsync()).toBe(true);
    expect(asyncRestored.getRun("fixtures").passed).toBe(1);
    console.log(
      `taxonomy persistence sealedBytes=${sealed.length} ` +
      `resident=${store.residentBytes()}`);
  });
});

describe("item 3: knowledge coverage ingestion", () => {
  const docsV1 = [
    { name: "guide.md", content:
      "---\ntitle: Guide\nvalidFrom: 2025-01-01\n" +
      "validTo: 2027-01-01\n---\n" +
      "# Alpha\n\nThe Zorblax warranty lasts two years.\n\n" +
      "## Beta\n\nAcme Industries was founded by Jane Quill.\n" },
    { name: "page.html", mime: "text/html", content:
      "<html><head><script>alert('x')</script>" +
      "<style>.a{color:red}</style></head><body>" +
      "<h1>Gamma</h1><p>Delta &amp; epsilon.</p>" +
      "<h2>Zeta</h2><p>Eta theta iota.</p></body></html>" },
    { name: "notes.txt", mime: "text/plain", content:
      "Plain notes about harbor tides and lunar cycles." },
  ];

  it("ingests markdown/HTML/text into provenance chunks", () => {
    const index = new FK.CoverageIndex({});
    const result = index.ingest(docsV1,
      { now: Date.parse("2026-06-01T00:00:00Z") });
    const size = index.sizeReport();
    console.log(
      `coverage docs=${size.documents} chunks=${size.chunks} ` +
      `textBytes=${size.textBytes} indexBytes=${size.indexBytes} ` +
      `avgChunkBytes=${size.avgChunkBytes} ` +
      `duplicates=${result.duplicates}`);
    expect(size.documents).toBe(3);
    expect(size.chunks).toBe(5);
    expect(size.indexBytes).toBeGreaterThan(size.textBytes);
    expect(size.avgChunkBytes).toBe(
      Math.round(size.textBytes / size.chunks));

    const alpha = index.chunks.find(
      (c: any) => c.text.includes("Zorblax warranty"));
    expect(alpha.source).toBe("guide.md");
    expect(alpha.sectionPath).toEqual(["Alpha"]);
    expect(alpha.validFrom).toBe("2025-01-01");
    expect(alpha.validTo).toBe("2027-01-01");
    expect(alpha.ingestedAt).toBe("2026-06-01T00:00:00.000Z");
    expect(alpha.hash).toBe(FK.hashString(alpha.text));
    expect(alpha.truncated).toBe(false);
    // Offsets slice the normalized document text exactly.
    const parsed = FK.parseDocument(docsV1[0]);
    expect(parsed.text.slice(alpha.charStart, alpha.charEnd))
      .toBe(alpha.text);
    const beta = index.chunks.find(
      (c: any) => c.text.includes("Jane Quill"));
    expect(beta.sectionPath).toEqual(["Alpha", "Beta"]);

    // HTML: script/style dropped, entities decoded, headings kept.
    const allText = index.chunks.map((c: any) => c.text).join(" ");
    expect(allText).not.toContain("alert");
    expect(allText).not.toContain("color:red");
    expect(allText).toContain("Delta & epsilon.");
    const zeta = index.chunks.find(
      (c: any) => c.text.includes("Eta theta"));
    expect(zeta.sectionPath).toEqual(["Gamma", "Zeta"]);

    const hits = index.search("Zorblax warranty", 3);
    expect(hits[0].chunk.source).toBe("guide.md");
    expect(hits[0].citation.label).toContain("guide.md > Alpha");
  });

  it("dedups identical chunks by hash, merging provenance", () => {
    const index = new FK.CoverageIndex({});
    const result = index.ingest([
      { name: "one.md", content: "# S\n\nShared identical paragraph." },
      { name: "two.md", content: "# T\n\nShared identical paragraph." },
    ]);
    console.log(
      `dedup chunks=${index.chunks.length} ` +
      `duplicates=${result.duplicates} ` +
      `sources=${index.chunks[0].sources.length}`);
    expect(index.chunks).toHaveLength(1);
    expect(result.duplicates).toBe(1);
    expect(index.chunks[0].sources.map((s: any) => s.source))
      .toEqual(["one.md", "two.md"]);
  });

  it("delta update: added/changed/removed/unchanged + chunk hashes", () => {
    const index = new FK.CoverageIndex({});
    const first = index.ingest([
      { name: "a.md", content: "# A\n\nAlpha content stays." },
      { name: "b.md", content: "# B\n\nBravo original wording." },
      { name: "c.md", content: "# C\n\nCharlie will be removed." },
    ]);
    expect(first.delta.counts.addedDocuments).toBe(3);
    const second = index.ingest([
      { name: "a.md", content: "# A\n\nAlpha content stays." },
      { name: "b.md", content: "# B\n\nBravo revised wording here." },
      { name: "d.md", content: "# D\n\nDelta newly added." },
    ]);
    console.log(`delta=${JSON.stringify(second.delta.counts)}`);
    expect(second.delta.addedDocuments).toEqual(["d.md"]);
    expect(second.delta.changedDocuments).toEqual(["b.md"]);
    expect(second.delta.removedDocuments).toEqual(["c.md"]);
    expect(second.delta.unchangedDocuments).toEqual(["a.md"]);
    expect(second.delta.counts.addedChunks).toBe(2);
    expect(second.delta.counts.removedChunks).toBe(2);
    // Manifest is the delta baseline and carries index accounting.
    const manifest = index.manifest();
    expect(manifest.kind).toBe("coverage-manifest");
    expect(manifest.chunkHashes).toHaveLength(3);
    expect(manifest.index.chunks).toBe(3);
    // diffManifests works standalone against a saved manifest.
    const again = FK.ingestDocuments(
      [{ name: "a.md", content: "# A\n\nAlpha content stays." }],
      { previousManifest: manifest });
    expect(again.delta.removedDocuments.sort())
      .toEqual(["b.md", "d.md"]);
  });

  it("coverage-gap report: covered / weak / zero correctness", () => {
    const index = new FK.CoverageIndex({});
    index.ingest(docsV1);
    const report = index.gapReport([
      "Zorblax warranty",                 // both terms present
      "harbor quantum flux capacitor",    // 1 of 4 terms present
      "photosynthesis chlorophyll",       // no terms present
      { topic: "founder", query: "Jane Quill founded" },
    ]);
    console.log(
      `gaps summary=${JSON.stringify(report.summary)} ` +
      report.topics.map((t: any) =>
        `${t.topic}:${t.status}@${t.score.toFixed(2)}`).join(" "));
    expect(report.topics[0].status).toBe("covered");
    expect(report.topics[0].score).toBe(1);
    expect(report.topics[0].bestChunk.source).toBe("guide.md");
    expect(report.topics[1].status).toBe("weak");
    expect(report.topics[1].matchedTerms).toEqual(["harbor"]);
    expect(report.topics[1].missingTerms).toEqual(
      ["quantum", "flux", "capacitor"]);
    expect(report.topics[2].status).toBe("zero");
    expect(report.topics[2].score).toBe(0);
    expect(report.topics[2].bestChunk).toBeNull();
    expect(report.topics[3].status).toBe("covered");
    expect(report.summary).toEqual(
      { total: 4, covered: 2, weak: 1, zero: 1 });
    expect(report.gaps.map((g: any) => g.status))
      .toEqual(["weak", "zero"]);
  });

  it("stale report: expired, not-yet-valid, max-age", () => {
    const index = new FK.CoverageIndex({});
    index.ingest([
      { name: "old.md", content:
        "---\nvalidTo: 2020-01-01\n---\n# Old\n\nExpired facts here." },
      { name: "future.md", content:
        "---\nvalidFrom: 2030-01-01\n---\n# Future\n\nUpcoming facts." },
      { name: "current.md", content:
        "---\nvalidFrom: 2025-01-01\nvalidTo: 2027-01-01\n---\n" +
        "# Now\n\nCurrent facts here." },
    ], { now: Date.parse("2026-01-01T00:00:00Z") });
    const report = index.staleReport({
      now: Date.parse("2026-06-01T00:00:00Z"),
      maxAgeMs: 30 * 24 * 3600 * 1000,
    });
    console.log(`stale counts=${JSON.stringify(report.counts)}`);
    expect(report.counts.expired).toBe(1);
    expect(report.expired[0].citation.source).toBe("old.md");
    expect(report.counts.notYetValid).toBe(1);
    expect(report.notYetValid[0].citation.source).toBe("future.md");
    // All three were ingested >30 days before the report time.
    expect(report.counts.stale).toBe(3);
    const fresh = index.staleReport({
      now: Date.parse("2026-01-02T00:00:00Z"),
      maxAgeMs: 30 * 24 * 3600 * 1000,
    });
    expect(fresh.counts.stale).toBe(0);
  });

  it("bounded caps: doc truncation flagged, chunk splitting, chunk cap", () => {
    const big = "# Big\n\n" + "word ".repeat(400) +
      "\n\n## Tail\n\nTail section text.";
    const index = new FK.CoverageIndex(
      { maxDocChars: 512, maxChunkChars: 128 });
    const result = index.ingest([{ name: "big.md", content: big }]);
    console.log(
      `caps truncatedDocs=${result.truncatedDocuments} ` +
      `chunks=${index.chunks.length} ` +
      `maxChunkChars=${Math.max(...index.chunks.map(
        (c: any) => c.chars))}`);
    expect(result.truncatedDocuments).toEqual(["big.md"]);
    expect(index.chunks.every((c: any) => c.truncated)).toBe(true);
    expect(index.chunks.every((c: any) => c.chars <= 128)).toBe(true);
    expect(index.chunks.length).toBeGreaterThan(1);

    const capped = new FK.CoverageIndex({ maxChunks: 2 });
    const cappedResult = capped.ingest([
      { name: "x.md", content:
        "# X\n\nFirst unique chunk.\n\n## Y\n\nSecond unique chunk." +
        "\n\n## Z\n\nThird unique chunk." },
    ]);
    expect(capped.chunks).toHaveLength(2);
    expect(cappedResult.droppedChunks).toBe(1);
    expect(capped.sizeReport().droppedChunks).toBe(1);
  });

  it("persistence round-trip; corrupt fails closed", async () => {
    const storage = FK.createMemoryStorage();
    const index = new FK.CoverageIndex({ storage });
    index.ingest(docsV1);
    expect(index.save()).toBe(true);
    const restored = new FK.CoverageIndex({ storage });
    expect(restored.loadFromStorage()).toBe(true);
    expect(restored.chunks).toHaveLength(index.chunks.length);
    expect(restored.search("Jane Quill")[0].chunk.source)
      .toBe("guide.md");
    expect(restored.load(corruptSealed(index.serialize()))).toBe(false);
    expect(restored.chunks).toHaveLength(index.chunks.length);
    // Async path with the same injected adapter.
    expect(await index.saveAsync()).toBe(true);
    const asyncRestored = new FK.CoverageIndex({ storage });
    expect(await asyncRestored.loadAsync()).toBe(true);
    expect(asyncRestored.sizeReport().documents).toBe(3);
    console.log(
      `coverage persistence indexBytes=${index.sizeReport().indexBytes} ` +
      `resident=${index.residentBytes()}`);
  });
});

describe("item 4: long-document hierarchical memory", () => {
  function longDocument(sections: number): string {
    let doc = "# Archive\n\nOverview of the archive contents.\n";
    for (let i = 0; i < sections; i++) {
      doc += `\n## Section ${i}\n\n` +
        `Section ${i} discusses harbor topic ${i} with ordinary ` +
        `details about tides, ledgers, and routine maintenance ` +
        `notes for readers. `;
      if (i === 12) doc += "The Zorblax vault code is 481516. ";
      if (i === sections - 13) {
        doc += "The Zorblax vault keeper is Marta Vane. ";
      }
      doc += "Closing remarks for this section follow here.\n";
      if (i % 25 === 0) {
        doc += `\n### Subsection ${i}.1\n\n` +
          `Nested detail under section ${i} about mooring lines.\n`;
      }
    }
    return doc;
  }

  it("outline tree, summaries, distant-section QA with citations", () => {
    const memory = new FK.HierarchicalMemory(
      { maxSlots: 512, maxBytes: 1024 * 1024 });
    const t = performance.now();
    const ingested = memory.ingestDocument(
      { name: "archive.md", content: longDocument(200) });
    const size = memory.sizeReport();
    console.log(
      `hierarchical sections=${size.sections} slots=${size.slots} ` +
      `bytes=${size.bytes} outlineBytes=${size.outlineBytes} ` +
      `slotBytes=${size.slotBytes} evictions=${size.evictions} ` +
      `ingestMs=${(performance.now() - t).toFixed(1)}`);
    expect(ingested.sections).toBeGreaterThanOrEqual(200);
    expect(size.withinCap).toBe(true);

    const outline = memory.outline("archive.md");
    expect(outline).toHaveLength(1);
    expect(outline[0].title).toBe("Archive");
    expect(outline[0].children.length).toBe(200);
    const withSub = outline[0].children.find(
      (n: any) => n.children.length > 0);
    expect(withSub.children[0].title).toContain("Subsection");
    expect(withSub.children[0].path).toEqual(
      ["Archive", withSub.title, withSub.children[0].title]);
    expect(outline[0].summary.length).toBeGreaterThan(0);
    expect(outline[0].summary.length)
      .toBeLessThanOrEqual(FK.CAPS.maxSummaryChars);

    const assembled = memory.assembleEvidence(
      "Zorblax vault code keeper", { limit: 5 });
    console.log(
      `retrieval hits=${assembled.sections.map((h: any) =>
        `${h.sectionPath.join(">")}@${h.score.toFixed(2)}`)
        .join(" | ")}`);
    expect(assembled.answered).toBe(true);
    const paths = assembled.sections.map(
      (h: any) => h.sectionPath.join(" > "));
    expect(paths).toContain("Archive > Section 12");
    expect(paths).toContain("Archive > Section 187");
    expect(assembled.evidenceText).toContain("481516");
    expect(assembled.evidenceText).toContain("Marta Vane");
    for (const hit of assembled.sections) {
      expect(hit.citation.doc).toBe("archive.md");
      expect(hit.citation.charEnd).toBeGreaterThan(hit.citation.charStart);
      expect(hit.citation.label).toContain("archive.md > Archive");
    }
    // Honest no-evidence answer.
    const none = memory.assembleEvidence("photosynthesis chlorophyll");
    expect(none.answered).toBe(false);
    expect(none.citations).toEqual([]);
  });

  it("eviction keeps slot and byte caps; touched slots survive decay", () => {
    const t0 = Date.parse("2026-01-01T00:00:00Z");
    const memory = new FK.HierarchicalMemory({
      maxSlots: 16, maxBytes: 48 * 1024,
      decayHalfLifeMs: 1000,
    });
    memory.ingestDocument(
      { name: "archive.md", content: longDocument(200) },
      { now: t0 });
    let size = memory.sizeReport();
    console.log(
      `eviction sections=${size.sections} slots=${size.slots}/` +
      `${size.maxSlots} bytes=${size.bytes}/${size.maxBytes} ` +
      `evictions=${size.evictions} pruned=${size.prunedSections} ` +
      `withinCap=${size.withinCap}`);
    expect(size.slots).toBeLessThanOrEqual(16);
    expect(size.bytes).toBeLessThanOrEqual(48 * 1024);
    expect(size.withinCap).toBe(true);
    expect(size.evictions).toBeGreaterThan(100);
    // Outline alone busts this cap, so pruning is reported, not silent.
    expect(size.prunedSections).toBeGreaterThan(0);
    // Outline + summaries survive eviction: retrieval still finds
    // distant sections, flagging evicted slots honestly.
    const hits = memory.retrieve("Zorblax vault code keeper",
      { limit: 5, now: t0 + 500 });
    expect(hits.length).toBeGreaterThanOrEqual(2);
    expect(hits.some((h: any) => h.evidence.includes("481516") ||
      h.summary.includes("481516"))).toBe(true);

    // LRU+importance+decay: a recently touched slot outlives
    // untouched peers when the cap tightens later.
    const small = new FK.HierarchicalMemory({
      maxSlots: 8, maxBytes: 1024 * 1024, decayHalfLifeMs: 1000,
    });
    let doc = "# Doc\n";
    for (let i = 0; i < 8; i++) {
      doc += `\n## Topic ${i}\n\nUnique subject codename${i} ` +
        `with plain descriptive text for the record.\n`;
    }
    small.ingestDocument({ name: "doc.md", content: doc }, { now: t0 });
    expect(small.sizeReport().slots).toBe(8);
    const touched = small.retrieve("subject codename3",
      { limit: 1, now: t0 + 10000 });
    expect(touched[0].sectionPath).toContain("Topic 3");
    small.maxSlots = 2;
    const enforcement = small.enforceCaps(t0 + 10000);
    size = small.sizeReport();
    console.log(
      `decay evicted=${enforcement.evicted.length} ` +
      `slots=${size.slots} evictions=${size.evictions}`);
    expect(size.slots).toBe(2);
    expect(small.slots[touched[0].sectionId]).toBeTruthy();
    expect(small.applyDecay(t0 + 20000).withinCap).toBe(true);
  });

  it("persistence adapters round-trip; corrupt fails closed", async () => {
    const storage = FK.createMemoryStorage();
    const memory = new FK.HierarchicalMemory(
      { storage, maxSlots: 64, maxBytes: 256 * 1024 });
    memory.ingestDocument(
      { name: "archive.md", content: longDocument(40) });
    expect(memory.save()).toBe(true);
    const restored = new FK.HierarchicalMemory(
      { storage, maxSlots: 64, maxBytes: 256 * 1024 });
    expect(restored.loadFromStorage()).toBe(true);
    expect(restored.sizeReport().sections)
      .toBe(memory.sizeReport().sections);
    const hits = restored.retrieve("Zorblax vault code", { limit: 3 });
    expect(hits[0].evidence).toContain("481516");

    expect(restored.load(corruptSealed(memory.serialize()))).toBe(false);
    expect(restored.sizeReport().sections)
      .toBe(memory.sizeReport().sections);
    const wrongKind = JSON.parse(memory.serialize());
    wrongKind.kind = "coverage";
    expect(restored.load(JSON.stringify(wrongKind))).toBe(false);

    // Async injected adapter + no-adapter fallback (IndexedDB is
    // absent under Node, so localStorage/memory fallback applies).
    expect(await memory.saveAsync()).toBe(true);
    const asyncRestored = new FK.HierarchicalMemory(
      { storage, maxSlots: 64, maxBytes: 256 * 1024 });
    expect(await asyncRestored.loadAsync()).toBe(true);
    const fallback = new FK.HierarchicalMemory({});
    fallback.ingestDocument(
      { name: "tiny.md", content: "# Tiny\n\nSmall body text." });
    expect(await fallback.saveAsync()).toBe(true);
    expect(await fallback.loadAsync()).toBe(true);
    console.log(
      `memory persistence sealedBytes=${memory.serialize().length} ` +
      `resident=${memory.residentBytes()}`);
  });

  it("factory bundles taxonomy, coverage, and memory", () => {
    const bundle = FK.createFrontierKnowledge({});
    bundle.coverage.ingest([
      { name: "a.md", content: "# A\n\nAlpha Zorblax content." },
    ]);
    bundle.memory.ingestDocument(
      { name: "a.md", content: "# A\n\nAlpha Zorblax content." });
    bundle.taxonomy.addRun("fixtures", FK.TAXONOMY_FIXTURES);
    expect(bundle.coverage.sizeReport().chunks).toBe(1);
    expect(bundle.memory.retrieve("Zorblax")[0].doc).toBe("a.md");
    expect(bundle.taxonomy.getRun("fixtures").failed).toBe(9);
    expect(bundle.classifyFailure(FK.TAXONOMY_FIXTURES[0]).category)
      .toBe("parse");
  });
});

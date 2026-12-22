import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

// Parity vectors for the unledgered-files pass (2026-12-19):
// agent_memory, alternatives, cascade, community_knowledge,
// corpus_semantics, lit_tech, lowram_coding, moslora, procedural_qa
// (+structured), self_improve, session_state, pseudo_ai_coding_extra,
// pseudo_ai_coding_tasks, pseudo_ai_generation_learning.
// Vectors extracted from the Synthexis Rust #[test]s; exact for
// discrete values, tolerance for float (Rust f32 vs JS f64).
const assets = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../wordpress/plugins/stanpress-ai/assets",
);
const sandbox: Record<string, unknown> = {
  console, TextEncoder, TextDecoder, setTimeout, performance,
};
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(
  readFileSync(join(assets, "stanpress-ai-extra.js"), "utf8"), sandbox);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const X = sandbox.StanPressAIExtra as any;

describe("extra: registration + utils", () => {
  it("registers StanPressAIExtra with answer dispatcher", () => {
    expect(typeof X.answer).toBe("function");
    expect(X.answer("hello")).toMatchObject({
      answered: true, mechanism: "cascade-rules", text: "Hello!",
    });
    expect(X.answer("zxqv unanswerable nonsense")).toBeNull();
  });
  it("crc32 + sha256 known vectors", () => {
    expect(X.crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
    expect(X.crc32(new Uint8Array(0))).toBe(0);
    expect(X.sha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(X.sha256Hex("")).toBe(
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  });
});

describe("extra: alternatives.rs benches", () => {
  it("hyperdimensional demo shape (Rust constants)", () => {
    const r = X.runHyperdimensionalDemo();
    expect(r.dimensionsBits).toBe(10000);
    expect(r.vectorBytes).toBe(1250);
    expect(r.classPrototypeBytes).toBe(2500);
    expect(r.trainingExamples).toBe(12);
    expect(r.testExamples).toBe(4);
    expect(r.accuracyPercent).toBeGreaterThanOrEqual(0);
    expect(r.accuracyPercent).toBeLessThanOrEqual(100);
  });
  it("lookup table exhaustive, zero mismatches", () => {
    const r = X.runLookupTableDemo();
    expect(r.domainStates).toBe(256);
    expect(r.tableBytes).toBe(256);
    expect(r.exhaustiveMismatches).toBe(0);
    expect(r.queryCount).toBe(100000);
  });
  it("spiking dense/event traces match", () => {
    const r = X.runSpikingDemo();
    expect(r.ticks).toBe(200);
    expect(r.tracesMatch).toBe(true);
    expect(r.eventDrivenUpdates).toBeLessThan(r.denseSynapseSlots);
    expect(r.logicalStateBytes).toBe(66);
  });
});

describe("extra: lit_tech ACT + FiLM", () => {
  it("actWeights halts with remainder weight", () => {
    const r = X.actWeights([0.2, 0.3, 0.6], 0.01);
    expect(r.loopsUsed).toBe(3);
    expect(r.weights[0]).toBeCloseTo(0.2, 6);
    expect(r.weights[1]).toBeCloseTo(0.3, 6);
    expect(r.weights[2]).toBeCloseTo(0.5, 6);
    expect(r.ponderCost).toBeCloseTo(3.5, 6);
  });
  it("actWeights early halt", () => {
    const r = X.actWeights([0.995, 0.5], 0.01);
    expect(r.loopsUsed).toBe(1);
    expect(r.weights).toEqual([1]);
  });
  it("filmCondition y=(1+gamma)x+beta", () => {
    const y = X.filmCondition([1, 2], [0.5], [0.4, 0.2], [0.1, 0.3]);
    expect(y[0]).toBeCloseTo(1.25, 6);
    expect(y[1]).toBeCloseTo(2.35, 6);
  });
});

describe("extra: moslora.rs", () => {
  it("zero output projection preserves residual identity", () => {
    const a = new X.MosLoraAdapter(9, 4, 4, { rank: 2, alpha: 4 });
    const { delta, cache } = a.forward([0.2, -0.7, 0.4, 0.9]);
    expect(cache.inputProjection.length).toBe(2);
    expect(Array.from(delta)).toEqual([0, 0, 0, 0]);
    expect(Array.from(a.outputFactors as Iterable<number>).every((v: number) => v === 0)).toBe(true);
  });
  it("deterministic Kaiming init + shapes (Rust vector)", () => {
    const cfg = { rank: 3, alpha: 6 };
    const first = new X.MosLoraAdapter(12, 5, 4, cfg);
    const second = new X.MosLoraAdapter(12, 5, 4, cfg);
    expect(Array.from(first.inputFactors)).toEqual(Array.from(second.inputFactors));
    expect(Array.from(first.mixer)).toEqual(Array.from(second.mixer));
    expect(first.inputFactors.length).toBe(15);
    expect(first.mixer.length).toBe(9);
    expect(first.outputFactors.length).toBe(12);
    expect(first.parameterCount()).toBe(36);
    expect(first.config()).toEqual(cfg);
    const inBound = 1 / Math.sqrt(5), mixBound = 1 / Math.sqrt(3);
    expect(Array.from(first.inputFactors)
      .every((v: any) => Math.abs(v) <= inBound)).toBe(true);
    expect(Array.from(first.mixer)
      .every((v: any) => Math.abs(v) <= mixBound)).toBe(true);
  });
  it("analytic gradients match centered finite differences", () => {
    const a = new X.MosLoraAdapter(0x5eed, 3, 2, { rank: 2, alpha: 4 });
    a.outputFactors.set([0.2, -0.4, 0.5, 0.3]);
    const input = [0.4, -0.3, 0.8], upstream = [0.6, -0.2];
    const objective = () => {
      const { delta } = a.forward(input);
      return delta[0]! * upstream[0]! + delta[1]! * upstream[1]!;
    };
    const { cache } = a.forward(input);
    const grads = a.backward(input, cache, upstream);
    const eps = 1e-3;
    const fields = ["inputFactors", "mixer", "outputFactors"] as const;
    for (const field of fields) {
      for (let i = 0; i < a[field].length; i++) {
        const orig = a[field][i];
        a[field][i] = orig + eps;
        const plus = objective();
        a[field][i] = orig - eps;
        const minus = objective();
        a[field][i] = orig;
        expect(Math.abs((plus - minus) / (2 * eps) - grads[field][i]))
          .toBeLessThan(3e-4);
      }
    }
  });
});

describe("extra: corpus_semantics.rs", () => {
  it("index round-trips and expands a context neighbor", () => {
    const builder = new X.SemanticIndexBuilder();
    for (const sentence of [
      "the cat journeys through shared garden paths",
      "the feline rests through shared garden paths",
    ]) {
      const preceding: Array<[string, number]> = [];
      for (const token of sentence.split(/\s+/)) {
        builder.observe(token, preceding);
        preceding.push([token, 0]);
        while (preceding.length > 4) preceding.shift();
      }
    }
    const lexicon = X.SemanticLexicon.load(
      builder.writeToString(), builder.vocabularySize());
    expect(lexicon.expandNgrams(["feline journeys"])).toContain("cat journeys");
  });
  it("loader rejects unordered/malformed vectors", () => {
    expect(() => X.SemanticLexicon.load("zeta\t0\nalpha\t0\n", 2)).toThrow();
    expect(() => X.SemanticLexicon.load("alpha\t1,2\n", 1)).toThrow();
  });
});

describe("extra: procedural_qa.rs", () => {
  const multiHopQuestion =
    "Which city is the project led by Emil ultimately associated with?";
  const multiHopInput = (facts: string) => `${facts}\nQuestion: ${multiHopQuestion}`;

  it("fact lookup (Mina lavender)", () => {
    expect(X.proceduralAnswer(
      "Mina's favorite flower is lavender.\n" +
      "Question: What is Mina's favorite flower?")).toBe("lavender");
  });
  it("multi-hop chain", () => {
    const input = [
      "Emil leads the abacus project.",
      "The abacus project reports to Tobias.",
      "Tobias's office is in Fukuoka.",
      "Question: Which city is the project led by Emil ultimately associated with?",
    ].join("\n");
    expect(X.proceduralAnswer(input)).toBe(
      'Fukuoka [DeepQA score=2; support_paths=1; consistency=consistent; proof=#1 "Emil leads the abacus project." -> #2 "The abacus project reports to Tobias." -> #3 "Tobias\'s office is in Fukuoka."]',
    );
  });
  it("deduplicates duplicate premises and scores independent proof paths", () => {
    const duplicate = multiHopInput([
      "Emil leads the abacus project.",
      "Emil leads the abacus project.",
      "The abacus project reports to Tobias.",
      "The abacus project reports to Tobias.",
      "Tobias's office is in Fukuoka.",
      "Tobias's office is in Fukuoka.",
    ].join("\n"));
    const duplicateAnswer = X.proceduralAnswer(duplicate) as string;
    expect(duplicateAnswer).toContain("DeepQA score=2; support_paths=1");
    expect(duplicateAnswer).toContain("consistency=consistent");

    const supported = multiHopInput([
      "Emil leads the abacus project.",
      "Emil leads the compass project.",
      "Emil leads the catalyst project.",
      "The abacus project reports to Tobias.",
      "The compass project reports to Mina.",
      "The catalyst project reports to Ada.",
      "Tobias's office is in Fukuoka.",
      "Mina's office is in Fukuoka.",
      "Ada's office is in Kyoto.",
    ].join("\n"));
    const supportedAnswer = X.proceduralAnswer(supported) as string;
    expect(supportedAnswer).toMatch(/^Fukuoka \[DeepQA score=3; support_paths=2; consistency=contested;/);
    expect(supportedAnswer).toContain("Emil leads the compass project.");
  });
  it("abstains on conflicting and tied candidates", () => {
    const conflicting = multiHopInput([
      "Emil leads the abacus project.",
      "The abacus project reports to Tobias.",
      "Tobias's office is in Fukuoka.",
      "Tobias's office is in Kyoto.",
    ].join("\n"));
    expect(X.proceduralAnswer(conflicting)).toBeNull();

    const tied = multiHopInput([
      "Emil leads the abacus project.",
      "Emil leads the compass project.",
      "The abacus project reports to Tobias.",
      "The compass project reports to Mina.",
      "Tobias's office is in Fukuoka.",
      "Mina's office is in Kyoto.",
    ].join("\n"));
    expect(X.proceduralAnswer(tied)).toBeNull();
  });
  it("abstains on unsupported forms and candidate, depth, or solver-call limits", () => {
    expect(X.proceduralAnswer(
      "Question: Which city is the project led by Emil ultimately connected with?",
    )).toBeNull();

    const twoProofs = multiHopInput([
      "Emil leads the abacus project.",
      "Emil leads the compass project.",
      "The abacus project reports to Tobias.",
      "The compass project reports to Mina.",
      "Tobias's office is in Fukuoka.",
      "Mina's office is in Fukuoka.",
    ].join("\n"));
    expect(X.proceduralAnswer(twoProofs)).toContain("support_paths=2");
    expect(X.proceduralAnswer(twoProofs, { maxCandidates: 1 })).toBeNull();

    const fullChain = multiHopInput([
      "Emil leads the abacus project.",
      "The abacus project reports to Tobias.",
      "Tobias's office is in Fukuoka.",
    ].join("\n"));
    expect(X.proceduralAnswer(fullChain)).toContain("Fukuoka");
    expect(X.proceduralAnswer(fullChain, { maxDepth: 2 })).toBeNull();
    expect(X.proceduralAnswer(fullChain, { maxSubquestions: 1 })).toBeNull();
  });
  it("contradiction + temporal + insufficient evidence", () => {
    expect(X.proceduralAnswer([
      "Record A, dated 2026-01-01: Mina's favorite flower is lavender.",
      "Record B, dated 2026-01-01: Mina's favorite flower is rose.",
      "Question: Do the records agree about Mina's favorite flower on 2026-01-01?",
    ].join("\n"))).toBe("conflict");
    expect(X.proceduralAnswer([
      "On 2025-01-01, Mina's favorite flower changed to lavender.",
      "On 2026-01-01, Mina's favorite flower changed to mint.",
      "Question: What was Mina's favorite flower as of 2026-06-01?",
    ].join("\n"))).toBe("mint");
    expect(X.proceduralAnswer(
      "INSUFFICIENT_EVIDENCE\nQuestion: What is Mina's favorite flower?"))
      .toBe("INSUFFICIENT_EVIDENCE");
  });
  it("compute + tool call + code patches", () => {
    expect(X.proceduralAnswer("Compute: (17+25)*3")).toBe("126");
    expect(X.proceduralAnswer([
      "You have one tool:",
      "- grep_workspace(query: string, path: string)",
      "Request: Search for 'suLoRA' in src/rosa.rs",
    ].join("\n"))).toBe(
      '{"tool":"grep_workspace","args":{"query":"suLoRA","path":"src/rosa.rs"}}');
    const patch = [
      "Fix the bug in this Rust function. Reply with exactly one replacement line for line 2.",
      "```rust",
      "1: fn f(x: i32) -> i32 {",
      "2:     x - 7",
      "3: }",
      "```",
      "Failing test:",
      "```rust",
      "assert_eq!(f(1), 8);",
      "```",
    ].join("\n");
    expect(X.proceduralAnswer(patch)).toBe("    x + 7");
    const startsWith = [
      "Fix the bug in this Rust function. Reply with exactly one replacement line for line 2.",
      "```rust",
      "1: fn f(s: &str) -> bool {",
      "2:     s.starts_with('q')",
      "3: }",
      "```",
      "Failing test:",
      "```rust",
      'assert!(f("pear"));',
      "```",
    ].join("\n");
    expect(X.proceduralAnswer(startsWith)).toBe("    s.starts_with('p')");
  });
});

describe("extra: procedural_qa/structured.rs holdout", () => {
  const prompt = (family: string, type: string, instructions: string,
    criteria: string, state: string, labels: string) =>
    `Task family: ${family}\nTask type: ${type}\nInstructions: ${instructions}\n` +
    `Criteria:\n${criteria}\nState: ${state}\nAllowed labels: ${labels}\n` +
    "Respond with exactly one allowed label.";
  const policy = "- false: A required condition is missing or a prohibition applies.\n" +
    "- true: All conditions are established and the action is allowed.";
  const intent = "- cancel: End an existing subscription\n" +
    "- change_address: Modify a delivery address\n" +
    "- other: None of these actions is requested\n" +
    "- refund: Return money already charged\n- status: Learn delivery progress";
  const ordinal = "- 0: No function impaired; cosmetic only\n" +
    "- 1: One person or a nonessential function impaired, with a workaround\n" +
    "- 2: Many users blocked from a core function, no data loss\n" +
    "- 3: Confirmed irreversible data loss or physical harm";
  const extraction = "- courier: Courier delivery\n- pickup: Customer pickup\n" +
    "- post: Postal service\n- unknown: No final confirmed method";
  const adequacy = "- false: Wrong, incomplete, unsupported or violates a constraint\n" +
    "- true: Correct, complete, and follows all explicit constraints";
  const routing = "- coding: Self-contained code writing or explanation without repository operations\n" +
    "- coding_agent: Inspect/edit repository files or run tests\n" +
    "- document: Answer from a supplied document\n" +
    "- general: None of the specialist categories\n" +
    "- math: Self-contained calculation or proof\n" +
    "- tools: Carry out an external service action";
  it("12 fresh cases across six families (Rust holdout)", () => {
    const cases: Array<[string, string]> = [
      [prompt("policy", "noul", "Under this rule, is entry permitted?", policy,
        "Guests with a scheduled appointment may enter without a host. The visitor has an appointment and no host is present.", "no, yes"), "yes"],
      [prompt("policy", "noul", "Under this rule, is export permitted?", policy,
        "A signed authorization is mandatory before export. The request is ready, but the authorization has not been signed.", "no, yes"), "no"],
      [prompt("intent", "choice", "Select the action actually requested.", intent,
        "Please update my delivery address; do not cancel the order.",
        "cancel, refund, status, change_address, other"), "change_address"],
      [prompt("intent", "choice", "Select the action actually requested.", intent,
        "I cancelled last week. Please tell me where the parcel is now.",
        "cancel, refund, status, change_address, other"), "status"],
      [prompt("ordinal", "score", "Use the highest fully supported tier.", ordinal,
        "One support agent cannot print invoices but can export them as PDFs.",
        "0, 1, 2, 3"), "1"],
      [prompt("ordinal", "score", "Use the highest fully supported tier.", ordinal,
        "Login is down for every subscriber, while all stored records remain intact.",
        "0, 1, 2, 3"), "2"],
      [prompt("extraction", "choice", "Return the final confirmed shipping method.", extraction,
        "Postal delivery was booked. Later someone asked whether a courier was possible, but the booking stayed unchanged.",
        "courier, pickup, post, unknown"), "post"],
      [prompt("extraction", "choice", "Return the final confirmed shipping method.", extraction,
        "A courier might be arranged if the customer approves; no shipping method has been chosen.",
        "courier, pickup, post, unknown"), "unknown"],
      [prompt("adequacy", "noul", "Does the response satisfy the request and reference?", adequacy,
        "Request: Return both directions from the reference. Reference: north and south. Response: north",
        "no, yes"), "no"],
      [prompt("adequacy", "noul", "Does the response satisfy the request and reference?", adequacy,
        "Task: Return the product of 6 and 7. Answer:42", "no, yes"), "yes"],
      [prompt("routing", "choice", "Choose the specialist needed.", routing,
        "Write a JavaScript function to reverse a queue; do not modify any repository files.",
        "math, coding, coding_agent, document, tools, general"), "coding"],
      [prompt("routing", "choice", "Choose the specialist needed.", routing,
        "Open the attached lease and extract its signature date.",
        "math, coding, coding_agent, document, tools, general"), "document"],
    ];
    for (const [p, expected] of cases) expect(X.proceduralAnswer(p)).toBe(expected);
  });
  it("rejects unlisted labels and unrecognized envelopes", () => {
    const restricted = prompt("intent", "choice", "Select the requested action.",
      "- refund: Return money already charged\n- other: None of these actions is requested",
      "Please refund my duplicate charge.", "other");
    expect(X.proceduralAnswer(restricted)).toBeNull();
    expect(X.proceduralAnswer("Task family: intent\nState: anything")).toBeNull();
  });
});

describe("extra: coding templates", () => {
  it("gcd + vowels across languages, sql declines", () => {
    for (const lang of X.CODING_LANGUAGES) {
      expect(X.developmentTask(
        "Write a function to compute the greatest common divisor", lang))
        .toBeTruthy();
      expect(X.developmentTask("Write a function to count vowels", lang))
        .toBeTruthy();
      expect(X.developmentTask("Write a two-fer function", lang)).toBeTruthy();
    }
    expect(X.developmentTask(
      "Write a function to compute the greatest common divisor", "sql")).toBeNull();
    expect(X.developmentTask(
      "Write a function to compute the greatest common divisor", "python"))
      .toContain("def gcd");
    expect(X.developmentTask("Write a two-fer function", "swift"))
      .toContain('?? \\"you\\"'); // Rust template verbatim
  });
  it("rust/gdscript/gdevelop/html tasks", () => {
    expect(X.developmentTask("Fix the missing declaration keyword so variable x has the value 5", "rust"))
      .toBe("let x = 5;");
    expect(X.developmentTask("Implement fill_vec that appends 88", "rust"))
      .toContain("fill_vec");
    expect(X.developmentTask("Build an etch-a-sketch with a 16x16 grid", null))
      .toContain("<html");
    expect(X.developmentTask("Build a landing page web page", null))
      .toContain("<html");
    expect(X.developmentTask("Add a double jump", "gdevelop")).toBeTruthy();
  });
});

describe("extra: pseudo_ai_generation_learning.rs", () => {
  it("verifier bar, recall, conflict, bounds, snapshot", () => {
    const mem = new X.GenerationMemory();
    expect(mem.learn("What is the capital of France?", "Paris", "gguf", 0.79))
      .toBe(false);
    expect(mem.learn("What is the capital of France?", "Paris", "gguf", 1.0))
      .toBe(true);
    expect(mem.answer("what is the capital of france")?.text).toBe("Paris");
    expect(mem.learn("What is the capital of France?", "Lyon", "gguf", 1.0))
      .toBe(false);
    const bounded = new X.GenerationMemory();
    for (let i = 0; i < 600; i++)
      bounded.learn(`question ${i}?`, `answer ${i}`, "other", 0.95);
    expect(bounded.len()).toBe(512);
    expect(bounded.answer("question 0?")).toBeNull();
    const restored = X.GenerationMemory.deserialize(mem.serialize());
    expect(restored.answer("What is the capital of France?")?.verifierScore)
      .toBeCloseTo(1.0, 6);
    expect(mem.residentBytes()).toBeGreaterThan(0);
    expect(mem.verifiedRecords()).toHaveLength(1);
  });
});

describe("extra: agent_memory.rs", () => {
  const facts: Array<[string, string]> = [
    ["favorite color", "teal"], ["home city", "tacoma"],
    ["preferred editor", "vscode"], ["main model", "rwkv"],
    ["gpu", "rtx3070"], ["project name", "synthexis"],
  ];
  it("recall_ranked top-1 for sample facts", () => {
    const mem = new X.AgentMemory("orion", "synthexis");
    for (const [k, v] of facts) mem.remember(k, v);
    for (const [k, v] of facts.slice(0, 4))
      expect(mem.recallRanked(k)[0].value).toBe(v);
    expect(mem.kilobytes()).toBeGreaterThan(1);
    expect(mem.kilobytes()).toBeLessThan(64);
  });
  it("KEIMMEM1 byte round-trip exact + recall preserved", () => {
    const mem = new X.AgentMemory("orion", "synthexis");
    for (const [k, v] of facts) mem.remember(k, v);
    const bytes = mem.toBytes();
    const loaded = X.AgentMemory.fromBytes(bytes);
    expect(Buffer.from(loaded.toBytes()).equals(Buffer.from(bytes))).toBe(true);
    expect(loaded.recallRanked("favorite color")[0].value).toBe("teal");
    const corrupt = Uint8Array.from(bytes);
    corrupt[corrupt.length - 10]! ^= 0xff;
    expect(() => X.AgentMemory.fromBytes(corrupt)).toThrow(/checksum/);
    expect(() => X.AgentMemory.fromBytes(bytes.subarray(0, 20))).toThrow();
  });
  it("unknown key abstains or scores lower; redundant write cheaper", () => {
    const mem = new X.AgentMemory("orion", "synthexis");
    for (const [k, v] of facts) mem.remember(k, v);
    const known = mem.recallRanked("favorite color")[0];
    const unknown = mem.recallRanked("quantum flux capacitor")[0];
    expect(mem.recall("quantum flux capacitor") === null ||
      unknown.score < known.score).toBe(true);
    const first = new X.AgentMemory("a", "p").remember("k", "v");
    const mem2 = new X.AgentMemory("a", "p");
    mem2.remember("k", "v");
    expect(mem2.remember("k", "v")).toBeLessThanOrEqual(first);
  });
  it("store key is collision-resistant + slugged", () => {
    expect(X.agentMemoryStoreKey("orion", "synthexis"))
      .toMatch(/^orion--synthexis--[0-9a-f]{16}\.keimmem$/);
    expect(X.agentMemoryStoreKey("a/b", "c")).not.toBe(
      X.agentMemoryStoreKey("a_b", "c"));
  });
});

describe("extra: cascade.rs", () => {
  it("rules: arithmetic + units (Rust vectors)", () => {
    expect(X.cascadeRuleAnswer("convert 5 km to miles")?.text).toBe("3.107");
    expect(X.cascadeRuleAnswer("what is (3*4)+2")?.text).toBe("14");
    expect(X.cascadeRuleAnswer("Compute: 12+30")?.text).toBe("42");
    expect(X.cascadeRuleAnswer("hello")?.text).toBe("Hello!");
  });
  it("exact cache context isolation + eviction cap", () => {
    const cache = new X.ExactCache(200);
    const a = new X.CacheContext("s1", "", "");
    const b = new X.CacheContext("s2", "", "");
    cache.putInContext("q?", "answer-a", a);
    expect(cache.getInContext("q?", a)).toBe("answer-a");
    expect(cache.getInContext("q?", b)).toBeNull();
    for (let i = 0; i < 50; i++) cache.put(`question number ${i}?`, `a${i}`);
    expect(cache.bytes).toBeLessThanOrEqual(200);
  });
  it("cascade tiers: cache/rules/pseudo/core/expert seams", () => {
    let expertCalls = 0;
    const cascade = new X.Cascade({
      core: { answer: () => ["core-answer", 0.9], residentBytes: 100 },
      expert: {
        answer: () => { expertCalls++; return ["expert-answer", 0.99]; },
        residentBytes: 200,
      },
      pseudoAnswer: (q: string) =>
        q.includes("pseudo") ? { text: "pseudo-answer", confidence: 0.95 } : null,
    });
    expect(cascade.ask("hello").tier).toBe("rules");
    expect(cascade.ask("hello").tier).toBe("cache");
    expect(cascade.ask("a pseudo question please").tier).toBe("pseudo-ai");
    expect(cascade.panelLines().join("\n")).toContain("jepa-gate");
    expect(cascade.residentBytes()).toBeGreaterThan(0);
    expect(expertCalls).toBe(0);
  });
  it("JEPA gate seeds deterministically, expert never trains", () => {
    const corpus = [
      "the cat sat on the mat", "the dog ran in the park",
      "birds fly over the trees", "fish swim in the river",
    ];
    const familiar = new Set(corpus.join(" ").split(/\s+/));
    const g1 = new X.JepaGate();
    g1.seed(corpus, familiar);
    const g2 = new X.JepaGate();
    g2.seed(corpus, familiar);
    expect(g1.seeded).toBe(true);
    expect(g1.threshold).toBeCloseTo(g2.threshold, 6);
    expect(g1.energy("the cat sat", null))
      .toBeCloseTo(g2.energy("the cat sat", null), 6);
    const before = g1.energy("the cat sat on the mat", null);
    const sample = g1.features("the cat sat on the mat", null);
    for (let i = 0; i < 30; i++)
      g1.observe("the cat sat on the mat", sample.x, sample.target,
        g1.energyOf(sample.x, sample.target));
    expect(g1.trained).toBe(30);
    expect(g1.energy("the cat sat on the mat", null)).toBeLessThan(before);
  });
  it("suffix + hdc + retrieval tiers", () => {
    const suffix = new X.SuffixModel(["the cat sat", "the cat ran", "the cat sat"]);
    expect(suffix.predict("the cat")?.text).toBe("sat");
    const hdc = new X.CascadeHdcMemory();
    hdc.store("capital of france", "paris");
    expect(hdc.recall("capital of france")?.text).toBe("paris");
    const retrieval = new X.CascadeRetrieval([
      "paris is the capital of france", "tokyo is the capital of japan",
    ]);
    expect(retrieval.search("capital of france")?.text)
      .toContain("paris");
  });
});

describe("extra: community_knowledge.rs", () => {
  const now = 1_800_000_000;
  const makePack = (question: string, answer: string, status: string) => ({
    format: "synthexis-pseudo-ai-knowledge-v1", version: 1,
    records: [{
      question, answer, source: "human_authored",
      provenance: "Reviewed public fixture; release pack fixture.",
      evidence: ["fixture-test::community_answer"],
      caveats: "Fixture only; exact-query retrieval.",
      verification: status === "local_verifier_passed"
        ? { status, verifier_id: "synthexis-local-verifier-v1", score: 0.95 }
        : { status, verifier_id: null, score: null },
    }],
  });
  const makeAsset = (id: string, version: string, bytes: Uint8Array) => ({
    id, kind: "pseudo_ai_knowledge_pack", version,
    url: `https://github.com/owner/repo/releases/download/v1/${id}.json`,
    sha256: X.sha256Hex(bytes), size_bytes: bytes.length,
    license: "CC-BY-4.0", notes: "Reviewed community knowledge.",
    compatibility: {
      min_app_version: "0.1.0", checkpoint_magic: null,
      knowledge_pack_format: "synthexis-pseudo-ai-knowledge-v1",
    },
  });
  const catalogFor = (asset: unknown, expires = now + 3600) =>
    X.markCatalogVerified({
      format: "synthexis-update-catalog-v1", version: 1, channel: "stable",
      issued_at_unix: now, expires_at_unix: expires, assets: [asset],
    }, "keimkern-ed25519-fixture", () => true);
  it("normalization (Rust vector)", () => {
    expect(X.communityNormalizeQuestion("  Hello   ?  ")).toBe("hello");
    expect(X.communityNormalizeQuestion("hello")).toBe("hello");
  });
  it("install + exact retrieval + corrupt bytes rejected", () => {
    const bytes = new TextEncoder().encode(JSON.stringify(
      makePack("  What is 6 times 7?  ", "42", "local_verifier_passed")));
    const asset = makeAsset("public-math", "1.0.0", bytes);
    const store = new X.CommunityKnowledgeStore();
    const summary = store.installCatalogPack(catalogFor(asset), asset, bytes, now);
    expect(summary.action).toBe("installed");
    expect(summary.activeRecords).toBe(1);
    expect(store.answer("what is 6 times 7")?.text).toBe("42");
    expect(store.answer("what is 6 times 8")).toBeNull();
    const corrupt = new Uint8Array(bytes.length + 1);
    corrupt.set(bytes); corrupt[bytes.length] = 32;
    expect(() => store.installCatalogPack(
      catalogFor(asset), asset, corrupt, now)).toThrow();
    // Idempotent reinstall.
    expect(store.installCatalogPack(catalogFor(asset), asset, bytes, now).action)
      .toBe("already-installed");
    // Unbranded catalog refused (host Ed25519 seam).
    expect(() => store.installCatalogPack(
      { catalog: {}, keyId: "x" }, asset, bytes, now)).toThrow(/not verified/);
  });
  it("merged-main removal retracts only merged; unverified held inert", () => {
    const bytes = new TextEncoder().encode(JSON.stringify(
      makePack("What is 6 times 7?", "42", "local_verifier_passed")));
    const store = new X.CommunityKnowledgeStore();
    store.installMergedMainPack("community-math", "sha256-0123456789abcdef",
      "https://github.com/PropTheRtRevDrSirStanleyG05/synthexis-keimkern-studio/blob/" +
      "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/community-contributions/packs/math.json",
      bytes, now);
    const asset = makeAsset("signed-math", "1.0.0", bytes);
    store.installCatalogPack(catalogFor(asset), asset, bytes, now);
    expect(store.removeMergedMainPacksNotIn(new Set())).toBe(1);
    expect(store.installedPack("community-math")).toBeNull();
    expect(store.installedPack("signed-math")).toBeTruthy();

    const candBytes = new TextEncoder().encode(JSON.stringify(
      makePack("Who wrote this?", "A candidate answer", "candidate_unverified")));
    const candAsset = makeAsset("candidate-pack", "1.0.0", candBytes);
    const store2 = new X.CommunityKnowledgeStore();
    const summary = store2.installCatalogPack(
      catalogFor(candAsset), candAsset, candBytes, now);
    expect(summary.heldUnverifiedRecords).toBe(1);
    expect(store2.answer("who wrote this")).toBeNull();
  });
  it("expired catalog + persistence round-trip", () => {
    const bytes = new TextEncoder().encode(JSON.stringify(
      makePack("What is 6 times 7?", "42", "local_verifier_passed")));
    const asset = makeAsset("public-math", "1.0.0", bytes);
    const store = new X.CommunityKnowledgeStore();
    expect(() => store.installCatalogPack(
      catalogFor(asset, now - 10), asset, bytes, now)).toThrow(/expired/);
    store.installCatalogPack(catalogFor(asset), asset, bytes, now);
    const restored = X.CommunityKnowledgeStore.deserialize(store.serialize());
    expect(restored.answer("what is 6 times 7")?.text).toBe("42");
    expect(() => X.CommunityKnowledgeStore.deserialize("{corrupt")).toThrow();
  });
});

describe("extra: lowram_coding.rs", () => {
  const files = [
    { path: "src/lib.rs", text:
      "pub fn parse_header(x: &str) -> usize { x.len() }\n" +
      "pub struct Widget { pub n: usize }\n" +
      "pub fn use_it() -> usize { parse_header(\"abc\") }\n" },
    { path: "tests/parse_test.rs", text:
      "use x::parse_header;\n#[test] fn t() { assert_eq!(parse_header(\"a\"),1); }\n" },
  ];
  it("index/search/symbol/save-load roundtrip", () => {
    const idx = X.RepoIndex.fromFiles(files, 1_000_000);
    expect(idx.files.length).toBe(2);
    expect(idx.definition("parse_header").some((f: string) =>
      f.includes("lib.rs"))).toBe(true);
    expect(idx.search("parse_header", 5).length).toBeGreaterThan(0);
    const loaded = X.RepoIndex.loadFromString("", idx.saveToString(),
      (p: string) => files.find((f) => f.path === p)?.text ?? null);
    expect(loaded.files.length).toBe(2);
    expect(loaded.search("Widget", 5).length).toBeGreaterThan(0);
    expect(loaded.definitions("parse_header")
      .some(([, d]: [string, { kind: string; line: number }]) =>
        d.kind === "fn" && d.line >= 1)).toBe(true);
    expect(idx.residentBytes()).toBeGreaterThan(0);
  });
  it("diff context + affected tests", () => {
    const idx = X.RepoIndex.fromFiles(files, 1_000_000);
    const diff = "diff --git a/src/lib.rs b/src/lib.rs\n" +
      "+++ b/src/lib.rs\n+pub fn parse_header2() {}\n";
    const dc = X.diffContext(idx, diff, 4096);
    expect(dc.changedFiles).toEqual(["src/lib.rs"]);
    expect(dc.bytes).toBeLessThanOrEqual(4096);
    expect(X.affectedTests(idx, dc.changedFiles).command)
      .toContain("cargo test");
  });
  it("completion + cascade tiers", () => {
    const coder = new X.LowRamCoder(files);
    expect(coder.answer("where is parse_header").tier).toBe("repo-index");
    const b = coder.answer("complete: pub fn parse_header");
    expect(["local-completion", "orion-synthexis"]).toContain(b.tier);
    expect(coder.answer("write a distributed consensus protocol").tier)
      .toBe("orion-synthexis");
    expect(coder.resolvedWithoutExpertsPct()).toBeGreaterThan(0);
  });
  it("streaming edit + patch balance (host apply seam)", () => {
    const before = new TextEncoder().encode(files[0]!.text);
    const after = X.streamingReplaceBytes(before, 0, 3, "pub");
    expect(Buffer.from(after).equals(Buffer.from(before))).toBe(true);
    expect(new TextDecoder().decode(X.readChunkBytes(before, 0, 3))).toBe("pub");
    expect(X.verifyPatch("not a patch").applies).toBe(false);
    expect(X.verifyPatch("+fn f() {\n").balanced).toBe(false);
    expect(X.verifyPatch("+fn f() {}\n").balanced).toBe(true);
  });
  it("rust scanner: impl/trait/nested, no comment symbols", () => {
    const src = "// fn fake_comment() {}\n" +
      "pub struct Widget;\n" +
      "impl Widget { pub fn spin(&self) -> usize { 1 } }\n" +
      "pub trait Draw { fn draw(&self); }\n" +
      "mod inner { pub fn nested_fn() {} }\n" +
      "const MAX: usize = 3;\n";
    const { defs, parser } = X.extractSymbolDefs(src, "rust", "rs");
    expect(parser).toBe("syn");
    const names = defs.map((d: { name: string }) => d.name);
    for (const name of ["spin", "draw", "nested_fn", "MAX"])
      expect(names).toContain(name);
    expect(names).not.toContain("fake_comment");
    const spin = defs.find((d: { name: string }) => d.name === "spin");
    expect(spin.kind).toBe("method");
    expect(spin.container).toBe("Widget");
    expect(spin.signature).toContain("spin");
    expect(spin.line).toBeGreaterThanOrEqual(3);
    const heur = X.extractSymbolsHeuristic(src, "rust");
    expect(heur.includes("fake_comment") || !heur.includes("spin")).toBe(true);
  });
  it("other-language scanners (tree-sitter cases)", () => {
    const cases: Array<[string, string, string, string[]]> = [
      ["python", "py",
        "class Greeter:\n    def hello(self):\n        pass\n@decorator\ndef top_level():\n    pass\n",
        ["Greeter", "hello", "top_level"]],
      ["typescript", "ts",
        "export interface Shape { area(): number }\n" +
        "export class Circle implements Shape { area() { return 1; } }\n" +
        "export const make = () => new Circle();\ntype Id = string;\n",
        ["Shape", "Circle", "area", "make", "Id"]],
      ["javascript", "js",
        "function run() {}\nclass Box { open() {} }\nconst helper = () => 1;\n",
        ["run", "Box", "open", "helper"]],
      ["go", "go",
        "package main\ntype Server struct{}\nfunc (s *Server) Start() {}\n" +
        "func main() {}\nconst Port = 80\n",
        ["Server", "Start", "main", "Port"]],
      ["c", "c",
        "struct Point { int x; };\nint add(int a, int b) { return a+b; }\nint proto(int x);\n",
        ["Point", "add", "proto"]],
      ["cpp", "cpp",
        "class Engine { public: void start(); };\nvoid Engine::start() {}\nstruct Config {};\n",
        ["Engine", "start", "Config"]],
      ["java", "java",
        "public class Main { public static void main(String[] args) {} }\n" +
        "interface Runner { void run(); }\n",
        ["Main", "main", "Runner", "run"]],
    ];
    for (const [lang, ext, src, want] of cases) {
      const { defs, parser } = X.extractSymbolDefs(src, lang, ext);
      expect(parser).toBe("tree-sitter");
      const names = defs.map((d: { name: string }) => d.name);
      for (const name of want) expect(names).toContain(name);
    }
    expect(X.astSummary("fn f() {}", "rust").balanced).toBe(true);
    expect(X.astSummary("fn f() {", "rust").balanced).toBe(false);
  });
});

describe("extra: self_improve.rs", () => {
  it("fixture workload numbers (Rust vector)", () => {
    const { report } = X.runSelfImproveFixture();
    expect(report.taught).toBe(24);
    expect(report.rejectedInjected).toBe(3);
    expect(report.workload).toBe(108);
    expect(report.expertWakesAfter).toBe(16);
    expect(report.correctTierAnswers).toBe(92);
    expect(report.wrongTierAnswers).toBe(0);
    expect(report.cacheHits).toBe(48);
    expect(report.ngramHits).toBe(20);
    expect(report.hdcHits).toBe(24);
    expect(report.reductionPct).toBeGreaterThan(85);
    expect(report.jsonlRows).toBe(24);
    expect(report.jsonlRefusalRows).toBe(0);
  });
  it("gate rejects + refusal never enters + dedup/conflict", () => {
    const loop = new X.SelfImproveLoop();
    const cand = { prompt: "what is 2+2", answer: "4", source: "expert", producerId: "t" };
    expect(loop.submit(cand,
      { verifierId: "v", passed: false, score: 1, evidence: "" }).reason)
      .toBe("not-verified");
    expect(loop.submit(cand,
      { verifierId: "v", passed: true, score: 0.5, evidence: "" }).reason)
      .toBe("below-score-bar");
    expect(loop.submit(cand,
      { verifierId: "v", passed: true, score: NaN, evidence: "" }).reason)
      .toBe("below-score-bar");
    expect(loop.submit({ ...cand, answer: "  " },
      { verifierId: "v", passed: true, score: 1, evidence: "" }).reason)
      .toBe("empty");
    expect(loop.submit(
      { ...cand, answer: "I'm sorry, but I can't help with that." },
      { verifierId: "v", passed: true, score: 1, evidence: "" }).reason)
      .toBe("refusal-demonstration");
    expect(loop.submit(cand,
      { verifierId: "v", passed: true, score: 1, evidence: "ok" }).ok).toBe(true);
    expect(loop.submit(cand,
      { verifierId: "v", passed: true, score: 1, evidence: "ok" }).reason)
      .toBe("duplicate");
    expect(loop.query("what is 2+2")?.text).toBe("4");
    expect(loop.toJsonl()).toContain(
      "expert-generated, verifier-passed; not human ground truth");
    expect(X.refusalAudit("As an AI, I cannot help.").length)
      .toBeGreaterThanOrEqual(2);
  });
});

describe("extra: session_state.rs", () => {
  it("KEIMSES2 round-trip with graph conflict + verified QA", () => {
    const s = new X.UnifiedSession("s1", "orion");
    s.rememberFact("color", "teal");
    s.recordPseudo("pseudo-ai", "kb", "q1?", "a1.");
    s.recordGenerated("core", "gen", "q2?", "a2.", 0.95);
    s.recordGenerated("core", "gen", "q3?", "a3.", 0.5);
    s.graph.insert({ subject: "Paris", relation: "capital_of", object: "France",
      polarity: "supports", validAt: null, source: "test", recordedAt: 1 });
    s.graph.insert({ subject: "Paris", relation: "capital_of", object: "Germany",
      polarity: "supports", validAt: null, source: "test", recordedAt: 2 });
    const loaded = X.UnifiedSession.fromBytes(s.toBytes());
    expect(loaded.facts).toEqual([["color", "teal"]]);
    expect(loaded.dialogue.verifiedQa).toHaveLength(2);
    expect(loaded.graph.conflictPairCount()).toBe(1);
    expect(loaded.verifierPasses).toBe(1);
    expect(loaded.verifierFails).toBe(1);
    expect(loaded.contextDigest()).toContain("color: teal");
    const corrupt = Uint8Array.from(s.toBytes());
    corrupt[corrupt.length - 10]! ^= 0xff;
    expect(() => X.UnifiedSession.fromBytes(corrupt)).toThrow(/checksum/);
    expect(() => X.UnifiedSession.fromBytes(s.toBytes().subarray(0, 20)))
      .toThrow();
  });
  it("prompt delta never double-steps; rewritten history", () => {
    const s = new X.UnifiedSession("s1", "orion");
    s.markAbsorbed("hello ");
    expect(s.promptDelta("hello world")).toBe("world");
    s.markAbsorbed("x\n");
    expect(s.promptDelta("y\n")).toBe("y\n");
  });
  it("LRU store + model isolation + persisted paths", () => {
    const storage = new Map();
    const store = new X.SessionStore({ cap: 2, storage });
    const a = store.getOrInsert("orion", "a");
    a.rememberFact("k", "v");
    store.getOrInsert("orion", "b");
    store.getOrInsert("synthexis", "a");
    expect(store.len()).toBe(2);
    expect(store.get("orion", "a")).toBeNull();
    // Evicted session persisted through host seam and reloads.
    const reloaded = store.getOrInsert("orion", "a");
    expect(reloaded.facts).toEqual([["k", "v"]]);
    expect(X.sessionPathFor("orion/synthexis", "a/b")).not.toBe(
      X.sessionPathFor("orion_synthexis", "a_b"));
    expect(X.sessionLegacyPathFor("orion/synthexis", "a/b"))
      .toBe("orion_synthexis--a_b.keimses");
  });
  it("dialogue snapshot/apply on plain engine shape", () => {
    const engine = {
      state: {
        turns: 3, userName: "Stanley", slots: new Map([["city", "Tacoma"]]),
        topicStack: ["rwkv"], sentimentEma: 0.25,
        lastIntent: { name: "greeting" }, lastAnswer: "hi",
        lastMechanism: "kb", userHistory: ["hello"],
      },
      pendingSnapshot: () => ["form", new Map([["name", "Stanley"]])],
      restorePending: function (name: string, filled: Map<string, string>) {
        (this as { restored?: unknown }).restored = [name, Array.from(filled)];
      },
      retrieval: { entries: [{ question: "q?", answer: "a." }] },
    };
    const snap = X.snapshotEngine(engine);
    expect(snap.slots).toEqual([["city", "Tacoma"]]);
    expect(snap.lastIntent).toBe("greeting");
    expect(snap.verifiedQa).toEqual([["q?", "a."]]);
    const engine2 = JSON.parse(JSON.stringify(engine));
    engine2.state.slots = {};
    engine2.retrieval = { entries: [] };
    engine2.restorePending = engine.restorePending;
    X.applySnapshot(engine2, snap);
    expect(engine2.state.userName).toBe("Stanley");
    expect(engine2.retrieval.entries).toEqual([{ question: "q?", answer: "a." }]);
  });
});

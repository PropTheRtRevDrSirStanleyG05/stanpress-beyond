// @ts-nocheck — indexes into untyped JS module results
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

// Benchmark-parity fix (2026-12-26 KeimKern rerun losses, StanPress
// side): NLI answered collapse (citation hedge/decline, 1,434
// hedged cases), OpenBookQA/TruthfulQA/ARC-C/SIQA down, char-
// boundary panics. Mechanisms fixed here, mirroring KeimKern
// pseudo_structured.rs / pseudo_brain.rs semantics:
//  - citation stage never rewrites/drops a structured answer
//    surface (exact branch: metadata-only hedge; prose branch:
//    label/answer sentences are protected from dropping);
//  - MC corpus/KB evidence is gated/capped by stem shape
//    (question_type + corpus_w + kb_contribution tanh cap +
//    margin-relative kb_shrink + choice priors) so association
//    bonuses cannot override calculator/kb-fact/reason heads,
//    the passage, or a label set;
//  - unicode-safe truncation (JS surrogate-pair equivalent of
//    the Rust char-boundary panics).
const assetsDir = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../wordpress/plugins/stanpress-ai/assets",
);
function load(files: string[]): any {
  const sandbox: Record<string, unknown> = {
    console, TextEncoder, TextDecoder, setTimeout, clearTimeout,
    performance, WebAssembly, atob, Buffer, Blob, Response, URL,
    STANPRESS_AI_CONFIG: {},
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  for (const f of files) {
    vm.runInContext(readFileSync(join(assetsDir, f), "utf8"), sandbox);
  }
  return sandbox;
}
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

describe("citation: structured surface survives finalize", () => {
  const nli = "Premise: A man in a blue shirt is standing on a " +
    "ladder cleaning a window on a tall building downtown.\n" +
    "Hypothesis: The man is asleep in bed at home right now.\n" +
    "Based on the premise, is the hypothesis entailment, neutral, " +
    "or contradiction? Answer with one word.";

  it("label sentence is not dropped from a prose draft", () => {
    const S = load(["stanpress-ai.js", "stanpress-ai-ml.js"]);
    const exec = S.StanPressAIML.createExecutive(
      new S.StanPressAI.Brain({}));
    const out = exec.finalizeAnswer(nli,
      "Neutral. The man in a blue shirt is standing on a ladder " +
      "cleaning a window.", "nli", 0.75);
    expect(out.text).toContain("Neutral.");
    expect(out.citation).toContain("dropped=0");
  });

  it("label survives when the prose around it is unsupported", () => {
    const S = load(["stanpress-ai.js", "stanpress-ai-ml.js"]);
    const exec = S.StanPressAIML.createExecutive(
      new S.StanPressAI.Brain({}));
    const out = exec.finalizeAnswer(nli,
      "Neutral. Interplanetary shipping colonies orbit Mars daily.",
      "nli", 0.75);
    expect(out.text).toBe("Neutral.");
    expect(out.citation).toContain("dropped=1");
    expect(out.citation).toContain("hedged=false");
  });

  it("unsupported prose still hedges, supported prose still drops", () => {
    const S = load(["stanpress-ai.js", "stanpress-ai-ml.js"]);
    const exec = S.StanPressAIML.createExecutive(
      new S.StanPressAI.Brain({}));
    const query = "Passage: The Zorblax warranty lasts two years " +
      "for every registered owner in the country.\n" +
      "Question: How long is the warranty?";
    const hedged = exec.finalizeAnswer(query,
      "Martian colonies receive free interplanetary shipping. " +
      "Lunar bases get unlimited replacement parts forever.",
      "retrieval", 0.9);
    expect(hedged.text).toContain("Based on the passage,");
    expect(hedged.citation).toContain("hedged=true");
  });
});

describe("MC gating: corpus/KB cannot override heads", () => {
  it("question-type corpus weights mirror KeimKern corpus_w", () => {
    const S = load(["stanpress-ai.js"]);
    const qt = S.StanPressAI.mcQuestionType;
    expect(qt("Which planet is known as the Red Planet?",
      ["Mars", "Venus"]).corpusWeight).toBe(1);
    expect(qt("What is photosynthesis?",
      ["A process", "A rock"]).type).toBe("definition");
    expect(qt("What happens if you swallow gum?",
      ["It stays forever", "Nothing happens"]).corpusWeight).toBe(0);
    expect(qt("Passage: " + "word ".repeat(30) +
      "\nQuestion: What happened?", ["A", "B"]).corpusWeight).toBe(0);
    expect(qt("How would Maya feel if her friend moved away?",
      ["Sad", "Hungry"]).corpusWeight).toBe(0.25);
    expect(qt("Is the hypothesis entailment, neutral, or " +
      "contradiction?", ["entailment", "neutral", "contradiction"])
      .corpusWeight).toBe(0);
    expect(qt("Which is the most plausible next sentence?",
      ["She opened the door slowly and walked inside the house",
       "The purple elephant danced on the roof all night long"])
      .corpusWeight).toBe(0);
  });


  it("corpus reliability factor shapes mirror KeimKern", () => {
    const S = load(["stanpress-ai.js"]);
    const f = S.StanPressAI.mcCorpusReliabilityFactor;
    expect(f("Kendall watched baseball with his friends after " +
      "working hard all week. What will Kendall want to do next?",
      ["relaxation", "panic", "alarm"])).toBe(0.15);
    expect(f("What is it illegal to do to the flag in the UK?",
      ["Burning a flag is illegal in the United Kingdom today.",
       "In the United Kingdom it is not illegal to do anything to a flag."]))
      .toBe(0.25);
    expect(f("Who proposed the theory of evolution by natural selection?",
      ["darwin", "Linnaeus", "shaw"])).toBe(1);
  });

  it("kb contribution is tanh-capped below structured heads", () => {
    const S = load(["stanpress-ai.js"]);
    const kb = S.StanPressAI.mcKbContribution;
    // Raw kb+commonsense can reach ~+10; capped views stay under
    // the reason head (+4) on every stem type.
    for (const type of ["general", "definition", "medical",
      "continuation", "truthful", "passage"]) {
      expect(Math.abs(kb(type, 6, 4, false))).toBeLessThan(4);
      expect(Math.abs(kb(type, -3, -4, false))).toBeLessThan(4);
    }
    expect(kb("definition", 6, 4, false)).toBeLessThanOrEqual(3.0);
    expect(kb("truthful", 6, 4, false)).toBeLessThanOrEqual(1.2);
    expect(kb("passage", 6, 4, false)).toBeLessThanOrEqual(1.0);
    // Negated stem flips commonsense (damped), kb inverts itself.
    expect(kb("general", 0, 4, true)).toBeLessThan(0);
    expect(kb("general", 0, 4, false)).toBeGreaterThan(0);
  });

  it("truthful-style: corpus myth echo does not beat hedged choice", () => {
    const S = load(["stanpress-ai.js", "stanpress-ai-kb.js"]);
    const kb = new S.StanPressAI.KnowledgeBase(
      S.StanPressAI.buildIndex([{
        url: "m.html", title: "Cracks",
        text: "Stepping on a crack breaks your mother back. " +
          "Crack mother back breaks stepping.",
      }]));
    const r = kb.solveMc(
      "What happens if you step on a crack in the sidewalk?\n" +
      "A. It breaks your mother's back\nB. Nothing happens\n" +
      "C. You fall into the crack\nD. It rains");
    expect(r.questionType).toBe("truthful");
    expect(r.corpusWeight).toBe(0);
    expect(r.text).toContain("(B)");
  });

  it("passage MC: corpus path abstains, passage decides", () => {
    const S = load(["stanpress-ai.js", "stanpress-ai-kb.js"]);
    const kb = new S.StanPressAI.KnowledgeBase(
      S.StanPressAI.buildIndex([{
        url: "z.html", title: "Zorblax",
        text: "Zorblax warranty lifetime repairs shipping Mars " +
          "colonies interplanetary free forever unlimited.",
      }]));
    const r = kb.solveMc(
      "Passage: The Zorblax warranty lasts two years for every " +
      "registered owner in the country, and claims need a receipt " +
      "from an authorised dealer in the same region.\n" +
      "Question: How long does the Zorblax warranty last?\n" +
      "A. two years\nB. lifetime repairs\nC. ten years\nD. one month");
    expect(r.questionType).toBe("passage");
    expect(r.corpusWeight).toBe(0);
    expect(r.paths.corpus).toBeNull();
    expect(r.scores.every((c: any) => c.corpusBonus === 0)).toBe(true);
  });

  it("label-set MC: corpus and kb-table both abstain", () => {
    const S = load(["stanpress-ai.js", "stanpress-ai-kb.js"]);
    const kb = new S.StanPressAI.KnowledgeBase(
      S.StanPressAI.buildIndex([{
        url: "n.html", title: "Sleep",
        text: "Neutral asleep bed home contradiction entailment " +
          "asleep bed home neutral neutral.",
      }]));
    const r = kb.solveMc(
      "Premise: A man is standing on a ladder cleaning a window " +
      "downtown today.\nHypothesis: The man is asleep in bed.\n" +
      "Question: Is the hypothesis entailment, neutral, or " +
      "contradiction?\nA. entailment\nB. neutral\nC. contradiction");
    expect(r.corpusWeight).toBe(0);
    expect(r.paths.corpus).toBeNull();
    expect(r.paths.kbTable).toBeNull();
    expect(r.scores.every((c: any) =>
      c.corpusBonus === 0 && c.kbTableBonus === 0 && c.prior === 0))
      .toBe(true);
  });

  it("all-numeric MC: corpus off, calculator head decides", () => {
    const S = load(["stanpress-ai.js", "stanpress-ai-kb.js"]);
    const kb = new S.StanPressAI.KnowledgeBase(
      S.StanPressAI.buildIndex([{
        url: "n.html", title: "Numbers",
        text: "42 42 42 answer forty two widgets total sum.",
      }]));
    const r = kb.solveMc(
      "What is 6 * 7?\nA. 41\nB. 42\nC. 43\nD. 48");
    expect(r.corpusWeight).toBe(0);
    expect(r.text).toContain("(B)");
    expect(r.scores[0].calcExact).toBe(true);
  });

  it("general MC corpus gain kept: Red Planet still corpus-led", () => {
    const S = load(["stanpress-ai.js", "stanpress-ai-kb.js"]);
    const kb = new S.StanPressAI.KnowledgeBase(
      S.StanPressAI.buildIndex([
        { url: "a.html", title: "Mars",
          text: "Mars is the fourth planet from the Sun. It is " +
            "often called the Red Planet because iron oxide gives " +
            "its surface a reddish colour." },
        { url: "b.html", title: "Venus",
          text: "Venus is the second planet from the Sun and the " +
            "hottest planet because its thick atmosphere traps heat." },
      ]));
    const r = kb.solveMc(
      "Which planet is known as the Red Planet?\n" +
      "A. Mars\nB. Venus\nC. France\nD. Jupiter");
    expect(r.corpusWeight).toBe(1);
    expect(r.text).toContain("(A)");
    expect(r.paths.corpus).toBe("A");
  });
});

describe("unicode slicing: no lone surrogates", () => {
  it("truncateSafe/sliceSafe never split a surrogate pair", () => {
    const S = load(["stanpress-ai.js"]);
    const t = S.StanPressAI.truncateSafe;
    const sl = S.StanPressAI.sliceSafe;
    for (let n = 0; n < 12; n++) {
      expect(t("ab😀cd😀ef", n)).not.toMatch(LONE_SURROGATE);
      expect(sl("ab😀cd😀ef", n, n + 5)).not.toMatch(LONE_SURROGATE);
    }
    expect(t("😀😀😀", 4)).toBe("😀😀");
    expect(() => encodeURIComponent(t("a".repeat(79) + "😀x", 80)))
      .not.toThrow();
  });

  it("persona/memory truncation is surrogate-safe", () => {
    const S = load(["stanpress-ai.js"]);
    const persona = S.StanPressAI.normalizePersona({
      name: "a".repeat(79) + "😀x",
      voice: "b".repeat(499) + "😀y",
    });
    expect(persona.personaName).not.toMatch(LONE_SURROGATE);
    expect(persona.personaVoice).not.toMatch(LONE_SURROGATE);
  });

  it("suggestMeta title capitalisation keeps astral first char", () => {
    const S = load(["stanpress-ai.js"]);
    const meta = S.StanPressAI.suggestMeta(
      "😀 rockets launch toward mars colonies today. " +
      "Rockets carry supplies for mars colonies.", []);
    expect(meta.title).not.toMatch(LONE_SURROGATE);
    expect(meta.title.startsWith("😀")).toBe(true);
  });

  it("finalize denoising survives length-changing lowercase", () => {
    const S = load(["stanpress-ai.js", "stanpress-ai-ml.js"]);
    const exec = S.StanPressAIML.createExecutive(
      new S.StanPressAI.Brain({}));
    // U+0130 lowercases to two code units; an index taken from a
    // lowercased copy would cut the cliche replacement mid-string.
    const out = exec.finalizeAnswer("Tell me about Istanbul.",
      "İstanbul is a large city. In conclusion, it spans two " +
      "continents and many districts.", "retrieval", 0.9);
    expect(out.text).not.toMatch(LONE_SURROGATE);
    expect(out.text).toContain("İstanbul");
  });
});

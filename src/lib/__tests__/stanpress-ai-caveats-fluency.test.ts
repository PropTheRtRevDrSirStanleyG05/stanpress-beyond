import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
// @ts-expect-error jsdom ships no bundled types in this repo
import { JSDOM } from "jsdom";
import { describe, expect, it } from "vitest";
import {
  aiChatPageHtml,
  aiDisclosure,
  aiPrivacyDisclosure,
  augmentExportWithAi,
  buildKnowledgeIndex,
  injectWidget,
  personaConfigScript,
  sanitizePersona,
} from "../stanpressAi";
import type { LocalSiteFile } from "../localSite";

// Caveat fixes (c)+(d) + full-scale audit replacements. Fluency and
// core engines loaded exactly as exported sites run them.
const assets = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../wordpress/plugins/stanpress-ai/assets",
);
const dom = new JSDOM("<!DOCTYPE html><body></body>");
const sandbox: Record<string, unknown> = {
  console,
  TextEncoder,
  setTimeout,
  document: dom.window.document,
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(readFileSync(join(assets, "stanpress-ai.js"), "utf8"), sandbox);
vm.runInContext(readFileSync(join(assets, "stanpress-ai-fluency.js"), "utf8"), sandbox);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const AI = sandbox.StanPressAI as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const F = sandbox.StanPressAIFluency as any;

const CTX =
  "The KeimKern core was built by Stanley Garland in Tacoma. " +
  "It shipped in December 2026 with 23 seed files.";

describe("(c) context-passage QA (conversational.rs extractive_qa)", () => {
  it("context: sets the passage; who/when/how-many spans answer (Rust vectors)", () => {
    const e = F.createConversationalEngine();
    const set = e.respond(`context: ${CTX}`);
    expect(set.mechanism).toBe("context-set");
    expect(set.text).toContain("Context noted");
    expect(e.state.contextPassage).toBe(CTX);
    const who = e.respond("who built the core?");
    expect(who.mechanism).toBe("extractive-qa");
    expect(who.text).toContain("Stanley Garland");
    expect(e.respond("when did it ship?").text).toContain("2026");
    expect(e.respond("how many seed files?").text).toContain("23");
    // Direct mechanism parity with the Rust extractive_qa_spans test.
    expect(F.extractiveQa(CTX, "who built the core?").text).toContain("Stanley Garland");
    expect(F.extractiveQa(CTX, "when did it ship?").text).toContain("2026");
    expect(F.extractiveQa(CTX, "how many seed files?").text).toContain("23");
    expect(F.extractiveQa(CTX, "where was the core built?").text).toContain("Tacoma");
  });

  it("no passage / weak overlap / non-question turns do not QA-hijack", () => {
    const bare = F.createConversationalEngine();
    expect(bare.respond("who built the core?")?.mechanism).not.toBe("extractive-qa");
    const e = F.createConversationalEngine();
    e.respond(`context: ${CTX}`);
    // Below the Rust 0.18 overlap bar: falls through, never invents.
    expect(e.respond("what is quantum chromodynamics lattice gauge?")?.mechanism)
      .not.toBe("extractive-qa");
    expect(F.extractiveQa(CTX, "quantum chromodynamics lattice")).toBeNull();
    // Statement-shaped turn: context QA is question-gated in Rust.
    expect(e.respond("the core shipped recently")?.mechanism).not.toBe("extractive-qa");
  });

  it("payload summarize:/paraphrase: branches (Rust vectors)", () => {
    const e = F.createConversationalEngine();
    const text =
      "Seeded experts stay on disk. The conductor routes tokens to seeded experts. " +
      "Disk storage is cheap compared to RAM. Experts wake only when needed.";
    const s = e.respond(`summarize: ${text}`);
    expect(s.mechanism).toBe("extractive-summary");
    expect(s.text.toLowerCase()).toContain("experts");
    expect(F.extractiveSummary(text, 2).toLowerCase()).toContain("experts");
    const p = F.convParaphrase("Please use the big fast tool");
    expect(p).toContain("large");
    expect(p).toContain("quick");
    expect(p.toLowerCase()).not.toContain("please");
    expect(F.convParaphrase("xyzzy plugh")).toBeNull();
    expect(e.respond("paraphrase: I need help").text).toContain("require");
    // Nothing safe to change: escalates instead of echoing.
    expect(e.respond("paraphrase: xyzzy plugh")).toBeNull();
  });
});

describe("(c) conversation summary (conversational.rs respond order)", () => {
  it("summarizes user history extractively after the deep layer", () => {
    const e = F.createConversationalEngine();
    e.respond("the rust code has a bug in this function and the compiler error is confusing");
    e.respond("music and guitar practice helps me relax after coding sessions");
    const a = e.respond("summarize our conversation");
    expect(a.mechanism).toBe("extractive-summary");
    expect(a.text).toContain("From your side of the conversation:");
    expect(a.text).toContain("rust code");
    expect(e.respond("summary of our chat").mechanism).toBe("extractive-summary");
  });

  it("empty history is honest; deep layer still wins its own turns", () => {
    expect(F.createConversationalEngine().respond("summarize this conversation").text)
      .toContain("isn't enough conversation yet");
    const e = F.createConversationalEngine();
    // Deep entity capture is not swallowed by the summary branch.
    expect(e.respond("My dog is named Biscuit").mechanism).toBe("entity-memory");
    expect(e.respond("summarize our conversation").mechanism).toBe("extractive-summary");
  });

  it("chat path: KnowledgeBase.answer reaches summary + context QA", () => {
    F.resetConversational();
    const kb = new AI.KnowledgeBase(buildKnowledgeIndex([]));
    expect(kb.answer(`context: ${CTX}`).text).toContain("Context noted");
    const who = kb.answer("who built the core?");
    expect(who.answered).toBe(true);
    expect(who.text).toContain("Stanley Garland");
    kb.answer("the rust code has a bug in this function and the compiler error is confusing");
    const sum = kb.answer("summarize our conversation");
    expect(sum.answered).toBe(true);
    expect(sum.text).toContain("From your side of the conversation:");
    F.resetConversational();
  });
});

describe("(d) persona name/voice in answers", () => {
  it("default persona is Orion-Synthexis (original name); configured name+voice surface", () => {
    expect(F.createConversationalEngine().respond("who are you?").text)
      .toContain("I'm Orion-Synthexis");
    // Identity answers carry the fixed Educational AI disclosure,
    // with the configured name; persona settings cannot remove it.
    expect(F.createConversationalEngine().respond("who are you?").text)
      .toContain(aiDisclosure("Orion-Synthexis"));
    expect(F.createConversationalEngine({ personaName: "Ada" })
      .respond("who are you?").text).toContain(aiDisclosure("Ada"));
    expect(F.createConversationalEngine().respond("who made you?").text)
      .toContain("Educational AI Technology developed by STANBEYOND / The Stanley Garland Institute");
    // Identity + privacy answers carry the fixed local-only privacy
    // disclosure: packs/chats are never harvested by the visited site.
    expect(F.createConversationalEngine().respond("who are you?").text)
      .toContain(aiPrivacyDisclosure("Orion-Synthexis"));
    expect(F.createConversationalEngine({ personaName: "Ada" })
      .respond("who are you?").text).toContain(aiPrivacyDisclosure("Ada"));
    expect(F.createConversationalEngine().respond("who made you?").text)
      .toContain("never harvests them to improve this AI or to help build other AI");
    expect(F.createConversationalEngine().respond("is this private?").text)
      .toContain(aiPrivacyDisclosure("Orion-Synthexis"));
    expect(F.createConversationalEngine().respond("do you harvest my data?").text)
      .toContain("never harvests them");
    const e = F.createConversationalEngine({
      personaName: "Ada",
      personaVoice: "warm and brief",
    });
    const id = e.respond("who are you?");
    expect(id.text).toContain("I'm Ada");
    expect(id.text).toContain("Voice: warm and brief");
    expect(e.respond("what can you do?").text).toContain("passage you give me");
    expect(e.respond("what can you do?").text).toContain("warm and brief");
    // String form (Rust ConversationalEngine::new) still works.
    expect(F.createConversationalEngine("Orion-Synthexis").respond("who are you?").text)
      .toContain("Orion-Synthexis");
  });

  it("persona sanitization: control chars stripped, caps, blank = default", () => {
    const e = F.createConversationalEngine({
      personaName: "  Ada\u0007\n Lovelace  ",
      personaVoice: "x".repeat(600),
    });
    expect(e.personaName).toBe("Ada Lovelace");
    expect(e.personaVoice.length).toBe(500);
    expect(F.normalizePersona({ personaName: "   " }).personaName).toBe("Orion-Synthexis");
    // Legacy stored default upgrades to the original name.
    expect(F.normalizePersona({ personaName: "StanPress AI" }).personaName).toBe("Orion-Synthexis");
    expect(sanitizePersona({ personaName: "StanPress AI" }).personaName).toBe("Orion-Synthexis");
    expect(F.normalizePersona(null)).toEqual({ personaName: "Orion-Synthexis", personaVoice: "" });
    expect(sanitizePersona({ personaName: "y".repeat(100) }).personaName.length).toBe(80);
  });

  it("shared engine reconfigures persona without losing dialogue state", () => {
    F.resetConversational();
    F.answerConversational("my name is Stanley Garland", [], { personaName: "Ada" });
    const a = F.answerConversational("who are you?", [], {
      personaName: "Grace",
      personaVoice: "precise",
    });
    expect(a.text).toContain("I'm Grace");
    expect(F.answerConversational("what is my name?").text).toContain("Stanley Garland");
    F.resetConversational();
  });

  it("core engine: persona from knowledge pack and explicit config", () => {
    const index = buildKnowledgeIndex([], {
      personaName: "Ada",
      personaVoice: "warm and brief",
    });
    expect(index.persona).toEqual({ personaName: "Ada", personaVoice: "warm and brief" });
    expect(new AI.KnowledgeBase(index).persona.personaName).toBe("Ada");
    expect(AI.normalizePersona(null).personaName).toBe("Orion-Synthexis");
    expect(AI.normalizePersona({ personaName: "StanPress AI" }).personaName).toBe("Orion-Synthexis");
    expect(AI.buildIndex([], {}).persona.personaName).toBe("Orion-Synthexis");
  });

  it("chat + widget render configured persona as text (no HTML injection)", () => {
    const kb = new AI.KnowledgeBase(buildKnowledgeIndex([]));
    const root = dom.window.document.createElement("div");
    const chat = AI.mountChat(root, kb, {
      persona: { personaName: "<img src=x onerror=alert(1)>", personaVoice: "warm" },
    });
    expect(chat.persona.personaName).toContain("<img");
    expect(root.querySelector("img")).toBeNull();
    expect(root.textContent).toContain("Voice: warm");
    expect(root.querySelector(".spai-disclosure")?.textContent)
      .toContain("Educational AI Technology developed by STANBEYOND / The Stanley Garland Institute");
    expect(AI.mountWidget(kb).fab.textContent).toBe("Ask Orion-Synthexis");
    const widget = AI.mountWidget(kb, { persona: { personaName: "Ada" } });
    expect(widget.fab.textContent).toBe("Ask Ada");
    expect(widget.panel.textContent).toContain("Ada");
    expect(widget.panel.textContent).toContain("I'm Ada");
  });
});

describe("(d) persona in static export config", () => {
  const site: LocalSiteFile[] = [
    { path: "index.html", content: "<html><body><h1>Home</h1><p>Hello world.</p></body></html>" },
    { path: "docs/guide.html", content: "<html><body><p>Guide text here.</p></body></html>" },
  ];

  it("chat page, widget pages, and knowledge.json carry the persona", () => {
    const out = augmentExportWithAi(site, {
      enabled: true,
      siteName: "TreganFilms",
      personaName: "Ada",
      personaVoice: "warm and brief",
    });
    const byPath = new Map(out.map((f) => [f.path, f.content ?? ""]));
    const chat = byPath.get("ai-chat.html")!;
    expect(chat).toContain("<title>Ask Ada — TreganFilms</title>");
    expect(chat).toContain("warm and brief");
    expect(chat).toContain('window.STANPRESS_AI_CONFIG={"personaName":"Ada"');
    for (const page of ["index.html", "docs/guide.html"]) {
      expect(byPath.get(page)).toContain("window.STANPRESS_AI_CONFIG=");
      expect(byPath.get(page)).toContain('"personaName":"Ada"');
      expect(byPath.get(page)).toContain("data-stanpress-ai-widget");
    }
    const knowledge = JSON.parse(byPath.get("stanpress-ai/knowledge.json")!);
    expect(knowledge.persona).toEqual({ personaName: "Ada", personaVoice: "warm and brief" });
  });

  it("defaults to Orion-Synthexis; evil persona cannot break out of script/HTML", () => {
    const evil = "</script><script>alert(1)</script>";
    const chat = aiChatPageHtml("Site", { personaName: evil, personaVoice: evil });
    expect(chat).not.toContain(evil);
    expect(chat).not.toContain("<script>alert(1)</script>");
    expect(chat).toContain("\\u003c/script\\u003e");
    const widget = injectWidget("<body><p>x</p></body>", "index.html", {
      personaName: evil,
    });
    expect(widget).not.toContain(evil);
    expect(aiChatPageHtml("Site")).toContain("<title>Ask Orion-Synthexis — Site</title>");
    expect(aiChatPageHtml("Site")).toContain("<h1>Ask Orion-Synthexis about Site</h1>");
    // Exported chat page disclosure: default + custom persona name.
    expect(aiChatPageHtml("Site")).toContain(
      "Orion-Synthexis is an Educational AI Technology developed by STANBEYOND / The Stanley Garland Institute.");
    expect(aiChatPageHtml("Site", { personaName: "Ada" })).toContain(aiDisclosure("Ada"));
    // Shortcode/block render carries the same fixed disclosure (PHP).
    const php = readFileSync(join(assets, "../stanpress-ai.php"), "utf8");
    expect(aiChatPageHtml("Site")).toContain(aiPrivacyDisclosure("Orion-Synthexis"));
    expect(aiChatPageHtml("Site", { personaName: "Ada" }))
      .toContain(aiPrivacyDisclosure("Ada"));
    expect(php).toContain("stanpress-ai-disclosure");
    expect(php).toContain("stanpress-ai-privacy-disclosure");
    expect(php).toContain("never harvests them to improve");
    expect(php).toContain(
      "is an Educational AI Technology developed by STANBEYOND / The Stanley Garland Institute.");
    expect(personaConfigScript({ personaName: "Ada", personaVoice: "" }))
      .toContain('"personaName":"Ada"');
    const out = augmentExportWithAi(site, { enabled: true });
    const knowledge = JSON.parse(
      out.find((f) => f.path === "stanpress-ai/knowledge.json")!.content!,
    );
    expect(knowledge.persona.personaName).toBe("Orion-Synthexis");
  });
});

describe("full-scale audit replacements (fluency scope)", () => {
  it("dog ack and identity/capabilities are the full Rust templates", () => {
    const e = F.createConversationalEngine("Orion-Synthexis");
    expect(e.respond("My dog is named Biscuit").text)
      .toBe("Biscuit noted — wait, Biscuit noted. I'll remember your dog is Biscuit.");
    expect(e.respond("who are you?").text).toContain(
      "the combined pseudo-AI and seeded-model intelligence in Synthexis KeimKern Studio",
    );
    const caps = F.createConversationalEngine().respond("what can you do?");
    expect(caps.text).toContain("answer questions from a passage you give me");
    expect(caps.text).toContain("escalate to the seeded experts");
  });

  it("panelLines/residentBytes port (conversational.rs)", () => {
    const e = F.createConversationalEngine();
    e.respond("hello there");
    const lines = e.panelLines();
    expect(lines[0]).toMatch(/^Conversational tier: 1 turns, 0 escalations, resident \d+ B$/);
    expect(lines.some((l: string) => l.includes("smalltalk-template"))).toBe(true);
    expect(e.residentBytes()).toBeGreaterThan(16384);
  });

  it("pseudo_fluency answer(): facts composition + based-on long-form", () => {
    const facts = F.fluencyAnswer(
      "compose from facts: the seeded library|is|non-resident; " +
        "the seeded library|holds|23 seed files",
    );
    expect(facts.confidence).toBe(0.9);
    expect(facts.text).toContain("23 seed files");
    const body =
      "Solar storage batteries store daytime energy for evening use and reduce grid peak demand. " +
      "Battery costs have fallen while cycle life improved across chemistries. " +
      "Solar pairs with storage for evening demand. Storage shifts solar energy to the evening peak.";
    const lf = F.fluencyAnswer(`Write an essay about solar storage based on: ${body}`);
    expect(lf.confidence).toBe(0.88);
    expect(lf.text).toContain("[1]");
    // No sources: fluency tier declines rather than fabricating.
    expect(F.fluencyAnswer("Write an essay about solar storage")).toBeNull();
    // Wired into the long-form dispatcher.
    expect(F.composeLongForm(`Write an essay about solar storage based on: ${body}`).mechanism)
      .toBe("pseudo-fluency");
    expect(F.composeLongForm("compose from facts: the library|is|non-resident").text)
      .toContain("non-resident");
  });

  it("word splitting is Unicode-alphanumeric like Rust words()", () => {
    const e = F.createConversationalEngine();
    e.respond("context: Le café central was opened by Marie Curie in Paris. It serves 40 tables daily.");
    expect(e.respond("who opened the café?").text).toContain("Marie Curie");
    expect(F.fuzzyIntent("héllo there friend", F.BUILTIN_INTENTS, 0.3)?.intent).toBe("greeting");
  });

  it("generation limits are byte counts, not char counts (pseudo_generation.rs)", () => {
    // 3000 three-byte chars = 9000 bytes > MAX_QUERY_BYTES (8192),
    // though only 3000 chars: must decline.
    const big = `pcfg: <S> -> "${"€".repeat(3000)}"`;
    expect(F.generationAnswer(big)).toBeNull();
    // Terminal over MAX_TERMINAL_BYTES by bytes but under by chars.
    const term = `pcfg: <S> -> "${"€".repeat(200)}"`;
    expect(F.generationAnswer(term)).toBeNull();
    expect(F.generationAnswer('pcfg: <S> -> "ok"').text).toBe("ok");
  });
});

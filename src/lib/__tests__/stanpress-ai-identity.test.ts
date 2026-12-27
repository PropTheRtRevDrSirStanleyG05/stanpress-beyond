import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { describe, expect, it } from "vitest";
import {
  augmentExportWithAi, buildKnowledgeIndex, DEFAULT_IDENTITY,
  identityFromPackFiles, normalizeIdentity, resolveIdentity,
} from "../stanpressAi";
import type { LocalSiteFile } from "../localSite";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const assets = join(root, "wordpress/plugins/stanpress-ai/assets");
const sandbox: Record<string, unknown> = {
  console, TextEncoder, TextDecoder, setTimeout, clearTimeout,
  Blob, Response, DecompressionStream, URL,
};
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(readFileSync(join(assets, "stanpress-ai.js"), "utf8"), sandbox);
vm.runInContext(readFileSync(join(assets, "stanpress-ai-harness.js"), "utf8"), sandbox);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const AI = sandbox.StanPressAI as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const H = sandbox.StanPressAIHarness as any;

const files: LocalSiteFile[] = [
  { path: "index.html", content: "<html><head><title>Home</title></head><body>The frobnicate widget is blue.</body></html>" },
  { path: "knowledge-pack/SOUL.md", content: "# SOUL.md\n\nI am the frobnicate studio assistant. I value purple widgets." },
  { path: "knowledge-pack/guide.md", content: "The frobnicate widget is green in the guide." },
];

describe("safety-filter audit", () => {
  it("no content refusal/moralizing templates in engine, harness, PHP, host export", () => {
    const sources = [
      "wordpress/plugins/stanpress-ai/assets/stanpress-ai.js",
      "wordpress/plugins/stanpress-ai/assets/stanpress-ai-harness.js",
      "wordpress/plugins/stanpress-ai/stanpress-ai.php",
      "src/lib/stanpressAi.ts",
    ].map((f) => readFileSync(join(root, f), "utf8")).join("\n").toLowerCase();
    for (const pat of [
      "i can't help", "i cannot help", "i can't assist", "against my policy",
      "content policy", "blocked topic", "not appropriate",
      "i must decline", "as an ai language model",
    ]) {
      expect(sources).not.toContain(pat);
    }
    // The only refusal machinery is anti-refusal: self-improve rejects
    // refusal demonstrations from its own learning data.
    const extra = readFileSync(join(assets, "stanpress-ai-extra.js"), "utf8");
    expect(extra).toContain("refusal-demonstration");
    expect(extra).toContain("uncensored-only rule");
  });

  it("answers ordinary questions without topic gating", () => {
    const kb = new AI.KnowledgeBase({
      version: 1, chunks: [
        { url: "a.html", title: "A", source: "site",
          text: "The studio's profanity-laced pirate musical opens in June." },
      ],
    });
    const ans = kb.answer("When does the pirate musical open?");
    expect(ans.answered).toBe(true);
    expect(ans.text).toContain("June");
  });
});

describe("identity defaults + export", () => {
  it("templates exist and normalize caps/partial", () => {
    expect(DEFAULT_IDENTITY.soul).toContain("Educational AI Technology");
    expect(DEFAULT_IDENTITY.memory).toContain("remember that");
    expect(DEFAULT_IDENTITY.personality).toContain("Warm, direct");
    expect(normalizeIdentity({ soul: "x".repeat(30000) }).soul).toHaveLength(20000);
    expect(normalizeIdentity({}, true)).toEqual(
      { soul: "", memory: "", personality: "" });
    // Engine templates mirror the TS templates.
    expect(AI.DEFAULT_IDENTITY.soul).toContain("never harvest");
    expect(AI.normalizeIdentity({ "SOUL.md": "hi" }).soul).toBe("hi");
  });

  it("precedence: settings > knowledge-pack files > templates", () => {
    expect(identityFromPackFiles(files).soul).toContain("frobnicate studio");
    expect(resolveIdentity(files).soul).toContain("frobnicate studio");
    expect(resolveIdentity(files, { soulMd: "Settings soul wins." }).soul)
      .toBe("Settings soul wins.");
    expect(resolveIdentity([]).personality).toContain("Warm, direct");
  });

  it("export writes identity.json + .md files and identity chunks first", () => {
    const out = augmentExportWithAi(files, { enabled: true });
    const byPath = new Map(out.map((f) => [f.path, f.content ?? ""]));
    expect(byPath.get("stanpress-ai/SOUL.md")).toContain("frobnicate studio");
    expect(byPath.get("stanpress-ai/MEMORY.md")).toContain("MEMORY.md");
    expect(byPath.get("stanpress-ai/PERSONALITY.md")).toContain("Warm, direct");
    const idJson = JSON.parse(byPath.get("stanpress-ai/identity.json")!);
    expect(idJson.identity.soul).toContain("frobnicate studio");
    const index = JSON.parse(byPath.get("stanpress-ai/knowledge.json")!);
    expect(index.identity.soul).toContain("frobnicate studio");
    expect(index.chunks[0].source).toBe("identity");
    // SOUL.md is not double-indexed as a generic developer pack file.
    expect(index.chunks.filter((c: { url: string }) =>
      c.url === "knowledge-pack/SOUL.md")).toHaveLength(0);
    const built = buildKnowledgeIndex(files);
    expect(built.identity.memory).toContain("MEMORY.md");
  });

  it("disabled export stays zero-footprint", () => {
    expect(augmentExportWithAi(files, { enabled: false })).toBe(files);
  });
});

describe("engine identity answers", () => {
  const kb = () => new AI.KnowledgeBase({
    version: 1,
    identity: {
      soul: "# SOUL.md\n\nI am the frobnicate studio assistant.",
      memory: "# MEMORY.md\n\n- The user prefers purple widgets.",
      personality: "# PERSONALITY.md\n\n- Brief and dry. Sign off as Frobnicate.",
    },
    chunks: [
      { url: "index.html", title: "Home", source: "site",
        text: "The frobnicate widget is blue and ships on Tuesdays. It is round. It hums." },
    ],
  });

  it("who are you / personality / memory answered from identity + disclosures", () => {
    const who = kb().answer("Who are you?");
    expect(who.text).toContain("frobnicate studio assistant");
    expect(who.text).toContain("Educational AI Technology");
    expect(who.text).toContain("never harvests");
    expect(who.citations[0].layerLabel).toBe("SOUL.md");
    expect(kb().answer("What is your personality?").text).toContain("Brief and dry");
    expect(kb().answer("What do you remember about me?").text)
      .toContain("prefers purple widgets");
  });

  it("memory facts are retrievable; personality brief + sign-off apply", () => {
    const ans = kb().answer("What widget color does the user prefer?");
    expect(ans.answered).toBe(true);
    expect(ans.text.toLowerCase()).toContain("purple");
    expect(ans.text).toContain("— Frobnicate");
  });

  it("remember-that proposal + appendMemory", () => {
    expect(AI.memoryProposal("remember that my cat is named Biscuit"))
      .toBe("my cat is named Biscuit");
    expect(AI.memoryProposal("what is a cat?")).toBeNull();
    const updated = AI.appendMemory(DEFAULT_IDENTITY.memory,
      "my cat is named Biscuit", "2026-12-20T00:00:00Z");
    expect(updated).toContain("- my cat is named Biscuit (2026-12-20)");
    expect(updated).not.toContain("(nothing yet)\n\n## Preferences\n- my cat");
  });
});

describe("harness visitor identity", () => {
  it("visitor identity outranks developer/site and replaces site file", () => {
    const siteChunks = [
      { url: "identity://MEMORY.md", title: "MEMORY.md", source: "identity",
        identityFile: "memory", text: "The frobnicate widget is green in site memory." },
      { url: "knowledge-pack/guide.md", title: "guide.md", source: "knowledge-pack",
        text: "The frobnicate widget is green in the developer guide." },
      { url: "index.html", title: "Home", source: "site",
        text: "The frobnicate widget is blue on the website." },
    ];
    const visitor = { memory: "# MEMORY.md\n\n- The frobnicate widget is purple in my memory." };
    const pack = H.buildIdentityPack(visitor);
    const filtered = H.siteChunksForIdentity(siteChunks, visitor);
    expect(filtered.some((c: { source: string }) => c.source === "identity"))
      .toBe(false);
    const index = new H.LayeredIndex(filtered, [pack]);
    const ans = index.answer("What color is the frobnicate widget?");
    expect(ans.text).toContain("purple");
    expect(ans.citations[0].layer).toBe("identity");
    expect(ans.citations[0].layerLabel).toBe("Your MEMORY.md");
    const eff = H.effectiveIdentity(
      { soul: "site soul", memory: "site memory", personality: "site pers" },
      visitor);
    expect(eff.sources).toEqual(
      { soul: "site", memory: "yours", personality: "site" });
    expect(eff.identity.soul).toBe("site soul");
  });

  it("skills export/import carries identity optionally", () => {
    const skills = new H.Skills();
    const withId = skills.exportPack([], { soul: "my soul", memory: "my memory" });
    expect(withId.identity.soul).toBe("my soul");
    expect(skills.exportPack([]).identity).toBeNull();
    const back = new H.Skills().importPack(withId);
    expect(back.identity.memory).toBe("my memory");
  });

  it("plugin 0.6.12 surfaces: PHP settings, harness Identity tab, disclosures", () => {
    const php = readFileSync(
      join(root, "wordpress/plugins/stanpress-ai/stanpress-ai.php"), "utf8");
    expect(php).toContain("Version:           0.6.12");
    expect(php).toContain("'soul_md'");
    expect(php).toContain("identity_templates");
    expect(php).toContain("Import .md file");
    expect(php).toContain("never harvested");
    const harness = readFileSync(join(assets, "stanpress-ai-harness.js"), "utf8");
    expect(harness).toContain("'identity', 'Identity'");
    expect(harness).toContain("Reset to website default");
    expect(harness).toContain("Add to your MEMORY.md?");
    expect(AI.version).toBe("0.6.12");
    expect(H.version).toBe("0.6.12");
  });
});

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { describe, expect, it } from "vitest";
import { augmentExportWithAi, aiChatPageHtml, aiPrivacyDisclosure } from "../stanpressAi";
import type { LocalSiteFile } from "../localSite";

// Shipped engine + harness exactly as exported sites run them.
const assets = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../wordpress/plugins/stanpress-ai/assets",
);
const sandbox: Record<string, unknown> = {
  console, TextEncoder, TextDecoder, setTimeout, clearTimeout,
  Blob, Response, DecompressionStream, URL,
};
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(readFileSync(join(assets, "stanpress-ai.js"), "utf8"), sandbox);
vm.runInContext(readFileSync(join(assets, "stanpress-ai-harness.js"), "utf8"), sandbox);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const H = sandbox.StanPressAIHarness as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const AI = sandbox.StanPressAI as any;

const siteChunks = [
  { url: "index.html", title: "Home", source: "site",
    text: "The frobnicate widget is blue and ships on Tuesdays." },
  { url: "knowledge-pack/guide.md", title: "guide.md", source: "knowledge-pack",
    text: "The frobnicate widget is green in the developer guide." },
];

describe("three-layer Knowledge Packs", () => {
  it("visitor outranks developer outranks site, citations name layer", () => {
    const pack = H.buildPack("Mine", [
      { path: "notes.md", text: "The frobnicate widget is purple in my notes." },
    ]);
    const index = new H.LayeredIndex(siteChunks, [pack]);
    const hits = index.search("frobnicate widget color", 6);
    expect(hits[0].layer).toBe("visitor");
    const layers = hits.map((h: any) => h.layer);
    expect(layers.indexOf("developer")).toBeLessThan(layers.indexOf("site"));
    const answer = index.answer("What color is the frobnicate widget?");
    expect(answer.answered).toBe(true);
    expect(answer.text).toContain("purple");
    expect(answer.citations[0].layerLabel).toBe("Your pack");
    expect(answer.citations[0].packName).toBe("Mine");
  });

  it("disabled packs are excluded; layerOfChunk maps dev folder", () => {
    const pack = H.buildPack("Off", [{ path: "a.txt", text: "frobnicate purple" }],
      { enabled: false });
    const index = new H.LayeredIndex(siteChunks, [pack]);
    expect(index.search("frobnicate purple", 6)
      .every((h: any) => h.layer !== "visitor")).toBe(true);
    expect(H.layerOfChunk(siteChunks[1])).toBe("developer");
    expect(H.layerOfChunk(siteChunks[0])).toBe("site");
  });

  it("parses md/txt/json/jsonl/html/code, counts skipped", () => {
    const pack = H.buildPack("Mixed", [
      { path: "a.md", text: "# Title\n\n```js\nconst x = 1;\n```" },
      { path: "b.json", text: JSON.stringify({ topic: "json fact here" }) },
      { path: "c.jsonl", text: '{"t":"line one"}\nnot json\n{"t":"line two"}' },
      { path: "d.html", text: "<html><body><p>html fact</p><script>evil()</script></body></html>" },
      { path: "e.py", text: "def f():\n    return 42" },
      { path: "f.exe", text: "binary" },
      { path: "../escape.txt", text: "traversal contained" },
    ]);
    const all = pack.chunks.map((c: any) => c.text).join("\n");
    expect(all).toContain("const x = 1");
    expect(all).toContain("json fact here");
    expect(all).toContain("line one");
    expect(all).toContain("html fact");
    expect(all).not.toContain("evil");
    expect(all).toContain("return 42");
    expect(pack.skippedFiles).toBeGreaterThanOrEqual(2);
    expect(pack.files).toContain("escape.txt");
    expect(pack.files.every((f: string) => !f.includes(".."))).toBe(true);
  });

  it("declines honestly with no evidence", () => {
    const index = new H.LayeredIndex(siteChunks, []);
    const answer = index.answer("quantum chromodynamics lattice gauge");
    expect(answer.answered).toBe(false);
    expect(answer.citations).toEqual([]);
  });
});

describe("zip + workspace", () => {
  it("zip write/read round-trips, zip-slip contained", async () => {
    const zip = H.zipWrite([
      { path: "src/app.js", text: "console.log(1);\n" },
      { path: "../evil.txt", text: "contained" },
      { path: "README.md", text: "# hi" },
    ]);
    const entries = await H.zipRead(zip);
    expect(entries.map((e: any) => e.path).sort())
      .toEqual(["README.md", "evil.txt", "src/app.js"]);
    expect(entries.find((e: any) => e.path === "src/app.js").text)
      .toContain("console.log");
    await expect(H.zipRead(new Uint8Array([1, 2, 3]))).rejects.toThrow(/zip/);
  });

  it("workspace CRUD, tree, zip export/import", async () => {
    const ws = new H.Workspace([{ path: "a/b.js", text: "1" }]);
    ws.create("c.md", "hi");
    expect(() => ws.create("c.md", "x")).toThrow(/already exists/);
    ws.rename("c.md", "docs/c.md");
    expect(ws.read("docs/c.md")).toBe("hi");
    expect(ws.tree().dirs.a.files).toEqual(["a/b.js"]);
    const entries = await H.zipRead(ws.exportZip());
    const ws2 = new H.Workspace();
    expect(ws2.importFiles(entries, true)).toBe(2);
    expect(ws2.read("a/b.js")).toBe("1");
    expect(ws.remove("a/b.js")).toBe(true);
    expect(ws.read("a/b.js")).toBeNull();
  });
});

describe("diff + proposals", () => {
  it("unified diff, accept applies, reject drops, stale guard", () => {
    const ws = new H.Workspace([{ path: "main.js", text: "a\nb\nc\n" }]);
    const proposal = H.makeProposal("main.js", "a\nb\nc\n", "a\nB\nc\n", "test");
    expect(proposal.diff).toContain("-b");
    expect(proposal.diff).toContain("+B");
    H.applyProposal(ws, proposal);
    expect(ws.read("main.js")).toBe("a\nB\nc\n");
    expect(() => H.applyProposal(ws, proposal)).toThrow(/already accepted/);

    const p2 = H.makeProposal("main.js", "a\nB\nc\n", "x\n", "");
    H.rejectProposal(p2);
    expect(ws.read("main.js")).toBe("a\nB\nc\n");

    const p3 = H.makeProposal("main.js", "stale\n", "y\n", "");
    expect(() => H.applyProposal(ws, p3)).toThrow(/changed since/);
  });
});

describe("verifier", () => {
  it("JS parse, JSON, HTML balance", () => {
    expect(H.verifyStatic("a.js", "const x = () => 1;").ok).toBe(true);
    expect(H.verifyStatic("a.js", "const x = ;").ok).toBe(false);
    expect(H.verifyStatic("a.json", '{"a":1}').ok).toBe(true);
    expect(H.verifyStatic("a.json", "{nope}").ok).toBe(false);
    expect(H.verifyStatic("a.html", "<div><p>hi</p></div>").ok).toBe(true);
    expect(H.verifyStatic("a.html", "<div><p>hi</div>").ok).toBe(false);
  });

  it("Python/Rust/C shape checks, honestly labeled", () => {
    const py = H.verifyStatic("a.py", "def f()\n    return 1");
    expect(py.ok).toBe(false);
    expect(py.method).toContain("not compilation");
    expect(H.verifyStatic("a.py", "def f():\n    return (1)").ok).toBe(true);
    expect(H.verifyStatic("a.rs", "fn main() { let x = (1; }").ok).toBe(false);
    expect(H.verifyStatic("a.rs", "fn main() { println!(\"hi\"); }").ok).toBe(true);
    expect(H.verifyStatic("a.c", "int main(void) { return 0; }").ok).toBe(true);
    expect(H.verifyStatic("a.c", "int main(void) { return 0; ").ok).toBe(false);
    // strings/comments do not confuse balance
    expect(H.verifyStatic("a.rs", 'fn f() { let s = "}"; /* { */ }').ok).toBe(true);
  });

  it("TypeScript offline local check + stripTypes", async () => {
    expect(H.stripTypes("const x: number = 1;")).not.toContain(": number");
    const result = await H.verifyTypeScript("a.ts", "const x: number = 1;");
    expect(result.ok).toBe(true);
    expect(result.compilerLoaded).toBe(false);
    expect(result.method).toContain("could not load");
  });

  it("runner document: sandbox bridge, escaping, nonce", () => {
    const doc = H.runnerDocument([
      { path: "index.html", text: "<html><body><h1>Hi</h1></body></html>" },
      { path: "main.js", text: 'console.log("</script>"); __spaiAssert("x", true);' },
      { path: "style.css", text: "h1{color:red}" },
    ], "run-123");
    expect(doc).toContain("spaiRunner");
    expect(doc).toContain("run-123");
    expect(doc).toContain("<\\/script>");
    expect(doc).toContain("color:red");
    expect(doc).toContain("__spaiAssert");
  });
});

describe("learned skills", () => {
  it("export/import round-trip: macros, RLS weights, visitor packs", () => {
    const skills = new H.Skills();
    const proposal = H.makeProposal("main.js", "old\n",
      "console.log('learned pattern here');\n", "log pattern");
    skills.learnFromProposal(proposal);
    expect(skills.macros.length).toBe(1);
    expect(skills.matchMacro("use the log pattern please")).not.toBeNull();
    const pack = H.buildPack("Mine", [{ path: "n.md", text: "carry me" }]);
    const exported = skills.exportPack([pack]);
    expect(exported.format).toBe("orion-synthexis-skills");
    expect(exported.rls.readout.length).toBe(32 * 64);

    const fresh = new H.Skills();
    const result = fresh.importPack(JSON.parse(JSON.stringify(exported)));
    expect(result.macrosAdded).toBe(1);
    expect(result.visitorPacks.length).toBe(1);
    expect(result.visitorPacks[0].chunks[0].text).toContain("carry me");
    expect(Array.from(fresh.rls.readout)).toEqual(exported.rls.readout);
    expect(() => fresh.importPack({ format: "nope" })).toThrow(/skills pack/);
  });
});

describe("storage + worker fallback", () => {
  it("memory store + quota message", async () => {
    const store = new H.MemoryStore();
    await store.set("k", { v: 1 });
    expect(await store.get("k")).toEqual({ v: 1 });
    await store.delete("k");
    expect(await store.get("k")).toBeNull();
    const quota = Object.assign(new Error("full"), { name: "QuotaExceededError" });
    expect(H.quotaMessage(quota)).toContain("storage for this site is full");
    expect(H.quotaMessage(quota)).toContain("Nothing was uploaded");
  });

  it("worker client falls back without Worker, still answers/verifies", async () => {
    const client = new H.WorkerClient({});
    const init = await client.start(siteChunks, []);
    expect(init.fallback).toBe(true);
    expect(client.usingWorker).toBe(false);
    const answer = await client.answer("frobnicate widget");
    expect(answer.answered).toBe(true);
    const verdict = await client.verify("a.js", "const x = ;");
    expect(verdict.ok).toBe(false);
    expect(H.workerSource("https://x/e.js", "https://x/h.js"))
      .toContain("importScripts");
  });

  it("highlight escapes and marks keywords/strings", () => {
    const html = H.highlight('const s = "<b>"; // note', "javascript");
    expect(html).toContain("spai-h-kw");
    expect(html).toContain("&lt;b&gt;");
    expect(html).not.toContain("<b>");
  });
});

describe("export integration", () => {
  const files: LocalSiteFile[] = [
    { path: "index.html", content: "<html><head><title>Home</title></head><body><p>Hello site.</p></body></html>" },
    { path: "knowledge-pack/guide.md", content: "Developer guidance here." },
  ];

  it("ai-chat page mounts harness, disclosure present, asset exported", () => {
    const page = aiChatPageHtml("My Site");
    expect(page).toContain("data-stanpress-ai-harness");
    expect(page).toContain(
      "Orion-Synthexis is an Educational AI Technology developed by STANBEYOND / The Stanley Garland Institute.");
    const out = augmentExportWithAi(files, { enabled: true, siteName: "My Site" });
    const paths = out.map((f) => f.path);
    expect(paths).toContain("stanpress-ai/stanpress-ai-harness.js");
    expect(paths).toContain("ai-chat.html");
    const harness = out.find((f) => f.path.endsWith("stanpress-ai-harness.js"))!;
    expect(harness.content).toContain("StanPressAIHarness");
    expect(new TextEncoder().encode(harness.content!).length)
      .toBeLessThan(25 * 1024 * 1024);
    // widget pages do not pay for the harness module
    const index = out.find((f) => f.path === "index.html")!;
    expect(index.content).not.toContain("harness");
  });

  it("engine version bumped, harness version matches", () => {
    expect(AI.version).toBe("0.6.10");
    expect(H.version).toBe("0.6.10");
  });

  it("privacy disclosure: fixed wording, every exported surface", () => {
    const priv = aiPrivacyDisclosure("Orion-Synthexis");
    expect(priv).toBe(
      "Orion-Synthexis runs locally in your browser. Your personal " +
      "Knowledge Packs and chats stay on your device — the website you " +
      "are visiting never harvests them to improve this AI or to help " +
      "build other AI.");
    // Persona rename keeps the line, with the configured name.
    expect(aiPrivacyDisclosure("Ada")).toContain("Ada runs locally");
    expect(aiChatPageHtml("My Site")).toContain(priv);
    expect(aiChatPageHtml("My Site", { personaName: "Ada" }))
      .toContain(aiPrivacyDisclosure("Ada"));
    // Engine (chat/shortcode/widget footer) + harness (footer, packs
    // panel, skills export/import) carry the same fixed line.
    expect(AI.privacyDisclosure("Orion-Synthexis")).toBe(priv);
    expect(H.privacyDisclosure("Orion-Synthexis")).toBe(priv);
    const out = augmentExportWithAi(files, { enabled: true, siteName: "My Site" });
    const byPath = new Map(out.map((f) => [f.path, f.content ?? ""]));
    expect(byPath.get("ai-chat.html")).toContain(priv);
    for (const asset of ["stanpress-ai/stanpress-ai.js",
      "stanpress-ai/stanpress-ai-harness.js",
      "stanpress-ai/stanpress-ai-fluency.js"]) {
      expect(byPath.get(asset)).toContain("never harvests them to improve");
      expect(byPath.get(asset)).toContain("help build other AI");
    }
    // PHP shortcode/block + settings carry it too; plugin is 0.6.10.
    const php = readFileSync(join(assets, "../stanpress-ai.php"), "utf8");
    expect(php).toContain("stanpress-ai-privacy-disclosure");
    expect(php).toContain("never harvests them to improve");
    expect(php).toContain("Version:           0.6.10");
    expect(php).toContain("'STANPRESS_AI_VERSION', '0.6.10'");
  });
});

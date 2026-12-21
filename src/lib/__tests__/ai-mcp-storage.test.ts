import { describe, expect, it, vi } from "vitest";
import { AiClient, PAGE_TOOLS, dispatchToolCall, type PageEditor } from "../ai";
import {
  HttpMcpTransport, McpClient, SseParser, mcpTransportAvailable,
  parseSseMessages, visibleMcpServers,
} from "../mcp";
import { AppStorage, MemorySecretStore, MemoryStore, TauriSecretStore } from "../storage";
import { buildBlueprint, buildClientOptions } from "../playground";
import type { PageDoc } from "../types";

function fakeEditor(): PageEditor & { page: PageDoc } {
  const page: PageDoc = { path: "index.html", title: "T", blocks: "<!-- wp:paragraph -->\n<p>Hi</p>\n<!-- /wp:paragraph -->", css: "", js: "" };
  return {
    page,
    getPage: () => page,
    updateBlockMarkup: (m) => { page.blocks = m; },
    injectPageCss: (css) => { page.css = css; },
    injectPageJs: (js) => { page.js = js; },
  };
}
const call = (name: string, args: unknown) =>
  ({ id: "c1", type: "function" as const, function: { name, arguments: JSON.stringify(args) } });

describe("AI tool dispatch", () => {
  it("exposes the four page tools", () => {
    expect(PAGE_TOOLS.map((t) => t.function.name)).toEqual([
      "get_current_page_blocks", "update_block_markup", "inject_page_css", "inject_page_js",
    ]);
  });
  it("dispatches get/update/css/js against the editor", () => {
    const ed = fakeEditor();
    expect(JSON.parse(dispatchToolCall(call("get_current_page_blocks", {}), ed)).title).toBe("T");
    expect(JSON.parse(dispatchToolCall(call("update_block_markup", { markup: "NEW" }), ed)).ok).toBe(true);
    expect(ed.page.blocks).toBe("NEW");
    dispatchToolCall(call("inject_page_css", { css: "p{}" }), ed);
    dispatchToolCall(call("inject_page_js", { js: "x()" }), ed);
    expect(ed.page.css).toBe("p{}");
    expect(ed.page.js).toBe("x()");
  });
  it("rejects the legacy block_index contract without changing the page", () => {
    const ed = fakeEditor();
    const original = ed.page.blocks;
    const result = JSON.parse(dispatchToolCall(
      call("update_block_markup", { markup: "<p>only one block</p>", block_index: 0 }), ed,
    ));
    expect(result.error).toMatch(/complete page block markup/);
    expect(ed.page.blocks).toBe(original);
  });
  it("returns errors (not throws) for bad args / unknown tools", () => {
    const ed = fakeEditor();
    expect(JSON.parse(dispatchToolCall(call("update_block_markup", {}), ed)).error).toMatch(/markup/);
    expect(JSON.parse(dispatchToolCall(call("nope", {}), ed)).error).toMatch(/unknown tool/);
    const bad = { id: "x", type: "function" as const, function: { name: "inject_page_css", arguments: "{bad" } };
    expect(JSON.parse(dispatchToolCall(bad, ed)).error).toMatch(/JSON/);
  });
  it("runs the chat tool loop to a final answer", async () => {
    const replies = [
      { choices: [{ message: { role: "assistant", content: null,
        tool_calls: [call("inject_page_css", { css: "h1{color:red}" })] } }] },
      { choices: [{ message: { role: "assistant", content: "Done — heading is red." } }] },
    ];
    let i = 0;
    const fn = vi.fn(async () => new Response(JSON.stringify(replies[i++]), { status: 200 }));
    const ai = new AiClient({ baseUrl: "http://localhost:1234/v1", model: "local" }, fn);
    const ed = fakeEditor();
    const result = await ai.runWithTools("make heading red", ed);
    expect(result.text).toContain("Done");
    expect(result.toolCallsExecuted).toBe(1);
    expect(ed.page.css).toBe("h1{color:red}");
    const [url, init] = fn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://localhost:1234/v1/chat/completions");
    expect(JSON.parse(init.body as string).tools).toHaveLength(4);
    // tool result was fed back
    const second = JSON.parse((fn.mock.calls[1] as unknown as [string, RequestInit])[1].body as string) as
      { messages: Array<{ role: string }> };
    expect(second.messages.some((m) => m.role === "tool")).toBe(true);
  });
});

describe("MCP JSON-RPC / SSE", () => {
  it("parses SSE events incl. multi-line data and [DONE]", () => {
    const body = [
      ": comment",
      "event: message",
      'data: {"jsonrpc":"2.0","id":1,"result":{"ok":true}}',
      "",
      'data: {"jsonrpc":"2.0","id":2,',
      'data: "result":{"tools":[]}}',
      "",
      "data: [DONE]",
      "",
    ].join("\n");
    const msgs = parseSseMessages(body);
    expect(msgs).toHaveLength(2);
    expect((msgs[0]!.result as { ok: boolean }).ok).toBe(true);
    expect(msgs[1]!.id).toBe(2);
  });
  it("incremental SseParser handles split chunks", () => {
    const p = new SseParser();
    expect(p.push('data: {"jsonrpc":"2.0","id":1,"result":1}\n')).toHaveLength(0);
    expect(p.push("\n")).toHaveLength(1);
  });
  it("HTTP transport: initialize + tools/list + tools/call over SSE replies", async () => {
    const seen: string[] = [];
    const fn = vi.fn(async (_url: string, init?: RequestInit) => {
      const req = JSON.parse(init?.body as string) as { id?: number; method: string };
      seen.push(req.method);
      const results: Record<string, unknown> = {
        initialize: { protocolVersion: "2025-03-26", serverInfo: { name: "s", version: "1" } },
        "tools/list": { tools: [{ name: "echo", description: "echo", inputSchema: { type: "object" } }] },
        "tools/call": { content: [{ type: "text", text: "hello" }] },
      };
      if (req.id === undefined) return new Response(null, { status: 202 });
      const payload = JSON.stringify({ jsonrpc: "2.0", id: req.id, result: results[req.method] });
      return new Response(`event: message\ndata: ${payload}\n\n`,
        { status: 200, headers: { "Content-Type": "text/event-stream", "Mcp-Session-Id": "sess1" } });
    });
    const client = new McpClient(new HttpMcpTransport(
      { id: "s1", name: "S", transport: "http", url: "http://localhost:9999/mcp" }, fn));
    const info = await client.initialize();
    expect(info.serverInfo?.name).toBe("s");
    const tools = await client.listTools();
    expect(tools[0]!.name).toBe("echo");
    const result = await client.callTool("echo", { x: 1 });
    expect(McpClient.resultToText(result)).toBe("hello");
    expect(seen).toEqual(["initialize", "notifications/initialized", "tools/list", "tools/call"]);
    const aiTools = await client.toAiTools("s1");
    expect(aiTools[0]!.function.name).toBe("mcp__s1__echo");
    expect(McpClient.parseAiToolName("mcp__s1__echo")).toEqual({ serverId: "s1", tool: "echo" });
  });
  it("stdio is desktop-only (hidden on Android)", () => {
    const stdio = { id: "a", name: "A", transport: "stdio" as const, command: "srv" };
    const http = { id: "b", name: "B", transport: "http" as const, url: "http://x" };
    expect(mcpTransportAvailable(stdio, true)).toBe(true);
    expect(mcpTransportAvailable(stdio, false)).toBe(false);
    expect(visibleMcpServers([stdio, http], false)).toEqual([http]);
    expect(() => McpClient.forServer(stdio, { isDesktop: false })).toThrow(/desktop-only/);
  });
});

describe("storage", () => {
  it("settings save strips secret-shaped fields", async () => {
    const kv = new MemoryStore();
    const app = new AppStorage(kv);
    await app.saveSettings({
      githubClientId: "cid",
      ai: { baseUrl: "http://x/v1", model: "m", apiKey: "SHOULD-NOT-PERSIST" },
    } as never);
    const saved = await app.getSettings();
    expect(saved.githubClientId).toBe("cid");
    expect(JSON.stringify(saved)).not.toContain("SHOULD-NOT-PERSIST");
  });
  it("site profiles + drafts round-trip", async () => {
    const app = new AppStorage(new MemoryStore());
    await app.saveSiteProfile({ id: "1", name: "Site", owner: "o", repo: "r", branch: "main" });
    expect(await app.listSiteProfiles()).toHaveLength(1);
    await app.saveDraft("1", { path: "index.html", title: "T", blocks: "B" });
    expect((await app.getDraft("1", "index.html"))?.blocks).toBe("B");
    await app.deleteSiteProfile("1");
    expect(await app.listSiteProfiles()).toHaveLength(0);
  });
  it("secret stores: memory fallback + Tauri command delegation", async () => {
    const mem = new MemorySecretStore();
    await mem.set("k", "v");
    expect(await mem.get("k")).toBe("v");
    await mem.delete("k");
    expect(await mem.get("k")).toBeUndefined();
    const invoke = vi.fn(async (cmd: string) => (cmd === "secret_get" ? "from-keyring" : undefined));
    const tauri = new TauriSecretStore(invoke);
    expect(await tauri.get("github_token")).toBe("from-keyring");
    await tauri.set("github_token", "tok");
    expect(invoke).toHaveBeenCalledWith("secret_set", { key: "github_token", value: "tok" });
  });
});

describe("playground blueprint", () => {
  it("auto-admin const, auto-login, pretty permalinks, patched core mount", () => {
    const bp = buildBlueprint({ patchedCoreZipUrl: "https://example.com/core.zip", siteTitle: "Mine" });
    const steps = bp.steps.map((s) => s.step);
    // No installWordPress/installSqliteIntegration steps exist in
    // @wp-playground/blueprints 3.1.71; runtime handles install+SQLite.
    expect(steps).toEqual(["defineWpConfigConsts", "unzip", "login", "setSiteOptions", "runPHP"]);
    const consts = bp.steps.find((s) => s.step === "defineWpConfigConsts");
    expect(consts?.consts).toEqual({ STANPRESS_AUTO_ADMIN: true });
    const php = bp.steps.find((s) => s.step === "runPHP");
    expect(String(php?.code)).toContain("/%postname%/");
    expect(bp.preferredVersions).toEqual({ php: "8.5", wp: "7.2" });
  });
  it("client options default to OPFS mount persistence", () => {
    const opts = buildClientOptions({});
    // Fixed scope + explicit bundled remoteUrl: OPFS is origin+scope
    // keyed, so both must be stable across launches (round 3 spike).
    expect(opts.scope).toBe("stanpress-beyond");
    const bundled = buildClientOptions(
      {},
      { remoteUrl: "http://127.0.0.1:5400/remote.html", hasPersistedSite: true },
    );
    expect(bundled.remoteUrl).toBe("http://127.0.0.1:5400/remote.html");
    expect(bundled.scope).toBe("stanpress-beyond");
    expect(opts.mounts?.[0]).toMatchObject({ mountpoint: "/wordpress", device: { type: "opfs" } });
    expect(opts.wordpressInstallMode).toBe("download-and-install");
    expect(buildClientOptions({}, { hasPersistedSite: true }).wordpressInstallMode)
      .toBe("install-from-existing-files-if-needed");
    expect(buildClientOptions({}, { persist: false }).mounts).toBeUndefined();
  });
});

import { describe, expect, it } from "vitest";
import { hotlinkUrl, sanitizeIaFilename } from "../ia";
import { buildUploaderQuery } from "../iaBrowse";
import { validatePushFiles } from "../github";
import { importEntries, isSecretFilename } from "../localSite";
import { blocksToStaticHtml } from "../transform";
import { AppStorage } from "../storage";

describe("bug hunt 2026-12-19 regressions", () => {
  it("IA filename traversal is rejected", () => {
    expect(() => sanitizeIaFilename("../../victim/file")).toThrow(/Unsafe/);
    expect(() => hotlinkUrl("my-item", "..")).toThrow(/Unsafe/);
    expect(hotlinkUrl("my-item", "a b.mp4")).toContain("a%20b.mp4");
  });
  it("advancedsearch search cannot break out of uploader scope", () => {
    const q = buildUploaderQuery("me@example.com", "x) OR (uploader:*");
    expect(q).not.toContain("OR (uploader");
    expect(q.startsWith('uploader:"me@example.com"')).toBe(true);
  });
  it("push validation rejects backslash/dot/git paths", () => {
    for (const path of ["..\\evil", "a//b", "./a", "a/./b", ".git/config"]) {
      expect(validatePushFiles([{ path, content: "x" }]).ok, path).toBe(false);
    }
  });
  it("credential files never import", () => {
    expect(isSecretFilename(".env")).toBe(true);
    const r = importEntries([
      { path: "index.html", bytes: new TextEncoder().encode("<h1>x</h1>") },
      { path: ".env", bytes: new TextEncoder().encode("SECRET=1") },
    ]);
    expect(r.files.map((f) => f.path)).toEqual(["index.html"]);
    expect(r.notices.join(" ")).toMatch(/credential/);
  });
  it("Latin-1 text keeps exact bytes via base64 fallback", () => {
    const bytes = new Uint8Array([0x63, 0x61, 0x66, 0xe9]); // café Latin-1
    const r = importEntries([
      { path: "index.html", bytes: new TextEncoder().encode("<h1>x</h1>") },
      { path: "note.txt", bytes },
    ]);
    expect(r.files.find((f) => f.path === "note.txt")?.base64).toBeTruthy();
  });
  it("css/js cannot break out of style/script on export", () => {
    const html = blocksToStaticHtml("<p>x</p>", { title: "t", css: "a{}</style><script>alert(1)</script>", js: 'var s="</script>";' });
    expect(html).not.toContain("</style><script>alert");
    expect(html).toContain("<\\/script>");
  });
  it("settings deep-scrub removes MCP authorization/env secrets", async () => {
    const store = new Map<string, unknown>();
    const kv = { backend: "test", get: async (k: string) => store.get(k), set: async (k: string, v: unknown) => { store.set(k, v); }, delete: async (k: string) => { store.delete(k); } };
    const s = new AppStorage(kv as never);
    await s.saveSettings({ mcpServers: [{ headers: { Authorization: "Bearer sekrit" }, env: { API_KEY: "sekrit2" } }] } as never);
    expect(JSON.stringify(store.get("settings"))).not.toContain("sekrit");
  });
});

import { describe, expect, it } from "vitest";
import { formatMcpArgs, parseMcpArgs, safeMcpServerForExport, type UiMcpServer } from "../model";

const server: UiMcpServer = {
  id: "server-1", name: "site tools", transport: "stdio", url: "", command: "node",
  args: '"/home/user/My Site/server.mjs" --mode safe', cwd: "/home/user/My Site",
  authToken: "super-secret-token", enabled: true,
};

describe("MCP settings handling", () => {
  it("preserves quoted stdio arguments across parse/format", () => {
    const args = parseMcpArgs(server.args);
    expect(args).toEqual(["/home/user/My Site/server.mjs", "--mode", "safe"]);
    expect(parseMcpArgs(formatMcpArgs(args))).toEqual(args);
  });

  it("keeps credentials out of exported server configuration", () => {
    const safe = safeMcpServerForExport({
      ...server,
      url: "https://user:pass@example.test/mcp?access_token=secret&mode=read",
      headers: { Authorization: "Bearer another-secret" },
    } as UiMcpServer & { headers: Record<string, string> });
    expect(JSON.stringify(safe)).not.toContain("super-secret-token");
    expect(JSON.stringify(safe)).not.toContain("another-secret");
    expect(JSON.stringify(safe)).not.toContain("user:pass");
    expect(JSON.stringify(safe)).not.toContain("access_token");
    expect(safe).toMatchObject({ name: "site tools", transport: "stdio", enabled: true });
    expect(safe.args).toBeUndefined();
  });
});

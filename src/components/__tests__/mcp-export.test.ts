import { describe, expect, it } from "vitest";
import { safeMcpServerForExport, type UiMcpServer } from "../model";

describe("safeMcpServerForExport", () => {
  it("retains ordinary endpoint settings while removing embedded credentials", () => {
    const server: UiMcpServer = {
      id: "mcp", name: "remote", transport: "http",
      url: "https://user:pass@example.test/mcp?token=secret&region=west",
      command: "", args: "--token super-secret", cwd: "/tmp/site",
      authToken: "secret-bearer", enabled: true,
    };
    const exported = safeMcpServerForExport(server);
    expect(exported.url).toBe("https://example.test/mcp?region=west");
    expect(exported.args).toBeUndefined();
    expect(exported.cwd).toBe("/tmp/site");
    expect(JSON.stringify(exported)).not.toMatch(/secret|pass|token/i);
  });
});

import { describe, expect, it, vi } from "vitest";
import { runPhpOnClient } from "../playground";

describe("runPhpOnClient (v0.1.5 device bug)", () => {
  it("calls client.run({code}), never the nonexistent runPHP", async () => {
    // Comlink-style proxy: ANY property is a function, which is why
    // typeof client.runPHP passed on device and then died worker-side
    // with "Cannot read properties of undefined (reading 'apply')".
    const calls: Array<[string, unknown]> = [];
    const client: any = new Proxy({}, {
      get: (_t, prop) => async (arg: unknown) => {
        calls.push([String(prop), arg]);
        return { text: '{"imported":205}', exitCode: 0, errors: "" };
      },
    });
    const out = await runPhpOnClient(client, "<?php echo 1;");
    expect(out).toBe('{"imported":205}');
    expect(calls).toEqual([["run", { code: "<?php echo 1;", usePrimaryPhp: true }]]);
  });
  it("decodes bytes when text getter does not survive the proxy", async () => {
    const client = { run: vi.fn(async () => ({ bytes: new TextEncoder().encode("ok"), exitCode: 0 })) };
    expect(await runPhpOnClient(client as any, "<?php")).toBe("ok");
  });
  it("throws with stderr on non-zero PHP exit", async () => {
    const client = { run: vi.fn(async () => ({ text: "", exitCode: 1, errors: "Fatal error: boom" })) };
    await expect(runPhpOnClient(client as any, "<?php")).rejects.toThrow(/exit 1.*boom/);
  });
});

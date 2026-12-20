import { describe, expect, it, vi } from "vitest";
import {
  clearPendingDeviceFlow,
  isTerminalOutcome,
  loadPendingDeviceFlow,
  pendingSecondsLeft,
  savePendingDeviceFlow,
  type KeyValueStorage,
  type PendingDeviceFlow,
} from "../deviceFlowSession";
import { isOpenableExternalUrl, openExternalUrl } from "../externalLink";

function memoryStorage(): KeyValueStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
  };
}

const pending = (over: Partial<PendingDeviceFlow> = {}): PendingDeviceFlow => ({
  deviceCode: "dc-123",
  userCode: "ABCD-1234",
  verificationUri: "https://github.com/login/device",
  clientId: "Ov23test",
  expiresAt: 1_000_000,
  intervalSeconds: 5,
  ...over,
});

describe("pending device flow persistence (background/relaunch resume)", () => {
  it("round-trips a pending flow so polling can resume after relaunch", () => {
    const storage = memoryStorage();
    savePendingDeviceFlow(pending(), storage);
    expect(loadPendingDeviceFlow(900_000, storage)).toEqual(pending());
    expect(pendingSecondsLeft(pending(), 900_000)).toBe(100);
  });

  it("expired flows are cleared and not resumed", () => {
    const storage = memoryStorage();
    savePendingDeviceFlow(pending(), storage);
    expect(loadPendingDeviceFlow(1_000_001, storage)).toBeNull();
    expect(storage.map.size).toBe(0);
  });

  it("malformed entries are cleared, defaults fill missing fields", () => {
    const storage = memoryStorage();
    storage.setItem("stanpress-beyond:pending-device-flow", "{nope");
    expect(loadPendingDeviceFlow(0, storage)).toBeNull();
    storage.setItem(
      "stanpress-beyond:pending-device-flow",
      JSON.stringify({ deviceCode: "dc", userCode: "WXYZ-9999", expiresAt: 5000 }),
    );
    const loaded = loadPendingDeviceFlow(1000, storage);
    expect(loaded?.verificationUri).toBe("https://github.com/login/device");
    expect(loaded?.intervalSeconds).toBe(5);
  });

  it("clear removes the session (terminal states)", () => {
    const storage = memoryStorage();
    savePendingDeviceFlow(pending(), storage);
    clearPendingDeviceFlow(storage);
    expect(loadPendingDeviceFlow(0, storage)).toBeNull();
  });

  it("only authorized/denied/expired are terminal; pending and transient errors keep waiting", () => {
    expect(isTerminalOutcome("authorized")).toBe(true);
    expect(isTerminalOutcome("denied")).toBe(true);
    expect(isTerminalOutcome("expired")).toBe(true);
    expect(isTerminalOutcome("pending")).toBe(false);
    expect(isTerminalOutcome("transient-error")).toBe(false);
  });
});

describe("external link opener (Android WebView dead-anchor fix)", () => {
  it("uses the validated Rust open_external command inside Tauri", async () => {
    const invoke = vi.fn(async () => undefined);
    await expect(
      openExternalUrl("https://github.com/login/device", { tauri: true, invoke }),
    ).resolves.toBe(true);
    expect(invoke).toHaveBeenCalledWith("open_external", {
      url: "https://github.com/login/device",
    });
  });

  it("falls back to window.open in a plain browser, false when blocked", async () => {
    await expect(
      openExternalUrl("https://archive.org/account/s3.php", {
        tauri: false,
        webOpen: () => ({}),
      }),
    ).resolves.toBe(true);
    await expect(
      openExternalUrl("https://archive.org/account/s3.php", {
        tauri: false,
        webOpen: () => null,
      }),
    ).resolves.toBe(false);
  });

  it("rejects non-http(s)/mailto and smuggled URLs without invoking", async () => {
    const invoke = vi.fn(async () => undefined);
    for (const bad of ["javascript:alert(1)", "file:///etc/passwd", "https://exa mple.com", ""]) {
      await expect(openExternalUrl(bad, { tauri: true, invoke })).resolves.toBe(false);
    }
    expect(invoke).not.toHaveBeenCalled();
    expect(isOpenableExternalUrl("mailto:a@b.example")).toBe(true);
  });

  it("opener failure returns false for copy-URL fallback, never throws", async () => {
    await expect(
      openExternalUrl("https://github.com/login/device", {
        tauri: true,
        invoke: async () => {
          throw new Error("no browser");
        },
      }),
    ).resolves.toBe(false);
  });
});

import { afterEach, describe, expect, it, vi } from "vitest";

const { nativeFetchMock } = vi.hoisted(() => ({ nativeFetchMock: vi.fn() }));
vi.mock("@tauri-apps/plugin-http", () => ({ fetch: nativeFetchMock }));

type InvokeArgs = Record<string, unknown>;

async function setup(fetchImpl: typeof fetch = async () => new Response("<ListAllMyBucketsResult/>", { status: 200 })) {
  vi.resetModules();
  nativeFetchMock.mockReset();
  nativeFetchMock.mockImplementation(fetchImpl);
  const secrets = new Map<string, string>();
  const invoke = vi.fn(async (command: string, args: InvokeArgs = {}) => {
    const key = String(args.key ?? "");
    if (command === "secret_get") return secrets.get(key) ?? null;
    if (command === "secret_set") {
      secrets.set(key, String(args.value ?? ""));
      return undefined;
    }
    if (command === "secret_delete") return secrets.delete(key);
    throw new Error(`Unexpected Tauri command: ${command}`);
  });
  const internals = { invoke };
  Object.defineProperty(window, "__TAURI_INTERNALS__", {
    configurable: true,
    value: internals,
  });
  if (globalThis !== window) {
    Object.defineProperty(globalThis, "__TAURI_INTERNALS__", {
      configurable: true,
      value: internals,
    });
  }
  const { iaAdapter } = await import("../libAdapter");
  return { iaAdapter, secrets, invoke };
}

afterEach(() => {
  nativeFetchMock.mockReset();
  Reflect.deleteProperty(window, "__TAURI_INTERNALS__");
  if (globalThis !== window) Reflect.deleteProperty(globalThis, "__TAURI_INTERNALS__");
});

describe("Internet Archive credential lifecycle", () => {
  it("validates before saving, restores and verifies, then removes both keys on disconnect", async () => {
    const { iaAdapter, secrets, invoke } = await setup();
    const connected = await iaAdapter.connectSession({
      email: "stanley@example.com",
      keys: { access: "  ACCESS-KEY  ", secret: "  SECRET-KEY  " },
    });

    expect(connected.validation).toBe("verified");
    expect(secrets.get("ia_access")).toBe("ACCESS-KEY");
    expect(secrets.get("ia_secret")).toBe("SECRET-KEY");
    expect(invoke.mock.calls.some(([command]) => command === "settings_save")).toBe(false);

    const restored = await iaAdapter.restoreSavedSession("stanley@example.com");
    expect(restored).toMatchObject({ email: "stanley@example.com", validation: "pending" });
    const revalidated = await iaAdapter.verifySession(restored!);
    expect(revalidated?.validation).toBe("verified");

    await iaAdapter.disconnect();
    expect(secrets.has("ia_access")).toBe(false);
    expect(secrets.has("ia_secret")).toBe(false);
  });

  it("does not save keys rejected by Internet Archive", async () => {
    const { iaAdapter, secrets } = await setup(async () => new Response("denied", { status: 403 }));
    await expect(iaAdapter.connectSession({
      email: "stanley@example.com",
      keys: { access: "ACCESS-KEY", secret: "WRONG-KEY" },
    })).rejects.toThrow(/rejected/i);
    expect(secrets.size).toBe(0);
  });

  it("does not save unverified keys when the validation request cannot reach archive.org", async () => {
    const { iaAdapter, secrets } = await setup(async () => {
      throw new TypeError("fetch failed");
    });
    await expect(iaAdapter.connectSession({
      email: "stanley@example.com",
      keys: { access: "ACCESS-KEY", secret: "SECRET-KEY" },
    })).rejects.toThrow(/could not verify/i);
    expect(secrets.size).toBe(0);
  });

  it("requires persistent app secret storage instead of browser-only memory storage", async () => {
    vi.resetModules();
    nativeFetchMock.mockReset();
    nativeFetchMock.mockImplementation(async () => new Response("<ListAllMyBucketsResult/>", { status: 200 }));
    const { iaAdapter } = await import("../libAdapter");
    await expect(iaAdapter.connectSession({
      email: "stanley@example.com",
      keys: { access: "ACCESS-KEY", secret: "SECRET-KEY" },
    })).rejects.toThrow(/secure app credential storage/i);
    expect(nativeFetchMock).not.toHaveBeenCalled();
  });

  it("clears an incomplete pair rather than restoring half a credential", async () => {
    const { iaAdapter, secrets } = await setup();
    secrets.set("ia_access", "ACCESS-KEY");
    expect(await iaAdapter.restoreSavedSession("stanley@example.com")).toBeNull();
    expect(secrets.size).toBe(0);
  });
});

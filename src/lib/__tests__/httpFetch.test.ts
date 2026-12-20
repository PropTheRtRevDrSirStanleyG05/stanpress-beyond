import { describe, expect, it, vi } from "vitest";
import { createHttpFetch, normalizeFetchError } from "../httpFetch";
import { GitHubClient } from "../github";

const ok = () => new Response(JSON.stringify({ ok: true }), { status: 200 });

describe("httpFetch transport selection", () => {
  it("uses native HTTP inside Tauri (CORS-free device flow path)", async () => {
    const native = vi.fn(async () => ok());
    const web = vi.fn(async () => ok());
    const f = createHttpFetch({ tauri: true, loadNative: async () => native, webFetch: web });
    await f("https://github.com/login/device/code", { method: "POST" });
    expect(native).toHaveBeenCalledOnce();
    expect(web).not.toHaveBeenCalled();
  });

  it("falls back to web fetch outside Tauri (browser dev)", async () => {
    const native = vi.fn(async () => ok());
    const web = vi.fn(async () => ok());
    const f = createHttpFetch({ tauri: false, loadNative: async () => native, webFetch: web });
    await f("https://api.github.com/user");
    expect(web).toHaveBeenCalledOnce();
    expect(native).not.toHaveBeenCalled();
  });

  it("maps native string rejections to TypeError (existing offline taxonomy)", async () => {
    const f = createHttpFetch({
      tauri: true,
      loadNative: async () => async () => { throw "error sending request: dns error"; },
    });
    await expect(f("https://github.com/login/device/code")).rejects.toBeInstanceOf(TypeError);
    await expect(f("https://github.com/login/device/code")).rejects.toThrow(/dns error/);
  });

  it("maps aborted signal to AbortError", async () => {
    const c = new AbortController();
    c.abort();
    const f = createHttpFetch({
      tauri: true,
      loadNative: async () => async () => { throw "request canceled"; },
    });
    await expect(f("https://api.github.com/user", { signal: c.signal }))
      .rejects.toMatchObject({ name: "AbortError" });
  });

  it("normalizeFetchError passes TypeError through unchanged", () => {
    const e = new TypeError("Failed to fetch");
    expect(normalizeFetchError(e)).toBe(e);
  });
});

describe("GitHub device flow request shape (GitHub docs)", () => {
  it("POSTs client_id+scope form-encoded with Accept: application/json", async () => {
    let seenUrl = "";
    let seenInit: RequestInit | undefined;
    const gh = new GitHubClient({
      fetchFn: async (u, i) => {
        seenUrl = u; seenInit = i;
        return new Response(JSON.stringify({
          device_code: "dc", user_code: "ABCD-1234",
          verification_uri: "https://github.com/login/device",
          expires_in: 900, interval: 5,
        }), { status: 200, headers: { "content-type": "application/json" } });
      },
    });
    const r = await gh.requestDeviceCode("Ov23liNmhEnKEPlZhkzi", "repo");
    expect(r.userCode).toBe("ABCD-1234");
    expect(seenUrl).toBe("https://github.com/login/device/code");
    expect(seenInit?.method).toBe("POST");
    expect((seenInit?.headers as Record<string, string>).Accept).toBe("application/json");
    expect((seenInit?.headers as Record<string, string>)["Content-Type"])
      .toBe("application/x-www-form-urlencoded");
    const body = new URLSearchParams(String(seenInit?.body));
    expect(body.get("client_id")).toBe("Ov23liNmhEnKEPlZhkzi");
    expect(body.get("scope")).toBe("repo");
  });
});

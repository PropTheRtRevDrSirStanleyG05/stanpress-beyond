// StanPress Beyond by STANBEYOND — external HTTP transport (GPLv2+)
//
// Why this exists (real-device bug, v0.1.0 Android): the WebView's global
// fetch() is subject to CORS. github.com/login/device/code sends no CORS
// headers, so "Get my code" failed with a network error on Android even
// though the same request works from curl/desktop browsers. Every external
// API call (GitHub device flow + api.github.com, Internet Archive,
// WordPress.org hub, BYOK AI endpoints, MCP HTTP/SSE endpoints) must go
// through Tauri's native HTTP plugin (tauri-plugin-http, reqwest in Rust)
// when running in the app — native requests are not CORS-bound. In a plain
// browser (dev/QA) we fall back to global fetch, where CORS still applies
// but that surface is not shipped.
//
// Capability scope lives in src-tauri/capabilities/default.json
// ("http:default"). GitHub/IA/WordPress.org/localhost are listed narrowly;
// BYOK AI and MCP endpoints are user-configured arbitrary HTTPS hosts, so
// the scope also allows https://** — that breadth is required for those
// user-chosen endpoints and is documented there. Plain http stays limited
// to localhost/127.0.0.1 (local MCP/AI servers).
import type { FetchFn } from "./types";

export function isTauriRuntime(): boolean {
  return typeof globalThis !== "undefined" &&
    "__TAURI_INTERNALS__" in (globalThis as Record<string, unknown>);
}

type NativeFetch = (input: string, init?: RequestInit) => Promise<Response>;

let nativeFetchPromise: Promise<NativeFetch> | null = null;

async function loadNativeFetch(): Promise<NativeFetch> {
  if (!nativeFetchPromise) {
    nativeFetchPromise = import("@tauri-apps/plugin-http").then(
      (m) => m.fetch as NativeFetch,
    );
  }
  return nativeFetchPromise;
}

/** Test hook: forget the cached native fetch loader. */
export function resetNativeFetchCache(): void {
  nativeFetchPromise = null;
}

/**
 * Normalize transport failures to the shape callers already handle:
 * global fetch rejects with TypeError("Failed to fetch") on network/CORS
 * failure and DOMException AbortError on abort. tauri-plugin-http rejects
 * with a string/Error from Rust. Map both so existing error taxonomy
 * (offline vs aborted vs HTTP status) keeps working unchanged.
 */
export function normalizeFetchError(err: unknown, signal?: AbortSignal | null): unknown {
  if (signal?.aborted) {
    return typeof DOMException !== "undefined"
      ? new DOMException("The operation was aborted.", "AbortError")
      : Object.assign(new Error("The operation was aborted."), { name: "AbortError" });
  }
  if (err instanceof TypeError) return err;
  if (err && typeof err === "object" && (err as { name?: string }).name === "AbortError") return err;
  const message = err instanceof Error ? err.message : String(err);
  return new TypeError(message || "Failed to fetch");
}

export interface HttpFetchDeps {
  /** Override runtime detection (tests). */
  tauri?: boolean;
  /** Override native fetch loader (tests). */
  loadNative?: () => Promise<NativeFetch>;
  /** Override browser fallback (tests). */
  webFetch?: FetchFn;
}

/** Build a FetchFn that prefers native HTTP inside Tauri. */
export function createHttpFetch(deps: HttpFetchDeps = {}): FetchFn {
  return async (input: string, init?: RequestInit): Promise<Response> => {
    const inTauri = deps.tauri ?? isTauriRuntime();
    try {
      if (inTauri) {
        const native = deps.loadNative ? await deps.loadNative() : await loadNativeFetch();
        return await native(input, init);
      }
      const web = deps.webFetch ?? ((u: string, i?: RequestInit) => fetch(u, i));
      return await web(input, init);
    } catch (err) {
      throw normalizeFetchError(err, init?.signal);
    }
  };
}

/** Default external-HTTP fetch for every API client in the app. */
export const httpFetch: FetchFn = createHttpFetch();

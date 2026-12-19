// Persistence abstraction. GPLv2+.
//
// Non-secret data (settings, site profiles, drafts): Tauri plugin-store when
// running in the desktop/Android shell, localStorage in browser QA.
// Secrets (GitHub token, IA keys, AI API key): NEVER in localStorage or the
// plain store — delegated to Tauri commands `secret_get` / `secret_set` /
// `secret_delete` (Rust side: OS keyring / encrypted store). In browser QA
// (no Tauri) secrets live in an in-memory Map only and vanish on reload;
// that fallback exists for UI testing and must not ship as a storage path.
import type { AppSettings, PageDoc, SiteProfile } from "./types";
import type { TauriInvoke } from "./mcp";

export interface KeyValueStore {
  get<T>(key: string): Promise<T | undefined>;
  set<T>(key: string, value: T): Promise<void>;
  delete(key: string): Promise<void>;
  readonly backend: string;
}

export class LocalStorageStore implements KeyValueStore {
  readonly backend = "localStorage";
  constructor(private prefix = "stanpress-beyond:") {}
  private ls(): Storage {
    const ls = (globalThis as { localStorage?: Storage }).localStorage;
    if (!ls) throw new Error("localStorage unavailable in this environment.");
    return ls;
  }
  async get<T>(key: string): Promise<T | undefined> {
    const raw = this.ls().getItem(this.prefix + key);
    return raw === null ? undefined : (JSON.parse(raw) as T);
  }
  async set<T>(key: string, value: T): Promise<void> {
    this.ls().setItem(this.prefix + key, JSON.stringify(value));
  }
  async delete(key: string): Promise<void> { this.ls().removeItem(this.prefix + key); }
}

export class MemoryStore implements KeyValueStore {
  readonly backend = "memory";
  private map = new Map<string, unknown>();
  async get<T>(key: string): Promise<T | undefined> { return this.map.get(key) as T | undefined; }
  async set<T>(key: string, value: T): Promise<void> { this.map.set(key, value); }
  async delete(key: string): Promise<void> { this.map.delete(key); }
}

/**
 * Tauri plugin-store backend, loaded dynamically so browser QA and unit
 * tests never need the package. The specifier is intentionally indirect:
 * bundlers resolve it in the app build; here it is a guarded runtime import.
 */
export class TauriStore implements KeyValueStore {
  readonly backend = "tauri-plugin-store";
  private storePromise?: Promise<{
    get<T>(k: string): Promise<T | undefined>;
    set(k: string, v: unknown): Promise<void>;
    delete(k: string): Promise<boolean>;
    save(): Promise<void>;
  }>;
  constructor(private filename = "stanpress-beyond.json") {}
  private load() {
    this.storePromise ??= (async () => {
      const specifier = "@tauri-apps/plugin-store";
      const mod = (await import(/* @vite-ignore */ specifier)) as {
        load(path: string): Promise<never>;
      };
      return mod.load(this.filename) as never;
    })();
    return this.storePromise;
  }
  async get<T>(key: string): Promise<T | undefined> { return (await this.load()).get<T>(key); }
  async set<T>(key: string, value: T): Promise<void> {
    const s = await this.load(); await s.set(key, value); await s.save();
  }
  async delete(key: string): Promise<void> {
    const s = await this.load(); await s.delete(key); await s.save();
  }
}

/** True when running inside the Tauri webview. */
export function isTauri(): boolean {
  return typeof globalThis !== "undefined" &&
    "__TAURI_INTERNALS__" in (globalThis as Record<string, unknown>);
}

export function defaultStore(): KeyValueStore {
  if (isTauri()) return new TauriStore();
  try {
    if ((globalThis as { localStorage?: Storage }).localStorage) return new LocalStorageStore();
  } catch { /* sandboxed iframe */ }
  return new MemoryStore();
}

// ------------------------------------------------------------------ secrets
export interface SecretStore {
  get(key: string): Promise<string | undefined>;
  set(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
  readonly backend: string;
}

export const SECRET_KEYS = {
  githubToken: "github_token",
  iaAccess: "ia_access",
  iaSecret: "ia_secret",
  aiApiKey: "ai_api_key",
} as const;

/** Secrets via Rust commands secret_get/secret_set/secret_delete. */
export class TauriSecretStore implements SecretStore {
  readonly backend = "tauri-secret-commands";
  constructor(private invoke: TauriInvoke) {}
  async get(key: string): Promise<string | undefined> {
    const v = await this.invoke("secret_get", { key });
    return typeof v === "string" && v ? v : undefined;
  }
  async set(key: string, value: string): Promise<void> {
    await this.invoke("secret_set", { key, value });
  }
  async delete(key: string): Promise<void> {
    await this.invoke("secret_delete", { key });
  }
}

/** Browser-QA only: in-memory, gone on reload. Never persisted. */
export class MemorySecretStore implements SecretStore {
  readonly backend = "memory (browser QA only — not persisted)";
  private map = new Map<string, string>();
  async get(key: string): Promise<string | undefined> { return this.map.get(key); }
  async set(key: string, value: string): Promise<void> { this.map.set(key, value); }
  async delete(key: string): Promise<void> { this.map.delete(key); }
}

export function defaultSecretStore(invoke?: TauriInvoke): SecretStore {
  if (invoke && isTauri()) return new TauriSecretStore(invoke);
  return new MemorySecretStore();
}

// ------------------------------------------------------------- typed facade
export class AppStorage {
  constructor(private kv: KeyValueStore = defaultStore()) {}
  get backend(): string { return this.kv.backend; }

  async getSettings(): Promise<AppSettings> {
    return (await this.kv.get<AppSettings>("settings")) ?? {};
  }
  async saveSettings(settings: AppSettings): Promise<void> {
    // Defense in depth: strip anything secret-shaped before persisting.
    const { ...safe } = settings as Record<string, unknown>;
    for (const k of ["githubToken", "iaSecret", "aiApiKey", "password", "token"])
      delete safe[k];
    if (safe.ai && typeof safe.ai === "object") {
      const ai = { ...(safe.ai as Record<string, unknown>) };
      delete ai.apiKey;
      safe.ai = ai;
    }
    await this.kv.set("settings", safe);
  }

  async listSiteProfiles(): Promise<SiteProfile[]> {
    return (await this.kv.get<SiteProfile[]>("siteProfiles")) ?? [];
  }
  async saveSiteProfile(profile: SiteProfile): Promise<SiteProfile[]> {
    const all = await this.listSiteProfiles();
    const idx = all.findIndex((p) => p.id === profile.id);
    const stamped = { ...profile, updatedAt: new Date().toISOString() };
    if (idx >= 0) all[idx] = stamped; else all.push(stamped);
    await this.kv.set("siteProfiles", all);
    return all;
  }
  async deleteSiteProfile(id: string): Promise<SiteProfile[]> {
    const all = (await this.listSiteProfiles()).filter((p) => p.id !== id);
    await this.kv.set("siteProfiles", all);
    return all;
  }

  /** Local (no-GitHub) site file trees, keyed by site profile id. */
  async saveLocalSiteFiles(
    siteId: string,
    files: Array<{ path: string; content?: string; base64?: string }>,
  ): Promise<void> {
    await this.kv.set(`localSite:${siteId}`, files);
  }
  async getLocalSiteFiles(
    siteId: string,
  ): Promise<Array<{ path: string; content?: string; base64?: string }> | undefined> {
    return this.kv.get(`localSite:${siteId}`);
  }
  async deleteLocalSiteFiles(siteId: string): Promise<void> {
    await this.kv.delete(`localSite:${siteId}`);
  }

  /** Drafts keyed by site profile id + page path. */
  async saveDraft(siteId: string, page: PageDoc): Promise<void> {
    await this.kv.set(`draft:${siteId}:${page.path}`, page);
  }
  async getDraft(siteId: string, path: string): Promise<PageDoc | undefined> {
    return this.kv.get<PageDoc>(`draft:${siteId}:${path}`);
  }
  async deleteDraft(siteId: string, path: string): Promise<void> {
    await this.kv.delete(`draft:${siteId}:${path}`);
  }
}

// Persistence abstraction. GPLv2+.
//
// Non-secret data (settings, site profiles, drafts, local site files):
// Tauri plugin-store in the desktop/Android shell; IndexedDB in the
// browser (localStorage's ~5 MB quota is far too small for site file
// trees — legacy localStorage data is migrated into IndexedDB once).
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
  /** Optional batch write (one IndexedDB tx / one plugin-store save). */
  setMany?(entries: Array<[string, unknown]>): Promise<void>;
  deleteMany?(keys: string[]): Promise<void>;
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

/** Plain-language storage-full error (IndexedDB/localStorage quota). */
export class StorageQuotaError extends Error {
  readonly code = "storage_quota";
  constructor() {
    super(
      "This device's storage for StanPress is full, so that could not be saved for next time. Export a .zip of your site to keep it, then remove old local sites you no longer need.",
    );
    this.name = "StorageQuotaError";
  }
}

function isQuotaError(err: unknown): boolean {
  return (
    err instanceof Error &&
    (err.name === "QuotaExceededError" || /quota/i.test(err.message))
  );
}

/**
 * IndexedDB backend (browser). Hand-rolled over the raw IDB API —
 * the surface needed is three operations, so no dependency (the
 * usual `idb` wrapper would be one more pin for ~40 lines saved).
 * Values are stored structured-cloned, no JSON size ceiling beyond
 * the origin quota (typically hundreds of MB+).
 *
 * On first use, legacy `stanpress-beyond:*` localStorage entries are
 * migrated in (only where IndexedDB has no value yet) and the
 * localStorage copies removed, freeing the old quota.
 */
export class IndexedDbStore implements KeyValueStore {
  readonly backend = "indexedDB";
  private dbPromise?: Promise<IDBDatabase>;
  private migrated?: Promise<void>;
  constructor(
    private dbName = "stanpress-beyond",
    private storeName = "kv",
    private legacyPrefix = "stanpress-beyond:",
  ) {}

  private idb(): IDBFactory {
    const factory = (globalThis as { indexedDB?: IDBFactory }).indexedDB;
    if (!factory) throw new Error("IndexedDB unavailable in this environment.");
    return factory;
  }

  private db(): Promise<IDBDatabase> {
    this.dbPromise ??= new Promise((resolve, reject) => {
      const request = this.idb().open(this.dbName, 1);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(this.storeName)) {
          request.result.createObjectStore(this.storeName);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error("IndexedDB open failed."));
    });
    return this.dbPromise;
  }

  private async tx<T>(
    mode: IDBTransactionMode,
    run: (store: IDBObjectStore) => IDBRequest<T>,
  ): Promise<T> {
    const db = await this.db();
    return new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(this.storeName, mode);
      const request = run(transaction.objectStore(this.storeName));
      let result: T;
      request.onsuccess = () => { result = request.result; };
      request.onerror = () =>
        reject(isQuotaError(request.error) ? new StorageQuotaError() : request.error);
      transaction.oncomplete = () => resolve(result);
      transaction.onabort = () =>
        reject(isQuotaError(transaction.error) ? new StorageQuotaError() : (transaction.error ?? new Error("IndexedDB transaction aborted.")));
      transaction.onerror = () =>
        reject(isQuotaError(transaction.error) ? new StorageQuotaError() : transaction.error);
    });
  }

  private async txMulti(
    mode: IDBTransactionMode,
    run: (store: IDBObjectStore) => void,
  ): Promise<void> {
    const db = await this.db();
    return new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(this.storeName, mode);
      run(transaction.objectStore(this.storeName));
      transaction.oncomplete = () => resolve();
      transaction.onabort = () =>
        reject(isQuotaError(transaction.error) ? new StorageQuotaError() : (transaction.error ?? new Error("IndexedDB transaction aborted.")));
      transaction.onerror = () =>
        reject(isQuotaError(transaction.error) ? new StorageQuotaError() : transaction.error);
    });
  }

  async setMany(entries: Array<[string, unknown]>): Promise<void> {
    await this.migrateLegacy();
    try {
      await this.txMulti("readwrite", (store) => {
        for (const [k, v] of entries) store.put(v, k);
      });
    } catch (err) {
      throw isQuotaError(err) ? new StorageQuotaError() : err;
    }
  }
  async deleteMany(keys: string[]): Promise<void> {
    await this.migrateLegacy();
    await this.txMulti("readwrite", (store) => {
      for (const k of keys) store.delete(k);
    });
  }

  /** One-time legacy localStorage -> IndexedDB migration. */
  private migrateLegacy(): Promise<void> {
    this.migrated ??= (async () => {
      let ls: Storage | undefined;
      try {
        ls = (globalThis as { localStorage?: Storage }).localStorage;
      } catch {
        return; // sandboxed — nothing to migrate
      }
      if (!ls) return;
      const legacyKeys: string[] = [];
      for (let i = 0; i < ls.length; i++) {
        const key = ls.key(i);
        if (key?.startsWith(this.legacyPrefix)) legacyKeys.push(key);
      }
      for (const fullKey of legacyKeys) {
        const key = fullKey.slice(this.legacyPrefix.length);
        try {
          const existing = await this.tx("readonly", (s) => s.get(key));
          if (existing === undefined) {
            const raw = ls.getItem(fullKey);
            if (raw !== null) {
              let value: unknown;
              try { value = JSON.parse(raw); } catch { value = raw; }
              await this.tx("readwrite", (s) => s.put(value, key));
            }
          }
          ls.removeItem(fullKey);
        } catch {
          /* keep the localStorage copy if migration of this key failed */
        }
      }
    })();
    return this.migrated;
  }

  async get<T>(key: string): Promise<T | undefined> {
    await this.migrateLegacy();
    return this.tx<T | undefined>("readonly", (s) => s.get(key) as IDBRequest<T | undefined>);
  }
  async set<T>(key: string, value: T): Promise<void> {
    await this.migrateLegacy();
    try {
      await this.tx("readwrite", (s) => s.put(value, key));
    } catch (err) {
      throw isQuotaError(err) ? new StorageQuotaError() : err;
    }
  }
  async delete(key: string): Promise<void> {
    await this.migrateLegacy();
    await this.tx("readwrite", (s) => s.delete(key));
  }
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
  async setMany(entries: Array<[string, unknown]>): Promise<void> {
    const s = await this.load();
    for (const [k, v] of entries) await s.set(k, v);
    await s.save(); // one file rewrite for the whole batch, not per chunk
  }
  async deleteMany(keys: string[]): Promise<void> {
    const s = await this.load();
    for (const k of keys) await s.delete(k);
    await s.save();
  }
}

/** True when running inside the Tauri webview. */
export function isTauri(): boolean {
  return typeof globalThis !== "undefined" &&
    "__TAURI_INTERNALS__" in (globalThis as Record<string, unknown>);
}

export function defaultStore(): KeyValueStore {
  if (isTauri()) return new TauriStore();
  // Browser: IndexedDB (site trees outgrow localStorage quota fast);
  // localStorage only where IndexedDB is unavailable.
  if ((globalThis as { indexedDB?: IDBFactory }).indexedDB) return new IndexedDbStore();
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

export interface GitHubSessionProfile {
  login: string;
  name?: string;
  avatarUrl?: string;
  htmlUrl?: string;
}

export interface SavedGitHubSession {
  token: string;
  user: GitHubSessionProfile | null;
}

export const SECRET_KEYS = {
  githubToken: "github_token",
  githubUser: "github_user",
  iaAccess: "ia_access",
  iaSecret: "ia_secret",
  aiApiKey: "ai_api_key",
} as const;

/** GitHub credentials stay in SecretStore; profile data is cached there for offline app restarts. */
export class GitHubSessionStore {
  constructor(private secrets: SecretStore) {}

  async load(): Promise<SavedGitHubSession | null> {
    const token = await this.secrets.get(SECRET_KEYS.githubToken);
    if (!token?.trim()) return null;
    let user: GitHubSessionProfile | null = null;
    const rawUser = await this.secrets.get(SECRET_KEYS.githubUser);
    if (rawUser) {
      try {
        const parsed: unknown = JSON.parse(rawUser);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          const profile = parsed as Record<string, unknown>;
          if (typeof profile.login === "string" && profile.login.trim()) {
            user = {
              login: profile.login.trim(),
              ...(typeof profile.name === "string" && profile.name ? { name: profile.name } : {}),
              ...(typeof profile.avatarUrl === "string" && profile.avatarUrl ? { avatarUrl: profile.avatarUrl } : {}),
              ...(typeof profile.htmlUrl === "string" && profile.htmlUrl ? { htmlUrl: profile.htmlUrl } : {}),
            };
          }
        }
      } catch {
        // A stale/corrupt profile does not invalidate the saved credential.
      }
    }
    return { token, user };
  }

  async save(token: string, user: GitHubSessionProfile): Promise<void> {
    if (!token.trim() || !user.login.trim()) throw new Error("A GitHub token and profile are required.");
    const profile: GitHubSessionProfile = {
      login: user.login.trim(),
      ...(user.name ? { name: user.name } : {}),
      ...(user.avatarUrl ? { avatarUrl: user.avatarUrl } : {}),
      ...(user.htmlUrl ? { htmlUrl: user.htmlUrl } : {}),
    };
    await this.secrets.set(SECRET_KEYS.githubUser, JSON.stringify(profile));
    await this.secrets.set(SECRET_KEYS.githubToken, token);
  }

  async clear(): Promise<void> {
    const results = await Promise.allSettled([
      this.secrets.delete(SECRET_KEYS.githubToken),
      this.secrets.delete(SECRET_KEYS.githubUser),
    ]);
    const failure = results.find((result) => result.status === "rejected");
    if (failure?.status === "rejected") throw failure.reason;
  }
}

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

  /** Generic non-secret key/value (UI adapter state, SAF tree URIs). */
  async getValue<T>(key: string): Promise<T | undefined> { return this.kv.get<T>(key); }
  async setValue<T>(key: string, value: T): Promise<void> { await this.kv.set(key, value); }
  async deleteValue(key: string): Promise<void> { await this.kv.delete(key); }

  async getSettings(): Promise<AppSettings> {
    return (await this.kv.get<AppSettings>("settings")) ?? {};
  }
  async saveSettings(settings: AppSettings): Promise<void> {
    // Defense in depth: strip anything secret-shaped before persisting.
    const scrub = (v: unknown): unknown => {
      if (Array.isArray(v)) return v.map(scrub);
      if (v && typeof v === "object") {
        const out: Record<string, unknown> = {};
        for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
          if (/authorization|api[-_]?key|secret|token|password|credential/i.test(k)) continue;
          out[k] = scrub(val);
        }
        return out;
      }
      return v;
    };
    const safe = scrub(settings) as Record<string, unknown>;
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

  /**
   * Local (no-GitHub) site file trees, keyed by site profile id.
   * Stored CHUNKED (manifest + <=2M-char records) so an 800 MB site is
   * many small IndexedDB/plugin-store records, never one giant JSON
   * blob. No file-count/size limits; device quota is the only ceiling
   * and surfaces as StorageQuotaError in plain language.
   */
  private async kvSetMany(entries: Array<[string, unknown]>): Promise<void> {
    if (this.kv.setMany) return this.kv.setMany(entries);
    for (const [k, v] of entries) await this.kv.set(k, v);
  }
  private async kvDeleteMany(keys: string[]): Promise<void> {
    if (this.kv.deleteMany) return this.kv.deleteMany(keys);
    for (const k of keys) await this.kv.delete(k);
  }

  async saveLocalSiteFiles(
    siteId: string,
    files: Array<{ path: string; content?: string; base64?: string }>,
  ): Promise<void> {
    const CHUNK = 2_000_000;
    const manifest: Array<{ path: string; kind: "content" | "base64"; chunks: number }> = [];
    const entries: Array<[string, unknown]> = [];
    files.forEach((f, i) => {
      const kind = f.base64 !== undefined ? "base64" : "content";
      const data = (kind === "base64" ? f.base64 : f.content) ?? "";
      const chunks = Math.max(1, Math.ceil(data.length / CHUNK));
      manifest.push({ path: f.path, kind, chunks });
      for (let j = 0; j < chunks; j++) {
        entries.push([`localSite:${siteId}:chunk:${i}:${j}`, data.slice(j * CHUNK, (j + 1) * CHUNK)]);
      }
    });
    const previous = await this.localSiteChunkKeys(siteId);
    entries.push([`localSite:${siteId}`, { version: 2, files: manifest }]);
    await this.kvSetMany(entries);
    const stale = previous.filter((k) => !entries.some(([ek]) => ek === k));
    if (stale.length) await this.kvDeleteMany(stale);
  }

  private async localSiteChunkKeys(siteId: string): Promise<string[]> {
    const raw = await this.kv.get<unknown>(`localSite:${siteId}`);
    if (!raw || Array.isArray(raw) || typeof raw !== "object") return [];
    const files = (raw as { files?: Array<{ chunks: number }> }).files ?? [];
    const keys: string[] = [];
    files.forEach((f, i) => {
      for (let j = 0; j < f.chunks; j++) keys.push(`localSite:${siteId}:chunk:${i}:${j}`);
    });
    return keys;
  }

  async getLocalSiteFiles(
    siteId: string,
  ): Promise<Array<{ path: string; content?: string; base64?: string }> | undefined> {
    const raw = await this.kv.get<unknown>(`localSite:${siteId}`);
    if (raw === undefined) return undefined;
    if (Array.isArray(raw)) return raw as Array<{ path: string; content?: string; base64?: string }>; // legacy v1
    const manifest = (raw as { files?: Array<{ path: string; kind: "content" | "base64"; chunks: number }> }).files;
    if (!manifest) return undefined;
    const out: Array<{ path: string; content?: string; base64?: string }> = [];
    for (let i = 0; i < manifest.length; i++) {
      const f = manifest[i]!;
      let data = "";
      for (let j = 0; j < f.chunks; j++) {
        data += (await this.kv.get<string>(`localSite:${siteId}:chunk:${i}:${j}`)) ?? "";
      }
      out.push(f.kind === "base64" ? { path: f.path, base64: data } : { path: f.path, content: data });
    }
    return out;
  }
  async deleteLocalSiteFiles(siteId: string): Promise<void> {
    const chunks = await this.localSiteChunkKeys(siteId);
    await this.kvDeleteMany([`localSite:${siteId}`, ...chunks]);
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

  /** Whole draft map for a site (path -> edited content), one record. */
  async saveDraftMap(siteId: string, drafts: Record<string, string>): Promise<void> {
    if (Object.keys(drafts).length === 0) await this.kv.delete(`draftMap:${siteId}`);
    else await this.kv.set(`draftMap:${siteId}`, drafts);
  }
  async getDraftMap(siteId: string): Promise<Record<string, string> | undefined> {
    return this.kv.get<Record<string, string>>(`draftMap:${siteId}`);
  }

  /** Android SAF tree URI a local site was opened from / saved to. */
  async saveSafTreeUri(
    siteId: string,
    tree: { uri: string; documentTopTreeUri: string | null },
  ): Promise<void> {
    await this.kv.set(`safTree:${siteId}`, tree);
  }
  async getSafTreeUri(
    siteId: string,
  ): Promise<{ uri: string; documentTopTreeUri: string | null } | undefined> {
    return this.kv.get(`safTree:${siteId}`);
  }
  async deleteSafTreeUri(siteId: string): Promise<void> {
    await this.kv.delete(`safTree:${siteId}`);
  }
}

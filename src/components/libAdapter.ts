/**
 * Adapter over `src/lib` (owned by another worker) — the ONLY UI file
 * that imports it, so signature drift is a one-file fix.
 *
 * Real lib surface this is written against (verified 2026-12-18):
 *   types: SiteProfile, GitHubUser, RepoSummary, IaKeys {access, secret},
 *     AiConfig {baseUrl, model, apiKey}, McpServerConfig, AppSettings,
 *     PageDoc, TreeEntry, PushPlan
 *   GitHubClient({token}): requestDeviceCode, pollDeviceTokenOnce,
 *     validatePat, getMe, listRepos, listBranches, getHeadSha, getTree,
 *     getFileContent, atomicPush(plan)
 *     + buildPushPlan()          (no pullSite — pull is composed here)
 *   validateIaKeys / iaUpload / buildEmbedMarkup   (functions, no IaClient)
 *   AiClient({baseUrl, model, apiKey}).runWithTools(prompt, PageEditor, …)
 *   McpClient.forServer(config, {isDesktop, invoke}) + initialize/listTools
 *   AppStorage: getSettings/saveSettings, listSiteProfiles/
 *     saveSiteProfile/deleteSiteProfile, saveDraft/getDraft/deleteDraft
 *   htmlToBlocks(html) -> HtmlImport {blocks,…}; blocksToHtml(markup)
 *   bootPlayground(iframe, {siteTitle, …})
 *
 * Calls are still optional-chained / try-caught with fallbacks, and
 * storage goes through AppStorage (Tauri store / IndexedDB, secrets
 * stripped), so the UI renders even if a lib piece is missing.
 */
import * as LibModule from '../lib';
import * as SiteStyle from '../lib/siteStyle';
import * as WpSiteSync from '../lib/wpSiteSync';
import * as AuthorProfiles from '../lib/authorProfiles';
import type { ImportCheckpoint, ImportProgress } from '../lib/wpSiteSync';
import { httpFetch } from '../lib/httpFetch';
// Static import so Vite bundles the Playground client into dist/.
// (The lib's indirect-specifier dynamic import cannot resolve in a
// browser build — caught by scripts/qa-webview.mjs dry run.)
import { startPlaygroundWeb } from '@wp-playground/client';
import { runPhpOnClient } from '../lib/playground';
import type {
  AiConfig,
  GitHubUser,
  IaKeys,
  McpServerConfig,
  RepoSummary,
  SiteProfile,
} from '../lib';
import {
  DEFAULT_SETTINGS,
  errorMessage,
  isAndroid,
  isHtmlPage,
  isTauri,
  formatMcpArgs,
  parseMcpArgs,
  uid,
  type ChatMessage,
  type DeviceFlowStart,
  type DevicePollResult,
  type PulledSite,
  type PushResult,
  type UiAiConfig,
  type UiFile,
  type UiMcpServer,
  type UiMcpTool,
  type UiRepo,
  type UiSettings,
  type UiSite,
  type UiUser,
} from './model';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const Lib: Any = LibModule as Any;

function pick(obj: Any, ...keys: string[]): Any {
  if (!obj || typeof obj !== 'object') return undefined;
  for (const key of keys) {
    if (obj[key] !== undefined && obj[key] !== null && obj[key] !== '') return obj[key];
  }
  return undefined;
}

function str(value: Any, fallback = ''): string {
  return typeof value === 'string' ? value : value == null ? fallback : String(value);
}

function notReady(what: string): Error {
  return new Error(`${what} is not available yet — the core library (src/lib) does not expose it.`);
}

/** Tauri invoke bridge, when running in the desktop/Android app. */
function tauriInvoke(): ((cmd: string, args?: Record<string, unknown>) => Promise<unknown>) | undefined {
  if (typeof window === 'undefined') return undefined;
  const internals = (window as Any).__TAURI_INTERNALS__;
  return typeof internals?.invoke === 'function'
    ? (cmd: string, args?: Record<string, unknown>) => internals.invoke(cmd, args)
    : undefined;
}

let cachedSecretStore: Any = undefined;
function secretStore(): Any {
  if (cachedSecretStore !== undefined) return cachedSecretStore;
  try {
    cachedSecretStore = Lib.defaultSecretStore?.(tauriInvoke()) ?? null;
  } catch {
    cachedSecretStore = null;
  }
  return cachedSecretStore;
}

function githubSessionVault(): Any {
  const SessionStore = Lib.GitHubSessionStore;
  const secrets = secretStore();
  return typeof SessionStore === 'function' && secrets ? new SessionStore(secrets) : null;
}

/* ------------------------------------------------------------------ */
/* Normalisers                                                         */
/* ------------------------------------------------------------------ */

export function toSiteProfile(site: UiSite): SiteProfile {
  return {
    id: site.id,
    name: site.name,
    kind: site.kind ?? 'github',
    owner: site.owner,
    repo: site.repo,
    branch: site.branch,
    localSource: site.localSource,
    stanpressAi: site.stanpressAi,
  } as SiteProfile;
}

/** 'false'/'0'/0 are OFF — Boolean('false') must never turn a
 * persisted/restored toggle back on. */
function aiBool(value: Any, fallback: boolean): boolean {
  if (value === undefined || value === null) return fallback;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) && value !== 0;
  if (typeof value === 'string') {
    const v = value.trim().toLowerCase();
    if (['false', '0', 'no', 'off', ''].includes(v)) return false;
    if (['true', '1', 'yes', 'on'].includes(v)) return true;
  }
  return fallback;
}
function aiNum(value: Any, fallback: number): number {
  const n = typeof value === 'number' ? value
    : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
  return Number.isFinite(n) ? n : fallback;
}

function normaliseSite(raw: Any): UiSite | null {
  if (!raw || typeof raw !== 'object') return null;
  const full = str(pick(raw, 'fullName', 'full_name'));
  const [fullOwner, fullRepo] = full.includes('/') ? full.split('/') : ['', ''];
  const owner = str(pick(raw, 'owner') ?? raw.owner?.login, fullOwner);
  const repo = str(pick(raw, 'repo', 'repository', 'repoName'), fullRepo);
  if (!owner && !repo && !raw.name) return null;
  return {
    id: str(pick(raw, 'id'), uid('site')),
    name: str(pick(raw, 'name', 'label'), repo || 'Untitled site'),
    kind: str(pick(raw, 'kind')) === 'local' ? 'local' : 'github',
    owner,
    repo,
    branch: str(pick(raw, 'branch', 'defaultBranch'), 'main'),
    localSource: str(pick(raw, 'localSource', 'local_source')) || undefined,
    // Optional status, preserved when present (site cards show it only then).
    lastPulledAt: str(pick(raw, 'lastPulledAt', 'last_pulled_at', 'pulledAt')) || undefined,
    lastPushedAt: str(pick(raw, 'lastPushedAt', 'last_pushed_at', 'pushedAt')) || undefined,
    lastHeadSha: str(pick(raw, 'lastHeadSha', 'last_head_sha', 'headSha')) || undefined,
    stanpressAi: raw.stanpressAi && typeof raw.stanpressAi === 'object'
      ? (() => { const a = raw.stanpressAi; const on = (v: Any) => aiBool(v, true); return {
        enabled: aiBool(a.enabled, false), chatPage: on(a.chatPage), widget: on(a.widget),
        siteName: typeof a.siteName === 'string' ? a.siteName.slice(0, 200) : undefined,
        personaName: a.personaName, personaVoice: a.personaVoice,
        soulMd: a.soulMd, memoryMd: a.memoryMd, personalityMd: a.personalityMd,
        chimeraEnabled: on(a.chimeraEnabled), chimeraMode: a.chimeraMode,
        jepaEnabled: on(a.jepaEnabled), calculatorGroundingEnabled: on(a.calculatorGroundingEnabled),
        reasoningPreset: a.reasoningPreset,
        sleepConsolidationEnabled: on(a.sleepConsolidationEnabled),
        uncertaintyRouterEnabled: on(a.uncertaintyRouterEnabled),
        escalationEnabled: aiBool(a.escalationEnabled, false), escalationUrl: a.escalationUrl,
        proofTraceEnabled: on(a.proofTraceEnabled),
        codeVerificationEnabled: on(a.codeVerificationEnabled),
        codeVerifyEnabled: on(a.codeVerifyEnabled),
        codeVerifyMaxMs: aiNum(a.codeVerifyMaxMs, 5000),
        multihopEnabled: on(a.multihopEnabled), skillLibraryEnabled: on(a.skillLibraryEnabled),
        frontierTrainingEnabled: on(a.frontierTrainingEnabled), webgpuEnabled: on(a.webgpuEnabled),
        failureCurriculumEnabled: on(a.failureCurriculumEnabled), selfConsistencyEnabled: on(a.selfConsistencyEnabled), citationVerifierEnabled: on(a.citationVerifierEnabled), goldenRegressionEnabled: on(a.goldenRegressionEnabled), redTeamEnabled: on(a.redTeamEnabled), proofCheckerEnabled: on(a.proofCheckerEnabled), provenanceManifestEnabled: on(a.provenanceManifestEnabled), diagnosticsEnabled: on(a.diagnosticsEnabled), multilingualEnabled: on(a.multilingualEnabled), accessibilityEnabled: on(a.accessibilityEnabled),
        errorTaxonomyEnabled: on(a.errorTaxonomyEnabled),
        knowledgeCoverageEnabled: on(a.knowledgeCoverageEnabled),
        hierarchicalMemoryEnabled: on(a.hierarchicalMemoryEnabled),
        repoCodingEnabled: on(a.repoCodingEnabled), multimodalEnabled: on(a.multimodalEnabled),
        weightEditorEnabled: on(a.weightEditorEnabled),
        weightEditorMaxEvaluations: aiNum(a.weightEditorMaxEvaluations, 240),
        weightEditorMaxMs: aiNum(a.weightEditorMaxMs, 8000),
        weightEditorMaxDelta: aiNum(a.weightEditorMaxDelta, 1.0),
        chimeraWeightEditorEnabled: on(a.chimeraWeightEditorEnabled),
        chimeraWeightBranchBudget: aiNum(a.chimeraWeightBranchBudget, 0.35),
        chimeraWeightMaxCoordinatesPerBranch: aiNum(a.chimeraWeightMaxCoordinatesPerBranch, 512),
      }; })()
      : undefined,
  };
}

function normaliseUser(raw: GitHubUser | Any): UiUser | null {
  if (!raw) return null;
  const login = str(pick(raw, 'login', 'username'));
  if (!login) return null;
  return {
    login,
    name: str(pick(raw, 'name')) || undefined,
    avatarUrl: str(pick(raw, 'avatarUrl', 'avatar_url')) || undefined,
    htmlUrl: str(pick(raw, 'htmlUrl', 'html_url')) || undefined,
  };
}

function normaliseRepo(raw: RepoSummary | Any): UiRepo | null {
  if (!raw) return null;
  const fullName = str(pick(raw, 'fullName', 'full_name'));
  const name = str(pick(raw, 'name'), fullName.split('/')[1] ?? '');
  const owner = str(raw.owner?.login ?? pick(raw, 'owner'), fullName.split('/')[0] ?? '');
  if (!name) return null;
  return {
    fullName: fullName || `${owner}/${name}`,
    name,
    owner,
    defaultBranch: str(pick(raw, 'defaultBranch', 'default_branch'), 'main'),
    isPrivate: Boolean(pick(raw, 'private', 'isPrivate')),
    description: str(pick(raw, 'description')) || undefined,
  };
}

function normaliseSettings(raw: Any): UiSettings {
  const base = structuredClone(DEFAULT_SETTINGS);
  if (!raw || typeof raw !== 'object') return base;
  const aiRaw = pick(raw, 'ai', 'aiConfig') ?? {};
  const serversRaw: Any[] = Array.isArray(pick(raw, 'mcpServers', 'mcp')) ? pick(raw, 'mcpServers', 'mcp') : [];
  return {
    // Blank/absent saved value means the built-in default OAuth App.
    githubClientId: str(pick(raw, 'githubClientId', 'clientId')) || DEFAULT_SETTINGS.githubClientId,
    youtubeClientId: str(pick(raw, 'youtubeClientId')),
    iaEmail: str(pick(raw, 'iaEmail')),
    ai: {
      provider: str(pick(aiRaw, 'provider') ?? pick(raw, 'aiProvider'), base.ai.provider),
      endpoint: str(pick(aiRaw, 'baseUrl', 'endpoint', 'url'), base.ai.endpoint),
      model: str(pick(aiRaw, 'model')),
      apiKey: str(pick(aiRaw, 'apiKey', 'key')),
    },
    mcpServers: serversRaw.map((s) => ({
      id: str(pick(s, 'id'), uid('mcp')),
      name: str(pick(s, 'name'), 'MCP server'),
      // Older builds advertised SSE-only servers although the transport
      // actually sends Streamable-HTTP POSTs. Migrate that setting to HTTP.
      transport: str(pick(s, 'transport')) === 'stdio' ? 'stdio' : 'http',
      url: str(pick(s, 'url', 'endpoint')),
      command: str(pick(s, 'command')),
      args: Array.isArray(s?.args) ? formatMcpArgs(s.args.map(String)) : str(pick(s, 'args')),
      cwd: str(pick(s, 'cwd')),
      authToken: '',
      enabled: s?.enabled !== false,
    })),
  };
}

function toAiConfig(ai: UiAiConfig): AiConfig {
  return { baseUrl: ai.endpoint, model: ai.model, apiKey: ai.apiKey || undefined } as AiConfig;
}

function toMcpConfig(server: UiMcpServer): McpServerConfig {
  const token = server.authToken?.trim();
  return {
    id: server.id,
    name: server.name,
    transport: server.transport,
    url: server.url || undefined,
    command: server.command || undefined,
    args: server.args ? parseMcpArgs(server.args) : undefined,
    cwd: server.cwd?.trim() || undefined,
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    enabled: server.enabled,
  } as McpServerConfig;
}

function mcpSecretKey(id: string): string {
  // Stable 64-bit FNV-1a key; the token itself never enters settings JSON.
  let hash = 14695981039346656037n;
  for (const byte of new TextEncoder().encode(id)) {
    hash ^= BigInt(byte);
    hash = BigInt.asUintN(64, hash * 1099511628211n);
  }
  return `mcp_auth_${hash.toString(36)}`;
}

/* ------------------------------------------------------------------ */
/* Storage: AppStorage (Tauri store / IndexedDB), legacy LS migration */
/* ------------------------------------------------------------------ */

// Persistence lives in AppStorage: plugin-store in the Tauri app,
// IndexedDB in the browser (site file trees outgrow localStorage's
// quota). The old localStorage mirror keys below are read once as a
// migration source (IndexedDbStore also migrates them automatically)
// and then removed — nothing new is written to localStorage.
const LS_SETTINGS = 'stanpress-beyond:settings';
const LS_SITES = 'stanpress-beyond:sites';
const LS_DRAFTS = 'stanpress-beyond:drafts';
const LS_LOCAL_SITES = 'stanpress-beyond:local-sites';

function lsRead(key: string): Any {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : undefined;
  } catch {
    return undefined;
  }
}

function lsRemove(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

let appStorage: Any = null;
function storage(): Any {
  if (appStorage) return appStorage;
  try {
    if (typeof Lib.AppStorage === 'function') appStorage = new Lib.AppStorage();
  } catch {
    appStorage = null;
  }
  return appStorage;
}

/** Site ids the lib store knows about, so removals can be propagated. */
let knownSiteIds = new Set<string>();
let knownMcpServerIds = new Set<string>();

export const storageAdapter = {
  async loadSettings(): Promise<UiSettings> {
    let settings: UiSettings | null = null;
    try {
      const raw = await storage()?.getSettings?.();
      if (raw && Object.keys(raw).length > 0) settings = normaliseSettings(raw);
    } catch {
      /* fall through to legacy copy */
    }
    if (!settings) {
      const legacy = lsRead(LS_SETTINGS);
      settings = normaliseSettings(legacy);
      if (legacy) lsRemove(LS_SETTINGS);
    }
    // AI key lives in the secret store (Tauri), never in settings JSON.
    if (!settings.ai.apiKey) {
      try {
        const key = await secretStore()?.get?.(Lib.SECRET_KEYS?.aiApiKey ?? 'ai_api_key');
        if (typeof key === 'string' && key) settings.ai.apiKey = key;
      } catch {
        /* browser build: key is session-only */
      }
    }
    knownMcpServerIds = new Set(settings.mcpServers.map((server) => server.id));
    for (const server of settings.mcpServers) {
      try {
        const token = await secretStore()?.get?.(mcpSecretKey(server.id));
        if (typeof token === 'string') server.authToken = token;
      } catch { /* browser build: token is session-only */ }
    }
    return settings;
  },

  async saveSettings(settings: UiSettings): Promise<void> {
    try {
      await storage()?.saveSettings?.({
        githubClientId: settings.githubClientId || undefined,
        youtubeClientId: settings.youtubeClientId || undefined,
        iaEmail: settings.iaEmail,
        aiProvider: settings.ai.provider,
        ai: toAiConfig(settings.ai),
        mcpServers: settings.mcpServers.map((server) => toMcpConfig({ ...server, authToken: '' })),
      });
    } catch {
      /* settings are re-enterable; never block the UI on persistence */
    }
    try {
      const store = secretStore();
      const keyName = Lib.SECRET_KEYS?.aiApiKey ?? 'ai_api_key';
      if (settings.ai.apiKey) await store?.set?.(keyName, settings.ai.apiKey);
      else await store?.delete?.(keyName);
      const currentIds = new Set(settings.mcpServers.map((server) => server.id));
      for (const oldId of knownMcpServerIds) {
        if (!currentIds.has(oldId)) await store?.delete?.(mcpSecretKey(oldId));
      }
      for (const server of settings.mcpServers) {
        const key = mcpSecretKey(server.id);
        if (server.authToken) await store?.set?.(key, server.authToken);
        else await store?.delete?.(key);
      }
      knownMcpServerIds = currentIds;
    } catch {
      /* session-only in browser */
    }
  },

  async loadSites(): Promise<UiSite[]> {
    try {
      const raw = await storage()?.listSiteProfiles?.();
      if (Array.isArray(raw) && raw.length > 0) {
        const sites = raw.map(normaliseSite).filter((s): s is UiSite => Boolean(s));
        knownSiteIds = new Set(sites.map((s) => s.id));
        return sites;
      }
    } catch {
      /* fall through to legacy copy */
    }
    // Legacy: migrated adapter list in the kv store, or old LS mirror.
    let legacy: Any;
    try {
      legacy = await storage()?.getValue?.('sites');
    } catch {
      /* ignore */
    }
    legacy ??= lsRead(LS_SITES);
    const sites = Array.isArray(legacy)
      ? legacy.map(normaliseSite).filter((s): s is UiSite => Boolean(s))
      : [];
    knownSiteIds = new Set(sites.map((s) => s.id));
    if (sites.length > 0) {
      await storageAdapter.saveSites(sites);
      lsRemove(LS_SITES);
      try {
        await storage()?.deleteValue?.('sites');
      } catch {
        /* ignore */
      }
    }
    return sites;
  },

  async saveSites(sites: UiSite[]): Promise<void> {
    const store = storage();
    if (!store) return;
    try {
      for (const site of sites) await store.saveSiteProfile?.(toSiteProfile(site));
      const current = new Set(sites.map((s) => s.id));
      for (const id of knownSiteIds) {
        if (!current.has(id)) await store.deleteSiteProfile?.(id);
      }
      knownSiteIds = current;
    } catch {
      /* site list is re-addable; local files persist separately */
    }
  },

  async loadDraft(siteId: string): Promise<Record<string, string>> {
    const store = storage();
    let local: Record<string, string> = {};
    try {
      local = (await store?.getDraftMap?.(siteId)) ?? {};
    } catch {
      /* fall through to legacy */
    }
    if (Object.keys(local).length === 0) {
      let legacy: Any;
      try {
        legacy = await store?.getValue?.('drafts');
      } catch {
        /* ignore */
      }
      legacy ??= lsRead(LS_DRAFTS);
      const legacyForSite = legacy?.[siteId];
      if (legacyForSite && typeof legacyForSite === 'object') {
        local = { ...legacyForSite };
        // Migrate into the durable store, then drop the legacy copies.
        try {
          await store?.saveDraftMap?.(siteId, local);
          await store?.deleteValue?.('drafts');
        } catch {
          /* keep legacy until a save succeeds */
        }
        lsRemove(LS_DRAFTS);
      }
    }
    // Lib per-page PageDocs win when present (older saves).
    if (store?.getDraft) {
      for (const path of Object.keys(local)) {
        try {
          const page = await store.getDraft(siteId, path);
          const content = str(pick(page, 'blocks', 'content', 'html'));
          if (content) local[path] = content;
        } catch {
          /* keep local copy */
        }
      }
    }
    return local;
  },

  /** Returns an error message when drafts could not be persisted. */
  async saveDraft(siteId: string, files: Record<string, string>): Promise<string | null> {
    const store = storage();
    if (!store?.saveDraftMap) return 'Draft storage is unavailable in this build.';
    let previous: Record<string, string> = {};
    try {
      previous = (await store.getDraftMap?.(siteId)) ?? {};
    } catch {
      /* ignore */
    }
    try {
      await store.saveDraftMap(siteId, files);
      for (const [path, content] of Object.entries(files)) {
        await store.saveDraft?.(siteId, { path, title: path, blocks: content, dirty: true });
      }
      for (const path of Object.keys(previous)) {
        if (!(path in files)) await store.deleteDraft?.(siteId, path);
      }
      return null;
    } catch (err) {
      return errorMessage(err);
    }
  },

  /** Local (no-GitHub) site file tree. Returns an error message when
   *  it could not be persisted (e.g. storage quota) so the UI can
   *  warn plainly; null means saved. */
  async saveLocalSite(siteId: string, files: UiFile[]): Promise<string | null> {
    const serialised = files.map((f) => ({ path: f.path, content: f.content, base64: f.base64 }));
    try {
      await storage()?.saveLocalSiteFiles?.(siteId, serialised);
      return storage() ? null : 'Site storage is unavailable in this build.';
    } catch (err) {
      return errorMessage(err);
    }
  },

  async loadLocalSite(siteId: string): Promise<UiFile[] | null> {
    try {
      const raw = await storage()?.getLocalSiteFiles?.(siteId);
      if (Array.isArray(raw) && raw.length > 0) return raw as UiFile[];
    } catch {
      /* fall through to legacy */
    }
    let legacy: Any;
    try {
      legacy = await storage()?.getValue?.('local-sites');
    } catch {
      /* ignore */
    }
    legacy ??= lsRead(LS_LOCAL_SITES);
    const files = legacy?.[siteId];
    if (Array.isArray(files) && files.length > 0) {
      // Migrate into the durable store and drop the legacy copies.
      try {
        await storage()?.saveLocalSiteFiles?.(siteId, files);
        await storage()?.deleteValue?.('local-sites');
      } catch {
        /* keep legacy until a save succeeds */
      }
      lsRemove(LS_LOCAL_SITES);
      return files as UiFile[];
    }
    return null;
  },

  async deleteLocalSite(siteId: string): Promise<void> {
    try {
      await storage()?.deleteLocalSiteFiles?.(siteId);
      await storage()?.deleteSafTreeUri?.(siteId);
    } catch {
      /* ignore */
    }
  },

  /** Android SAF tree a local site came from / was saved to. */
  async saveSafTree(
    siteId: string,
    tree: { uri: string; documentTopTreeUri: string | null },
  ): Promise<void> {
    try {
      await storage()?.saveSafTreeUri?.(siteId, tree);
    } catch {
      /* write-back will simply re-pick the folder */
    }
  },

  async loadSafTree(
    siteId: string,
  ): Promise<{ uri: string; documentTopTreeUri: string | null } | null> {
    try {
      return (await storage()?.getSafTreeUri?.(siteId)) ?? null;
    } catch {
      return null;
    }
  },
};

/* ------------------------------------------------------------------ */
/* Local sites (folder / zip / loose files — no GitHub)                */
/* ------------------------------------------------------------------ */

export interface LocalImportOutcome {
  name: string;
  source: string;
  files: UiFile[];
  notices: string[];
  totalBytes: number;
  /** Android SAF tree URI, when imported from a picked folder. */
  safTreeUri?: { uri: string; documentTopTreeUri: string | null };
}

type ProgressFn = (done: number, total: number, label: string) => void;

function toUiFiles(files: Any[]): UiFile[] {
  return files.map((f) => ({
    path: str(f.path),
    content: str(f.content),
    base64: typeof f.base64 === 'string' ? f.base64 : undefined,
  }));
}

async function readBrowserFiles(
  fileList: File[],
  onProgress?: ProgressFn,
  signal?: AbortSignal,
): Promise<Array<{ path: string; bytes: Uint8Array }>> {
  const entries: Array<{ path: string; bytes: Uint8Array }> = [];
  for (let i = 0; i < fileList.length; i++) {
    if (signal?.aborted) throw new Error('Import cancelled — nothing was changed.');
    const file = fileList[i]!;
    const path = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
    entries.push({ path, bytes: new Uint8Array(await file.arrayBuffer()) });
    onProgress?.(i + 1, fileList.length, `Reading ${file.name}`);
  }
  return entries;
}

export const localAdapter = {
  /** Import browser-picked files: a folder pick, loose files, or one .zip. */
  async importBrowserFiles(fileList: File[], onProgress?: ProgressFn, signal?: AbortSignal): Promise<LocalImportOutcome> {
    if (fileList.length === 0) throw new Error('No files were selected.');
    const single = fileList.length === 1 ? fileList[0]! : null;
    if (single && /\.zip$/i.test(single.name)) {
      onProgress?.(0, 1, `Opening ${single.name}`);
      // Stream the zip chunk-by-chunk (progress + cancel, no size limit);
      // fall back to whole-file read where File.stream() is unavailable.
      const result = typeof single.stream === 'function'
        ? await Lib.importZipStreaming(
            (async function* () {
              const reader = single.stream().getReader();
              for (;;) {
                const { done, value } = await reader.read();
                if (done) break;
                if (value) yield value as Uint8Array;
              }
            })(),
            { signal, onProgress, totalCompressedBytes: single.size },
          )
        : Lib.importZip(new Uint8Array(await single.arrayBuffer()), { signal });
      onProgress?.(1, 1, 'Import ready');
      return {
        name: single.name.replace(/\.zip$/i, ''),
        source: single.name,
        files: toUiFiles(result.files),
        notices: result.notices,
        totalBytes: result.totalBytes,
      };
    }
    const entries = await readBrowserFiles(fileList, onProgress, signal);
    const result = await Lib.importEntriesAsync(entries, { signal, onProgress });
    const firstPath = (fileList[0] as File & { webkitRelativePath?: string }).webkitRelativePath ?? '';
    const folder = firstPath.includes('/') ? firstPath.split('/')[0]! : '';
    return {
      name: folder || 'Local site',
      source: folder ? `Folder: ${folder}` : `${fileList.length} file(s) from this device`,
      files: toUiFiles(result.files),
      notices: result.notices,
      totalBytes: result.totalBytes,
    };
  },

  /** Tauri: native folder picker + recursive read. Null = cancelled. */
  async importTauriFolder(onProgress?: ProgressFn, signal?: AbortSignal): Promise<LocalImportOutcome | null> {
    const dialog = await import('@tauri-apps/plugin-dialog');
    const fs = await import('@tauri-apps/plugin-fs');
    const picked = await dialog.open({ directory: true, multiple: false, title: 'Open a static site folder' });
    if (!picked || typeof picked !== 'string') return null;
    const entries: Array<{ path: string; bytes: Uint8Array }> = [];
    const sep = picked.includes('\\') ? '\\' : '/';
    async function walk(dir: string, rel: string): Promise<void> {
      for (const entry of await fs.readDir(dir)) {
        if (signal?.aborted) throw new Error('Import cancelled — nothing was changed.');
        const childRel = rel ? `${rel}/${entry.name}` : entry.name;
        if (entry.isDirectory) {
          if (['.git', 'node_modules', '.svn', '.hg'].includes(entry.name)) {
            entries.push({ path: `${childRel}/.stanpress-skip`, bytes: new Uint8Array() });
            continue;
          }
          await walk(`${dir}${sep}${entry.name}`, childRel);
        } else if (entry.isFile) {
          entries.push({ path: childRel, bytes: await fs.readFile(`${dir}${sep}${entry.name}`) });
          onProgress?.(entries.length, 0, `Reading ${childRel}`);
        }
      }
    }
    await walk(picked, '');
    // Marker entries only existed to surface the skip notice; drop them
    // but keep a synthetic skipped-dir entry for the notice.
    const real = entries.filter((e) => !e.path.endsWith('.stanpress-skip'));
    const result = await Lib.importEntriesAsync(
      entries.map((e) =>
        e.path.endsWith('.stanpress-skip')
          ? { path: e.path.replace('.stanpress-skip', 'skipped.txt'), bytes: e.bytes }
          : e,
      ),
      { stripCommonRoot: false, signal, onProgress },
    );
    void real;
    const name = picked.split(/[\\/]/).filter(Boolean).pop() ?? 'Local site';
    return {
      name,
      source: `Folder: ${picked}`,
      files: toUiFiles(result.files),
      notices: result.notices,
      totalBytes: result.totalBytes,
    };
  },

  /** Tauri: native file picker for a .zip or loose site files. */
  async importTauriFiles(onProgress?: ProgressFn, signal?: AbortSignal): Promise<LocalImportOutcome | null> {
    const dialog = await import('@tauri-apps/plugin-dialog');
    const fs = await import('@tauri-apps/plugin-fs');
    const picked = await dialog.open({
      multiple: true,
      title: 'Import a site .zip or loose site files',
      filters: [{ name: 'Static site files', extensions: ['zip', 'html', 'htm', 'css', 'js', 'json', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'woff', 'woff2', 'mp4', 'mp3'] }],
    });
    if (!picked) return null;
    const paths = Array.isArray(picked) ? picked : [picked];
    if (paths.length === 1 && /\.zip$/i.test(paths[0]!)) {
      const result = Lib.importZip(await fs.readFile(paths[0]!), { signal });
      const name = paths[0]!.split(/[\\/]/).pop()!.replace(/\.zip$/i, '');
      return { name, source: paths[0]!, files: toUiFiles(result.files), notices: result.notices, totalBytes: result.totalBytes };
    }
    const entries: Array<{ path: string; bytes: Uint8Array }> = [];
    for (let i = 0; i < paths.length; i++) {
      if (signal?.aborted) throw new Error('Import cancelled — nothing was changed.');
      const name = paths[i]!.split(/[\\/]/).pop()!;
      entries.push({ path: name, bytes: await fs.readFile(paths[i]!) });
      onProgress?.(i + 1, paths.length, `Reading ${name}`);
    }
    const result = await Lib.importEntriesAsync(entries, { signal, onProgress });
    return {
      name: 'Local site',
      source: `${paths.length} file(s) from this device`,
      files: toUiFiles(result.files),
      notices: result.notices,
      totalBytes: result.totalBytes,
    };
  },

  blankSite(name: string): LocalImportOutcome {
    const files = Lib.blankLocalSiteFiles(name) as Any[];
    return {
      name: name.trim() || 'My site',
      source: 'New blank local site',
      files: toUiFiles(files),
      notices: [],
      totalBytes: files.reduce((sum, f) => sum + str(f.content).length, 0),
    };
  },

  /** Streaming export: zip bytes in parts (Blob-ready, progress+cancel). */
  async exportZipParts(files: UiFile[], drafts: Record<string, string>, ai?: Any, onProgress?: ProgressFn, signal?: AbortSignal): Promise<Uint8Array[]> {
    const list = this.exportFileList(files, drafts, ai);
    return Lib.exportZipParts(
      list.map((f) => ({ path: f.path, content: f.base64 ? undefined : f.content, base64: f.base64 })),
      {},
      { onProgress, signal },
    ) as Promise<Uint8Array[]>;
  },

  /** Export bytes for the current site + drafts. */
  exportZipBytes(files: UiFile[], drafts: Record<string, string>, ai?: Any): Uint8Array {
    const list = this.exportFileList(files, drafts, ai);
    return Lib.exportZip(
      list.map((f) => ({ path: f.path, content: f.base64 ? undefined : f.content, base64: f.base64 })),
      {},
    ) as Uint8Array;
  },

  exportFileList(files: UiFile[], drafts: Record<string, string>, ai?: Any): UiFile[] {
    const exported = Lib.exportFiles(
      files.map((f) => ({ path: f.path, content: f.base64 ? undefined : f.content, base64: f.base64 })),
      drafts,
    ) as Any[];
    // Orion-Synthexis plugin export. Always run augment when AI state
    // is known: disabled / chat+widget off strips any stale footprint
    // from a previous publish instead of leaving it in the export.
    const augmented = ai
      ? (Lib.augmentExportWithAi(exported, { ...ai, enabled: aiBool(ai.enabled, false) }) as Any[])
      : exported;
    return toUiFiles(augmented);
  },

  /** Files a GitHub push must include: drafts + Orion-Synthexis
   * changes, including deletions of stale AI footprint (generated
   * ai-chat.html, stanpress-ai/*) when the plugin/chat/widget was
   * turned off after a previous publish. */
  aiPushFiles(files: UiFile[], drafts: Record<string, string>, ai?: Any):
    Array<{ path: string; content: string; deleted?: boolean }> {
    if (!ai) return Object.entries(drafts).map(([path, content]) => ({ path, content }));
    const base = new Map(files.map((f) => [f.path, f]));
    const exported = this.exportFileList(files, drafts, ai);
    const exportedPaths = new Set(exported.map((f) => f.path));
    const out: Array<{ path: string; content: string; deleted?: boolean }> = exported
      .filter((f) => !f.base64 && base.get(f.path)?.content !== f.content)
      .map((f) => ({ path: f.path, content: f.content }));
    for (const f of files) {
      if (exportedPaths.has(f.path)) continue;
      // Only AI-owned paths are ever deletion-planned here; a user's
      // own ai-chat.html survives (augment keeps it, so it is in
      // exportedPaths). Drafts never delete.
      if (f.path.startsWith('stanpress-ai/') || f.path === 'ai-chat.html')
        out.push({ path: f.path, content: '', deleted: true });
    }
    return out;
  },

  /** Tauri save-dialog zip export. Returns saved path or null (cancelled). */
  async saveZipTauri(defaultName: string, bytes: Uint8Array): Promise<string | null> {
    const dialog = await import('@tauri-apps/plugin-dialog');
    const fs = await import('@tauri-apps/plugin-fs');
    const target = await dialog.save({
      title: 'Export site as .zip',
      defaultPath: defaultName,
      filters: [{ name: 'Zip archive', extensions: ['zip'] }],
    });
    if (!target) return null;
    await fs.writeFile(target, bytes);
    return target;
  },

  /**
   * Write the export into a chosen folder (Tauri). Overwrites same-named
   * files only after the caller confirms; never deletes other files.
   */
  async writeToFolderTauri(
    files: UiFile[],
    onProgress?: ProgressFn,
  ): Promise<{ folder: string; written: number } | null> {
    const dialog = await import('@tauri-apps/plugin-dialog');
    const fs = await import('@tauri-apps/plugin-fs');
    const picked = await dialog.open({ directory: true, multiple: false, title: 'Save site files to folder' });
    if (!picked || typeof picked !== 'string') return null;
    const sep = picked.includes('\\') ? '\\' : '/';
    let written = 0;
    for (const file of files) {
      const clean = Lib.sanitizeSitePath(file.path) as string | null;
      if (!clean) throw new Error(`Refusing to write unsafe path “${file.path}”.`);
      const parts = clean.split('/');
      const dir = parts.slice(0, -1).join(sep);
      if (dir) await fs.mkdir(`${picked}${sep}${dir}`, { recursive: true });
      const bytes = Lib.fileBytes({
        path: clean,
        content: file.base64 ? undefined : file.content,
        base64: file.base64,
      }) as Uint8Array;
      await fs.writeFile(`${picked}${sep}${parts.join(sep)}`, bytes);
      written++;
      onProgress?.(written, files.length, `Writing ${clean}`);
    }
    return { folder: picked, written };
  },

  /**
   * Android: Storage Access Framework folder import — system
   * document-tree picker, persistable URI permission, recursive
   * read. Null = cancelled.
   */
  async importAndroidFolder(onProgress?: ProgressFn, signal?: AbortSignal): Promise<LocalImportOutcome | null> {
    const bridge = await androidSafBridge();
    const picked = await Lib.importSafFolder(bridge, onProgress, signal);
    if (!picked) return null;
    const result = await Lib.importEntriesAsync(picked.entries, { stripCommonRoot: false, signal, onProgress });
    return {
      name: picked.name,
      source: `Folder: ${picked.name}`,
      files: toUiFiles(result.files),
      notices: result.notices,
      totalBytes: result.totalBytes,
      safTreeUri: picked.treeUri,
    };
  },

  /**
   * Android: write the export back into a SAF folder tree (the
   * site's remembered folder when its permission is still valid,
   * otherwise a fresh picker). Overwrites confirmed by caller via
   * confirmOverwrite; never deletes other files. Null = cancelled.
   */
  async writeToFolderAndroid(
    files: UiFile[],
    opts: {
      treeUri?: { uri: string; documentTopTreeUri: string | null } | null;
      confirmOverwrite?: (paths: string[]) => boolean | Promise<boolean>;
      onProgress?: ProgressFn;
    } = {},
  ): Promise<{
    folder: string;
    written: number;
    overwritten: number;
    treeUri: { uri: string; documentTopTreeUri: string | null };
  } | null> {
    const bridge = await androidSafBridge();
    const result = await Lib.writeSafFolder(
      bridge,
      files.map((f) => ({ path: f.path, content: f.base64 ? undefined : f.content, base64: f.base64 })),
      opts,
    );
    if (!result) return null;
    return {
      folder: result.folderName,
      written: result.written,
      overwritten: result.overwritten,
      treeUri: result.treeUri,
    };
  },

  /** Browser: File System Access API available for Save to folder? */
  supportsBrowserFolderSave(): boolean {
    return Boolean(Lib.supportsSaveToFolder?.());
  },

  /**
   * Browser: pick a folder (showDirectoryPicker) and write the
   * export into it. Throws with a plain notice where unsupported
   * (Firefox/Safari) so the caller can fall back to Export .zip.
   * Null = cancelled / overwrite declined.
   */
  async writeToFolderBrowser(
    files: UiFile[],
    opts: {
      confirmOverwrite?: (paths: string[]) => boolean | Promise<boolean>;
      onProgress?: ProgressFn;
    } = {},
  ): Promise<{ folder: string; written: number; overwritten: number } | null> {
    return Lib.pickAndWriteToFolder(
      files.map((f) => ({ path: f.path, content: f.base64 ? undefined : f.content, base64: f.base64 })),
      opts,
    );
  },
};

/** Real tauri-plugin-android-fs bridge (Android Tauri build only). */
async function androidSafBridge(): Promise<Any> {
  const plugin = await import('tauri-plugin-android-fs-api');
  return {
    showOpenDirPicker: () => plugin.showOpenDirPicker(),
    persistPickerUriPermission: (uri: Any) => plugin.persistPickerUriPermission(uri),
    checkPersistedPickerUriPermission: (uri: Any, state: Any) =>
      plugin.checkPersistedPickerUriPermission(uri, state),
    readDir: async (uri: Any) =>
      (await plugin.readDir(uri)).map((entry: Any) => ({
        name: entry.name,
        type: entry.type,
        uri: entry.uri,
        byteLength: entry.byteLength,
      })),
    readFile: (uri: Any) => plugin.readFile(uri),
    writeFile: (uri: Any, data: Uint8Array) => plugin.writeFile(uri, data),
    createNewFile: (base: Any, relativePath: string, mimeType: string | null) =>
      plugin.createNewFile(base, relativePath, mimeType),
    getName: (uri: Any) => plugin.getName(uri),
  };
}

/* ------------------------------------------------------------------ */
/* GitHub                                                              */
/* ------------------------------------------------------------------ */

/** Latest rate-limit headers any GitHub call reported (lib onRateLimit). */
let lastRateLimitRaw: Any = null;

function ghClient(token: string): Any {
  const Ctor = Lib.GitHubClient;
  if (typeof Ctor !== 'function') return null;
  try {
    return new Ctor({
      token: token || undefined,
      // Ignored by lib versions without rate-limit reporting.
      onRateLimit: (state: Any) => {
        if (state) lastRateLimitRaw = state;
      },
    });
  } catch {
    try {
      return new Ctor();
    } catch {
      return null;
    }
  }
}

const TEXT_FILE = /\.(html?|css|m?js|jsonc?|txt|md|xml|svg|ya?ml|toml|csv|webmanifest)$/i;
const MAX_PULL_FILE_BYTES = 2_000_000;
/** Blob-sha → content cache: cancelled/retried pulls resume. */
const pullBlobCache = new Map<string, string>();
/** Persist downloaded blobs in IndexedDB (WebView IDB persists on
 *  Android) so interrupted pulls resume after relaunch. Best-effort. */
function pullStore(): Any {
  try { return typeof Lib.IndexedDbStore === 'function' && typeof indexedDB !== 'undefined'
    ? new Lib.IndexedDbStore('stanpress-beyond-pull', 'kv', '') : null; }
  catch { return null; }
}
let pullStoreCache: Any = undefined;
function getPullStore(): Any {
  if (pullStoreCache === undefined) pullStoreCache = pullStore();
  return pullStoreCache;
}
async function loadPersistedBlobCache(shas: string[]): Promise<void> {
  const store = getPullStore(); if (!store) return;
  await Promise.all(shas.filter((sha) => sha && !pullBlobCache.has(sha)).map(async (sha) => {
    try { const v = await store.get(`pull-blob:${sha}`);
      if (typeof v === 'string') pullBlobCache.set(sha, v); } catch { /* cache miss */ }
  }));
}
async function persistBlobCache(files: UiFile[]): Promise<void> {
  const store = getPullStore(); if (!store) return;
  for (const f of files) {
    if (!f.sha) continue;
    try { await store.set(`pull-blob:${f.sha}`, f.content); } catch { return; }
  }
}
/** App-level pull task manager singleton (outside component lifecycle). */
export const pullTaskManager: Any = (() => {
  const store = getPullStore() ?? {
    backend: 'memory', _m: new Map(),
    async get(k: string) { return this._m.get(k); },
    async set(k: string, v: unknown) { this._m.set(k, v); },
    async delete(k: string) { this._m.delete(k); },
  };
  return new Lib.PullTaskManager(store);
})();

export type DeviceFlowUiState = 'starting' | 'waiting' | 'authorized' | 'expired' | 'denied' | 'error';

export interface GitHubRateLimitState {
  remaining?: number;
  limit?: number;
  /** ISO time or epoch ms when the limit resets, when known. */
  resetAt?: string;
  message?: string;
  sessionExpired?: boolean;
}

/** Plain-words GitHub error, preferring a lib describer when one lands. */
function describeGitHubErrorLocal(err: unknown): string {
  const raw = errorMessage(err);
  try {
    const fn = Lib.describeGitHubError ?? Lib.describeGithubError ?? Lib.githubErrorMessage;
    if (typeof fn === 'function') {
      const described = fn(err);
      const message = typeof described === 'string' ? described : str(pick(described, 'message', 'detail'));
      const title = typeof described === 'object' ? str(pick(described, 'title')) : '';
      const text = title && message && !message.includes(title) ? `${title}. ${message}` : message || title;
      const next = typeof described === 'object' ? str(pick(described, 'nextStep', 'hint', 'action')) : '';
      if (text) return next && !text.includes(next) ? `${text} ${next}` : text;
    }
  } catch {
    /* fall through to local mapping */
  }
  if (/denied|access_denied/i.test(raw))
    return 'Sign-in was denied on GitHub, so StanPress was not connected. Nothing changed — get a new code and approve it on GitHub if you want to connect.';
  if (/expired|expir/i.test(raw))
    return 'That code expired before it was approved. Get a new code and enter it on GitHub within the time shown.';
  if (/rate.?limit|403.*limit|429/i.test(raw))
    return 'GitHub is asking StanPress to slow down (rate limit). Wait a few minutes, then try again — your sites and drafts are safe.';
  if (/401|unauthorized|bad credentials|invalid token|token.*expired/i.test(raw))
    return 'GitHub did not accept that sign-in — it may have expired or been revoked. Sign in again to reconnect.';
  if (/404|not found/i.test(raw))
    return 'GitHub could not find that. Check the owner, repository, and branch names, and that this account can see the repo.';
  if (/network|fetch|offline|failed to fetch/i.test(raw))
    return 'StanPress could not reach GitHub. Check your internet connection, then try again.';
  return raw;
}

export const githubAdapter = {
  describeError(err: unknown): string {
    return describeGitHubErrorLocal(err);
  },

  async loadSavedSession(): Promise<{ token: string; user: UiUser | null } | null> {
    const saved = await githubSessionVault()?.load?.();
    if (!saved || typeof saved.token !== 'string' || !saved.token.trim()) return null;
    return { token: saved.token, user: normaliseUser(saved.user) };
  },

  /** Returns true only when the active backend survives an app restart. */
  async saveSession(token: string, user: UiUser): Promise<boolean> {
    const vault = githubSessionVault();
    if (!vault?.save) throw notReady('Secure GitHub session storage');
    await vault.save(token, user);
    return !String(secretStore()?.backend ?? '').startsWith('memory (browser QA only');
  },

  async clearSavedSession(): Promise<void> {
    await githubSessionVault()?.clear?.();
  },

  isAuthError(err: unknown): boolean {
    const candidate = err as Any;
    return candidate?.status === 401 || candidate?.code === 'auth_expired';
  },

  /**
   * Rate-limit / session state, only when the lib exposes it (module
   * getter or client property). Returns null when unknown — the UI
   * shows no banner rather than guessing.
   */
  async getRateLimitState(token = ''): Promise<GitHubRateLimitState | null> {
    try {
      const getter =
        Lib.getGitHubRateLimitState ?? Lib.getRateLimitState ?? Lib.githubRateLimitState ?? Lib.rateLimitState;
      let raw: Any =
        lastRateLimitRaw ?? (typeof getter === 'function' ? await getter(token || undefined) : getter);
      if (raw == null) {
        const client = ghClient(token);
        raw =
          (typeof client?.getRateLimitState === 'function' ? await client.getRateLimitState() : undefined) ??
          (typeof client?.getRateLimit === 'function' ? await client.getRateLimit() : undefined) ??
          client?.rateLimit ??
          client?.rateLimitState ??
          client?.lastRateLimit;
      }
      if (!raw || typeof raw !== 'object') return null;
      const remaining = Number(pick(raw, 'remaining', 'rateRemaining'));
      const limit = Number(pick(raw, 'limit', 'rateLimit'));
      const resetRaw = pick(raw, 'resetAt', 'reset', 'reset_at', 'retryAfter');
      const state: GitHubRateLimitState = {
        remaining: Number.isFinite(remaining) ? remaining : undefined,
        limit: Number.isFinite(limit) ? limit : undefined,
        resetAt:
          typeof resetRaw === 'number'
            ? new Date(resetRaw > 1e12 ? resetRaw : resetRaw * 1000).toISOString()
            : str(resetRaw) || undefined,
        message: str(pick(raw, 'message')) || undefined,
        sessionExpired: Boolean(pick(raw, 'sessionExpired', 'expired', 'unauthorized')) || undefined,
      };
      return Object.values(state).some((v) => v !== undefined) ? state : null;
    } catch {
      return null;
    }
  },

  async startDeviceFlow(
    clientId: string,
    onState?: (state: DeviceFlowUiState) => void,
  ): Promise<DeviceFlowStart> {
    onState?.('starting');
    // Blank field = built-in StanPress Beyond OAuth App (public client ID).
    const effectiveClientId = clientId.trim() || DEFAULT_SETTINGS.githubClientId;
    const client = ghClient('');
    const raw =
      (await client?.requestDeviceCode?.(effectiveClientId)) ??
      (await client?.startDeviceFlow?.(effectiveClientId));
    if (!raw) throw notReady('GitHub Device Flow');
    const userCode = str(pick(raw, 'userCode', 'user_code'));
    if (!userCode) {
      throw new Error('GitHub did not return a user code. Check the OAuth client ID and that Device Flow is enabled on the OAuth App.');
    }
    onState?.('waiting');
    return {
      deviceCode: str(pick(raw, 'deviceCode', 'device_code')),
      userCode,
      verificationUri: str(pick(raw, 'verificationUri', 'verification_uri'), 'https://github.com/login/device'),
      intervalSeconds: Number(pick(raw, 'interval', 'intervalSeconds') ?? 5) || 5,
      expiresInSeconds: Number(pick(raw, 'expiresIn', 'expires_in') ?? 900) || 900,
    };
  },

  async pollDeviceFlow(
    clientId: string,
    deviceCode: string,
    onState?: (state: DeviceFlowUiState) => void,
  ): Promise<DevicePollResult> {
    const effectiveClientId = clientId.trim() || DEFAULT_SETTINGS.githubClientId;
    const client = ghClient('');
    let raw: Any;
    try {
      raw =
        (await client?.pollDeviceTokenOnce?.(effectiveClientId, deviceCode)) ??
        (await client?.pollDeviceFlow?.(effectiveClientId, deviceCode));
    } catch (err) {
      const msg = errorMessage(err);
      if (/authorization_pending/i.test(msg)) return { status: 'pending' };
      if (/slow_down/i.test(msg)) return { status: 'pending', slowDown: true };
      if (/expired/i.test(msg)) {
        onState?.('expired');
        return { status: 'error', message: 'The device code expired. Start sign-in again.' };
      }
      if (/denied/i.test(msg)) {
        onState?.('denied');
        return { status: 'error', message: 'Sign-in was denied on GitHub.' };
      }
      onState?.('error');
      throw err;
    }
    if (raw == null) throw notReady('GitHub Device Flow polling');
    const token = str(pick(raw, 'accessToken', 'access_token', 'token'));
    switch (str(pick(raw, 'status'))) {
      case 'authorized':
        onState?.(token ? 'authorized' : 'error');
        return token
          ? { status: 'authorized', token, scope: str(pick(raw, 'scope')) || undefined }
          : { status: 'error', message: 'GitHub authorized but returned no token.' };
      case 'slow_down':
        return { status: 'pending', slowDown: true };
      case 'expired':
        onState?.('expired');
        return { status: 'error', message: 'The device code expired. Start sign-in again.' };
      case 'denied':
        onState?.('denied');
        return { status: 'error', message: 'Sign-in was denied on GitHub.' };
      default:
        if (token) onState?.('authorized');
        return token ? { status: 'authorized', token, scope: str(pick(raw, 'scope')) || undefined } : { status: 'pending' };
    }
  },

  async patLogin(token: string): Promise<UiUser> {
    const client = ghClient(token);
    const raw = (await client?.validatePat?.(token)) ?? (await client?.getMe?.());
    const user = normaliseUser(raw?.user ?? raw);
    if (!user) throw new Error('That token did not return a GitHub profile. Check it has repo access and has not expired.');
    return user;
  },

  /**
   * Detailed PAT check when the lib provides one (scopes / warnings /
   * expiry); otherwise the plain profile check. Never invents warnings.
   */
  async validatePatDetailed(
    token: string,
  ): Promise<{ user: UiUser; warnings: string[]; scopes?: string[] }> {
    const client = ghClient(token);
    const fn =
      Lib.validatePatDetailed ??
      (typeof client?.validatePatDetailed === 'function'
        ? (t: string) => client.validatePatDetailed(t)
        : undefined);
    if (typeof fn === 'function') {
      const raw: Any = await fn(token);
      if (raw && (raw.valid === false || raw.ok === false)) {
        throw new Error(
          str(pick(raw, 'message', 'error', 'reason')) ||
            'GitHub did not accept that token. Check it has not expired and can read/write your site repos.',
        );
      }
      const user = normaliseUser(raw?.user ?? raw?.profile ?? raw);
      if (user) {
        if (raw?.tokenInfo?.rateLimit) lastRateLimitRaw = raw.tokenInfo.rateLimit;
        const warningsRaw = [
          ...(Array.isArray(raw?.warnings) ? raw.warnings : []),
          ...(Array.isArray(raw?.tokenInfo?.warnings) ? raw.tokenInfo.warnings : []),
        ];
        const scopesRaw = pick(raw, 'scopes', 'scope') ?? raw?.tokenInfo?.scopes;
        return {
          user,
          warnings: [...new Set(warningsRaw.map((w: Any) => str(pick(w, 'message') ?? w)).filter(Boolean))],
          scopes: Array.isArray(scopesRaw)
            ? scopesRaw.map((s: Any) => str(s)).filter(Boolean)
            : typeof scopesRaw === 'string'
              ? scopesRaw.split(/[,\s]+/).filter(Boolean)
              : undefined,
        };
      }
      // Detailed shape without a profile: fall through to the profile check.
    }
    return { user: await githubAdapter.patLogin(token), warnings: [] };
  },

  async getMe(token: string): Promise<UiUser> {
    const client = ghClient(token);
    const user = normaliseUser(await client?.getMe?.());
    if (!user) throw notReady('GitHub profile lookup');
    return user;
  },

  async listRepos(token: string): Promise<UiRepo[]> {
    const client = ghClient(token);
    const raw = await client?.listRepos?.();
    if (!Array.isArray(raw)) throw notReady('Repository listing');
    return raw.map(normaliseRepo).filter((r): r is UiRepo => Boolean(r));
  },

  /** Granted scopes, or null when GitHub does not report them. */
  async tokenScopes(token: string): Promise<string[] | null> {
    const client = ghClient(token);
    const raw = await client?.getTokenScopes?.();
    return Array.isArray(raw) ? raw.map((x: Any) => str(x)).filter(Boolean) : null;
  },

  /** Validate a manually typed owner/repo (private included). Throws
   *  with GitHub's 403/404 when the token cannot see it. */
  async verifyRepo(token: string, owner: string, repo: string): Promise<UiRepo> {
    const client = ghClient(token);
    const raw = await client?.getRepo?.(owner, repo);
    const found = normaliseRepo(raw);
    if (!found) throw new Error(`GitHub could not confirm ${owner}/${repo}.`);
    return found;
  },

  async listBranches(token: string, owner: string, repo: string): Promise<string[]> {
    const client = ghClient(token);
    const raw = await client?.listBranches?.(owner, repo);
    if (!Array.isArray(raw)) throw notReady('Branch listing');
    return raw.map((b: Any) => (typeof b === 'string' ? b : str(pick(b, 'name')))).filter(Boolean);
  },

  /**
   * Pull = HEAD sha + recursive tree + text-file contents (composed here;
   * lib deliberately exposes the primitives). Binary/oversized files are
   * listed in the tree (so push diffs stay correct) but not downloaded.
   */
  async pullSite(token: string, site: UiSite, opts: {
    signal?: AbortSignal;
    onProgress?: (p: { stage: string; filesDone: number; filesTotal: number; bytesDone: number; bytesTotal: number }) => void;
  } = {}): Promise<PulledSite> {
    const client = ghClient(token);
    if (!client?.getHeadSha || !client?.getTree || !client?.getBlobTexts) {
      throw notReady('Site pull');
    }
    opts.onProgress?.({ stage: 'tree', filesDone: 0, filesTotal: 0, bytesDone: 0, bytesTotal: 0 });
    const headSha: string = await client.getHeadSha(site.owner, site.repo, site.branch, { signal: opts.signal });
    const tree: Any[] = await client.getTree(site.owner, site.repo, headSha, { signal: opts.signal });
    const blobs = (Array.isArray(tree) ? tree : []).filter((t) => t?.type === 'blob' && t?.path);
    const detection = typeof Lib.detectSiteProfile === 'function'
      ? Lib.detectSiteProfile(blobs) : undefined;
    // Selective batched pull — NEVER the whole-repo zipball (771 MB
    // buffered on Android hung pulls for an hour, v0.1.3). Editable
    // files only, GraphQL batches, progress + cancel + sha cache so a
    // cancelled/retried pull resumes instead of restarting.
    const selected = Lib.selectPullFiles(blobs, MAX_PULL_FILE_BYTES);
    await loadPersistedBlobCache(selected.map((t: Any) => str(t.sha)));
    const files: UiFile[] = await client.getBlobTexts(site.owner, site.repo,
      selected.map((t: Any) => ({ path: str(t.path), sha: str(t.sha), size: typeof t.size === 'number' ? t.size : undefined })),
      { signal: opts.signal, onProgress: opts.onProgress, cache: pullBlobCache });
    // Second pass: exactly the CSS/JS the pulled pages reference
    // (theme bundle incl. remaster, customizer global.css, plugin
    // assets — stanbeyond ~1.4 MB) so WordPress preview/editor can
    // reconstruct the site's real styling. Bulk asset trees stay
    // tree-only; this is referenced files only.
    try {
      const style = SiteStyle;
      const have = new Set(files.map((f: Any) => str(f.path)));
      const wanted = new Set(style.referencedAssetPaths(files));
      const extra = blobs.filter((t: Any) => wanted.has(str(t.path)) && !have.has(str(t.path))
        && (typeof t.size !== 'number' || t.size <= MAX_PULL_FILE_BYTES));
      if (extra.length) {
        await loadPersistedBlobCache(extra.map((t: Any) => str(t.sha)));
        const extraFiles: UiFile[] = await client.getBlobTexts(site.owner, site.repo,
          extra.map((t: Any) => ({ path: str(t.path), sha: str(t.sha), size: typeof t.size === 'number' ? t.size : undefined })),
          { signal: opts.signal, onProgress: opts.onProgress, cache: pullBlobCache });
        files.push(...extraFiles);
      }
    } catch (err) {
      if (opts.signal?.aborted) throw err;
      console.warn('[StanPress] referenced-asset pull failed; preview styling may be incomplete', err);
    }
    void persistBlobCache(files);
    if (files.length === 0) {
      throw new Error(
        `Pulled ${site.owner}/${site.repo}@${site.branch} but found no editable text files. Is this the right branch, and is it a static site?`,
      );
    }
    return {
      headSha,
      branch: site.branch,
      detection,
      files,
      tree: blobs.map((t) => ({ path: str(t.path), sha: str(t.sha), type: 'blob' as const })),
      pulledAt: new Date().toISOString(),
    };
  },

  async remoteHead(token: string, site: UiSite): Promise<string | null> {
    const client = ghClient(token);
    try {
      const sha = await client?.getHeadSha?.(site.owner, site.repo, site.branch);
      return typeof sha === 'string' && sha ? sha : null;
    } catch {
      return null;
    }
  },

  async atomicPush(
    token: string,
    site: UiSite,
    files: UiFile[],
    message: string,
    pulled: PulledSite,
  ): Promise<PushResult> {
    const client = ghClient(token);
    if (!client?.atomicPush || typeof Lib.buildPushPlan !== 'function') throw notReady('Atomic push');
    const plan = Lib.buildPushPlan({
      owner: site.owner,
      repo: site.repo,
      branch: site.branch,
      expectedHeadSha: pulled.headSha,
      message,
      files: files.map((f) => ({ path: f.path, content: f.content, deleted: (f as Any).deleted === true })),
      remoteTree: pulled.tree ?? [],
    });
    const raw = await client.atomicPush(plan);
    return {
      commitSha: str(pick(raw, 'commitSha', 'sha')) || undefined,
      branch: site.branch,
      message: `Pushed ${files.length} file${files.length === 1 ? '' : 's'} to ${site.owner}/${site.repo}@${site.branch}.`,
    };
  },
};

/* ------------------------------------------------------------------ */
/* Internet Archive                                                    */
/* ------------------------------------------------------------------ */

export interface IaSession {
  keys: IaKeys;
  email: string;
  validation?: 'pending' | 'verified' | 'unverified';
}

export interface IaUploadOptions {
  metadata?: { title?: string; creator?: string; description?: string };
  /** Called with 0–100 only if the lib reports progress; never faked. */
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
}

/** Plain-words Internet Archive error, preferring a lib describer. */
function describeIaErrorLocal(err: unknown): string {
  const raw = errorMessage(err);
  try {
    const fn = Lib.describeIaError ?? Lib.describeIAError ?? Lib.iaErrorMessage;
    if (typeof fn === 'function') {
      const described = fn(err);
      const message = typeof described === 'string' ? described : str(pick(described, 'message', 'detail'));
      const title = typeof described === 'object' ? str(pick(described, 'title')) : '';
      const text = title && message && !message.includes(title) ? `${title}. ${message}` : message || title;
      const next = typeof described === 'object' ? str(pick(described, 'nextStep', 'hint', 'action')) : '';
      if (text) return next && !text.includes(next) ? `${text} ${next}` : text;
    }
  } catch {
    /* fall through to local mapping */
  }
  if (/invalid credentials|login failed|401|403|unauthorized|forbidden/i.test(raw))
    return 'Internet Archive did not accept those S3 keys. Re-copy the access and secret keys from archive.org, then retry.';
  if (/identifier.*(taken|exists|in use)|already exists|409/i.test(raw))
    return 'That item name is already taken on archive.org. Pick a different identifier and upload again.';
  if (/too short|identifier/i.test(raw))
    return 'That item name (identifier) is not valid. Use 5–100 lowercase letters, numbers, dashes, dots, or underscores.';
  if (/network|fetch|offline|failed to fetch/i.test(raw))
    return 'StanPress could not reach archive.org. Check your internet connection, then retry — the file is still in the list below.';
  if (/abort|cancel/i.test(raw)) return 'Upload cancelled. The file is still in the list if you want to retry.';
  return raw;
}

export const iaAdapter = {
  describeError(err: unknown): string {
    return describeIaErrorLocal(err);
  },

  /** Validate before saving; raw keys never enter settings JSON or localStorage. */
  async connectSession(candidate: IaSession): Promise<IaSession> {
    const access = candidate.keys?.access?.trim() ?? '';
    const secret = candidate.keys?.secret?.trim() ?? '';
    if (!access || !secret) throw new Error('Both Internet Archive S3 keys are required.');
    const store = secretStore();
    if (
      !store ||
      store.backend !== 'tauri-secret-commands' ||
      typeof store.get !== 'function' ||
      typeof store.set !== 'function' ||
      typeof store.delete !== 'function'
    ) {
      throw new Error('Secure app credential storage is unavailable in this environment.');
    }
    const check = await this.validateIaKeys(access, secret);
    if (!check.ok) {
      throw new Error(check.message || 'Internet Archive rejected these S3 keys. Copy both keys again and retry.');
    }
    if (!check.verified) {
      throw new Error(`StanPress could not verify these keys with Internet Archive. Check your connection and retry before saving them.${check.message ? ` ${check.message}` : ''}`);
    }
    const accessName = Lib.SECRET_KEYS?.iaAccess ?? 'ia_access';
    const secretName = Lib.SECRET_KEYS?.iaSecret ?? 'ia_secret';
    const previousAccess = await store.get(accessName);
    const previousSecret = await store.get(secretName);
    try {
      await store.set(accessName, access);
      await store.set(secretName, secret);
    } catch (err) {
      // Restore the previous, still-valid pair if replacing either key failed.
      try {
        if (previousAccess) await store.set(accessName, previousAccess);
        else await store.delete(accessName);
        if (previousSecret) await store.set(secretName, previousSecret);
        else await store.delete(secretName);
      } catch { /* surface the original storage failure */ }
      throw new Error(`Internet Archive keys could not be saved in secure app storage: ${errorMessage(err)}`);
    }
    return {
      keys: { access, secret, email: candidate.keys.email },
      email: check.email || candidate.email,
      validation: 'verified',
    };
  },

  /** Read only the key pair from the app secret store; caller validates it asynchronously. */
  async restoreSavedSession(email = ''): Promise<IaSession | null> {
    const store = secretStore();
    if (!store || typeof store.get !== 'function') {
      throw new Error('Secure app credential storage is unavailable in this environment.');
    }
    const accessName = Lib.SECRET_KEYS?.iaAccess ?? 'ia_access';
    const secretName = Lib.SECRET_KEYS?.iaSecret ?? 'ia_secret';
    const [accessValue, secretValue] = await Promise.all([store.get(accessName), store.get(secretName)]);
    const access = typeof accessValue === 'string' ? accessValue.trim() : '';
    const secret = typeof secretValue === 'string' ? secretValue.trim() : '';
    if (!access && !secret) return null;
    if (!access || !secret) {
      await this.disconnect();
      return null;
    }
    return { keys: { access, secret }, email, validation: 'pending' };
  },

  /** Re-check a saved pair; invalid keys are removed, offline checks stay retryable. */
  async verifySession(session: IaSession): Promise<IaSession | null> {
    const check = await this.validateIaKeys(session.keys.access, session.keys.secret);
    if (check.ok && check.verified) {
      return {
        ...session,
        email: check.email || session.email,
        validation: 'verified',
      };
    }
    if (check.verified) {
      await this.disconnect();
      return null;
    }
    return { ...session, validation: 'unverified' };
  },

  /** Remove both IA keys from the OS keyring/app-private secret store. */
  async disconnect(): Promise<void> {
    const store = secretStore();
    if (!store || typeof store.delete !== 'function') {
      throw new Error('Secure app credential storage is unavailable in this environment.');
    }
    await Promise.all([
      store.delete(Lib.SECRET_KEYS?.iaAccess ?? 'ia_access'),
      store.delete(Lib.SECRET_KEYS?.iaSecret ?? 'ia_secret'),
    ]);
  },

  /**
   * Check S3 keys before saving or enabling uploads. `verified: false`
   * means the request could not confirm them, so callers must let the user
   * retry rather than treating the pair as valid.
   */
  async validateIaKeys(
    access: string,
    secret: string,
  ): Promise<{ ok: boolean; verified: boolean; message?: string; email?: string }> {
    const fn = Lib.validateIaKeys ?? Lib.iaValidateKeys ?? Lib.checkIaKeys ?? Lib.validateKeys;
    if (typeof fn !== 'function') return { ok: true, verified: false };
    const keys = { access, secret };
    let lastErr: unknown;
    for (const args of [[keys], [{ keys }], [access, secret]] as Any[][]) {
      try {
        const raw: Any = await fn(...args);
        if (typeof raw === 'boolean') {
          return raw
            ? { ok: true, verified: true }
            : { ok: false, verified: true, message: 'Internet Archive did not accept those keys. Copy them again from archive.org and check for missing characters.' };
        }
        if (raw && typeof raw === 'object') {
          const ok = raw.ok ?? raw.valid ?? raw.success;
          if (typeof ok === 'boolean') {
            const detail = str(pick(raw, 'message', 'detail', 'error', 'reason')) || undefined;
            // Distinguish a clear key rejection from an inconclusive
            // network/server response; callers reject both until verified.
            if (!ok && raw.code && raw.code !== 'invalid_keys') {
              return { ok: true, verified: false, message: detail };
            }
            return {
              ok,
              verified: true,
              message: detail,
              email: str(pick(raw, 'email', 'screenname')) || undefined,
            };
          }
          return { ok: true, verified: true, email: str(pick(raw, 'email', 'screenname')) || undefined };
        }
        return { ok: true, verified: true };
      } catch (err) {
        lastErr = err;
        // A clear auth refusal is an answer, not a shape mismatch.
        if (/401|403|invalid|unauthorized|forbidden|credentials/i.test(errorMessage(err))) break;
      }
    }
    const message = describeIaErrorLocal(lastErr);
    return /401|403|invalid|unauthorized|forbidden|credentials/i.test(errorMessage(lastErr))
      ? { ok: false, verified: true, message }
      : { ok: true, verified: false, message };
  },

  /** true = taken, false = free, null = could not check (never guessed). */
  async checkIdentifierExists(identifier: string): Promise<boolean | null> {
    const fn =
      Lib.checkIdentifierExists ?? Lib.iaIdentifierExists ?? Lib.identifierExists ?? Lib.checkIdentifier;
    if (typeof fn !== 'function') return null;
    try {
      const raw: Any = await fn(identifier);
      if (typeof raw === 'boolean') return raw;
      if (raw && typeof raw === 'object') {
        if (typeof raw.exists === 'boolean') return raw.exists;
        if (typeof raw.taken === 'boolean') return raw.taken;
        if (typeof raw.available === 'boolean') return !raw.available;
      }
      return null;
    } catch {
      return null;
    }
  },

  /** Suggested metadata from the lib when available; null otherwise. */
  defaultMetadata(input: { title?: string; filename?: string }): { title?: string; creator?: string } | null {
    const fn = Lib.defaultMetadata ?? Lib.iaDefaultMetadata ?? Lib.buildDefaultMetadata;
    if (typeof fn !== 'function') return null;
    try {
      let raw: Any;
      try {
        raw = fn(input);
      } catch {
        raw = fn(input.title ?? input.filename ?? '');
      }
      if (!raw || typeof raw !== 'object') return null;
      const title = str(pick(raw, 'title')) || undefined;
      const creator = str(pick(raw, 'creator')) || undefined;
      return title || creator ? { title, creator } : null;
    } catch {
      return null;
    }
  },

  /** true = link answered, false = it did not, null = could not check. */
  async verifyHotlink(url: string): Promise<{ ok: boolean | null; message: string }> {
    const fn = Lib.verifyHotlink ?? Lib.iaVerifyHotlink ?? Lib.checkHotlink;
    if (typeof fn === 'function') {
      try {
        const raw: Any = await fn(url, { retries: 1, retryBaseMs: 1500 });
        const ok = typeof raw === 'boolean' ? raw : typeof raw?.ok === 'boolean' ? raw.ok : null;
        return {
          ok,
          message:
            str(pick(raw, 'message', 'detail')) ||
            (ok === true
              ? 'Link works — the file is reachable on archive.org.'
              : ok === false
                ? 'That link did not answer yet. New uploads can take a minute to appear; try again shortly.'
                : 'Could not check that link from here. Open it on archive.org to confirm.'),
        };
      } catch {
        return { ok: null, message: 'Could not check that link from here. Open it on archive.org to confirm.' };
      }
    }
    try {
      const res = await httpFetch(url, { method: 'HEAD' });
      return res.ok
        ? { ok: true, message: 'Link works — the file is reachable on archive.org.' }
        : { ok: false, message: `That link answered HTTP ${res.status}. New uploads can take a minute to appear; try again shortly.` };
    } catch {
      return { ok: null, message: 'Could not check that link from here. Open it on archive.org to confirm.' };
    }
  },

  /** First free identifier near `base` via lib; null = could not check. */
  async suggestIdentifier(base: string): Promise<string | null> {
    if (typeof Lib.suggestIdentifier !== 'function') return null;
    try {
      const raw: Any = await Lib.suggestIdentifier(base);
      return typeof raw === 'string' && raw ? raw : null;
    } catch {
      return null;
    }
  },

  /** Pre-upload file guidance (kind/mediatype/warnings) via lib; null if absent. */
  describeFile(file: File): { kind: string; mediatype: string; warnings: string[] } | null {
    if (typeof Lib.describeFileForUpload !== 'function') return null;
    try {
      const raw: Any = Lib.describeFileForUpload({ name: file.name, size: file.size, type: file.type });
      if (!raw || typeof raw !== 'object') return null;
      return {
        kind: str(pick(raw, 'kind'), 'file'),
        mediatype: str(pick(raw, 'mediatype'), 'data'),
        warnings: Array.isArray(raw.warnings) ? raw.warnings.map((w: Any) => str(w)).filter(Boolean) : [],
      };
    } catch {
      return null;
    }
  },

  async upload(
    session: IaSession,
    file: File,
    identifier: string,
    opts: IaUploadOptions = {},
  ): Promise<{ identifier: string; url: string; warnings: string[]; attempts?: number }> {
    const uploadFn = Lib.iaUpload ?? Lib.iaUploadWithProgress ?? Lib.uploadToIa;
    if (typeof uploadFn !== 'function') throw notReady('Internet Archive upload');
    const fallbackTitle = file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ');
    // Lib defaultMetadata supplies mediatype/date/humanized title; explicit
    // UI metadata wins. Extra fields are ignored by lib versions that do
    // not support them yet — progress is only ever reported when the lib
    // actually calls back (browser fetch has no byte progress, so the lib
    // reports phases: start/retry/done/failed, mapped to 0/keep/100/keep).
    let libDefaults: Any = {};
    try {
      if (typeof Lib.defaultMetadata === 'function') {
        libDefaults = Lib.defaultMetadata({
          filename: file.name,
          contentType: file.type || undefined,
          creator: opts.metadata?.creator?.trim() || undefined,
        }) ?? {};
      }
    } catch {
      libDefaults = {};
    }
    const raw = await uploadFn({
      identifier,
      filename: file.name,
      keys: session.keys,
      body: file,
      contentType: file.type || undefined,
      sizeBytes: file.size,
      metadata: {
        ...libDefaults,
        title: opts.metadata?.title?.trim() || str(pick(libDefaults, 'title')) || fallbackTitle,
        ...(opts.metadata?.creator?.trim() ? { creator: opts.metadata.creator.trim() } : {}),
        ...(opts.metadata?.description?.trim() ? { description: opts.metadata.description.trim() } : {}),
      },
      onProgress: opts.onProgress
        ? (progress: Any) => {
            if (progress && typeof progress === 'object' && typeof progress.phase === 'string') {
              if (progress.phase === 'start' && progress.attempt === 1) opts.onProgress?.(0);
              else if (progress.phase === 'done') opts.onProgress?.(100);
              return;
            }
            const pct =
              typeof progress === 'number'
                ? progress <= 1
                  ? progress * 100
                  : progress
                : Number(pick(progress, 'percent', 'percentage')) ||
                  (Number(pick(progress, 'loaded')) / Math.max(1, Number(pick(progress, 'total')))) * 100;
            if (Number.isFinite(pct)) opts.onProgress?.(Math.min(100, Math.max(0, Math.round(pct))));
          }
        : undefined,
      signal: opts.signal,
    });
    const id = str(pick(raw, 'identifier'), identifier);
    return {
      identifier: id,
      url: str(
        pick(raw, 'hotlink', 'url'),
        `https://archive.org/download/${id}/${encodeURIComponent(file.name)}`,
      ),
      warnings: Array.isArray(raw?.warnings) ? raw.warnings.map((w: Any) => str(w)).filter(Boolean) : [],
      attempts: typeof raw?.attempts === 'number' ? raw.attempts : undefined,
    };
  },

  /** Embed markup via lib (kind derived from filename); local fallback. */
  buildEmbed(
    kind: 'video' | 'audio' | 'image' | 'pdf' | 'file',
    identifier: string,
    filename: string,
    title: string,
  ): string {
    try {
      if (typeof Lib.buildEmbedMarkup === 'function') {
        const markup = Lib.buildEmbedMarkup({
          identifier,
          filename,
          kind,
          title: title || undefined,
          alt: title || undefined,
          caption: kind !== 'image' && title ? title : undefined,
        });
        if (typeof markup === 'string' && markup.trim()) return markup;
      }
    } catch {
      /* identifier not yet valid etc. — fall through */
    }
    const src = `https://archive.org/download/${encodeURIComponent(identifier)}/${encodeURIComponent(filename)}`;
    const safeTitle = title.replace(/"/g, '&quot;');
    if (kind === 'video') return `<video controls preload="metadata" src="${src}"${safeTitle ? ` title="${safeTitle}"` : ''}></video>`;
    if (kind === 'audio') return `<audio controls preload="metadata" src="${src}"${safeTitle ? ` title="${safeTitle}"` : ''}></audio>`;
    if (kind === 'pdf')
      return `<iframe src="${src}"${safeTitle ? ` title="${safeTitle}"` : ''} loading="lazy" width="100%" height="600"></iframe><p><a href="${src}" download>Download ${filename.replace(/</g, '&lt;')}</a></p>`;
    if (kind === 'file') return `<a href="${src}" download>${safeTitle || filename.replace(/</g, '&lt;')}</a>`;
    return `<img src="${src}" alt="${safeTitle}" loading="lazy" />`;
  },
};

/* ------------------------------------------------------------------ */
/* Transform (HTML <-> Gutenberg blocks)                               */
/* ------------------------------------------------------------------ */

export const transformAdapter = {
  htmlToBlocks(html: string): string | null {
    try {
      const raw = Lib.htmlToBlocks?.(html);
      if (typeof raw === 'string') return raw;
      return str(pick(raw, 'blocks', 'markup', 'html')) || null;
    } catch {
      return null;
    }
  },
  blocksToHtml(blocks: string): string | null {
    try {
      const raw = Lib.blocksToHtml?.(blocks);
      return typeof raw === 'string' ? raw : null;
    } catch {
      return null;
    }
  },
  /** Full-document reconstruction: preserves head/assets/body attrs. */
  reconstructEditedPage(originalHtml: string, blocks: string): string | null {
    try {
      const raw = Lib.reconstructEditedPage?.(originalHtml, blocks);
      return typeof raw === 'string' ? raw : null;
    } catch {
      return null;
    }
  },
};

/* ------------------------------------------------------------------ */
/* MCP (clients cached so AI chat can dispatch to the same servers)    */
/* ------------------------------------------------------------------ */

const mcpClients = new Map<string, { signature: string; client: Any }>();

function mcpClientFor(server: UiMcpServer): Any {
  const config = toMcpConfig(server);
  const signature = JSON.stringify(config);
  const cached = mcpClients.get(server.id);
  if (cached?.signature === signature) return cached.client;
  if (cached) {
    try { void cached.client.close?.(); } catch { /* stale transport is discarded */ }
  }
  if (typeof Lib.McpClient?.forServer !== 'function') return null;
  const client = Lib.McpClient.forServer(config, {
    isDesktop: isTauri() && !isAndroid(),
    invoke: tauriInvoke(),
  });
  mcpClients.set(server.id, { signature, client });
  return client;
}

const YOUTUBE_REFRESH_SECRET = 'youtube_refresh_token';

function base64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function requireDesktopInvoke() {
  const invoke = tauriInvoke();
  if (!invoke || isAndroid()) throw new Error('YouTube Google authorization currently requires the desktop app.');
  return invoke;
}

function requireAndroidInvoke() {
  const invoke = tauriInvoke();
  if (!invoke || !isAndroid()) throw new Error('Android YouTube authorization is only available in the Android app.');
  return invoke;
}

export interface YouTubeAuthorizationSession {
  state: string;
  codeVerifier: string;
  redirectUri: string;
  authorizationUrl: string;
}

/** Native desktop Google OAuth using an ephemeral loopback callback + PKCE. */
export const youtubeAdapter = {
  /** Android Google AuthorizationClient; returns a short-lived token to memory only. */
  async authorizeAndroid(): Promise<string> {
    const invoke = requireAndroidInvoke();
    const result = await invoke('plugin:stanpress-youtube-auth|authorize') as Any;
    const token = str(pick(result, 'accessToken'));
    if (!token) throw new Error('Google did not return a YouTube access token.');
    return token;
  },

  async startAuthorization(clientId: string): Promise<YouTubeAuthorizationSession> {
    if (!clientId.trim()) throw new Error('Add a Google OAuth desktop client ID before connecting YouTube.');
    const invoke = requireDesktopInvoke();
    const state = base64Url(crypto.getRandomValues(new Uint8Array(32)));
    const codeVerifier = base64Url(crypto.getRandomValues(new Uint8Array(48)));
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(codeVerifier));
    const codeChallenge = base64Url(new Uint8Array(digest));
    const port = Number(await invoke('youtube_oauth_start', { oauthState: state }));
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Could not start the local Google sign-in callback.');
    const redirectUri = `http://127.0.0.1:${port}/`;
    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    url.search = new URLSearchParams({
      client_id: clientId.trim(),
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'https://www.googleapis.com/auth/youtube.readonly',
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
      state,
      access_type: 'offline',
      prompt: 'consent',
    }).toString();
    return { state, codeVerifier, redirectUri, authorizationUrl: url.toString() };
  },

  async finishAuthorization(clientId: string, session: YouTubeAuthorizationSession): Promise<string> {
    const invoke = requireDesktopInvoke();
    const query = String(await invoke('youtube_oauth_wait', { oauthState: session.state }));
    const params = new URLSearchParams(query);
    if (params.get('state') !== session.state) throw new Error('Google sign-in state did not match. Please try again.');
    if (params.get('error')) throw new Error(`Google sign-in was not completed: ${params.get('error_description') || params.get('error')}`);
    const code = params.get('code');
    if (!code) throw new Error('Google did not return an authorization code.');
    const result = await invoke('youtube_oauth_exchange', {
      clientId: clientId.trim(), code, codeVerifier: session.codeVerifier, redirectUri: session.redirectUri,
    }) as Any;
    if (!result || typeof result.access_token !== 'string') throw new Error('Google did not return an access token.');
    if (typeof result.refresh_token === 'string' && result.refresh_token) {
      await secretStore()?.set?.(YOUTUBE_REFRESH_SECRET, result.refresh_token);
    }
    return result.access_token;
  },

  async refreshAccessToken(clientId: string): Promise<string | null> {
    if (!clientId.trim()) return null;
    const refreshToken = await secretStore()?.get?.(YOUTUBE_REFRESH_SECRET);
    if (typeof refreshToken !== 'string' || !refreshToken) return null;
    const invoke = requireDesktopInvoke();
    const result = await invoke('youtube_refresh_access_token', {
      clientId: clientId.trim(), refreshToken,
    }) as Any;
    if (!result || typeof result.access_token !== 'string') throw new Error('Google did not return a refreshed access token.');
    return result.access_token;
  },

  async disconnect(): Promise<void> {
    if (!isAndroid()) await secretStore()?.delete?.(YOUTUBE_REFRESH_SECRET);
  },
};

export const mcpAdapter = {
  async listTools(servers: UiMcpServer[]): Promise<UiMcpTool[]> {
    const enabled = servers.filter((s) => s.enabled && !(isAndroid() && s.transport === 'stdio'));
    if (enabled.length === 0) return [];
    if (typeof Lib.McpClient?.forServer !== 'function') throw notReady('MCP client');
    const tools: UiMcpTool[] = [];
    const failures: string[] = [];
    for (const server of enabled) {
      try {
        const client = mcpClientFor(server);
        await client.initialize?.();
        const list: Any[] = (await client.listTools?.()) ?? [];
        for (const tool of Array.isArray(list) ? list : []) {
          tools.push({
            name: str(pick(tool, 'name'), 'unnamed-tool'),
            description: str(pick(tool, 'description')) || undefined,
            serverName: server.name,
          });
        }
      } catch (err) {
        mcpClients.delete(server.id);
        failures.push(`${server.name}: ${errorMessage(err)}`);
      }
    }
    if (tools.length === 0 && failures.length > 0) {
      throw new Error(failures.join(' · '));
    }
    return tools;
  },
};

/* ------------------------------------------------------------------ */
/* AI                                                                  */
/* ------------------------------------------------------------------ */

export interface AiReply {
  content: string;
  toolCalls: Array<{ name: string; detail: string }>;
  /** Full page HTML if the model edited the page via page tools. */
  editedHtml?: string;
}

export const aiAdapter = {
  async chatWithTools(
    config: UiAiConfig,
    messages: ChatMessage[],
    servers: UiMcpServer[],
    context: { siteName?: string; pagePath?: string; pageHtml?: string },
  ): Promise<AiReply> {
    if (!config.endpoint.trim() || !config.model.trim()) {
      throw new Error('Set an AI endpoint and model first (AI / MCP screen).');
    }
    if (typeof Lib.AiClient !== 'function') throw notReady('AI chat');
    const client = new Lib.AiClient(toAiConfig(config));

    const lastUser = [...messages].reverse().find((m) => m.role === 'user');
    const history = messages
      .filter((m) => m !== lastUser && (m.role === 'user' || m.role === 'assistant'))
      .map((m) => `${m.role}: ${m.content}`)
      .join('\n')
      .slice(-6000);

    // PageEditor over the current page: model edits block markup, we
    // convert back to static HTML for the draft + live preview.
    let pageBlocks =
      (context.pageHtml ? transformAdapter.htmlToBlocks(context.pageHtml) : null) ??
      context.pageHtml ??
      '';
    let pageCss = '';
    let pageJs = '';
    let edited = false;
    const editor = {
      getPage: () => ({
        path: context.pagePath ?? 'index.html',
        title: context.siteName ?? 'Page',
        blocks: pageBlocks,
        css: pageCss,
        js: pageJs,
      }),
      updateBlockMarkup: (markup: string) => {
        pageBlocks = markup;
        edited = true;
      },
      injectPageCss: (css: string) => {
        pageCss = css;
        edited = true;
      },
      injectPageJs: (js: string) => {
        pageJs = js;
        edited = true;
      },
    };

    // MCP tools (namespaced by lib) + dispatch back to cached clients.
    const extraTools: Any[] = [];
    const serverById = new Map<string, UiMcpServer>();
    for (const server of servers.filter((s) => s.enabled && !(isAndroid() && s.transport === 'stdio'))) {
      try {
        const mcp = mcpClientFor(server);
        if (!mcp?.toAiTools) continue;
        extraTools.push(...(await mcp.toAiTools(server.id)));
        serverById.set(server.id, server);
      } catch {
        /* server unreachable — chat still works without its tools */
      }
    }

    const toolCalls: Array<{ name: string; detail: string }> = [];
    const result = await client.runWithTools(lastUser?.content ?? '', editor, {
      systemPrompt:
        `${str(Lib.DEFAULT_SYSTEM_PROMPT, 'You are the StanPress Beyond page assistant.')}\n` +
        (context.siteName ? `Site: ${context.siteName}. ` : '') +
        (context.pagePath ? `Current page: ${context.pagePath}. ` : '') +
        'Use the page tools to edit; your edits land in a local draft for live preview and are never pushed automatically.' +
        (history ? `\n\nEarlier conversation:\n${history}` : ''),
      extraTools,
      extraDispatch: async (call: Any) => {
        const parsed = Lib.McpClient?.parseAiToolName?.(str(call?.function?.name));
        const server = parsed ? serverById.get(parsed.serverId) : undefined;
        if (!parsed || !server) return JSON.stringify({ error: 'unknown MCP tool' });
        const mcp = mcpClientFor(server);
        const args = JSON.parse(str(call?.function?.arguments, '{}') || '{}') as Record<string, unknown>;
        const out = await mcp.callTool(parsed.tool, args);
        return typeof Lib.McpClient?.resultToText === 'function'
          ? Lib.McpClient.resultToText(out)
          : JSON.stringify(out ?? null);
      },
      onToolCall: (call: Any, detail: string) => {
        toolCalls.push({ name: str(call?.function?.name, 'tool'), detail: str(detail).slice(0, 2000) });
      },
    });

    let editedHtml: string | undefined;
    if (edited) {
      try {
        editedHtml =
          typeof Lib.blocksToStaticHtml === 'function'
            ? Lib.blocksToStaticHtml(pageBlocks, {
                title: context.siteName ?? 'Page',
                css: pageCss || undefined,
                js: pageJs || undefined,
              })
            : (transformAdapter.blocksToHtml(pageBlocks) ?? undefined);
      } catch {
        editedHtml = transformAdapter.blocksToHtml(pageBlocks) ?? undefined;
      }
    }

    return {
      content: str(pick(result, 'text', 'content')) || '(The model returned no text — see tool results below.)',
      toolCalls,
      editedHtml,
    };
  },
};

/* ------------------------------------------------------------------ */
/* WordPress Playground                                                */
/* ------------------------------------------------------------------ */

export interface PlaygroundHandle {
  /** Exact remote.html URL booted (bundled loopback in shipping builds). */
  remoteUrl: string;
  exportHtml?: () => Promise<string | null>;
  /** Sync edited WP pages + captured settings profile back to draft
   *  file changes. includeSettingsProfile=false keeps settings only
   *  in the local cache (user declined the repo file). */
  syncToDraft?: (includeSettingsProfile?: boolean) => Promise<Record<string, string>>;
  /** Settings preservation summary / failure for this boot. */
  settingsSummary?: string;
  settingsError?: string;
  /** Author profiles imported into WP (pfps + local switcher). */
  authorsSummary?: string;
  authorsError?: string;
  importedPages?: number;
  /** Set when WordPress booted but the site import failed/paused;
   *  the editor stays usable and resumeImport() retries in place. */
  importError?: string;
  /** Reconstructed site styling summary / failure (preview+editor). */
  styleSummary?: string;
  styleError?: string;
  /** Full theme/plugin inventory with per-item status. */
  inventory?: Array<{ kind: string; slug: string; status: string; note?: string; detail?: string }>;
  importCancelled?: boolean;
  resumeImport?: (signal?: AbortSignal) => Promise<number>;
  /** Orion-Synthexis settings from WP options (Plugins screen is
   * source of truth); null when plugin inactive/unavailable. */
  readAiSettings?: () => Promise<Record<string, unknown> | null>;
  dispose?: () => void;
}

const LS_PLAYGROUND_PERSISTED = 'stanpress-beyond:playground-persisted-v1';

/**
 * Resolve the Playground runtime origin. Shipping path (Tauri): start the
 * Rust loopback server over the bundled self-hosted Playground assets
 * (resources/playground, staged by scripts/stage-playground.mjs with the
 * patched StanPress core baked into wp.zip) and boot remote.html from
 * there — fully offline, no playground.wordpress.net. The loopback port
 * is deterministic (src-tauri) because OPFS persistence is origin-keyed.
 * Browser dev/QA: window.__STANPRESS_PLAYGROUND_REMOTE_URL__ override, or
 * VITE_PLAYGROUND_REMOTE_URL at build time. No override in a plain
 * browser falls back to the public Playground (stock WP, online) and is
 * labelled as such in the console — never the shipping path.
 */
async function resolvePlaygroundRemoteUrl(): Promise<string> {
  const override = (window as Any).__STANPRESS_PLAYGROUND_REMOTE_URL__;
  if (typeof override === 'string' && override) return override;
  const invoke = tauriInvoke();
  if (invoke) {
    const info: Any = await invoke('playground_server_start', {});
    const base = str(pick(info, 'baseUrl', 'base_url'));
    if (!base) throw new Error('Bundled Playground server started without a base URL.');
    return new URL('remote.html', base.endsWith('/') ? base : `${base}/`).href;
  }
  const envUrl = (import.meta as Any).env?.VITE_PLAYGROUND_REMOTE_URL;
  if (typeof envUrl === 'string' && envUrl) return envUrl;
  console.warn(
    '[StanPress] No bundled Playground runtime (not in Tauri, no override): ' +
      'falling back to playground.wordpress.net — stock WordPress, online only.',
  );
  return 'https://playground.wordpress.net/remote.html';
}

export async function bootPlaygroundAdapter(
  iframe: HTMLIFrameElement,
  opts: {
    siteName?: string; pagePath?: string;
    files?: Array<{path:string;content:string;base64?:string}>;
    dirty?: Record<string,string>;
    /** Identity for the import checkpoint (site id + pulled head). */
    importKey?: string;
    onImportProgress?: (p: ImportProgress) => void;
    /** Fires once WordPress itself has booted, before import starts. */
    onBooted?: () => void;
    importSignal?: AbortSignal;
    /** Every theme/plugin slug detected in the export tree. */
    inventory?: { themes: string[]; plugins: string[]; muPlugins: string[] };
  },
): Promise<PlaygroundHandle> {
  if (typeof Lib.buildClientOptions !== 'function') throw notReady('WordPress Playground boot');
  const remoteUrl = await resolvePlaygroundRemoteUrl();
  const hasPersistedSite = (() => {
    try {
      return localStorage.getItem(LS_PLAYGROUND_PERSISTED) === remoteUrl;
    } catch {
      return false;
    }
  })();
  const raw: Any = await startPlaygroundWeb(
    Lib.buildClientOptions(iframe, {
      siteTitle: opts.siteName ?? 'StanPress Beyond',
      landingPage: '/wp-admin/edit.php?post_type=page',
      remoteUrl,
      hasPersistedSite,
    }),
  );
  // startPlaygroundWeb resolves with the client once connected; isReady()
  // (3.1.72) settles when the blueprint has run and WP is navigable.
  if (typeof raw?.isReady === 'function') await raw.isReady();
  else if (raw?.onReady && typeof raw.onReady.then === 'function') await raw.onReady;
  opts.onBooted?.();
  try {
    // Marker value = the exact remoteUrl: OPFS is keyed by that origin,
    // so a different origin must not claim a persisted site exists.
    localStorage.setItem(LS_PLAYGROUND_PERSISTED, remoteUrl);
  } catch {
    /* private mode — next boot reinstalls, drafts in GitHub are safe */
  }
  // The Playground client API is run({ code }) — there is NO runPHP
  // method (blueprint step name only); the remote proxy fabricates any
  // property as a function, which is how v0.1.5 died with
  // "Cannot read properties of undefined (reading 'apply')".
  const runPhp = (php: string) => runPhpOnClient(raw, php);
  const exportHtml = async (): Promise<string | null> => {
    const text = await runPhp(
      `<?php require '/wordpress/wp-load.php'; ` +
      `$p = get_posts(['post_type' => 'page', 'posts_per_page' => 1, 'orderby' => 'modified', 'order' => 'DESC']); ` +
      `echo $p ? apply_filters('the_content', $p[0]->post_content) : '';`);
    return text.trim() ? text : null;
  };
  let importedPages = 0;
  let importError: string | undefined;
  let importCancelled = false;
  // Import is resumable in place: WordPress has already booted, so a
  // failed/paused import must not be reported as a boot failure and
  // Resume must not reboot WordPress.
  let styleSummary: string | undefined;
  let styleError: string | undefined;
  // Style first: install the reconstructed theme (site's own CSS/JS,
  // body/html attrs, menu) before pages import, so preview and the
  // Gutenberg canvas look like the real site, not stock WordPress.
  const doStyle = async (): Promise<void> => {
    if (!opts.files?.length) return;
    const style = SiteStyle;
    const profile = style.parseSiteStyle(opts.files);
    if (!profile || profile.sequence.length === 0) return;
    const out = JSON.parse(await runPhp(
      style.buildSiteStylePhp(profile, opts.siteName ?? 'StanPress Beyond')));
    if (out?.error) throw new Error(out.error);
    styleSummary = profile.summary;
    styleError = undefined;
  };
  let inventoryItems: PlaygroundHandle['inventory'];
  // Install/activate/reconstruct EVERY detected theme/plugin, not
  // just the active theme: hub copies installed, frontend plugins
  // activated, backend tooling inactive, per-item status recorded.
  // Failure is non-fatal — reconstructed assets carry styling offline.
  const doInventory = async (): Promise<void> => {
    if (!opts.files?.length) return;
    try {
      const style = SiteStyle;
      const profile = style.parseSiteStyle(opts.files);
      const fromFiles = (kind: string) => [...new Set(opts.files!
        .map((f) => f.path.match(new RegExp(`wp-content/${kind}/([^/]+)/`))?.[1])
        .filter(Boolean) as string[])].sort();
      const plan = style.buildInventoryPlan({
        themes: opts.inventory?.themes?.length ? opts.inventory.themes : fromFiles('themes'),
        plugins: opts.inventory?.plugins?.length ? opts.inventory.plugins : fromFiles('plugins'),
        muPlugins: opts.inventory?.muPlugins ?? fromFiles('mu-plugins'),
        activeTheme: profile?.theme,
        referencedPlugins: profile?.plugins ?? [],
      });
      if (!plan.length) return;
      // Host-download missing hub zips (native HTTP) into Playground
      // FS; PHP then installs locally. PHP-WASM download_url proved
      // unreliable for hub zips in QA.
      try {
        const check = JSON.parse(await runPhp(style.buildInventoryCheckPhp(plan)));
        const missing: Array<{ kind: string; slug: string }> = check.missing ?? [];
        if (missing.length && typeof raw?.writeFile === 'function') {
          try { await (raw.mkdirTree ?? raw.mkdir)?.call(raw, '/wordpress/wp-content/uploads/stanpress-hub'); } catch { /* exists */ }
          for (const m of missing) {
            try {
              const res = await httpFetch(
                `https://downloads.wordpress.org/${m.kind}/${m.slug}.zip`);
              if (!res.ok) continue; // hub-unavailable recorded by PHP
              const buf = new Uint8Array(await res.arrayBuffer());
              if (buf.length > 80_000_000) continue;
              await raw.writeFile(
                `/wordpress/wp-content/uploads/stanpress-hub/${m.slug}.zip`, buf);
            } catch { /* offline: PHP records status, assets carry styling */ }
          }
        }
      } catch { /* check failed: PHP download fallback still runs */ }
      const out = JSON.parse(await runPhp(style.buildInventoryPhp(plan)));
      if (out?.error) throw new Error(out.error);
      inventoryItems = out.items;
      const summary = style.summarizeInventory(out.items);
      styleSummary = styleSummary ? `${styleSummary}. ${summary}.` : `${summary}.`;
    } catch (err) {
      styleError = styleError
        ?? `Theme/plugin inventory install incomplete: ${err instanceof Error ? err.message : String(err)}`;
    }
  };
  // Settings preservation: restore theme/plugin/customizer settings
  // from the repo profile (.stanpress/settings.json) or local cache,
  // merged over export-inferred settings. Hash-gated: re-booting with
  // the same profile never clobbers changes made inside WordPress;
  // a changed profile (new pull) applies. Non-fatal on failure.
  let settingsSummary: string | undefined;
  let settingsError: string | undefined;
  const settingsCacheKey = `stanpress-beyond:settings-profile:${opts.importKey ?? opts.siteName ?? 'site'}`;
  const doSettingsRestore = async (): Promise<void> => {
    if (!opts.files?.length) return;
    try {
      const settings = await import('../lib/siteSettings');
      const inferred = settings.inferSettingsFromExport(opts.files);
      const inRepo = settings.findSettingsProfile(opts.files, opts.dirty ?? {});
      let cached: import('../lib/siteSettings').SettingsProfile | null = null;
      try { cached = settings.parseProfile(localStorage.getItem(settingsCacheKey)); } catch { /* no cache */ }
      const captured = inRepo?.profile ?? cached;
      const profile = settings.mergeProfiles(inferred, captured);
      const hash = settings.profileHash(profile);
      let appliedHash: string | null = null;
      try { appliedHash = localStorage.getItem(`${settingsCacheKey}:applied`); } catch { /* apply */ }
      if (appliedHash === hash) {
        settingsSummary = `Settings already applied (${settings.summarizeProfile(profile)}); in-WordPress changes kept.`;
        return;
      }
      const out = JSON.parse(await runPhp(settings.buildRestoreSettingsPhp(profile)));
      if (out?.error) throw new Error(out.error);
      try {
        localStorage.setItem(`${settingsCacheKey}:applied`, hash);
        localStorage.setItem(settingsCacheKey, settings.serializeProfile(profile));
      } catch { /* cache is best-effort; repo profile is durable */ }
      settingsSummary = inRepo
        ? `Settings restored from ${inRepo.path} (${settings.summarizeProfile(profile)}).`
        : cached
          ? `Settings restored from this device's cache (${settings.summarizeProfile(profile)}).`
          : `Settings inferred from your static export (${settings.summarizeProfile(profile)}); publish once to save them in .stanpress/settings.json for every future pull.`;
      settingsError = undefined;
    } catch (err) {
      settingsError = err instanceof Error ? err.message : String(err);
    }
  };
  // Author profiles first: WP users (with pfps) must exist before
  // pages import so each page lands with its correct author, and
  // the password-less local switcher (admin bar + Users screen) has
  // profiles to offer. Merged inferred+captured, same profile the
  // settings restore uses; idempotent on re-boot/resume.
  let authorsSummary: string | undefined;
  let authorsError: string | undefined;
  const doAuthors = async (): Promise<void> => {
    if (!opts.files?.length) return;
    try {
      const settings = await import('../lib/siteSettings');
      const inferred = settings.inferSettingsFromExport(opts.files);
      const inRepo = settings.findSettingsProfile(opts.files, opts.dirty ?? {});
      let cached: import('../lib/siteSettings').SettingsProfile | null = null;
      try { cached = settings.parseProfile(localStorage.getItem(settingsCacheKey)); } catch { /* no cache */ }
      const profile = settings.mergeProfiles(inferred, inRepo?.profile ?? cached);
      if (!profile.authors.length) {
        authorsSummary = 'No author profiles detected in this export.';
        return;
      }
      // Local uploaded pfps: write the exact pulled bytes into WP
      // uploads so PHP can register a media attachment. The repo
      // file itself is never copied/altered on publish; Gravatar /
      // remote pfps stay hotlinks (URL preserved byte-identical).
      if (typeof raw?.writeFile === 'function') {
        for (const author of profile.authors) {
          const avatarPath = author.avatar?.path;
          if (!avatarPath) continue;
          const file = opts.files.find((f) => f.path === avatarPath);
          if (!file) continue;
          try {
            await (raw.mkdirTree ?? raw.mkdir)?.call(
              raw, '/wordpress/wp-content/uploads/stanpress-avatars');
            const bytes = file.base64
              ? Uint8Array.from(atob(file.base64), (c) => c.charCodeAt(0))
              : new TextEncoder().encode(file.content);
            await raw.writeFile(
              `/wordpress/wp-content/uploads/stanpress-avatars/${avatarPath.split('/').pop()}`,
              bytes);
          } catch { /* avatar URL meta hotlink still applies */ }
        }
      }
      const out = JSON.parse(await runPhp(AuthorProfiles.buildRestoreAuthorsPhp(
        profile.authors,
        { selection: profile.authorSelection, source: profile.source })));
      if (out?.error) throw new Error(out.error);
      authorsSummary = `Author profiles ready in WordPress: ${AuthorProfiles.summarizeAuthors(profile.authors)}. `
        + 'Switch profiles password-less from the WordPress admin bar or Users screen (local Playground only).';
      authorsError = undefined;
    } catch (err) {
      authorsError = err instanceof Error ? err.message : String(err);
    }
  };
  const doImport = async (signal?: AbortSignal): Promise<number> => {
    if (!opts.files?.length) return 0;
    try { await doStyle(); } catch (err) {
      styleError = err instanceof Error ? err.message : String(err);
    }
    await doAuthors();
    const sync = WpSiteSync;
    const pageFiles = sync.orderedPageFiles(opts.files);
    const allPaths = pageFiles.map((f) => f.path);
    const key = sync.importCheckpointKey(opts.importKey ?? opts.siteName ?? 'site', allPaths);
    const LS_CHECKPOINT = 'stanpress-beyond:wp-import-checkpoint-v1';
    let checkpoint: ImportCheckpoint | null = null;
    try { checkpoint = sync.parseImportCheckpoint(localStorage.getItem(LS_CHECKPOINT), key); } catch { /* fresh */ }
    const size = sync.IMPORT_BATCH_SIZE;
    const authorByPath = AuthorProfiles.detectAuthors(opts.files).authorByPath;
    const result = await sync.runSiteImport({
      getAllPages: () => sync.buildPageImports(opts.files!, opts.dirty ?? {}),
      totalPages: pageFiles.length,
      allPaths,
      siteName: opts.siteName ?? 'StanPress Beyond',
      getBatch: (b) => sync.buildPageImportBatch(
        pageFiles.slice(b * size, (b + 1) * size), opts.dirty ?? {},
        authorByPath),
      startBatch: checkpoint?.nextBatch ?? 0,
      alreadyImported: checkpoint?.imported ?? 0,
      runPhp,
      onProgress: opts.onImportProgress,
      signal,
      checkpointKey: key,
      onCheckpoint: (c) => {
        try {
          if (c) localStorage.setItem(LS_CHECKPOINT, JSON.stringify(c));
          else localStorage.removeItem(LS_CHECKPOINT);
        } catch { /* resume just restarts; upserts are idempotent */ }
      },
    });
    importedPages = result.imported;
    await doInventory();
    await doSettingsRestore();
    importError = undefined;
    importCancelled = false;
    return importedPages;
  };
  try {
    await doImport(opts.importSignal);
  } catch (err) {
    if (err instanceof Error && err.name === 'ImportCancelledError') importCancelled = true;
    else importError = err instanceof Error ? err.message : String(err);
  }
  const syncToDraft = opts.files?.length
    ? async (includeSettingsProfile = true): Promise<Record<string, string>> => {
        const sync = WpSiteSync;
        const rows = JSON.parse(await runPhp(sync.EXPORT_PHP));
        const changes = sync.mapExportsToDraft(
          Array.isArray(rows) ? rows : [], opts.files!, opts.dirty ?? {});
        // Capture live theme/plugin/customizer settings into the
        // versioned profile so the next pull/boot restores them.
        // Local cache always; repo file unless user declined it.
        // Unchanged settings produce no diff (deterministic profile).
        const settings = await import('../lib/siteSettings');
        let capturedRaw: string;
        try {
          capturedRaw = await runPhp(settings.buildCaptureSettingsPhp());
        } catch (err) {
          throw new Error(
            `Could not capture WordPress settings for preservation: ${err instanceof Error ? err.message : String(err)}`);
        }
        const captured = settings.parseProfile(capturedRaw);
        if (!captured) throw new Error('WordPress settings capture returned an unreadable profile.');
        const profile = settings.mergeProfiles(
          settings.inferSettingsFromExport(opts.files!), captured);
        try {
          localStorage.setItem(settingsCacheKey, settings.serializeProfile(profile));
          localStorage.setItem(`${settingsCacheKey}:applied`, settings.profileHash(profile));
        } catch { /* repo profile below is the durable copy */ }
        if (includeSettingsProfile) {
          const existing = settings.findSettingsProfile(opts.files!, opts.dirty ?? {});
          const change = settings.settingsProfileChange(existing?.content, profile);
          if (change) changes[existing?.path ?? settings.SETTINGS_PROFILE_PATH] = change;
        }
        settingsSummary = `Settings captured (${settings.summarizeProfile(profile)})`
          + (includeSettingsProfile ? ' for .stanpress/settings.json.' : ' to this device only.');
        return changes;
      }
    : undefined;
  const readAiSettings = async (): Promise<Record<string, unknown> | null> => {
    const text = await runPhp(
      `<?php require '/wordpress/wp-load.php'; ` +
      `if (!function_exists('is_plugin_active')) require_once ABSPATH . 'wp-admin/includes/plugin.php'; ` +
      `$active = is_plugin_active('stanpress-ai/stanpress-ai.php'); ` +
      `$s = get_option('stanpress_ai_settings', []); ` +
      `echo json_encode(['pluginActive' => $active, 'settings' => is_array($s) ? $s : []]);`);
    try { return JSON.parse(text); } catch { return null; }
  };
  return {
    remoteUrl,
    exportHtml,
    syncToDraft,
    importedPages,
    styleSummary,
    styleError,
    settingsSummary,
    settingsError,
    authorsSummary,
    authorsError,
    inventory: inventoryItems,
    importError,
    importCancelled,
    resumeImport: doImport,
    readAiSettings,
    dispose: () => { /* shared runtime stays for resume/reboot; no client dispose API */ },
  };
}

/** Pages (HTML files) first, then everything else — for the editor page list. */
export function sortFiles(files: UiFile[]): UiFile[] {
  return [...files].sort((a, b) => {
    const ah = isHtmlPage(a.path) ? 0 : 1;
    const bh = isHtmlPage(b.path) ? 0 : 1;
    if (ah !== bh) return ah - bh;
    return a.path.localeCompare(b.path);
  });
}

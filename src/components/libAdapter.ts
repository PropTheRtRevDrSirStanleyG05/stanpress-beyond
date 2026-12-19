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
 *   iaLogin / iaUpload / buildEmbedMarkup   (functions, no IaClient)
 *   AiClient({baseUrl, model, apiKey}).runWithTools(prompt, PageEditor, …)
 *   McpClient.forServer(config, {isDesktop, invoke}) + initialize/listTools
 *   AppStorage: getSettings/saveSettings, listSiteProfiles/
 *     saveSiteProfile/deleteSiteProfile, saveDraft/getDraft/deleteDraft
 *   htmlToBlocks(html) -> HtmlImport {blocks,…}; blocksToHtml(markup)
 *   bootPlayground(iframe, {siteTitle, …})
 *
 * Calls are still optional-chained / try-caught with fallbacks, and
 * storage mirrors to localStorage (secrets stripped), so the UI renders
 * and stays usable even if a lib piece is missing.
 */
import * as LibModule from '../lib';
// Static import so Vite bundles the Playground client into dist/.
// (The lib's indirect-specifier dynamic import cannot resolve in a
// browser build — caught by scripts/qa-webview.mjs dry run.)
import { startPlaygroundWeb } from '@wp-playground/client';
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

const Lib: Any = { ...(LibModule as Any), ...((LibModule as Any)?.default ?? {}) };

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

function secretStore(): Any {
  try {
    return Lib.defaultSecretStore?.(tauriInvoke()) ?? null;
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* Normalisers                                                         */
/* ------------------------------------------------------------------ */

export function toSiteProfile(site: UiSite): SiteProfile {
  return {
    id: site.id,
    name: site.name,
    owner: site.owner,
    repo: site.repo,
    branch: site.branch,
  } as SiteProfile;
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
    owner,
    repo,
    branch: str(pick(raw, 'branch', 'defaultBranch'), 'main'),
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
      transport: (['http', 'sse', 'stdio'].includes(str(pick(s, 'transport')))
        ? str(pick(s, 'transport'))
        : 'http') as UiMcpServer['transport'],
      url: str(pick(s, 'url', 'endpoint')),
      command: str(pick(s, 'command')),
      args: Array.isArray(s?.args) ? s.args.join(' ') : str(pick(s, 'args')),
      enabled: s?.enabled !== false,
    })),
  };
}

function toAiConfig(ai: UiAiConfig): AiConfig {
  return { baseUrl: ai.endpoint, model: ai.model, apiKey: ai.apiKey || undefined } as AiConfig;
}

function toMcpConfig(server: UiMcpServer): McpServerConfig {
  return {
    id: server.id,
    name: server.name,
    transport: server.transport,
    url: server.url || undefined,
    command: server.command || undefined,
    args: server.args ? server.args.split(/\s+/).filter(Boolean) : undefined,
    enabled: server.enabled,
  } as McpServerConfig;
}

/* ------------------------------------------------------------------ */
/* Storage: AppStorage first, localStorage mirror (secrets stripped)   */
/* ------------------------------------------------------------------ */

const LS_SETTINGS = 'stanpress-beyond:settings';
const LS_SITES = 'stanpress-beyond:sites';
const LS_DRAFTS = 'stanpress-beyond:drafts';

function lsRead(key: string): Any {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : undefined;
  } catch {
    return undefined;
  }
}

function lsWrite(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* private mode / quota — UI keeps working in memory */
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

export const storageAdapter = {
  async loadSettings(): Promise<UiSettings> {
    let settings: UiSettings | null = null;
    try {
      const raw = await storage()?.getSettings?.();
      if (raw && Object.keys(raw).length > 0) settings = normaliseSettings(raw);
    } catch {
      /* fall through to local copy */
    }
    settings ??= normaliseSettings(lsRead(LS_SETTINGS));
    // AI key lives in the secret store (Tauri), never in settings JSON.
    if (!settings.ai.apiKey) {
      try {
        const key = await secretStore()?.get?.(Lib.SECRET_KEYS?.aiApiKey ?? 'ai_api_key');
        if (typeof key === 'string' && key) settings.ai.apiKey = key;
      } catch {
        /* browser build: key is session-only */
      }
    }
    return settings;
  },

  async saveSettings(settings: UiSettings): Promise<void> {
    lsWrite(LS_SETTINGS, { ...settings, ai: { ...settings.ai, apiKey: '' } });
    try {
      await storage()?.saveSettings?.({
        githubClientId: settings.githubClientId || undefined,
        iaEmail: settings.iaEmail,
        aiProvider: settings.ai.provider,
        ai: toAiConfig(settings.ai),
        mcpServers: settings.mcpServers.map(toMcpConfig),
      });
    } catch {
      /* local mirror already written */
    }
    try {
      const store = secretStore();
      const keyName = Lib.SECRET_KEYS?.aiApiKey ?? 'ai_api_key';
      if (settings.ai.apiKey) await store?.set?.(keyName, settings.ai.apiKey);
      else await store?.delete?.(keyName);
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
      /* fall through */
    }
    const local = lsRead(LS_SITES);
    const sites = Array.isArray(local)
      ? local.map(normaliseSite).filter((s): s is UiSite => Boolean(s))
      : [];
    knownSiteIds = new Set(sites.map((s) => s.id));
    return sites;
  },

  async saveSites(sites: UiSite[]): Promise<void> {
    lsWrite(LS_SITES, sites);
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
      /* local mirror already written */
    }
  },

  async loadDraft(siteId: string): Promise<Record<string, string>> {
    const all = lsRead(LS_DRAFTS) ?? {};
    const local: Record<string, string> = all[siteId] ?? {};
    // Lib drafts are per-page PageDocs with no listing API; the local
    // mirror holds the path index, lib copies win when present.
    const store = storage();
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

  async saveDraft(siteId: string, files: Record<string, string>): Promise<void> {
    const all = lsRead(LS_DRAFTS) ?? {};
    const previous: Record<string, string> = all[siteId] ?? {};
    if (Object.keys(files).length === 0) delete all[siteId];
    else all[siteId] = files;
    lsWrite(LS_DRAFTS, all);
    const store = storage();
    if (!store?.saveDraft) return;
    try {
      for (const [path, content] of Object.entries(files)) {
        await store.saveDraft(siteId, {
          path,
          title: path,
          blocks: content,
          dirty: true,
        });
      }
      for (const path of Object.keys(previous)) {
        if (!(path in files)) await store.deleteDraft?.(siteId, path);
      }
    } catch {
      /* local mirror already written */
    }
  },
};

/* ------------------------------------------------------------------ */
/* GitHub                                                              */
/* ------------------------------------------------------------------ */

function ghClient(token: string): Any {
  const Ctor = Lib.GitHubClient;
  if (typeof Ctor !== 'function') return null;
  try {
    return new Ctor({ token: token || undefined });
  } catch {
    try {
      return new Ctor();
    } catch {
      return null;
    }
  }
}

const TEXT_FILE = /\.(html?|css|m?js|json|txt|md|xml|svg|ya?ml|toml|csv|webmanifest)$/i;
const MAX_PULL_FILE_BYTES = 2_000_000;

export const githubAdapter = {
  async startDeviceFlow(clientId: string): Promise<DeviceFlowStart> {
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
    return {
      deviceCode: str(pick(raw, 'deviceCode', 'device_code')),
      userCode,
      verificationUri: str(pick(raw, 'verificationUri', 'verification_uri'), 'https://github.com/login/device'),
      intervalSeconds: Number(pick(raw, 'interval', 'intervalSeconds') ?? 5) || 5,
      expiresInSeconds: Number(pick(raw, 'expiresIn', 'expires_in') ?? 900) || 900,
    };
  },

  async pollDeviceFlow(clientId: string, deviceCode: string): Promise<DevicePollResult> {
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
      if (/expired/i.test(msg)) return { status: 'error', message: 'The device code expired. Start sign-in again.' };
      if (/denied/i.test(msg)) return { status: 'error', message: 'Sign-in was denied on GitHub.' };
      throw err;
    }
    if (raw == null) throw notReady('GitHub Device Flow polling');
    const token = str(pick(raw, 'accessToken', 'access_token', 'token'));
    switch (str(pick(raw, 'status'))) {
      case 'authorized':
        return token
          ? { status: 'authorized', token }
          : { status: 'error', message: 'GitHub authorized but returned no token.' };
      case 'slow_down':
        return { status: 'pending', slowDown: true };
      case 'expired':
        return { status: 'error', message: 'The device code expired. Start sign-in again.' };
      case 'denied':
        return { status: 'error', message: 'Sign-in was denied on GitHub.' };
      default:
        return token ? { status: 'authorized', token } : { status: 'pending' };
    }
  },

  async patLogin(token: string): Promise<UiUser> {
    const client = ghClient(token);
    const raw = (await client?.validatePat?.(token)) ?? (await client?.getMe?.());
    const user = normaliseUser(raw?.user ?? raw);
    if (!user) throw new Error('That token did not return a GitHub profile. Check it has repo access and has not expired.');
    return user;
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
  async pullSite(token: string, site: UiSite): Promise<PulledSite> {
    const client = ghClient(token);
    if (!client?.getHeadSha || !client?.getTree || !client?.getFileContent) {
      throw notReady('Site pull');
    }
    const headSha: string = await client.getHeadSha(site.owner, site.repo, site.branch);
    const tree: Any[] = await client.getTree(site.owner, site.repo, headSha);
    const blobs = (Array.isArray(tree) ? tree : []).filter((t) => t?.type === 'blob' && t?.path);
    const downloadable = blobs.filter(
      (t) => TEXT_FILE.test(str(t.path)) && (typeof t.size !== 'number' || t.size <= MAX_PULL_FILE_BYTES),
    );
    const files: UiFile[] = [];
    const batchSize = 8;
    for (let i = 0; i < downloadable.length; i += batchSize) {
      const batch = downloadable.slice(i, i + batchSize);
      const results = await Promise.all(
        batch.map(async (entry) => {
          const got = await client.getFileContent(site.owner, site.repo, str(entry.path), headSha);
          return {
            path: str(entry.path),
            content: str(pick(got, 'content')),
            sha: str(pick(got, 'sha') ?? entry.sha) || undefined,
          } satisfies UiFile;
        }),
      );
      files.push(...results);
    }
    if (files.length === 0) {
      throw new Error(
        `Pulled ${site.owner}/${site.repo}@${site.branch} but found no editable text files. Is this the right branch, and is it a static site?`,
      );
    }
    return {
      headSha,
      branch: site.branch,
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
      files: files.map((f) => ({ path: f.path, content: f.content })),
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
}

export const iaAdapter = {
  /** xauth login: password used once for S3 keys, discarded by the caller. */
  async xauthLogin(email: string, password: string): Promise<IaSession> {
    if (typeof Lib.iaLogin !== 'function') throw notReady('Internet Archive sign-in');
    const raw = await Lib.iaLogin(email, password);
    const access = str(pick(raw, 'access', 'accessKey'));
    const secret = str(pick(raw, 'secret', 'secretKey'));
    if (!access || !secret) {
      throw new Error('Internet Archive sign-in did not return S3 keys. If the account uses two-factor authentication, use Advanced manual S3 keys instead.');
    }
    return {
      keys: { access, secret, screenname: pick(raw, 'screenname'), email } as IaKeys,
      email: str(pick(raw, 'screenname', 'email'), email),
    };
  },

  async upload(
    session: IaSession,
    file: File,
    identifier: string,
  ): Promise<{ identifier: string; url: string }> {
    if (typeof Lib.iaUpload !== 'function') throw notReady('Internet Archive upload');
    const raw = await Lib.iaUpload({
      identifier,
      filename: file.name,
      keys: session.keys,
      body: file,
      contentType: file.type || undefined,
      metadata: { title: file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ') },
    });
    const id = str(pick(raw, 'identifier'), identifier);
    return {
      identifier: id,
      url: str(
        pick(raw, 'hotlink', 'url'),
        `https://archive.org/download/${id}/${encodeURIComponent(file.name)}`,
      ),
    };
  },

  /** Embed markup via lib (kind derived from filename); local fallback. */
  buildEmbed(kind: 'video' | 'audio' | 'image', identifier: string, filename: string, title: string): string {
    try {
      if (typeof Lib.buildEmbedMarkup === 'function') {
        const markup = Lib.buildEmbedMarkup({
          identifier,
          filename,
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
};

/* ------------------------------------------------------------------ */
/* MCP (clients cached so AI chat can dispatch to the same servers)    */
/* ------------------------------------------------------------------ */

const mcpClients = new Map<string, Any>();

function mcpClientFor(server: UiMcpServer): Any {
  const cached = mcpClients.get(server.id);
  if (cached) return cached;
  if (typeof Lib.McpClient?.forServer !== 'function') return null;
  const client = Lib.McpClient.forServer(toMcpConfig(server), {
    isDesktop: isTauri() && !isAndroid(),
    invoke: tauriInvoke(),
  });
  mcpClients.set(server.id, client);
  return client;
}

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
  opts: { siteName?: string; pagePath?: string },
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
      landingPage: '/wp-admin/post-new.php?post_type=page',
      remoteUrl,
      hasPersistedSite,
    }),
  );
  // startPlaygroundWeb resolves with the client once connected; isReady()
  // (3.1.71) settles when the blueprint has run and WP is navigable.
  if (typeof raw?.isReady === 'function') await raw.isReady();
  else if (raw?.onReady && typeof raw.onReady.then === 'function') await raw.onReady;
  try {
    // Marker value = the exact remoteUrl: OPFS is keyed by that origin,
    // so a different origin must not claim a persisted site exists.
    localStorage.setItem(LS_PLAYGROUND_PERSISTED, remoteUrl);
  } catch {
    /* private mode — next boot reinstalls, drafts in GitHub are safe */
  }
  // Best-effort export: Playground clients expose runPHP; read the latest
  // page's content. If the shape differs, Import reports it honestly.
  const exportHtml =
    typeof raw?.runPHP === 'function'
      ? async (): Promise<string | null> => {
          const php =
            `<?php require '/wordpress/wp-load.php'; ` +
            `$p = get_posts(['post_type' => 'page', 'posts_per_page' => 1, 'orderby' => 'modified', 'order' => 'DESC']); ` +
            `echo $p ? apply_filters('the_content', $p[0]->post_content) : '';`;
          const out = await raw.runPHP(php);
          const text = typeof out === 'string' ? out : str(pick(out, 'text', 'output', 'result'));
          return text.trim() ? text : null;
        }
      : undefined;
  return {
    remoteUrl,
    exportHtml,
    dispose: typeof raw?.dispose === 'function' ? () => raw.dispose() : undefined,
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

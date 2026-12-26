/**
 * UI-facing model types for StanPress Beyond.
 *
 * These are deliberately *normalised* shapes: `libAdapter.ts` converts
 * whatever `src/lib` returns (camelCase or snake_case, class instances,
 * raw GitHub/IA payloads) into these, so screens never depend on lib
 * internals. The canonical domain types (SiteProfile, GitHubUser, …)
 * live in `../lib` and are imported by the adapter.
 */

import { DEFAULT_GITHUB_CLIENT_ID } from '../lib/github';

export { DEFAULT_GITHUB_CLIENT_ID };

export type Screen = 'editor' | 'sites' | 'github' | 'media' | 'ai' | 'settings';

export interface UiSite {
  id: string;
  name: string;
  /** 'local' = folder/zip site on this device, no GitHub needed. */
  kind?: 'github' | 'local';
  owner: string;
  repo: string;
  branch: string;
  /** Local sites: where it came from (folder / zip name), display only. */
  localSource?: string;
  /** Additive, optional: shown on site cards only when a value exists. */
  lastPulledAt?: string;
  lastPushedAt?: string;
  lastHeadSha?: string;
  /** Optional Orion-Synthexis (StanPress AI) plugin export (chat page + widget + knowledge pack). */
  stanpressAi?: { enabled: boolean; chatPage?: boolean; widget?: boolean; personaName?: string; personaVoice?: string; soulMd?: string; memoryMd?: string; personalityMd?: string; chimeraEnabled?: boolean; chimeraMode?: string; jepaEnabled?: boolean; calculatorGroundingEnabled?: boolean; reasoningPreset?: string; sleepConsolidationEnabled?: boolean; uncertaintyRouterEnabled?: boolean; escalationEnabled?: boolean; escalationUrl?: string; proofTraceEnabled?: boolean; codeVerificationEnabled?: boolean; codeVerifyEnabled?: boolean; codeVerifyMaxMs?: number; multihopEnabled?: boolean; skillLibraryEnabled?: boolean; frontierTrainingEnabled?: boolean; webgpuEnabled?: boolean; errorTaxonomyEnabled?: boolean; knowledgeCoverageEnabled?: boolean; hierarchicalMemoryEnabled?: boolean; repoCodingEnabled?: boolean; multimodalEnabled?: boolean; siteName?: string; weightEditorEnabled?: boolean; weightEditorMaxEvaluations?: number; weightEditorMaxMs?: number; weightEditorMaxDelta?: number; chimeraWeightEditorEnabled?: boolean; chimeraWeightBranchBudget?: number; chimeraWeightMaxCoordinatesPerBranch?: number; failureCurriculumEnabled?: boolean; selfConsistencyEnabled?: boolean; citationVerifierEnabled?: boolean; goldenRegressionEnabled?: boolean; redTeamEnabled?: boolean; proofCheckerEnabled?: boolean; provenanceManifestEnabled?: boolean; diagnosticsEnabled?: boolean; multilingualEnabled?: boolean; accessibilityEnabled?: boolean; };
}

export interface UiUser {
  login: string;
  name?: string;
  avatarUrl?: string;
  htmlUrl?: string;
}

export interface UiRepo {
  fullName: string;
  name: string;
  owner: string;
  defaultBranch: string;
  isPrivate: boolean;
  description?: string;
}

export interface UiFile {
  path: string;
  content: string;
  sha?: string;
  /** Binary asset bytes (base64); content is '' for these. */
  base64?: string;
}

export interface PulledSite {
  headSha: string;
  branch: string;
  files: UiFile[];
  /** Full remote blob tree at pull time — needed for atomic-push diffs. */
  tree?: Array<{ path: string; sha: string; type: 'blob' }>;
  pulledAt: string;
  detection?: { root: string; kind: string; theme?: string; themes?: string[]; plugins?: string[]; muPlugins?: string[]; summary: string };
}

export interface UiAiConfig {
  provider: string;
  endpoint: string;
  model: string;
  apiKey: string;
}

export type McpTransport = 'http' | 'sse' | 'stdio';

export interface UiMcpServer {
  id: string;
  name: string;
  transport: McpTransport;
  url: string;
  command: string;
  args: string;
  cwd?: string;
  /** Bearer token is kept in the OS secret store, not settings JSON. */
  authToken: string;
  enabled: boolean;
}

/** Parse a shell-like argument string without invoking a shell. */
export function parseMcpArgs(source: string): string[] {
  const args: string[] = [];
  let current = '';
  let quote = '';
  let escaped = false;
  let started = false;
  for (const ch of source) {
    if (escaped) { current += ch; escaped = false; started = true; continue; }
    if (ch === '\\') { escaped = true; started = true; continue; }
    if (quote) {
      if (ch === quote) quote = '';
      else current += ch;
      started = true;
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; started = true; continue; }
    if (/\s/.test(ch)) {
      if (started) args.push(current);
      current = '';
      started = false;
      continue;
    }
    current += ch;
    started = true;
  }
  if (escaped) current += '\\';
  if (quote) throw new Error('MCP arguments contain an unmatched quote.');
  if (started) args.push(current);
  return args;
}

/** Convert native argv arrays to a form that parseMcpArgs can round-trip. */
export function formatMcpArgs(args: string[]): string {
  return args.map((arg) => /[\s"'\\]/.test(arg)
    ? `"${arg.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
    : arg).join(' ');
}

export type SafeMcpServerExport = Pick<UiMcpServer, 'id' | 'name' | 'transport' | 'enabled'> & {
  url?: string;
  command?: string;
  cwd?: string;
  args?: never;
  authToken?: never;
  headers?: never;
};

/** Export only non-secret server metadata; args and auth tokens stay local. */
export function safeMcpServerForExport(server: UiMcpServer): SafeMcpServerExport {
  let url: string | undefined;
  if (server.url) {
    try {
      const parsed = new URL(server.url);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        parsed.username = '';
        parsed.password = '';
        parsed.hash = '';
        for (const key of [...parsed.searchParams.keys()]) {
          if (/(token|secret|key|auth|password|credential|signature)/i.test(key)) parsed.searchParams.delete(key);
        }
        url = parsed.toString();
      }
    } catch { /* omit malformed endpoint rather than exporting raw text */ }
  }
  return {
    id: server.id,
    name: server.name,
    transport: server.transport,
    enabled: server.enabled,
    ...(url ? { url } : {}),
    ...(server.command ? { command: server.command } : {}),
    ...(server.cwd ? { cwd: server.cwd } : {}),
  };
}

export interface UiMcpTool {
  name: string;
  description?: string;
  serverName?: string;
}

export interface UiSettings {
  githubClientId: string;
  youtubeClientId: string;
  ai: UiAiConfig;
  mcpServers: UiMcpServer[];
  iaEmail: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'tool' | 'system';
  content: string;
  toolName?: string;
}

export interface DeviceFlowStart {
  deviceCode: string;
  userCode: string;
  verificationUri: string;
  intervalSeconds: number;
  expiresInSeconds: number;
}

export type DevicePollResult =
  | { status: 'pending'; slowDown?: boolean }
  | { status: 'authorized'; token: string; scope?: string }
  | { status: 'error'; message: string };

export interface PushResult {
  commitSha?: string;
  branch?: string;
  message: string;
}

export const AI_PRESETS: ReadonlyArray<{ id: string; label: string; endpoint: string; modelHint: string; keyHint: string }> = [
  {
    id: 'lmstudio',
    label: 'LM Studio (local)',
    endpoint: 'http://localhost:1234/v1',
    modelHint: 'Model id exactly as loaded in LM Studio',
    keyHint: 'Usually not required — leave blank or use "lm-studio"',
  },
  {
    id: 'ollama',
    label: 'Ollama (local)',
    endpoint: 'http://localhost:11434/v1',
    modelHint: 'e.g. llama3.1, qwen2.5-coder',
    keyHint: 'Usually not required — leave blank',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    endpoint: 'https://openrouter.ai/api/v1',
    modelHint: 'e.g. anthropic/claude-sonnet-4, openai/gpt-4o',
    keyHint: 'Your OpenRouter API key (BYOK)',
  },
  {
    id: 'gemini',
    label: 'Google Gemini (OpenAI-compatible)',
    endpoint: 'https://generativelanguage.googleapis.com/v1beta/openai',
    modelHint: 'e.g. gemini-2.5-flash',
    keyHint: 'Your Google AI Studio API key (BYOK)',
  },
  {
    id: 'custom',
    label: 'Custom OpenAI-compatible endpoint',
    endpoint: '',
    modelHint: 'Model id your endpoint expects',
    keyHint: 'API key for that endpoint, if it needs one',
  },
];

export const DEFAULT_SETTINGS: UiSettings = {
  githubClientId: DEFAULT_GITHUB_CLIENT_ID,
  youtubeClientId: '',
  ai: { provider: 'lmstudio', endpoint: 'http://localhost:1234/v1', model: '', apiKey: '' },
  mcpServers: [],
  iaEmail: '',
};

export function uid(prefix = 'id'): string {
  const rand =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2) + Date.now().toString(36);
  return `${prefix}-${rand}`;
}

/** True on Android (browser, WebView, or Tauri Android) — stdio MCP is desktop-only. */
export function isAndroid(): boolean {
  if (typeof navigator === 'undefined') return false;
  const uaData = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData;
  if (uaData?.platform && /android/i.test(uaData.platform)) return true;
  return /android/i.test(navigator.userAgent ?? '');
}

export function isTauri(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as Record<string, unknown>;
  return Boolean(w.__TAURI_INTERNALS__ ?? w.__TAURI__);
}

export function shortSha(sha: string | undefined): string {
  if (!sha) return 'unknown';
  return sha.length > 10 ? sha.slice(0, 10) : sha;
}

export function isHtmlPage(path: string): boolean {
  // Real site pages only: static exports also carry wp-includes/
  // wp-json placeholder index.html files (161+46 on stanbeyond) that
  // are not pages and must not inflate the page count or import.
  return /\.html?$/i.test(path) && !/(^|\/)wp-(admin|includes|content|json)\//.test(path);
}

/** Rough added/removed line counts for the pre-push diff summary. */
export function lineStats(before: string, after: string): { added: number; removed: number } {
  if (before === after) return { added: 0, removed: 0 };
  const a = before.split('\n');
  const b = after.split('\n');
  const counts = new Map<string, number>();
  for (const line of a) counts.set(line, (counts.get(line) ?? 0) + 1);
  let added = 0;
  for (const line of b) {
    const n = counts.get(line) ?? 0;
    if (n > 0) counts.set(line, n - 1);
    else added += 1;
  }
  let removed = 0;
  for (const n of counts.values()) removed += n;
  return { added, removed };
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function downloadText(filename: string, text: string, mime = 'application/json'): void {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Plain file size for end users: "840 KB", "12.4 MB". */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return 'unknown size';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let unit = units[0]!;
  for (const next of units) {
    unit = next;
    if (value < 1024 || next === 'GB') break;
    value /= 1024;
  }
  return `${value >= 100 ? Math.round(value) : value.toFixed(1).replace(/\.0$/, '')} ${unit}`;
}

/** Plain "when" for end users, or '' when the value is missing/unparseable. */
export function formatWhen(iso: string | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const seconds = Math.round((Date.now() - date.getTime()) / 1000);
  if (seconds >= 0 && seconds < 60) return 'just now';
  if (seconds >= 60 && seconds < 3600) {
    const mins = Math.floor(seconds / 60);
    return `${mins} minute${mins === 1 ? '' : 's'} ago`;
  }
  if (seconds >= 3600 && seconds < 86400) {
    const hours = Math.floor(seconds / 3600);
    return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  }
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

/**
 * Suggest an archive.org item identifier from a title or filename.
 * Mirrors the lib's identifier rules (lowercase, 5–100 chars) locally so
 * the UI can preview it before any lib call; '' when nothing usable.
 */
export function suggestIaIdentifier(raw: string): string {
  const base = raw
    .replace(/\.[^.]+$/, '')
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^[._-]+|[._-]+$/g, '')
    .slice(0, 100)
    .replace(/[._-]+$/, '');
  return base.length >= 5 ? base : '';
}

export type UiMediaKind = 'video' | 'audio' | 'image' | 'file';

export function mediaKindOf(file: { name: string; type?: string }): UiMediaKind {
  const type = file.type ?? '';
  if (type.startsWith('video/')) return 'video';
  if (type.startsWith('audio/')) return 'audio';
  if (type.startsWith('image/')) return 'image';
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (['mp4', 'webm', 'ogv', 'mov', 'm4v'].includes(ext)) return 'video';
  if (['mp3', 'ogg', 'oga', 'wav', 'flac', 'm4a', 'opus'].includes(ext)) return 'audio';
  if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'avif', 'svg'].includes(ext)) return 'image';
  return 'file';
}

export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === 'string') return err;
  try {
    return JSON.stringify(err);
  } catch {
    return 'Unknown error';
  }
}

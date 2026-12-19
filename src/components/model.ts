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
  owner: string;
  repo: string;
  branch: string;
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
}

export interface PulledSite {
  headSha: string;
  branch: string;
  files: UiFile[];
  /** Full remote blob tree at pull time — needed for atomic-push diffs. */
  tree?: Array<{ path: string; sha: string; type: 'blob' }>;
  pulledAt: string;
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
  enabled: boolean;
}

export interface UiMcpTool {
  name: string;
  description?: string;
  serverName?: string;
}

export interface UiSettings {
  githubClientId: string;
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
  | { status: 'authorized'; token: string }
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
  return /\.html?$/i.test(path);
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

export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === 'string') return err;
  try {
    return JSON.stringify(err);
  } catch {
    return 'Unknown error';
  }
}

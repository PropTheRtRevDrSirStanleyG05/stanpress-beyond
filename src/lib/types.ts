// StanPress Beyond by STANBEYOND — shared types (GPLv2+)
// Framework-agnostic: no React, no Tauri imports in this module.

/** Injectable fetch so every network client is unit-testable. */
export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

export interface SiteProfile {
  id: string;
  name: string;
  /** "local" = folder/zip site on this device, no GitHub needed.
   *  Absent = "github" (profiles saved before local sites existed). */
  kind?: "github" | "local";
  owner: string;
  repo: string;
  branch: string;
  /** For local sites: where it came from (folder path / zip name), display only. */
  localSource?: string;
  /** Optional Orion-Synthexis (StanPress AI) plugin export toggle for this site. */
  stanpressAi?: { enabled: boolean; chatPage?: boolean; widget?: boolean; personaName?: string; personaVoice?: string; soulMd?: string; memoryMd?: string; personalityMd?: string; chimeraEnabled?: boolean; chimeraMode?: string; jepaEnabled?: boolean; calculatorGroundingEnabled?: boolean; reasoningPreset?: string; sleepConsolidationEnabled?: boolean; uncertaintyRouterEnabled?: boolean; escalationEnabled?: boolean; escalationUrl?: string; proofTraceEnabled?: boolean; codeVerificationEnabled?: boolean; codeVerifyEnabled?: boolean; codeVerifyMaxMs?: number; multihopEnabled?: boolean; skillLibraryEnabled?: boolean; frontierTrainingEnabled?: boolean; webgpuEnabled?: boolean; errorTaxonomyEnabled?: boolean; knowledgeCoverageEnabled?: boolean; hierarchicalMemoryEnabled?: boolean; repoCodingEnabled?: boolean; multimodalEnabled?: boolean; siteName?: string; weightEditorEnabled?: boolean; weightEditorMaxEvaluations?: number; weightEditorMaxMs?: number; weightEditorMaxDelta?: number; chimeraWeightEditorEnabled?: boolean; chimeraWeightBranchBudget?: number; chimeraWeightMaxCoordinatesPerBranch?: number; failureCurriculumEnabled?: boolean; selfConsistencyEnabled?: boolean; citationVerifierEnabled?: boolean; goldenRegressionEnabled?: boolean; redTeamEnabled?: boolean; proofCheckerEnabled?: boolean; provenanceManifestEnabled?: boolean; diagnosticsEnabled?: boolean; multilingualEnabled?: boolean; accessibilityEnabled?: boolean; };
  /** Sub-directory of the repo that holds the static site, e.g. "docs". */
  path?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface GitHubUser {
  id: number;
  login: string;
  name?: string | null;
  avatarUrl?: string;
  htmlUrl?: string;
  email?: string | null;
}

export interface RepoSummary {
  id: number;
  name: string;
  fullName: string;
  owner: string;
  private: boolean;
  defaultBranch: string;
  description?: string | null;
  htmlUrl?: string;
  updatedAt?: string;
  language?: string | null;
}

export interface BranchSummary {
  name: string;
  sha: string;
  protected?: boolean;
}

export interface TreeEntry {
  path: string;
  type: "blob" | "tree" | "commit";
  sha: string;
  size?: number;
  mode?: string;
}

/** One editable page of a static site, in Gutenberg block markup form. */
export interface PageDoc {
  /** Repo-relative path, e.g. "index.html" or "about/index.html". */
  path: string;
  title: string;
  /** Serialized Gutenberg block markup (block comments + HTML). */
  blocks: string;
  /** Page-level CSS injected on export (without <style> wrapper). */
  css?: string;
  /** Page-level JS injected on export (without <script> wrapper). */
  js?: string;
  /** Preserved <link rel=stylesheet> hrefs from the source document. */
  stylesheetHrefs?: string[];
  /** Preserved external <script src> paths from the source document. */
  scriptSrcs?: string[];
  /** Original <html lang>. */
  lang?: string;
  /** Original <meta name="description"> content. */
  description?: string;
  /** Preserved extra <head> markup (og meta, favicon, dns-prefetch...). */
  headExtra?: string[];
  /** Original <html> attributes (class, data-*, prefix...), lang excluded. */
  htmlAttrs?: Record<string, string>;
  /** Original <body> attributes (class, data-* theme hooks). */
  bodyAttrs?: Record<string, string>;
  /** Git blob SHA of the file as last read from the repo, if known. */
  remoteSha?: string;
  dirty?: boolean;
}

export interface BlockState {
  /** Stable client-side id (not persisted into markup). */
  clientId: string;
  /** e.g. "core/paragraph", "core/heading", "core/html". */
  name: string;
  attributes: Record<string, unknown>;
  /** Inner HTML between the block delimiters. */
  innerHTML: string;
  innerBlocks: BlockState[];
}

export interface IaKeys {
  access: string;
  secret: string;
  /** Optional account email supplied locally for upload listings. */
  email?: string;
}

export interface AiConfig {
  /** OpenAI-compatible base URL, e.g. http://localhost:1234/v1 (LM Studio),
   *  http://localhost:11434/v1 (Ollama), https://openrouter.ai/api/v1,
   *  https://generativelanguage.googleapis.com/v1beta/openai/ (Gemini). */
  baseUrl: string;
  apiKey?: string;
  model: string;
  temperature?: number;
  maxTokens?: number;
}

export type McpTransportKind = "http" | "sse" | "stdio";

export interface McpServerConfig {
  id: string;
  name: string;
  transport: McpTransportKind;
  /** For http/sse transports. */
  url?: string;
  headers?: Record<string, string>;
  /** For stdio transport (desktop only): executable + args + env. */
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  cwd?: string;
  enabled?: boolean;
}

export type DiffStatus = "added" | "modified" | "deleted" | "unchanged";

export interface DiffEntry {
  path: string;
  status: DiffStatus;
  /** Git blob SHA of the local content (undefined for deletions). */
  localSha?: string;
  /** Git blob SHA currently in the remote tree (undefined for additions). */
  remoteSha?: string;
  /** Display-only rename hint (see detectRenames): this added path has the
   *  same blob SHA as the deleted path named here. */
  renamedFrom?: string;
}

export interface LocalFile {
  path: string;
  /** UTF-8 text content. Mutually exclusive with `base64`. */
  content?: string;
  /** Base64 content for binary files. */
  base64?: string;
  /** When true the file is removed from the tree. */
  deleted?: boolean;
  /** Known byte size (e.g. File.size) before content is loaded; used by
   *  push size validation when larger than the computed content size. */
  size?: number;
}

export interface PushPlan {
  owner: string;
  repo: string;
  branch: string;
  /** Head commit SHA the plan was built against; push refuses if it moved. */
  expectedHeadSha: string;
  message: string;
  files: LocalFile[];
  diff: DiffEntry[];
  /** True when the diff was built with pruneRemoteOnly (remote files
   *  absent locally are deleted). Default/absent = never prune. */
  pruneRemoteOnly?: boolean;
}

export interface PushResult {
  commitSha: string;
  treeSha: string;
  branch: string;
  /** Number of blobs actually uploaded (unchanged files are skipped). */
  blobsUploaded: number;
}

export interface AppSettings {
  githubClientId?: string;
  ai?: AiConfig;
  mcpServers?: McpServerConfig[];
  theme?: "system" | "light" | "dark";
  [key: string]: unknown;
}

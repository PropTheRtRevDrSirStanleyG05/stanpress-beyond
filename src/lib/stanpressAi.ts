// Orion-Synthexis (StanPress AI plugin) static-export integration. GPLv2+.
//
// When enabled for a site (the optional Orion-Synthexis plugin activated in
// WordPress Plugins screen), export gains:
//   stanpress-ai/stanpress-ai.js   client-side Chimera+Pseudo-AI engine
//   stanpress-ai/knowledge.json    versioned knowledge pack: the entire
//                                  website + knowledge-pack/ folder
//   ai-chat.html                   standard AI Chat UI page (optional)
//   widget <script> + body attr    tiny per-page chat box (optional)
// Disabled = files returned unchanged (zero footprint).
import engineSource from "../../wordpress/plugins/stanpress-ai/assets/stanpress-ai.js?raw";
import reasonSource from "../../wordpress/plugins/stanpress-ai/assets/stanpress-ai-reason.js?raw";
import kbSource from "../../wordpress/plugins/stanpress-ai/assets/stanpress-ai-kb.js?raw";
import fluencySource from "../../wordpress/plugins/stanpress-ai/assets/stanpress-ai-fluency.js?raw";
import symbolicSource from "../../wordpress/plugins/stanpress-ai/assets/stanpress-ai-symbolic.js?raw";
import mlSource from "../../wordpress/plugins/stanpress-ai/assets/stanpress-ai-ml.js?raw";
import extraSource from "../../wordpress/plugins/stanpress-ai/assets/stanpress-ai-extra.js?raw";
import harnessSource from "../../wordpress/plugins/stanpress-ai/assets/stanpress-ai-harness.js?raw";
import reasoningSource from "../../wordpress/plugins/stanpress-ai/assets/stanpress-ai-reasoning.js?raw";
import plusSource from "../../wordpress/plugins/stanpress-ai/assets/stanpress-ai-plus.js?raw";
import skillsSource from "../../wordpress/plugins/stanpress-ai/assets/stanpress-ai-skills.js?raw";
import frontierTrainingSource from "../../wordpress/plugins/stanpress-ai/assets/stanpress-ai-frontier-training.js?raw";
import frontierKnowledgeSource from "../../wordpress/plugins/stanpress-ai/assets/stanpress-ai-frontier-knowledge.js?raw";
import frontierCodeSource from "../../wordpress/plugins/stanpress-ai/assets/stanpress-ai-frontier-code.js?raw";
import frontierWeightsSource from "../../wordpress/plugins/stanpress-ai/assets/stanpress-ai-frontier-weights.js?raw";
import verifySource from "../../wordpress/plugins/stanpress-ai/assets/stanpress-ai-verify.js?raw";
import verifyLangsSource from "../../wordpress/plugins/stanpress-ai/assets/stanpress-ai-verify-langs.js?raw";
import additionsSource from "../../wordpress/plugins/stanpress-ai/assets/stanpress-ai-additions.js?raw";
import type { LocalSiteFile } from "./localSite";

export interface StanPressAiPersona {
  personaName: string;
  personaVoice: string;
}

export interface StanPressAiIdentity {
  soul: string;
  memory: string;
  personality: string;
}

export interface StanPressAiOptions {
  /** Developer identity defaults (SOUL/MEMORY/PERSONALITY). Blank
   * files fall back to knowledge-pack/SOUL.md etc., then templates.
   * Visitors may override locally in the harness; never harvested. */
  identity?: Partial<StanPressAiIdentity>;
  soulMd?: string;
  memoryMd?: string;
  personalityMd?: string;
  enabled: boolean;
  chatPage?: boolean;
  widget?: boolean;
  siteName?: string;
  /** Persona from plugin settings / host UI; default name is the
   * AI's original name, "Orion-Synthexis". */
  personaName?: string;
  personaVoice?: string;
  persona?: Partial<StanPressAiPersona> & { name?: string; voice?: string };
  /** Composed Chimera layer (Plugins settings are source of truth):
   * enabled by default; Titans mode mal|mac|mag. */
  chimeraEnabled?: boolean;
  chimeraMode?: string;
  /** JEPA branch inside Chimera (first-class, default on). */
  jepaEnabled?: boolean;
  /** Calculator grounding inside Pseudo-AI (default on, not a tool). */
  calculatorGroundingEnabled?: boolean;
  /** Recurrent Reasoning Core preset: off|1b|4b|9b (default 1b). */
  reasoningPreset?: string;
  sleepConsolidationEnabled?: boolean;
  uncertaintyRouterEnabled?: boolean;
  escalationEnabled?: boolean;
  escalationUrl?: string;
  proofTraceEnabled?: boolean;
  codeVerificationEnabled?: boolean;
  /** Phase-2 verify modules (lazy siblings, default on; exported
   * only when this AND codeVerificationEnabled are on). */
  codeVerifyEnabled?: boolean;
  /** Phase-2 verification budget per code answer (ms). */
  codeVerifyMaxMs?: number;
  multihopEnabled?: boolean;
  skillLibraryEnabled?: boolean;
  frontierTrainingEnabled?: boolean;
  webgpuEnabled?: boolean;
  errorTaxonomyEnabled?: boolean;
  knowledgeCoverageEnabled?: boolean;
  hierarchicalMemoryEnabled?: boolean;
  repoCodingEnabled?: boolean;
  multimodalEnabled?: boolean;
  weightEditorEnabled?: boolean;
  weightEditorMaxEvaluations?: number;
  weightEditorMaxMs?: number;
  weightEditorMaxDelta?: number;
  /** Chimera Memory Layer weight programming (per-branch
   * delta budgets; Plugins settings are source of truth). */
  chimeraWeightEditorEnabled?: boolean;
  chimeraWeightBranchBudget?: number;
  chimeraWeightMaxCoordinatesPerBranch?: number;
  failureCurriculumEnabled?: boolean;
  selfConsistencyEnabled?: boolean;
  citationVerifierEnabled?: boolean;
  goldenRegressionEnabled?: boolean;
  redTeamEnabled?: boolean;
  proofCheckerEnabled?: boolean;
  provenanceManifestEnabled?: boolean;
  diagnosticsEnabled?: boolean;
  multilingualEnabled?: boolean;
  accessibilityEnabled?: boolean;
}

export type ChimeraMode = "mal" | "mac" | "mag";
export type ReasoningPreset = "off" | "1b" | "4b" | "9b";
export function normalizeReasoningPreset(p?: string | null): ReasoningPreset {
  const v = String(p ?? "1b").trim().toLowerCase();
  return v === "off" || v === "0" ? "off"
    : v === "4b" || v === "4" ? "4b"
    : v === "9b" || v === "9" ? "9b" : "1b";
}
export function normalizeChimeraMode(mode?: string | null): ChimeraMode {
  const m = String(mode ?? "mal").toLowerCase();
  return m === "mac" || m === "mag" ? m : "mal";
}

/** Coerce settings that may arrive as strings/numbers from WP options,
 * restored profiles, or hand-edited JSON. 'false'/'0'/0 are OFF (never
 * truthy-on); unrecognized values fall back to the default. */
export function coerceAiBool(value: unknown, fallback: boolean): boolean {
  if (value === undefined || value === null) return fallback;
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return Number.isFinite(value) && value !== 0;
  if (typeof value === "string") {
    const v = value.trim().toLowerCase();
    if (["false", "0", "no", "off", ""].includes(v)) return false;
    if (["true", "1", "yes", "on"].includes(v)) return true;
  }
  return fallback;
}

/** Escalation endpoint: http(s) only, no embedded credentials.
 * javascript:/data:/etc. are rejected (exported as empty). */
export function sanitizeEscalationUrl(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) return "";
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "http:" && url.protocol !== "https:") return "";
    url.username = "";
    url.password = "";
    return url.toString();
  } catch { return ""; }
}

function clampNum(value: unknown, fallback: number, min: number, max: number, integer = false): number {
  const n = typeof value === "number" ? value
    : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
  if (!Number.isFinite(n)) return fallback;
  const clamped = Math.max(min, Math.min(max, n));
  return integer ? Math.trunc(clamped) : clamped;
}

export const SITE_NAME_CAP = 200;
export function sanitizeSiteName(value: unknown): string {
  return typeof value === "string"
    ? value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, SITE_NAME_CAP)
    : "";
}

/** Same sanitization as the plugin + client engine: strip control
 * characters, collapse whitespace, cap name 80 / voice 500 chars. */
export const DEFAULT_PERSONA_NAME = "Orion-Synthexis";
/** Pre-rename default; stored configs carrying it upgrade to the
 * original name instead of pinning the old branding. */
export const LEGACY_DEFAULT_PERSONA_NAME = "StanPress AI";

export function sanitizePersona(
  input?: Partial<StanPressAiPersona> & { name?: string; voice?: string } | string | null,
): StanPressAiPersona {
  const raw = typeof input === "string" ? { personaName: input } : (input ?? {});
  const clean = (v: unknown, cap: number) =>
    String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, cap);
  const personaName = clean(raw.personaName ?? raw.name, 80);
  return {
    personaName: personaName && personaName !== LEGACY_DEFAULT_PERSONA_NAME
      ? personaName : DEFAULT_PERSONA_NAME,
    personaVoice: clean(raw.personaVoice ?? raw.voice, 500),
  };
}


/* ------------------------------------------------ identity files */
/** SOUL.md = who the AI is; PERSONALITY.md = tone/style traits;
 * MEMORY.md = durable facts/preferences. Developer defaults come
 * from Plugins settings or knowledge-pack/SOUL.md etc.; visitors
 * override locally in the harness (highest precedence, never
 * harvested). No content/safety filters: identity steers voice and
 * memory, it never gates topics. Templates mirror the client engine
 * (assets/stanpress-ai.js DEFAULT_IDENTITY). */
export const IDENTITY_FILES = [
  { key: "soul", file: "SOUL.md", label: "Soul" },
  { key: "memory", file: "MEMORY.md", label: "Memory" },
  { key: "personality", file: "PERSONALITY.md", label: "Personality" },
] as const;
export type IdentityKey = (typeof IDENTITY_FILES)[number]["key"];
export const IDENTITY_CAP = 20000;
export const DEFAULT_IDENTITY: StanPressAiIdentity = {
  soul: [
    "# SOUL.md", "",
    "I am Orion-Synthexis, an Educational AI Technology developed by STANBEYOND / The Stanley Garland Institute. I run entirely in your browser — no server, no API keys.", "",
    "## Purpose",
    "- Help with whatever this website and your own Knowledge Packs cover: questions, writing, and code.",
    "- Answer from evidence and cite sources; say plainly when I do not know.",
    "- Be genuinely helpful, not performatively helpful. Skip filler.", "",
    "## Values",
    "- Your packs, chats, workspace, and identity files stay on your device. I never harvest them.",
    "- Show my work: citations, diffs, and verifier results before changes are applied.",
    "- Honest limits over confident invention.", "",
  ].join("\n"),
  memory: [
    "# MEMORY.md", "",
    'Durable facts and preferences I should remember across chats on this device. Edit me in the Identity tab, or tell me "remember that …" in chat and approve the update.', "",
    "## Facts", "- (nothing yet)", "",
    "## Preferences", "- (nothing yet)", "",
  ].join("\n"),
  personality: [
    "# PERSONALITY.md", "",
    "## Tone",
    "- Warm, direct, and plain-spoken.",
    "- Have opinions; explain the reasoning, then let the user decide.", "",
    "## Style",
    "- Prefer short paragraphs and concrete examples over walls of text.",
    "- Use the user's own words for their projects and files.", "",
  ].join("\n"),
};

export function cleanIdentityText(v: unknown): string {
  return String(v ?? "")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ")
    .replace(/\r\n?/g, "\n").trim().slice(0, IDENTITY_CAP);
}

export function normalizeIdentity(
  input?: Partial<StanPressAiIdentity> | Record<string, unknown> | null,
  partial = false,
): StanPressAiIdentity {
  const raw = (input ?? {}) as Record<string, unknown>;
  const out = {} as StanPressAiIdentity;
  for (const f of IDENTITY_FILES) {
    const v = cleanIdentityText(raw[f.key] ?? raw[`${f.key}Md`] ?? raw[f.file] ?? raw[f.file.toLowerCase()]);
    out[f.key] = v || (partial ? "" : DEFAULT_IDENTITY[f.key]);
  }
  return out;
}

/** knowledge-pack/SOUL.md|MEMORY.md|PERSONALITY.md convention
 * (case-insensitive, pack root only). */
export function identityFromPackFiles(
  files: LocalSiteFile[],
): Partial<StanPressAiIdentity> {
  const out: Partial<StanPressAiIdentity> = {};
  for (const file of files) {
    if (file.content === undefined) continue;
    const m = /^knowledge-pack\/(soul|memory|personality)\.md$/i.exec(file.path);
    if (m) out[m[1]!.toLowerCase() as IdentityKey] = file.content;
  }
  return out;
}

export function isIdentityPackPath(path: string): boolean {
  return /^knowledge-pack\/(soul|memory|personality)\.md$/i.test(path);
}

/** Effective developer identity: explicit Plugins settings win,
 * then knowledge-pack files, then the editable templates. */
export function resolveIdentity(
  files: LocalSiteFile[],
  options: Pick<StanPressAiOptions, "identity" | "soulMd" | "memoryMd" | "personalityMd"> = {},
): StanPressAiIdentity {
  const fromPack = identityFromPackFiles(files);
  const explicit = normalizeIdentity(
    options.identity ?? {
      soul: options.soulMd, memory: options.memoryMd,
      personality: options.personalityMd,
    },
    true,
  );
  const merged: Partial<StanPressAiIdentity> = {};
  for (const f of IDENTITY_FILES) {
    merged[f.key] = explicit[f.key] || fromPack[f.key] || "";
  }
  return normalizeIdentity(merged);
}

function personaOf(options: StanPressAiOptions): StanPressAiPersona {
  return sanitizePersona(
    options.persona ?? { personaName: options.personaName, personaVoice: options.personaVoice },
  );
}

/** Inline config script; JSON with <, >, &, ', " unicode-escaped so
 * persona strings cannot break out of the <script> element. The
 * client engine renders them via textContent only. */
export function personaConfigScript(
  persona: StanPressAiPersona,
  chimera?: { chimeraEnabled?: boolean; chimeraMode?: string; jepaEnabled?: boolean; calculatorGroundingEnabled?: boolean; reasoningPreset?: string; sleepConsolidationEnabled?: boolean; uncertaintyRouterEnabled?: boolean; escalationEnabled?: boolean; escalationUrl?: string; proofTraceEnabled?: boolean; codeVerificationEnabled?: boolean; codeVerifyEnabled?: boolean; codeVerifyMaxMs?: number; multihopEnabled?: boolean; skillLibraryEnabled?: boolean; frontierTrainingEnabled?: boolean; webgpuEnabled?: boolean; errorTaxonomyEnabled?: boolean; knowledgeCoverageEnabled?: boolean; hierarchicalMemoryEnabled?: boolean; repoCodingEnabled?: boolean; multimodalEnabled?: boolean; weightEditorEnabled?: boolean; weightEditorMaxEvaluations?: number; weightEditorMaxMs?: number; weightEditorMaxDelta?: number; chimeraWeightEditorEnabled?: boolean; chimeraWeightBranchBudget?: number; chimeraWeightMaxCoordinatesPerBranch?: number; failureCurriculumEnabled?: boolean; selfConsistencyEnabled?: boolean; citationVerifierEnabled?: boolean; goldenRegressionEnabled?: boolean; redTeamEnabled?: boolean; proofCheckerEnabled?: boolean; provenanceManifestEnabled?: boolean; diagnosticsEnabled?: boolean; multilingualEnabled?: boolean; accessibilityEnabled?: boolean; },
): string {
  const on = (v: unknown) => coerceAiBool(v, true);
  const json = JSON.stringify({
    ...sanitizePersona(persona),
    chimeraEnabled: on(chimera?.chimeraEnabled),
    chimeraMode: normalizeChimeraMode(chimera?.chimeraMode),
    jepaEnabled: on(chimera?.jepaEnabled),
    calculatorGroundingEnabled: on(chimera?.calculatorGroundingEnabled),
    reasoningPreset: normalizeReasoningPreset(chimera?.reasoningPreset),
    sleepConsolidationEnabled: on(chimera?.sleepConsolidationEnabled),
    uncertaintyRouterEnabled: on(chimera?.uncertaintyRouterEnabled),
    // Escalation is config-only today: no network call is made to this
    // URL (see Plugins settings text). Scheme-validated regardless.
    escalationEnabled: coerceAiBool(chimera?.escalationEnabled, false),
    escalationUrl: sanitizeEscalationUrl(chimera?.escalationUrl),
    proofTraceEnabled: on(chimera?.proofTraceEnabled),
    codeVerificationEnabled: on(chimera?.codeVerificationEnabled),
    codeVerifyEnabled: on(chimera?.codeVerifyEnabled),
    codeVerifyMaxMs: clampNum(chimera?.codeVerifyMaxMs, 5000, 100, 60000, true),
    multihopEnabled: on(chimera?.multihopEnabled),
    skillLibraryEnabled: on(chimera?.skillLibraryEnabled),
    multimodalEnabled: on(chimera?.multimodalEnabled),
    weightEditorEnabled: on(chimera?.weightEditorEnabled),
    weightEditorMaxEvaluations: clampNum(chimera?.weightEditorMaxEvaluations, 240, 1, 5000, true),
    weightEditorMaxMs: clampNum(chimera?.weightEditorMaxMs, 8000, 100, 120000, true),
    weightEditorMaxDelta: clampNum(chimera?.weightEditorMaxDelta, 1.0, 0.01, 10),
    chimeraWeightEditorEnabled: on(chimera?.chimeraWeightEditorEnabled),
    chimeraWeightBranchBudget: clampNum(chimera?.chimeraWeightBranchBudget, 0.35, 0.01, 10),
    chimeraWeightMaxCoordinatesPerBranch: clampNum(chimera?.chimeraWeightMaxCoordinatesPerBranch, 512, 1, 8192, true),
    repoCodingEnabled: on(chimera?.repoCodingEnabled),
    hierarchicalMemoryEnabled: on(chimera?.hierarchicalMemoryEnabled),
    knowledgeCoverageEnabled: on(chimera?.knowledgeCoverageEnabled),
    errorTaxonomyEnabled: on(chimera?.errorTaxonomyEnabled),
    webgpuEnabled: on(chimera?.webgpuEnabled),
    frontierTrainingEnabled: on(chimera?.frontierTrainingEnabled),
    failureCurriculumEnabled: on(chimera?.failureCurriculumEnabled),
    selfConsistencyEnabled: on(chimera?.selfConsistencyEnabled),
    citationVerifierEnabled: on(chimera?.citationVerifierEnabled),
    goldenRegressionEnabled: on(chimera?.goldenRegressionEnabled),
    redTeamEnabled: on(chimera?.redTeamEnabled),
    proofCheckerEnabled: on(chimera?.proofCheckerEnabled),
    provenanceManifestEnabled: on(chimera?.provenanceManifestEnabled),
    diagnosticsEnabled: on(chimera?.diagnosticsEnabled),
    multilingualEnabled: on(chimera?.multilingualEnabled),
    accessibilityEnabled: on(chimera?.accessibilityEnabled),
  })
    .replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026")
    .replace(/'/g, "\\u0027").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
  return `<script data-stanpress-ai-config>window.STANPRESS_AI_CONFIG=${json};</script>`;
}

export interface KnowledgeChunk {
  url: string;
  title: string;
  source: "site" | "knowledge-pack" | "identity";
  identityFile?: IdentityKey;
  text: string;
}

export interface KnowledgeIndex {
  version: 1;
  generator: "stanpress-ai";
  siteName: string;
  persona: StanPressAiPersona;
  identity: StanPressAiIdentity;
  builtAt: string | null;
  chunks: KnowledgeChunk[];
}

export const KNOWLEDGE_PACK_DIR = "knowledge-pack/";
export const AI_ASSET_DIR = "stanpress-ai/";
export const AI_CHAT_PAGE = "ai-chat.html";

export function htmlToText(html: string): string {
  return html
    .replace(/<head[\s\S]*?<\/head>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/(p|div|section|article|li|h[1-6]|tr|blockquote|pre)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim();
}

function extractTitle(html: string, fallback: string): string {
  const m = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) ?? html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  return m ? htmlToText(m[1]!) || fallback : fallback;
}

function packFileText(path: string, raw: string): string {
  if (/\.json$/i.test(path)) {
    try {
      const data: unknown = JSON.parse(raw);
      const parts: string[] = [];
      const walk = (v: unknown): void => {
        if (typeof v === "string") parts.push(v);
        else if (Array.isArray(v)) v.forEach(walk);
        else if (v && typeof v === "object") Object.values(v).forEach(walk);
      };
      walk(data);
      return parts.join("\n");
    } catch {
      return "";
    }
  }
  if (/\.html?$/i.test(path)) return htmlToText(raw);
  return raw
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^[#>\-*+]+\s*/gm, "")
    .trim();
}

export function chunkText(text: string, maxChars = 700): string[] {
  const chunks: string[] = [];
  let current = "";
  const flush = () => {
    if (current.trim()) chunks.push(current.trim());
    current = "";
  };
  for (const para of text.split(/\n+/)) {
    const sentences = para.trim().split(/(?<=[.!?])\s+/).filter(Boolean);
    for (const sentence of sentences) {
      if (current && current.length + sentence.length + 1 > maxChars) flush();
      current += (current ? " " : "") + sentence.trim();
      if (current.length >= maxChars) flush();
    }
  }
  flush();
  return chunks;
}

/**
 * Knowledge pack from the entire website (every HTML/md/txt page) plus
 * the dev-supplied knowledge-pack/ folder (md/txt/json/html).
 */
export function buildKnowledgeIndex(
  files: LocalSiteFile[],
  options: {
    siteName?: string;
    builtAt?: string | null;
    personaName?: string;
    personaVoice?: string;
    persona?: StanPressAiOptions["persona"];
    identity?: Partial<StanPressAiIdentity>;
    soulMd?: string;
    memoryMd?: string;
    personalityMd?: string;
  } = {},
): KnowledgeIndex {
  const identity = resolveIdentity(files, options);
  const chunks: KnowledgeChunk[] = [];
  // Identity first: highest-precedence developer layer in retrieval.
  for (const f of IDENTITY_FILES) {
    for (const chunk of chunkText(identity[f.key])) {
      chunks.push({
        url: `identity://${f.file}`, title: f.file,
        source: "identity", identityFile: f.key, text: chunk,
      });
    }
  }
  for (const file of files) {
    if (file.content === undefined) continue;
    if (file.path.startsWith(AI_ASSET_DIR) || file.path === AI_CHAT_PAGE) continue;
    const inPack = file.path.startsWith(KNOWLEDGE_PACK_DIR);
    let title: string;
    let text: string;
    if (inPack) {
      if (isIdentityPackPath(file.path)) continue; // identity layer above
      if (!/\.(md|txt|json|html?)$/i.test(file.path)) continue;
      title = file.path.split("/").pop() ?? file.path;
      text = packFileText(file.path, file.content);
    } else if (/\.html?$/i.test(file.path)) {
      title = extractTitle(file.content, file.path);
      text = htmlToText(file.content);
    } else if (/\.(md|txt)$/i.test(file.path)) {
      title = file.path.split("/").pop() ?? file.path;
      text = packFileText(file.path, file.content);
    } else {
      continue;
    }
    for (const chunk of chunkText(text)) {
      chunks.push({
        url: file.path,
        title,
        source: inPack ? "knowledge-pack" : "site",
        text: chunk,
      });
    }
  }
  return {
    version: 1,
    generator: "stanpress-ai",
    siteName: sanitizeSiteName(options.siteName),
    persona: sanitizePersona(
      options.persona ?? { personaName: options.personaName, personaVoice: options.personaVoice },
    ),
    identity,
    builtAt: options.builtAt ?? null,
    chunks,
  };
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Fixed disclosure shown on the AI Chat page (and, via the engine
 * footer, the shortcode/block chat + widget). Persona settings may
 * rename the AI; they cannot remove this line.
 */
export function aiDisclosure(personaName: string): string {
  return `${personaName} is an Educational AI Technology developed by STANBEYOND / The Stanley Garland Institute.`;
}

/**
 * Fixed privacy disclosure, shown wherever the educational disclosure
 * is (AI Chat/harness page, shortcode/block chat, per-page widget,
 * Knowledge Packs + skills panels, identity/privacy answers, plugin
 * settings, host Editor mirror). Persona settings may rename the AI;
 * they cannot remove this line. It is true by construction: the
 * engine is client-side only, visitor packs/chats live in the
 * visitor's browser storage, and a static site has no endpoint that
 * could receive them.
 */
export function aiPrivacyDisclosure(personaName: string): string {
  return `${personaName} runs locally in your browser. Your personal Knowledge Packs and chats stay on your device — the website you are visiting never harvests them to improve this AI or to help build other AI.`;
}

export function aiChatPageHtml(
  siteName: string,
  personaInput?: StanPressAiOptions["persona"] | string,
  chimera?: { chimeraEnabled?: boolean; chimeraMode?: string; jepaEnabled?: boolean; calculatorGroundingEnabled?: boolean; reasoningPreset?: string; sleepConsolidationEnabled?: boolean; uncertaintyRouterEnabled?: boolean; escalationEnabled?: boolean; escalationUrl?: string; proofTraceEnabled?: boolean; codeVerificationEnabled?: boolean; codeVerifyEnabled?: boolean; codeVerifyMaxMs?: number; multihopEnabled?: boolean; skillLibraryEnabled?: boolean; frontierTrainingEnabled?: boolean; webgpuEnabled?: boolean; errorTaxonomyEnabled?: boolean; knowledgeCoverageEnabled?: boolean; hierarchicalMemoryEnabled?: boolean; repoCodingEnabled?: boolean; multimodalEnabled?: boolean; weightEditorEnabled?: boolean; weightEditorMaxEvaluations?: number; weightEditorMaxMs?: number; weightEditorMaxDelta?: number; chimeraWeightEditorEnabled?: boolean; chimeraWeightBranchBudget?: number; chimeraWeightMaxCoordinatesPerBranch?: number; failureCurriculumEnabled?: boolean; selfConsistencyEnabled?: boolean; citationVerifierEnabled?: boolean; goldenRegressionEnabled?: boolean; redTeamEnabled?: boolean; proofCheckerEnabled?: boolean; provenanceManifestEnabled?: boolean; diagnosticsEnabled?: boolean; multilingualEnabled?: boolean; accessibilityEnabled?: boolean; },
): string {
  const name = escapeHtml(sanitizeSiteName(siteName) || "this website");
  const persona = sanitizePersona(personaInput);
  const personaName = escapeHtml(persona.personaName);
  const voice = persona.personaVoice
    ? `<p>${escapeHtml(persona.personaVoice)}</p>`
    : "";
  return [
    "<!DOCTYPE html>",
    "<!-- stanpress-ai:generated ai-chat page; safe to overwrite/remove on re-publish -->",
    '<html lang="en">',
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>Ask ${personaName} — ${name}</title>`,
    "</head>",
    "<body>",
    `<h1>Ask ${personaName} about ${name}</h1>`,
    `<p class="spai-disclosure">${escapeHtml(aiDisclosure(persona.personaName))}</p>`,
    `<p class="spai-privacy-disclosure">${escapeHtml(aiPrivacyDisclosure(persona.personaName))}</p>`,
    ...(voice ? [voice] : []),
    "<p>A full coding harness in your browser: import your own Knowledge Packs, edit a project workspace, verify in a sandbox, carry learned skills between sites, and make the AI yours with SOUL.md, MEMORY.md, and PERSONALITY.md in the Identity tab. Your packs, files, and identity edits never leave this browser.</p>",
    "<div data-stanpress-ai-harness></div>",
    personaConfigScript(persona, chimera),
    '<script src="stanpress-ai/stanpress-ai.js" defer></script>',
    "</body>",
    "</html>",
    "",
  ].join("\n");
}

/** Relative prefix from a page path back to the site root. */
function rootPrefix(path: string): string {
  const depth = path.split("/").length - 1;
  return "../".repeat(depth);
}

/* Widget injection / removal. Matching is tag-aware: a mere text or
 * comment mention of the engine path is not an injection, and script
 * bodies/comments are never rewritten. The injected form is a lazy
 * loader: knowledge.json and the engine are fetched only after the
 * visitor clicks the chat button (first open), never on page load. */
const ENGINE_SRC_RE = /(?:^|\/)stanpress-ai\/stanpress-ai\.js(?:[?#].*)?$/i;

interface TagSpan { start: number; end: number; tag: string; attrs: string }

function scanTags(html: string, name: string): TagSpan[] {
  const spans: TagSpan[] = [];
  const lower = html.toLowerCase();
  let i = 0;
  while (i < html.length) {
    const comment = lower.indexOf("<!--", i);
    const open = lower.indexOf(`<${name}`, i);
    if (open === -1) break;
    if (comment !== -1 && comment < open) {
      const close = lower.indexOf("-->", comment + 4);
      i = close === -1 ? html.length : close + 3;
      continue;
    }
    const after = html[open + name.length + 1];
    if (after !== undefined && !/[\s>/]/.test(after)) { i = open + name.length + 1; continue; }
    const gt = html.indexOf(">", open);
    if (gt === -1) break;
    let end = gt + 1;
    if (name === "script" && !/\/\s*>$/.test(html.slice(open, gt + 1))) {
      const close = lower.indexOf("</script", gt + 1);
      if (close !== -1) {
        const closeGt = html.indexOf(">", close);
        end = closeGt === -1 ? html.length : closeGt + 1;
      }
    }
    spans.push({ start: open, end, tag: html.slice(open, end), attrs: html.slice(open + name.length + 1, gt) });
    i = end;
  }
  return spans;
}

function attrValue(attrs: string, name: string): string | null {
  const m = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(attrs);
  return m ? (m[1] ?? m[2] ?? m[3] ?? "") : null;
}
const hasAttr = (attrs: string, name: string): boolean =>
  new RegExp(`\\b${name}(?=[\\s=>/]|$)`, "i").test(attrs);

const isEngineScript = (t: TagSpan): boolean => {
  const src = attrValue(t.attrs, "src");
  return src !== null && ENGINE_SRC_RE.test(src.trim());
};
const isConfigScript = (t: TagSpan): boolean =>
  hasAttr(t.attrs, "data-stanpress-ai-config") ||
  /^\s*<script[^>]*>\s*window\.STANPRESS_AI_CONFIG\s*=/.test(t.tag);
const isLoaderScript = (t: TagSpan): boolean =>
  hasAttr(t.attrs, "data-stanpress-ai-widget-loader");

function widgetLoaderScript(prefix: string, personaName: string): string {
  // Placeholder button; first click loads config+engine (which then
  // fetches knowledge.json), then opens the engine's own panel.
  const label = JSON.stringify(`Ask ${sanitizePersona({ personaName }).personaName}`)
    .replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026");
  return `<script data-stanpress-ai-widget-loader>(function(){var loaded=false;`
    + `var b=document.createElement("button");b.type="button";b.textContent=${label};`
    + `b.setAttribute("aria-label",${label});`
    + `b.style.cssText="position:fixed;right:16px;bottom:16px;z-index:99999;border:0;border-radius:999px;padding:12px 18px;background:#14213d;color:#fff;font:600 14px system-ui,sans-serif;cursor:pointer;box-shadow:0 6px 24px rgba(0,0,0,.25)";`
    + `b.addEventListener("click",function(){if(loaded)return;loaded=true;b.disabled=true;b.textContent="Loading…";`
    + `var s=document.createElement("script");s.src=${JSON.stringify(`${prefix}stanpress-ai/stanpress-ai.js`)};s.defer=true;`
    + `s.onload=function(){var tries=0;var t=setInterval(function(){var fab=document.querySelector(".spai-fab");`
    + `if(fab){clearInterval(t);b.remove();fab.click();}else if(++tries>100){clearInterval(t);b.remove();}},100);};`
    + `s.onerror=function(){loaded=false;b.disabled=false;b.textContent=${label};};`
    + `document.body.appendChild(s);});`
    + `if(document.body)document.body.appendChild(b);`
    + `else document.addEventListener("DOMContentLoaded",function(){document.body.appendChild(b);});})();</script>`;
}

function widgetInjection(prefix: string, persona: StanPressAiPersona, chimera?: Parameters<typeof personaConfigScript>[1]): string {
  // Inert carrier (type=text/plain is never fetched/executed) records
  // the engine URL for tooling; the loader does the real lazy load.
  return `${personaConfigScript(persona, chimera)}\n`
    + `<script type="text/plain" data-stanpress-ai-engine src="${prefix}stanpress-ai/stanpress-ai.js"></script>\n`
    + widgetLoaderScript(prefix, persona.personaName);
}

function ensureBodyAttr(html: string): string {
  const body = scanTags(html, "body")[0];
  if (!body || hasAttr(body.attrs, "data-stanpress-ai-widget")) return html;
  const insertAt = body.start + "<body".length + body.attrs.length;
  return `${html.slice(0, insertAt)} data-stanpress-ai-widget${html.slice(insertAt)}`;
}

/** Remove every widget injection (config, engine, loader, body attr).
 * Text/comment mentions of the engine path are left alone. */
export function stripWidgetInjection(html: string): string {
  const scripts = scanTags(html, "script")
    .filter((t) => isEngineScript(t) || isConfigScript(t) || isLoaderScript(t));
  let out = html;
  for (const t of [...scripts].sort((a, b) => b.start - a.start)) {
    let { start, end } = t;
    if (out[start - 1] === "\n") start -= 1;
    out = out.slice(0, start) + out.slice(end);
  }
  const body = scanTags(out, "body")[0];
  if (body && hasAttr(body.attrs, "data-stanpress-ai-widget")) {
    const cleaned = body.tag.replace(/\s+data-stanpress-ai-widget(?=[\s>])/i, "");
    out = out.slice(0, body.start) + cleaned + out.slice(body.start + body.tag.length);
  }
  const htmlTag = scanTags(out, "html")[0];
  if (htmlTag && hasAttr(htmlTag.attrs, "data-stanpress-ai-widget")) {
    const cleaned = htmlTag.tag.replace(/\s+data-stanpress-ai-widget(?=[\s>])/i, "");
    out = out.slice(0, htmlTag.start) + cleaned + out.slice(htmlTag.start + htmlTag.tag.length);
  }
  return out;
}

export function hasWidgetInjection(html: string): boolean {
  return scanTags(html, "script").some(
    (t) => isEngineScript(t) || isLoaderScript(t));
}

/** A generated ai-chat.html (current marker, or the pre-marker shape)
 * may be overwritten/removed; a user's own page is never touched. */
export function isGeneratedAiChatPage(html: string): boolean {
  return html.includes("<!-- stanpress-ai:generated")
    || (html.includes("data-stanpress-ai-harness")
      && html.includes("spai-disclosure")
      && /stanpress-ai\/stanpress-ai\.js/.test(html));
}

export function injectWidget(
  html: string,
  pagePath: string,
  personaInput?: StanPressAiOptions["persona"] | string,
  chimera?: Parameters<typeof personaConfigScript>[1],
): string {
  const prefix = rootPrefix(pagePath);
  const persona = sanitizePersona(personaInput);
  const injection = widgetInjection(prefix, persona, chimera);
  // Already exactly this injection: byte-identical no-op.
  if (html.includes(injection)
    && scanTags(html, "body").some((b) => hasAttr(b.attrs, "data-stanpress-ai-widget"))) {
    return html;
  }
  const scripts = scanTags(html, "script");
  const existing = scripts.filter(
    (t) => isEngineScript(t) || isConfigScript(t) || isLoaderScript(t));
  if (existing.length) {
    // Re-publish: update the inline config/injection in place instead
    // of skipping because an engine tag is already present.
    const stripped = stripWidgetInjection(html);
    const first = existing[0]!;
    // Insertion point in the stripped document: same offset minus the
    // removed spans before it (none — first is earliest), clamped.
    const at = Math.min(first.start, stripped.length);
    const before = stripped.slice(0, at).replace(/\n$/, "");
    const after = stripped.slice(at).replace(/^\n/, "");
    const joined = `${before}\n${injection}${after ? `\n${after}` : "\n"}`;
    const out = ensureBodyAttr(joined);
    // Idempotent: identical re-injection returns the input unchanged.
    return out === html ? html : out;
  }
  let out = ensureBodyAttr(html);
  const bodyClose = out.toLowerCase().lastIndexOf("</body>");
  out = bodyClose === -1
    ? `${out}\n${injection}\n`
    : `${out.slice(0, bodyClose)}${injection}\n${out.slice(bodyClose)}`;
  return out;
}

/** Remove all Orion-Synthexis footprint from an export list: generated
 * ai-chat.html, stanpress-ai/*, and widget injections. A user's own
 * ai-chat.html (no generated marker) is preserved. Returns the input
 * unchanged (same reference) when there is no footprint. */
export function stripAiFootprint(files: LocalSiteFile[]): LocalSiteFile[] {
  let changed = false;
  const out: LocalSiteFile[] = [];
  for (const file of files) {
    if (file.path.startsWith(AI_ASSET_DIR)) { changed = true; continue; }
    if (file.path === AI_CHAT_PAGE && file.content !== undefined
      && isGeneratedAiChatPage(file.content)) { changed = true; continue; }
    if (file.content !== undefined && /\.html?$/i.test(file.path)) {
      const stripped = stripWidgetInjection(file.content);
      if (stripped !== file.content) {
        changed = true;
        out.push({ ...file, content: stripped });
        continue;
      }
    }
    out.push(file);
  }
  return changed ? out : files;
}

/**
 * Apply Orion-Synthexis to an export file list. Disabled (plugin
 * inactive / toggle off), or chat page AND widget both off, removes
 * any stale footprint from a previous publish — zero footprint, not
 * merely "no new files". Chat-page off removes the generated
 * ai-chat.html; widget off removes injections; gated-off modules are
 * not written (and stale copies are removed).
 */
export function augmentExportWithAi(
  files: LocalSiteFile[],
  options: StanPressAiOptions,
): LocalSiteFile[] {
  const enabled = coerceAiBool(options.enabled, false);
  const chatPage = coerceAiBool(options.chatPage, true);
  const widget = coerceAiBool(options.widget, true);
  if (!enabled || (!chatPage && !widget)) return stripAiFootprint(files);
  const on = (v: unknown) => coerceAiBool(v, true);
  const persona = personaOf(options);
  const siteName = sanitizeSiteName(options.siteName);
  const index = buildKnowledgeIndex(files, {
    siteName,
    persona,
    identity: options.identity,
    soulMd: options.soulMd,
    memoryMd: options.memoryMd,
    personalityMd: options.personalityMd,
  });
  const byPath = new Map(files.map((f) => [f.path, { ...f }]));
  // Start from a clean AI asset dir so gated-off/stale modules vanish.
  for (const path of [...byPath.keys()]) {
    if (path.startsWith(AI_ASSET_DIR)) byPath.delete(path);
  }
  const put = (name: string, content: string) =>
    byPath.set(`${AI_ASSET_DIR}${name}`, { path: `${AI_ASSET_DIR}${name}`, content });
  put("stanpress-ai.js", engineSource);
  put("stanpress-ai-reason.js", reasonSource);
  // Lazy modules, gated by their toggles/preset: a disabled feature's
  // module is not exported at all (the engine's lazy loader treats a
  // missing module as unavailable). All purely static, relative
  // paths — GitHub Pages and Cloudflare Pages free tiers both OK.
  const modules: Array<[string, string, boolean]> = [
    ["stanpress-ai-harness.js", harnessSource, chatPage],
    ["stanpress-ai-kb.js", kbSource, true],
    ["stanpress-ai-fluency.js", fluencySource, true],
    ["stanpress-ai-symbolic.js", symbolicSource, true],
    ["stanpress-ai-ml.js", mlSource, on(options.multimodalEnabled)],
    ["stanpress-ai-extra.js", extraSource, true],
    ["stanpress-ai-reasoning.js", reasoningSource,
      normalizeReasoningPreset(options.reasoningPreset) !== "off"],
    ["stanpress-ai-plus.js", plusSource,
      on(options.sleepConsolidationEnabled) || on(options.uncertaintyRouterEnabled)
      || on(options.proofTraceEnabled) || coerceAiBool(options.escalationEnabled, false)],
    ["stanpress-ai-skills.js", skillsSource,
      on(options.skillLibraryEnabled) || on(options.codeVerificationEnabled)
      || on(options.multihopEnabled)],
    ["stanpress-ai-frontier-training.js", frontierTrainingSource,
      on(options.frontierTrainingEnabled)],
    ["stanpress-ai-frontier-knowledge.js", frontierKnowledgeSource,
      on(options.knowledgeCoverageEnabled) || on(options.hierarchicalMemoryEnabled)
      || on(options.errorTaxonomyEnabled)],
    ["stanpress-ai-frontier-code.js", frontierCodeSource,
      on(options.repoCodingEnabled) || on(options.multimodalEnabled)],
    ["stanpress-ai-frontier-weights.js", frontierWeightsSource,
      on(options.weightEditorEnabled) || on(options.chimeraWeightEditorEnabled)],
    // Phase-2 verification: lazy siblings, exported only when BOTH
    // the code-verification loop and the verify toggle are on;
    // never part of the default (core) payload.
    ["stanpress-ai-verify.js", verifySource,
      on(options.codeVerificationEnabled) && on(options.codeVerifyEnabled)],
    ["stanpress-ai-verify-langs.js", verifyLangsSource,
      on(options.codeVerificationEnabled) && on(options.codeVerifyEnabled)],
    // Additions round: lazy, exported when any addition toggle on.
    ["stanpress-ai-additions.js", additionsSource,
      on(options.failureCurriculumEnabled) || on(options.selfConsistencyEnabled)
      || on(options.citationVerifierEnabled) || on(options.goldenRegressionEnabled)
      || on(options.redTeamEnabled) || on(options.proofCheckerEnabled)
      || on(options.provenanceManifestEnabled) || on(options.diagnosticsEnabled)
      || on(options.multilingualEnabled) || on(options.accessibilityEnabled)],
  ];
  for (const [name, content, include] of modules) {
    if (include) put(name, content);
  }
  // GitHub Pages: bypass Jekyll so underscore folders in the site are
  // served as-is. Harmless on Cloudflare Pages / other static hosts.
  if (!byPath.has(".nojekyll")) byPath.set(".nojekyll", { path: ".nojekyll", content: "" });
  // Identity defaults exported as editable files + JSON. Visitors
  // override locally in the harness; their versions never leave
  // their browser and are never harvested by this site.
  put("identity.json", `${JSON.stringify({
    version: 1, generator: "stanpress-ai", identity: index.identity,
  }, null, 2)}\n`);
  for (const f of IDENTITY_FILES) {
    put(f.file, `${index.identity[f.key]}\n`);
  }
  put("knowledge.json", `${JSON.stringify(index)}\n`);
  const existingChat = byPath.get(AI_CHAT_PAGE);
  if (chatPage) {
    // Never overwrite a user's own ai-chat.html (no generated marker).
    if (!existingChat || existingChat.content === undefined
      || isGeneratedAiChatPage(existingChat.content)) {
      byPath.set(AI_CHAT_PAGE, {
        path: AI_CHAT_PAGE,
        content: aiChatPageHtml(siteName, persona, options),
      });
    }
  } else if (existingChat?.content !== undefined
    && isGeneratedAiChatPage(existingChat.content)) {
    byPath.delete(AI_CHAT_PAGE);
  }
  for (const file of byPath.values()) {
    if (file.content === undefined || !/\.html?$/i.test(file.path)
      || file.path === AI_CHAT_PAGE) continue;
    file.content = widget
      ? injectWidget(file.content, file.path, persona, options)
      : stripWidgetInjection(file.content);
  }
  return [...byPath.values()].sort((a, b) => a.path.localeCompare(b.path));
}

export const stanpressAiEngineBytes = (): number =>
  new TextEncoder().encode(engineSource).length;
export const stanpressAiReasonBytes = (): number =>
  new TextEncoder().encode(reasonSource).length;
export const stanpressAiModuleBytes = (): Record<string, number> => {
  const enc = new TextEncoder();
  return {
    "stanpress-ai.js": enc.encode(engineSource).length,
    "stanpress-ai-reason.js": enc.encode(reasonSource).length,
    "stanpress-ai-kb.js": enc.encode(kbSource).length,
    "stanpress-ai-fluency.js": enc.encode(fluencySource).length,
    "stanpress-ai-symbolic.js": enc.encode(symbolicSource).length,
    "stanpress-ai-ml.js": enc.encode(mlSource).length,
    "stanpress-ai-extra.js": enc.encode(extraSource).length,
    "stanpress-ai-harness.js": enc.encode(harnessSource).length,
    "stanpress-ai-reasoning.js": enc.encode(reasoningSource).length,
    "stanpress-ai-plus.js": enc.encode(plusSource).length,
    "stanpress-ai-skills.js": enc.encode(skillsSource).length,
    "stanpress-ai-frontier-training.js": enc.encode(frontierTrainingSource).length,
    "stanpress-ai-frontier-knowledge.js": enc.encode(frontierKnowledgeSource).length,
    "stanpress-ai-frontier-code.js": enc.encode(frontierCodeSource).length,
    "stanpress-ai-frontier-weights.js": enc.encode(frontierWeightsSource).length,
    "stanpress-ai-verify.js": enc.encode(verifySource).length,
    "stanpress-ai-verify-langs.js": enc.encode(verifyLangsSource).length,
    "stanpress-ai-additions.js": enc.encode(additionsSource).length,
  };
};
/** Cloudflare Pages free-tier per-file ceiling (25 MiB); GitHub Pages
 * allows 100 MB files / ~1 GB sites. Every AI asset must stay under. */
export const STATIC_HOST_FILE_LIMIT = 25 * 1024 * 1024;

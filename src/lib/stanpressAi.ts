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
  chimera?: { chimeraEnabled?: boolean; chimeraMode?: string; jepaEnabled?: boolean; calculatorGroundingEnabled?: boolean; reasoningPreset?: string; sleepConsolidationEnabled?: boolean; uncertaintyRouterEnabled?: boolean; escalationEnabled?: boolean; escalationUrl?: string; proofTraceEnabled?: boolean; codeVerificationEnabled?: boolean; multihopEnabled?: boolean; skillLibraryEnabled?: boolean; frontierTrainingEnabled?: boolean; webgpuEnabled?: boolean; errorTaxonomyEnabled?: boolean; knowledgeCoverageEnabled?: boolean; hierarchicalMemoryEnabled?: boolean; repoCodingEnabled?: boolean; multimodalEnabled?: boolean; weightEditorEnabled?: boolean; weightEditorMaxEvaluations?: number; weightEditorMaxMs?: number; weightEditorMaxDelta?: number; chimeraWeightEditorEnabled?: boolean; chimeraWeightBranchBudget?: number; chimeraWeightMaxCoordinatesPerBranch?: number; },
): string {
  const json = JSON.stringify({
    ...sanitizePersona(persona),
    chimeraEnabled: chimera?.chimeraEnabled !== false,
    chimeraMode: normalizeChimeraMode(chimera?.chimeraMode),
    jepaEnabled: chimera?.jepaEnabled !== false,
    calculatorGroundingEnabled: chimera?.calculatorGroundingEnabled !== false,
    reasoningPreset: normalizeReasoningPreset(chimera?.reasoningPreset),
    sleepConsolidationEnabled: chimera?.sleepConsolidationEnabled !== false,
    uncertaintyRouterEnabled: chimera?.uncertaintyRouterEnabled !== false,
    escalationEnabled: chimera?.escalationEnabled === true,
    escalationUrl: typeof chimera?.escalationUrl === "string" ? chimera.escalationUrl : "",
    proofTraceEnabled: chimera?.proofTraceEnabled !== false,
    codeVerificationEnabled: chimera?.codeVerificationEnabled !== false,
    multihopEnabled: chimera?.multihopEnabled !== false,
    skillLibraryEnabled: chimera?.skillLibraryEnabled !== false,
    multimodalEnabled: chimera?.multimodalEnabled !== false,
    weightEditorEnabled: chimera?.weightEditorEnabled !== false,
    weightEditorMaxEvaluations: Math.max(1, Math.min(5000, chimera?.weightEditorMaxEvaluations ?? 240)),
    weightEditorMaxMs: Math.max(100, Math.min(120000, chimera?.weightEditorMaxMs ?? 8000)),
    weightEditorMaxDelta: Math.max(0.01, Math.min(10, chimera?.weightEditorMaxDelta ?? 1.0)),
    chimeraWeightEditorEnabled: chimera?.chimeraWeightEditorEnabled !== false,
    chimeraWeightBranchBudget: Math.max(0.01, Math.min(10, chimera?.chimeraWeightBranchBudget ?? 0.35)),
    chimeraWeightMaxCoordinatesPerBranch: Math.max(1, Math.min(8192, chimera?.chimeraWeightMaxCoordinatesPerBranch ?? 512)),
    repoCodingEnabled: chimera?.repoCodingEnabled !== false,
    hierarchicalMemoryEnabled: chimera?.hierarchicalMemoryEnabled !== false,
    knowledgeCoverageEnabled: chimera?.knowledgeCoverageEnabled !== false,
    errorTaxonomyEnabled: chimera?.errorTaxonomyEnabled !== false,
    webgpuEnabled: chimera?.webgpuEnabled !== false,
    frontierTrainingEnabled: chimera?.frontierTrainingEnabled !== false,
  })
    .replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026")
    .replace(/'/g, "\\u0027").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
  return `<script>window.STANPRESS_AI_CONFIG=${json};</script>`;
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
    siteName: options.siteName ?? "",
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
  chimera?: { chimeraEnabled?: boolean; chimeraMode?: string; jepaEnabled?: boolean; calculatorGroundingEnabled?: boolean; reasoningPreset?: string; sleepConsolidationEnabled?: boolean; uncertaintyRouterEnabled?: boolean; escalationEnabled?: boolean; escalationUrl?: string; proofTraceEnabled?: boolean; codeVerificationEnabled?: boolean; multihopEnabled?: boolean; skillLibraryEnabled?: boolean; frontierTrainingEnabled?: boolean; webgpuEnabled?: boolean; errorTaxonomyEnabled?: boolean; knowledgeCoverageEnabled?: boolean; hierarchicalMemoryEnabled?: boolean; repoCodingEnabled?: boolean; multimodalEnabled?: boolean; weightEditorEnabled?: boolean; weightEditorMaxEvaluations?: number; weightEditorMaxMs?: number; weightEditorMaxDelta?: number; chimeraWeightEditorEnabled?: boolean; chimeraWeightBranchBudget?: number; chimeraWeightMaxCoordinatesPerBranch?: number; },
): string {
  const name = escapeHtml(siteName || "this website");
  const persona = sanitizePersona(personaInput);
  const personaName = escapeHtml(persona.personaName);
  const voice = persona.personaVoice
    ? `<p>${escapeHtml(persona.personaVoice)}</p>`
    : "";
  return [
    "<!DOCTYPE html>",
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

export function injectWidget(
  html: string,
  pagePath: string,
  personaInput?: StanPressAiOptions["persona"] | string,
  chimera?: { chimeraEnabled?: boolean; chimeraMode?: string; jepaEnabled?: boolean; calculatorGroundingEnabled?: boolean; reasoningPreset?: string; sleepConsolidationEnabled?: boolean; uncertaintyRouterEnabled?: boolean; escalationEnabled?: boolean; escalationUrl?: string; proofTraceEnabled?: boolean; codeVerificationEnabled?: boolean; multihopEnabled?: boolean; skillLibraryEnabled?: boolean; frontierTrainingEnabled?: boolean; webgpuEnabled?: boolean; errorTaxonomyEnabled?: boolean; knowledgeCoverageEnabled?: boolean; hierarchicalMemoryEnabled?: boolean; repoCodingEnabled?: boolean; multimodalEnabled?: boolean; weightEditorEnabled?: boolean; weightEditorMaxEvaluations?: number; weightEditorMaxMs?: number; weightEditorMaxDelta?: number; chimeraWeightEditorEnabled?: boolean; chimeraWeightBranchBudget?: number; chimeraWeightMaxCoordinatesPerBranch?: number; },
): string {
  if (html.includes("stanpress-ai/stanpress-ai.js")) return html;
  const prefix = rootPrefix(pagePath);
  let out = html.replace(/<body([^>]*)>/i, (m, attrs: string) =>
    attrs.includes("data-stanpress-ai-widget") ? m : `<body${attrs} data-stanpress-ai-widget>`);
  const tag = `${personaConfigScript(sanitizePersona(personaInput), chimera)}\n` +
    `<script src="${prefix}stanpress-ai/stanpress-ai.js" defer></script>`;
  out = out.includes("</body>") ? out.replace("</body>", `${tag}\n</body>`) : `${out}\n${tag}\n`;
  return out;
}

/**
 * Apply Orion-Synthexis to an export file list. Disabled (plugin inactive /
 * toggle off) returns the input unchanged — zero footprint.
 */
export function augmentExportWithAi(
  files: LocalSiteFile[],
  options: StanPressAiOptions,
): LocalSiteFile[] {
  if (!options.enabled) return files;
  const chatPage = options.chatPage !== false;
  const widget = options.widget !== false;
  const persona = personaOf(options);
  const index = buildKnowledgeIndex(files, {
    siteName: options.siteName ?? "",
    persona,
    identity: options.identity,
    soulMd: options.soulMd,
    memoryMd: options.memoryMd,
    personalityMd: options.personalityMd,
  });
  const byPath = new Map(files.map((f) => [f.path, { ...f }]));
  byPath.set(`${AI_ASSET_DIR}stanpress-ai.js`, {
    path: `${AI_ASSET_DIR}stanpress-ai.js`,
    content: engineSource,
  });
  byPath.set(`${AI_ASSET_DIR}stanpress-ai-reason.js`, {
    path: `${AI_ASSET_DIR}stanpress-ai-reason.js`,
    content: reasonSource,
  });
  // Lazy modules: loaded by the core engine only when a question needs
  // them. All purely static, relative paths — GitHub Pages (project
  // subpath or custom domain) and Cloudflare Pages free tiers both OK;
  // every file is far under Cloudflare's 25 MiB per-file limit.
  for (const [name, content] of [
    ["stanpress-ai-harness.js", harnessSource],
    ["stanpress-ai-kb.js", kbSource],
    ["stanpress-ai-fluency.js", fluencySource],
    ["stanpress-ai-symbolic.js", symbolicSource],
    ["stanpress-ai-ml.js", mlSource],
    ["stanpress-ai-extra.js", extraSource],
    ["stanpress-ai-reasoning.js", reasoningSource],
    // Architecture additions (sleep consolidation/router/proof/
    // injection/governor/adapters + code verification/multi-hop/
    // skill library): lazy, chat-open only, never default payload.
    ["stanpress-ai-plus.js", plusSource],
    ["stanpress-ai-skills.js", skillsSource],
    // Frontier-gap round: training/WebGPU, taxonomy/coverage/
    // hierarchical memory, repo coding/multimodal — lazy.
    ["stanpress-ai-frontier-training.js", frontierTrainingSource],
    ["stanpress-ai-frontier-knowledge.js", frontierKnowledgeSource],
    ["stanpress-ai-frontier-code.js", frontierCodeSource],
    ["stanpress-ai-frontier-weights.js", frontierWeightsSource],
  ] as const) {
    byPath.set(`${AI_ASSET_DIR}${name}`, { path: `${AI_ASSET_DIR}${name}`, content });
  }
  // GitHub Pages: bypass Jekyll so underscore folders in the site are
  // served as-is. Harmless on Cloudflare Pages / other static hosts.
  if (!byPath.has(".nojekyll")) byPath.set(".nojekyll", { path: ".nojekyll", content: "" });
  // Identity defaults exported as editable files + JSON. Visitors
  // override locally in the harness; their versions never leave
  // their browser and are never harvested by this site.
  byPath.set(`${AI_ASSET_DIR}identity.json`, {
    path: `${AI_ASSET_DIR}identity.json`,
    content: `${JSON.stringify({
      version: 1, generator: "stanpress-ai", identity: index.identity,
    }, null, 2)}\n`,
  });
  for (const f of IDENTITY_FILES) {
    byPath.set(`${AI_ASSET_DIR}${f.file}`, {
      path: `${AI_ASSET_DIR}${f.file}`,
      content: `${index.identity[f.key]}\n`,
    });
  }
  byPath.set(`${AI_ASSET_DIR}knowledge.json`, {
    path: `${AI_ASSET_DIR}knowledge.json`,
    content: `${JSON.stringify(index)}\n`,
  });
  if (chatPage) {
    byPath.set(AI_CHAT_PAGE, {
      path: AI_CHAT_PAGE,
      content: aiChatPageHtml(options.siteName ?? "", persona, options),
    });
  }
  if (widget) {
    for (const file of byPath.values()) {
      if (file.content !== undefined && /\.html?$/i.test(file.path) && file.path !== AI_CHAT_PAGE) {
        file.content = injectWidget(file.content, file.path, persona, options);
      }
    }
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
  };
};
/** Cloudflare Pages free-tier per-file ceiling (25 MiB); GitHub Pages
 * allows 100 MB files / ~1 GB sites. Every AI asset must stay under. */
export const STATIC_HOST_FILE_LIMIT = 25 * 1024 * 1024;

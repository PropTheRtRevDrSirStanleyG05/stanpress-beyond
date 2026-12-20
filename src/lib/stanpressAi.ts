// Orion-Synthexis (StanPress AI plugin) static-export integration. GPLv2+.
//
// When enabled for a site (the optional Orion-Synthexis plugin activated in
// WordPress + the per-site host toggle), export gains:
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
import type { LocalSiteFile } from "./localSite";

export interface StanPressAiPersona {
  personaName: string;
  personaVoice: string;
}

export interface StanPressAiOptions {
  enabled: boolean;
  chatPage?: boolean;
  widget?: boolean;
  siteName?: string;
  /** Persona from plugin settings / host UI; default name is the
   * AI's original name, "Orion-Synthexis". */
  personaName?: string;
  personaVoice?: string;
  persona?: Partial<StanPressAiPersona> & { name?: string; voice?: string };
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

function personaOf(options: StanPressAiOptions): StanPressAiPersona {
  return sanitizePersona(
    options.persona ?? { personaName: options.personaName, personaVoice: options.personaVoice },
  );
}

/** Inline config script; JSON with <, >, &, ', " unicode-escaped so
 * persona strings cannot break out of the <script> element. The
 * client engine renders them via textContent only. */
export function personaConfigScript(persona: StanPressAiPersona): string {
  const json = JSON.stringify(sanitizePersona(persona))
    .replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026")
    .replace(/'/g, "\\u0027").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
  return `<script>window.STANPRESS_AI_CONFIG=${json};</script>`;
}

export interface KnowledgeChunk {
  url: string;
  title: string;
  source: "site" | "knowledge-pack";
  text: string;
}

export interface KnowledgeIndex {
  version: 1;
  generator: "stanpress-ai";
  siteName: string;
  persona: StanPressAiPersona;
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
  } = {},
): KnowledgeIndex {
  const chunks: KnowledgeChunk[] = [];
  for (const file of files) {
    if (file.content === undefined) continue;
    if (file.path.startsWith(AI_ASSET_DIR) || file.path === AI_CHAT_PAGE) continue;
    const inPack = file.path.startsWith(KNOWLEDGE_PACK_DIR);
    let title: string;
    let text: string;
    if (inPack) {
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
 * settings, host Editor toggle). Persona settings may rename the AI;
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
    "<p>A full coding harness in your browser: import your own Knowledge Packs, edit a project workspace, verify in a sandbox, and carry learned skills between sites. Your packs and files never leave this browser.</p>",
    "<div data-stanpress-ai-harness></div>",
    personaConfigScript(persona),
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
): string {
  if (html.includes("stanpress-ai/stanpress-ai.js")) return html;
  const prefix = rootPrefix(pagePath);
  let out = html.replace(/<body([^>]*)>/i, (m, attrs: string) =>
    attrs.includes("data-stanpress-ai-widget") ? m : `<body${attrs} data-stanpress-ai-widget>`);
  const tag = `${personaConfigScript(sanitizePersona(personaInput))}\n` +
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
  ] as const) {
    byPath.set(`${AI_ASSET_DIR}${name}`, { path: `${AI_ASSET_DIR}${name}`, content });
  }
  // GitHub Pages: bypass Jekyll so underscore folders in the site are
  // served as-is. Harmless on Cloudflare Pages / other static hosts.
  if (!byPath.has(".nojekyll")) byPath.set(".nojekyll", { path: ".nojekyll", content: "" });
  byPath.set(`${AI_ASSET_DIR}knowledge.json`, {
    path: `${AI_ASSET_DIR}knowledge.json`,
    content: `${JSON.stringify(index)}\n`,
  });
  if (chatPage) {
    byPath.set(AI_CHAT_PAGE, {
      path: AI_CHAT_PAGE,
      content: aiChatPageHtml(options.siteName ?? "", persona),
    });
  }
  if (widget) {
    for (const file of byPath.values()) {
      if (file.content !== undefined && /\.html?$/i.test(file.path) && file.path !== AI_CHAT_PAGE) {
        file.content = injectWidget(file.content, file.path, persona);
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
  };
};
/** Cloudflare Pages free-tier per-file ceiling (25 MiB); GitHub Pages
 * allows 100 MB files / ~1 GB sites. Every AI asset must stay under. */
export const STATIC_HOST_FILE_LIMIT = 25 * 1024 * 1024;

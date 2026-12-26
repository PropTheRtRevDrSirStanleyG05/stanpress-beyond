// Theme/plugin settings preservation across the pull/publish cycle.
//
// A static export carries no customizer/plugin database settings, so
// v0.1.7 reconstruction could restore the LOOK (exported CSS/JS) but
// hub plugins/customizer started at defaults every fresh boot. This
// module closes the loop for the NEXT cycle, generically for any site:
//
//  1. Infer what the export itself proves (site title/tagline, logo/
//     favicon, customizer CSS variables + global.css vars, inline
//     plugin/theme config JSON, body/html attrs, menus, header/footer
//     structure, SEO/meta, permalink shape, reading basics).
//  2. Capture the live WordPress state (theme mods, custom CSS,
//     plugin options for installed plugins, menus, widgets/sidebars,
//     core reading/permalink/title options, Orion-Synthexis settings)
//     into a versioned profile file in the site repo:
//     .stanpress/settings.json — scrubbed of secrets/credentials/
//     tokens, deterministic serialization so an unchanged profile
//     produces NO publish diff. A local cache copy is always kept, so
//     declining the repo file still preserves settings on this device.
//  3. Restore automatically on pull/boot: repo profile first, then
//     local cache, then inferred-from-export; captured values win,
//     inferred fills gaps. Restore is hash-gated so re-booting with
//     the same profile never clobbers in-WordPress changes.
// GPLv2+.
import { parseSiteStyle } from "./siteStyle";
import {
  detectAuthors, mergeAuthors, sanitizeAuthors,
  type AuthorProfile,
} from "./authorProfiles";
export type { AuthorProfile } from "./authorProfiles";
import { orderedPageFiles, type SiteFileLike } from "./wpSiteSync";

export const SETTINGS_PROFILE_PATH = ".stanpress/settings.json";
export const SETTINGS_PROFILE_VERSION = 1;

export interface SettingsMenuItem { label: string; url: string; parent?: string }
export interface SettingsMenu { name: string; location?: string; items: SettingsMenuItem[] }

export interface SettingsProfile {
  version: number;
  source: "captured" | "inferred" | "merged";
  site: {
    title?: string; tagline?: string; language?: string; timezone?: string;
    dateFormat?: string; timeFormat?: string; startOfWeek?: number;
    postsPerPage?: number; permalinkStructure?: string;
    showOnFront?: string; frontPagePath?: string; postsPagePath?: string;
    logoUrl?: string; faviconUrl?: string; canonicalOrigin?: string;
  };
  theme: {
    slug?: string;
    /** theme slug -> theme mods (customizer settings). */
    mods: Record<string, Record<string, unknown>>;
    customCss?: string;
    cssVariables: Record<string, string>;
    bodyClasses: string[];
    bodyAttrs: Record<string, string>;
    htmlAttrs: Record<string, string>;
    headerFooter: { hasHeader: boolean; hasFooter: boolean; headerClass?: string; footerClass?: string };
  };
  plugins: {
    active: string[];
    referenced: string[];
    /** option name -> scrubbed value, for installed plugins only. */
    options: Record<string, unknown>;
    /** Inline config objects found in exported pages (dark mode etc). */
    inlineConfig: Record<string, unknown>;
  };
  menus: SettingsMenu[];
  widgets: { sidebars: Record<string, unknown>; options: Record<string, unknown> };
  seo: {
    description?: string; robots?: string;
    og: Record<string, string>; twitter: Record<string, string>;
  };
  orionSynthexis: { pluginActive: boolean; settings: Record<string, unknown> };
  /** Author profiles (display name/slug/bio/url/socials/pfp/role/
   *  page assignment). No passwords, no private emails — see
   *  authorProfiles.ts. Pfp URLs preserved byte-identical. */
  authors: AuthorProfile[];
  /** Selected local author profile slug for this site (password-less
   *  switcher persists per site); absent = administrator. */
  authorSelection?: string;
}

export function emptyProfile(source: SettingsProfile["source"]): SettingsProfile {
  return {
    version: SETTINGS_PROFILE_VERSION, source,
    site: {},
    theme: { mods: {}, cssVariables: {}, bodyClasses: [], bodyAttrs: {}, htmlAttrs: {},
      headerFooter: { hasHeader: false, hasFooter: false } },
    plugins: { active: [], referenced: [], options: {}, inlineConfig: {} },
    menus: [],
    widgets: { sidebars: {}, options: {} },
    seo: { og: {}, twitter: {} },
    orionSynthexis: { pluginActive: false, settings: {} },
    authors: [],
  };
}

/* ------------------------------------------------------------------ */
/* Secret scrubbing (applied in TS and again in capture PHP)           */
/* ------------------------------------------------------------------ */

const SECRET_KEY = /(pass(word)?|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|client[_-]?secret|auth[_-]?key|logged[_-]?in|salt|nonce|credential|session|refresh|bearer|ftp_|mailserver_pass)/i;
const DENY_OPTION = /(^_transient|^_site_transient|^transient_|^cron$|rewrite_rules|recently_|auto_updater|core_updater|update_core|update_plugins|update_themes|_edit_lock|_edit_last|session_tokens|usermeta|capabilities)/i;
/** Strings that look like credentials even under an innocent key. */
const SECRET_VALUE = /^(gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9]{20,}|xox[baprs]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/;

/** Core options a restored profile must never set, however innocent
 * they look: privilege/registration/identity-of-site controls. */
export const SENSITIVE_OPTIONS = new Set([
  "default_role", "users_can_register", "admin_email", "new_admin_email",
  "siteurl", "home", "active_plugins", "active_sitewide_plugins",
  "template", "stylesheet", "current_theme", "blog_public",
  "mailserver_url", "mailserver_login", "mailserver_pass", "mailserver_port",
  "ping_sites", "use_trackback", "default_ping_status",
  "comment_registration", "require_name_email", "close_comments_for_old_posts",
  "stanpress_settings_profile_applied", "stanpress_style_profile",
  "stanpress_inferred_inline_config",
]);

export function isSecretKey(key: string): boolean {
  return SECRET_KEY.test(key) || DENY_OPTION.test(key) || SENSITIVE_OPTIONS.has(key);
}

/** Recursively drop secret-named keys and credential-looking values.
 *  Returns undefined for a value that must not be stored at all. */
export function scrubSettingsValue(value: unknown, key = ""): unknown {
  if (key && isSecretKey(key)) return undefined;
  if (typeof value === "string") {
    if (SECRET_VALUE.test(value.trim())) return undefined;
    // URLs with embedded credentials: keep host/path, drop userinfo.
    return value.replace(/^([a-z][a-z0-9+.-]*:\/\/)[^/@\s]+@/i, "$1");
  }
  if (Array.isArray(value)) {
    return value.map((v) => scrubSettingsValue(v)).filter((v) => v !== undefined);
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const scrubbed = scrubSettingsValue(v, k);
      if (scrubbed !== undefined) out[k] = scrubbed;
    }
    return out;
  }
  return value;
}

const ORION_BOOL_DEFAULTS: Record<string, boolean> = {
  enabled: false, chat_page: false, widget: false, editor: false,
  escalation_enabled: false,
  chimera_enabled: true, jepa_enabled: true,
  calculator_grounding_enabled: true, sleep_consolidation_enabled: true,
  uncertainty_router_enabled: true, proof_trace_enabled: true,
  code_verification_enabled: true, code_verify_enabled: true,
  multihop_enabled: true,
  skill_library_enabled: true, frontier_training_enabled: true, failure_curriculum_enabled: true, self_consistency_enabled: true, citation_verifier_enabled: true, golden_regression_enabled: true, red_team_enabled: true, proof_checker_enabled: true, provenance_manifest_enabled: true, diagnostics_enabled: true, multilingual_enabled: true, accessibility_enabled: true,
  webgpu_enabled: true, error_taxonomy_enabled: true,
  knowledge_coverage_enabled: true, hierarchical_memory_enabled: true,
  repo_coding_enabled: true, multimodal_enabled: true,
  weight_editor_enabled: true, chimera_weight_editor_enabled: true,
};
const ORION_NUM_RANGES: Record<string, [number, number, number, boolean]> = {
  code_verify_max_ms: [5000, 100, 60000, true],
  weight_editor_max_evaluations: [240, 1, 5000, true],
  weight_editor_max_ms: [8000, 100, 120000, true],
  weight_editor_max_delta: [1.0, 0.01, 10, false],
  chimera_weight_branch_budget: [0.35, 0.01, 10, false],
  chimera_weight_max_coordinates_per_branch: [512, 1, 8192, true],
};
const ORION_STRING_CAPS: Record<string, number> = {
  site_name: 200, persona_name: 80, persona_voice: 500,
  soul_md: 20000, memory_md: 20000, personality_md: 20000,
};

function coerceBool(value: unknown, fallback: boolean): boolean {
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

/** Validate/coerce restored stanpress_ai_settings through the same
 * rules as the plugin's sanitize_settings: known keys only,
 * 'false'/'0'/0 are OFF, numerics clamped (arrays/objects never
 * reach PHP as numbers), strings capped, escalation URL http(s)
 * only with credentials/secret query params stripped. Present keys
 * only, so a partial profile cannot reset absent toggles. */
export function sanitizeOrionSettings(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input)) return {};
  const raw = input as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [key, fallback] of Object.entries(ORION_BOOL_DEFAULTS)) {
    if (key in raw) out[key] = coerceBool(raw[key], fallback);
  }
  for (const [key, [fallback, min, max, integer]] of Object.entries(ORION_NUM_RANGES)) {
    if (!(key in raw)) continue;
    const v = raw[key];
    const n = typeof v === "number" ? v
      : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
    const clamped = Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
    out[key] = integer ? Math.trunc(clamped) : clamped;
  }
  for (const [key, cap] of Object.entries(ORION_STRING_CAPS)) {
    if (!(key in raw)) continue;
    const v = raw[key];
    out[key] = typeof v === "string"
      ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ").slice(0, cap)
      : "";
  }
  if ("chimera_mode" in raw) {
    const v = typeof raw.chimera_mode === "string" ? raw.chimera_mode.toLowerCase() : "";
    out.chimera_mode = ["mal", "mac", "mag"].includes(v) ? v : "mal";
  }
  if ("reasoning_preset" in raw) {
    const v = typeof raw.reasoning_preset === "string" ? raw.reasoning_preset.toLowerCase() : "";
    out.reasoning_preset = ["off", "1b", "4b", "9b"].includes(v) ? v : "1b";
  }
  if ("escalation_url" in raw) {
    let url = "";
    if (typeof raw.escalation_url === "string" && raw.escalation_url.trim()) {
      try {
        const u = new URL(raw.escalation_url.trim());
        if (u.protocol === "http:" || u.protocol === "https:") {
          u.username = ""; u.password = "";
          for (const k of [...u.searchParams.keys()]) {
            if (/(token|secret|key|auth|password|credential|signature)/i.test(k))
              u.searchParams.delete(k);
          }
          url = u.toString();
        }
      } catch { url = ""; }
    }
    out.escalation_url = url;
  }
  return out;
}

export function scrubProfile(p: SettingsProfile): SettingsProfile {
  const clean = scrubSettingsValue(p) as SettingsProfile;
  // Whole plugin options whose NAME is secret/denied never survive.
  for (const name of Object.keys(clean.plugins?.options ?? {})) {
    if (isSecretKey(name)) delete clean.plugins.options[name];
  }
  return { ...emptyProfile(clean.source ?? "captured"), ...clean,
    site: clean.site ?? {}, theme: { ...emptyProfile("captured").theme, ...(clean.theme ?? {}) },
    plugins: { ...emptyProfile("captured").plugins, ...(clean.plugins ?? {}) },
    widgets: clean.widgets ?? { sidebars: {}, options: {} },
    seo: clean.seo ?? { og: {}, twitter: {} },
    orionSynthexis: (() => {
      const orion = clean.orionSynthexis ?? { pluginActive: false, settings: {} };
      const settings = sanitizeOrionSettings(orion.settings);
      // Committed-profile scrub: when the AI is inactive/disabled its
      // identity files and escalation URL are not public anywhere, so
      // they must not ride into the repo profile either. When enabled
      // they are already exported publicly (knowledge.json/identity
      // files) and are kept so restore can round-trip them.
      if (!orion.pluginActive || settings.enabled === false) {
        delete settings.soul_md;
        delete settings.memory_md;
        delete settings.personality_md;
        delete settings.escalation_url;
      }
      return { pluginActive: Boolean(orion.pluginActive), settings };
    })(),
    menus: clean.menus ?? [],
    authors: sanitizeAuthors((clean as SettingsProfile).authors),
    authorSelection: typeof (clean as SettingsProfile).authorSelection === "string"
      && (clean as SettingsProfile).authorSelection
      ? (clean as SettingsProfile).authorSelection : undefined };
}

/* ------------------------------------------------------------------ */
/* Deterministic serialization + change detection                      */
/* ------------------------------------------------------------------ */

function sortDeep(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortDeep);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(value as Record<string, unknown>).sort()) {
      const v = sortDeep((value as Record<string, unknown>)[k]);
      // Keep ""/[]/{}: an explicitly cleared setting must serialize,
      // or restore can never clear the old value and the publish
      // diff never shows the change. Only undefined is dropped.
      if (v !== undefined) out[k] = v;
    }
    return out;
  }
  return value;
}

/** Stable JSON: sorted keys, empties dropped, no timestamps — the
 *  same settings always serialize byte-identically, so publish diff
 *  shows the profile only when settings actually changed. */
export function serializeProfile(p: SettingsProfile): string {
  const scrubbed = scrubProfile(p);
  const doc = {
    $comment: "StanPress Beyond settings profile: theme/plugin/customizer settings preserved across pull/publish. No secrets are stored. Safe to commit; delete to reset to export-inferred settings.",
    ...scrubbed,
  };
  return `${JSON.stringify(sortDeep(doc), null, 2)}\n`;
}

export function parseProfile(raw: string | null | undefined): SettingsProfile | null {
  if (!raw) return null;
  try {
    const d = JSON.parse(raw) as Partial<SettingsProfile>;
    if (!d || typeof d !== "object" || d.version !== SETTINGS_PROFILE_VERSION) return null;
    return scrubProfile({ ...emptyProfile(d.source ?? "captured"), ...d } as SettingsProfile);
  } catch { return null; }
}

/** New profile file content, or null when equivalent to what is
 *  already in the repo/draft (no publish diff for unchanged settings). */
export function settingsProfileChange(
  existingContent: string | undefined, profile: SettingsProfile,
): string | null {
  const next = serializeProfile(profile);
  if (existingContent !== undefined) {
    const existing = parseProfile(existingContent);
    if (existing && serializeProfile(existing) === next) return null;
    if (existingContent === next) return null;
  }
  return next;
}

export function profileHash(p: SettingsProfile): string {
  const s = serializeProfile(p);
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

/** Locate the profile in pulled files (repo root preferred; a copy
 *  under the site root, e.g. public/.stanpress/, is also honored). */
export function findSettingsProfile(
  files: SiteFileLike[], dirty: Record<string, string> = {},
): { path: string; profile: SettingsProfile; content: string } | null {
  const candidates = files
    .filter((f) => !f.base64 && /(^|\/)\.stanpress\/settings\.json$/.test(f.path))
    .sort((a, b) => a.path.length - b.path.length);
  for (const f of candidates) {
    const content = dirty[f.path] ?? f.content;
    const profile = parseProfile(content);
    if (profile) return { path: f.path, profile, content };
  }
  const dirtyOnly = dirty[SETTINGS_PROFILE_PATH];
  if (dirtyOnly) {
    const profile = parseProfile(dirtyOnly);
    if (profile) return { path: SETTINGS_PROFILE_PATH, profile, content: dirtyOnly };
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Inference from the static export                                    */
/* ------------------------------------------------------------------ */

const decodeEntities = (s: string) => s
  .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
  .replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'")
  .replace(/&#8211;/g, "–").replace(/&#8212;/g, "—").replace(/\s+/g, " ").trim();

function metaContent(html: string, key: string): string | undefined {
  const re = new RegExp(
    `<meta\\b[^>]*(?:property|name)=["']${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}["'][^>]*>`, "i");
  const tag = html.match(re)?.[0];
  return tag?.match(/content=["']([^"']*)["']/i)?.[1];
}

/** CSS custom properties from :root/html/body blocks (customizer
 *  global.css + inline style blocks carry the theme palette). */
export function extractCssVariables(css: string): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const block of css.matchAll(/(?::root|html|body)[^{]*\{([^}]*)\}/gi)) {
    for (const decl of block[1]!.matchAll(/(--[\w-]+)\s*:\s*([^;}]+);?/g)) {
      vars[decl[1]!] = decl[2]!.trim();
    }
  }
  return vars;
}

/** Inline config objects: var wp_dark_mode_json = {...};
 *  var ct_localizations = {...}; window.X = {...}. Only JSON-parseable
 *  object literals are kept (plugin/theme configuration, scrubbed). */
export function extractInlineConfig(html: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const re = /(?:var\s+|window\.)([A-Za-z_$][\w$]*)\s*=\s*(\{)/g;
  for (const m of html.matchAll(re)) {
    const name = m[1]!;
    if (!/(json|localiz|config|settings|params|data|dark|blocksy|ct_|toc|embed|rank|seo)/i.test(name)) continue;
    // Balance braces from the opening {, respecting strings.
    let depth = 0; let inStr: string | null = null; let end = -1;
    const start = m.index! + m[0].length - 1;
    for (let i = start; i < html.length && i < start + 200_000; i++) {
      const c = html[i]!;
      if (inStr) { if (c === "\\") i++; else if (c === inStr) inStr = null; continue; }
      if (c === '"' || c === "'") inStr = c;
      else if (c === "{") depth++;
      else if (c === "}" && --depth === 0) { end = i; break; }
    }
    if (end === -1) continue;
    try {
      const parsed = JSON.parse(html.slice(start, end + 1)) as unknown;
      const scrubbed = scrubSettingsValue(parsed, name);
      if (scrubbed !== undefined) out[name] = scrubbed;
    } catch { /* JS literal, not JSON — skip */ }
  }
  return out;
}

function navItems(html: string): SettingsMenuItem[] {
  const items: SettingsMenuItem[] = [];
  for (const m of html.matchAll(/<a\b[^>]*href=(?:"([^"]*)"|'([^']*)')[^>]*>([\s\S]*?)<\/a>/gi)) {
    const label = decodeEntities(m[3]!.replace(/<[^>]+>/g, ""));
    const url = m[1] ?? m[2] ?? "";
    if (label && url && !url.startsWith("#") && items.length < 60
      && !items.some((i) => i.label === label && i.url === url))
      items.push({ label, url });
  }
  return items;
}

/** Everything the export itself proves about settings. Generic: any
 *  static WordPress export or plain HTML site. */
export function inferSettingsFromExport(files: SiteFileLike[]): SettingsProfile {
  const p = emptyProfile("inferred");
  const pages = orderedPageFiles(files);
  const home = pages[0];
  if (!home) return p;
  const html = home.content;
  const style = parseSiteStyle(files);

  // Site identity.
  const ogSite = metaContent(html, "og:site_name");
  const titleTag = decodeEntities(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "");
  p.site.title = ogSite ? decodeEntities(ogSite) : (titleTag.split(/\s+[|–—-]\s+/)[0] || undefined);
  const description = metaContent(html, "description") ?? metaContent(html, "og:description");
  if (description) { p.site.tagline = decodeEntities(description); p.seo.description = p.site.tagline; }
  p.site.language = html.match(/<html\b[^>]*\blang=["']([^"']+)["']/i)?.[1];
  const canonical = html.match(/<link\b[^>]*rel=["']canonical["'][^>]*>/i)?.[0]
    ?.match(/href=["']([^"']+)["']/i)?.[1];
  if (canonical) {
    try { p.site.canonicalOrigin = new URL(canonical).origin; } catch { /* relative */ }
  }
  p.site.logoUrl = html.match(/<img\b[^>]*class=["'][^"']*custom-logo[^"']*["'][^>]*>/i)?.[0]
    ?.match(/src=["']([^"']+)["']/i)?.[1]
    ?? metaContent(html, "og:image");
  p.site.faviconUrl = html.match(/<link\b[^>]*rel=["'][^"']*icon[^"']*["'][^>]*>/i)?.[0]
    ?.match(/href=["']([^"']+)["']/i)?.[1];

  // Reading/permalink shape from page paths.
  const dated = pages.some((f) => /(^|\/)\d{4}\/\d{2}\/\d{2}\/[^/]+\/index\.html?$/i.test(f.path));
  const datedMonth = !dated && pages.some((f) => /(^|\/)\d{4}\/\d{2}\/[^/]+\/index\.html?$/i.test(f.path));
  p.site.permalinkStructure = dated ? "/%year%/%monthnum%/%day%/%postname%/"
    : datedMonth ? "/%year%/%monthnum%/%postname%/" : "/%postname%/";
  p.site.showOnFront = "page";
  p.site.frontPagePath = home.path;

  // SEO/meta.
  p.seo.robots = metaContent(html, "robots");
  for (const m of html.matchAll(/<meta\b[^>]*property=["'](og:[\w:]+)["'][^>]*>/gi)) {
    const v = m[0].match(/content=["']([^"']*)["']/i)?.[1];
    if (v) p.seo.og[m[1]!] = decodeEntities(v);
  }
  for (const m of html.matchAll(/<meta\b[^>]*name=["'](twitter:[\w:]+)["'][^>]*>/gi)) {
    const v = m[0].match(/content=["']([^"']*)["']/i)?.[1];
    if (v) p.seo.twitter[m[1]!] = decodeEntities(v);
  }

  // Theme: slug, attrs, customizer CSS variables (inline blocks +
  // referenced global/customizer CSS assets already pulled).
  if (style) {
    p.theme.slug = style.theme;
    p.theme.bodyClasses = style.bodyClasses;
    p.theme.bodyAttrs = style.bodyAttrs;
    p.theme.htmlAttrs = style.htmlAttrs;
    p.theme.headerFooter = { hasHeader: style.hasHeader, hasFooter: style.hasFooter };
    p.plugins.referenced = style.plugins;
    for (const item of style.sequence) {
      if (item.kind === "inline") Object.assign(p.theme.cssVariables, extractCssVariables(item.css));
      if (item.kind === "css" && /(global|customizer|custom)/i.test(item.path)) {
        const css = style.assets[item.path];
        if (css) Object.assign(p.theme.cssVariables, extractCssVariables(css));
      }
    }
    if (style.menuItems.length)
      p.menus.push({ name: "Primary (reconstructed)", location: "primary",
        items: style.menuItems.map((i) => ({ label: i.label, url: i.href })) });
  }
  const headerTag = html.match(/<header\b[^>]*>/i)?.[0] ?? "";
  const footerTag = html.match(/<footer\b[^>]*>/i)?.[0] ?? "";
  p.theme.headerFooter.headerClass = headerTag.match(/class=["']([^"']*)["']/i)?.[1];
  p.theme.headerFooter.footerClass = footerTag.match(/class=["']([^"']*)["']/i)?.[1];
  const footerHtml = html.match(/<footer\b[\s\S]*?<\/footer>/i)?.[0] ?? "";
  const footerNav = footerHtml.match(/<nav\b[\s\S]*?<\/nav>/i)?.[0] ?? "";
  const footerItems = navItems(footerNav);
  if (footerItems.length)
    p.menus.push({ name: "Footer (reconstructed)", location: "footer", items: footerItems });

  // Author profiles the export proves (archives/bylines/schema/
  // wp-json/pfps). See authorProfiles.ts.
  p.authors = detectAuthors(files).authors;

  // Inline plugin/theme config from sampled pages.
  for (const page of pages.slice(0, 10)) {
    for (const [k, v] of Object.entries(extractInlineConfig(page.content))) {
      if (!(k in p.plugins.inlineConfig)) p.plugins.inlineConfig[k] = v;
    }
  }
  return scrubProfile(p);
}

/** Captured WP state wins; inferred export evidence fills gaps. */
export function mergeProfiles(
  inferred: SettingsProfile, captured: SettingsProfile | null,
): SettingsProfile {
  if (!captured) return inferred;
  const pick = <T,>(a: T | undefined, b: T | undefined): T | undefined =>
    (a !== undefined && a !== "" && !(Array.isArray(a) && a.length === 0)) ? a : b;
  const merged = emptyProfile("merged");
  merged.site = {
    title: pick(captured.site.title, inferred.site.title),
    tagline: pick(captured.site.tagline, inferred.site.tagline),
    language: pick(captured.site.language, inferred.site.language),
    timezone: captured.site.timezone,
    dateFormat: captured.site.dateFormat, timeFormat: captured.site.timeFormat,
    startOfWeek: captured.site.startOfWeek, postsPerPage: captured.site.postsPerPage,
    permalinkStructure: pick(captured.site.permalinkStructure, inferred.site.permalinkStructure),
    showOnFront: pick(captured.site.showOnFront, inferred.site.showOnFront),
    frontPagePath: pick(captured.site.frontPagePath, inferred.site.frontPagePath),
    postsPagePath: captured.site.postsPagePath,
    logoUrl: pick(captured.site.logoUrl, inferred.site.logoUrl),
    faviconUrl: pick(captured.site.faviconUrl, inferred.site.faviconUrl),
    canonicalOrigin: pick(captured.site.canonicalOrigin, inferred.site.canonicalOrigin),
  };
  merged.theme = {
    slug: pick(captured.theme.slug, inferred.theme.slug),
    mods: captured.theme.mods,
    customCss: captured.theme.customCss,
    cssVariables: { ...inferred.theme.cssVariables, ...captured.theme.cssVariables },
    bodyClasses: captured.theme.bodyClasses.length ? captured.theme.bodyClasses : inferred.theme.bodyClasses,
    bodyAttrs: { ...inferred.theme.bodyAttrs, ...captured.theme.bodyAttrs },
    htmlAttrs: { ...inferred.theme.htmlAttrs, ...captured.theme.htmlAttrs },
    headerFooter: inferred.theme.headerFooter.hasHeader || inferred.theme.headerFooter.hasFooter
      ? inferred.theme.headerFooter : captured.theme.headerFooter,
  };
  merged.plugins = {
    active: captured.plugins.active,
    referenced: [...new Set([...inferred.plugins.referenced, ...captured.plugins.referenced])].sort(),
    options: captured.plugins.options,
    inlineConfig: { ...inferred.plugins.inlineConfig, ...captured.plugins.inlineConfig },
  };
  merged.menus = captured.menus.length ? captured.menus : inferred.menus;
  merged.widgets = captured.widgets;
  merged.seo = {
    description: pick(captured.seo.description, inferred.seo.description),
    robots: pick(captured.seo.robots, inferred.seo.robots),
    og: { ...inferred.seo.og, ...captured.seo.og },
    twitter: { ...inferred.seo.twitter, ...captured.seo.twitter },
  };
  merged.orionSynthexis = captured.orionSynthexis;
  merged.authors = mergeAuthors(inferred.authors ?? [], captured.authors ?? []);
  merged.authorSelection = captured.authorSelection ?? inferred.authorSelection;
  return scrubProfile(merged);
}

/* ------------------------------------------------------------------ */
/* WordPress capture / restore PHP                                     */
/* ------------------------------------------------------------------ */

const b64 = (s: string) => {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin);
};

/** Option-name prefixes per plugin slug (generic slug/underscore plus
 *  well-known mismatches). Capture includes an option only when it
 *  belongs to an installed plugin and passes the secret denylist. */
export const PLUGIN_OPTION_PREFIXES: Record<string, string[]> = {
  "seo-by-rank-math": ["rank_math"],
  "wp-dark-mode": ["wp_dark_mode", "dark_mode"],
  "table-of-contents-plus": ["toc"],
  "blocksy-companion": ["blocksy"],
  "ewww-image-optimizer": ["ewww"],
  "wp-youtube-lyte": ["lyte"],
  "bbpress": ["_bbp", "bbp_"],
  "bp-better-messages": ["bp_better_messages", "bpbm"],
  "stanpress-ai": ["stanpress_ai"],
};

const PHP_SCRUB = `
$sp_sensitive = ['default_role','users_can_register','admin_email','new_admin_email','siteurl','home','active_plugins','active_sitewide_plugins','template','stylesheet','current_theme','blog_public','mailserver_url','mailserver_login','mailserver_port','ping_sites','comment_registration','require_name_email','stanpress_settings_profile_applied','stanpress_style_profile','stanpress_inferred_inline_config'];
$sp_secret = function ($key) use ($sp_sensitive) {
  return in_array((string) $key, $sp_sensitive, true)
    || (bool) preg_match('/(pass(word)?|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|client[_-]?secret|auth[_-]?key|logged[_-]?in|salt|nonce|credential|session|refresh|bearer|ftp_|mailserver_pass)/i', (string) $key)
    || (bool) preg_match('/(^_transient|^_site_transient|^transient_|^cron$|rewrite_rules|recently_|auto_updater|core_updater|update_core|update_plugins|update_themes|session_tokens)/i', (string) $key);
};
$sp_scrub = function ($value, $key = '') use (&$sp_scrub, $sp_secret) {
  if ($key !== '' && $sp_secret($key)) return null;
  if (is_string($value)) {
    if (preg_match('/^(gh[pousr]_[A-Za-z0-9]{20,}|github_pat_|sk-[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|-----BEGIN)/', trim($value))) return null;
    return preg_replace('#^([a-z][a-z0-9+.-]*://)[^/@\\s]+@#i', '$1', $value);
  }
  if (is_array($value)) {
    $out = [];
    foreach ($value as $k => $v) {
      $s = $sp_scrub($v, is_string($k) ? $k : '');
      if ($s !== null) $out[$k] = $s;
    }
    return $out;
  }
  return is_scalar($value) || $value === null ? $value : null;
};`;

/** PHP: capture live WP settings as a profile object (JSON stdout).
 *  Plugin options are captured only for installed plugins, scrubbed
 *  of secrets in PHP and again in TS before anything is written. */
export function buildCaptureSettingsPhp(): string {
  const prefixes = b64(JSON.stringify(PLUGIN_OPTION_PREFIXES));
  return `<?php require '/wordpress/wp-load.php';
require_once ABSPATH . 'wp-admin/includes/plugin.php';
$prefix_map = json_decode(base64_decode('${prefixes}'), true) ?: [];
${PHP_SCRUB}
$installed = [];
foreach (array_keys(get_plugins()) as $file) {
  $slug = strtok($file, '/');
  if ($slug && !in_array($slug, $installed, true)) $installed[] = $slug;
}
$prefixes = [];
foreach ($installed as $slug) {
  $prefixes[] = $slug;
  $prefixes[] = str_replace('-', '_', $slug);
  foreach (($prefix_map[$slug] ?? []) as $extra) $prefixes[] = $extra;
}
$plugin_options = [];
foreach (wp_load_alloptions() as $name => $raw) {
  if ($sp_secret($name)) continue;
  if (strpos($name, 'theme_mods_') === 0 || strpos($name, 'widget_') === 0
    || $name === 'sidebars_widgets' || $name === 'stanpress_ai_settings') continue;
  $belongs = false;
  foreach ($prefixes as $pre) {
    if ($name === $pre || strpos($name, $pre . '_') === 0 || strpos($name, $pre . '-') === 0) { $belongs = true; break; }
  }
  if (!$belongs) continue;
  if (is_string($raw) && strlen($raw) > 262144) continue;
  $value = maybe_unserialize($raw);
  $scrubbed = $sp_scrub($value, $name);
  if ($scrubbed !== null) $plugin_options[$name] = $scrubbed;
}
$mods = [];
foreach (wp_load_alloptions() as $name => $raw) {
  if (strpos($name, 'theme_mods_') !== 0) continue;
  $slug = substr($name, strlen('theme_mods_'));
  // The reconstructed theme is a derived rendering copy: restore
  // merges original-theme mods into it, so capturing it back would
  // drift the profile on every cycle (unedited publish diff).
  if ($slug === 'stanpress-reconstructed') continue;
  $value = maybe_unserialize($raw);
  if (is_array($value)) $mods[$slug] = $sp_scrub($value);
}
$widget_options = [];
foreach (wp_load_alloptions() as $name => $raw) {
  if (strpos($name, 'widget_') !== 0 || $sp_secret($name)) continue;
  $widget_options[$name] = $sp_scrub(maybe_unserialize($raw), $name);
}
$menus = [];
$locations = get_theme_mod('nav_menu_locations', []);
foreach (wp_get_nav_menus() as $menu) {
  $items = [];
  $by_id = [];
  foreach (wp_get_nav_menu_items($menu->term_id) ?: [] as $item) {
    $by_id[$item->ID] = $item->title;
  }
  foreach (wp_get_nav_menu_items($menu->term_id) ?: [] as $item) {
    $entry = ['label' => $item->title, 'url' => $item->url];
    if (!empty($item->menu_item_parent) && isset($by_id[$item->menu_item_parent]))
      $entry['parent'] = $by_id[$item->menu_item_parent];
    $items[] = $entry;
  }
  $loc = array_search($menu->term_id, is_array($locations) ? $locations : [], true);
  $menus[] = ['name' => $menu->name, 'location' => $loc === false ? null : $loc, 'items' => $items];
}
$path_of = function ($id) {
  if (!$id) return null;
  $path = get_post_meta((int) $id, '_stanpress_path', true);
  return $path ? (string) $path : null;
};
$logo_id = (int) get_theme_mod('custom_logo', 0);
$icon_id = (int) get_option('site_icon', 0);
$ai = get_option('stanpress_ai_settings', []);
echo json_encode([
  'version' => ${SETTINGS_PROFILE_VERSION},
  'source' => 'captured',
  'site' => [
    'title' => get_option('blogname'), 'tagline' => get_option('blogdescription'),
    'language' => get_option('WPLANG') ?: get_locale(),
    'timezone' => get_option('timezone_string') ?: null,
    'dateFormat' => get_option('date_format'), 'timeFormat' => get_option('time_format'),
    'startOfWeek' => (int) get_option('start_of_week', 1),
    'postsPerPage' => (int) get_option('posts_per_page', 10),
    'permalinkStructure' => get_option('permalink_structure'),
    'showOnFront' => get_option('show_on_front'),
    'frontPagePath' => $path_of(get_option('page_on_front')),
    'postsPagePath' => $path_of(get_option('page_for_posts')),
    'logoUrl' => $logo_id ? wp_get_attachment_url($logo_id) : null,
    'faviconUrl' => $icon_id ? wp_get_attachment_url($icon_id) : null,
  ],
  'theme' => [
    'slug' => get_stylesheet() === 'stanpress-reconstructed'
      ? (get_option('stanpress_style_profile')['theme'] ?? get_stylesheet())
      : get_stylesheet(),
    'mods' => $mods,
    'customCss' => function_exists('wp_get_custom_css') ? wp_get_custom_css() : '',
    'cssVariables' => [], 'bodyClasses' => [], 'bodyAttrs' => [], 'htmlAttrs' => [],
    'headerFooter' => ['hasHeader' => false, 'hasFooter' => false],
  ],
  'plugins' => [
    'active' => array_values(array_map(function ($f) { return strtok($f, '/'); },
      (array) get_option('active_plugins', []))),
    'referenced' => [], 'options' => $plugin_options, 'inlineConfig' => [],
  ],
  'menus' => $menus,
  'widgets' => [
    'sidebars' => $sp_scrub(get_option('sidebars_widgets', [])),
    'options' => $widget_options,
  ],
  'seo' => ['og' => [], 'twitter' => []],
  'orionSynthexis' => [
    'pluginActive' => is_plugin_active('stanpress-ai/stanpress-ai.php'),
    'settings' => is_array($ai) ? $sp_scrub($ai) : [],
  ],
  // Author profiles: no passwords, no private emails (public only
  // when flagged public). Bootstrap admin is not a site author.
  'authors' => class_exists('StanPress_Authors')
    ? StanPress_Authors::capture_profiles() : [],
  'authorSelection' => class_exists('StanPress_Authors')
    && StanPress_Authors::selected_slug() !== ''
    ? StanPress_Authors::selected_slug() : null,
]);`;
}

/** PHP: restore a profile into WP. Idempotent; per-item failures are
 *  recorded, never fatal. Secrets are re-checked in PHP so a hand-
 *  edited profile cannot smuggle credentials into options. */
export function buildRestoreSettingsPhp(profile: SettingsProfile): string {
  const payload = b64(JSON.stringify(scrubProfile(profile)));
  const prefixes = b64(JSON.stringify(PLUGIN_OPTION_PREFIXES));
  return `<?php require '/wordpress/wp-load.php';
require_once ABSPATH . 'wp-admin/includes/plugin.php';
$d = json_decode(base64_decode('${payload}'), true);
$prefix_map = json_decode(base64_decode('${prefixes}'), true) ?: [];
if (!is_array($d) || ($d['version'] ?? 0) !== ${SETTINGS_PROFILE_VERSION})
  { echo json_encode(['error' => 'bad settings profile']); return; }
${PHP_SCRUB}
$applied = ['options' => 0, 'themeMods' => 0, 'menus' => 0, 'widgets' => 0,
  'pluginOptions' => 0, 'activated' => 0, 'customCss' => false];
$site = $d['site'] ?? [];
$core = [
  'blogname' => $site['title'] ?? null, 'blogdescription' => $site['tagline'] ?? null,
  'WPLANG' => $site['language'] ?? null, 'timezone_string' => $site['timezone'] ?? null,
  'date_format' => $site['dateFormat'] ?? null, 'time_format' => $site['timeFormat'] ?? null,
  'start_of_week' => $site['startOfWeek'] ?? null,
  'posts_per_page' => $site['postsPerPage'] ?? null,
  'permalink_structure' => $site['permalinkStructure'] ?? null,
  'show_on_front' => $site['showOnFront'] ?? null,
];
foreach ($core as $name => $value) {
  // Explicit '' clears (e.g. tagline); only absent/null is skipped.
  if ($value === null || is_array($value) || is_object($value)) continue;
  update_option($name, $sp_scrub($value, $name));
  $applied['options']++;
}
if (!empty($site['permalinkStructure'])) flush_rewrite_rules(true);
$page_by_path = function ($path) {
  if (!$path) return 0;
  $found = get_posts(['post_type' => ['page', 'post'], 'post_status' => 'any',
    'posts_per_page' => 1, 'meta_key' => '_stanpress_path', 'meta_value' => $path]);
  return $found ? (int) $found[0]->ID : 0;
};
$front = $page_by_path($site['frontPagePath'] ?? null);
if ($front) { update_option('show_on_front', 'page'); update_option('page_on_front', $front); }
$posts_page = $page_by_path($site['postsPagePath'] ?? null);
if ($posts_page) update_option('page_for_posts', $posts_page);
// Theme mods (customizer) for the original theme AND the reconstructed
// theme that actually renders preview/editor.
foreach (($d['theme']['mods'] ?? []) as $slug => $mods) {
  if (!is_array($mods)) continue;
  $clean = $sp_scrub($mods);
  update_option('theme_mods_' . sanitize_key($slug), $clean);
  $applied['themeMods']++;
  if ($slug !== 'stanpress-reconstructed') {
    $recon = get_option('theme_mods_stanpress-reconstructed', []);
    update_option('theme_mods_stanpress-reconstructed',
      array_merge(is_array($recon) ? $recon : [], $clean));
  }
}
// Custom CSS: captured CSS wins; otherwise inferred customizer
// variables become a :root block so palette survives first boot.
$css = trim((string) ($d['theme']['customCss'] ?? ''));
if ($css === '' && !empty($d['theme']['cssVariables'])) {
  $lines = [];
  foreach ($d['theme']['cssVariables'] as $k => $v) {
    if (preg_match('/^--[\\w-]+$/', $k)) $lines[] = '  ' . $k . ': ' . $v . ';';
  }
  if ($lines) $css = ":root {\\n" . implode("\\n", $lines) . "\\n}";
}
if ($css !== '' && function_exists('wp_update_custom_css_post')) {
  wp_update_custom_css_post($css, ['stylesheet' => get_stylesheet()]);
  if (!empty($d['theme']['slug']) && $d['theme']['slug'] !== get_stylesheet())
    wp_update_custom_css_post($css, ['stylesheet' => sanitize_key($d['theme']['slug'])]);
  $applied['customCss'] = true;
}
// Menus: recreate by name, restore location assignment.
$locations = get_theme_mod('nav_menu_locations', []);
if (!is_array($locations)) $locations = [];
foreach (($d['menus'] ?? []) as $menu) {
  if (empty($menu['name']) || empty($menu['items'])) continue;
  $existing = wp_get_nav_menu_object($menu['name']);
  $menu_id = $existing ? $existing->term_id : wp_create_nav_menu($menu['name']);
  if (is_wp_error($menu_id)) continue;
  foreach (wp_get_nav_menu_items($menu_id) ?: [] as $old) wp_delete_post($old->ID, true);
  $ids_by_label = [];
  foreach ($menu['items'] as $item) {
    $args = ['menu-item-title' => $item['label'] ?? '', 'menu-item-url' => $item['url'] ?? '',
      'menu-item-status' => 'publish'];
    if (!empty($item['parent']) && isset($ids_by_label[$item['parent']]))
      $args['menu-item-parent-id'] = $ids_by_label[$item['parent']];
    $id = wp_update_nav_menu_item($menu_id, 0, $args);
    if (!is_wp_error($id)) $ids_by_label[$item['label']] = $id;
  }
  if (!empty($menu['location'])) $locations[sanitize_key($menu['location'])] = $menu_id;
  $applied['menus']++;
}
if ($locations) set_theme_mod('nav_menu_locations', $locations);
// Widgets/sidebars.
if (!empty($d['widgets']['sidebars'])) {
  update_option('sidebars_widgets', $sp_scrub($d['widgets']['sidebars']));
  $applied['widgets']++;
}
foreach (($d['widgets']['options'] ?? []) as $name => $value) {
  if (strpos($name, 'widget_') !== 0 || $sp_secret($name)) continue;
  update_option($name, $sp_scrub($value, $name));
  $applied['widgets']++;
}
// Plugin options: allowlist only — an option is restored only when
// it belongs to an installed plugin (same prefix rules as capture)
// and passes the secret/sensitive denylist. A hand-edited profile
// cannot set arbitrary options (default_role, admin_email, ...).
$installed_prefixes = [];
foreach (array_keys(get_plugins()) as $file) {
  $slug = strtok($file, '/');
  if (!$slug) continue;
  $installed_prefixes[] = $slug;
  $installed_prefixes[] = str_replace('-', '_', $slug);
  foreach (($prefix_map[$slug] ?? []) as $extra) $installed_prefixes[] = $extra;
}
foreach (($d['plugins']['options'] ?? []) as $name => $value) {
  if ($sp_secret($name)) continue;
  if (strpos($name, 'theme_mods_') === 0 || strpos($name, 'widget_') === 0
    || $name === 'sidebars_widgets' || $name === 'stanpress_ai_settings') continue;
  $belongs = false;
  foreach ($installed_prefixes as $pre) {
    if ($name === $pre || strpos($name, $pre . '_') === 0 || strpos($name, $pre . '-') === 0) { $belongs = true; break; }
  }
  if (!$belongs) continue;
  update_option($name, $sp_scrub($value, $name));
  $applied['pluginOptions']++;
}
// Inline config record (actual JS config already enqueued from the
// export by style reconstruction; this keeps it visible/restorable).
if (!empty($d['plugins']['inlineConfig']))
  update_option('stanpress_inferred_inline_config', $sp_scrub($d['plugins']['inlineConfig']));
// Orion-Synthexis settings (Plugins screen remains source of truth
// in WP): validated/coerced through the same rules as the plugin's
// sanitize_settings — known keys only, 'false'/'0'/0 are OFF,
// numerics clamped with is_numeric guards (arrays cannot TypeError),
// strings capped, escalation URL http(s) only. Merged over the
// current option so absent keys keep their live values.
$sp_ai_bool = function ($v, $fallback) {
  if ($v === null) return $fallback;
  if (is_bool($v)) return $v;
  if (is_numeric($v)) return (float) $v != 0.0;
  if (is_string($v)) {
    $t = strtolower(trim($v));
    if (in_array($t, ['false', '0', 'no', 'off', ''], true)) return false;
    if (in_array($t, ['true', '1', 'yes', 'on'], true)) return true;
  }
  return $fallback;
};
if (!empty($d['orionSynthexis']['settings']) && is_array($d['orionSynthexis']['settings'])) {
  $raw_ai = $d['orionSynthexis']['settings'];
  $bool_defaults = ['enabled' => false, 'chat_page' => false, 'widget' => false,
    'editor' => false, 'escalation_enabled' => false, 'chimera_enabled' => true,
    'jepa_enabled' => true, 'calculator_grounding_enabled' => true,
    'sleep_consolidation_enabled' => true, 'uncertainty_router_enabled' => true,
    'proof_trace_enabled' => true, 'code_verification_enabled' => true,
    'code_verify_enabled' => true,
    'multihop_enabled' => true, 'skill_library_enabled' => true,
    'frontier_training_enabled' => true, 'webgpu_enabled' => true, 'failure_curriculum_enabled' => true, 'self_consistency_enabled' => true, 'citation_verifier_enabled' => true, 'golden_regression_enabled' => true, 'red_team_enabled' => true, 'proof_checker_enabled' => true, 'provenance_manifest_enabled' => true, 'diagnostics_enabled' => true, 'multilingual_enabled' => true, 'accessibility_enabled' => true,
    'error_taxonomy_enabled' => true, 'knowledge_coverage_enabled' => true,
    'hierarchical_memory_enabled' => true, 'repo_coding_enabled' => true,
    'multimodal_enabled' => true, 'weight_editor_enabled' => true,
    'chimera_weight_editor_enabled' => true];
  $clean_ai = [];
  foreach ($bool_defaults as $k => $fb) {
    if (array_key_exists($k, $raw_ai)) $clean_ai[$k] = $sp_ai_bool($raw_ai[$k], $fb);
  }
  $num_ranges = ['code_verify_max_ms' => [5000, 100, 60000, true],
    'weight_editor_max_evaluations' => [240, 1, 5000, true],
    'weight_editor_max_ms' => [8000, 100, 120000, true],
    'weight_editor_max_delta' => [1.0, 0.01, 10, false],
    'chimera_weight_branch_budget' => [0.35, 0.01, 10, false],
    'chimera_weight_max_coordinates_per_branch' => [512, 1, 8192, true]];
  foreach ($num_ranges as $k => $r) {
    if (!array_key_exists($k, $raw_ai)) continue;
    $n = is_numeric($raw_ai[$k]) ? (float) $raw_ai[$k] : (float) $r[0];
    $n = max((float) $r[1], min((float) $r[2], $n));
    $clean_ai[$k] = $r[3] ? (int) $n : $n;
  }
  $string_caps = ['site_name' => 200, 'persona_name' => 80, 'persona_voice' => 500,
    'soul_md' => 20000, 'memory_md' => 20000, 'personality_md' => 20000];
  foreach ($string_caps as $k => $cap) {
    if (!array_key_exists($k, $raw_ai)) continue;
    $v = is_string($raw_ai[$k]) ? $raw_ai[$k] : '';
    $clean_ai[$k] = function_exists('mb_substr') ? mb_substr($v, 0, $cap) : substr($v, 0, $cap);
  }
  if (array_key_exists('chimera_mode', $raw_ai)) {
    $v = is_string($raw_ai['chimera_mode']) ? strtolower($raw_ai['chimera_mode']) : '';
    $clean_ai['chimera_mode'] = in_array($v, ['mal', 'mac', 'mag'], true) ? $v : 'mal';
  }
  if (array_key_exists('reasoning_preset', $raw_ai)) {
    $v = is_string($raw_ai['reasoning_preset']) ? strtolower($raw_ai['reasoning_preset']) : '';
    $clean_ai['reasoning_preset'] = in_array($v, ['off', '1b', '4b', '9b'], true) ? $v : '1b';
  }
  if (array_key_exists('escalation_url', $raw_ai)) {
    $u = is_string($raw_ai['escalation_url']) ? trim($raw_ai['escalation_url']) : '';
    $scheme = $u !== '' ? strtolower((string) parse_url($u, PHP_URL_SCHEME)) : '';
    $clean_ai['escalation_url'] = in_array($scheme, ['http', 'https'], true)
      ? esc_url_raw($u, ['http', 'https']) : '';
  }
  $current_ai = get_option('stanpress_ai_settings', []);
  update_option('stanpress_ai_settings',
    array_merge(is_array($current_ai) ? $current_ai : [], $clean_ai));
}
// Reactivate plugins that were active at capture, when installed.
// Non-fatal per plugin; backend tooling the user activated stays theirs.
$plugin_file = function ($slug) {
  foreach (array_keys(get_plugins()) as $file) {
    if (strpos($file, $slug . '/') === 0) return $file;
  }
  return null;
};
foreach (($d['plugins']['active'] ?? []) as $slug) {
  $file = $plugin_file(sanitize_key($slug));
  if ($file && !is_plugin_active($file)) {
    $act = activate_plugin($file, '', false, true);
    if (!is_wp_error($act)) $applied['activated']++;
  }
}
if (!empty($d['orionSynthexis']['pluginActive'])) {
  $file = $plugin_file('stanpress-ai');
  if ($file && !is_plugin_active($file)) activate_plugin($file, '', false, true);
} elseif (($d['source'] ?? '') !== 'inferred'
  && array_key_exists('pluginActive', $d['orionSynthexis'] ?? [])
  && $d['orionSynthexis']['pluginActive'] === false) {
  // Captured profile says the plugin was deactivated: a stale
  // profile must not leave it running (and exporting) after restore.
  $file = $plugin_file('stanpress-ai');
  if ($file && is_plugin_active($file)) deactivate_plugins($file, true);
}
// Author profiles: create/update WP users (random passwords stored
// nowhere, private emails never restored), assign their imported
// pages, restore the persisted local profile selection. Inferred
// roles are capped in the core class; captured roles preserved.
if (!empty($d['authors']) && is_array($d['authors'])
  && class_exists('StanPress_Authors')) {
  $author_result = StanPress_Authors::restore_profiles(
    $d['authors'], $d['authorSelection'] ?? null,
    (string) ($d['source'] ?? 'captured'));
  $applied['authors'] = $author_result['users'] ?? 0;
  if (empty($d['authorSelection']))
    update_option('stanpress_selected_author_slug', '');
}
update_option('stanpress_settings_profile_applied', [
  'source' => $d['source'] ?? 'captured', 'applied' => $applied,
]);
echo json_encode(['applied' => $applied]);`;
}

export function summarizeProfile(p: SettingsProfile): string {
  const parts = [
    `${p.source} settings profile`,
    `${Object.keys(p.theme.mods).length} theme customizer set(s)`,
    `${Object.keys(p.theme.cssVariables).length} CSS variables`,
    `${Object.keys(p.plugins.options).length} plugin options`,
    `${p.menus.length} menus`,
  ];
  if (p.theme.customCss) parts.push("custom CSS");
  if (Object.keys(p.orionSynthexis.settings).length) parts.push("Orion-Synthexis settings");
  if (p.authors?.length) parts.push(`${p.authors.length} author profile${p.authors.length === 1 ? "" : "s"}`);
  return parts.join(", ");
}

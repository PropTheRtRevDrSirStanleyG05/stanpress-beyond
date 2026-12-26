// Author profile importing: detect people from a static WordPress
// export (author archives, bylines, schema.org Person, wp-json users,
// bios/socials, Gravatar/local/custom pfps), create/update matching
// WordPress users inside local Playground, assign imported pages to
// their author, and preserve the profiles (never passwords, never
// private emails) in .stanpress/settings.json so publish/pull
// round-trips them. Password-less profile switching lives in the
// patched core overlay (wordpress/overlay/.../authors.php) and is
// gated to the local Playground instance only. GPLv2+.

export interface AuthorFileLike { path: string; content: string; base64?: string }

export type AuthorRole =
  | "administrator" | "editor" | "author" | "contributor" | "subscriber";
export type AvatarSource = "gravatar" | "local" | "custom" | "remote";

export interface AuthorAvatar {
  /** Exact URL as found in the export / captured from WP. Published
   *  byte-identical (hotlink preserved); never rewritten or resized. */
  url: string;
  source: AvatarSource;
  /** Repo-relative path when the pfp is a file in the export itself
   *  (local uploaded avatar). The file is never copied or altered on
   *  publish; on import it is written byte-identical into WP uploads
   *  and registered as a media attachment. */
  path?: string;
}

export interface AuthorProfile {
  slug: string;
  displayName: string;
  firstName?: string;
  lastName?: string;
  nickname?: string;
  bio?: string;
  /** Author website (user_url), as published in the export. */
  url?: string;
  /** Social/profile links by network key (twitter, github, ...). */
  socials: Record<string, string>;
  avatar?: AuthorAvatar;
  /** Only ever set when the address is public in the export itself
   *  (author-box mailto / schema.org Person email) or explicitly
   *  flagged public in WordPress. Private WP user emails are never
   *  captured into settings.json. */
  publicEmail?: string;
  /** Inferred roles are capped at author/contributor (conservative);
   *  a role captured from the owner's own WordPress is preserved. */
  role: AuthorRole;
  /** Detection/capture evidence: wp-json, author-archive, byline,
   *  schema-person, feed, captured. Sorted, deduped. */
  sources: string[];
  /** Imported page paths assigned to this author (sorted). Captured
   *  from WP on publish, so reassigning a post in the editor
   *  round-trips through settings.json without rewriting byline HTML. */
  postPaths: string[];
}

export interface AuthorDetection {
  authors: AuthorProfile[];
  /** Page path -> author slug for pages with a confident primary
   *  author (author archive, single-post byline, article schema). */
  authorByPath: Record<string, string>;
}

const ROLES: AuthorRole[] = ["administrator", "editor", "author", "contributor", "subscriber"];

export function slugifyAuthor(name: string): string {
  return name.normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
}

/** Initials fallback avatar label — used only when no pfp exists. */
export function authorInitials(displayName: string): string {
  const parts = displayName.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return (parts[0]![0]! + parts[parts.length - 1]![0]!).toUpperCase();
}

const decodeEntities = (s: string) => s
  .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
  .replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'")
  .replace(/&#8211;/g, "–").replace(/&#8212;/g, "—")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/\s+/g, " ").trim();

const stripTags = (s: string) => decodeEntities(s.replace(/<[^>]+>/g, " "));

function attr(tag: string, name: string): string | undefined {
  const m = tag.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i"));
  const v = m?.[1] ?? m?.[2];
  return v === undefined ? undefined : decodeEntities(v);
}

/** Largest candidate from a srcset (by w/x descriptor), else src. */
function bestImageUrl(tag: string): string | undefined {
  const srcset = attr(tag, "srcset");
  if (srcset) {
    let best: string | undefined; let bestScore = -1;
    for (const part of srcset.split(",")) {
      const [url, desc] = part.trim().split(/\s+/);
      if (!url) continue;
      const score = desc?.endsWith("w") ? parseFloat(desc)
        : desc?.endsWith("x") ? parseFloat(desc) * 100 : 1;
      if (score > bestScore) { bestScore = score; best = url; }
    }
    if (best) return best;
  }
  return attr(tag, "src") ?? attr(tag, "data-src");
}

const SOCIAL_HOSTS: Record<string, string> = {
  "twitter.com": "twitter", "x.com": "twitter", "github.com": "github",
  "facebook.com": "facebook", "instagram.com": "instagram",
  "youtube.com": "youtube", "linkedin.com": "linkedin",
  "mastodon.social": "mastodon", "bsky.app": "bluesky",
  "threads.net": "threads", "tiktok.com": "tiktok", "twitch.tv": "twitch",
};

export function socialKeyForUrl(url: string): string | null {
  try {
    const host = new URL(url).hostname.replace(/^www\./, "").toLowerCase();
    return SOCIAL_HOSTS[host] ?? null;
  } catch { return null; }
}

function classifyAvatar(url: string, filePaths: Set<string>): AuthorAvatar {
  let pathPart = url;
  try { pathPart = new URL(url, "https://example.invalid").pathname; } catch { /* keep */ }
  const clean = decodeURIComponent(pathPart).replace(/^\//, "");
  // Local uploaded pfp: the file itself is in the pulled export
  // (match by path suffix so public/ prefixes still resolve).
  for (const p of filePaths) {
    if (p === clean || p.endsWith(`/${clean}`)) {
      if (/\.(png|jpe?g|gif|webp|avif|svg)$/i.test(p))
        return { url, source: "local", path: p };
    }
  }
  if (/(^|\.)gravatar\.com$/i.test(safeHost(url))) return { url, source: "gravatar" };
  if (/\/wp-content\/uploads\//.test(pathPart)) return { url, source: "local" };
  return { url, source: /^https?:\/\//i.test(url) ? "remote" : "custom" };
}

function safeHost(url: string): string {
  try { return new URL(url).hostname; } catch { return ""; }
}

interface MutableAuthor extends AuthorProfile { _priority: Record<string, number> }

const SOURCE_PRIORITY: Record<string, number> = {
  captured: 50, "wp-json": 40, "author-archive": 30,
  "schema-person": 20, byline: 10, feed: 5,
};

class AuthorAccumulator {
  bySlug = new Map<string, MutableAuthor>();
  private filePaths: Set<string>;
  constructor(filePaths: Set<string>) { this.filePaths = filePaths; }

  get(slug: string, source: string): MutableAuthor {
    const clean = slugifyAuthor(slug) || slug.toLowerCase();
    let a = this.bySlug.get(clean);
    if (!a) {
      a = {
        slug: clean, displayName: clean, socials: {}, role: "contributor",
        sources: [], postPaths: [], _priority: {},
      };
      this.bySlug.set(clean, a);
    }
    if (!a.sources.includes(source)) a.sources.push(source);
    return a;
  }

  /** Set a scalar field only from an equal-or-stronger source, so a
   *  byline never overwrites wp-json/archive evidence. */
  set(a: MutableAuthor, field: "displayName" | "bio" | "url" | "publicEmail"
    | "firstName" | "lastName" | "nickname",
    value: string | undefined, source: string) {
    if (!value?.trim()) return;
    const prio = SOURCE_PRIORITY[source] ?? 0;
    if ((a._priority[field] ?? -1) <= prio) {
      a[field] = value.trim();
      a._priority[field] = prio;
    }
  }

  setAvatar(a: MutableAuthor, url: string | undefined, source: string) {
    if (!url?.trim() || /^data:/i.test(url)) return;
    const prio = SOURCE_PRIORITY[source] ?? 0;
    if ((a._priority.avatar ?? -1) <= prio) {
      a.avatar = classifyAvatar(url.trim(), this.filePaths);
      a._priority.avatar = prio;
    }
  }

  addSocial(a: MutableAuthor, url: string | undefined) {
    if (!url || !/^https?:\/\//i.test(url)) return;
    const key = socialKeyForUrl(url);
    if (key && !a.socials[key]) a.socials[key] = url;
  }

  addPostPath(a: MutableAuthor, path: string) {
    if (!a.postPaths.includes(path)) a.postPaths.push(path);
  }
}

function authorSlugFromUrl(url: string): string | null {
  const m = url.match(/\/author\/([a-z0-9][a-z0-9_-]*)\/?(?:[?#]|$)/i);
  return m ? m[1]!.toLowerCase() : null;
}

/** Walk a JSON-LD value collecting Person / Article-author nodes. */
function walkJsonLd(node: unknown, visit: (obj: Record<string, unknown>) => void) {
  if (Array.isArray(node)) { node.forEach((n) => walkJsonLd(n, visit)); return; }
  if (!node || typeof node !== "object") return;
  const obj = node as Record<string, unknown>;
  visit(obj);
  for (const v of Object.values(obj)) walkJsonLd(v, visit);
}

const asString = (v: unknown): string | undefined =>
  typeof v === "string" && v.trim() ? decodeEntities(v) : undefined;

function imageUrlOf(v: unknown): string | undefined {
  if (typeof v === "string") return decodeEntities(v);
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return asString(o.url) ?? asString(o.contentUrl) ?? asString(o["@id"]);
  }
  return undefined;
}

/**
 * Detect every author profile a static export proves, generically.
 * Evidence: wp-json users endpoints, /author/<slug>/ archives,
 * bylines (rel=author / itemprop Person / meta author), schema.org
 * Person + Article author JSON-LD, author RSS feeds, avatar images.
 * Listing pages (home/category) never assign their pages to a byline
 * author — only author archives and single/article pages do.
 */
export function detectAuthors(files: AuthorFileLike[]): AuthorDetection {
  const filePaths = new Set(files.map((f) => f.path));
  const acc = new AuthorAccumulator(filePaths);
  const authorByPath: Record<string, string> = {};
  const htmlFiles = files.filter((f) => !f.base64 && /\.html?$/i.test(f.path)
    && !/(^|\/)wp-(admin|includes|content)\//.test(f.path));

  // 1) wp-json users (strongest structured evidence).
  for (const f of files) {
    if (f.base64 || !/(^|\/)wp-json\/wp\/v2\/users(\/\d+)?(\/index\.html?|\.json)?$/.test(f.path))
      continue;
    let data: unknown;
    try { data = JSON.parse(f.content); } catch { continue; }
    const users = Array.isArray(data) ? data : [data];
    for (const u of users) {
      if (!u || typeof u !== "object") continue;
      const o = u as Record<string, unknown>;
      const slug = asString(o.slug) ?? authorSlugFromUrl(asString(o.link) ?? "");
      if (!slug) continue;
      const a = acc.get(slug, "wp-json");
      acc.set(a, "displayName", asString(o.name), "wp-json");
      acc.set(a, "bio", asString(o.description), "wp-json");
      acc.set(a, "url", asString(o.url), "wp-json");
      const avatars = o.avatar_urls as Record<string, unknown> | undefined;
      if (avatars && typeof avatars === "object") {
        const sizes = Object.keys(avatars).sort((x, y) => Number(y) - Number(x));
        acc.setAvatar(a, asString(avatars[sizes[0]!]), "wp-json");
      }
      // Some avatar plugins expose a local/custom pfp in meta.
      const meta = o.meta as Record<string, unknown> | undefined;
      const metaAvatar = meta && (imageUrlOf(meta.avatar) ?? imageUrlOf(meta.simple_local_avatar)
        ?? imageUrlOf(meta.custom_avatar));
      if (metaAvatar) acc.setAvatar(a, metaAvatar, "wp-json");
    }
  }

  for (const f of htmlFiles) {
    const html = f.content;
    const archiveSlug = f.path.match(/(^|\/)author\/([a-z0-9][a-z0-9_-]*)\/index\.html?$/i)?.[2]
      ?.toLowerCase();
    const bodyClass = html.match(/<body\b[^>]*class=["']([^"']*)["']/i)?.[1] ?? "";
    const isSingle = /\bsingle(-post)?\b/.test(bodyClass)
      || /property=["']og:type["'][^>]*content=["']article["']/i.test(html)
      || /content=["']article["'][^>]*property=["']og:type["']/i.test(html);

    // 2) Schema.org JSON-LD: Person profiles + Article authors.
    let articleAuthorSlug: string | null = null;
    for (const m of html.matchAll(
      /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
      let data: unknown;
      try { data = JSON.parse(decodeEntities(m[1]!)); } catch { continue; }
      walkJsonLd(data, (obj) => {
        const type = obj["@type"];
        const types = Array.isArray(type) ? type : [type];
        if (types.includes("Person")) {
          const slug = authorSlugFromUrl(asString(obj["@id"]) ?? "")
            ?? authorSlugFromUrl(asString(obj.url) ?? "")
            ?? archiveSlug
            ?? (asString(obj.name) ? slugifyAuthor(asString(obj.name)!) : null);
          if (!slug) return;
          const a = acc.get(slug, "schema-person");
          acc.set(a, "displayName", asString(obj.name), "schema-person");
          acc.set(a, "bio", asString(obj.description), "schema-person");
          acc.setAvatar(a, imageUrlOf(obj.image), "schema-person");
          // Person email in public schema is public by definition;
          // Organization email is a different node and never lands here.
          const email = asString(obj.email);
          if (email && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
            acc.set(a, "publicEmail", email, "schema-person");
          const sameAs = obj.sameAs;
          for (const link of Array.isArray(sameAs) ? sameAs : [sameAs]) {
            const url = asString(link);
            if (!url) continue;
            if (socialKeyForUrl(url)) acc.addSocial(a, url);
            else if (!authorSlugFromUrl(url)) acc.set(a, "url", url, "schema-person");
          }
          const personUrl = asString(obj.url);
          if (personUrl && !authorSlugFromUrl(personUrl)
            && /^https?:\/\//i.test(personUrl)) {
            if (socialKeyForUrl(personUrl)) acc.addSocial(a, personUrl);
            else acc.set(a, "url", personUrl, "schema-person");
          }
        }
        if (types.some((t) => typeof t === "string"
          && /^(Article|BlogPosting|NewsArticle|TechArticle)$/.test(t))) {
          const author = obj.author;
          for (const entry of Array.isArray(author) ? author : [author]) {
            if (!entry || typeof entry !== "object") continue;
            const e = entry as Record<string, unknown>;
            const slug = authorSlugFromUrl(asString(e["@id"]) ?? "")
              ?? authorSlugFromUrl(asString(e.url) ?? "")
              ?? (asString(e.name) ? slugifyAuthor(asString(e.name)!) : null);
            if (slug && !articleAuthorSlug) articleAuthorSlug = slug;
          }
        }
      });
    }

    // 3) Author archive page: name, pfp, bio, website/socials.
    if (archiveSlug) {
      const a = acc.get(archiveSlug, "author-archive");
      const h1 = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1];
      if (h1) acc.set(a, "displayName", stripTags(h1), "author-archive");
      const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
      if (title && a.displayName === a.slug)
        acc.set(a, "displayName", stripTags(title).split(/\s+[|–—-]\s+/)[0], "author-archive");
      // Avatar image: class avatar, or the img inside the author
      // header/box (Blocksy ct-author-name, generic author-box...).
      const headerZone = html.match(
        /<(?:header|div|section)\b[^>]*class=["'][^"']*(?:author-box|ct-author|author-header|author-profile|author-card)[^"']*["'][\s\S]{0,4000}/i)?.[0]
        ?? html.slice(0, 200_000);
      for (const img of headerZone.matchAll(/<img\b[^>]*>/gi)) {
        const cls = attr(img[0], "class") ?? "";
        const url = bestImageUrl(img[0]);
        if (!url) continue;
        if (/\bavatar\b/.test(cls) || /gravatar\.com/.test(url)
          || /\/uploads\/.*(?:avatar|profile|pfp)/i.test(url)) {
          acc.setAvatar(a, url, "author-archive");
          break;
        }
      }
      const bio = html.match(
        /<(?:div|p|section)\b[^>]*class=["'][^"']*(?:author-description|author-bio|ct-author-bio|author-box-description|profile-bio)[^"']*["'][^>]*>([\s\S]*?)<\/(?:div|p|section)>/i)?.[1];
      if (bio) acc.set(a, "bio", stripTags(bio), "author-archive");
      // Socials/website/mailto inside the author box zone only —
      // footer/org links must not be attributed to the person.
      const boxZone = html.match(
        /<(?:div|section|header)\b[^>]*class=["'][^"']*(?:author-box|author-socials|ct-author|author-links|author-profile)[^"']*["'][\s\S]{0,6000}/i)?.[0] ?? "";
      for (const link of boxZone.matchAll(/<a\b[^>]*>/gi)) {
        const href = attr(link[0], "href");
        if (!href) continue;
        if (href.startsWith("mailto:")) {
          const email = href.slice(7).split("?")[0]!;
          if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
            acc.set(a, "publicEmail", email, "author-archive");
        } else if (socialKeyForUrl(href)) acc.addSocial(a, href);
        else if (/^https?:\/\//i.test(href) && !authorSlugFromUrl(href)
          && /website|url|link/i.test(attr(link[0], "aria-label") ?? attr(link[0], "class") ?? ""))
          acc.set(a, "url", href, "author-archive");
      }
      authorByPath[f.path] = archiveSlug;
      acc.addPostPath(a, f.path);
    }

    // 4) Bylines: rel=author links to /author/<slug>/.
    const bylineSlugs = new Map<string, string>();
    for (const m of html.matchAll(/<a\b[^>]*href=(?:"([^"]*)"|'([^']*)')[^>]*>([\s\S]*?)<\/a>/gi)) {
      const href = m[1] ?? m[2] ?? "";
      const slug = authorSlugFromUrl(href);
      if (!slug) continue;
      const tag = m[0].slice(0, m[0].indexOf(">") + 1);
      const isByline = /rel=["'][^"']*\bauthor\b/.test(tag)
        || /itemprop=["']url["']/.test(tag)
        || /class=["'][^"']*(?:author|byline)/.test(tag)
        || /^Posts by /i.test(attr(tag, "title") ?? "");
      if (!isByline) continue;
      const name = stripTags(m[3]!)
        || (attr(tag, "title") ?? "").replace(/^Posts by\s+/i, "");
      if (!bylineSlugs.has(slug)) bylineSlugs.set(slug, name);
    }
    for (const [slug, name] of bylineSlugs) {
      const a = acc.get(slug, "byline");
      if (name) acc.set(a, "displayName", name, "byline");
    }
    // Avatar images next to a byline (alt = author name / slug).
    if (bylineSlugs.size === 1) {
      const [slug] = [...bylineSlugs.keys()];
      const a = acc.get(slug!, "byline");
      for (const img of html.matchAll(/<img\b[^>]*>/gi)) {
        const cls = attr(img[0], "class") ?? "";
        if (!/\bavatar\b/.test(cls)) continue;
        const url = bestImageUrl(img[0]);
        if (url) { acc.setAvatar(a, url, "byline"); break; }
      }
    }
    // meta author (name only): only when no slug evidence on the page.
    const metaAuthor = html.match(
      /<meta\b[^>]*name=["']author["'][^>]*>/i)?.[0];
    const metaName = metaAuthor ? attr(metaAuthor, "content") : undefined;
    let metaSlug: string | null = null;
    if (metaName && !bylineSlugs.size && !articleAuthorSlug && !archiveSlug) {
      metaSlug = slugifyAuthor(metaName);
      if (metaSlug) {
        const a = acc.get(metaSlug, "byline");
        acc.set(a, "displayName", metaName, "byline");
      }
    }

    // Page assignment: confident primary author only. Listing
    // pages (home/category/tag archives) are never assigned to a
    // byline author, even when every listed post shares one.
    const isListing = /\b(archive|home|blog|search|error404)\b/.test(bodyClass);
    if (!archiveSlug && !isListing) {
      const primary = articleAuthorSlug
        ?? (isSingle && bylineSlugs.size === 1 ? [...bylineSlugs.keys()][0]! : null)
        ?? (isSingle ? metaSlug : null);
      if (primary) {
        authorByPath[f.path] = primary;
        acc.addPostPath(acc.get(primary, "byline"), f.path);
      }
    }
  }

  // 5) Author RSS feeds: dc:creator names.
  for (const f of files) {
    const slug = f.path.match(/(^|\/)author\/([a-z0-9][a-z0-9_-]*)\/feed\//i)?.[2]?.toLowerCase();
    if (!slug || f.base64) continue;
    const creator = f.content.match(/<dc:creator>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/dc:creator>/i)?.[1];
    const a = acc.get(slug, "feed");
    if (creator) acc.set(a, "displayName", stripTags(creator), "feed");
  }

  // Dedupe name-only profiles into a slug profile with the same
  // normalized display name (meta-author "Jane Doe" vs jane-doe).
  const authors = [...acc.bySlug.values()];
  const byNormName = new Map<string, MutableAuthor>();
  for (const a of authors) {
    const key = slugifyAuthor(a.displayName);
    if (key && key !== a.slug && !byNormName.has(key)) byNormName.set(key, a);
  }
  const merged = new Map<string, MutableAuthor>();
  for (const a of authors) {
    const target = a.sources.every((s) => s === "byline" || s === "feed")
      ? byNormName.get(a.slug) : undefined;
    if (target && target !== a) {
      for (const p of a.postPaths) acc.addPostPath(target, p);
      for (const s of a.sources) if (!target.sources.includes(s)) target.sources.push(s);
      for (const [path, slug] of Object.entries(authorByPath))
        if (slug === a.slug) authorByPath[path] = target.slug;
      continue;
    }
    merged.set(a.slug, a);
  }

  const out: AuthorProfile[] = [...merged.values()]
    .sort((x, y) => x.slug.localeCompare(y.slug))
    .map((a) => {
      const { _priority, ...profile } = a;
      void _priority;
      profile.sources = [...profile.sources].sort();
      profile.postPaths = [...profile.postPaths].sort();
      // Conservative role inference: authored content -> author,
      // archive/profile only -> contributor. Never editor/admin
      // from export evidence alone.
      const authored = profile.postPaths.some(
        (p) => !/(^|\/)author\/[^/]+\/index\.html?$/i.test(p));
      profile.role = authored ? "author" : "contributor";
      const parts = profile.displayName.trim().split(/\s+/);
      if (parts.length > 1 && !profile.firstName) {
        profile.firstName = parts[0];
        profile.lastName = parts.slice(1).join(" ");
      }
      return sanitizeAuthorProfile(profile)!;
    })
    .filter(Boolean);
  return { authors: out, authorByPath };
}

/** Validate/scrub one profile for settings.json storage: no
 *  passwords or private emails can ride along, URLs are http(s) or
 *  site-relative, role is allowlisted. Returns null if unusable. */
export function sanitizeAuthorProfile(input: unknown): AuthorProfile | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const o = input as Record<string, unknown>;
  const slug = slugifyAuthor(typeof o.slug === "string" ? o.slug : "");
  if (!slug) return null;
  const str = (v: unknown, cap: number) =>
    typeof v === "string" && v.trim() ? v.trim().slice(0, cap) : undefined;
  const url = (v: unknown) => {
    const s = str(v, 2048);
    if (!s) return undefined;
    if (/^(https?:\/\/|\/)/i.test(s) && !/[\s"'<>]/.test(s))
      return s.replace(/^([a-z][a-z0-9+.-]*:\/\/)[^/@\s]+@/i, "$1");
    return undefined;
  };
  const socials: Record<string, string> = {};
  if (o.socials && typeof o.socials === "object" && !Array.isArray(o.socials)) {
    for (const [k, v] of Object.entries(o.socials as Record<string, unknown>)) {
      const clean = url(v);
      if (clean && /^[a-z][a-z0-9_-]{0,30}$/i.test(k)) socials[k.toLowerCase()] = clean;
    }
  }
  let avatar: AuthorAvatar | undefined;
  if (o.avatar && typeof o.avatar === "object" && !Array.isArray(o.avatar)) {
    const av = o.avatar as Record<string, unknown>;
    const avatarUrl = url(av.url);
    if (avatarUrl) {
      const source = (["gravatar", "local", "custom", "remote"] as const)
        .includes(av.source as AvatarSource) ? av.source as AvatarSource : "remote";
      const path = str(av.path, 1024);
      avatar = { url: avatarUrl, source,
        ...(path && !path.includes("..") && !path.startsWith("/") ? { path } : {}) };
    }
  }
  const publicEmail = str(o.publicEmail, 254);
  const role = ROLES.includes(o.role as AuthorRole) ? o.role as AuthorRole : "contributor";
  const list = (v: unknown, cap: number) => Array.isArray(v)
    ? [...new Set(v.filter((x): x is string =>
        typeof x === "string" && x.length <= cap && !x.includes("..")))].sort()
    : [];
  return {
    slug,
    displayName: str(o.displayName, 200) ?? slug,
    ...(str(o.firstName, 100) ? { firstName: str(o.firstName, 100) } : {}),
    ...(str(o.lastName, 100) ? { lastName: str(o.lastName, 100) } : {}),
    ...(str(o.nickname, 100) ? { nickname: str(o.nickname, 100) } : {}),
    ...(str(o.bio, 2000) ? { bio: str(o.bio, 2000) } : {}),
    ...(url(o.url) ? { url: url(o.url) } : {}),
    socials,
    ...(avatar ? { avatar } : {}),
    ...(publicEmail && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(publicEmail)
      ? { publicEmail } : {}),
    role,
    sources: list(o.sources, 40),
    postPaths: list(o.postPaths, 1024),
  };
}

export function sanitizeAuthors(input: unknown): AuthorProfile[] {
  if (!Array.isArray(input)) return [];
  const bySlug = new Map<string, AuthorProfile>();
  for (const entry of input) {
    const clean = sanitizeAuthorProfile(entry);
    if (clean && !bySlug.has(clean.slug)) bySlug.set(clean.slug, clean);
  }
  return [...bySlug.values()].sort((a, b) => a.slug.localeCompare(b.slug));
}

/** Captured (WP) profiles win field-by-field; inferred export
 *  evidence fills gaps. Idempotent: merging a captured profile that
 *  came from restoring the inferred one reproduces it exactly, so an
 *  unedited publish produces no settings.json diff. */
export function mergeAuthors(
  inferred: AuthorProfile[], captured: AuthorProfile[],
): AuthorProfile[] {
  const bySlug = new Map<string, AuthorProfile>();
  for (const a of inferred) bySlug.set(a.slug, a);
  for (const c of captured) {
    const base = bySlug.get(c.slug);
    if (!base) { bySlug.set(c.slug, c); continue; }
    bySlug.set(c.slug, sanitizeAuthorProfile({
      ...base, ...c,
      bio: c.bio ?? base.bio,
      url: c.url ?? base.url,
      avatar: c.avatar ?? base.avatar,
      publicEmail: c.publicEmail ?? base.publicEmail,
      firstName: c.firstName ?? base.firstName,
      lastName: c.lastName ?? base.lastName,
      nickname: c.nickname ?? base.nickname,
      socials: { ...base.socials, ...c.socials },
      sources: [...new Set([...base.sources, ...c.sources])],
      // Captured assignment is authoritative when WP knows any;
      // otherwise keep the export-inferred assignment.
      postPaths: c.postPaths.length ? c.postPaths : base.postPaths,
    })!);
  }
  return [...bySlug.values()].sort((a, b) => a.slug.localeCompare(b.slug));
}

const b64 = (s: string) => {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin);
};

/** PHP: create/update WP users from profiles + assign their pages.
 *  Delegates to the patched-core StanPress_Authors class (single
 *  implementation shared with settings restore). Local Playground
 *  only — the class refuses to switch users without the host's
 *  STANPRESS_AUTO_ADMIN constant, and passwords are random and
 *  never stored anywhere. */
export function buildRestoreAuthorsPhp(
  authors: AuthorProfile[],
  opts: { selection?: string; source?: string } = {},
): string {
  const payload = b64(JSON.stringify({
    authors: sanitizeAuthors(authors),
    selection: opts.selection ?? null,
    source: opts.source ?? "inferred",
  }));
  return `<?php require '/wordpress/wp-load.php';
$d = json_decode(base64_decode('${payload}'), true);
if (!is_array($d)) { echo json_encode(['error' => 'bad author payload']); return; }
if (!class_exists('StanPress_Authors')) {
  echo json_encode(['error' => 'StanPress_Authors core class missing (stock WordPress?)']);
  return;
}
echo json_encode(StanPress_Authors::restore_profiles(
  $d['authors'] ?? [], $d['selection'] ?? null, (string) ($d['source'] ?? 'inferred')));`;
}

export function summarizeAuthors(authors: AuthorProfile[]): string {
  if (!authors.length) return "no author profiles detected in the export";
  const withPfp = authors.filter((a) => a.avatar).length;
  return `${authors.length} author profile${authors.length === 1 ? "" : "s"} `
    + `(${authors.map((a) => a.displayName).join(", ")}; `
    + `${withPfp} with profile picture${withPfp === 1 ? "" : "s"})`;
}

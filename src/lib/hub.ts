/**
 * WordPress.org hub themes/plugins support.
 *
 * StanPress Beyond's own features are native WordPress core integration
 * (patchset), NOT a plugin — but the local WordPress instance is real
 * WordPress, so themes and plugins from the WordPress.org directory
 * install and run normally, exactly as in any WordPress install.
 * Installs land in the local Playground instance only (purely a
 * static-website workflow), and static export preserves
 * wp-content/themes|plugins asset paths.
 *
 * Install route: Playground blueprint steps `installPlugin` /
 * `installTheme` with a wordpress.org download URL (Playground fetches
 * the zip). Fallback when PHP-WASM networking is unavailable: the host
 * (Tauri) downloads the zip and the same blueprint step consumes the
 * local file via the Playground filesystem — see docs/hub.md.
 */
import type { FetchFn } from "./types";

export interface HubItem {
  slug: string;
  name: string;
  version: string;
  author: string;
  rating: number;
  activeInstalls: number;
  downloadLink: string;
  homepage?: string;
  description: string;
}

const SLUG_RE = /^[a-z0-9][a-z0-9-]*$/;

export function assertHubSlug(slug: string): string {
  const s = slug.trim().toLowerCase();
  if (!SLUG_RE.test(s)) throw new Error(`Invalid WordPress.org slug: ${slug}`);
  return s;
}

/** Canonical wordpress.org download URL for a hub plugin/theme zip. */
export function hubDownloadUrl(kind: "plugin" | "theme", slug: string, version?: string): string {
  const s = assertHubSlug(slug);
  return version
    ? `https://downloads.wordpress.org/${kind}/${s}.${version}.zip`
    : `https://downloads.wordpress.org/${kind}/${s}.zip`;
}

function stripHtml(html: string): string {
  return html.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
}

function toHubItem(raw: Record<string, unknown>, kind: "plugin" | "theme"): HubItem {
  const slug = String(raw.slug ?? "");
  const version = String(raw.version ?? "");
  return {
    slug,
    name: stripHtml(String(raw.name ?? slug)),
    version,
    author: stripHtml(String(raw.author ?? "")),
    rating: Number(raw.rating ?? 0),
    activeInstalls: Number(raw.active_installs ?? 0),
    downloadLink: String(raw.download_link ?? hubDownloadUrl(kind, slug, version || undefined)),
    homepage: raw.homepage ? String(raw.homepage) : undefined,
    description: stripHtml(String(raw.short_description ?? "")),
  };
}

async function hubQuery(
  fetchFn: FetchFn,
  kind: "plugin" | "theme",
  action: string,
  params: Record<string, string>,
): Promise<unknown> {
  const base = kind === "plugin"
    ? "https://api.wordpress.org/plugins/info/1.2/"
    : "https://api.wordpress.org/themes/info/1.2/";
  const qs = new URLSearchParams({ action, ...params });
  const res = await fetchFn(`${base}?${qs.toString()}`, {
    headers: { Accept: "application/json" },
  });
  if (!res.ok) throw new Error(`WordPress.org ${kind} API ${res.status}`);
  return res.json();
}

export async function searchHubPlugins(fetchFn: FetchFn, query: string, perPage = 20): Promise<HubItem[]> {
  const data = (await hubQuery(fetchFn, "plugin", "query_plugins", {
    "request[search]": query,
    "request[per_page]": String(perPage),
  })) as { plugins?: Record<string, unknown>[] };
  return (data.plugins ?? []).map((p) => toHubItem(p, "plugin"));
}

export async function searchHubThemes(fetchFn: FetchFn, query: string, perPage = 20): Promise<HubItem[]> {
  const data = (await hubQuery(fetchFn, "theme", "query_themes", {
    "request[search]": query,
    "request[per_page]": String(perPage),
  })) as { themes?: Record<string, unknown>[] };
  return (data.themes ?? []).map((t) => toHubItem(t, "theme"));
}

export async function hubPluginInfo(fetchFn: FetchFn, slug: string): Promise<HubItem> {
  const data = (await hubQuery(fetchFn, "plugin", "plugin_information", {
    slug: assertHubSlug(slug),
  })) as Record<string, unknown>;
  return toHubItem(data, "plugin");
}

export async function hubThemeInfo(fetchFn: FetchFn, slug: string): Promise<HubItem> {
  const data = (await hubQuery(fetchFn, "theme", "theme_information", {
    slug: assertHubSlug(slug),
  })) as Record<string, unknown>;
  return toHubItem(data, "theme");
}

/**
 * Playground blueprint step that installs a hub plugin/theme into the
 * local instance. `activate` defaults true for plugins; themes switch
 * only when activate is true (installTheme activates by default in
 * Playground, so pass activate:false to merely install).
 */
export function hubInstallBlueprintStep(
  kind: "plugin" | "theme",
  item: Pick<HubItem, "slug" | "downloadLink">,
  opts: { activate?: boolean } = {},
): Record<string, unknown> {
  assertHubSlug(item.slug);
  if (!item.downloadLink.startsWith("https://downloads.wordpress.org/")) {
    throw new Error("Hub install URL must be a downloads.wordpress.org zip");
  }
  return kind === "plugin"
    ? {
        step: "installPlugin",
        pluginData: { resource: "url", url: item.downloadLink },
        options: { activate: opts.activate ?? true },
      }
    : {
        step: "installTheme",
        themeData: { resource: "url", url: item.downloadLink },
        options: { activate: opts.activate ?? false },
      };
}

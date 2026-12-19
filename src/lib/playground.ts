// WordPress Playground boot-config builder. GPLv2+.
//
// Framework-agnostic and dependency-free: this module only BUILDS the
// blueprint/options objects. The app dynamically imports
// @wp-playground/client (see loadPlaygroundClient) so unit tests and the
// settings UI never need the package or a WASM runtime. The structural
// types below mirror the subset of the Playground API we use; keep them in
// sync with the installed @wp-playground/client version (see DEPS.md).

export interface BlueprintStep {
  step: string;
  [key: string]: unknown;
}
export interface PlaygroundBlueprint {
  landingPage?: string;
  preferredVersions?: { php?: string; wp?: string };
  phpExtensionBundles?: string[];
  features?: { networking?: boolean };
  steps: BlueprintStep[];
}

export interface PlaygroundBootOptions {
  /** URL of the patched StanPress Beyond WordPress core zip (native core
   *  patchset, NOT a plugin), unzipped over /wordpress. NOTE: research
   *  (docs/research-notes.md) found Playground's supported patched-core
   *  route is a self-hosted bundle (wp.zip via wordpress-builds) served
   *  from our own remoteUrl — prefer that; this zip step is the fallback. */
  patchedCoreZipUrl?: string;
  /** Site title shown in WP admin. */
  siteTitle?: string;
  /** Admin username for auto-login. */
  adminUser?: string;
  /** Persist the Playground filesystem (OPFS/IndexedDB) between launches. */
  persist?: boolean;
  /** PHP / WP versions; "latest" tracks Playground's newest stable. */
  phpVersion?: string;
  wpVersion?: string;
  /** Landing page after boot; default the block editor for a new page. */
  landingPage?: string;
  /** Extra blueprint steps appended after ours (theme install, imports). */
  extraSteps?: BlueprintStep[];
}

export const PERMALINK_STRUCTURE = "/%postname%/";

/**
 * Blueprint: SQLite database, auto admin login, pretty permalinks
 * /%postname%/, patched-core zip mount, optional persistence handled by the
 * client options (see buildClientOptions).
 */
export function buildBlueprint(opts: PlaygroundBootOptions = {}): PlaygroundBlueprint {
  const steps: BlueprintStep[] = [];
  if (opts.patchedCoreZipUrl) {
    // Mount the patched core over /wordpress BEFORE install steps run so
    // the installer itself executes patched code.
    steps.push({
      step: "unzip",
      zipFile: { resource: "url", url: opts.patchedCoreZipUrl },
      extractToPath: "/wordpress",
    });
  }
  steps.push(
    { step: "installSqliteIntegration" },
    {
      step: "installWordPress",
      options: { adminUsername: opts.adminUser ?? "admin" },
    },
    // Auto-login as admin (Playground sets the auth cookies for us).
    { step: "login", username: opts.adminUser ?? "admin" },
    { step: "setSiteOptions", options: { blogname: opts.siteTitle ?? "StanPress Beyond" } },
    // Pretty permalinks so page slugs match static-site paths.
    {
      step: "runPHP",
      code: `<?php require '/wordpress/wp-load.php'; ` +
        `update_option('permalink_structure', '${PERMALINK_STRUCTURE}'); ` +
        `flush_rewrite_rules(true);`,
    },
    ...(opts.extraSteps ?? []),
  );
  return {
    landingPage: opts.landingPage ?? "/wp-admin/post-new.php?post_type=page",
    preferredVersions: {
      php: opts.phpVersion ?? "latest",
      wp: opts.wpVersion ?? "latest",
    },
    // SQLite integration ships as a PHP extension bundle in Playground.
    phpExtensionBundles: ["kitchen-sink"],
    features: { networking: true },
    steps,
  };
}

export interface PlaygroundClientOptions {
  iframe: unknown; // HTMLIFrameElement in the app; unknown keeps lib DOM-free-ish
  remoteUrl?: string;
  blueprint: PlaygroundBlueprint;
  /** OPFS-backed persistence across launches when true. */
  storage?: "opfs" | "none";
}

export function buildClientOptions(
  iframe: unknown, opts: PlaygroundBootOptions & { remoteUrl?: string } = {},
): PlaygroundClientOptions {
  return {
    iframe,
    remoteUrl: opts.remoteUrl ?? "https://playground.wordpress.net/remote.html",
    blueprint: buildBlueprint(opts),
    storage: opts.persist === false ? "none" : "opfs",
  };
}

/** Minimal structural type of the @wp-playground/client entry point. */
export interface PlaygroundClientModule {
  startPlaygroundWeb(options: PlaygroundClientOptions): Promise<unknown>;
}

/**
 * Dynamic, guarded import of @wp-playground/client. The indirect specifier
 * keeps TypeScript/tests from requiring the package; the app bundler
 * resolves it at build time.
 */
export async function loadPlaygroundClient(): Promise<PlaygroundClientModule> {
  const specifier = "@wp-playground/client";
  try {
    return (await import(/* @vite-ignore */ specifier)) as PlaygroundClientModule;
  } catch (e) {
    throw new Error(
      `@wp-playground/client is not available in this build: ${e instanceof Error ? e.message : String(e)}`);
  }
}

export async function bootPlayground(
  iframe: unknown, opts: PlaygroundBootOptions & { remoteUrl?: string } = {},
): Promise<unknown> {
  const client = await loadPlaygroundClient();
  return client.startPlaygroundWeb(buildClientOptions(iframe, opts));
}

// WordPress Playground boot-config builder. GPLv2+.
//
// Framework-agnostic and dependency-free: this module only BUILDS the
// blueprint/options objects. The app dynamically imports
// @wp-playground/client (see loadPlaygroundClient) so unit tests and the
// settings UI never need the package or a WASM runtime. The structural
// types below mirror the subset of the Playground API we use; keep them in
// sync with the installed @wp-playground/client version (see DEPS.md).
//
// Verified live 2026-12-18 (round 2 QA, scripts/qa-boot.mjs): the patched
// core boots in Playground's Node runtime (@wp-playground/cli 3.1.71,
// PHP 8.5) mounted at /wordpress with
// wordpressInstallMode=install-from-existing-files-if-needed; Gutenberg,
// the StanPress sidebar, stanpress/v1 REST and the wp-admin StanPress
// screen all render, and a real wordpress.org hub plugin installs and
// activates via the installPlugin blueprint step. See
// docs/research-notes.md "Round 2 addendum" and qa/evidence/.

export interface BlueprintStep {
  step: string;
  [key: string]: unknown;
}
export interface PlaygroundBlueprint {
  landingPage?: string;
  preferredVersions?: { php?: string; wp?: string | false };
  features?: { networking?: boolean };
  steps: BlueprintStep[];
}

export interface PlaygroundBootOptions {
  /** URL of the patched StanPress Beyond WordPress core zip (native core
   *  patchset, NOT a plugin), unzipped over /wordpress. NOTE: research
   *  (docs/research-notes.md) found Playground's supported patched-core
   *  route is a self-hosted bundle (wp.zip via wordpress-builds) served
   *  from our own remoteUrl — prefer that; this zip step is the fallback.
   *  Blueprint steps run after the runtime installs stock WordPress, so
   *  the unzip overlays patched files onto the installed tree (same WP
   *  version — keep wpVersion pinned to the patchset's version). */
  patchedCoreZipUrl?: string;
  /** Site title shown in WP admin. */
  siteTitle?: string;
  /** Admin username for auto-login. */
  adminUser?: string;
  /** Persist the Playground filesystem (OPFS) between launches. */
  persist?: boolean;
  /** PHP / WP versions. Defaults pin the proven combination (PHP 8.5,
   *  WP 7.2 = the patchset's upstream); "latest" would let stock core
   *  drift ahead of the patched tree. */
  phpVersion?: string;
  wpVersion?: string;
  /** Landing page after boot; default the block editor for a new page. */
  landingPage?: string;
  /** Extra blueprint steps appended after ours (theme install, imports). */
  extraSteps?: BlueprintStep[];
}

export const PERMALINK_STRUCTURE = "/%postname%/";
/** Fixed Playground scope: the site URL is <remote-origin>/scope:stanpress-beyond/
 *  and OPFS persistence is keyed by origin+scope, so both must stay stable
 *  across launches (see the deterministic loopback port in src-tauri). */
export const PLAYGROUND_SCOPE = "stanpress-beyond";
export const PINNED_PHP_VERSION = "8.5";
export const PINNED_WP_VERSION = "7.2";

/**
 * Blueprint: define STANPRESS_AUTO_ADMIN (local single-user instance —
 * see wordpress/README.md security model), optional patched-core zip
 * overlay, auto admin login, site title, pretty permalinks /%postname%/.
 *
 * WordPress installation and the SQLite integration are handled by the
 * Playground runtime itself (wordpressInstallMode), NOT blueprint steps:
 * there are no installWordPress/installSqliteIntegration steps in
 * @wp-playground/blueprints 3.1.71 (verified against its schema).
 */
export function buildBlueprint(opts: PlaygroundBootOptions = {}): PlaygroundBlueprint {
  const steps: BlueprintStep[] = [
    {
      step: "defineWpConfigConsts",
      consts: { STANPRESS_AUTO_ADMIN: true },
    },
  ];
  if (opts.patchedCoreZipUrl) {
    steps.push({
      step: "unzip",
      zipFile: { resource: "url", url: opts.patchedCoreZipUrl },
      extractToPath: "/wordpress",
    });
  }
  steps.push(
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
      php: opts.phpVersion ?? PINNED_PHP_VERSION,
      wp: opts.wpVersion ?? PINNED_WP_VERSION,
    },
    features: { networking: true },
    steps,
  };
}

/** OPFS mount descriptor, mirroring @wp-playground/client MountDescriptor. */
export interface PlaygroundMount {
  mountpoint: string;
  device: { type: "opfs"; path: string };
  initialSyncDirection: "opfs-to-memfs" | "memfs-to-opfs";
}

export interface PlaygroundClientOptions {
  iframe: unknown; // HTMLIFrameElement in the app; unknown keeps lib DOM-free-ish
  remoteUrl: string;
  scope: string;
  blueprint: PlaygroundBlueprint;
  /** OPFS-backed persistence mount at /wordpress, when persist is on.
   *  (startPlaygroundWeb has no `storage` option in 3.1.71 — persistence
   *  is expressed as a mount; a `storage: "opfs"` key is silently
   *  ignored, verified against the client's .d.ts.) */
  mounts?: PlaygroundMount[];
  /** With an OPFS mount holding a previous site, install only if needed;
   *  otherwise download-and-install stock WP (then blueprint overlays). */
  wordpressInstallMode?: "download-and-install" | "install-from-existing-files-if-needed";
}

export function buildClientOptions(
  iframe: unknown,
  opts: PlaygroundBootOptions & {
    remoteUrl?: string;
    /** True when the OPFS mount already holds a site from a previous
     *  launch (host tracks this marker); flips sync direction + install
     *  mode so the saved site is loaded instead of overwritten. */
    hasPersistedSite?: boolean;
  } = {},
): PlaygroundClientOptions {
  const persist = opts.persist !== false;
  return {
    iframe,
    // Shipping builds MUST pass the bundled loopback remoteUrl (see
    // libAdapter.bootPlaygroundAdapter); the public Playground origin is
    // only a dev fallback and boots stock, unpatched WordPress online.
    remoteUrl: opts.remoteUrl ?? "https://playground.wordpress.net/remote.html",
    scope: PLAYGROUND_SCOPE,
    blueprint: buildBlueprint(opts),
    ...(persist
      ? {
          mounts: [
            {
              mountpoint: "/wordpress",
              device: { type: "opfs" as const, path: "/stanpress-beyond" },
              initialSyncDirection: opts.hasPersistedSite
                ? ("opfs-to-memfs" as const)
                : ("memfs-to-opfs" as const),
            },
          ],
          wordpressInstallMode: opts.hasPersistedSite
            ? ("install-from-existing-files-if-needed" as const)
            : ("download-and-install" as const),
        }
      : {}),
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
  iframe: unknown, opts: PlaygroundBootOptions & { remoteUrl?: string; hasPersistedSite?: boolean } = {},
): Promise<unknown> {
  const client = await loadPlaygroundClient();
  return client.startPlaygroundWeb(buildClientOptions(iframe, opts));
}

/** Structural subset of the PlaygroundClient we call. NOTE (device bug
 *  v0.1.5): the client has NO runPHP method — that is only a blueprint
 *  step name. The client is a Comlink-style remote proxy that fabricates
 *  a function for ANY property, so `typeof client.runPHP === "function"`
 *  passes and the call dies worker-side with "Cannot read properties of
 *  undefined (reading 'apply')". The real API is run({ code }). */
export interface PlaygroundPhpClient {
  run(options: { code: string; usePrimaryPhp?: boolean }): Promise<unknown>;
}

/** Run PHP on the booted Playground client, return stdout text.
 *  Throws with stderr when PHP exits non-zero. */
export async function runPhpOnClient(client: PlaygroundPhpClient, php: string): Promise<string> {
  const out: any = await client.run({ code: php, usePrimaryPhp: true });
  let text = "";
  if (typeof out === "string") text = out;
  else if (out && typeof out.text === "string") text = out.text;
  else if (out?.bytes) text = new TextDecoder().decode(out.bytes as Uint8Array);
  else if (out?.stdout) text = new TextDecoder().decode(out.stdout as ArrayBuffer);
  const exitCode = typeof out?.exitCode === "number" ? out.exitCode : 0;
  if (exitCode !== 0) {
    const err = typeof out?.errors === "string" && out.errors ? out.errors
      : Array.isArray(out?.stderr) ? out.stderr.join("\n") : text;
    throw new Error(`WordPress PHP failed (exit ${exitCode}): ${String(err).slice(0, 500)}`);
  }
  return text;
}

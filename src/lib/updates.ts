// StanPress Beyond by STANBEYOND — in-app OTA updates via GitHub (GPLv2+)
// Desktop: official tauri-plugin-updater against GitHub Releases
// latest.json; signature verified by plugin, fail-closed, stable only,
// never downgrade. Android: plugin cannot self-install APKs, so we check
// the GitHub release and guide download+install honestly.
import { httpFetch } from './httpFetch';

export const REPO = 'PropTheRtRevDrSirStanleyG05/stanpress-beyond';
export const LATEST_JSON_URL = `https://github.com/${REPO}/releases/latest/download/latest.json`;
export const LATEST_RELEASE_API = `https://api.github.com/repos/${REPO}/releases/latest`;
export const AUTO_CHECK_KEY = 'stanpress-auto-update-check';

export function parseVersion(v: string): number[] | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(v.trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}
/** >0 if a newer than b, 0 equal, <0 older; null if unparseable (fail-closed). */
export function compareVersions(a: string, b: string): number | null {
  const pa = parseVersion(a); const pb = parseVersion(b);
  if (!pa || !pb) return null;
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return (pa[i] ?? 0) - (pb[i] ?? 0);
  return 0;
}
export function isUpdateAvailable(current: string, candidate: string): boolean {
  const c = compareVersions(candidate, current);
  return c !== null && c > 0; // stable x.y.z only; no downgrade/prerelease
}

export interface LatestManifest { version: string; notes?: string; pub_date?: string;
  platforms: Record<string, { signature: string; url: string }>; }
export function parseLatestManifest(json: unknown): LatestManifest {
  const o = json as Record<string, unknown>;
  if (!o || typeof o.version !== 'string' || !parseVersion(o.version)) throw new Error('Update file has no valid version.');
  if (!o.platforms || typeof o.platforms !== 'object') throw new Error('Update file has no platform downloads.');
  for (const [k, v] of Object.entries(o.platforms as Record<string, unknown>)) {
    const p = v as Record<string, unknown>;
    if (typeof p?.signature !== 'string' || !p.signature || typeof p?.url !== 'string' || !p.url.startsWith('https://github.com/'))
      throw new Error(`Update file entry ${k} is missing its signature or GitHub URL — refusing.`);
  }
  return o as unknown as LatestManifest;
}

export interface AndroidRelease { version: string; apkUrl: string; notes: string; htmlUrl: string; }
export async function checkAndroidRelease(current: string, fetchFn = httpFetch): Promise<AndroidRelease | null> {
  const res = await fetchFn(LATEST_RELEASE_API, { headers: { Accept: 'application/vnd.github+json' } });
  if (!res.ok) throw new Error(`GitHub answered ${res.status} while checking for updates.`);
  const rel = await res.json() as { tag_name?: string; body?: string; html_url?: string;
    assets?: { name: string; browser_download_url: string }[] };
  const version = (rel.tag_name ?? '').replace(/^v/, '');
  if (!isUpdateAvailable(current, version)) return null;
  const apk = rel.assets?.find((a) => a.name.toLowerCase().endsWith('.apk'));
  if (!apk) throw new Error(`Version ${version} is out, but its Android package is not attached yet.`);
  return { version, apkUrl: apk.browser_download_url, notes: rel.body ?? '', htmlUrl: rel.html_url ?? '' };
}

export type UpdateState =
  | { kind: 'idle' } | { kind: 'checking' } | { kind: 'up-to-date'; version: string }
  | { kind: 'available'; version: string; notes: string }
  | { kind: 'downloading'; percent: number | null }
  | { kind: 'ready-restart'; version: string }
  | { kind: 'android-available'; release: AndroidRelease }
  | { kind: 'error'; message: string };

export function plainUpdateError(err: unknown): string {
  const m = err instanceof Error ? err.message : String(err);
  if (/signature|verify/i.test(m)) return 'The update signature did not verify, so nothing was installed. Try again later.';
  if (/fetch|network|offline|dns|connect/i.test(m)) return 'Could not reach GitHub. Check your internet connection, then try again — your current version keeps working.';
  return `Update check failed: ${m}`;
}
export function autoCheckEnabled(storage: Pick<Storage, 'getItem'> | undefined =
  typeof localStorage !== 'undefined' ? localStorage : undefined): boolean {
  return storage?.getItem(AUTO_CHECK_KEY) !== 'off'; // default on, opt-out
}

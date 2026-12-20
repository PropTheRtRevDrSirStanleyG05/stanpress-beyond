// StanPress Beyond by STANBEYOND — external links (GPLv2+)
//
// Real-device bug (v0.1.1 Android): plain <a target="_blank"> does nothing
// in the Android WebView, so "Open github.com/login/device" appeared dead
// and the user had to switch apps manually (which then looked like the
// sign-in had cancelled). Every external link must go through the OS
// opener: the validated Rust `open_external` command (tauri-plugin-opener,
// http/https/mailto only — see src-tauri/src/logic.rs validate_external_url)
// inside Tauri, window.open in a plain browser. Callers get a boolean so
// they can fall back to "copy this URL" UI instead of failing silently.
import { isTauriRuntime } from "./httpFetch";

export function isOpenableExternalUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed || /[\s\u0000-\u001f\u007f]/.test(trimmed)) return false;
  return /^(https?|mailto):/i.test(trimmed);
}

export interface ExternalLinkDeps {
  tauri?: boolean;
  invoke?: (cmd: string, args: Record<string, unknown>) => Promise<unknown>;
  webOpen?: (url: string) => unknown;
}

/** Open `url` in the system browser. Returns false when it could not be
 *  opened (invalid URL, opener error, popup blocked) so UI can offer
 *  copy-the-URL fallback. Never throws. */
export async function openExternalUrl(url: string, deps: ExternalLinkDeps = {}): Promise<boolean> {
  if (!isOpenableExternalUrl(url)) return false;
  const trimmed = url.trim();
  try {
    if (deps.tauri ?? isTauriRuntime()) {
      const invoke =
        deps.invoke ??
        (async (cmd: string, args: Record<string, unknown>) => {
          const { invoke: tauriInvoke } = await import("@tauri-apps/api/core");
          return tauriInvoke(cmd, args);
        });
      await invoke("open_external", { url: trimmed });
      return true;
    }
    const opened = deps.webOpen
      ? deps.webOpen(trimmed)
      : typeof window !== "undefined"
        ? window.open(trimmed, "_blank", "noreferrer")
        : null;
    return opened != null;
  } catch {
    return false;
  }
}

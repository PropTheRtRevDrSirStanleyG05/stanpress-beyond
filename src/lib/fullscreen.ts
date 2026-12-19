/**
 * Fullscreen helpers for the WordPress (Playground/Gutenberg) editor pane.
 *
 * True fullscreen via the Fullscreen API where the WebView/browser
 * supports it (desktop Tauri WebViews, browsers). Some Android
 * WebViews lack element fullscreen, so callers fall back to a
 * "maximized" in-window mode that fills the viewport with CSS.
 * Kept dependency-free and injectable so the toggle logic is unit
 * testable without a real DOM fullscreen implementation.
 */

export type FullscreenMode = 'off' | 'fullscreen' | 'maximized';

interface FullscreenElementLike {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  requestFullscreen?: (...args: any[]) => Promise<void> | void;
  webkitRequestFullscreen?: () => Promise<void> | void;
}

interface FullscreenDocumentLike {
  fullscreenElement?: unknown;
  webkitFullscreenElement?: unknown;
  exitFullscreen?: () => Promise<void> | void;
  webkitExitFullscreen?: () => Promise<void> | void;
}

/** True when the element can request true fullscreen in this WebView. */
export function fullscreenSupported(el: FullscreenElementLike | null | undefined): boolean {
  return !!el && (typeof el.requestFullscreen === 'function' || typeof el.webkitRequestFullscreen === 'function');
}

/** True when `el` is the document's current fullscreen element. */
export function isElementFullscreen(
  doc: FullscreenDocumentLike | null | undefined,
  el: unknown,
): boolean {
  if (!doc || !el) return false;
  return doc.fullscreenElement === el || doc.webkitFullscreenElement === el;
}

/**
 * Enter fullscreen on `el`. Resolves 'fullscreen' on success, or
 * 'maximized' when the API is unavailable/rejected (caller applies
 * the CSS maximize-in-window fallback). Never rejects.
 */
export async function enterFullscreen(
  el: FullscreenElementLike | null | undefined,
): Promise<Exclude<FullscreenMode, 'off'>> {
  if (!fullscreenSupported(el)) return 'maximized';
  try {
    const request = el!.requestFullscreen ?? el!.webkitRequestFullscreen!;
    await request.call(el);
    return 'fullscreen';
  } catch {
    return 'maximized';
  }
}

/** Exit true fullscreen if active. Never rejects. */
export async function exitFullscreen(doc: FullscreenDocumentLike | null | undefined): Promise<void> {
  if (!doc) return;
  try {
    const exit = doc.exitFullscreen ?? doc.webkitExitFullscreen;
    if (exit && (doc.fullscreenElement || doc.webkitFullscreenElement)) {
      await exit.call(doc);
    }
  } catch {
    // Already exited (e.g. Esc) — nothing to do.
  }
}

/**
 * Next mode for a toggle press. From 'off' the caller attempts
 * enterFullscreen and uses its result; from either active mode the
 * toggle always turns off.
 */
export function toggleTarget(mode: FullscreenMode): 'enter' | 'exit' {
  return mode === 'off' ? 'enter' : 'exit';
}

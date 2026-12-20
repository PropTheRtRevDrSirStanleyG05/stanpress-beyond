import { useEffect, useRef, useState } from 'react';
import { isAndroid, isTauri } from './model';
import {
  AUTO_CHECK_KEY, autoCheckEnabled, checkAndroidRelease, isUpdateAvailable,
  plainUpdateError, type UpdateState,
} from '../lib/updates';

const CURRENT_VERSION = '0.1.0'; // bumped with each release; app_info is source in Tauri

export function UpdatesPanel({ notify }: { notify: (k: 'success' | 'error' | 'info', m: string) => void }) {
  const [state, setState] = useState<UpdateState>({ kind: 'idle' });
  const [auto, setAuto] = useState(autoCheckEnabled());
  const [version, setVersion] = useState(CURRENT_VERSION);
  const updateRef = useRef<{ downloadAndInstall: (cb: (e: unknown) => void) => Promise<void> } | null>(null);

  async function currentVersion(): Promise<string> {
    if (isTauri()) {
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        const info = await invoke<{ version: string }>('app_info');
        if (info?.version) { setVersion(info.version); return info.version; }
      } catch { /* fall through */ }
    }
    return version;
  }

  async function check(manual = true) {
    setState({ kind: 'checking' });
    try {
      const cur = await currentVersion();
      if (!isTauri()) { setState({ kind: 'error', message: 'In-app updates work in the installed app. This web build is always the version you opened.' }); return; }
      if (isAndroid()) {
        const rel = await checkAndroidRelease(cur);
        setState(rel ? { kind: 'android-available', release: rel } : { kind: 'up-to-date', version: cur });
        return;
      }
      const { check: checkUpdate } = await import('@tauri-apps/plugin-updater');
      const update = await checkUpdate();
      if (!update || !isUpdateAvailable(cur, update.version)) { setState({ kind: 'up-to-date', version: cur }); return; }
      updateRef.current = update as never;
      setState({ kind: 'available', version: update.version, notes: update.body ?? '' });
      if (!manual) notify('info', `StanPress Beyond ${update.version} is available — open Settings to update.`);
    } catch (err) { setState({ kind: 'error', message: plainUpdateError(err) }); }
  }

  useEffect(() => { void currentVersion(); if (autoCheckEnabled() && isTauri()) void check(false); }, []); // eslint-disable-line

  async function install() {
    const update = updateRef.current; if (!update) return;
    let downloaded = 0; let total: number | null = null;
    setState({ kind: 'downloading', percent: null });
    try {
      await update.downloadAndInstall((e) => {
        const ev = e as { event: string; data?: { contentLength?: number; chunkLength?: number } };
        if (ev.event === 'Started') total = ev.data?.contentLength ?? null;
        if (ev.event === 'Progress') { downloaded += ev.data?.chunkLength ?? 0;
          setState({ kind: 'downloading', percent: total ? Math.min(100, Math.round((downloaded / total) * 100)) : null }); }
      });
      setState({ kind: 'ready-restart', version });
    } catch (err) { setState({ kind: 'error', message: plainUpdateError(err) }); }
  }

  async function restart() {
    const { relaunch } = await import('@tauri-apps/plugin-process');
    await relaunch();
  }
  async function openUrl(url: string) {
    if (isTauri()) { const { invoke } = await import('@tauri-apps/api/core'); await invoke('open_external', { url }); }
    else window.open(url, '_blank', 'noreferrer');
  }

  return (
    <div>
      <p><strong>This copy: version {version}</strong>. Updates come from GitHub Releases and are
        signature-checked before installing — a bad signature installs nothing.</p>
      <label>
        <input type="checkbox" checked={auto} onChange={(e) => {
          setAuto(e.target.checked);
          localStorage.setItem(AUTO_CHECK_KEY, e.target.checked ? 'on' : 'off');
        }} /> Check for updates automatically when the app starts
      </label>
      <div className="row-actions">
        <button type="button" className="btn" disabled={state.kind === 'checking' || state.kind === 'downloading'}
          onClick={() => void check()}>Check for updates</button>
        {state.kind === 'available' && (
          <button type="button" className="btn" onClick={() => void install()}>Download &amp; install {state.version}</button>)}
        {state.kind === 'ready-restart' && (
          <button type="button" className="btn" onClick={() => void restart()}>Restart to finish updating</button>)}
        {state.kind === 'android-available' && (
          <button type="button" className="btn" onClick={() => void openUrl(state.release.apkUrl)}>
            Download Android {state.release.version} (.apk)</button>)}
      </div>
      <div aria-live="polite">
        {state.kind === 'checking' && <p>Checking GitHub for a newer version…</p>}
        {state.kind === 'up-to-date' && <p>✅ You are up to date (version {state.version}).</p>}
        {state.kind === 'available' && <p>Version {state.version} is available.{state.notes ? ` ${state.notes}` : ''}</p>}
        {state.kind === 'downloading' && <p>Downloading update{state.percent !== null ? ` — ${state.percent}%` : '…'} Do not close the app.</p>}
        {state.kind === 'ready-restart' && <p>Update installed. Restart StanPress Beyond to finish.</p>}
        {state.kind === 'android-available' && (
          <p>Version {state.release.version} is available. Android does not let apps replace themselves,
            so: download the .apk, open it, allow “install unknown apps” for your browser if asked, and
            tap Install — your sites and drafts stay put.</p>)}
        {state.kind === 'error' && <p role="alert">{state.message}</p>}
      </div>
    </div>
  );
}

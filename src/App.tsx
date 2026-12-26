import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AiScreen } from './components/AiScreen';
import { EditorScreen } from './components/EditorScreen';
import { GitHubScreen } from './components/GitHubScreen';
import { Header } from './components/Header';
import { MediaScreen } from './components/MediaScreen';
import { PushModal } from './components/PushModal';
import { SettingsScreen } from './components/SettingsScreen';
import { Sidebar } from './components/Sidebar';
import { SitesScreen } from './components/SitesScreen';
import {
  githubAdapter,
  iaAdapter,
  localAdapter,
  pullTaskManager,
  mcpAdapter,
  sortFiles,
  storageAdapter,
  type IaSession,
  type LocalImportOutcome,
} from './components/libAdapter';
import {
  DEFAULT_SETTINGS,
  errorMessage,
  isAndroid,
  isHtmlPage,
  isTauri,
  shortSha,
  uid,
  type PulledSite,
  type Screen,
  type UiMcpTool,
  type UiRepo,
  type UiSettings,
  type UiSite,
  type UiUser,
} from './components/model';
import { Toasts, type Toast } from './components/ui';

export default function App() {
  const [screen, setScreen] = useState<Screen>('editor');
  const [loaded, setLoaded] = useState(false);
  const [sites, setSites] = useState<UiSite[]>([]);
  const [activeSiteId, setActiveSiteId] = useState('');
  const [settings, setSettings] = useState<UiSettings>(DEFAULT_SETTINGS);

  const [githubToken, setGithubToken] = useState('');
  const [githubUser, setGithubUser] = useState<UiUser | null>(null);
  const [repos, setRepos] = useState<UiRepo[]>([]);
  const [reposLoading, setReposLoading] = useState(false);
  const [repoScopeWarning, setRepoScopeWarning] = useState('');

  const [iaSession, setIaSession] = useState<IaSession | null>(null);

  const [pulledBySite, setPulledBySite] = useState<Record<string, PulledSite>>({});
  const [dirtyBySite, setDirtyBySite] = useState<Record<string, Record<string, string>>>({});
  const [selectedPath, setSelectedPath] = useState('');
  const [pulling, setPulling] = useState(false);
  const [pullProgress, setPullProgress] = useState<{ stage: string; filesDone: number; filesTotal: number; bytesDone: number; bytesTotal: number } | null>(null);
  const [pushing, setPushing] = useState(false);
  const [pushOpen, setPushOpen] = useState(false);
  const [conflict, setConflict] = useState<string | null>(null);

  const [tools, setTools] = useState<UiMcpTool[]>([]);
  const [toolsLoading, setToolsLoading] = useState(false);

  const [toasts, setToasts] = useState<Toast[]>([]);
  const [aiUndo, setAiUndo] = useState<{ siteId: string; path: string; before: string | undefined; after: string } | null>(null);
  const activeSiteIdRef = useRef(activeSiteId);
  activeSiteIdRef.current = activeSiteId;
  const toastTimers = useRef<Map<string, number>>(new Map());

  const activeSite = useMemo(
    () => sites.find((s) => s.id === activeSiteId) ?? sites[0] ?? null,
    [sites, activeSiteId],
  );
  const pulled = activeSite ? (pulledBySite[activeSite.id] ?? null) : null;
  const dirty = activeSite ? (dirtyBySite[activeSite.id] ?? {}) : {};
  const dirtyCount = Object.keys(dirty).length;

  const notify = useCallback((kind: Toast['kind'], message: string) => {
    const id = uid('toast');
    setToasts((prev) => [...prev.slice(-4), { id, kind, message }]);
    if (kind !== 'error') { // errors stay until dismissed — beginners need time to read them
      const timer = window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
        toastTimers.current.delete(id);
      }, 7000);
      toastTimers.current.set(id, timer);
    }
  }, []);

  /* ---------------- initial load + persistence ---------------- */

  useEffect(() => {
    let alive = true;
    void (async () => {
      const [loadedSettings, loadedSites] = await Promise.all([
        storageAdapter.loadSettings(),
        storageAdapter.loadSites(),
      ]);
      if (!alive) return;
      let restoredGitHubSession: { token: string; user: UiUser | null } | null = null;
      try {
        restoredGitHubSession = await githubAdapter.loadSavedSession();
      } catch (err) {
        notify('error', `Could not read saved GitHub sign-in: ${errorMessage(err)}`);
      }
      if (!alive) return;
      let restoredIaSession: IaSession | null = null;
      try {
        restoredIaSession = await iaAdapter.restoreSavedSession(loadedSettings.iaEmail);
      } catch (err) {
        notify('error', `Could not read saved Internet Archive credentials: ${errorMessage(err)}`);
      }
      if (!alive) return;
      setSettings(loadedSettings);
      setSites(loadedSites);
      setIaSession(restoredIaSession);
      setGithubToken(restoredGitHubSession?.token ?? '');
      setGithubUser(restoredGitHubSession?.user ?? null);
      for (const site of loadedSites.filter((x) => x.kind === 'local')) {
        const files = await storageAdapter.loadLocalSite(site.id);
        if (files && alive) {
          setPulledBySite((prev) => ({
            ...prev,
            [site.id]: { headSha: '', branch: 'local', files, pulledAt: new Date().toISOString() },
          }));
        }
      }
      setActiveSiteId(loadedSites[0]?.id ?? '');
      setLoaded(true);
      if (loadedSites.length === 0) setScreen('sites');
      if (restoredGitHubSession) {
        const savedToken = restoredGitHubSession.token;
        void githubAdapter.getMe(savedToken).then((user) => {
          if (!alive) return;
          setGithubUser(user);
          void githubAdapter.saveSession(savedToken, user).catch(() => false);
        }).catch(async (err) => {
          if (!alive || !githubAdapter.isAuthError(err)) return;
          try {
            await githubAdapter.clearSavedSession();
          } catch {
            // Keep the invalid token out of the current session even if storage cleanup fails.
          }
          if (!alive) return;
          setGithubToken('');
          setGithubUser(null);
          notify('error', 'The saved GitHub sign-in has expired or was revoked. Reconnect from the GitHub tab.');
        });
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!loaded || iaSession?.validation !== 'pending') return;
    let alive = true;
    void iaAdapter.verifySession(iaSession).then((verified) => {
      if (!alive) return;
      if (verified) {
        setIaSession(verified);
      } else {
        setIaSession(null);
        notify('error', 'Internet Archive rejected the saved keys. Reconnect from Media to save a valid key pair.');
      }
    }).catch((err) => {
      if (!alive) return;
      setIaSession({ ...iaSession, validation: 'unverified' });
      notify('error', `Could not verify the saved Internet Archive keys: ${errorMessage(err)}. Retry from Media when online.`);
    });
    return () => { alive = false; };
  }, [loaded, iaSession, notify]);

  useEffect(() => {
    if (loaded) void storageAdapter.saveSettings(settings);
  }, [settings, loaded]);

  useEffect(() => {
    if (loaded) void storageAdapter.saveSites(sites);
  }, [sites, loaded]);

  // Restore local drafts when the active site changes.
  useEffect(() => {
    if (!loaded || !activeSite) return;
    let alive = true;
    void storageAdapter.loadDraft(activeSite.id).then((draft) => {
      if (!alive || Object.keys(draft).length === 0) return;
      setDirtyBySite((prev) => (prev[activeSite.id] ? prev : { ...prev, [activeSite.id]: draft }));
    });
    const sitePulled = pulledBySite[activeSite.id];
    if (sitePulled) {
      const first = sortFiles(sitePulled.files).find((f) => isHtmlPage(f.path)) ?? sitePulled.files[0];
      setSelectedPath(first?.path ?? '');
    } else {
      setSelectedPath('');
    }
    setConflict(null);
    return () => {
      alive = false;
    };
    // pulledBySite intentionally read once per site switch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSite?.id, loaded]);

  // Resume an interrupted pull on relaunch / return to foreground.
  // Android may pause WebView network in background (no foreground
  // service); the persisted task + blob cache make resume cheap.
  useEffect(() => {
    if (!loaded || !githubToken || pulling) return;
    let alive = true;
    const tryResume = async () => {
      const record = await pullTaskManager.loadPersisted();
      if (!alive || !record || record.status === 'done' || record.status === 'cancelled') return;
      const site = sites.find((x) => x.id === record.siteId);
      if (!site || site.kind === 'local') return;
      notify('info', `Resuming interrupted pull of ${record.owner}/${record.repo} — already-downloaded files are cached.`);
      setActiveSiteId(site.id);
      void pullSiteFor(site);
    };
    void tryResume();
    const onVisible = () => { if (document.visibilityState === 'visible') void tryResume(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => { alive = false;
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, Boolean(githubToken)]);

  /* ---------------- sites ---------------- */

  function saveSite(site: UiSite) {
    setSites((prev) => {
      const exists = prev.some((s) => s.id === site.id);
      return exists ? prev.map((s) => (s.id === site.id ? site : s)) : [...prev, site];
    });
    setActiveSiteId(site.id);
  }

  function deleteSite(id: string) {
    setSites((prev) => prev.filter((s) => s.id !== id));
    setPulledBySite((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setDirtyBySite((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    void storageAdapter.saveDraft(id, {});
    void storageAdapter.deleteLocalSite(id);
    if (activeSiteId === id) setActiveSiteId('');
  }

  /* ---------------- local sites (no GitHub) ---------------- */

  async function importLocalSite(outcome: LocalImportOutcome) {
    const site: UiSite = {
      id: uid('site'),
      name: outcome.name,
      kind: 'local',
      owner: '',
      repo: '',
      branch: 'local',
      localSource: outcome.source,
    };
    setSites((prev) => [...prev, site]);
    setActiveSiteId(site.id);
    setPulledBySite((prev) => ({
      ...prev,
      [site.id]: { headSha: '', branch: 'local', files: outcome.files, pulledAt: new Date().toISOString() },
    }));
    const first = sortFiles(outcome.files).find((f) => isHtmlPage(f.path)) ?? outcome.files[0];
    setSelectedPath(first?.path ?? '');
    const persistError = await storageAdapter.saveLocalSite(site.id, outcome.files);
    if (outcome.safTreeUri) await storageAdapter.saveSafTree(site.id, outcome.safTreeUri);
    setScreen('editor');
    notify(
      persistError ? 'error' : 'success',
      `Imported ${site.name} (${outcome.files.length} files) — no GitHub needed. Edit in Gutenberg, then export when ready.` +
        (persistError ? ` Warning: ${persistError}` : ''),
    );
    for (const notice of outcome.notices) notify('info', notice);
  }

  /** AI export options: Plugins site_name wins over the host site
   * label; a freshly re-read mirror (publish/export sync) wins over
   * the boot snapshot in state. */
  function aiOptions(fresh?: NonNullable<UiSite['stanpressAi']>) {
    const ai = fresh ?? activeSite?.stanpressAi;
    return { ...ai, siteName: ai?.siteName || activeSite?.name };
  }

  async function exportActiveZip(freshAi?: NonNullable<UiSite['stanpressAi']>) {
    if (!activeSite || !pulled) {
      notify('info', 'Open a site in the Editor first, then export.');
      return;
    }
    try {
      const parts = await localAdapter.exportZipParts(pulled.files, dirty, aiOptions(freshAi));
      const filename = `${activeSite.name.replace(/[^a-z0-9-_]+/gi, '-').replace(/^-+|-+$/g, '') || 'site'}.zip`;
      if (isTauri()) {
        const total = parts.reduce((n, part) => n + part.length, 0);
        const bytes = new Uint8Array(total);
        let at = 0;
        for (const part of parts) { bytes.set(part, at); at += part.length; }
        const saved = await localAdapter.saveZipTauri(filename, bytes);
        if (saved) notify('success', `Exported ${filename} to ${saved}.`);
      } else {
        const blob = new Blob(parts as BlobPart[], { type: 'application/zip' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        notify('success', `Exported ${filename} — check your downloads.`);
      }
    } catch (err) {
      notify('error', `Export failed: ${errorMessage(err)}`);
    }
  }

  async function exportActiveFolder(freshAi?: NonNullable<UiSite['stanpressAi']>) {
    if (!activeSite || !pulled) {
      notify('info', 'Open a site in the Editor first, then export.');
      return;
    }
    const files = localAdapter.exportFileList(pulled.files, dirty, aiOptions(freshAi));
    const confirmOverwrite = (paths: string[]) =>
      window.confirm(
        `Overwrite ${paths.length} existing file(s) in that folder?\n\n${paths.slice(0, 10).join('\n')}${paths.length > 10 ? `\n…and ${paths.length - 10} more` : ''}\n\nOther files in the folder are never deleted.`,
      );
    try {
      if (isTauri() && isAndroid()) {
        // Android: SAF tree — the site's remembered folder when its
        // permission is still valid, otherwise the system picker.
        const treeUri = await storageAdapter.loadSafTree(activeSite.id);
        const result = await localAdapter.writeToFolderAndroid(files, { treeUri, confirmOverwrite });
        if (result) {
          await storageAdapter.saveSafTree(activeSite.id, result.treeUri);
          notify('success', `Saved ${result.written} file(s) to ${result.folder}.`);
        }
        return;
      }
      if (isTauri()) {
        const ok = window.confirm(
          `Save ${files.length} file(s) into a folder you choose next?\n\nFiles with the same name in that folder will be overwritten. Other files in the folder are never deleted.`,
        );
        if (!ok) return;
        const result = await localAdapter.writeToFolderTauri(files);
        if (result) notify('success', `Saved ${result.written} file(s) to ${result.folder}.`);
        return;
      }
      // Browser: File System Access API where supported (Chromium);
      // otherwise fall back to Export .zip with a clear notice.
      if (!localAdapter.supportsBrowserFolderSave()) {
        notify(
          'info',
          'This browser cannot save straight into a folder (that needs Chrome/Edge or the StanPress app), so Export .zip was used instead — the zip contains the same files.',
        );
        await exportActiveZip();
        return;
      }
      const result = await localAdapter.writeToFolderBrowser(files, { confirmOverwrite });
      if (result) notify('success', `Saved ${result.written} file(s) to ${result.folder}.`);
    } catch (err) {
      notify('error', `Save to folder failed: ${errorMessage(err)}`);
    }
  }

  /* ---------------- GitHub ---------------- */

  const loadRepos = useCallback(async () => {
    if (!githubToken) return;
    setReposLoading(true);
    try {
      const [list, scopes] = await Promise.all([
        githubAdapter.listRepos(githubToken),
        githubAdapter.tokenScopes(githubToken).catch(() => null),
      ]);
      setRepos(list);
      // Existing tokens minted without the repo scope cannot see private
      // repos; only a fresh sign-in granting it fixes that.
      setRepoScopeWarning(
        scopes && !scopes.includes('repo')
          ? 'Your GitHub sign-in does not include private-repository access, so private repos are hidden from this list. Disconnect on the GitHub tab and sign in again, approving private-repository access.'
          : '',
      );
    } catch (err) {
      notify('error', `Could not list repositories: ${errorMessage(err)}`);
    } finally {
      setReposLoading(false);
    }
  }, [githubToken, notify]);

  const loadBranches = useCallback(
    async (owner: string, repo: string): Promise<string[]> => {
      if (!githubToken) return [];
      return githubAdapter.listBranches(githubToken, owner, repo);
    },
    [githubToken],
  );

  async function handleGitHubConnected(token: string, user: UiUser): Promise<boolean> {
    setGithubToken(token);
    setGithubUser(user);
    setRepos([]);
    try {
      return await githubAdapter.saveSession(token, user);
    } catch {
      return false;
    }
  }

  async function handleGitHubDisconnect() {
    await githubAdapter.clearSavedSession();
    setGithubToken('');
    setGithubUser(null);
    setRepos([]);
    setRepoScopeWarning('');
  }

  /* ---------------- pull / edit / push ---------------- */

  async function pullActiveSite() { if (activeSite) return pullSiteFor(activeSite); setScreen('sites'); }
  async function pullSiteFor(activeSite: UiSite) {
    if (!activeSite) {
      setScreen('sites');
      return;
    }
    if (activeSite.kind === 'local') {
      notify('info', 'This is a local site on this device — there is nothing to pull. Edit it, then export a .zip or save it to a folder.');
      return;
    }
    if (!githubToken) {
      notify('info', 'Connect GitHub first, then pull.');
      setScreen('github');
      return;
    }
    setPulling(true);
    setPullProgress({ stage: 'tree', filesDone: 0, filesTotal: 0, bytesDone: 0, bytesTotal: 0 });
    try {
      const result = await pullTaskManager.start(
        { siteId: activeSite.id, owner: activeSite.owner, repo: activeSite.repo, branch: activeSite.branch },
        (signal: AbortSignal, onProgress: typeof setPullProgress) =>
          githubAdapter.pullSite(githubToken, activeSite, { signal, onProgress })) as PulledSite;
      setPulledBySite((prev) => ({ ...prev, [activeSite.id]: result }));
      if (activeSiteIdRef.current === activeSite.id) {
        const first = sortFiles(result.files).find((f) => isHtmlPage(f.path)) ?? result.files[0];
        setSelectedPath((prev) =>
          result.files.some((f) => f.path === prev) ? prev : (first?.path ?? ''),
        );
        setConflict(null);
      }
      const draftCount = Object.keys(dirtyBySite[activeSite.id] ?? {}).length;
      notify(
        'success',
        `Pulled ${activeSite.owner}/${activeSite.repo}@${activeSite.branch} at ${shortSha(result.headSha)} (${result.files.length} editable files).` +
          (result.detection ? ` Detected: ${result.detection.summary}.` : '') +
          (draftCount > 0 ? ` Your ${draftCount} local draft change${draftCount === 1 ? '' : 's'} were kept.` : ''),
      );
    } catch (err) {
      notify(pullTaskManager.record?.status === 'cancelled' ? 'info' : 'error',
        pullTaskManager.record?.status === 'cancelled'
          ? 'Pull cancelled. Nothing was changed — pull again any time; already-downloaded files are cached.'
          : `Pull failed: ${errorMessage(err)}`);
    } finally {
      setPulling(false);
      setPullProgress(null);
    }
  }

  function editFile(path: string, content: string) {
    if (!activeSite) return;
    const original = pulled?.files.find((f) => f.path === path)?.content;
    setDirtyBySite((prev) => {
      const siteDirty = { ...(prev[activeSite.id] ?? {}) };
      if (original !== undefined && content === original) delete siteDirty[path];
      else siteDirty[path] = content;
      void storageAdapter.saveDraft(activeSite.id, siteDirty).then((error) => {
        if (error) notify('error', `Draft could not be saved for next time: ${error}`);
      });
      return { ...prev, [activeSite.id]: siteDirty };
    });
  }

  async function checkConflict(): Promise<string | null> {
    if (!activeSite || !pulled || !githubToken || !pulled.headSha) return null;
    const remote = await githubAdapter.remoteHead(githubToken, activeSite);
    if (remote && remote !== pulled.headSha) {
      return `Remote ${activeSite.branch} is now at ${shortSha(remote)}; you pulled ${shortSha(pulled.headSha)}.`;
    }
    return null;
  }

  async function openPush(freshAi?: NonNullable<UiSite['stanpressAi']>) {
    if (!activeSite) return;
    if (activeSite.kind === 'local') {
      await exportActiveZip(freshAi);
      return;
    }
    // No drafts can still mean a publish: turning Orion-Synthexis
    // (or its chat page/widget) off must delete the stale footprint.
    const ai = freshAi ?? activeSite.stanpressAi;
    const footprint = pulled?.files.some((f) => f.path.startsWith('stanpress-ai/')
      || f.path === 'ai-chat.html'
      || (f.content?.includes('data-stanpress-ai-widget') ?? false));
    const aiOff = !ai?.enabled || (ai.chatPage === false && ai.widget === false)
      || ai.chatPage === false || ai.widget === false;
    if (dirtyCount === 0 && !(footprint && aiOff)) return;
    if (!githubToken) {
      notify('info', 'Connect GitHub before pushing.');
      setScreen('github');
      return;
    }
    if (!pulled) {
      notify('info', 'Pull the site before pushing, so the push is based on current remote state.');
      return;
    }
    setConflict(await checkConflict());
    setPushOpen(true);
  }

  async function doPush({ message }: { message: string }) {
    if (!activeSite || !pulled) return;
    setPushing(true);
    try {
      const latestConflict = await checkConflict();
      if (latestConflict) {
        setConflict(latestConflict);
        notify('error', 'Remote moved since your pull. Pull latest before pushing.');
        return;
      }
      const files = localAdapter.aiPushFiles(pulled.files, dirty, aiOptions());
      const result = await githubAdapter.atomicPush(githubToken, activeSite, files, message, pulled);

      // Reflect the push locally: pushed content becomes the new base.
      setPulledBySite((prev) => {
        const current = prev[activeSite.id];
        if (!current) return prev;
        const byPath = new Map(current.files.map((f) => [f.path, f]));
        for (const file of files) {
          if (file.deleted) byPath.delete(file.path);
          else byPath.set(file.path, { ...byPath.get(file.path), ...file });
        }
        return {
          ...prev,
          [activeSite.id]: {
            ...current,
            files: [...byPath.values()],
            headSha: result.commitSha ?? current.headSha,
            pulledAt: new Date().toISOString(),
          },
        };
      });
      setDirtyBySite((prev) => ({ ...prev, [activeSite.id]: {} }));
      void storageAdapter.saveDraft(activeSite.id, {});
      setConflict(null);
      setPushOpen(false);
      notify(
        'success',
        result.message + (result.commitSha ? ` Commit ${shortSha(result.commitSha)}.` : ''),
      );
    } catch (err) {
      notify('error', `Push failed: ${errorMessage(err)} Your drafts are still saved locally.`);
    } finally {
      setPushing(false);
    }
  }

  /* ---------------- media / AI inserts ---------------- */

  function insertEmbed(markup: string) {
    if (!activeSite || !pulled || !selectedPath) {
      notify('info', 'Open a site (local or GitHub) and select a page in the Editor first.');
      return;
    }
    const current =
      dirty[selectedPath] ?? pulled.files.find((f) => f.path === selectedPath)?.content ?? '';
    const next = /<\/body>/i.test(current)
      ? current.replace(/<\/body>/i, `${markup}\n</body>`)
      : `${current}\n${markup}\n`;
    editFile(selectedPath, next);
    setScreen('editor');
    notify('success', `Embed inserted into ${selectedPath} draft. Preview it, then push when ready.`);
  }

  function applyAiHtml(html: string) {
    if (!activeSite || !selectedPath) {
      notify('info', 'Select a page in the Editor first.');
      return;
    }
    const original = pulled?.files.find((f) => f.path === selectedPath)?.content;
    const before = Object.prototype.hasOwnProperty.call(dirty, selectedPath) ? dirty[selectedPath] : original;
    setAiUndo({ siteId: activeSite.id, path: selectedPath, before, after: html });
    editFile(selectedPath, html);
    setScreen('editor');
    notify('success', `AI HTML applied to ${selectedPath} draft — check it in the WordPress Editor before pushing.`);
  }

  function undoAiChange() {
    if (!aiUndo || activeSite?.id !== aiUndo.siteId) return;
    const base = pulled?.files.find((f) => f.path === aiUndo.path)?.content;
    const current = Object.prototype.hasOwnProperty.call(dirty, aiUndo.path) ? dirty[aiUndo.path] : base;
    if (current !== aiUndo.after) {
      setAiUndo(null);
      notify('info', 'The page changed after the AI edit, so the old undo was cleared.');
      return;
    }
    setDirtyBySite((prev) => {
      const siteDirty = { ...(prev[aiUndo.siteId] ?? {}) };
      if (aiUndo.before === undefined || aiUndo.before === base) delete siteDirty[aiUndo.path];
      else siteDirty[aiUndo.path] = aiUndo.before;
      void storageAdapter.saveDraft(aiUndo.siteId, siteDirty);
      return { ...prev, [aiUndo.siteId]: siteDirty };
    });
    setAiUndo(null);
    notify('success', `Undid the AI change to ${aiUndo.path}.`);
  }

  async function refreshTools() {
    setToolsLoading(true);
    try {
      const found = await mcpAdapter.listTools(settings.mcpServers);
      setTools(found);
      notify(
        found.length > 0 ? 'success' : 'info',
        found.length > 0
          ? `${found.length} MCP tool${found.length === 1 ? '' : 's'} available.`
          : 'No MCP tools returned. Check the server is running and enabled.',
      );
    } catch (err) {
      notify('error', `Could not load MCP tools: ${errorMessage(err)}`);
    } finally {
      setToolsLoading(false);
    }
  }

  const navigate = useCallback((next: Screen) => {
    setScreen(next);
    const titles: Record<Screen, string> = { editor: 'Editor', sites: 'Sites', github: 'GitHub', media: 'Media — Internet Archive', ai: 'AI assistant (optional)', settings: 'Settings' };
    document.title = `${titles[next]} — StanPress Beyond`;
    requestAnimationFrame(() => {
      document.querySelector('.app-main')?.scrollTo({ top: 0 });
      const h = document.querySelector<HTMLElement>('.app-main h1');
      if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); }
    });
  }, []);

  const selectedContent = selectedPath
    ? (dirty[selectedPath] ?? pulled?.files.find((f) => f.path === selectedPath)?.content)
    : undefined;

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <Header
        sites={sites}
        activeSite={activeSite}
        onSelectSite={setActiveSiteId}
        connections={{
          github: githubUser ? 'ok' : pulling ? 'busy' : 'off',
          ia: iaSession?.validation === 'verified' ? 'ok' : 'off',
          ai: settings.ai.endpoint && settings.ai.model ? 'ok' : settings.ai.endpoint ? 'warn' : 'off',
        }}
        dirtyCount={dirtyCount}
        pulling={pulling}
        canPush={Boolean(activeSite && dirtyCount > 0)}
        onPull={() => void pullActiveSite()}
        onPush={() => void openPush()}
        onExportZip={() => void exportActiveZip()}
        onNavigate={navigate}
      />
      <div className="app-body">
        <Sidebar screen={screen} onNavigate={navigate} dirtyCount={dirtyCount} />
        <main id="main" className="app-main" tabIndex={-1}>
          {!loaded ? (
            <p className="loading-note" role="status">Loading StanPress Beyond…</p>
          ) : null}
          {loaded && aiUndo && activeSite?.id === aiUndo.siteId &&
            (Object.prototype.hasOwnProperty.call(dirty, aiUndo.path) ? dirty[aiUndo.path] : pulled?.files.find((f) => f.path === aiUndo.path)?.content) === aiUndo.after ? (
            <div className="banner banner-warn" role="alert">
              <div className="banner-body"><strong>AI changed {aiUndo.path}</strong>
                <div>Your local draft was updated — nothing is published until you export or push.</div></div>
              <button type="button" className="btn btn-small" onClick={undoAiChange}>Undo AI change</button>
              <button type="button" className="btn btn-small btn-ghost" onClick={() => setAiUndo(null)}>Keep it</button>
            </div>
          ) : null}

          {loaded && pulling ? (
            <div className="banner banner-info" role="status" aria-live="polite">
              <div className="banner-body">
                <strong>Pulling {activeSite ? `${activeSite.owner}/${activeSite.repo}` : 'site'}…</strong>
                <div>
                  {pullProgress?.stage === 'tree' || !pullProgress?.filesTotal
                    ? 'Listing files on GitHub…'
                    : `Downloading editable files: ${pullProgress.filesDone} of ${pullProgress.filesTotal}` +
                      (pullProgress.bytesTotal > 0
                        ? ` (${(pullProgress.bytesDone / 1_000_000).toFixed(1)} of ${(pullProgress.bytesTotal / 1_000_000).toFixed(1)} MB)`
                        : '')}
                  {' '}Media stays on GitHub. Switching tabs will not cancel this; if you switch apps or close StanPress, the pull resumes automatically when you return (already-downloaded files are cached).
                </div>
                {pullProgress && pullProgress.filesTotal > 0 ? (
                  <progress value={pullProgress.filesDone} max={pullProgress.filesTotal} style={{ width: '100%' }} />
                ) : null}
              </div>
              <button type="button" className="btn btn-small btn-ghost" onClick={() => pullTaskManager.cancel()}>Cancel pull</button>
            </div>
          ) : null}

          {loaded && screen === 'editor' ? (
            <EditorScreen
              site={activeSite}
              pulled={pulled}
              dirty={dirty}
              onEdit={editFile}
              onPull={() => void pullActiveSite()}
              pulling={pulling}
              conflict={conflict}
              githubConnected={Boolean(githubUser)}
              iaSession={iaSession?.validation === 'verified' ? iaSession : null}
              iaEmail={settings.iaEmail}
              onOpenPush={(ai) => void openPush(ai)}
              onExportZip={(ai) => void exportActiveZip(ai)}
              onExportFolder={(ai) => void exportActiveFolder(ai)}
              onNavigate={navigate}
              notify={notify}
              onStanpressAiSync={(ai) => {
                if (!activeSite) return;
                setSites((prev) => prev.map((s) => s.id === activeSite.id
                  ? { ...s, stanpressAi: ai }
                  : s));
              }}
            />
          ) : null}

          {loaded && screen === 'sites' ? (
            <SitesScreen
              sites={sites}
              activeSiteId={activeSite?.id ?? ''}
              repos={repos}
              reposLoading={reposLoading}
              githubConnected={Boolean(githubUser)}
              repoScopeWarning={repoScopeWarning}
              onVerifyRepo={(o: string, r: string) => githubAdapter.verifyRepo(githubToken, o, r)}
              onSave={saveSite}
              onDelete={deleteSite}
              onSelect={setActiveSiteId}
              onLoadRepos={() => void loadRepos()}
              onLoadBranches={loadBranches}
              onImportLocal={(outcome) => void importLocalSite(outcome)}
              onNavigate={navigate}
              notify={notify}
            />
          ) : null}

          {loaded && screen === 'github' ? (
            <GitHubScreen
              clientId={settings.githubClientId}
              onClientIdChange={(githubClientId) => setSettings((s) => ({ ...s, githubClientId }))}
              user={githubUser}
              onConnected={handleGitHubConnected}
              onDisconnect={handleGitHubDisconnect}
              notify={notify}
            />
          ) : null}

          {loaded && screen === 'media' ? (
            <MediaScreen
              session={iaSession}
              onConnected={setIaSession}
              onDisconnect={async () => {
                await iaAdapter.disconnect();
                setIaSession(null);
              }}
              email={settings.iaEmail}
              onEmailChange={(iaEmail) => setSettings((s) => ({ ...s, iaEmail }))}
              youtubeClientId={settings.youtubeClientId}
              onYouTubeClientIdChange={(youtubeClientId) => setSettings((s) => ({ ...s, youtubeClientId }))}
              selectedPath={selectedPath}
              canInsert={Boolean(activeSite && pulled && selectedPath)}
              onInsertEmbed={insertEmbed}
              notify={notify}
            />
          ) : null}

          {loaded && screen === 'ai' ? (
            <AiScreen
              config={settings.ai}
              onConfigChange={(ai) => setSettings((s) => ({ ...s, ai }))}
              servers={settings.mcpServers}
              onServersChange={(mcpServers) => setSettings((s) => ({ ...s, mcpServers }))}
              tools={tools}
              toolsLoading={toolsLoading}
              onRefreshTools={() => void refreshTools()}
              siteName={activeSite?.name}
              pagePath={selectedPath || undefined}
              pageHtml={selectedContent}
              onApplyHtml={applyAiHtml}
              notify={notify}
            />
          ) : null}

          {loaded && screen === 'settings' ? (
            <SettingsScreen
              settings={settings}
              sites={sites}
              dirtyCount={dirtyCount}
              onClearDrafts={() => {
                if (!activeSite) return;
                setDirtyBySite((prev) => ({ ...prev, [activeSite.id]: {} }));
                void storageAdapter.saveDraft(activeSite.id, {});
              }}
              onImportSites={(imported) => {
                setSites(imported);
                setActiveSiteId(imported[0]?.id ?? '');
              }}
              notify={notify}
            />
          ) : null}
        </main>
      </div>

      {pushOpen && activeSite ? (
        <PushModal
          site={activeSite}
          pulled={pulled}
          dirty={dirty}
          conflict={conflict}
          pushing={pushing}
          onClose={() => setPushOpen(false)}
          onPush={(opts) => void doPush(opts)}
          onPull={() => void pullActiveSite()}
        />
      ) : null}

      <Toasts
        toasts={toasts}
        dismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </div>
  );
}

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
  mcpAdapter,
  sortFiles,
  storageAdapter,
  type IaSession,
} from './components/libAdapter';
import {
  DEFAULT_SETTINGS,
  errorMessage,
  isHtmlPage,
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

  const [iaSession, setIaSession] = useState<IaSession | null>(null);

  const [pulledBySite, setPulledBySite] = useState<Record<string, PulledSite>>({});
  const [dirtyBySite, setDirtyBySite] = useState<Record<string, Record<string, string>>>({});
  const [selectedPath, setSelectedPath] = useState('');
  const [pulling, setPulling] = useState(false);
  const [pushing, setPushing] = useState(false);
  const [pushOpen, setPushOpen] = useState(false);
  const [conflict, setConflict] = useState<string | null>(null);

  const [tools, setTools] = useState<UiMcpTool[]>([]);
  const [toolsLoading, setToolsLoading] = useState(false);

  const [toasts, setToasts] = useState<Toast[]>([]);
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
    const timer = window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
      toastTimers.current.delete(id);
    }, 7000);
    toastTimers.current.set(id, timer);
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
      setSettings(loadedSettings);
      setSites(loadedSites);
      setActiveSiteId(loadedSites[0]?.id ?? '');
      setLoaded(true);
      if (loadedSites.length === 0) setScreen('sites');
    })();
    return () => {
      alive = false;
    };
  }, []);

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
    if (activeSiteId === id) setActiveSiteId('');
  }

  /* ---------------- GitHub ---------------- */

  const loadRepos = useCallback(async () => {
    if (!githubToken) return;
    setReposLoading(true);
    try {
      setRepos(await githubAdapter.listRepos(githubToken));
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

  function handleGitHubConnected(token: string, user: UiUser) {
    setGithubToken(token);
    setGithubUser(user);
    setRepos([]);
  }

  function handleGitHubDisconnect() {
    setGithubToken('');
    setGithubUser(null);
    setRepos([]);
    notify('info', 'GitHub disconnected. Sites and local drafts are kept.');
  }

  /* ---------------- pull / edit / push ---------------- */

  async function pullActiveSite() {
    if (!activeSite) {
      setScreen('sites');
      return;
    }
    if (!githubToken) {
      notify('info', 'Connect GitHub first, then pull.');
      setScreen('github');
      return;
    }
    setPulling(true);
    try {
      const result = await githubAdapter.pullSite(githubToken, activeSite);
      setPulledBySite((prev) => ({ ...prev, [activeSite.id]: result }));
      const first = sortFiles(result.files).find((f) => isHtmlPage(f.path)) ?? result.files[0];
      setSelectedPath((prev) =>
        result.files.some((f) => f.path === prev) ? prev : (first?.path ?? ''),
      );
      setConflict(null);
      const draftCount = Object.keys(dirtyBySite[activeSite.id] ?? {}).length;
      notify(
        'success',
        `Pulled ${activeSite.owner}/${activeSite.repo}@${activeSite.branch} at ${shortSha(result.headSha)} (${result.files.length} files).` +
          (draftCount > 0 ? ` Your ${draftCount} local draft change${draftCount === 1 ? '' : 's'} were kept.` : ''),
      );
    } catch (err) {
      notify('error', `Pull failed: ${errorMessage(err)}`);
    } finally {
      setPulling(false);
    }
  }

  function editFile(path: string, content: string) {
    if (!activeSite) return;
    const original = pulled?.files.find((f) => f.path === path)?.content;
    setDirtyBySite((prev) => {
      const siteDirty = { ...(prev[activeSite.id] ?? {}) };
      if (original !== undefined && content === original) delete siteDirty[path];
      else siteDirty[path] = content;
      void storageAdapter.saveDraft(activeSite.id, siteDirty);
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

  async function openPush() {
    if (!activeSite || dirtyCount === 0) return;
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
      const files = Object.entries(dirty).map(([path, content]) => ({ path, content }));
      const result = await githubAdapter.atomicPush(githubToken, activeSite, files, message, pulled);

      // Reflect the push locally: pushed content becomes the new base.
      setPulledBySite((prev) => {
        const current = prev[activeSite.id];
        if (!current) return prev;
        const byPath = new Map(current.files.map((f) => [f.path, f]));
        for (const file of files) byPath.set(file.path, { ...byPath.get(file.path), ...file });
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
      notify('info', 'Pull a site and select a page in the Editor first.');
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
    if (!selectedPath) {
      notify('info', 'Select a page in the Editor first.');
      return;
    }
    editFile(selectedPath, html);
    setScreen('editor');
    notify('success', `AI HTML applied to ${selectedPath} draft — check Editor → Preview before pushing.`);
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
          ia: iaSession ? 'ok' : 'off',
          ai: settings.ai.endpoint && settings.ai.model ? 'ok' : settings.ai.endpoint ? 'warn' : 'off',
        }}
        dirtyCount={dirtyCount}
        pulling={pulling}
        canPush={Boolean(activeSite && dirtyCount > 0)}
        onPull={() => void pullActiveSite()}
        onPush={() => void openPush()}
        onNavigate={setScreen}
      />
      <div className="app-body">
        <Sidebar screen={screen} onNavigate={setScreen} dirtyCount={dirtyCount} />
        <main id="main" className="app-main" tabIndex={-1}>
          {!loaded ? (
            <p className="loading-note" role="status">
              Loading StanPress Beyond…
            </p>
          ) : null}

          {screen === 'editor' ? (
            <EditorScreen
              site={activeSite}
              pulled={pulled}
              dirty={dirty}
              selectedPath={selectedPath}
              onSelectPath={setSelectedPath}
              onEdit={editFile}
              onPull={() => void pullActiveSite()}
              pulling={pulling}
              conflict={conflict}
              githubConnected={Boolean(githubUser)}
              onOpenPush={() => void openPush()}
              onNavigate={setScreen}
              notify={notify}
            />
          ) : null}

          {screen === 'sites' ? (
            <SitesScreen
              sites={sites}
              activeSiteId={activeSite?.id ?? ''}
              repos={repos}
              reposLoading={reposLoading}
              githubConnected={Boolean(githubUser)}
              onSave={saveSite}
              onDelete={deleteSite}
              onSelect={setActiveSiteId}
              onLoadRepos={() => void loadRepos()}
              onLoadBranches={loadBranches}
              onNavigate={setScreen}
              notify={notify}
            />
          ) : null}

          {screen === 'github' ? (
            <GitHubScreen
              clientId={settings.githubClientId}
              onClientIdChange={(githubClientId) => setSettings((s) => ({ ...s, githubClientId }))}
              user={githubUser}
              onConnected={handleGitHubConnected}
              onDisconnect={handleGitHubDisconnect}
              notify={notify}
            />
          ) : null}

          {screen === 'media' ? (
            <MediaScreen
              session={iaSession}
              onConnected={setIaSession}
              onDisconnect={() => setIaSession(null)}
              email={settings.iaEmail}
              onEmailChange={(iaEmail) => setSettings((s) => ({ ...s, iaEmail }))}
              selectedPath={selectedPath}
              canInsert={Boolean(activeSite && pulled && selectedPath)}
              onInsertEmbed={insertEmbed}
              notify={notify}
            />
          ) : null}

          {screen === 'ai' ? (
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

          {screen === 'settings' ? (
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
        />
      ) : null}

      <Toasts
        toasts={toasts}
        dismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </div>
  );
}

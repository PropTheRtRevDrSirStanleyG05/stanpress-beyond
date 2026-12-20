import { useEffect, useMemo, useRef, useState } from 'react';
import {
  bootPlaygroundAdapter,
  sortFiles,
  transformAdapter,
  type IaSession,
  type PlaygroundHandle,
} from './libAdapter';
import {
  handleIaBridgeRequest,
  isAllowedIaBridgeOrigin,
  isIaBridgeRequest,
} from '../lib/iaBrowse';
import {
  errorMessage,
  isHtmlPage,
  shortSha,
  type PulledSite,
  type Screen,
  type UiSite,
} from './model';
import { IconExitFullscreen, IconFullscreen, IconPull, IconPush } from './icons';
import {
  enterFullscreen,
  exitFullscreen,
  isElementFullscreen,
  toggleTarget,
  type FullscreenMode,
} from '../lib/fullscreen';
import { Banner, EmptyState, Spinner } from './ui';

type EditorTab = 'gutenberg' | 'html' | 'preview' | 'blocks';
type BootState = 'idle' | 'booting' | 'ready' | 'error';

export function EditorScreen({
  site,
  pulled,
  dirty,
  selectedPath,
  onSelectPath,
  onEdit,
  onPull,
  pulling,
  conflict,
  githubConnected,
  iaSession,
  iaEmail,
  onOpenPush,
  onExportZip,
  onExportFolder,
  onNavigate,
  notify,
  onToggleStanpressAi,
  onStanpressAiPersona,
  onStanpressAiIdentity,
}: {
  site: UiSite | null;
  pulled: PulledSite | null;
  dirty: Record<string, string>;
  selectedPath: string;
  onSelectPath: (path: string) => void;
  onEdit: (path: string, content: string) => void;
  onPull: () => void;
  pulling: boolean;
  conflict: string | null;
  githubConnected: boolean;
  /** IA account signed in host-side; keys never cross into WordPress. */
  iaSession: IaSession | null;
  iaEmail: string;
  onOpenPush: () => void;
  onExportZip: () => void;
  onExportFolder: () => void;
  onNavigate: (screen: Screen) => void;
  notify: (kind: 'success' | 'error' | 'info', message: string) => void;
  onToggleStanpressAi: (enabled: boolean) => void;
  /** Persona name/voice for Orion-Synthexis on this site (blank name
   * = its original name, Orion-Synthexis). Wired into export. */
  onStanpressAiPersona: (personaName: string, personaVoice: string) => void;
  /** Developer identity defaults (SOUL/MEMORY/PERSONALITY). Blank =
   * knowledge-pack/SOUL.md etc. in the site, then built-in templates.
   * Visitors override locally in the harness; never harvested. */
  onStanpressAiIdentity: (identity: {
    soulMd?: string; memoryMd?: string; personalityMd?: string;
  }) => void;
}) {
  const [tab, setTab] = useState<EditorTab>('gutenberg');
  const [boot, setBoot] = useState<BootState>('idle');
  const [bootError, setBootError] = useState('');
  const [blocksText, setBlocksText] = useState<string | null>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<PlaygroundHandle | null>(null);
  const [fullscreenMode, setFullscreenMode] = useState<FullscreenMode>('off');
  const [fileFilter, setFileFilter] = useState('');
  const fullscreenActive = fullscreenMode !== 'off';

  const files = useMemo(() => (pulled ? sortFiles(pulled.files) : []), [pulled]);
  const pages = useMemo(() => files.filter((f) => isHtmlPage(f.path)), [files]);
  const selected = files.find((f) => f.path === selectedPath) ?? pages[0] ?? files[0];
  const currentContent = selected ? (dirty[selected.path] ?? selected.content) : '';
  const dirtyCount = Object.keys(dirty).length;

  // Keep the blocks view in sync when the page (or its HTML) changes,
  // unless the user is actively editing blocks.
  useEffect(() => {
    setBlocksText(null);
  }, [selected?.path]);

  useEffect(() => {
    return () => {
      handleRef.current?.dispose?.();
      handleRef.current = null;
    };
  }, []);

  // Keep state in sync when the user exits true fullscreen with Esc
  // or the WebView chrome, so the button label never lies.
  useEffect(() => {
    function onFullscreenChange() {
      if (!isElementFullscreen(document, wrapRef.current)) {
        setFullscreenMode((mode) => (mode === 'fullscreen' ? 'off' : mode));
      }
    }
    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('webkitfullscreenchange', onFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', onFullscreenChange);
    };
  }, []);

  // Internet Archive media-browser bridge: the WP media modal's
  // "Internet Archive" tab (core overlay JS) asks the host to list the
  // signed-in account's uploads/files. The host makes the IA requests
  // with the stored keys and replies with metadata + public hotlink
  // URLs only — keys never enter the WordPress page. Only the bundled
  // Playground loopback origin (or the booted remote's origin in dev)
  // may talk to this bridge.
  const iaAccountRef = useRef({ iaSession, iaEmail });
  iaAccountRef.current = { iaSession, iaEmail };
  useEffect(() => {
    function onMessage(event: MessageEvent) {
      if (!isIaBridgeRequest(event.data)) return;
      const extraOrigins: string[] = [];
      const remoteUrl = handleRef.current?.remoteUrl;
      if (remoteUrl) {
        try {
          extraOrigins.push(new URL(remoteUrl).origin);
        } catch {
          /* ignore malformed remote URL */
        }
      }
      if (!isAllowedIaBridgeOrigin(event.origin, extraOrigins)) return;
      const { iaSession: session, iaEmail: email } = iaAccountRef.current;
      void handleIaBridgeRequest(
        event.data,
        // Signed in means a live host session; a remembered email alone
        // (after Disconnect) must show the sign-in state in the tab.
        session
          ? { keys: session.keys, email: email || session.email, screenname: session.keys.screenname }
          : null,
        { onOpenMediaScreen: () => onNavigate('media') },
      ).then((response) => {
        const target = event.source as Window | null;
        target?.postMessage(response, event.origin);
      });
    }
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [onNavigate]);

  // Leaving the Gutenberg tab ends maximized mode (true fullscreen is
  // exited by the browser when its element unmounts).
  useEffect(() => {
    if (tab !== 'gutenberg') setFullscreenMode((mode) => (mode === 'maximized' ? 'off' : mode));
  }, [tab]);

  async function toggleFullscreen() {
    if (toggleTarget(fullscreenMode) === 'exit') {
      await exitFullscreen(document);
      setFullscreenMode('off');
      return;
    }
    const mode = await enterFullscreen(wrapRef.current);
    setFullscreenMode(mode);
    if (mode === 'maximized') {
      notify(
        'info',
        'This WebView does not support true fullscreen, so the WordPress editor is maximized to fill the window instead. Press Exit full screen to return.',
      );
    }
  }

  async function bootEditor() {
    const iframe = iframeRef.current;
    if (!iframe) return;
    setBoot('booting');
    setBootError('');
    try {
      handleRef.current?.dispose?.();
      const handle = await bootPlaygroundAdapter(iframe, {
        siteName: site?.name,
        pagePath: selected?.path,
      });
      handleRef.current = handle;
      setBoot('ready');
      notify('success', `WordPress Playground / Gutenberg is ready (${handle.remoteUrl}).`);
    } catch (err) {
      setBoot('error');
      setBootError(errorMessage(err));
    }
  }

  /** Gutenberg edits only count after Import — guard publish/export. */
  async function guardPublish(action: () => void) {
    if (boot === 'ready') {
      const choice = window.confirm(
        'Edits made in the visual editor (Gutenberg) only count after “Import into draft”.\n\nOK = import them now, then continue. Cancel = continue without those edits.',
      );
      if (choice) await importFromGutenberg();
    }
    action();
  }

  async function importFromGutenberg() {
    if (!selected) return;
    try {
      const html = await handleRef.current?.exportHtml?.();
      if (!html) {
        notify('info', 'Playground did not hand back page HTML yet. Edit in Gutenberg, then try Import again — or use the HTML tab.');
        return;
      }
      onEdit(selected.path, html);
      notify('success', `Imported Gutenberg content into ${selected.path} as a local draft.`);
    } catch (err) {
      notify('error', `Import from Gutenberg failed: ${errorMessage(err)}`);
    }
  }

  if (!site) {
    return (
      <section className="screen" aria-labelledby="editor-heading">
        <h1 id="editor-heading">Editor</h1>
        <EmptyState title="No site selected">
          <p>Open a local folder or .zip — no GitHub needed — or add a GitHub site, then edit its pages here in Gutenberg.</p>
          <button type="button" className="btn btn-primary" onClick={() => onNavigate('sites')}>
            Add a site
          </button>
        </EmptyState>
      </section>
    );
  }

  return (
    <section className="screen screen-editor" aria-labelledby="editor-heading">
      <div className="screen-head">
        <div>
          <h1 id="editor-heading">Editor — {site.name}</h1>
          <p className="screen-sub">
            {site.kind === 'local' ? `Local site · ${site.localSource ?? 'on this device'} · no GitHub needed` : `${site.owner}/${site.repo} · branch ${site.branch}`}
            {pulled ? (
              <>
                {' · pulled '}
                {new Date(pulled.pulledAt).toLocaleTimeString()}
                {' · version '}
                <code title={pulled.headSha}>{shortSha(pulled.headSha)}</code>
              </>
            ) : (
              site.kind === 'local' ? ' · saved on this device' : ' · not pulled yet — pull to load its pages'
            )}
            {dirtyCount > 0
              ? ` · ${dirtyCount} file${dirtyCount === 1 ? '' : 's'} with unpublished changes`
              : pulled
                ? ' · no unpublished changes'
                : ''}
          </p>
        </div>
        <div className="screen-head-actions">
          <details className="orion-details"><summary>Orion-Synthexis AI for visitors (optional)</summary><p className="field-hint">Adds a chat page + per-page chat box when you export/publish. Off = nothing added. It runs locally in each visitor's browser: their personal Knowledge Packs and chats stay on their device — your website never harvests them to improve this AI or to help build other AI.</p><label className="check" title="Optional Orion-Synthexis plugin: export includes the client-side AI chat page, per-page chat box and a knowledge pack built from the whole site plus knowledge-pack/. Activate the Orion-Synthexis (StanPress AI) plugin in WordPress for editor assistance. Off = zero footprint.">
            <input
              type="checkbox"
              checked={Boolean(site.stanpressAi?.enabled)}
              onChange={(e) => onToggleStanpressAi(e.target.checked)}
            />{' '}
            Orion-Synthexis
          </label>
          {site.stanpressAi?.enabled ? (
            <span className="persona-fields">
              <label className="persona-field">
                <span>AI name</span>
                <input
                  type="text"
                  maxLength={80}
                  placeholder="Orion-Synthexis"
                  aria-label="Orion-Synthexis persona name (blank keeps its original name)"
                  value={site.stanpressAi.personaName ?? ''}
                  onChange={(e) => onStanpressAiPersona(
                    e.target.value, site.stanpressAi?.personaVoice ?? '')}
                />
              </label>
              <label className="persona-field">
                <span>Voice / style</span>
                <input
                  type="text"
                  maxLength={500}
                  placeholder="e.g. Warm, brief, plain-spoken"
                  aria-label="Orion-Synthexis persona voice or style"
                  value={site.stanpressAi.personaVoice ?? ''}
                  onChange={(e) => onStanpressAiPersona(
                    site.stanpressAi?.personaName ?? '', e.target.value)}
                />
              </label>

              {([
                ['soulMd', 'SOUL.md — who the AI is (purpose, values, voice)'],
                ['memoryMd', 'MEMORY.md — durable facts & preferences it starts with'],
                ['personalityMd', 'PERSONALITY.md — tone & style traits'],
              ] as const).map(([key, label]) => (
                <label className="persona-field" key={key}>
                  <span>{label}</span>
                  <textarea
                    rows={6}
                    maxLength={20000}
                    placeholder="Blank = knowledge-pack file in your site, then the built-in template. Visitors can override locally in the harness — their versions stay on their device and are never harvested."
                    aria-label={`Orion-Synthexis ${label}`}
                    value={site.stanpressAi?.[key] ?? ''}
                    onChange={(e) => onStanpressAiIdentity({
                      soulMd: site.stanpressAi?.soulMd,
                      memoryMd: site.stanpressAi?.memoryMd,
                      personalityMd: site.stanpressAi?.personalityMd,
                      [key]: e.target.value,
                    })}
                  />
                  <input
                    type="file"
                    accept=".md,.markdown,.txt"
                    aria-label={`Import ${label} from a file`}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      void file.text().then((text) => onStanpressAiIdentity({
                        soulMd: site.stanpressAi?.soulMd,
                        memoryMd: site.stanpressAi?.memoryMd,
                        personalityMd: site.stanpressAi?.personalityMd,
                        [key]: text.slice(0, 20000),
                      }));
                      e.target.value = '';
                    }}
                  />
                </label>
              ))}
            </span>
          ) : null}
          </details>
          {site.kind === 'local' ? (
            <>
              <button type="button" className="btn btn-ghost" onClick={() => void guardPublish(onExportFolder)} disabled={!pulled}>
                Save to folder
              </button>
              <button type="button" className="btn btn-primary" onClick={() => void guardPublish(onExportZip)} disabled={!pulled}>
                <IconPush size={16} /> Export .zip{dirtyCount > 0 ? ` (${dirtyCount} changed)` : ''}
              </button>
            </>
          ) : (
            <>
              <button type="button" className="btn btn-ghost" onClick={onPull} disabled={pulling}>
                <IconPull size={16} /> {pulling ? 'Pulling…' : pulled ? 'Pull latest' : 'Pull site'}
              </button>
              <button type="button" className="btn btn-primary" onClick={() => void guardPublish(onOpenPush)} disabled={dirtyCount === 0 && boot !== 'ready'} title={dirtyCount === 0 ? 'Make a change first — visual-editor edits count after Import into draft' : undefined}>
                <IconPush size={16} /> Review &amp; push{dirtyCount > 0 ? ` (${dirtyCount})` : ''}
              </button>
            </>
          )}
        </div>
      </div>

      {conflict ? (
        <Banner kind="warn" title="GitHub has a newer version than the one you pulled">
          <p>{conflict}</p>
          <p>
            Next step: press “Pull latest” above, check your pages still look right, then push. Your local draft
            is kept while you pull, and pushing is paused until then so nothing newer gets overwritten.
          </p>
          <div className="row-actions">
            <button type="button" className="btn btn-small" onClick={onPull} disabled={pulling}>
              <IconPull size={15} /> {pulling ? 'Pulling…' : 'Pull latest now'}
            </button>
          </div>
        </Banner>
      ) : null}

      {site.kind !== 'local' && !githubConnected ? (
        <Banner kind="info" title="GitHub is not connected yet">
          <p>
            Your static sites live in GitHub repos, so pulling a site and pushing your changes need GitHub sign-in.
            It takes one short code — no password touches StanPress.{' '}
            <button type="button" className="link-btn" onClick={() => onNavigate('github')}>
              Connect GitHub
            </button>
          </p>
        </Banner>
      ) : null}

      {!pulled && site.kind === 'local' ? (
        <EmptyState title="Local site files not found on this device">
          <p>
            StanPress could not reload this local site’s saved files (browser storage may have been cleared).
            Import the folder or .zip again from Sites — your original files are untouched.
          </p>
          <button type="button" className="btn btn-primary" onClick={() => onNavigate('sites')}>
            Import again
          </button>
        </EmptyState>
      ) : !pulled ? (
        <EmptyState title="Pull before you edit">
          <p>
            StanPress always edits from a fresh pull, so you never overwrite someone else&apos;s change by
            accident. Pull <strong>{site.owner}/{site.repo}@{site.branch}</strong> to load its pages.
          </p>
          <button type="button" className="btn btn-primary" onClick={onPull} disabled={pulling}>
            <IconPull size={16} /> {pulling ? 'Pulling…' : 'Pull site now'}
          </button>
        </EmptyState>
      ) : (
        <div className="editor-layout">
          <aside className="page-list" aria-label="Files in this site">
            <h2>Files</h2>
            {files.length > 15 ? (<input type="search" aria-label="Filter files" placeholder="Filter files…" value={fileFilter} onChange={(e) => setFileFilter(e.target.value)} />) : null}
            <ul>
              {files.filter((f) => !fileFilter || f.path.toLowerCase().includes(fileFilter.toLowerCase())).map((file) => {
                const isDirty = file.path in dirty;
                const isSelected = selected?.path === file.path;
                return (
                  <li key={file.path}>
                    <button
                      type="button"
                      className={isSelected ? 'page-item active' : 'page-item'}
                      aria-current={isSelected ? 'true' : undefined}
                      onClick={() => onSelectPath(file.path)}
                    >
                      <span className="page-path">{file.path}</span>
                      {isDirty ? <span className="tag tag-warn">changed</span> : null}
                      {!isHtmlPage(file.path) ? <span className="tag">asset</span> : null}
                    </button>
                  </li>
                );
              })}
            </ul>
            <p className="page-list-note">
              {pages.length} HTML page{pages.length === 1 ? '' : 's'} · {files.length} files total
            </p>
          </aside>

          <div className="editor-main">
            <div className="tabs" role="tablist" aria-label="Editor views">
              {(
                [
                  ['gutenberg', 'Visual editor'],
                  ['html', 'Code (HTML)'],
                  ['preview', 'Preview'],
                  ['blocks', 'Blocks (advanced)'],
                ] as Array<[EditorTab, string]>
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  role="tab"
                  aria-selected={tab === value}
                  className={tab === value ? 'tab active' : 'tab'}
                  onClick={() => setTab(value)}
                >
                  {label}
                </button>
              ))}
              {selected && selected.path in dirty ? (
                <>
                  <span className="editor-dirty-note">Draft changes saved on this device</span>
                  <button type="button" className="btn btn-small btn-ghost"
                    onClick={() => { if (window.confirm(`Undo all draft changes to ${selected.path}? This cannot be undone.`)) onEdit(selected.path, selected.content); }}>
                    Revert this page
                  </button>
                </>
              ) : null}
            </div>

            {tab === 'gutenberg' ? (
              <div
                ref={wrapRef}
                className={
                  fullscreenMode === 'maximized'
                    ? 'playground-wrap playground-maximized'
                    : 'playground-wrap'
                }
              >
                {fullscreenActive ? (
                  <button
                    type="button"
                    className="btn btn-small playground-exit-fullscreen"
                    onClick={toggleFullscreen}
                    aria-label="Exit full screen WordPress editor"
                    aria-pressed="true"
                    title="Exit full screen (Esc)"
                  >
                    <IconExitFullscreen size={15} /> Exit full screen
                  </button>
                ) : null}
                <p className="steps-strip" aria-label="Visual editor steps">
                  <strong>1</strong> Start editor <span aria-hidden="true">→</span> <strong>2</strong> Edit visually{' '}
                  <span aria-hidden="true">→</span> <strong>3</strong> Import into draft (required before export/publish)
                </p>
                <div className="playground-bar">
                  <span role="status" aria-live="polite">
                    {boot === 'idle' && 'Visual editor not started yet. First start can take up to a minute — it runs on this device, offline.'}
                    {boot === 'booting' && <Spinner label="Booting bundled WordPress Playground (offline)…" />}
                    {boot === 'ready' &&
                      'Visual editor ready. Edit there, then press Import into draft — export/publish uses the draft.'}
                    {boot === 'error' && 'Playground failed to boot.'}
                  </span>
                  <span className="playground-actions">
                    <button type="button" className={boot === 'ready' ? 'btn btn-small' : 'btn btn-primary'} disabled={boot === 'booting'}
                      onClick={() => { if (boot !== 'ready' || window.confirm('Reload the page in the visual editor? Edits not yet imported into your draft will be lost.')) void bootEditor(); }}>
                      {boot === 'ready' ? 'Reload page in visual editor' : boot === 'error' ? 'Try starting again' : 'Start visual editor'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-small btn-primary"
                      onClick={importFromGutenberg}
                      disabled={boot !== 'ready' || !selected}
                    >
                      Import into draft
                    </button>
                    <button
                      type="button"
                      className="btn btn-small"
                      onClick={toggleFullscreen}
                      aria-label={
                        fullscreenActive
                          ? 'Exit full screen WordPress editor'
                          : 'Show WordPress editor full screen'
                      }
                      aria-pressed={fullscreenActive}
                      title={fullscreenActive ? 'Exit full screen (Esc)' : 'Full screen WordPress editor'}
                    >
                      {fullscreenActive ? <IconExitFullscreen size={15} /> : <IconFullscreen size={15} />}{' '}
                      {fullscreenActive ? 'Exit full screen' : 'Full screen'}
                    </button>
                  </span>
                </div>
                {boot === 'error' ? (
                  <Banner kind="error" title="Could not boot WordPress Playground">
                    <p>{bootError}</p>
                    <p>You can still edit the HTML source tab and push — Gutenberg is an editor, not a requirement.</p>
                  </Banner>
                ) : null}
                <iframe
                  ref={iframeRef}
                  className="playground-frame"
                  title={`WordPress Playground Gutenberg editor for ${site.name}`}
                  sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals"
                />
              </div>
            ) : null}

            {tab === 'html' && selected?.base64 ? (
              <EmptyState title="Binary file">
                <p>
                  {selected.path} is a binary asset (image, font, or media). It is kept byte-for-byte and
                  included when you export — there is no text to edit here.
                </p>
              </EmptyState>
            ) : tab === 'html' && selected ? (
              <div className="source-wrap">
                <label className="sr-only" htmlFor="html-source">
                  HTML source of {selected.path}
                </label>
                <textarea
                  id="html-source"
                  className="code-editor"
                  value={currentContent}
                  spellCheck={false}
                  onChange={(e) => onEdit(selected.path, e.target.value)}
                />
                <p className="field-hint">
                  {site.kind === 'local' ? 'Editing here updates your local draft immediately. Export a .zip or save to a folder when ready — nothing is uploaded.' : 'Editing here updates your local draft immediately. Nothing reaches GitHub until you review and push.'}
                </p>
              </div>
            ) : null}

            {tab === 'preview' && selected ? (
              <>
              <p className="field-hint">Preview shows this page on its own — linked styles and images may not appear here. The exported site includes them.</p>
              <iframe
                className="preview-frame"
                title={`Preview of ${selected.path}`}
                sandbox=""
                srcDoc={currentContent}
              />
              </>
            ) : null}

            {tab === 'blocks' && selected ? (
              <BlocksView
                html={currentContent}
                blocksText={blocksText}
                onBlocksChange={setBlocksText}
                onApply={(html) => {
                  onEdit(selected.path, html);
                  notify('success', `Blocks converted back to HTML in ${selected.path}.`);
                }}
                notify={notify}
              />
            ) : null}
          </div>
        </div>
      )}
    </section>
  );
}

function BlocksView({
  html,
  blocksText,
  onBlocksChange,
  onApply,
  notify,
}: {
  html: string;
  blocksText: string | null;
  onBlocksChange: (value: string | null) => void;
  onApply: (html: string) => void;
  notify: (kind: 'success' | 'error' | 'info', message: string) => void;
}) {
  const generated = useMemo(() => transformAdapter.htmlToBlocks(html), [html]);
  const value = blocksText ?? generated ?? '';

  if (generated === null && blocksText === null) {
    return (
      <EmptyState title="Block transform not available yet">
        <p>
          The HTML-to-blocks transform from the core library has not landed, so this view cannot be generated.
          Gutenberg and HTML source editing still work.
        </p>
      </EmptyState>
    );
  }

  return (
    <div className="source-wrap">
      <label className="sr-only" htmlFor="blocks-source">
        Gutenberg block markup for this page
      </label>
      <textarea
        id="blocks-source"
        className="code-editor"
        value={value}
        spellCheck={false}
        onChange={(e) => onBlocksChange(e.target.value)}
      />
      <div className="row-actions">
        <button
          type="button"
          className="btn btn-small"
          onClick={() => {
            const converted = transformAdapter.reconstructEditedPage(html, value) ?? transformAdapter.blocksToHtml(value);
            if (converted === null) {
              notify('error', 'Blocks-to-HTML transform is not available yet.');
              return;
            }
            onApply(converted);
          }}
        >
          Apply blocks as HTML
        </button>
        <button type="button" className="btn btn-small btn-ghost" onClick={() => onBlocksChange(null)}>
          Regenerate from HTML
        </button>
      </div>
    </div>
  );
}

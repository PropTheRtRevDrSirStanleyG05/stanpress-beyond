import { useEffect, useMemo, useRef, useState } from 'react';
import {
  bootPlaygroundAdapter,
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

type BootState = 'idle' | 'booting' | 'importing' | 'ready' | 'boot-error' | 'import-error' | 'cancelled';
interface ImportProgressUi {
  phase: string; donePages: number; totalPages: number;
  batch: number; batches: number; attempt?: number;
}


type AiMirror = NonNullable<UiSite['stanpressAi']>;

/** WP option values may be booleans, 0/1, or 'false'/'0' strings
 * (restored/hand-edited profiles): 'false' is OFF, never truthy-on. */
function aiBool(value: unknown, fallback: boolean): boolean {
  if (value === undefined || value === null) return fallback;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) && value !== 0;
  if (typeof value === 'string') {
    const v = value.trim().toLowerCase();
    if (['false', '0', 'no', 'off', ''].includes(v)) return false;
    if (['true', '1', 'yes', 'on'].includes(v)) return true;
  }
  return fallback;
}
function aiNum(value: unknown, fallback: number): number {
  const n = typeof value === 'number' ? value
    : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
  return Number.isFinite(n) ? n : fallback;
}
function aiStr(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** Map the live WP stanpress_ai_settings option to the host mirror.
 * Every Plugins toggle is carried, including the frontier seven and
 * site_name — dropping any here silently reverts it on publish. */
export function mapAiSettings(ai: Record<string, unknown>): AiMirror {
  const st = (ai.settings ?? {}) as Record<string, unknown>;
  return {
    enabled: aiBool(ai.pluginActive, false) && aiBool(st.enabled, true),
    chatPage: aiBool(st.chat_page, true), widget: aiBool(st.widget, true),
    siteName: aiStr(st.site_name).slice(0, 200),
    personaName: aiStr(st.persona_name),
    personaVoice: aiStr(st.persona_voice),
    soulMd: aiStr(st.soul_md),
    memoryMd: aiStr(st.memory_md),
    personalityMd: aiStr(st.personality_md),
    chimeraEnabled: aiBool(st.chimera_enabled, true),
    chimeraMode: aiStr(st.chimera_mode) || 'mal',
    jepaEnabled: aiBool(st.jepa_enabled, true),
    calculatorGroundingEnabled: aiBool(st.calculator_grounding_enabled, true),
    reasoningPreset: aiStr(st.reasoning_preset) || '1b',
    sleepConsolidationEnabled: aiBool(st.sleep_consolidation_enabled, true),
    uncertaintyRouterEnabled: aiBool(st.uncertainty_router_enabled, true),
    escalationEnabled: aiBool(st.escalation_enabled, false),
    escalationUrl: aiStr(st.escalation_url),
    proofTraceEnabled: aiBool(st.proof_trace_enabled, true),
    codeVerificationEnabled: aiBool(st.code_verification_enabled, true),
    codeVerifyEnabled: aiBool(st.code_verify_enabled, true),
    codeVerifyMaxMs: aiNum(st.code_verify_max_ms, 5000),
    multihopEnabled: aiBool(st.multihop_enabled, true),
    skillLibraryEnabled: aiBool(st.skill_library_enabled, true),
    frontierTrainingEnabled: aiBool(st.frontier_training_enabled, true),
    failureCurriculumEnabled: aiBool(st.failure_curriculum_enabled, true),
    selfConsistencyEnabled: aiBool(st.self_consistency_enabled, true),
    citationVerifierEnabled: aiBool(st.citation_verifier_enabled, true),
    goldenRegressionEnabled: aiBool(st.golden_regression_enabled, true),
    redTeamEnabled: aiBool(st.red_team_enabled, true),
    proofCheckerEnabled: aiBool(st.proof_checker_enabled, true),
    provenanceManifestEnabled: aiBool(st.provenance_manifest_enabled, true),
    diagnosticsEnabled: aiBool(st.diagnostics_enabled, true),
    multilingualEnabled: aiBool(st.multilingual_enabled, true),
    accessibilityEnabled: aiBool(st.accessibility_enabled, true),
    webgpuEnabled: aiBool(st.webgpu_enabled, true),
    errorTaxonomyEnabled: aiBool(st.error_taxonomy_enabled, true),
    knowledgeCoverageEnabled: aiBool(st.knowledge_coverage_enabled, true),
    hierarchicalMemoryEnabled: aiBool(st.hierarchical_memory_enabled, true),
    repoCodingEnabled: aiBool(st.repo_coding_enabled, true),
    multimodalEnabled: aiBool(st.multimodal_enabled, true),
    weightEditorEnabled: aiBool(st.weight_editor_enabled, true),
    weightEditorMaxEvaluations: aiNum(st.weight_editor_max_evaluations, 240),
    weightEditorMaxMs: aiNum(st.weight_editor_max_ms, 8000),
    weightEditorMaxDelta: aiNum(st.weight_editor_max_delta, 1.0),
    chimeraWeightEditorEnabled: aiBool(st.chimera_weight_editor_enabled, true),
    chimeraWeightBranchBudget: aiNum(st.chimera_weight_branch_budget, 0.35),
    chimeraWeightMaxCoordinatesPerBranch: aiNum(st.chimera_weight_max_coordinates_per_branch, 512),
  };
}

export function EditorScreen({
  site, pulled, dirty, onEdit, onPull, pulling, conflict, githubConnected,
  iaSession, iaEmail, onOpenPush, onExportZip, onExportFolder, onNavigate, notify, onStanpressAiSync,
}: {
  site: UiSite | null;
  pulled: PulledSite | null;
  dirty: Record<string, string>;
  onEdit: (path: string, content: string) => void;
  onPull: () => void;
  pulling: boolean;
  conflict: string | null;
  githubConnected: boolean;
  iaSession: IaSession | null;
  iaEmail: string;
  onOpenPush: (ai?: NonNullable<UiSite['stanpressAi']>) => void;
  onExportZip: (ai?: NonNullable<UiSite['stanpressAi']>) => void;
  onExportFolder: (ai?: NonNullable<UiSite['stanpressAi']>) => void;
  onNavigate: (screen: Screen) => void;
  notify: (kind: 'success' | 'error' | 'info', message: string) => void;
  onStanpressAiSync: (ai: NonNullable<UiSite['stanpressAi']>) => void;
}) {
  const [boot, setBoot] = useState<BootState>('idle');
  const [bootError, setBootError] = useState('');
  const [imported, setImported] = useState(0);
  const [styleNote, setStyleNote] = useState('');
  const [settingsNote, setSettingsNote] = useState('');
  const [authorsNote, setAuthorsNote] = useState('');
  // Settings profile in repo on publish (default) vs device-only cache.
  const [settingsInRepo, setSettingsInRepo] = useState<boolean>(() => {
    try { return localStorage.getItem('stanpress-beyond:settings-in-repo') !== '0'; }
    catch { return true; }
  });
  const [inventory, setInventory] = useState<Array<{kind:string;slug:string;status:string;note?:string;detail?:string}>>([]);
  const [importProgress, setImportProgress] = useState<ImportProgressUi | null>(null);
  const importAbortRef = useRef<AbortController | null>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<PlaygroundHandle | null>(null);
  const bootedForRef = useRef('');
  const [fullscreenMode, setFullscreenMode] = useState<FullscreenMode>('off');
  const fullscreenActive = fullscreenMode !== 'off';
  const dirtyCount = Object.keys(dirty).length;
  const pageCount = useMemo(
    () => (pulled ? pulled.files.filter((f) => isHtmlPage(f.path) && !f.base64).length : 0),
    [pulled],
  );

  useEffect(() => () => { handleRef.current?.dispose?.(); handleRef.current = null; }, []);
  useEffect(() => {
    function onFs() {
      if (!isElementFullscreen(document, wrapRef.current))
        setFullscreenMode((m) => (m === 'fullscreen' ? 'off' : m));
    }
    document.addEventListener('fullscreenchange', onFs);
    document.addEventListener('webkitfullscreenchange', onFs);
    return () => {
      document.removeEventListener('fullscreenchange', onFs);
      document.removeEventListener('webkitfullscreenchange', onFs);
    };
  }, []);

  const iaAccountRef = useRef({ iaSession, iaEmail });
  iaAccountRef.current = { iaSession, iaEmail };
  useEffect(() => {
    function onMessage(event: MessageEvent) {
      if (!isIaBridgeRequest(event.data)) return;
      const extra: string[] = [];
      try { if (handleRef.current?.remoteUrl) extra.push(new URL(handleRef.current.remoteUrl).origin); } catch { /* ignore */ }
      if (!isAllowedIaBridgeOrigin(event.origin, extra)) return;
      const { iaSession: session, iaEmail: email } = iaAccountRef.current;
      void handleIaBridgeRequest(event.data,
        session ? { keys: session.keys, email: email || session.email } : null,
        { onOpenMediaScreen: () => onNavigate('media') },
      ).then((r) => (event.source as Window | null)?.postMessage(r, event.origin));
    }
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [onNavigate]);

  async function toggleFullscreen() {
    if (toggleTarget(fullscreenMode) === 'exit') {
      await exitFullscreen(document); setFullscreenMode('off'); return;
    }
    const mode = await enterFullscreen(wrapRef.current);
    setFullscreenMode(mode);
    if (mode === 'maximized')
      notify('info', 'This WebView does not support true fullscreen, so the WordPress editor is maximized instead. Press Exit full screen to return.');
  }

  async function bootEditor() {
    const iframe = iframeRef.current;
    if (!iframe || !pulled) return;
    setBoot('booting'); setBootError(''); setImportProgress(null);
    const abort = new AbortController();
    importAbortRef.current = abort;
    try {
      handleRef.current?.dispose?.();
      const handle = await bootPlaygroundAdapter(iframe, {
        siteName: site?.name, files: pulled.files, dirty,
        importKey: `${site?.id ?? 'site'}:${pulled.headSha}`,
        inventory: pulled.detection ? {
          themes: pulled.detection.themes ?? [], plugins: pulled.detection.plugins ?? [],
          muPlugins: pulled.detection.muPlugins ?? [],
        } : undefined,
        importSignal: abort.signal,
        onImportProgress: (p) => setImportProgress(p),
        onBooted: () => setBoot('importing'),
      });
      handleRef.current = handle;
      setImported(handle.importedPages ?? 0);
      setStyleNote(handle.styleError
        ? `Site styling could not be reconstructed: ${handle.styleError}`
        : handle.styleSummary ?? '');
      setInventory(handle.inventory ?? []);
      setSettingsNote(handle.settingsError
        ? `Settings could not be restored: ${handle.settingsError}`
        : handle.settingsSummary ?? '');
      setAuthorsNote(handle.authorsError
        ? `Author profiles could not be imported: ${handle.authorsError}`
        : handle.authorsSummary ?? '');
      try {
        const ai = await handle.readAiSettings?.();
        if (ai) onStanpressAiSync(mapAiSettings(ai));
      } catch { /* mirror keeps last synced values */ }
      if (handle.importCancelled) setBoot('cancelled');
      else if (handle.importError) { setBoot('import-error'); setBootError(handle.importError); }
      else setBoot('ready');
    } catch (err) {
      // Only reaching here means WordPress itself failed to boot;
      // import failures return on the handle (WP stays usable).
      setBoot('boot-error'); setBootError(errorMessage(err));
    } finally { importAbortRef.current = null; }
  }

  /** Resume a failed/paused import in place — no WordPress reboot. */
  async function resumeImport() {
    const handle = handleRef.current;
    if (!handle?.resumeImport) { void bootEditor(); return; }
    setBoot('importing'); setBootError('');
    const abort = new AbortController();
    importAbortRef.current = abort;
    try {
      const n = await handle.resumeImport(abort.signal);
      setImported(n);
      setBoot('ready');
    } catch (err) {
      if (err instanceof Error && err.name === 'ImportCancelledError') setBoot('cancelled');
      else { setBoot('import-error'); setBootError(errorMessage(err)); }
    } finally { importAbortRef.current = null; }
  }

  // Auto-boot once per pulled version: the whole site opens inside
  // WordPress; there is no host file/page picker.
  useEffect(() => {
    if (!pulled || !site) return;
    const key = `${site.id}:${pulled.headSha}:${pulled.pulledAt}`;
    if (bootedForRef.current === key) return;
    bootedForRef.current = key;
    void bootEditor();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pulled, site?.id]);

  /** Pull WP edits into the draft automatically before publish/export.
   * AI settings are re-read from WordPress at this moment (not the
   * boot snapshot): toggles changed in Plugins since boot must be
   * what publish/export uses, and the fresh mirror is handed to the
   * action directly so stale React state cannot win. */
  async function syncThen(action: (ai?: AiMirror) => void) {
    let freshAi: AiMirror | undefined;
    if (boot === 'ready' && handleRef.current?.syncToDraft) {
      try {
        const changes = await handleRef.current.syncToDraft(settingsInRepo);
        const paths = Object.keys(changes);
        paths.forEach((p) => onEdit(p, changes[p]!));
        if (paths.length) notify('success', `Synced ${paths.length} edited page${paths.length === 1 ? '' : 's'} from WordPress into your draft.`);
      } catch (err) {
        notify('error', `Could not sync WordPress edits: ${errorMessage(err)}`);
        return;
      }
      try {
        const ai = await handleRef.current.readAiSettings?.();
        if (ai) {
          freshAi = mapAiSettings(ai);
          onStanpressAiSync(freshAi);
        }
      } catch { /* keep last synced mirror */ }
    }
    action(freshAi);
  }

  if (!site) {
    return (
      <section className="screen" aria-labelledby="editor-heading">
        <h1 id="editor-heading">Editor</h1>
        <EmptyState title="No site selected">
          <p>Open a local folder or .zip — no GitHub needed — or add a GitHub site. The whole site then opens inside the WordPress Editor.</p>
          <button type="button" className="btn btn-primary" onClick={() => onNavigate('sites')}>Add a site</button>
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
            {site.kind === 'local' ? `Local site · ${site.localSource ?? 'on this device'}` : `${site.owner}/${site.repo} · branch ${site.branch}`}
            {pulled ? <> · pulled {new Date(pulled.pulledAt).toLocaleTimeString()} · version <code title={pulled.headSha}>{shortSha(pulled.headSha)}</code> · {pageCount} pages in WordPress</> : site.kind === 'local' ? ' · saved on this device' : ' · not pulled yet'}
            {dirtyCount > 0 ? ` · ${dirtyCount} file${dirtyCount === 1 ? '' : 's'} with unpublished changes` : pulled ? ' · no unpublished changes' : ''}
          </p>
        </div>
        <div className="screen-head-actions">
          {site.kind === 'local' ? (
            <>
              <button type="button" className="btn btn-ghost" onClick={() => void syncThen(onExportFolder)} disabled={!pulled}>Save to folder</button>
              <button type="button" className="btn btn-primary" onClick={() => void syncThen(onExportZip)} disabled={!pulled}>
                <IconPush size={16} /> Export .zip{dirtyCount > 0 ? ` (${dirtyCount} changed)` : ''}
              </button>
            </>
          ) : (
            <>
              <button type="button" className="btn btn-ghost" onClick={onPull} disabled={pulling}>
                <IconPull size={16} /> {pulling ? 'Pulling…' : pulled ? 'Pull latest' : 'Pull site'}
              </button>
              <button type="button" className="btn btn-primary" onClick={() => void syncThen(onOpenPush)} disabled={!pulled}>
                <IconPush size={16} /> Review &amp; publish{dirtyCount > 0 ? ` (${dirtyCount})` : ''}
              </button>
            </>
          )}
          <button type="button" className="btn btn-ghost" onClick={toggleFullscreen} disabled={!pulled}
            aria-label={fullscreenActive ? 'Exit full screen WordPress editor' : 'Show WordPress editor full screen'}
            aria-pressed={fullscreenActive}>
            {fullscreenActive ? <IconExitFullscreen size={15} /> : <IconFullscreen size={15} />} {fullscreenActive ? 'Exit full screen' : 'Full screen'}
          </button>
        </div>
      </div>

      <details className="orion-details"><summary>Orion-Synthexis AI for visitors (optional) — {site.stanpressAi?.enabled ? 'on' : 'off'}</summary>
        <p className="field-hint">
          Managed inside WordPress at <strong>WordPress Admin → Plugins → Orion-Synthexis</strong> (same as standard
          WordPress). This panel only mirrors it: {site.stanpressAi?.enabled
            ? `on${site.stanpressAi.personaName ? ` · ${site.stanpressAi.personaName}` : ''}`
            : 'off — exports carry zero AI footprint'}.
          {site.stanpressAi?.personaName || 'Orion-Synthexis'} is an Educational AI Technology developed by
          STANBEYOND / The Stanley Garland Institute. It runs locally in each visitor&apos;s browser; their
          personal Knowledge Packs and chats stay on their device — your website never harvests them to
          improve this AI or to help build other AI.
        </p>
      </details>

      <details className="orion-details"><summary>Author profiles &amp; profile switching</summary>
        <p className="field-hint">
          {authorsNote || 'Author profiles detected in your export (archives, bylines, profile pictures) are imported as WordPress users. Switch who you are editing as — password-less, local Playground only — from the WordPress admin bar or Users screen; new posts default to the selected author. Profiles are preserved in .stanpress/settings.json with no passwords and no private emails.'}
        </p>
      </details>

      <details className="orion-details"><summary>Theme &amp; plugin settings preservation</summary>
        <p className="field-hint">
          {settingsNote || 'Customizer, theme, plugin, menu, widget and Orion-Synthexis settings are captured from WordPress on publish and restored automatically on the next pull/boot.'}
        </p>
        <label className="field-hint">
          <input type="checkbox" checked={settingsInRepo}
            onChange={(e) => {
              setSettingsInRepo(e.target.checked);
              try { localStorage.setItem('stanpress-beyond:settings-in-repo', e.target.checked ? '1' : '0'); } catch { /* session only */ }
            }} />{' '}
          Save settings profile to the repo (<code>.stanpress/settings.json</code>, no secrets) on publish —
          recommended, so settings survive on any device. Unchecked keeps them only in this device&apos;s cache.
        </label>
      </details>

      {conflict ? (
        <Banner kind="warn" title="GitHub has a newer version than the one you pulled">
          <p>{conflict}</p>
          <div className="row-actions">
            <button type="button" className="btn btn-small" onClick={onPull} disabled={pulling}>
              <IconPull size={15} /> {pulling ? 'Pulling…' : 'Pull latest now'}
            </button>
          </div>
        </Banner>
      ) : null}

      {site.kind !== 'local' && !githubConnected ? (
        <Banner kind="info" title="GitHub is not connected yet">
          <p>Pulling and publishing need GitHub sign-in — one short code, no password touches StanPress.{' '}
            <button type="button" className="link-btn" onClick={() => onNavigate('github')}>Connect GitHub</button>
          </p>
        </Banner>
      ) : null}

      {!pulled ? (
        <EmptyState title={site.kind === 'local' ? 'Local site files not found on this device' : 'Pull before you edit'}>
          <p>{site.kind === 'local'
            ? 'StanPress could not reload this local site’s saved files. Import the folder or .zip again from Sites — your original files are untouched.'
            : <>Pull <strong>{site.owner}/{site.repo}@{site.branch}</strong> and the whole site opens inside the WordPress Editor — every page, editable there.</>}</p>
          {site.kind === 'local'
            ? <button type="button" className="btn btn-primary" onClick={() => onNavigate('sites')}>Import again</button>
            : <button type="button" className="btn btn-primary" onClick={onPull} disabled={pulling}><IconPull size={16} /> {pulling ? 'Pulling…' : 'Pull site now'}</button>}
        </EmptyState>
      ) : (
        <div ref={wrapRef} className={fullscreenMode === 'maximized' ? 'playground-wrap playground-maximized' : 'playground-wrap'}>
          {fullscreenActive ? (
            <button type="button" className="btn btn-small playground-exit-fullscreen" onClick={toggleFullscreen}
              aria-label="Exit full screen WordPress editor" aria-pressed="true" title="Exit full screen (Esc)">
              <IconExitFullscreen size={15} /> Exit full screen
            </button>
          ) : null}
          <div className="playground-bar">
            <span role="status" aria-live="polite">
              {boot === 'idle' && 'Opening your site in WordPress…'}
              {(boot === 'booting' || boot === 'importing') && (importProgress
                ? importProgress.phase === 'finalizing'
                  ? `Finishing import of ${importProgress.totalPages} pages…`
                  : `Importing pages into WordPress: ${importProgress.donePages}/${importProgress.totalPages} (batch ${importProgress.batch}/${importProgress.batches}${importProgress.phase === 'retrying' ? `, retry ${importProgress.attempt}` : ''})…`
                : <Spinner label={`Booting WordPress (offline, on this device), then importing ${pageCount} pages…`} />)}
              {boot === 'ready' && `WordPress ready — ${imported || pageCount} pages imported. Build everything here: Pages, Posts, Media, Appearance, Plugins. Edits sync automatically when you Review & publish or export.`}
              {boot === 'cancelled' && `Import paused at ${importProgress?.donePages ?? 0}/${importProgress?.totalPages ?? pageCount} pages — progress saved.`}
              {boot === 'boot-error' && 'WordPress failed to boot.'}
              {boot === 'import-error' && 'WordPress is open, but importing your site pages failed.'}
            </span>
            {(boot === 'booting' || boot === 'importing') && importProgress ? (
              <button type="button" className="btn btn-small" onClick={() => importAbortRef.current?.abort()}>
                Cancel import
              </button>
            ) : null}
            {boot === 'cancelled' || boot === 'import-error' ? (
              <button type="button" className="btn btn-primary" onClick={() => void resumeImport()}>Resume import</button>
            ) : null}
            {boot === 'boot-error' ? (
              <button type="button" className="btn btn-primary" onClick={() => void bootEditor()}>Try starting again</button>
            ) : null}
          </div>
          {(boot === 'booting' || boot === 'importing') && importProgress ? (
            <progress className="queue-progress" max={importProgress.totalPages}
              value={importProgress.donePages}
              aria-label={`Importing ${importProgress.donePages} of ${importProgress.totalPages} pages`} />
          ) : null}
          {boot === 'boot-error' ? (
            <Banner kind="error" title="Could not boot WordPress Playground">
              <p>{bootError}</p>
            </Banner>
          ) : null}
          {styleNote && boot === 'ready' ? (
            <Banner kind={styleNote.startsWith('Site styling could not') ? 'warn' : 'info'}
              title={styleNote.startsWith('Site styling could not') ? 'Preview styling incomplete' : 'Site styling reconstructed'}>
              <p>{styleNote}</p>
              {inventory.length ? (
                <details><summary>All themes &amp; plugins ({inventory.length})</summary>
                  <ul>{inventory.map((i) => (
                    <li key={`${i.kind}:${i.slug}`}><code>{i.slug}</code> ({i.kind}) — {i.status}
                      {i.detail ? ` — ${i.detail}` : ''}{i.note ? ` · ${i.note}` : ''}</li>
                  ))}</ul>
                </details>
              ) : null}
            </Banner>
          ) : null}
          {boot === 'import-error' ? (
            <Banner kind="error" title="WordPress opened, but your site pages did not import">
              <p>{bootError}</p>
              <p>WordPress below is running with its default content. Resume import to bring your {pageCount} pages in — progress is saved and no duplicates are created.</p>
            </Banner>
          ) : null}
          <iframe ref={iframeRef} className="playground-frame"
            title={`WordPress Editor for ${site.name}`}
            sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals" />
        </div>
      )}
    </section>
  );
}

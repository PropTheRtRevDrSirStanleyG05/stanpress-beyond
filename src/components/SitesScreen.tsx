import { useEffect, useRef, useState } from 'react';
import { localAdapter, type LocalImportOutcome } from './libAdapter';
import { errorMessage, isAndroid, isTauri } from './model';
import { formatWhen, shortSha, uid, type Screen, type UiRepo, type UiSite } from './model';
import { IconCheck, IconPlus, IconTrash } from './icons';
import { Banner, EmptyState, Field, SearchSelect, Spinner } from './ui';

const BLANK: UiSite = { id: '', name: '', owner: '', repo: '', branch: 'main' };

export function SitesScreen({
  sites,
  activeSiteId,
  repos,
  reposLoading,
  githubConnected,
  repoScopeWarning,
  onVerifyRepo,
  onSave,
  onDelete,
  onSelect,
  onLoadRepos,
  onLoadBranches,
  onImportLocal,
  onNavigate,
  notify,
}: {
  sites: UiSite[];
  activeSiteId: string;
  repos: UiRepo[];
  reposLoading: boolean;
  githubConnected: boolean;
  repoScopeWarning?: string;
  onVerifyRepo?: (owner: string, repo: string) => Promise<UiRepo>;
  onSave: (site: UiSite) => void;
  onDelete: (id: string) => void;
  onSelect: (id: string) => void;
  onLoadRepos: () => void;
  onLoadBranches: (owner: string, repo: string) => Promise<string[]>;
  onImportLocal: (outcome: LocalImportOutcome) => void;
  onNavigate: (screen: Screen) => void;
  notify: (kind: 'success' | 'error' | 'info', message: string) => void;
}) {
  const [form, setForm] = useState<UiSite>(BLANK);
  const [branches, setBranches] = useState<string[]>([]);
  const [branchesLoading, setBranchesLoading] = useState(false);
  const [branchError, setBranchError] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState('');
  const [formError, setFormError] = useState('');
  const [formSuccess, setFormSuccess] = useState('');
  const [blankName, setBlankName] = useState('');
  const [importing, setImporting] = useState('');
  const importAbortRef = useRef<AbortController | null>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const filesInputRef = useRef<HTMLInputElement>(null);

  async function runImport(label: string, work: (signal: AbortSignal) => Promise<LocalImportOutcome | null>) {
    const controller = new AbortController();
    importAbortRef.current = controller;
    setImporting(label);
    try {
      const outcome = await work(controller.signal);
      if (outcome) onImportLocal(outcome);
    } catch (err) {
      if (controller.signal.aborted) notify('info', 'Import cancelled — nothing was changed.');
      else notify('error', `Import failed: ${errorMessage(err)}`);
    } finally {
      importAbortRef.current = null;
      setImporting('');
    }
  }

  const progress = (done: number, total: number, label: string) =>
    setImporting(total > 0 ? `${label} (${done}/${total})` : label);

  function openFolder() {
    if (isTauri() && isAndroid()) {
      // Android: Storage Access Framework document-tree picker.
      void runImport('Opening folder picker…', (signal) => localAdapter.importAndroidFolder(progress, signal));
    } else if (isTauri()) {
      void runImport('Opening folder picker…', (signal) => localAdapter.importTauriFolder(progress, signal));
    } else {
      folderInputRef.current?.click();
    }
  }

  function importZipOrFiles() {
    if (isTauri()) {
      void runImport('Opening file picker…', (signal) => localAdapter.importTauriFiles(progress, signal));
    } else {
      filesInputRef.current?.click();
    }
  }

  async function onBrowserFiles(list: FileList | null) {
    const files = list ? [...list] : [];
    if (files.length === 0) return;
    await runImport('Reading files…', (signal) => localAdapter.importBrowserFiles(files, progress, signal));
  }

  useEffect(() => {
    if (githubConnected && repos.length === 0 && !reposLoading) onLoadRepos();
    // Load once when GitHub becomes connected; onLoadRepos is stable enough for this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [githubConnected]);

  function set<K extends keyof UiSite>(key: K, value: UiSite[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  async function fetchBranches(owner: string, repo: string) {
    if (!githubConnected || !owner || !repo) return;
    setBranchesLoading(true);
    try {
      setBranches(await onLoadBranches(owner, repo));
      setBranchError('');
    } catch {
      setBranches([]);
      setBranchError('Could not load branches from GitHub — you can still type the branch name (usually “main”).');
    } finally {
      setBranchesLoading(false);
    }
  }

  function pickRepo(fullName: string) {
    const found = repos.find((r) => r.fullName === fullName);
    const [owner = '', repo = ''] = fullName.split('/');
    setForm((prev) => ({
      ...prev,
      owner: found?.owner || owner,
      repo: found?.name || repo,
      name: prev.name || found?.name || repo,
      branch: found?.defaultBranch || prev.branch || 'main',
    }));
    void fetchBranches(found?.owner || owner, found?.name || repo);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    // Beginners paste full GitHub URLs — accept them.
    const urlMatch = `${form.owner.trim()} ${form.repo.trim()}`.match(/github\.com[/:]([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:[/?#\s]|$)/i);
    const owner = urlMatch?.[1] ?? form.owner.trim().replace(/^https?:\/\/github\.com\//i, '').split('/')[0] ?? '';
    const repo = (urlMatch?.[2] ?? form.repo.trim()).replace(/\.git$/i, '');
    if (!owner || !repo) {
      setFormError(
        'A site needs a GitHub owner and repository — for example owner “octocat”, repository “hello-world”. Pick one from the search box or type both fields.',
      );
      setFormSuccess('');
      return;
    }
    if (githubConnected && onVerifyRepo) {
      try {
        const found = await onVerifyRepo(owner, repo);
        if (!form.branch.trim() || form.branch.trim() === 'main') form.branch = found.defaultBranch;
      } catch {
        setFormError(
          `GitHub could not confirm ${owner}/${repo} with this sign-in. If it is a private repo, your sign-in may lack private-repository access — disconnect on the GitHub tab and sign in again approving it. Also check the owner/repository spelling.`,
        );
        setFormSuccess('');
        return;
      }
    }
    const site: UiSite = {
      ...form,
      id: form.id || uid('site'),
      name: form.name.trim() || repo,
      owner,
      repo,
      branch: form.branch.trim() || 'main',
    };
    onSave(site);
    const message = form.id
      ? `Saved ${site.name}.`
      : `Added ${site.name} — open the Editor and press “Pull site” to load its pages.`;
    setForm(BLANK);
    setBranches([]);
    setFormError('');
    setFormSuccess(message);
    notify('success', message);
  }

  return (
    <section className="screen" aria-labelledby="sites-heading">
      <div className="screen-head">
        <div>
          <h1 id="sites-heading">Sites</h1>
          <p className="screen-sub">
            Edit a static site from a folder or .zip on this device — no GitHub needed — or connect a GitHub
            repo and pull, edit, and push it from the Editor.
          </p>
        </div>
      </div>

      {sites.length === 0 ? (
        <div className="card welcome-card">
          <h2>Welcome — edit a website in 3 steps</h2>
          <ol className="welcome-steps">
            <li><strong>Open your site.</strong> Easiest: a folder or .zip on this device — no account needed. Or connect GitHub below.</li>
            <li><strong>Edit visually</strong> in the WordPress/Gutenberg editor that runs on this device (offline).</li>
            <li><strong>Export or publish.</strong> Save a .zip/folder, or push back to GitHub after reviewing changes.</li>
          </ol>
          <p className="field-hint">A static site is plain HTML/CSS files. StanPress edits them here and never touches a live hosted WordPress site.</p>
        </div>
      ) : null}

      <div className="card local-site-card">
        <h2>Option A — on this device (easiest, no account)</h2>
        <p className="field-hint">
          Open a site folder on this device, import a .zip, or start blank. Edit it in Gutenberg fully offline,
          then export a .zip or save it back to a folder when you are ready. Nothing is uploaded anywhere. No size limit — very large sites import with progress and can be cancelled; they just need enough free space on this device.
        </p>
        {importing ? (
          <div className="row-actions">
            <Spinner label={importing} />
            <button type="button" className="btn" onClick={() => importAbortRef.current?.abort()}>
              Cancel import
            </button>
          </div>
        ) : null}
        <div className="row-actions">
          <button type="button" className="btn btn-primary" onClick={openFolder} disabled={Boolean(importing)}>
            Open local folder
          </button>
          <button type="button" className="btn" onClick={importZipOrFiles} disabled={Boolean(importing)}>
            Import .zip or files
          </button>
        </div>
        <form className="form-row local-blank-row" onSubmit={(e) => { e.preventDefault(); if (!importing) { onImportLocal(localAdapter.blankSite(blankName)); setBlankName(''); } }}>
          <Field label="New blank local site name" htmlFor="blank-site-name" hint="Starts with index.html + style.css, saved on this device.">
            <input
              id="blank-site-name"
              type="text"
              autoComplete="off"
              value={blankName}
              onChange={(e) => setBlankName(e.target.value)}
              placeholder="My new site"
            />
          </Field>
          <button type="submit" className="btn" disabled={Boolean(importing)}>
            New blank local site
          </button>
        </form>
        <input
          ref={folderInputRef}
          type="file"
          className="sr-only"
          aria-label="Choose a site folder"
          webkitdirectory=""
          tabIndex={-1}
          onChange={(e) => {
            void onBrowserFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <input
          ref={filesInputRef}
          type="file"
          className="sr-only"
          aria-label="Choose a site zip or loose files"
          multiple
          accept=".zip,.html,.htm,.css,.js,.json,.png,.jpg,.jpeg,.gif,.webp,.svg,.woff,.woff2,.mp4,.mp3"
          tabIndex={-1}
          onChange={(e) => {
            void onBrowserFiles(e.target.files);
            e.target.value = '';
          }}
        />
      </div>

      <div className="two-col">
        <div className="card">
          <h2>{form.id ? 'Edit GitHub site' : 'Option B — from GitHub'}</h2>
          {!githubConnected ? (
            <p className="field-hint">
              Tip: connect GitHub first and your repositories become searchable here.{' '}
              <button type="button" className="link-btn" onClick={() => onNavigate('github')}>
                Connect GitHub
              </button>{' '}
              — or just type the owner and repository by hand below.
            </p>
          ) : reposLoading ? (
            <Spinner label="Loading your GitHub repositories…" />
          ) : (
            <p className="field-hint">
              Search your GitHub repos ({repos.length} found, {repos.filter((r) => r.isPrivate).length} private),
              or type the owner and repository by hand. Private repos are marked 🔒 Private.
            </p>
          )}
          {repoScopeWarning ? (
            <Banner kind="warn" title="Private repos are hidden by this sign-in">
              <p>{repoScopeWarning}</p>
              <div className="row-actions">
                <button type="button" className="btn" onClick={() => onNavigate('github')}>
                  Reconnect GitHub
                </button>
              </div>
            </Banner>
          ) : null}

          {formError ? (
            <Banner kind="error" title="Site not added yet">
              <p>{formError}</p>
            </Banner>
          ) : null}
          {formSuccess ? (
            <Banner kind="success" title="Done">
              <p>{formSuccess}</p>
            </Banner>
          ) : null}

          <form onSubmit={(e) => void submit(e)} className="form-stack">
            <SearchSelect
              id="site-repo-search"
              label="Repository (search your GitHub repos)"
              value={form.owner && form.repo ? `${form.owner}/${form.repo}` : ''}
              options={repos.map((r) => ({ value: r.fullName, label: r.isPrivate ? `${r.fullName}  🔒 Private` : r.fullName }))}
              placeholder={githubConnected ? 'Start typing to search…' : 'owner/repository'}
              hint="Picking a repo fills in the owner, repository, and its usual branch for you. Typing by hand works too."
              onChange={(value) => {
                const [owner = '', ...rest] = value.split('/');
                setForm((prev) => ({ ...prev, owner, repo: rest.join('/') }));
              }}
              onPick={pickRepo}
            />
            <div className="form-row">
              <Field label="Owner" htmlFor="site-owner" hint="The GitHub username or organisation that owns the repo.">
                <input
                  id="site-owner"
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  value={form.owner}
                  onChange={(e) => set('owner', e.target.value)}
                  placeholder="github-username-or-org"
                />
              </Field>
              <Field label="Repository" htmlFor="site-repo" hint="The repo name, exactly as it appears on GitHub.">
                <input
                  id="site-repo"
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  value={form.repo}
                  onChange={(e) => set('repo', e.target.value)}
                  onBlur={() => void fetchBranches(form.owner.trim(), form.repo.trim())}
                  placeholder="my-static-site"
                />
              </Field>
            </div>
            <Field label="Display name" htmlFor="site-name" hint="What StanPress calls this site. Blank = repository name.">
              <input
                id="site-name"
                type="text"
                autoComplete="off"
                value={form.name}
                onChange={(e) => set('name', e.target.value)}
                placeholder="My site"
              />
            </Field>
            <SearchSelect
              id="site-branch"
              label="Branch"
              value={form.branch}
              options={branches}
              placeholder="main"
              hint={
                branchesLoading
                  ? 'Loading branches from GitHub…'
                  : branchError || 'The branch (version line) your site files come from and go back to. Usually “main”.'
              }
              onChange={(value) => set('branch', value)}
            />
            <div className="row-actions">
              <button type="submit" className="btn btn-primary">
                {form.id ? <IconCheck size={16} /> : <IconPlus size={16} />}
                {form.id ? 'Save changes' : 'Add site'}
              </button>
              {form.id ? (
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => {
                    setForm(BLANK);
                    setBranches([]);
                    setFormError('');
                  }}
                >
                  Cancel editing
                </button>
              ) : null}
              {githubConnected ? (
                <button type="button" className="btn btn-ghost" onClick={onLoadRepos} disabled={reposLoading}>
                  Refresh repo list
                </button>
              ) : null}
            </div>
          </form>
        </div>

        <div className="card">
          <h2>Your sites ({sites.length})</h2>
          {sites.length === 0 ? (
            <EmptyState title="No sites yet">
              <p>
                Open a local folder or .zip above — no GitHub needed — or add a GitHub repo with the form. Then
                edit it in the Editor.
              </p>
            </EmptyState>
          ) : (
            <ul className="site-list">
              {sites.map((site) => {
                const repoInfo = repos.find((r) => r.fullName === `${site.owner}/${site.repo}`);
                const lastPulled = formatWhen(site.lastPulledAt);
                const lastPushed = formatWhen(site.lastPushedAt);
                const isActive = site.id === activeSiteId;
                return (
                  <li key={site.id} className={isActive ? 'site-card active' : 'site-card'}>
                    <div className="site-card-main">
                      <strong>
                        {site.name}
                        {isActive ? <span className="tag tag-ok">Currently open</span> : null}
                        {site.kind === 'local' ? <span className="tag tag-ok">Local — no GitHub</span> : null}
                        {repoInfo ? (
                          <span className="tag">{repoInfo.isPrivate ? 'Private repo' : 'Public repo'}</span>
                        ) : null}
                      </strong>
                      <span className="site-card-meta">
                        {site.kind === 'local'
                          ? (site.localSource ?? 'On this device')
                          : `${site.owner}/${site.repo} · branch ${site.branch}`}
                      </span>
                      <span className="site-status">
                        {isActive
                          ? site.kind === 'local'
                            ? 'This local site is open in the Editor. Export a .zip or save to a folder when ready.'
                            : 'This is the site the Editor pulls and pushes.'
                          : 'Press “Make active” to edit this site in the Editor.'}
                        {lastPulled ? ` Last pulled ${lastPulled}.` : ''}
                        {lastPushed ? ` Last pushed ${lastPushed}.` : ''}
                        {!lastPulled && !lastPushed && site.lastHeadSha
                          ? ` Last known version ${shortSha(site.lastHeadSha)}.`
                          : ''}
                      </span>
                      {confirmDeleteId === site.id ? (
                        <span className="site-status" role="alert">
                          Remove {site.name} from StanPress?{' '}
                          {site.kind === 'local'
                            ? 'The copy saved in StanPress is deleted — export a .zip first if you want to keep it. Your original folder/zip is not touched.'
                            : 'The GitHub repo itself is not touched — you can add it back any time.'}
                        </span>
                      ) : null}
                    </div>
                    <div className="site-card-actions">
                      {!isActive ? (
                        <button
                          type="button"
                          className="btn btn-small"
                          aria-label={`Open ${site.name} in the Editor`}
                          onClick={() => { onSelect(site.id); onNavigate('editor'); }}
                        >
                          Open in Editor
                        </button>
                      ) : null}
                      {site.kind !== 'local' ? (
                      <button
                        type="button"
                        className="btn btn-small btn-ghost"
                        aria-label={`Edit ${site.name}`}
                        onClick={() => {
                          setForm(site);
                          setFormSuccess('');
                          void fetchBranches(site.owner, site.repo);
                        }}
                      >
                        Edit
                      </button>
                      ) : null}
                      {confirmDeleteId === site.id ? (
                        <>
                          <button
                            type="button"
                            className="btn btn-small btn-danger"
                            aria-label={`Confirm removing ${site.name} from StanPress`}
                            onClick={() => {
                              onDelete(site.id);
                              setConfirmDeleteId('');
                              notify('info', site.kind === 'local' ? `Removed ${site.name} from StanPress. Your original folder/zip is untouched.` : `Removed ${site.name} from StanPress. The GitHub repo itself is untouched.`);
                            }}
                          >
                            Yes, remove
                          </button>
                          <button
                            type="button"
                            className="btn btn-small btn-ghost"
                            onClick={() => setConfirmDeleteId('')}
                          >
                            Keep it
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="icon-btn"
                          aria-label={`Remove ${site.name} from StanPress`}
                          onClick={() => setConfirmDeleteId(site.id)}
                        >
                          <IconTrash size={16} />
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}

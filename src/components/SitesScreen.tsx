import { useEffect, useState } from 'react';
import { uid, type Screen, type UiRepo, type UiSite } from './model';
import { IconCheck, IconPlus, IconTrash } from './icons';
import { Banner, EmptyState, Field, SearchSelect, Spinner } from './ui';

const BLANK: UiSite = { id: '', name: '', owner: '', repo: '', branch: 'main' };

export function SitesScreen({
  sites,
  activeSiteId,
  repos,
  reposLoading,
  githubConnected,
  onSave,
  onDelete,
  onSelect,
  onLoadRepos,
  onLoadBranches,
  onNavigate,
  notify,
}: {
  sites: UiSite[];
  activeSiteId: string;
  repos: UiRepo[];
  reposLoading: boolean;
  githubConnected: boolean;
  onSave: (site: UiSite) => void;
  onDelete: (id: string) => void;
  onSelect: (id: string) => void;
  onLoadRepos: () => void;
  onLoadBranches: (owner: string, repo: string) => Promise<string[]>;
  onNavigate: (screen: Screen) => void;
  notify: (kind: 'success' | 'error' | 'info', message: string) => void;
}) {
  const [form, setForm] = useState<UiSite>(BLANK);
  const [branches, setBranches] = useState<string[]>([]);
  const [branchesLoading, setBranchesLoading] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState('');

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
    } catch {
      setBranches([]);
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

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const owner = form.owner.trim();
    const repo = form.repo.trim().replace(/\.git$/i, '');
    if (!owner || !repo) {
      notify('error', 'A site needs a GitHub owner and repository (for example octocat / hello-world).');
      return;
    }
    const site: UiSite = {
      id: form.id || uid('site'),
      name: form.name.trim() || repo,
      owner,
      repo,
      branch: form.branch.trim() || 'main',
    };
    onSave(site);
    setForm(BLANK);
    setBranches([]);
    notify('success', form.id ? `Saved ${site.name}.` : `Added ${site.name} — pull it from the Editor to start.`);
  }

  return (
    <section className="screen" aria-labelledby="sites-heading">
      <div className="screen-head">
        <div>
          <h1 id="sites-heading">Sites</h1>
          <p className="screen-sub">Static sites living in GitHub repos. One profile per repo + branch.</p>
        </div>
      </div>

      <Banner kind="info" title="Static sites only">
        <p>StanPress Beyond is purely for static websites in GitHub repos, edited locally.</p>
      </Banner>

      <div className="two-col">
        <div className="card">
          <h2>{form.id ? `Edit site` : 'Add a site'}</h2>
          {!githubConnected ? (
            <p className="field-hint">
              Tip: connect GitHub first and your repositories become searchable here.{' '}
              <button type="button" className="link-btn" onClick={() => onNavigate('github')}>
                Connect GitHub
              </button>{' '}
              — or just type owner/repo by hand.
            </p>
          ) : reposLoading ? (
            <Spinner label="Loading your repositories…" />
          ) : null}

          <form onSubmit={submit} className="form-stack">
            <SearchSelect
              id="site-repo-search"
              label="Repository (search your GitHub repos)"
              value={form.owner && form.repo ? `${form.owner}/${form.repo}` : ''}
              options={repos.map((r) => r.fullName)}
              placeholder={githubConnected ? 'Start typing to search…' : 'owner/repository'}
              hint="Picking a repo fills owner, repo, and its default branch. Free text works too."
              onChange={(value) => {
                const [owner = '', ...rest] = value.split('/');
                setForm((prev) => ({ ...prev, owner, repo: rest.join('/') }));
              }}
              onPick={pickRepo}
            />
            <div className="form-row">
              <Field label="Owner" htmlFor="site-owner">
                <input
                  id="site-owner"
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  value={form.owner}
                  onChange={(e) => set('owner', e.target.value)}
                  placeholder="github-username-or-org"
                  required
                />
              </Field>
              <Field label="Repository" htmlFor="site-repo">
                <input
                  id="site-repo"
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  value={form.repo}
                  onChange={(e) => set('repo', e.target.value)}
                  onBlur={() => void fetchBranches(form.owner.trim(), form.repo.trim())}
                  placeholder="my-static-site"
                  required
                />
              </Field>
            </div>
            <Field label="Display name" htmlFor="site-name">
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
                  ? 'Loading branches…'
                  : 'The branch static files are pulled from and pushed back to.'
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
              <p>Add your first static GitHub site with the form — name, owner/repo, and branch.</p>
            </EmptyState>
          ) : (
            <ul className="site-list">
              {sites.map((site) => (
                <li key={site.id} className={site.id === activeSiteId ? 'site-card active' : 'site-card'}>
                  <div className="site-card-main">
                    <strong>{site.name}</strong>
                    <span className="site-card-meta">
                      {site.owner}/{site.repo}@{site.branch}
                    </span>
                  </div>
                  <div className="site-card-actions">
                    {site.id === activeSiteId ? (
                      <span className="tag tag-ok">Active</span>
                    ) : (
                      <button type="button" className="btn btn-small" onClick={() => onSelect(site.id)}>
                        Make active
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-small btn-ghost"
                      onClick={() => {
                        setForm(site);
                        void fetchBranches(site.owner, site.repo);
                      }}
                    >
                      Edit
                    </button>
                    {confirmDeleteId === site.id ? (
                      <>
                        <button
                          type="button"
                          className="btn btn-small btn-danger"
                          onClick={() => {
                            onDelete(site.id);
                            setConfirmDeleteId('');
                            notify('info', `Removed ${site.name} from StanPress. The GitHub repo itself is untouched.`);
                          }}
                        >
                          Confirm remove
                        </button>
                        <button type="button" className="btn btn-small btn-ghost" onClick={() => setConfirmDeleteId('')}>
                          Keep
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label={`Remove ${site.name}`}
                        onClick={() => setConfirmDeleteId(site.id)}
                      >
                        <IconTrash size={16} />
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}

import type { Screen, UiSite } from './model';
import { BrandMark, IconPull, IconPush } from './icons';
import { StatusChip } from './ui';

export interface ConnectionStates {
  github: 'ok' | 'off' | 'busy';
  ia: 'ok' | 'off';
  ai: 'ok' | 'warn' | 'off';
}

export function Header({
  sites,
  activeSite,
  onSelectSite,
  connections,
  dirtyCount,
  pulling,
  canPush,
  onPull,
  onPush,
  onExportZip,
  onNavigate,
}: {
  sites: UiSite[];
  activeSite: UiSite | null;
  onSelectSite: (id: string) => void;
  connections: ConnectionStates;
  dirtyCount: number;
  pulling: boolean;
  canPush: boolean;
  onPull: () => void;
  onPush: () => void;
  onExportZip?: () => void;
  onNavigate: (screen: Screen) => void;
}) {
  return (
    <header className="app-header">
      <div className="brand">
        <BrandMark size={36} />
        <div className="brand-text">
          <span className="brand-name">StanPress Beyond</span>
          <span className="brand-by">by STANBEYOND</span>
        </div>
      </div>

      <div className="header-site">
        <label className="sr-only" htmlFor="site-switcher">
          Active site
        </label>
        <select
          id="site-switcher"
          className="site-switcher"
          value={activeSite?.id ?? ''}
          onChange={(e) => {
            if (e.target.value === '__new__') onNavigate('sites');
            else onSelectSite(e.target.value);
          }}
        >
          {sites.length === 0 ? <option value="">No sites yet</option> : null}
          {sites.map((site) => (
            <option key={site.id} value={site.id}>
              {site.name} — {site.kind === 'local' ? 'Local (no GitHub)' : `${site.owner}/${site.repo}@${site.branch}`}
            </option>
          ))}
          <option value="__new__">Manage sites…</option>
        </select>
      </div>

      <div className="header-status" aria-label="Connection status">
        <StatusChip label="GitHub" state={connections.github} title="GitHub sign-in — open setup" onClick={() => onNavigate('github')} />
        <StatusChip label="Archive" state={connections.ia} title="Internet Archive sign-in — open Media" onClick={() => onNavigate('media')} />
        <StatusChip label="AI" state={connections.ai} title="Optional AI assistant — open setup" onClick={() => onNavigate('ai')} />
      </div>

      <div className="header-actions">
        {activeSite?.kind === 'local' ? (
          <button
            type="button"
            className="btn btn-primary"
            onClick={onExportZip}
            title="Export this local site as a .zip — no GitHub needed"
          >
            <IconPush size={16} />
            Export .zip{dirtyCount > 0 ? ` (${dirtyCount})` : ''}
          </button>
        ) : (
          <>
        <button
          type="button"
          className="btn btn-ghost"
          onClick={onPull}
          disabled={!activeSite || pulling}
          title={activeSite ? `Pull ${activeSite.owner}/${activeSite.repo}@${activeSite.branch} before editing` : 'Add a site first'}
        >
          <IconPull size={16} />
          {pulling ? 'Downloading…' : 'Download latest'}
        </button>
        <button
          type="button"
          className="btn btn-primary"
          onClick={onPush}
          disabled={!canPush}
          title={
            dirtyCount > 0
              ? `Review and push ${dirtyCount} changed file${dirtyCount === 1 ? '' : 's'}`
              : 'No local changes to push yet'
          }
        >
          <IconPush size={16} />
          Review & publish{dirtyCount > 0 ? ` (${dirtyCount})` : ''}
        </button>
          </>
        )}
      </div>
    </header>
  );
}

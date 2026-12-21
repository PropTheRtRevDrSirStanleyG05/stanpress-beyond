import { useState } from 'react';
import { openExternalUrl } from '../lib/externalLink';
import { downloadText, isAndroid, isTauri, safeMcpServerForExport, type UiSettings, type UiSite } from './model';
import { IconExternal } from './icons';
import { Banner } from './ui';
import { UpdatesPanel } from './UpdatesPanel';

const REPO_URL = 'https://github.com/PropTheRtRevDrSirStanleyG05/stanpress-beyond';

export function SettingsScreen({
  settings,
  sites,
  dirtyCount,
  onClearDrafts,
  onImportSites,
  notify,
}: {
  settings: UiSettings;
  sites: UiSite[];
  dirtyCount: number;
  onClearDrafts: () => void;
  onImportSites: (sites: UiSite[]) => void;
  notify: (kind: 'success' | 'error' | 'info', message: string) => void;
}) {
  const [confirmClear, setConfirmClear] = useState(false);
  const [pendingImport, setPendingImport] = useState<UiSite[] | null>(null);
  function exportConfig() {
    // Secrets never leave in an export.
    const safe = {
      exportedAt: new Date().toISOString(),
      sites,
      settings: {
        githubClientId: settings.githubClientId,
        youtubeClientId: settings.youtubeClientId,
        iaEmail: settings.iaEmail,
        ai: { provider: settings.ai.provider, endpoint: settings.ai.endpoint, model: settings.ai.model },
        mcpServers: settings.mcpServers.map(safeMcpServerForExport),
      },
    };
    downloadText('stanpress-beyond-config.json', JSON.stringify(safe, null, 2));
    notify('success', 'Config exported (no tokens or keys included).');
  }

  async function importConfig(file: File) {
    try {
      const parsed = JSON.parse(await file.text()) as { sites?: UiSite[] };
      if (!Array.isArray(parsed.sites)) throw new Error('That file has no sites list.');
      setPendingImport(parsed.sites); // confirm before replacing — see below
    } catch (err) {
      notify('error', `Import failed: ${err instanceof Error ? err.message : 'unreadable file'}`);
    }
  }

  return (
    <section className="screen" aria-labelledby="settings-heading">
      <div className="screen-head">
        <div>
          <h1 id="settings-heading">About, storage &amp; safety</h1>
          <p className="screen-sub">Where your work is stored, how secrets are handled, version, and license. Sign-ins live on the GitHub, Media, and AI screens.</p>
        </div>
      </div>

      <Banner kind="info" title="Static sites only">
        <p>StanPress Beyond is purely for static websites — local folders/.zips (no GitHub needed) or GitHub repos — edited on this device.</p>
      </Banner>

      <div className="two-col">
        <div className="card">
          <h2>Storage &amp; persistence</h2>
          <ul className="plain-list">
            <li>
              <strong>Where things live:</strong>{' '}
              {isTauri()
                ? 'on this device, in the app’s local storage (Tauri). Nothing syncs to a StanPress server — there is none.'
                : 'in this browser’s local storage on this device. Nothing syncs to a StanPress server — there is none.'}
            </li>
            <li>
              <strong>Sites &amp; settings</strong> (site profiles, OAuth client ID, AI endpoint/model, MCP servers)
              persist between launches.
            </li>
            <li>
              <strong>Drafts</strong> — your unpushed page edits — are saved locally per site, so closing the app
              does not lose work. Currently {dirtyCount} file{dirtyCount === 1 ? '' : 's'} with local changes on
              the active site.
            </li>
            <li>
              <strong>Secrets:</strong>{' '}
              {isTauri()
                ? 'GitHub, AI, and Internet Archive credentials use the OS credential store on desktop and Android Keystore-backed storage on Android. IA S3 keys are saved only after verification; no Internet Archive password is requested.'
                : 'Browser QA keeps secrets in memory only; Internet Archive keys cannot be saved or used here.'}{' '}
              Secrets are excluded from settings exports.
            </li>
            <li>
              <strong>Platform:</strong> {isTauri() ? 'Tauri app' : 'Web build'}
              {isAndroid() ? ' on Android — stdio MCP servers are unavailable here; HTTP/SSE still work.' : '.'}
            </li>
          </ul>
          <div className="row-actions">
            <button type="button" className="btn" onClick={exportConfig}>
              Export sites + settings (no secrets)
            </button>
            <label className="btn btn-ghost file-btn">
              Import sites…
              <input
                type="file"
                accept="application/json,.json"
                className="sr-only"
                aria-label="Import sites from a StanPress config file"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void importConfig(file);
                  e.target.value = '';
                }}
              />
            </label>
            {confirmClear ? (
              <>
                <span role="alert">Delete {dirtyCount} unpublished draft change{dirtyCount === 1 ? '' : 's'} on the active site? This cannot be undone.</span>
                <button type="button" className="btn btn-danger" onClick={() => { onClearDrafts(); setConfirmClear(false); notify('info', 'Local drafts for the active site cleared. Pulled files are unchanged.'); }}>Yes, delete drafts</button>
                <button type="button" className="btn btn-ghost" onClick={() => setConfirmClear(false)}>Keep drafts</button>
              </>
            ) : (
              <button type="button" className="btn btn-ghost" disabled={dirtyCount === 0} onClick={() => setConfirmClear(true)}>
                Clear active site drafts{dirtyCount ? ` (${dirtyCount})` : ''}
              </button>
            )}
            {pendingImport ? (
              <span role="alert">
                Replace your {sites.length} site{sites.length === 1 ? '' : 's'} with the {pendingImport.length} in this file?
                Local drafts for removed sites will be lost.{' '}
                <button type="button" className="btn btn-danger" onClick={() => { onImportSites(pendingImport); notify('success', `Imported ${pendingImport.length} site${pendingImport.length === 1 ? '' : 's'}.`); setPendingImport(null); }}>Yes, replace</button>{' '}
                <button type="button" className="btn btn-ghost" onClick={() => setPendingImport(null)}>Cancel</button>
              </span>
            ) : null}
          </div>
        </div>

        <div className="card">
          <h2>Versions &amp; updates</h2>
          <UpdatesPanel notify={notify} />
          <p>StanPress Beyond tracks the latest stable WordPress, Tauri, and React releases. All releases:</p>
          <p>
            <a href={`${REPO_URL}/releases`} onClick={(e) => { e.preventDefault(); void openExternalUrl(e.currentTarget.href); }}>
              StanPress Beyond releases <IconExternal size={13} />
            </a>
            <br />
            <a href={REPO_URL} onClick={(e) => { e.preventDefault(); void openExternalUrl(e.currentTarget.href); }}>
              Source repository <IconExternal size={13} />
            </a>
          </p>

          <h2>License</h2>
          <p>
            StanPress Beyond by STANBEYOND is free software under the{' '}
            <strong>GNU General Public License v2 or later (GPLv2+)</strong>, matching WordPress itself, whose
            Playground/Gutenberg core it embeds and patches natively (not as a plugin). You may use, study, share,
            and modify it under those terms; distributed derivatives must stay GPL.
          </p>
          <p>
            <a href="https://www.gnu.org/licenses/old-licenses/gpl-2.0.html" onClick={(e) => { e.preventDefault(); void openExternalUrl(e.currentTarget.href); }}>
              GPLv2 license text <IconExternal size={13} />
            </a>
          </p>
        </div>
      </div>
    </section>
  );
}

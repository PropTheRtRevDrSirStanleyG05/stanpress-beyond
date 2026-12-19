import { downloadText, isAndroid, isTauri, type UiSettings, type UiSite } from './model';
import { IconExternal } from './icons';
import { Banner } from './ui';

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
  function exportConfig() {
    // Secrets never leave in an export.
    const safe = {
      exportedAt: new Date().toISOString(),
      sites,
      settings: {
        githubClientId: settings.githubClientId,
        iaEmail: settings.iaEmail,
        ai: { provider: settings.ai.provider, endpoint: settings.ai.endpoint, model: settings.ai.model },
        mcpServers: settings.mcpServers,
      },
    };
    downloadText('stanpress-beyond-config.json', JSON.stringify(safe, null, 2));
    notify('success', 'Config exported (no tokens or keys included).');
  }

  async function importConfig(file: File) {
    try {
      const parsed = JSON.parse(await file.text()) as { sites?: UiSite[] };
      if (!Array.isArray(parsed.sites)) throw new Error('That file has no sites list.');
      onImportSites(parsed.sites);
      notify('success', `Imported ${parsed.sites.length} site${parsed.sites.length === 1 ? '' : 's'}.`);
    } catch (err) {
      notify('error', `Import failed: ${err instanceof Error ? err.message : 'unreadable file'}`);
    }
  }

  return (
    <section className="screen" aria-labelledby="settings-heading">
      <div className="screen-head">
        <div>
          <h1 id="settings-heading">Settings</h1>
          <p className="screen-sub">Storage, safety, versions, and licensing.</p>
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
              <strong>Secrets:</strong> GitHub tokens, Internet Archive S3 keys, and your IA password are held in
              memory for the session only. The password is discarded the moment S3 keys are fetched. Your AI key
              is stored on-device so you do not retype it; it is excluded from config exports.
            </li>
            <li>
              <strong>Platform:</strong> {isTauri() ? 'Tauri app' : 'Web build'}
              {isAndroid() ? ' on Android — stdio MCP servers are unavailable here; HTTP/SSE still work.' : '.'}
            </li>
          </ul>
          <div className="row-actions">
            <button type="button" className="btn" onClick={exportConfig}>
              Export config (no secrets)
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
            <button
              type="button"
              className="btn btn-ghost"
              disabled={dirtyCount === 0}
              onClick={() => {
                onClearDrafts();
                notify('info', 'Local drafts for the active site cleared. Pulled files are unchanged.');
              }}
            >
              Clear active site drafts
            </button>
          </div>
        </div>

        <div className="card">
          <h2>Versions &amp; updates</h2>
          <p>
            StanPress Beyond tracks the latest stable WordPress / Playground, Tauri, and React releases. Check the
            project releases for the current version and what changed:
          </p>
          <p>
            <a href={`${REPO_URL}/releases`} target="_blank" rel="noreferrer">
              StanPress Beyond releases <IconExternal size={13} />
            </a>
            <br />
            <a href={REPO_URL} target="_blank" rel="noreferrer">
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
            <a href="https://www.gnu.org/licenses/old-licenses/gpl-2.0.html" target="_blank" rel="noreferrer">
              GPLv2 license text <IconExternal size={13} />
            </a>
          </p>
        </div>
      </div>
    </section>
  );
}

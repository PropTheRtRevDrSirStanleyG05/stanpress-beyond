import { useMemo, useState } from 'react';
import { lineStats, shortSha, type PulledSite, type UiSite } from './model';
import { Banner, Field, Modal, Spinner } from './ui';

interface Change {
  path: string;
  content: string;
  kind: 'added' | 'changed' | 'deleted';
  stats: { added: number; removed: number };
}

function countWords(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

export function PushModal({
  site,
  pulled,
  dirty,
  conflict,
  pushing,
  onClose,
  onPush,
  onPull,
  deletedPaths = [],
}: {
  site: UiSite;
  pulled: PulledSite | null;
  dirty: Record<string, string>;
  conflict: string | null;
  pushing: boolean;
  onClose: () => void;
  onPush: (opts: { message: string }) => void;
  onPull?: () => void;
  /** Additive/optional: deletions are not in `dirty` today, so App need not pass this yet. */
  deletedPaths?: string[];
}) {
  const [message, setMessage] = useState(`Update ${site.name} via StanPress Beyond`);
  const [previewPath, setPreviewPath] = useState<string>('');

  const changes = useMemo<Change[]>(() => {
    const originals = new Map((pulled?.files ?? []).map((f) => [f.path, f.content]));
    const edited = Object.entries(dirty)
      .filter(([path, content]) => originals.get(path) !== content)
      .map(([path, content]) => ({
        path,
        content,
        kind: (originals.has(path) ? 'changed' : 'added') as Change['kind'],
        stats: lineStats(originals.get(path) ?? '', content),
      }));
    const deleted = deletedPaths
      .filter((path) => !(path in dirty))
      .map((path) => ({
        path,
        content: '',
        kind: 'deleted' as Change['kind'],
        stats: lineStats(originals.get(path) ?? '', ''),
      }));
    return [...edited, ...deleted].sort((a, b) => a.path.localeCompare(b.path));
  }, [dirty, pulled, deletedPaths]);

  const added = changes.filter((c) => c.kind === 'added');
  const changed = changes.filter((c) => c.kind === 'changed');
  const deleted = changes.filter((c) => c.kind === 'deleted');
  const preview = changes.find((c) => c.path === previewPath && c.kind !== 'deleted') ??
    changes.find((c) => c.kind !== 'deleted');

  const summary =
    changes.length === 0
      ? 'Nothing to push — your draft matches what is on GitHub.'
      : `${countWords(added.length, 'file added', 'files added')}, ` +
        `${countWords(changed.length, 'file changed', 'files changed')}, ` +
        (deleted.length === 0
          ? 'nothing deleted.'
          : `${countWords(deleted.length, 'file deleted', 'files deleted')}.`);

  function renderGroup(title: string, group: Change[], verb: string) {
    if (group.length === 0) return null;
    return (
      <>
        <h3 className="modal-subhead">
          {title} ({group.length})
        </h3>
        <ul className="change-list" aria-label={`${title} files`}>
          {group.map((change) => (
            <li key={change.path}>
              <button
                type="button"
                className={preview?.path === change.path ? 'change-item active' : 'change-item'}
                onClick={() => setPreviewPath(change.path)}
                aria-pressed={preview?.path === change.path}
                aria-label={`${verb}: ${change.path}, ${change.stats.added} lines added, ${change.stats.removed} lines removed`}
                disabled={change.kind === 'deleted'}
              >
                <span className="change-path">
                  {change.path}
                  <span className="tag">{change.kind}</span>
                  {/(^|\/)\.stanpress\/settings\.json$/.test(change.path) ? (
                    <span className="tag">settings profile — theme/plugin settings, no secrets</span>
                  ) : null}
                </span>
                <span className="change-stats" aria-hidden="true">
                  <span className="stat-add">+{change.stats.added}</span>{' '}
                  <span className="stat-del">−{change.stats.removed}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </>
    );
  }

  return (
    <Modal
      wide
      closeDisabled={pushing}
      title={`Review & publish — ${site.name}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={pushing}>
            Cancel
          </button>
          {conflict && onPull ? (
            <button type="button" className="btn btn-primary" onClick={() => { onClose(); onPull(); }}>
              Download latest now
            </button>
          ) : null}
          <button
            type="button"
            className="btn btn-primary"
            disabled={pushing || changes.length === 0 || !message.trim() || Boolean(conflict)}
            aria-label={
              conflict
                ? 'Push is paused until you pull the latest version'
                : `Push ${changes.length} file${changes.length === 1 ? '' : 's'} to ${site.owner}/${site.repo} branch ${site.branch}`
            }
            onClick={() => onPush({ message: message.trim() })}
          >
            {pushing ? (
              <Spinner label="Pushing to GitHub…" />
            ) : conflict ? (
              'Pull latest before pushing'
            ) : (
              `Push ${changes.length} file${changes.length === 1 ? '' : 's'} to GitHub`
            )}
          </button>
        </>
      }
    >
      {conflict ? (
        <Banner kind="warn" title="GitHub has a newer version than the one you edited">
          <p>{conflict}</p>
          <p>
            To avoid overwriting that newer work, download the latest version first, check your pages still look
            right, then publish again. Your local draft is kept while you download.
          </p>
        </Banner>
      ) : null}

      <p className="push-summary" role="status">{summary}</p>
      {site.stanpressAi?.enabled ? (
        <Banner kind="info" title="Orion-Synthexis is on for this site">
          <p>Its AI chat page, per-page chat box, and knowledge pack (built from the whole site) will also be
          included in this publish, even though they are generated files and not listed below.</p>
        </Banner>
      ) : null}
      <p className="modal-lede">
        These files go to <strong>{site.owner}/{site.repo}</strong>, branch <strong>{site.branch}</strong>, all
        together in one commit — GitHub never sees a half-pushed site. You are pushing on top of the version you
        pulled (<code title={pulled?.headSha}>{shortSha(pulled?.headSha)}</code>).
      </p>

      {changes.length === 0 ? (
        <p>No local changes to push. Edit a page in the Editor and it will show up here.</p>
      ) : (
        <>
          {renderGroup('Added', added, 'New file')}
          {renderGroup('Changed', changed, 'Changed file')}
          {renderGroup('Deleted', deleted, 'Deleted file')}
          <p className="field-hint">Press a file to preview the new version below. + and − are lines added and removed compared with GitHub.</p>
        </>
      )}

      {preview ? (
        <>
          <h3 className="modal-subhead">Preview — {preview.path}</h3>
          {/\.html?$/i.test(preview.path) ? (
            <iframe className="preview-frame preview-frame-small" title={`Preview of new version of ${preview.path}`} sandbox="" srcDoc={preview.content} />
          ) : (
            <pre className="code-preview" aria-label={`New version of ${preview.path}`}>{preview.content.slice(0, 20000)}</pre>
          )}
        </>
      ) : null}

      <Field
        label="Commit message"
        htmlFor="commit-message"
        hint="A short note about this change, saved in GitHub history next to the push. Future you will thank present you."
      >
        <input
          id="commit-message"
          type="text"
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          autoComplete="off"
          placeholder={`Update ${site.name}`}
        />
      </Field>
      {!message.trim() ? (
        <p className="queue-error" role="alert">
          Write a short commit message before pushing.
        </p>
      ) : null}
    </Modal>
  );
}

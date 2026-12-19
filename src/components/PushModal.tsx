import { useMemo, useState } from 'react';
import { lineStats, shortSha, type PulledSite, type UiSite } from './model';
import { Banner, Field, Modal, Spinner } from './ui';

export function PushModal({
  site,
  pulled,
  dirty,
  conflict,
  pushing,
  onClose,
  onPush,
}: {
  site: UiSite;
  pulled: PulledSite | null;
  dirty: Record<string, string>;
  conflict: string | null;
  pushing: boolean;
  onClose: () => void;
  onPush: (opts: { message: string }) => void;
}) {
  const [message, setMessage] = useState(`Update ${site.name} via StanPress Beyond`);
  const [previewPath, setPreviewPath] = useState<string>('');

  const changes = useMemo(() => {
    const originals = new Map((pulled?.files ?? []).map((f) => [f.path, f.content]));
    return Object.entries(dirty).map(([path, content]) => ({
      path,
      content,
      isNew: !originals.has(path),
      stats: lineStats(originals.get(path) ?? '', content),
    }));
  }, [dirty, pulled]);

  const preview = changes.find((c) => c.path === previewPath) ?? changes[0];

  return (
    <Modal
      wide
      title={`Push to ${site.owner}/${site.repo}@${site.branch}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={pushing}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={pushing || changes.length === 0 || !message.trim()}
            onClick={() => onPush({ message: message.trim() })}
          >
            {pushing ? (
              <Spinner label="Pushing…" />
            ) : (
              `Push ${changes.length} file${changes.length === 1 ? '' : 's'} atomically`
            )}
          </button>
        </>
      }
    >
      {conflict ? (
        <Banner kind="warn" title="Remote moved since your pull">
          <p>{conflict} Pull latest before pushing so nothing is overwritten blind.</p>
        </Banner>
      ) : null}

      <p className="modal-lede">
        Based on HEAD <code title={pulled?.headSha}>{shortSha(pulled?.headSha)}</code>. All files below land in{' '}
        <strong>one atomic commit</strong> — the repo never sees a half-pushed state.
      </p>

      <h3 className="modal-subhead">Changed files</h3>
      {changes.length === 0 ? (
        <p>No local changes.</p>
      ) : (
        <ul className="change-list">
          {changes.map((change) => (
            <li key={change.path}>
              <button
                type="button"
                className={preview?.path === change.path ? 'change-item active' : 'change-item'}
                onClick={() => setPreviewPath(change.path)}
                aria-pressed={preview?.path === change.path}
              >
                <span className="change-path">
                  {change.path}
                  {change.isNew ? <span className="tag">new</span> : null}
                </span>
                <span className="change-stats">
                  <span className="stat-add">+{change.stats.added}</span>{' '}
                  <span className="stat-del">−{change.stats.removed}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {preview ? (
        <>
          <h3 className="modal-subhead">Preview — {preview.path}</h3>
          <iframe
            className="preview-frame preview-frame-small"
            title={`Preview of changed file ${preview.path}`}
            sandbox=""
            srcDoc={preview.content}
          />
        </>
      ) : null}

      <Field label="Commit message" htmlFor="commit-message">
        <input
          id="commit-message"
          type="text"
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          autoComplete="off"
        />
      </Field>
    </Modal>
  );
}

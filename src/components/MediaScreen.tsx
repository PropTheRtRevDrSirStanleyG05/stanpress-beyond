import { useMemo, useRef, useState } from 'react';
import { openExternalUrl } from '../lib/externalLink';
import { iaAdapter, type IaSession } from './libAdapter';
import { YouTubeMediaPanel } from './YouTubeMediaPanel';
import {
  errorMessage,
  formatBytes,
  mediaKindOf,
  suggestIaIdentifier,
  uid,
  type UiMediaKind,
} from './model';
import { IconCheck, IconCopy, IconExternal, IconMedia, IconPlus, IconTrash, IconX } from './icons';
import { Banner, EmptyState, Field, Spinner } from './ui';

type EmbedKind = 'video' | 'audio' | 'image';
type QueueStatus = 'queued' | 'uploading' | 'done' | 'error' | 'cancelled';

interface QueueItem {
  id: string;
  file: File;
  kind: UiMediaKind;
  status: QueueStatus;
  /** 0–100 when the upload reports progress; null = still sending, amount unknown. */
  progress: number | null;
  error?: string;
  warnings?: string[];
  identifier?: string;
  url?: string;
}

interface LibraryItem {
  id: string;
  identifier: string;
  filename: string;
  url: string;
  kind: UiMediaKind;
  title: string;
  size: number;
}

/** Feature-detect adapter helpers so this screen works whichever order
 *  the lib pieces behind them land in. */
const ia = iaAdapter as typeof iaAdapter & {
  describeError?: (err: unknown) => string;
  validateIaKeys?: (
    access: string,
    secret: string,
  ) => Promise<{ ok: boolean; verified: boolean; message?: string; email?: string }>;
  checkIdentifierExists?: (identifier: string) => Promise<boolean | null>;
  defaultMetadata?: (input: { title?: string; filename?: string }) => { title?: string; creator?: string } | null;
  verifyHotlink?: (url: string) => Promise<{ ok: boolean | null; message: string }>;
  suggestIdentifier?: (base: string) => Promise<string | null>;
  describeFile?: (file: File) => { kind: string; mediatype: string; warnings: string[] } | null;
};

function plainError(err: unknown): string {
  try {
    return ia.describeError?.(err) || errorMessage(err);
  } catch {
    return errorMessage(err);
  }
}

function kindLabel(kind: UiMediaKind): string {
  return kind === 'video' ? 'Video' : kind === 'audio' ? 'Audio' : kind === 'image' ? 'Image' : 'File';
}

export function MediaScreen({
  session,
  onConnected,
  onDisconnect,
  email,
  onEmailChange,
  youtubeClientId,
  onYouTubeClientIdChange,
  selectedPath,
  canInsert,
  onInsertEmbed,
  notify,
}: {
  session: IaSession | null;
  onConnected: (session: IaSession) => void;
  onDisconnect: () => void | Promise<void>;
  email: string;
  onEmailChange: (email: string) => void;
  youtubeClientId: string;
  onYouTubeClientIdChange: (clientId: string) => void;
  selectedPath: string;
  canInsert: boolean;
  onInsertEmbed: (markup: string) => void;
  notify: (kind: 'success' | 'error' | 'info', message: string) => void;
}) {
  const [accessKey, setAccessKey] = useState('');
  const [secretKey, setSecretKey] = useState('');
  const [keysBusy, setKeysBusy] = useState(false);
  const [keysError, setKeysError] = useState('');
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [reconnectOpen, setReconnectOpen] = useState(false);
  const [disconnectBusy, setDisconnectBusy] = useState(false);
  const [disconnectError, setDisconnectError] = useState('');
  const [verificationBusy, setVerificationBusy] = useState(false);

  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [library, setLibrary] = useState<LibraryItem[]>([]);
  const [uploadId, setUploadId] = useState('');
  const [title, setTitle] = useState('');
  const [creator, setCreator] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [uploadSuccess, setUploadSuccess] = useState('');
  const [nameCheck, setNameCheck] = useState<'idle' | 'checking' | 'free' | 'taken' | 'unknown'>('idle');
  const [freeNameSuggestion, setFreeNameSuggestion] = useState('');
  const [copiedKey, setCopiedKey] = useState('');
  const [linkChecks, setLinkChecks] = useState<Record<string, string>>({});
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);
  const cancelIds = useRef(new Set<string>());
  const abortRef = useRef<AbortController | null>(null);

  const [kind, setKind] = useState<EmbedKind>('video');
  const [embedId, setEmbedId] = useState('');
  const [embedFile, setEmbedFile] = useState('');
  const [embedTitle, setEmbedTitle] = useState('');

  const markup = useMemo(() => {
    if (!embedId.trim() || !embedFile.trim()) return '';
    return iaAdapter.buildEmbed(kind, embedId.trim(), embedFile.trim(), embedTitle.trim());
  }, [kind, embedId, embedFile, embedTitle]);

  const suggestedId = useMemo(
    () => suggestIaIdentifier(title) || suggestIaIdentifier(queue[0]?.file.name ?? ''),
    [title, queue],
  );
  const effectiveId = (uploadId.trim() || suggestedId).toLowerCase();
  const idProblem =
    effectiveId && effectiveId.length < 5
      ? 'That name is too short — archive.org item names need at least 5 characters.'
      : effectiveId && !/^[a-z0-9][a-z0-9._-]*[a-z0-9]$/.test(effectiveId)
        ? 'Use lowercase letters, numbers, dashes, dots, or underscores, starting and ending with a letter or number.'
        : '';
  const queuedCount = queue.filter((item) => item.status === 'queued' || item.status === 'error' || item.status === 'cancelled').length;
  const connectionBusy = keysBusy;

  async function copyText(key: string, text: string, message: string) {
    try {
      await navigator.clipboard?.writeText(text);
      setCopiedKey(key);
      notify('info', message);
    } catch {
      notify('info', `Copy did not work here — copy this by hand: ${text}`);
    }
  }

  async function submitManualKeys(event: React.FormEvent) {
    event.preventDefault();
    setKeysError('');
    if (!accessKey.trim() || !secretKey.trim()) {
      setKeysError('Both keys are needed — the access key and the secret key from archive.org.');
      return;
    }
    setKeysBusy(true);
    try {
      const connected = await iaAdapter.connectSession({
        email: email.trim(),
        keys: { access: accessKey.trim(), secret: secretKey.trim() },
      });
      onConnected(connected);
      setReconnectOpen(false);
      notify('success', `Internet Archive keys verified and saved securely for ${connected.email || 'your account'}.`);
    } catch (err) {
      setKeysError(plainError(err));
    } finally {
      setAccessKey('');
      setSecretKey('');
      setKeysBusy(false);
    }
  }

  async function verifySavedSession() {
    if (!session) return;
    setVerificationBusy(true);
    setDisconnectError('');
    try {
      const verified = await iaAdapter.verifySession(session);
      if (verified) {
        onConnected(verified);
        if (verified.validation === 'verified') {
          notify('success', 'Internet Archive accepted the saved keys. Uploads are ready.');
        } else {
          setDisconnectError('Internet Archive could not confirm the keys right now. Check your connection and retry.');
        }
      } else {
        await onDisconnect();
        setReconnectOpen(true);
        setKeysError('Internet Archive rejected the saved keys. Copy a fresh S3 key pair from your account settings.');
      }
    } catch (err) {
      setDisconnectError(plainError(err));
    } finally {
      setVerificationBusy(false);
    }
  }

  async function disconnectNow() {
    setDisconnectBusy(true);
    setDisconnectError('');
    try {
      await onDisconnect();
      setConfirmDisconnect(false);
      setReconnectOpen(false);
      notify('info', 'Disconnected from Internet Archive. Saved keys were removed; uploaded files and links are unaffected.');
    } catch (err) {
      setDisconnectError(`Could not remove the saved keys: ${plainError(err)}`);
    } finally {
      setDisconnectBusy(false);
    }
  }

  function addFiles(files: FileList | File[]) {
    const incoming = Array.from(files);
    if (incoming.length === 0) return;
    setUploadError('');
    setUploadSuccess('');
    setQueue((prev) => [
      ...prev,
      ...incoming.map((file) => {
        let warnings: string[] | undefined;
        try {
          warnings = ia.describeFile?.(file)?.warnings;
        } catch {
          warnings = undefined;
        }
        return {
          id: uid('upload'),
          file,
          kind: mediaKindOf(file),
          status: 'queued' as QueueStatus,
          progress: null,
          warnings: warnings && warnings.length > 0 ? warnings : undefined,
        };
      }),
    ]);
    // Offer lib-suggested metadata once, only into empty fields.
    try {
      const suggested = ia.defaultMetadata?.({ filename: incoming[0]?.name });
      if (suggested?.title && !title) setTitle(suggested.title);
      if (suggested?.creator && !creator) setCreator(suggested.creator);
    } catch {
      /* suggestions are optional */
    }
    notify('info', `${incoming.length} file${incoming.length === 1 ? '' : 's'} added — press Upload when ready.`);
  }

  function patchItem(id: string, patch: Partial<QueueItem>) {
    setQueue((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }

  async function checkName() {
    if (!effectiveId || idProblem) return;
    if (!ia.checkIdentifierExists) {
      setNameCheck('unknown');
      return;
    }
    setNameCheck('checking');
    setFreeNameSuggestion('');
    try {
      const exists = await ia.checkIdentifierExists(effectiveId);
      setNameCheck(exists === null ? 'unknown' : exists ? 'taken' : 'free');
      if (exists) {
        const suggestion = await ia.suggestIdentifier?.(effectiveId).catch(() => null);
        if (suggestion && suggestion !== effectiveId) setFreeNameSuggestion(suggestion);
      }
    } catch {
      setNameCheck('unknown');
    }
  }

  async function runUploads(onlyId?: string) {
    if (!session) {
      setUploadError('Connect Internet Archive above first, then upload.');
      return;
    }
    if (session.validation !== 'verified') {
      setUploadError('Verify the saved Internet Archive keys before uploading, or reconnect to replace them.');
      return;
    }
    if (!effectiveId || idProblem) {
      setUploadError(idProblem || 'Give the archive.org item a name (identifier) first — or add a file/title and we will suggest one.');
      return;
    }
    const targets = queue.filter(
      (item) =>
        (onlyId ? item.id === onlyId : true) &&
        (item.status === 'queued' || item.status === 'error' || item.status === 'cancelled'),
    );
    if (targets.length === 0) {
      setUploadError('Add at least one file first — drag files in or press “Choose files”.');
      return;
    }
    setUploading(true);
    setUploadError('');
    setUploadSuccess('');
    let done = 0;
    for (const target of targets) {
      if (cancelIds.current.has(target.id)) {
        patchItem(target.id, { status: 'cancelled', progress: null });
        cancelIds.current.delete(target.id);
        continue;
      }
      const controller = new AbortController();
      abortRef.current = controller;
      patchItem(target.id, { status: 'uploading', progress: null, error: undefined });
      try {
        const result = await iaAdapter.upload(session, target.file, effectiveId, {
          metadata: { title: title.trim() || undefined, creator: creator.trim() || undefined },
          signal: controller.signal,
          onProgress: (percent) => patchItem(target.id, { progress: percent }),
        });
        if (cancelIds.current.has(target.id)) {
          // The send finished before cancel could stop it — say so plainly.
          cancelIds.current.delete(target.id);
          patchItem(target.id, {
            status: 'done',
            progress: 100,
            identifier: result.identifier,
            url: result.url,
            error: 'Cancel came too late — this file did finish uploading.',
          });
        } else {
          patchItem(target.id, {
            status: 'done',
            progress: 100,
            identifier: result.identifier,
            url: result.url,
            warnings:
              'warnings' in result && Array.isArray(result.warnings) && result.warnings.length > 0
                ? result.warnings
                : target.warnings,
          });
        }
        done += 1;
        setLibrary((prev) => {
          const entry: LibraryItem = {
            id: `${result.identifier}/${target.file.name}`,
            identifier: result.identifier,
            filename: target.file.name,
            url: result.url,
            kind: target.kind,
            title: title.trim(),
            size: target.file.size,
          };
          return [entry, ...prev.filter((item) => item.id !== entry.id)];
        });
        setEmbedId(result.identifier);
        setEmbedFile(target.file.name);
        if (target.kind !== 'file') setKind(target.kind);
      } catch (err) {
        const cancelled = cancelIds.current.has(target.id) || /abort|cancel/i.test(errorMessage(err));
        cancelIds.current.delete(target.id);
        patchItem(target.id, {
          status: cancelled ? 'cancelled' : 'error',
          progress: null,
          error: cancelled ? 'Cancelled. Press Retry to send it again.' : plainError(err),
        });
      } finally {
        abortRef.current = null;
      }
    }
    setUploading(false);
    if (done > 0) {
      const message = `Uploaded ${done} file${done === 1 ? '' : 's'} to archive.org/details/${effectiveId}. Copy a link or insert it into your page from “Uploaded this session” below.`;
      setUploadSuccess(message);
      notify('success', message);
    }
  }

  function cancelItem(item: QueueItem) {
    cancelIds.current.add(item.id);
    if (item.status === 'uploading') {
      abortRef.current?.abort();
      patchItem(item.id, { error: 'Cancelling…' });
    } else {
      patchItem(item.id, { status: 'cancelled', progress: null, error: 'Cancelled before it started. Press Retry to send it.' });
      cancelIds.current.delete(item.id);
    }
  }

  return (
    <section className="screen" aria-labelledby="media-heading">
      <div className="screen-head">
        <div>
          <h1 id="media-heading">Media</h1>
          <p className="screen-sub">
            Browse your YouTube uploads to embed videos, or use Internet Archive for direct uploads and durable hotlinks.
          </p>
        </div>
      </div>

      <YouTubeMediaPanel
        clientId={youtubeClientId}
        onClientIdChange={onYouTubeClientIdChange}
        canInsert={canInsert}
        onInsertEmbed={onInsertEmbed}
        notify={notify}
      />

      {disconnectError ? (
        <Banner kind="error" title="Internet Archive connection needs attention">
          <p>{disconnectError}</p>
        </Banner>
      ) : null}

      {session && !reconnectOpen ? (
        <div className="card profile-card">
          <div className="profile-main">
            <strong>
              {session.validation === 'verified' ? <IconCheck size={16} /> : null}
              {session.validation === 'verified'
                ? 'Connected — keys verified'
                : session.validation === 'pending'
                  ? 'Checking saved Internet Archive keys…'
                  : 'Saved connection needs verification'}
            </strong>
            <span>{session.email || 'Internet Archive account'} · keys are in the app credential store, separate from settings and site files.</span>
            {session.validation === 'unverified' ? (
              <span role="status">Could not confirm the saved keys. Uploads stay disabled until the check succeeds.</span>
            ) : null}
            {confirmDisconnect ? (
              <span role="alert">
                Disconnect Internet Archive and remove the saved keys? Files already uploaded and links in your pages
                stay on archive.org and are unaffected.
              </span>
            ) : null}
          </div>
          {confirmDisconnect ? (
            <div className="row-actions">
              <button type="button" className="btn btn-danger" disabled={disconnectBusy} onClick={() => void disconnectNow()}>
                {disconnectBusy ? 'Removing keys…' : 'Yes, disconnect'}
              </button>
              <button type="button" className="btn btn-ghost" disabled={disconnectBusy} onClick={() => setConfirmDisconnect(false)}>
                Stay connected
              </button>
            </div>
          ) : (
            <div className="row-actions">
              {session.validation === 'unverified' ? (
                <button type="button" className="btn btn-small" disabled={verificationBusy} onClick={() => void verifySavedSession()}>
                  {verificationBusy ? 'Checking keys…' : 'Retry key check'}
                </button>
              ) : null}
              <button type="button" className="btn btn-ghost" onClick={() => { setReconnectOpen(true); setKeysError(''); }}>
                Reconnect / replace keys
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => setConfirmDisconnect(true)}>
                Disconnect
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="card">
          {session ? (
            <div className="row-actions">
              <p className="field-hint">The current connection stays active until a new key pair passes validation.</p>
              <button type="button" className="btn btn-ghost" onClick={() => setReconnectOpen(false)}>Cancel reconnect</button>
            </div>
          ) : null}
          <h2>{session ? 'Reconnect to Internet Archive' : 'Connect to Internet Archive'}</h2>
          <p className="field-hint">
            Create or copy an S3 access-key pair in your archive.org account, then paste it below. StanPress never asks
            for your archive.org password. Keys are checked before saving to the device’s secure credential store
            (OS keyring on desktop; Android Keystore on Android); there is no file-based fallback.
          </p>
          <ol className="steps" aria-label="Internet Archive connection steps">
            <li className="step step-current">
              <span className="step-num" aria-hidden="true">1</span>
              <span>
                <strong>Create or copy your S3 keys</strong>
                <small>Use the official archive.org S3 key settings page; do not enter your account password here.</small>
              </span>
            </li>
            <li className="step">
              <span className="step-num" aria-hidden="true">2</span>
              <span>
                <strong>Verify the keys with Internet Archive</strong>
                <small>Keys are not saved if they are rejected or cannot be checked.</small>
              </span>
            </li>
            <li className="step">
              <span className="step-num" aria-hidden="true">3</span>
              <span>
                <strong>Upload with the saved key pair</strong>
                <small>Credentials stay in the app's secret store, not settings, WordPress, or site files.</small>
              </span>
            </li>
          </ol>
          {keysError ? (
            <Banner kind="error" title="Keys were not saved">
              <p>{keysError}</p>
              <p>Check your connection or copy both keys again from archive.org.</p>
            </Banner>
          ) : null}
          <form onSubmit={submitManualKeys} className="form-stack">
            <p>
              <a href="https://archive.org/account/s3.php" onClick={(e) => { e.preventDefault(); void openExternalUrl(e.currentTarget.href); }}>
                Open archive.org S3 key settings <IconExternal size={13} />
              </a>
              {' · '}
              <a href="https://archive.org/account/signup" onClick={(e) => { e.preventDefault(); void openExternalUrl(e.currentTarget.href); }}>
                Create an archive.org account <IconExternal size={13} />
              </a>
            </p>
            <div className="form-row">
              <Field label="Access key" htmlFor="ia-access-key">
                <input
                  id="ia-access-key"
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  value={accessKey}
                  onChange={(e) => setAccessKey(e.target.value)}
                  required
                />
              </Field>
              <Field label="Secret key" htmlFor="ia-secret-key" hint="Cleared from the form after checking.">
                <input
                  id="ia-secret-key"
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  value={secretKey}
                  onChange={(e) => setSecretKey(e.target.value)}
                  required
                />
              </Field>
            </div>
            <Field label="Account email (optional)" htmlFor="ia-email" hint="Used only as a local account label.">
              <input
                id="ia-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => onEmailChange(e.target.value)}
                placeholder="you@example.com"
              />
            </Field>
            <div className="row-actions">
              <button type="submit" className="btn btn-primary btn-big" disabled={connectionBusy}>
                {keysBusy ? 'Verifying and saving…' : 'Verify and save keys'}
              </button>
            </div>
          </form>
        </div>
      )}

      <div className="card">
        <h2>Upload media</h2>
        <Banner kind="warn" title="Uploads are public">
          <p>Files uploaded to archive.org are <strong>public</strong>, and the item name becomes a permanent web
          address. Only upload files you have the right to share — never private documents or passwords.</p>
        </Banner>
        {!session ? <p className="field-hint"><strong>Connect above first</strong> — you can look around here, but uploading needs your archive.org account.</p> : null}
        {session && session.validation !== 'verified' ? <p className="field-hint">Uploads are paused until Internet Archive verifies the saved keys.</p> : null}
        <p>
          Add one file or many. They all go into one archive.org item (one page on archive.org), and each file gets
          its own direct link for your pages.
        </p>

        <div
          className={dragOver ? 'dropzone dropzone-over' : 'dropzone'}
          role="button"
          tabIndex={0}
          aria-label="Add files to upload: drop files here, or press Enter to choose files"
          onClick={() => fileInputRef.current?.click()}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              fileInputRef.current?.click();
            }
          }}
          onDragEnter={(e) => {
            e.preventDefault();
            dragDepth.current += 1;
            setDragOver(true);
          }}
          onDragOver={(e) => e.preventDefault()}
          onDragLeave={() => {
            dragDepth.current = Math.max(0, dragDepth.current - 1);
            if (dragDepth.current === 0) setDragOver(false);
          }}
          onDrop={(e) => {
            e.preventDefault();
            dragDepth.current = 0;
            setDragOver(false);
            addFiles(e.dataTransfer.files);
          }}
        >
          <IconMedia size={28} />
          <strong>{dragOver ? 'Let go to add these files' : 'Drag video, audio, or images here'}</strong>
          <span>or click to browse — you can pick several files at once</span>
        </div>
        <input
          ref={fileInputRef}
          id="ia-upload-files"
          className="sr-only"
          type="file"
          multiple
          aria-label="Choose files to upload to Internet Archive"
          onChange={(e) => {
            if (e.target.files) addFiles(e.target.files);
            e.target.value = '';
          }}
        />

        {queue.length > 0 ? (
          <ul className="queue-list" aria-label="Files waiting to upload">
            {queue.map((item) => (
              <li key={item.id} className={`queue-item queue-${item.status}`}>
                <span className="queue-kind" aria-hidden="true">
                  <IconMedia size={20} />
                </span>
                <div className="queue-main">
                  <span className="queue-name">
                    {item.file.name} <span className="tag">{kindLabel(item.kind)}</span>
                  </span>
                  <span className="queue-meta">
                    {formatBytes(item.file.size)} ·{' '}
                    {item.status === 'queued' && 'Waiting to upload'}
                    {item.status === 'uploading' &&
                      (item.progress !== null && item.progress > 0
                        ? `Uploading… ${item.progress}%`
                        : 'Uploading…')}
                    {item.status === 'done' && 'Uploaded'}
                    {item.status === 'error' && 'Did not upload'}
                    {item.status === 'cancelled' && 'Cancelled'}
                  </span>
                  {item.status === 'uploading' ? (
                    item.progress !== null && item.progress > 0 ? (
                      <progress
                        className="queue-progress"
                        value={item.progress}
                        max={100}
                        aria-label={`Uploading ${item.file.name}: ${item.progress} percent`}
                      />
                    ) : (
                      <Spinner label={`Sending ${item.file.name} to archive.org…`} />
                    )
                  ) : null}
                  {item.warnings?.map((warning) => (
                    <span key={warning} className="queue-meta" role="status">
                      Heads-up: {warning}
                    </span>
                  ))}
                  {item.error ? (
                    <span className="queue-error" role="alert">
                      {item.error}
                      {item.status === 'error' ? ' Next step: press Retry, or remove the file and add it again.' : ''}
                    </span>
                  ) : null}
                  {item.status === 'done' && item.url ? (
                    <span className="queue-meta">
                      <a href={item.url} onClick={(e) => { e.preventDefault(); void openExternalUrl(e.currentTarget.href); }}>
                        {item.url}
                      </a>
                    </span>
                  ) : null}
                </div>
                <div className="queue-actions">
                  {(item.status === 'queued' || item.status === 'uploading') && (
                    <button
                      type="button"
                      className="btn btn-small btn-ghost"
                      aria-label={`Cancel upload of ${item.file.name}`}
                      onClick={() => cancelItem(item)}
                    >
                      <IconX size={14} /> Cancel
                    </button>
                  )}
                  {(item.status === 'error' || item.status === 'cancelled') && (
                    <button
                      type="button"
                      className="btn btn-small"
                      aria-label={`Retry upload of ${item.file.name}`}
                      disabled={uploading || !session || session.validation !== 'verified'}
                      onClick={() => void runUploads(item.id)}
                    >
                      Retry
                    </button>
                  )}
                  {item.status !== 'uploading' && (
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label={`Remove ${item.file.name} from the list`}
                      onClick={() => setQueue((prev) => prev.filter((entry) => entry.id !== item.id))}
                    >
                      <IconTrash size={16} />
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="field-hint">No files added yet. Big videos are fine — they live on archive.org, not in your repo.</p>
        )}

        <div className="form-stack">
          <Field
            label="Item name (identifier)"
            htmlFor="ia-upload-id"
            hint="The archive.org address for this upload. It must be unique across all of archive.org. Leave blank and we suggest one from the title or first filename."
          >
            <input
              id="ia-upload-id"
              type="text"
              autoComplete="off"
              spellCheck={false}
              value={uploadId}
              onChange={(e) => {
                setUploadId(e.target.value);
                setNameCheck('idle');
                setFreeNameSuggestion('');
              }}
              placeholder={suggestedId || 'my-site-hero-video'}
              aria-invalid={Boolean(idProblem)}
            />
          </Field>
          {effectiveId ? (
            <p className="field-hint" role="status">
              Your item will live at{' '}
              <strong>archive.org/details/{effectiveId}</strong>
              {uploadId.trim() ? '' : ' (suggested — type your own above to change it)'}
            </p>
          ) : null}
          {idProblem ? (
            <p className="queue-error" role="alert">
              {idProblem}
            </p>
          ) : null}
          <div className="row-actions">
            <button
              type="button"
              className="btn btn-small btn-ghost"
              disabled={!effectiveId || Boolean(idProblem) || nameCheck === 'checking'}
              onClick={() => void checkName()}
            >
              {nameCheck === 'checking' ? 'Checking name…' : 'Check if this name is free'}
            </button>
            {nameCheck === 'free' ? <span role="status">Good news — that name looks free.</span> : null}
            {nameCheck === 'taken' ? (
              <span role="alert">
                That name is already taken on archive.org. If it is your own item, uploading adds files to it;
                otherwise pick a different name.
                {freeNameSuggestion ? (
                  <>
                    {' '}
                    <button
                      type="button"
                      className="link-btn"
                      onClick={() => {
                        setUploadId(freeNameSuggestion);
                        setNameCheck('free');
                        setFreeNameSuggestion('');
                      }}
                    >
                      Use “{freeNameSuggestion}” instead — it looks free
                    </button>
                  </>
                ) : null}
              </span>
            ) : null}
            {nameCheck === 'unknown' ? (
              <span role="status">Could not check that name from here — uploading will tell us if it is taken.</span>
            ) : null}
          </div>

          <div className="form-row">
            <Field label="Title (optional)" htmlFor="ia-title" hint="Shown on the archive.org page. Blank = filename.">
              <input
                id="ia-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Hero video for my site"
              />
            </Field>
            <Field label="Creator (optional)" htmlFor="ia-creator" hint="Who made it — your name or studio.">
              <input
                id="ia-creator"
                type="text"
                value={creator}
                onChange={(e) => setCreator(e.target.value)}
                placeholder="STANBEYOND"
              />
            </Field>
          </div>
        </div>

        {uploadError ? (
          <Banner kind="error" title="Upload needs attention">
            <p>{uploadError}</p>
          </Banner>
        ) : null}
        {uploadSuccess ? (
          <Banner kind="success" title="Upload complete">
            <p>{uploadSuccess}</p>
          </Banner>
        ) : null}

        <div className="row-actions">
          <button
            type="button"
            className="btn btn-primary btn-big"
            disabled={uploading || !session || session.validation !== 'verified' || queuedCount === 0}
            onClick={() => void runUploads()}
          >
            {uploading
              ? 'Uploading…'
              : `Upload ${queuedCount || ''} file${queuedCount === 1 ? '' : 's'} to Internet Archive`.replace('  ', ' ')}
          </button>
          {!session ? <span className="field-hint">Connect above to enable uploads.</span> : null}
          {session && session.validation !== 'verified' ? <span className="field-hint">Verify your keys above to enable uploads.</span> : null}
          {queue.some((item) => item.status === 'done') && !uploading ? (
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setQueue((prev) => prev.filter((item) => item.status !== 'done'))}
            >
              Clear finished files
            </button>
          ) : null}
        </div>
      </div>

      <div className="card">
        <h2>Uploaded this session</h2>
        {library.length === 0 ? (
          <EmptyState title="Nothing uploaded yet this session">
            <p>
              When an upload finishes, it appears here with its direct link, ready-to-paste embed code, and a
              one-click “insert into page” button.
            </p>
          </EmptyState>
        ) : (
          <ul className="library-list" aria-label="Media uploaded this session">
            {library.map((item) => {
              const embed =
                item.kind === 'file'
                  ? `<a href="${item.url}">${item.title || item.filename}</a>`
                  : iaAdapter.buildEmbed(item.kind, item.identifier, item.filename, item.title);
              return (
                <li key={item.id} className="library-item">
                  {item.kind === 'image' ? (
                    <img className="library-thumb" src={item.url} alt="" loading="lazy" width={72} height={54} />
                  ) : (
                    <span className="library-thumb library-thumb-icon" aria-hidden="true">
                      <IconMedia size={24} />
                      <small>{kindLabel(item.kind)}</small>
                    </span>
                  )}
                  <div className="library-main">
                    <strong>{item.filename}</strong>
                    <span className="queue-meta">
                      {kindLabel(item.kind)} · {formatBytes(item.size)} · archive.org/details/{item.identifier}
                    </span>
                    <span className="queue-meta library-url">{item.url}</span>
                    {linkChecks[item.id] ? (
                      <span role="status">{linkChecks[item.id]}</span>
                    ) : null}
                    <div className="row-actions">
                      <button
                        type="button"
                        className="btn btn-small"
                        aria-label={`Copy direct link for ${item.filename}`}
                        onClick={() => void copyText(`link-${item.id}`, item.url, 'Direct link copied.')}
                      >
                        <IconCopy size={14} /> {copiedKey === `link-${item.id}` ? 'Copied!' : 'Copy link'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-small"
                        aria-label={`Copy embed code for ${item.filename}`}
                        onClick={() => void copyText(`embed-${item.id}`, embed, 'Embed code copied.')}
                      >
                        <IconCopy size={14} /> {copiedKey === `embed-${item.id}` ? 'Copied!' : 'Copy embed'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-small btn-primary"
                        disabled={!canInsert}
                        title={canInsert ? `Insert into ${selectedPath}` : 'Pull a site and select a page in the Editor first'}
                        aria-label={`Insert ${item.filename} into ${selectedPath || 'current page'}`}
                        onClick={() => onInsertEmbed(embed)}
                      >
                        <IconPlus size={14} />
                        <span className="library-insert-full">Insert into {selectedPath || 'page'}</span>
                        <span className="library-insert-short">Insert</span>
                      </button>
                      <a
                        className="btn btn-small btn-ghost"
                        href={`https://archive.org/details/${item.identifier}`}
                        onClick={(e) => { e.preventDefault(); void openExternalUrl(e.currentTarget.href); }}
                        aria-label={`Open ${item.filename} on archive.org`}
                      >
                        Open on archive.org <IconExternal size={13} />
                      </a>
                      {ia.verifyHotlink ? (
                        <button
                          type="button"
                          className="btn btn-small btn-ghost"
                          aria-label={`Check that the link for ${item.filename} works`}
                          onClick={() => {
                            setLinkChecks((prev) => ({ ...prev, [item.id]: 'Checking link…' }));
                            void ia
                              .verifyHotlink?.(item.url)
                              .then((result) =>
                                setLinkChecks((prev) => ({ ...prev, [item.id]: result.message })),
                              )
                              .catch(() =>
                                setLinkChecks((prev) => ({
                                  ...prev,
                                  [item.id]: 'Could not check that link from here. Open it on archive.org to confirm.',
                                })),
                              );
                          }}
                        >
                          Check link
                        </button>
                      ) : null}
                    </div>
                    {!canInsert ? (
                      <span className="field-hint">Open a site and page in the Editor to enable Insert. Insert adds media at the end of the page — move it in the Editor afterwards. Copy embed = code to paste; Copy link = just the address.</span>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <details className="card advanced">
        <summary>Embed builder — code for media already on archive.org</summary>
        <div className="advanced-body">
          <p>
            Already uploaded something earlier? Enter its archive.org item name and filename to get ready-to-paste
            code for your page.
          </p>
          <div className="form-stack">
            <Field label="Media type" htmlFor="embed-kind">
              <select id="embed-kind" value={kind} onChange={(e) => setKind(e.target.value as EmbedKind)}>
                <option value="video">Video</option>
                <option value="audio">Audio</option>
                <option value="image">Image</option>
              </select>
            </Field>
            <div className="form-row">
              <Field label="Item name (identifier)" htmlFor="embed-id" hint="The part after archive.org/details/">
                <input
                  id="embed-id"
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  value={embedId}
                  onChange={(e) => setEmbedId(e.target.value)}
                  placeholder="my-site-hero-video"
                />
              </Field>
              <Field label="Filename in the item" htmlFor="embed-file">
                <input
                  id="embed-file"
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  value={embedFile}
                  onChange={(e) => setEmbedFile(e.target.value)}
                  placeholder="hero.mp4"
                />
              </Field>
            </div>
            <Field label={kind === 'image' ? 'Alt text (describe the image)' : 'Title'} htmlFor="embed-title">
              <input
                id="embed-title"
                type="text"
                value={embedTitle}
                onChange={(e) => setEmbedTitle(e.target.value)}
                placeholder={kind === 'image' ? 'Describe the image for screen readers' : 'Media title'}
              />
            </Field>
          </div>

          {markup ? (
            <>
              <h3 className="modal-subhead">Code to paste into your page</h3>
              <pre className="code-block" aria-label="Embed markup">
                {markup}
              </pre>
              <h3 className="modal-subhead">Preview</h3>
              <div className="embed-preview">
                {kind === 'video' ? (
                  <video controls preload="metadata" src={`https://archive.org/download/${embedId.trim()}/${encodeURIComponent(embedFile.trim())}`} />
                ) : kind === 'audio' ? (
                  <audio controls preload="metadata" src={`https://archive.org/download/${embedId.trim()}/${encodeURIComponent(embedFile.trim())}`} />
                ) : (
                  <img src={`https://archive.org/download/${embedId.trim()}/${encodeURIComponent(embedFile.trim())}`} alt={embedTitle || 'Embed preview'} loading="lazy" />
                )}
              </div>
              <div className="row-actions">
                <button
                  type="button"
                  className="btn btn-small"
                  onClick={() => void copyText('builder', markup, 'Embed code copied.')}
                >
                  <IconCopy size={15} /> {copiedKey === 'builder' ? 'Copied!' : 'Copy code'}
                </button>
                <button
                  type="button"
                  className="btn btn-small btn-primary"
                  disabled={!canInsert}
                  title={canInsert ? `Insert into ${selectedPath}` : 'Pull a site and select a page in the Editor first'}
                  onClick={() => onInsertEmbed(markup)}
                >
                  <IconPlus size={15} /> Insert into {selectedPath || 'current page'}
                </button>
              </div>
              {!canInsert ? <p className="field-hint">Pull a site in the Editor to enable one-click insert.</p> : null}
            </>
          ) : (
            <p className="field-hint">Enter an item name and filename (or upload above) and the code appears here.</p>
          )}
        </div>
      </details>
    </section>
  );
}

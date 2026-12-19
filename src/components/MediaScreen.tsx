import { useMemo, useState } from 'react';
import { iaAdapter, type IaSession } from './libAdapter';
import { errorMessage } from './model';
import { IconCheck, IconCopy, IconPlus } from './icons';
import { Banner, Field, Spinner } from './ui';

type EmbedKind = 'video' | 'audio' | 'image';

export function MediaScreen({
  session,
  onConnected,
  onDisconnect,
  email,
  onEmailChange,
  selectedPath,
  canInsert,
  onInsertEmbed,
  notify,
}: {
  session: IaSession | null;
  onConnected: (session: IaSession) => void;
  onDisconnect: () => void;
  email: string;
  onEmailChange: (email: string) => void;
  selectedPath: string;
  canInsert: boolean;
  onInsertEmbed: (markup: string) => void;
  notify: (kind: 'success' | 'error' | 'info', message: string) => void;
}) {
  const [password, setPassword] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);
  const [accessKey, setAccessKey] = useState('');
  const [secretKey, setSecretKey] = useState('');

  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadId, setUploadId] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [lastUpload, setLastUpload] = useState<{ identifier: string; url: string } | null>(null);

  const [kind, setKind] = useState<EmbedKind>('video');
  const [embedId, setEmbedId] = useState('');
  const [embedFile, setEmbedFile] = useState('');
  const [embedTitle, setEmbedTitle] = useState('');

  const markup = useMemo(() => {
    if (!embedId.trim() || !embedFile.trim()) return '';
    return iaAdapter.buildEmbed(kind, embedId.trim(), embedFile.trim(), embedTitle.trim());
  }, [kind, embedId, embedFile, embedTitle]);

  async function submitLogin(event: React.FormEvent) {
    event.preventDefault();
    setLoginBusy(true);
    try {
      const connected = await iaAdapter.xauthLogin(email.trim(), password);
      // Password is discarded immediately — only the returned S3 keys live on.
      setPassword('');
      onConnected(connected);
      notify('success', `Connected to Internet Archive as ${connected.email}.`);
    } catch (err) {
      notify('error', `Internet Archive sign-in failed: ${errorMessage(err)}`);
    } finally {
      setPassword('');
      setLoginBusy(false);
    }
  }

  function submitManualKeys(event: React.FormEvent) {
    event.preventDefault();
    if (!accessKey.trim() || !secretKey.trim()) {
      notify('error', 'Both the access key and secret key are needed.');
      return;
    }
    onConnected({
      email: email.trim() || 'manual S3 keys',
      keys: { access: accessKey.trim(), secret: secretKey.trim() } as IaSession['keys'],
    });
    setSecretKey('');
    notify('success', 'Internet Archive S3 keys saved for this session.');
  }

  async function submitUpload(event: React.FormEvent) {
    event.preventDefault();
    if (!session) {
      notify('error', 'Connect Internet Archive first.');
      return;
    }
    if (!uploadFile) {
      notify('error', 'Choose a file to upload.');
      return;
    }
    const identifier =
      uploadId.trim() ||
      uploadFile.name
        .toLowerCase()
        .replace(/\.[^.]+$/, '')
        .replace(/[^a-z0-9._-]+/g, '-')
        .replace(/^-+|-+$/g, '');
    setUploading(true);
    setUploadPct(null);
    try {
      const result = await iaAdapter.upload(session, uploadFile, identifier);
      setLastUpload(result);
      setEmbedId(result.identifier);
      setEmbedFile(uploadFile.name);
      setKind(
        uploadFile.type.startsWith('video/')
          ? 'video'
          : uploadFile.type.startsWith('audio/')
            ? 'audio'
            : 'image',
      );
      notify('success', `Uploaded to archive.org/details/${result.identifier} — embed markup is ready below.`);
    } catch (err) {
      notify('error', `Upload failed: ${errorMessage(err)}`);
    } finally {
      setUploading(false);
      setUploadPct(null);
    }
  }

  return (
    <section className="screen" aria-labelledby="media-heading">
      <div className="screen-head">
        <div>
          <h1 id="media-heading">Media — Internet Archive</h1>
          <p className="screen-sub">
            Host video, audio, and images on archive.org and hotlink them into your static pages — no media weight
            in the Git repo.
          </p>
        </div>
      </div>

      {session ? (
        <div className="card profile-card">
          <div className="profile-main">
            <strong>
              <IconCheck size={16} /> Connected as {session.email}
            </strong>
            <span>S3 keys held in memory for this session only.</span>
          </div>
          <button type="button" className="btn btn-ghost" onClick={onDisconnect}>
            Disconnect
          </button>
        </div>
      ) : (
        <div className="two-col">
          <div className="card">
            <h2>Sign in</h2>
            <form onSubmit={submitLogin} className="form-stack">
              <Field label="Internet Archive email" htmlFor="ia-email">
                <input
                  id="ia-email"
                  type="email"
                  autoComplete="username"
                  value={email}
                  onChange={(e) => onEmailChange(e.target.value)}
                  placeholder="you@example.com"
                  required
                />
              </Field>
              <Field
                label="Password"
                htmlFor="ia-password"
                hint="Used once to fetch your S3 keys via xauth, then discarded — it is never stored."
              >
                <input
                  id="ia-password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </Field>
              <button type="submit" className="btn btn-primary" disabled={loginBusy}>
                {loginBusy ? 'Signing in…' : 'Sign in to Internet Archive'}
              </button>
            </form>
          </div>

          <div className="card">
            <h2>Advanced: manual S3 keys</h2>
            <p>
              For accounts with two-factor authentication (xauth cannot complete 2FA). Get your keys from
              archive.org → account → S3 API keys.
            </p>
            <form onSubmit={submitManualKeys} className="form-stack">
              <Field label="Access key" htmlFor="ia-access-key">
                <input
                  id="ia-access-key"
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  value={accessKey}
                  onChange={(e) => setAccessKey(e.target.value)}
                />
              </Field>
              <Field label="Secret key" htmlFor="ia-secret-key" hint="Kept in memory for this session only.">
                <input
                  id="ia-secret-key"
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  value={secretKey}
                  onChange={(e) => setSecretKey(e.target.value)}
                />
              </Field>
              <button type="submit" className="btn">
                Use these keys
              </button>
            </form>
          </div>
        </div>
      )}

      <div className="two-col">
        <div className="card">
          <h2>Upload media</h2>
          <form onSubmit={submitUpload} className="form-stack">
            <Field label="File" htmlFor="ia-upload-file" hint="Video, audio, or image. Large files upload straight to archive.org.">
              <input
                id="ia-upload-file"
                type="file"
                accept="video/*,audio/*,image/*"
                onChange={(e) => setUploadFile(e.target.files?.[0] ?? null)}
              />
            </Field>
            {uploadFile ? (
              <p className="field-hint">
                {uploadFile.name} · {(uploadFile.size / 1024 / 1024).toFixed(2)} MB
              </p>
            ) : null}
            <Field
              label="Item identifier (optional)"
              htmlFor="ia-upload-id"
              hint="The archive.org/details/… name. Blank = derived from the filename. Must be unique across archive.org."
            >
              <input
                id="ia-upload-id"
                type="text"
                autoComplete="off"
                spellCheck={false}
                value={uploadId}
                onChange={(e) => setUploadId(e.target.value)}
                placeholder="my-site-hero-video"
              />
            </Field>
            <button type="submit" className="btn btn-primary" disabled={uploading || !session}>
              {uploading ? (
                <Spinner label={uploadPct !== null ? `Uploading… ${uploadPct}%` : 'Uploading…'} />
              ) : (
                'Upload to Internet Archive'
              )}
            </button>
            {!session ? <p className="field-hint">Connect Internet Archive above to enable uploads.</p> : null}
          </form>
          {lastUpload ? (
            <Banner kind="success" title="Upload complete">
              <p>
                <a href={`https://archive.org/details/${lastUpload.identifier}`} target="_blank" rel="noreferrer">
                  archive.org/details/{lastUpload.identifier}
                </a>
                <br />
                Direct file: <code>{lastUpload.url}</code>
              </p>
            </Banner>
          ) : null}
        </div>

        <div className="card">
          <h2>Embed builder</h2>
          <div className="form-stack">
            <Field label="Media type" htmlFor="embed-kind">
              <select id="embed-kind" value={kind} onChange={(e) => setKind(e.target.value as EmbedKind)}>
                <option value="video">Video</option>
                <option value="audio">Audio</option>
                <option value="image">Image</option>
              </select>
            </Field>
            <div className="form-row">
              <Field label="Item identifier" htmlFor="embed-id">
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
              <Field label="Filename in item" htmlFor="embed-file">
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
            <Field label={kind === 'image' ? 'Alt text' : 'Title'} htmlFor="embed-title">
              <input
                id="embed-title"
                type="text"
                value={embedTitle}
                onChange={(e) => setEmbedTitle(e.target.value)}
                placeholder={kind === 'image' ? 'Describe the image' : 'Media title'}
              />
            </Field>
          </div>

          {markup ? (
            <>
              <h3 className="modal-subhead">Markup</h3>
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
                  onClick={() => {
                    void navigator.clipboard?.writeText(markup);
                    notify('info', 'Embed markup copied.');
                  }}
                >
                  <IconCopy size={15} /> Copy markup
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
              {!canInsert ? (
                <p className="field-hint">Pull a site in the Editor to enable one-click insert.</p>
              ) : null}
            </>
          ) : (
            <p className="field-hint">Enter an identifier and filename (or upload above) to generate embed markup.</p>
          )}
        </div>
      </div>
    </section>
  );
}

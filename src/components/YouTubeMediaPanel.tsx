import { useCallback, useEffect, useMemo, useState } from 'react';
import { buildYouTubeEmbed, listUploadsPage, type YouTubeVideo } from '../lib/youtube';
import { openExternalUrl } from '../lib/externalLink';
import { youtubeAdapter, type YouTubeAuthorizationSession } from './libAdapter';
import { errorMessage, isAndroid, isTauri } from './model';
import { Banner, Field, Spinner } from './ui';

export function YouTubeMediaPanel({
  clientId,
  onClientIdChange,
  canInsert,
  onInsertEmbed,
  notify,
}: {
  clientId: string;
  onClientIdChange: (clientId: string) => void;
  canInsert: boolean;
  onInsertEmbed: (markup: string) => void;
  notify: (kind: 'success' | 'error' | 'info', message: string) => void;
}) {
  const desktopSupported = isTauri() && !isAndroid();
  const androidSupported = isTauri() && isAndroid();
  const [accessToken, setAccessToken] = useState('');
  const [videos, setVideos] = useState<YouTubeVideo[]>([]);
  const [playlistId, setPlaylistId] = useState('');
  const [nextPageToken, setNextPageToken] = useState('');
  const [totalResults, setTotalResults] = useState<number>();
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [pageBusy, setPageBusy] = useState(false);
  const [error, setError] = useState('');
  const [connected, setConnected] = useState(false);

  const showVideos = useCallback(async (token: string) => {
    const page = await listUploadsPage(token);
    setPlaylistId(page.playlistId);
    setVideos(page.videos);
    setNextPageToken(page.nextPageToken ?? '');
    setTotalResults(page.totalResults);
    setConnected(true);
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (!desktopSupported || !clientId.trim()) return () => { cancelled = true; };
    void youtubeAdapter.refreshAccessToken(clientId).then(async (token) => {
      if (!token || cancelled) return;
      setAccessToken(token);
      try {
        const page = await listUploadsPage(token);
        if (cancelled) return;
        setPlaylistId(page.playlistId);
        setVideos(page.videos);
        setNextPageToken(page.nextPageToken ?? '');
        setTotalResults(page.totalResults);
        setConnected(true);
      } catch (err) {
        if (!cancelled) setError(errorMessage(err));
      }
    }).catch((err) => {
      if (!cancelled) setError(errorMessage(err));
    });
    return () => { cancelled = true; };
  }, [clientId, desktopSupported]);

  async function connect() {
    if (desktopSupported && !clientId.trim()) {
      setError('Enter a Google OAuth desktop client ID to connect your YouTube channel.');
      return;
    }
    if (!desktopSupported && !androidSupported) {
      setError('YouTube Google sign-in is available in the desktop and Android apps.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      if (androidSupported) {
        const token = await youtubeAdapter.authorizeAndroid();
        setAccessToken(token);
        await showVideos(token);
        notify('success', 'Connected to Google. Your YouTube uploads are ready; reconnect after the access token expires.');
        return;
      }
      const session: YouTubeAuthorizationSession = await youtubeAdapter.startAuthorization(clientId);
      if (!await openExternalUrl(session.authorizationUrl)) throw new Error('Could not open Google sign-in in the system browser.');
      const token = await youtubeAdapter.finishAuthorization(clientId, session);
      setAccessToken(token);
      await showVideos(token);
      notify('success', 'Connected to your Google account. Your YouTube uploads are ready to browse.');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function loadMore() {
    if (!accessToken || !playlistId || !nextPageToken || pageBusy) return;
    setPageBusy(true);
    setError('');
    try {
      const page = await listUploadsPage(accessToken, playlistId, nextPageToken);
      setVideos((prev) => [...prev, ...page.videos]);
      setNextPageToken(page.nextPageToken ?? '');
      setTotalResults(page.totalResults);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setPageBusy(false);
    }
  }

  async function disconnect() {
    try {
      await youtubeAdapter.disconnect();
      setAccessToken('');
      setConnected(false);
      setVideos([]);
      setPlaylistId('');
      setNextPageToken('');
      setTotalResults(undefined);
      setError('');
      notify('info', 'Disconnected YouTube from this device.');
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  const filtered = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    if (!needle) return videos;
    return videos.filter((video) => `${video.title}\n${video.description}`.toLocaleLowerCase().includes(needle));
  }, [query, videos]);

  return (
    <section className="card youtube-media" aria-labelledby="youtube-media-heading">
      <div className="card-head-row">
        <div>
          <h2 id="youtube-media-heading">YouTube uploads</h2>
          <p className="muted">Browse your channel’s uploads and embed a video without copying its URL. StanPress reads your upload list; it never uploads videos to YouTube.</p>
        </div>
        {connected ? (
          <button type="button" className="btn btn-ghost" onClick={() => void disconnect()}>Disconnect</button>
        ) : null}
      </div>

      {!connected ? (
        <>
          {desktopSupported ? (
            <Field label="Google OAuth desktop client ID" htmlFor="youtube-client-id" hint="Create a Desktop app OAuth client in Google Cloud and enable YouTube Data API v3. The client ID is public; refresh tokens stay in device secure storage.">
              <input
                id="youtube-client-id"
                type="text"
                autoComplete="off"
                spellCheck={false}
                value={clientId}
                onChange={(event) => onClientIdChange(event.target.value)}
                placeholder="1234567890-abc.apps.googleusercontent.com"
              />
            </Field>
          ) : null}
          {desktopSupported ? (
            <button type="button" className="btn" onClick={() => void connect()} disabled={busy}>
              {busy ? <><Spinner /> Waiting for Google…</> : 'Connect Google account'}
            </button>
          ) : androidSupported ? (
            <>
              <Banner kind="info" title="Android Google authorization">
                StanPress requests only YouTube read-only access. Google identifies the Android OAuth client using this app’s package name and signing certificate. The short-lived access token stays in memory and is not saved.
              </Banner>
              <button type="button" className="btn" onClick={() => void connect()} disabled={busy}>
                {busy ? <><Spinner /> Waiting for Google…</> : 'Connect Google account'}
              </button>
            </>
          ) : (
            <Banner kind="info" title={isAndroid() ? 'Android authorization path' : 'Desktop sign-in required'}>
              The YouTube uploads browser currently uses the desktop app’s native loopback OAuth flow or the Android app’s native Google authorization flow.
            </Banner>
          )}
        </>
      ) : (
        <>
          <div className="youtube-toolbar">
            <Field label="Search loaded uploads" htmlFor="youtube-search" hint={`Searches the ${videos.length}${totalResults ? ` of ${totalResults}` : ''} uploads loaded so far.`}>
              <input id="youtube-search" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search titles and descriptions" />
            </Field>
          </div>
          {filtered.length ? (
            <div className="youtube-grid">
              {filtered.map((video) => (
                <article className="youtube-video" key={video.id}>
                  {video.thumbnailUrl ? <img src={video.thumbnailUrl} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <div className="youtube-thumb-placeholder">YouTube</div>}
                  <div className="youtube-video-body">
                    <strong title={video.title}>{video.title}</strong>
                    {video.publishedAt ? <small>{new Date(video.publishedAt).toLocaleDateString()}</small> : null}
                    <button type="button" className="btn btn-small" disabled={!canInsert} onClick={() => onInsertEmbed(buildYouTubeEmbed(video))}>
                      {canInsert ? 'Insert embed' : 'Select a page to insert'}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          ) : <p className="muted">{videos.length ? 'No loaded videos match that search.' : 'No uploads found on this channel.'}</p>}
          {nextPageToken ? <button type="button" className="btn btn-ghost" onClick={() => void loadMore()} disabled={pageBusy}>{pageBusy ? <><Spinner /> Loading…</> : 'Load more uploads'}</button> : null}
        </>
      )}
      {error ? <p role="alert" className="form-error">{error}</p> : null}
      {!canInsert && connected ? <p className="muted">Choose a site and page in the Editor before inserting a video.</p> : null}
    </section>
  );
}

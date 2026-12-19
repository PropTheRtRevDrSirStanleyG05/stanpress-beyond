import { useEffect, useRef, useState } from 'react';
import { githubAdapter } from './libAdapter';
import { errorMessage, type DeviceFlowStart, type UiUser } from './model';
import { IconCheck, IconCopy, IconExternal, IconGitHub } from './icons';
import { Banner, Field, Spinner } from './ui';

export function GitHubScreen({
  clientId,
  onClientIdChange,
  user,
  onConnected,
  onDisconnect,
  notify,
}: {
  clientId: string;
  onClientIdChange: (clientId: string) => void;
  user: UiUser | null;
  onConnected: (token: string, user: UiUser) => void;
  onDisconnect: () => void;
  notify: (kind: 'success' | 'error' | 'info', message: string) => void;
}) {
  const [flow, setFlow] = useState<DeviceFlowStart | null>(null);
  const [flowState, setFlowState] = useState<'idle' | 'starting' | 'waiting' | 'error'>('idle');
  const [flowError, setFlowError] = useState('');
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [pat, setPat] = useState('');
  const [patBusy, setPatBusy] = useState(false);
  const pollTimer = useRef<number | null>(null);
  const cancelled = useRef(false);

  useEffect(() => {
    cancelled.current = false;
    return () => {
      cancelled.current = true;
      if (pollTimer.current) window.clearTimeout(pollTimer.current);
    };
  }, []);

  useEffect(() => {
    if (!flow) return;
    setSecondsLeft(flow.expiresInSeconds);
    const ticker = window.setInterval(() => setSecondsLeft((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearInterval(ticker);
  }, [flow]);

  async function finishWithToken(token: string) {
    const profile = await githubAdapter.getMe(token);
    onConnected(token, profile);
    notify('success', `Connected to GitHub as ${profile.login}.`);
  }

  async function poll(started: DeviceFlowStart, intervalSeconds: number) {
    if (cancelled.current) return;
    try {
      const result = await githubAdapter.pollDeviceFlow(clientId.trim(), started.deviceCode);
      if (cancelled.current) return;
      if (result.status === 'authorized') {
        setFlow(null);
        setFlowState('idle');
        await finishWithToken(result.token);
        return;
      }
      if (result.status === 'error') {
        setFlowState('error');
        setFlowError(result.message);
        return;
      }
      const nextInterval = result.slowDown ? intervalSeconds + 5 : intervalSeconds;
      pollTimer.current = window.setTimeout(() => void poll(started, nextInterval), nextInterval * 1000);
    } catch (err) {
      if (cancelled.current) return;
      setFlowState('error');
      setFlowError(errorMessage(err));
    }
  }

  async function startDeviceFlow() {
    setFlowState('starting');
    setFlowError('');
    try {
      const started = await githubAdapter.startDeviceFlow(clientId.trim());
      setFlow(started);
      setFlowState('waiting');
      pollTimer.current = window.setTimeout(
        () => void poll(started, started.intervalSeconds),
        started.intervalSeconds * 1000,
      );
    } catch (err) {
      setFlowState('error');
      setFlowError(errorMessage(err));
    }
  }

  function cancelFlow() {
    if (pollTimer.current) window.clearTimeout(pollTimer.current);
    setFlow(null);
    setFlowState('idle');
  }

  async function submitPat(event: React.FormEvent) {
    event.preventDefault();
    if (!pat.trim()) return;
    setPatBusy(true);
    try {
      const profile = await githubAdapter.patLogin(pat.trim());
      onConnected(pat.trim(), profile);
      setPat('');
      notify('success', `Connected to GitHub as ${profile.login}.`);
    } catch (err) {
      notify('error', `PAT sign-in failed: ${errorMessage(err)}`);
    } finally {
      setPatBusy(false);
    }
  }

  return (
    <section className="screen" aria-labelledby="github-heading">
      <div className="screen-head">
        <div>
          <h1 id="github-heading">GitHub</h1>
          <p className="screen-sub">Native sign-in for pulling and atomically pushing your static sites.</p>
        </div>
      </div>

      {user ? (
        <div className="card profile-card">
          {user.avatarUrl ? (
            <img className="avatar" src={user.avatarUrl} alt="" width={56} height={56} />
          ) : (
            <span className="avatar avatar-fallback" aria-hidden="true">
              <IconGitHub size={28} />
            </span>
          )}
          <div className="profile-main">
            <strong>
              <IconCheck size={16} /> Connected as {user.login}
            </strong>
            <span>{user.name ?? 'GitHub account ready for pull / push.'}</span>
            {user.htmlUrl ? (
              <a href={user.htmlUrl} target="_blank" rel="noreferrer">
                View profile <IconExternal size={13} />
              </a>
            ) : null}
          </div>
          <button type="button" className="btn btn-ghost" onClick={onDisconnect}>
            Disconnect
          </button>
        </div>
      ) : null}

      <div className="two-col">
        <div className="card">
          <h2>Sign in with Device Flow</h2>
          <p>
            The recommended route: GitHub shows a short code, you approve it in your browser, and StanPress
            receives a token — no password ever touches this app.
          </p>

          <Field
            label="OAuth App client ID"
            htmlFor="github-client-id"
            hint="Pre-filled with the built-in StanPress Beyond OAuth App client ID (a public identifier — Device Flow uses no secret). Advanced/self-hosters: paste your own OAuth App client ID to override it, or clear the field to fall back to the built-in default. Stored only on this device."
          >
            <input
              id="github-client-id"
              type="text"
              autoComplete="off"
              spellCheck={false}
              value={clientId}
              onChange={(e) => onClientIdChange(e.target.value)}
              placeholder="Iv1.… or Ov23…"
            />
          </Field>

          {flowState === 'error' ? (
            <Banner kind="error" title="Device Flow problem">
              <p>{flowError}</p>
            </Banner>
          ) : null}

          {flow && flowState === 'waiting' ? (
            <div className="device-flow" role="status" aria-live="polite">
              <p>Enter this code on GitHub:</p>
              <div className="user-code-row">
                <code className="user-code">{flow.userCode}</code>
                <button
                  type="button"
                  className="btn btn-small btn-ghost"
                  onClick={() => {
                    void navigator.clipboard?.writeText(flow.userCode);
                    notify('info', 'Code copied.');
                  }}
                >
                  <IconCopy size={15} /> Copy
                </button>
              </div>
              <p>
                <a href={flow.verificationUri} target="_blank" rel="noreferrer">
                  {flow.verificationUri} <IconExternal size={13} />
                </a>
              </p>
              <Spinner label={`Waiting for approval… code expires in ${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, '0')}`} />
              <div className="row-actions">
                <button type="button" className="btn btn-ghost" onClick={cancelFlow}>
                  Cancel sign-in
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void startDeviceFlow()}
              disabled={flowState === 'starting'}
              title={!clientId.trim() ? 'Uses the built-in StanPress Beyond OAuth App' : undefined}
            >
              <IconGitHub size={17} />
              {flowState === 'starting' ? 'Starting…' : user ? 'Sign in again' : 'Sign in with GitHub'}
            </button>
          )}
          {!clientId.trim() ? (
            <p className="field-hint">Field cleared — Device Flow will use the built-in StanPress Beyond OAuth App.</p>
          ) : null}
        </div>

        <div className="card">
          <h2>Advanced: personal access token</h2>
          <p>
            Fallback if Device Flow is unavailable. Use a fine-grained token scoped to just your site repos with
            Contents read/write. The token is kept in memory for this session and never written into a repo.
          </p>
          <form onSubmit={submitPat} className="form-stack">
            <Field label="Personal access token" htmlFor="github-pat">
              <input
                id="github-pat"
                type="password"
                autoComplete="off"
                spellCheck={false}
                value={pat}
                onChange={(e) => setPat(e.target.value)}
                placeholder="github_pat_…"
              />
            </Field>
            <button type="submit" className="btn" disabled={patBusy || !pat.trim()}>
              {patBusy ? 'Checking token…' : 'Connect with token'}
            </button>
          </form>
          <p className="field-hint">
            Create one at GitHub → Settings → Developer settings → Personal access tokens. Revoke it there any
            time; StanPress cannot see it again after you disconnect.
          </p>
        </div>
      </div>
    </section>
  );
}

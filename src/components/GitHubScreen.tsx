import { useEffect, useRef, useState } from 'react';
import { githubAdapter, type DeviceFlowUiState, type GitHubRateLimitState } from './libAdapter';
import { errorMessage, formatWhen, type DeviceFlowStart, type UiUser } from './model';
import { IconCheck, IconCopy, IconExternal, IconGitHub } from './icons';
import { Banner, Field, Spinner } from './ui';
import { openExternalUrl } from '../lib/externalLink';
import {
  clearPendingDeviceFlow,
  loadPendingDeviceFlow,
  pendingSecondsLeft,
  savePendingDeviceFlow,
  type PendingDeviceFlow,
} from '../lib/deviceFlowSession';

type FlowState = 'idle' | 'starting' | 'waiting' | 'expired' | 'denied' | 'error';

/** Feature-detect adapter helpers so this screen also works if the
 *  adapter lands after (or before) the lib pieces behind them. */
const gh = githubAdapter as typeof githubAdapter & {
  describeError?: (err: unknown) => string;
  validatePatDetailed?: (
    token: string,
  ) => Promise<{ user: UiUser; warnings: string[]; scopes?: string[] }>;
  getRateLimitState?: () => Promise<GitHubRateLimitState | null>;
};

function plainError(err: unknown): string {
  try {
    return gh.describeError?.(err) || errorMessage(err);
  } catch {
    return errorMessage(err);
  }
}

function countdown(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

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
  onConnected: (token: string, user: UiUser) => boolean | Promise<boolean>;
  onDisconnect: () => void | Promise<void>;
  notify: (kind: 'success' | 'error' | 'info', message: string) => void;
}) {
  const [flow, setFlow] = useState<DeviceFlowStart | null>(null);
  const [flowState, setFlowState] = useState<FlowState>('idle');
  const [flowError, setFlowError] = useState('');
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [copied, setCopied] = useState(false);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [rateLimit, setRateLimit] = useState<GitHubRateLimitState | null>(null);
  const [pat, setPat] = useState('');
  const [patBusy, setPatBusy] = useState(false);
  const [patError, setPatError] = useState('');
  const [patWarnings, setPatWarnings] = useState<string[]>([]);
  const pollTimer = useRef<number | null>(null);
  const pendingRef = useRef<PendingDeviceFlow | null>(null);
  const pollGeneration = useRef(0);
  const cancelled = useRef(false);
  const codeHeadingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    cancelled.current = false;
    return () => {
      cancelled.current = true;
      if (pollTimer.current) window.clearTimeout(pollTimer.current);
    };
  }, []);

  // Resume a pending device flow after relaunch / tab switch: the code
  // approval happens in the system browser, so this screen routinely
  // unmounts and the app backgrounds while waiting. Never cancel on
  // blur/hide — poll immediately when visible again.
  useEffect(() => {
    if (!user) {
      const pending = loadPendingDeviceFlow();
      if (pending) beginWaiting(pending, true);
    }
    const resume = () => {
      const pending = pendingRef.current ?? loadPendingDeviceFlow();
      if (pending && !cancelled.current) beginWaiting(pending, true);
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') resume();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', resume);
    window.addEventListener('online', resume);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', resume);
      window.removeEventListener('online', resume);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Rate-limit / session banner: only when the adapter can actually tell us.
  useEffect(() => {
    let live = true;
    void gh
      .getRateLimitState?.()
      .then((state) => {
        if (live && state) setRateLimit(state);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [user]);

  useEffect(() => {
    if (!flow || flowState !== 'waiting') return;
    const tick = () => {
      const pending = pendingRef.current;
      if (pending) setSecondsLeft(pendingSecondsLeft(pending));
    };
    tick();
    const ticker = window.setInterval(tick, 1000);
    return () => window.clearInterval(ticker);
  }, [flow, flowState]);

  // Countdown reaching zero is the expired state — stop polling GitHub.
  useEffect(() => {
    const pending = pendingRef.current;
    if (flow && flowState === 'waiting' && pending && pendingSecondsLeft(pending) === 0) {
      if (pollTimer.current) window.clearTimeout(pollTimer.current);
      pendingRef.current = null;
      clearPendingDeviceFlow();
      setFlowState('expired');
    }
  }, [flow, flowState, secondsLeft]);

  useEffect(() => {
    if (flow && flowState === 'waiting') codeHeadingRef.current?.focus();
  }, [flow, flowState]);

  function onDeviceState(state: DeviceFlowUiState) {
    if (cancelled.current) return;
    if (state === 'expired') setFlowState('expired');
    else if (state === 'denied') setFlowState('denied');
  }

  async function finishWithToken(token: string, grantedScope?: string) {
    const profile = await githubAdapter.getMe(token);
    const saved = await onConnected(token, profile);
    const scopes = grantedScope
      ? grantedScope.split(/[,\s]+/).filter(Boolean)
      : await githubAdapter.tokenScopes(token).catch(() => null);
    if (scopes && !scopes.includes('repo')) {
      notify('error', 'Connected, but without private-repository access — private repos will be hidden. Disconnect and sign in again, approving private-repository access on GitHub.');
    }
    notify(
      saved ? 'success' : 'info',
      saved
        ? `Connected to GitHub as ${profile.login} — sign-in saved securely on this device.`
        : `Connected to GitHub as ${profile.login} for this session, but secure storage could not save the sign-in for next time.`,
    );
  }

  function schedulePoll(pending: PendingDeviceFlow, delaySeconds: number) {
    if (pollTimer.current) window.clearTimeout(pollTimer.current);
    const generation = ++pollGeneration.current;
    pollTimer.current = window.setTimeout(() => void poll(pending, generation), delaySeconds * 1000);
  }

  function endFlow(state: FlowState) {
    if (pollTimer.current) window.clearTimeout(pollTimer.current);
    pollGeneration.current += 1;
    pendingRef.current = null;
    clearPendingDeviceFlow();
    if (state !== 'waiting') setFlowState(state);
  }

  async function poll(pending: PendingDeviceFlow, generation: number) {
    if (cancelled.current || generation !== pollGeneration.current) return;
    if (pendingSecondsLeft(pending) === 0) {
      endFlow('expired');
      return;
    }
    try {
      const result = await githubAdapter.pollDeviceFlow(pending.clientId, pending.deviceCode, onDeviceState);
      if (cancelled.current || generation !== pollGeneration.current) return;
      if (result.status === 'authorized') {
        endFlow('idle');
        setFlow(null);
        await finishWithToken(result.token, result.scope);
        return;
      }
      if (result.status === 'error') {
        if (/denied/i.test(result.message)) { endFlow('denied'); return; }
        if (/expired/i.test(result.message)) { endFlow('expired'); return; }
        // Transient (network hiccup while backgrounded etc.): keep waiting
        // until the code itself expires — never cancel on blur/hide.
        schedulePoll(pending, pending.intervalSeconds);
        return;
      }
      if (result.slowDown) {
        pending = { ...pending, intervalSeconds: pending.intervalSeconds + 5 };
        pendingRef.current = pending;
        savePendingDeviceFlow(pending);
      }
      schedulePoll(pending, pending.intervalSeconds);
    } catch (err) {
      if (cancelled.current || generation !== pollGeneration.current) return;
      const message = errorMessage(err);
      if (/denied/i.test(message)) { endFlow('denied'); return; }
      if (/expired/i.test(message)) { endFlow('expired'); return; }
      // Offline/backgrounded fetch failure: keep the session alive and
      // retry; the foreground handler also polls immediately on return.
      schedulePoll(pending, pending.intervalSeconds);
    }
  }

  function beginWaiting(pending: PendingDeviceFlow, pollNow: boolean) {
    pendingRef.current = pending;
    savePendingDeviceFlow(pending);
    setSecondsLeft(pendingSecondsLeft(pending));
    setFlow({
      deviceCode: pending.deviceCode,
      userCode: pending.userCode,
      verificationUri: pending.verificationUri,
      intervalSeconds: pending.intervalSeconds,
      expiresInSeconds: pendingSecondsLeft(pending),
    });
    setFlowState('waiting');
    schedulePoll(pending, pollNow ? 0 : pending.intervalSeconds);
  }

  async function startDeviceFlow() {
    if (pollTimer.current) window.clearTimeout(pollTimer.current);
    pollGeneration.current += 1;
    pendingRef.current = null;
    clearPendingDeviceFlow();
    setFlow(null);
    setFlowState('starting');
    setFlowError('');
    setCopied(false);
    try {
      const started = await githubAdapter.startDeviceFlow(clientId.trim(), onDeviceState);
      if (cancelled.current) return;
      beginWaiting(
        {
          deviceCode: started.deviceCode,
          userCode: started.userCode,
          verificationUri: started.verificationUri,
          clientId: clientId.trim(),
          expiresAt: Date.now() + started.expiresInSeconds * 1000,
          intervalSeconds: started.intervalSeconds,
        },
        false,
      );
    } catch (err) {
      if (cancelled.current) return;
      setFlowState('error');
      setFlowError(plainError(err));
    }
  }

  function cancelFlow() {
    endFlow('idle');
    setFlow(null);
    setFlowError('');
  }

  async function openGitHubPage() {
    if (!flow) return;
    const opened = await openExternalUrl(flow.verificationUri);
    if (!opened) {
      try {
        await navigator.clipboard?.writeText(flow.verificationUri);
        notify('info', `Could not open the browser here — link copied: ${flow.verificationUri}`);
      } catch {
        notify('info', `Open this page in your browser: ${flow.verificationUri}`);
      }
    }
  }

  async function copyCode() {
    if (!flow) return;
    try {
      await navigator.clipboard?.writeText(flow.userCode);
      setCopied(true);
      notify('info', 'Code copied — paste it on the GitHub page.');
    } catch {
      notify('info', `Copy did not work here — type the code by hand: ${flow.userCode}`);
    }
  }

  async function submitPat(event: React.FormEvent) {
    event.preventDefault();
    if (!pat.trim()) return;
    setPatBusy(true);
    setPatError('');
    setPatWarnings([]);
    try {
      const detailed = gh.validatePatDetailed
        ? await gh.validatePatDetailed(pat.trim())
        : { user: await githubAdapter.patLogin(pat.trim()), warnings: [] as string[] };
      const saved = await onConnected(pat.trim(), detailed.user);
      setPat('');
      setPatWarnings(detailed.warnings);
      notify(
        saved ? 'success' : 'info',
        saved
          ? `Connected to GitHub as ${detailed.user.login} — sign-in saved securely on this device.`
          : `Connected to GitHub as ${detailed.user.login} for this session, but secure storage could not save the sign-in for next time.`,
      );
    } catch (err) {
      setPatError(plainError(err));
    } finally {
      setPatBusy(false);
    }
  }

  const step = flowState === 'waiting' || flowState === 'expired' || flowState === 'denied' ? 2 : 1;
  const rateLimitLow =
    rateLimit?.sessionExpired ||
    (rateLimit?.remaining !== undefined && rateLimit.remaining <= 10) ||
    Boolean(rateLimit?.message);

  return (
    <section className="screen" aria-labelledby="github-heading">
      <div className="screen-head">
        <div>
          <h1 id="github-heading">GitHub</h1>
          <p className="screen-sub">
            Your static sites live in GitHub repos. Connect once to pull a site, edit it here, and push it back.
          </p>
        </div>
      </div>

      {rateLimit && rateLimitLow ? (
        <Banner
          kind={rateLimit.sessionExpired ? 'error' : 'warn'}
          title={rateLimit.sessionExpired ? 'Your GitHub sign-in has expired' : 'GitHub rate limit'}
        >
          <p>
            {rateLimit.message ??
              (rateLimit.sessionExpired
                ? 'Sign in again below to keep pulling and pushing. Your sites and drafts are safe.'
                : `GitHub is nearly out of requests for now${rateLimit.remaining !== undefined ? ` (${rateLimit.remaining} left)` : ''}. Pulls and pushes may pause${rateLimit.resetAt ? ` until ${formatWhen(rateLimit.resetAt) || new Date(rateLimit.resetAt).toLocaleTimeString()}` : ' for a few minutes'}.`)}
          </p>
        </Banner>
      ) : null}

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
              <IconCheck size={16} /> Connected — ready to pull and push
            </strong>
            <span>
              {user.name ? `${user.name} (@${user.login})` : `@${user.login}`}
            </span>
            {user.htmlUrl ? (
              <a
                href={user.htmlUrl}
                onClick={(e) => {
                  e.preventDefault();
                  void openExternalUrl(user.htmlUrl!);
                }}
              >
                View your GitHub profile <IconExternal size={13} />
              </a>
            ) : null}
            {confirmDisconnect ? (
              <span role="alert">
                Disconnect GitHub? Your sites and local drafts stay in StanPress — you will just need to sign in
                again before the next pull or push.
              </span>
            ) : null}
          </div>
          {confirmDisconnect ? (
            <div className="row-actions">
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => {
                  void (async () => {
                    try {
                      await onDisconnect();
                      setConfirmDisconnect(false);
                      notify('info', 'GitHub disconnected and the saved sign-in was removed. Sites and local drafts are kept.');
                    } catch (err) {
                      notify('error', `Could not remove the saved GitHub sign-in: ${plainError(err)}`);
                    }
                  })();
                }}
              >
                Yes, disconnect
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => setConfirmDisconnect(false)}>
                Stay connected
              </button>
            </div>
          ) : (
            <button type="button" className="btn btn-ghost" onClick={() => setConfirmDisconnect(true)}>
              Disconnect
            </button>
          )}
        </div>
      ) : null}

      <div className="card">
        <h2>{user ? 'Sign in again' : 'Sign in with GitHub'}</h2>
        <p>
          No password ever touches StanPress. GitHub gives you a short code, you approve it on GitHub&apos;s own
          page, and StanPress finishes the connection by itself.
        </p>
        <p className="plain-note">
          What you are allowing: StanPress can read and write your repositories — including private ones, so
          private site repos show up and can publish — so it can pull and push. GitHub will ask you to approve
          that private-repository access. StanPress cannot see your password, and you can revoke access on
          GitHub at any time.
        </p>

        <ol className="steps" aria-label="GitHub sign-in steps">
          <li className={step > 1 ? 'step step-done' : 'step step-current'} aria-current={step === 1 ? 'step' : undefined}>
            <span className="step-num" aria-hidden="true">{step > 1 ? <IconCheck size={14} /> : '1'}</span>
            <span>
              <strong>Get your code</strong>
              <small>Press the button below and GitHub makes a one-time code.</small>
            </span>
          </li>
          <li className={step === 2 ? 'step step-current' : 'step'} aria-current={step === 2 ? 'step' : undefined}>
            <span className="step-num" aria-hidden="true">2</span>
            <span>
              <strong>Enter it at github.com/login/device</strong>
              <small>Copy the code, open that page, and paste it in.</small>
            </span>
          </li>
          <li className="step">
            <span className="step-num" aria-hidden="true">3</span>
            <span>
              <strong>Approve on GitHub</strong>
              <small>We finish automatically — no need to come back and press anything.</small>
            </span>
          </li>
        </ol>

        {flowState === 'error' ? (
          <Banner kind="error" title="Sign-in did not start">
            <p>{flowError}</p>
            <p>Next step: press “Get my code” to try again. If it keeps failing, check your internet connection.</p>
          </Banner>
        ) : null}

        {flowState === 'denied' ? (
          <Banner kind="warn" title="Sign-in was denied on GitHub">
            <p>
              Someone pressed “Cancel” (or denied access) on GitHub, so StanPress was not connected. Nothing
              changed. If that was not you, do not approve codes you did not ask for.
            </p>
            <div className="row-actions">
              <button type="button" className="btn btn-primary" onClick={() => void startDeviceFlow()}>
                Get a new code
              </button>
              <button type="button" className="btn btn-ghost" onClick={cancelFlow}>
                Not now
              </button>
            </div>
          </Banner>
        ) : flowState === 'expired' ? (
          <Banner kind="warn" title="That code expired">
            <p>Codes only last a few minutes, and this one ran out before it was approved. Get a fresh one:</p>
            <div className="row-actions">
              <button type="button" className="btn btn-primary" onClick={() => void startDeviceFlow()}>
                Get a new code
              </button>
              <button type="button" className="btn btn-ghost" onClick={cancelFlow}>
                Not now
              </button>
            </div>
          </Banner>
        ) : flow && flowState === 'waiting' ? (
          <div className="device-flow" role="status" aria-live="polite">
            <h3 ref={codeHeadingRef} tabIndex={-1} className="device-flow-heading">
              Your code — enter it on GitHub
            </h3>
            <div className="user-code-row">
              <code className="user-code" aria-label={`Your GitHub code is ${flow.userCode.split('').join(' ')}`}>
                {flow.userCode}
              </code>
              <button type="button" className="btn btn-primary btn-big" onClick={() => void copyCode()}>
                <IconCopy size={17} /> {copied ? 'Copied!' : 'Copy code'}
              </button>
              <button
                type="button"
                className="btn btn-big"
                onClick={() => void openGitHubPage()}
                aria-label="Open github.com/login/device in your browser"
              >
                Open GitHub in your browser <IconExternal size={15} />
              </button>
            </div>
            <p>
              Paste the code on that page and approve, then come back here — switching apps will not cancel
              sign-in. This screen updates by itself when GitHub says yes, even if you close and reopen
              StanPress before the code expires.
            </p>
            <Spinner
              label={`Waiting for you to approve on GitHub… code expires in ${countdown(secondsLeft)}`}
            />
            <div className="row-actions">
              <button type="button" className="btn btn-ghost" onClick={cancelFlow}>
                Cancel sign-in
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            className="btn btn-primary btn-big"
            onClick={() => void startDeviceFlow()}
            disabled={flowState === 'starting'}
          >
            <IconGitHub size={17} />
            {flowState === 'starting' ? 'Asking GitHub for a code…' : user ? 'Get a new code' : 'Get my code'}
          </button>
        )}
      </div>

      <details className="card advanced">
        <summary>Advanced — token sign-in and app settings</summary>
        <div className="advanced-body">
          <h2>Sign in with a token instead</h2>
          <p>
            A token is like a spare key for just your site repos. Only use this if the code sign-in above does not
            work for you. Make a fine-grained token on GitHub that can read and write <em>Contents</em> for your
            site repos only; the app saves it in secure credential storage on this device and removes it when you
            disconnect. It is never written into a repo.
          </p>
          {patError ? (
            <Banner kind="error" title="That token did not work">
              <p>{patError}</p>
              <p>
                Next step: check the token has not expired, was copied in full, and is allowed to read/write your
                site repos — or use the code sign-in above instead.
              </p>
            </Banner>
          ) : null}
          {patWarnings.length > 0 ? (
            <Banner kind="warn" title="Connected, with a heads-up">
              {patWarnings.map((warning) => (
                <p key={warning}>{warning}</p>
              ))}
            </Banner>
          ) : null}
          <form onSubmit={submitPat} className="form-stack">
            <Field
              label="Personal access token"
              htmlFor="github-pat"
              hint="Create one at GitHub → Settings → Developer settings → Personal access tokens. You can revoke it there any time."
            >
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
            <div className="row-actions">
              <button type="submit" className="btn" disabled={patBusy || !pat.trim()}>
                {patBusy ? 'Checking token…' : 'Connect with token'}
              </button>
            </div>
          </form>

          <h2>OAuth App client ID</h2>
          <Field
            label="Client ID"
            htmlFor="github-client-id"
            hint="Leave this as-is unless you run your own GitHub OAuth App. It is a public name tag for the app, not a password — code sign-in uses no secret. Clear the field to go back to the built-in StanPress Beyond app. Stored only on this device."
          >
            <input
              id="github-client-id"
              type="text"
              autoComplete="off"
              spellCheck={false}
              value={clientId}
              onChange={(e) => onClientIdChange(e.target.value)}
              placeholder="Ov23…"
            />
          </Field>
          {!clientId.trim() ? (
            <p className="field-hint">Field cleared — code sign-in will use the built-in StanPress Beyond app.</p>
          ) : null}
        </div>
      </details>
    </section>
  );
}

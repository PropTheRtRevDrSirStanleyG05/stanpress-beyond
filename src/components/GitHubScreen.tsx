import { useEffect, useRef, useState } from 'react';
import { githubAdapter, type DeviceFlowUiState, type GitHubRateLimitState } from './libAdapter';
import { errorMessage, formatWhen, type DeviceFlowStart, type UiUser } from './model';
import { IconCheck, IconCopy, IconExternal, IconGitHub } from './icons';
import { Banner, Field, Spinner } from './ui';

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
  onConnected: (token: string, user: UiUser) => void;
  onDisconnect: () => void;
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
  const flowStartedAt = useRef<number | null>(null);
  const cancelled = useRef(false);
  const codeHeadingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    cancelled.current = false;
    return () => {
      cancelled.current = true;
      if (pollTimer.current) window.clearTimeout(pollTimer.current);
    };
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
    const deadline = Date.now() + flow.expiresInSeconds * 1000;
    const tick = () => setSecondsLeft(Math.max(0, Math.ceil((deadline - Date.now()) / 1000)));
    tick();
    const ticker = window.setInterval(tick, 1000);
    return () => window.clearInterval(ticker);
  }, [flow, flowState]);

  // Countdown reaching zero is the expired state — stop polling GitHub.
  // Guarded by the flow's own lifetime so the initial 0 never triggers it.
  useEffect(() => {
    if (flow && flowState === 'waiting' && secondsLeft === 0 && flow.expiresInSeconds > 0) {
      const startedAt = flowStartedAt.current;
      if (startedAt && Date.now() - startedAt >= flow.expiresInSeconds * 1000 - 500) {
        if (pollTimer.current) window.clearTimeout(pollTimer.current);
        setFlowState('expired');
      }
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

  async function finishWithToken(token: string) {
    const profile = await githubAdapter.getMe(token);
    onConnected(token, profile);
    notify('success', `Connected to GitHub as ${profile.login} — ready to pull and push.`);
  }

  async function poll(started: DeviceFlowStart, intervalSeconds: number) {
    if (cancelled.current) return;
    try {
      const result = await githubAdapter.pollDeviceFlow(clientId.trim(), started.deviceCode, onDeviceState);
      if (cancelled.current) return;
      if (result.status === 'authorized') {
        setFlow(null);
        setFlowState('idle');
        await finishWithToken(result.token);
        return;
      }
      if (result.status === 'error') {
        if (/denied/i.test(result.message)) setFlowState('denied');
        else if (/expired/i.test(result.message)) setFlowState('expired');
        else {
          setFlowState('error');
          setFlowError(plainError(result.message));
        }
        return;
      }
      const nextInterval = result.slowDown ? intervalSeconds + 5 : intervalSeconds;
      pollTimer.current = window.setTimeout(() => void poll(started, nextInterval), nextInterval * 1000);
    } catch (err) {
      if (cancelled.current) return;
      const message = errorMessage(err);
      if (/denied/i.test(message)) setFlowState('denied');
      else if (/expired/i.test(message)) setFlowState('expired');
      else {
        setFlowState('error');
        setFlowError(plainError(err));
      }
    }
  }

  async function startDeviceFlow() {
    if (pollTimer.current) window.clearTimeout(pollTimer.current);
    setFlow(null);
    setFlowState('starting');
    setFlowError('');
    setCopied(false);
    try {
      const started = await githubAdapter.startDeviceFlow(clientId.trim(), onDeviceState);
      if (cancelled.current) return;
      flowStartedAt.current = Date.now();
      setSecondsLeft(started.expiresInSeconds);
      setFlow(started);
      setFlowState('waiting');
      pollTimer.current = window.setTimeout(
        () => void poll(started, started.intervalSeconds),
        started.intervalSeconds * 1000,
      );
    } catch (err) {
      if (cancelled.current) return;
      setFlowState('error');
      setFlowError(plainError(err));
    }
  }

  function cancelFlow() {
    if (pollTimer.current) window.clearTimeout(pollTimer.current);
    setFlow(null);
    setFlowState('idle');
    setFlowError('');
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
      onConnected(pat.trim(), detailed.user);
      setPat('');
      setPatWarnings(detailed.warnings);
      notify('success', `Connected to GitHub as ${detailed.user.login} — ready to pull and push.`);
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
              <a href={user.htmlUrl} target="_blank" rel="noreferrer">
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
                  setConfirmDisconnect(false);
                  onDisconnect();
                  notify('info', 'Disconnected from GitHub. Sign in again any time to pull or push.');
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
          What you are allowing: StanPress can read and write your site repos so it can pull and push. It cannot
          see your password, and you can revoke access on GitHub at any time.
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
              <a
                className="btn btn-big"
                href={flow.verificationUri}
                target="_blank"
                rel="noreferrer"
                aria-label="Open github.com/login/device in a new tab"
              >
                Open github.com/login/device <IconExternal size={15} />
              </a>
            </div>
            <p>
              Paste the code on that page and approve. This screen updates by itself when GitHub says yes.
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
            site repos only; it is kept for this session and never written into a repo.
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

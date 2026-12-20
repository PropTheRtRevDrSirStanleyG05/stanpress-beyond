// StanPress Beyond by STANBEYOND — pending GitHub device-flow session (GPLv2+)
//
// Real-device bug (v0.1.1 Android): approving the device code means
// switching to the system browser, which backgrounds the app. WebView
// timers throttle/stop while backgrounded and the screen unmounts on tab
// switches, so polling died and the user came back to "Sign-in did not
// start". The pending flow is therefore persisted (device_code is a
// short-lived, single-purpose code that expires in ~15 min and is useless
// after approval/expiry — it is cleared on every terminal state) and
// polling resumes on mount/foreground until expiry, approval, or denial.

export interface PendingDeviceFlow {
  deviceCode: string;
  userCode: string;
  verificationUri: string;
  clientId: string;
  /** Epoch ms when the code expires. */
  expiresAt: number;
  intervalSeconds: number;
}

export const DEVICE_FLOW_STORAGE_KEY = "stanpress-beyond:pending-device-flow";

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function defaultStorage(): KeyValueStorage | null {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

export function savePendingDeviceFlow(
  flow: PendingDeviceFlow,
  storage: KeyValueStorage | null = defaultStorage(),
): void {
  try {
    storage?.setItem(DEVICE_FLOW_STORAGE_KEY, JSON.stringify(flow));
  } catch {
    /* storage full/blocked: in-memory polling still works this session */
  }
}

export function clearPendingDeviceFlow(
  storage: KeyValueStorage | null = defaultStorage(),
): void {
  try {
    storage?.removeItem(DEVICE_FLOW_STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

/** Load the persisted flow if it is well-formed and not yet expired.
 *  Expired/malformed entries are cleared and reported as null. */
export function loadPendingDeviceFlow(
  now: number = Date.now(),
  storage: KeyValueStorage | null = defaultStorage(),
): PendingDeviceFlow | null {
  let raw: string | null = null;
  try {
    raw = storage?.getItem(DEVICE_FLOW_STORAGE_KEY) ?? null;
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<PendingDeviceFlow>;
    if (
      typeof parsed.deviceCode !== "string" || !parsed.deviceCode ||
      typeof parsed.userCode !== "string" || !parsed.userCode ||
      typeof parsed.expiresAt !== "number" || !Number.isFinite(parsed.expiresAt)
    ) {
      clearPendingDeviceFlow(storage);
      return null;
    }
    if (parsed.expiresAt <= now) {
      clearPendingDeviceFlow(storage);
      return null;
    }
    return {
      deviceCode: parsed.deviceCode,
      userCode: parsed.userCode,
      verificationUri:
        typeof parsed.verificationUri === "string" && parsed.verificationUri
          ? parsed.verificationUri
          : "https://github.com/login/device",
      clientId: typeof parsed.clientId === "string" ? parsed.clientId : "",
      expiresAt: parsed.expiresAt,
      intervalSeconds:
        typeof parsed.intervalSeconds === "number" && parsed.intervalSeconds >= 1
          ? parsed.intervalSeconds
          : 5,
    };
  } catch {
    clearPendingDeviceFlow(storage);
    return null;
  }
}

export function pendingSecondsLeft(flow: PendingDeviceFlow, now: number = Date.now()): number {
  return Math.max(0, Math.ceil((flow.expiresAt - now) / 1000));
}

/** Terminal poll outcomes end the session; everything else (pending,
 *  slow_down, transient network error while backgrounded) keeps waiting. */
export type DevicePollOutcome = "authorized" | "denied" | "expired" | "pending" | "transient-error";

export function isTerminalOutcome(outcome: DevicePollOutcome): boolean {
  return outcome === "authorized" || outcome === "denied" || outcome === "expired";
}

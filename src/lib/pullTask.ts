// App-level pull task manager (GPLv2+). Lives outside component
// lifecycle: switching in-app tabs never cancels a pull, progress is
// visible app-wide, and the task record persists (IndexedDB) so a
// pull interrupted by app-switching / OS killing the WebView resumes
// on foreground or relaunch. Honest Android limit: no foreground
// service — the OS may pause WebView network in background; we resume
// automatically instead of claiming background execution.
import type { KeyValueStore } from "./storage";
import type { PullProgress } from "./github";

export interface PullTaskRecord {
  siteId: string; owner: string; repo: string; branch: string;
  status: "running" | "interrupted" | "cancelled" | "done" | "failed";
  progress: PullProgress | null;
  startedAt: string; updatedAt: string;
  error?: string;
}
export type PullRunner<T> = (signal: AbortSignal,
  onProgress: (p: PullProgress) => void) => Promise<T>;

const KEY = "pull-task:current";

export class PullTaskManager<T = unknown> {
  private controller: AbortController | null = null;
  private listeners = new Set<(r: PullTaskRecord | null) => void>();
  record: PullTaskRecord | null = null;
  result: T | null = null;
  constructor(private store: KeyValueStore) {}

  subscribe(fn: (r: PullTaskRecord | null) => void): () => void {
    this.listeners.add(fn); fn(this.record);
    return () => this.listeners.delete(fn);
  }
  private emit(): void { for (const fn of this.listeners) fn(this.record); }
  private async persist(): Promise<void> {
    try {
      if (this.record) await this.store.set(KEY, this.record);
      else await this.store.delete(KEY);
    } catch { /* persistence is best-effort; pull itself continues */ }
  }
  get running(): boolean { return this.controller !== null; }

  async start(meta: Omit<PullTaskRecord, "status" | "progress" | "startedAt" | "updatedAt">,
    runner: PullRunner<T>): Promise<T> {
    if (this.controller) throw new Error("A pull is already running.");
    const now = new Date().toISOString();
    this.record = { ...meta, status: "running", progress: null, startedAt: now, updatedAt: now };
    this.result = null;
    const controller = new AbortController();
    this.controller = controller;
    this.emit(); await this.persist();
    let lastPersist = 0;
    try {
      if (controller.signal.aborted) throw new Error('Pull cancelled.');
      const result = await runner(controller.signal, (progress) => {
        if (!this.record) return;
        this.record = { ...this.record, progress, updatedAt: new Date().toISOString() };
        this.emit();
        const t = Date.now();
        if (t - lastPersist > 1000) { lastPersist = t; void this.persist(); }
      });
      this.result = result;
      this.record = { ...this.record!, status: "done", updatedAt: new Date().toISOString() };
      this.emit(); await this.persist();
      return result;
    } catch (err) {
      const cancelled = controller.signal.aborted;
      this.record = { ...this.record!,
        status: cancelled ? "cancelled" : "failed",
        error: err instanceof Error ? err.message : String(err),
        updatedAt: new Date().toISOString() };
      this.emit(); await this.persist();
      throw err;
    } finally { this.controller = null; }
  }

  cancel(): void { this.controller?.abort(); }

  /** Load persisted record; a "running" record with no live controller
   *  means the app was killed/backgrounded mid-pull → interrupted. */
  async loadPersisted(): Promise<PullTaskRecord | null> {
    try { this.record = (await this.store.get<PullTaskRecord>(KEY)) ?? null; }
    catch { this.record = null; }
    if (this.record?.status === "running" && !this.controller) {
      this.record = { ...this.record, status: "interrupted" };
      await this.persist();
    }
    this.emit();
    return this.record;
  }

  /** Resume an interrupted/failed/cancelled task with a fresh runner
   *  (blob cache makes already-downloaded files free). */
  async resume(runner: PullRunner<T>): Promise<T | null> {
    const r = this.record ?? (await this.loadPersisted());
    if (!r || this.controller || r.status === "done") return null;
    return this.start(
      { siteId: r.siteId, owner: r.owner, repo: r.repo, branch: r.branch }, runner);
  }
  async clear(): Promise<void> {
    if (this.controller) return;
    this.record = null; this.result = null; this.emit(); await this.persist();
  }
}

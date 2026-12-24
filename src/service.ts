import { CONSENT_TIMEOUT_MS, SEARCH_TIMEOUT_MS, STATUS_TTL_MS, SYNC_POLL_MS } from './constants.ts';
import { type SemanticHit, toHits } from './results.ts';
import { RpcCode, RuntimeError } from './runtime/errors.ts';
import type { CallOptions, NotificationHandler } from './runtime/client.ts';
import type { EmberwickSearchSettings } from './settings.ts';
import {
  NOT_SHARED,
  type RuntimeProblem,
  type VaultStatus,
  applyProgress,
  deriveVaultStatus,
  isBusy,
  moduleProblem,
} from './status.ts';

/** What the service needs from the runtime client; a fake in tests. */
export interface RuntimeLike {
  /** Calls a method; see `RuntimeClient.call`. */
  call<T = unknown>(method: string, params?: Record<string, unknown>, options?: CallOptions): Promise<T>;
  /** Listens to a notification; returns the unsubscribe function. */
  onNotification(method: string, handler: NotificationHandler): () => void;
  /** The latest `runtime.hello` result. */
  readonly hello: unknown;
  /** Lets the next connection attempt start the runtime; see `RuntimeClient.allowStart`. */
  allowStart(): void;
}

/** What the service needs from the vault. Implemented with Obsidian's API in `main.ts`. */
export interface VaultAccess {
  /** Absolute path of the vault folder, or null when the vault is not a local folder. */
  basePath(): string | null;
  /** The exact path of a file Obsidian knows at this vault path (any case), or null. */
  resolve(vaultPath: string): string | null;
}

/** What the plugin knows about the runtime and the vault's index. */
export type ServiceState =
  /** Not asked yet. */
  | { kind: 'unknown' }
  /** The user asked to start the runtime; waiting for it. */
  | { kind: 'starting' }
  /** Something blocks the semantic search. */
  | { kind: 'problem'; problem: RuntimeProblem; detail: string | null }
  /** The runtime works; `vault` says whether and how far the vault is indexed. */
  | { kind: 'ready'; vault: VaultStatus; runtimeVersion: string | null };

/** Progress of the "share vault" request. */
export type ShareState = 'idle' | 'waiting' | 'denied' | 'timeout' | 'no-manager' | 'failed';

/** Everything a panel renders besides its own results. */
export interface ServiceSnapshot {
  /** Runtime and index state. */
  state: ServiceState;
  /** The sharing request and, for `failed`, the runtime's message. */
  share: { state: ShareState; detail: string | null };
}

/** The answer to one search. */
export type SearchOutcome =
  | { kind: 'hits'; hits: SemanticHit[] }
  | { kind: 'not-shared' }
  | { kind: 'problem'; problem: RuntimeProblem; detail: string | null };

/** Receives every new snapshot. */
export type SnapshotListener = (snapshot: ServiceSnapshot) => void;

/**
 * Maps a failed call to what the panels explain.
 *
 * @param error - What the call rejected with.
 * @returns The problem and a detail for the user, if any.
 */
export function problemFromError(error: unknown): { problem: RuntimeProblem; detail: string | null } {
  if (!(error instanceof RuntimeError)) {
    return { problem: 'error', detail: error instanceof Error ? error.message : String(error) };
  }
  switch (error.kind) {
    case 'not-running':
    case 'start-failed':
    case 'no-account':
      return { problem: error.kind, detail: null };
    case 'unreachable':
    case 'timeout':
    case 'closed':
      return { problem: 'unreachable', detail: error.message };
    case 'protocol':
      return { problem: 'protocol', detail: null };
    case 'rpc':
      switch (error.code) {
        case RpcCode.MODEL_MISSING:
          return { problem: 'model-missing', detail: null };
        case RpcCode.MODULE_DISABLED:
          return { problem: 'module-disabled', detail: null };
        case RpcCode.SERVICE_UNAVAILABLE:
          return { problem: 'unavailable', detail: error.message };
        case -32601:
          return { problem: 'unsupported', detail: null };
        default:
          return { problem: 'error', detail: error.message };
      }
    default:
      return { problem: 'error', detail: error.message };
  }
}

/**
 * The plugin's view of the runtime, shared by every panel: whether it is installed, whether
 * the vault is shared and indexed, searching, sharing and watching a sync.
 *
 * Status answers are cached for a short time, so typing does not ask the runtime for its
 * state on every query, and polling only runs while a panel shows a sync in progress.
 */
export class SemanticService {
  private readonly runtime: RuntimeLike;
  private readonly vault: VaultAccess;
  private readonly settings: () => EmberwickSearchSettings;
  private readonly listeners = new Set<SnapshotListener>();
  private readonly offProgress: () => void;
  private snap: ServiceSnapshot = { state: { kind: 'unknown' }, share: { state: 'idle', detail: null } };
  private checkedAt = 0;
  private refreshing: Promise<ServiceState> | null = null;
  private watchers = 0;
  private pollTimer: number | null = null;
  private disposed = false;

  /**
   * @param runtime - The runtime client.
   * @param vault - Access to the vault's base path and files.
   * @param settings - Returns the current settings.
   */
  constructor(runtime: RuntimeLike, vault: VaultAccess, settings: () => EmberwickSearchSettings) {
    this.runtime = runtime;
    this.vault = vault;
    this.settings = settings;
    this.offProgress = runtime.onNotification('index.progress', (params) => this.onProgress(params));
  }

  /** The current snapshot. */
  get snapshot(): ServiceSnapshot {
    return this.snap;
  }

  /**
   * Calls `listener` with every new snapshot until the returned function is called.
   *
   * @param listener - Gets each new snapshot.
   * @returns A function that stops the updates.
   */
  subscribe(listener: SnapshotListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * The runtime and vault state, from the cache while it is fresh.
   *
   * @returns The current state.
   */
  ensureStatus(): Promise<ServiceState> {
    const kind = this.snap.state.kind;
    if (kind !== 'unknown' && kind !== 'starting' && Date.now() - this.checkedAt < STATUS_TTL_MS) {
      return Promise.resolve(this.snap.state);
    }
    return this.refreshStatus();
  }

  /**
   * Asks the runtime for its modules and the shared folders (starting it if needed).
   * Concurrent callers share one request.
   *
   * @returns The new state.
   */
  refreshStatus(): Promise<ServiceState> {
    this.refreshing ??= this.loadStatus().finally(() => {
      this.refreshing = null;
    });
    return this.refreshing;
  }

  /**
   * Starts the runtime because the user asked, and loads the status once it answers. The
   * state is `starting` meanwhile; the runtime gets about 15 s to open its pipe.
   *
   * @returns The new state.
   */
  async startRuntime(): Promise<ServiceState> {
    if (this.snap.state.kind !== 'starting') {
      // A check that is already running must not use up the permission to start.
      if (this.refreshing !== null) {
        await this.refreshing;
      }
      this.runtime.allowStart();
      this.setState({ kind: 'starting' }, false);
    }
    return this.refreshStatus();
  }

  /**
   * Searches the vault by meaning.
   *
   * @param query - Cleaned query words.
   * @returns Hits, `not-shared`, or the problem that blocks the search. Never rejects.
   */
  async search(query: string): Promise<SearchOutcome> {
    const base = this.vault.basePath();
    if (base === null) {
      return { kind: 'problem', problem: 'no-vault-path', detail: null };
    }
    const state = await this.ensureStatus();
    if (state.kind === 'problem') {
      return state;
    }
    if (state.kind === 'ready' && state.vault.coverage === 'none') {
      return { kind: 'not-shared' };
    }
    const settings = this.settings();
    try {
      const response = await this.runtime.call(
        'index.search',
        {
          query,
          mode: 'semantic',
          kind: 'note',
          folder: base,
          k: Math.min(100, settings.maxResults + 4),
          min_score: settings.minScore,
          per_note: true,
        },
        { timeoutMs: SEARCH_TIMEOUT_MS },
      );
      return {
        kind: 'hits',
        hits: toHits(response, {
          vaultBase: base,
          minScore: settings.minScore,
          limit: settings.maxResults,
          resolve: (p) => this.vault.resolve(p),
        }),
      };
    } catch (error) {
      if (error instanceof RuntimeError && error.kind === 'rpc' && error.code === RpcCode.NOT_APPROVED) {
        // Revoked in the runtime's manager since the last status check.
        this.setState({ kind: 'ready', vault: NOT_SHARED, runtimeVersion: this.runtimeVersion() });
        return { kind: 'not-shared' };
      }
      const problem = problemFromError(error);
      if (problem.problem !== 'error') {
        this.setState({ kind: 'problem', ...problem });
      }
      return { kind: 'problem', ...problem };
    }
  }

  /**
   * Asks the runtime to share the vault for notes. The runtime shows its consent dialog;
   * this waits for the user's answer (up to two minutes) and then reloads the status.
   *
   * @returns True when the vault is shared now.
   */
  async shareVault(): Promise<boolean> {
    const base = this.vault.basePath();
    if (base === null || this.snap.share.state === 'waiting') {
      return false;
    }
    this.setShare('waiting', null);
    try {
      await this.runtime.call('index.add_folder', { path: base, kind: 'notes' }, { timeoutMs: CONSENT_TIMEOUT_MS });
    } catch (error) {
      if (error instanceof RuntimeError && error.kind === 'rpc') {
        switch (error.code) {
          case RpcCode.CONSENT_DENIED:
            this.setShare('denied', null);
            return false;
          case RpcCode.CONSENT_TIMEOUT:
            this.setShare('timeout', null);
            return false;
          case RpcCode.CONSENT_UNAVAILABLE:
            this.setShare('no-manager', null);
            return false;
          default:
            break;
        }
      }
      if (error instanceof RuntimeError && error.kind === 'timeout') {
        this.setShare('timeout', null);
        return false;
      }
      this.setShare('failed', problemFromError(error).detail);
      return false;
    }
    this.setShare('idle', null);
    await this.refreshStatus();
    return true;
  }

  /**
   * Starts a sync of the vault's folders right away.
   *
   * @returns False when the vault is not shared or the runtime refused.
   */
  async syncNow(): Promise<boolean> {
    const state = await this.refreshStatus();
    if (state.kind !== 'ready' || state.vault.indexIds.length === 0) {
      return false;
    }
    try {
      for (const index of state.vault.indexIds) {
        await this.runtime.call('index.sync', { index });
      }
    } catch {
      return false;
    }
    await this.refreshStatus();
    return true;
  }

  /**
   * Marks a panel as showing the index state. While at least one does and the index is
   * being built, the status is polled so the progress moves.
   *
   * @returns A function to call when the panel no longer shows it.
   */
  watch(): () => void {
    this.watchers += 1;
    this.updatePolling();
    let released = false;
    return () => {
      if (!released) {
        released = true;
        this.watchers -= 1;
        this.updatePolling();
      }
    };
  }

  /** Stops polling and listening; for the plugin's unload. */
  dispose(): void {
    this.disposed = true;
    this.offProgress();
    this.listeners.clear();
    this.stopPolling();
  }

  private async loadStatus(): Promise<ServiceState> {
    const base = this.vault.basePath();
    let state: ServiceState;
    if (base === null) {
      state = { kind: 'problem', problem: 'no-vault-path', detail: null };
    } else {
      try {
        const list = await this.runtime.call('index.list');
        const blocked = moduleProblem(this.runtime.hello);
        state =
          blocked !== null
            ? { kind: 'problem', problem: blocked, detail: null }
            : { kind: 'ready', vault: deriveVaultStatus(list, base), runtimeVersion: this.runtimeVersion() };
      } catch (error) {
        state = { kind: 'problem', ...problemFromError(error) };
      }
    }
    this.setState(state);
    return state;
  }

  private runtimeVersion(): string | null {
    const hello = this.runtime.hello;
    if (typeof hello === 'object' && hello !== null) {
      const version = (hello as Record<string, unknown>)['version'];
      return typeof version === 'string' ? version : null;
    }
    return null;
  }

  private onProgress(params: unknown): void {
    const state = this.snap.state;
    if (state.kind !== 'ready') {
      return;
    }
    const p = params as { phase?: unknown; index?: unknown } | null;
    if (p?.phase === 'done' && typeof p.index === 'string' && state.vault.indexIds.includes(p.index)) {
      void this.refreshStatus();
      return;
    }
    const vault = applyProgress(state.vault, params);
    if (vault !== state.vault) {
      this.setState({ ...state, vault }, false);
    }
  }

  private setState(state: ServiceState, checked = true): void {
    if (checked) {
      this.checkedAt = Date.now();
    }
    this.snap = { ...this.snap, state };
    this.emit();
    this.updatePolling();
  }

  private setShare(state: ShareState, detail: string | null): void {
    this.snap = { ...this.snap, share: { state, detail } };
    this.emit();
  }

  private emit(): void {
    if (this.disposed) {
      return;
    }
    for (const listener of this.listeners) {
      listener(this.snap);
    }
  }

  private updatePolling(): void {
    const state = this.snap.state;
    const busy = state.kind === 'ready' && isBusy(state.vault);
    if (this.disposed || this.watchers <= 0 || !busy) {
      this.stopPolling();
      return;
    }
    this.pollTimer ??= window.setInterval(() => {
      void this.refreshStatus();
    }, SYNC_POLL_MS);
  }

  private stopPolling(): void {
    if (this.pollTimer !== null) {
      window.clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }
}

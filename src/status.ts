import { isWithin } from './paths.ts';

/** Something that keeps the semantic search from working, as the panels explain it. */
export type RuntimeProblem =
  | 'not-running'
  | 'start-failed'
  | 'no-account'
  | 'unreachable'
  | 'protocol'
  | 'unsupported'
  | 'model-missing'
  | 'module-disabled'
  | 'unavailable'
  | 'no-vault-path'
  | 'error';

/** How much of the vault the runtime may read for this plugin. */
export type VaultCoverage = 'full' | 'partial' | 'none';

/** State of the index as `index.list` reports it, merged over all folders of the vault. */
export type IndexState = 'new' | 'queued' | 'syncing' | 'pending' | 'ready';

/** Progress of a running sync. */
export interface SyncProgress {
  /** `scan`, `read`, `embed` (or a phase for photos, which this plugin does not show). */
  phase: string;
  /** Items done in this phase: notes for `read`, sections for `embed`. */
  done: number;
  /** Items in this phase. */
  total: number;
}

/** What the plugin knows about the vault's index. */
export interface VaultStatus {
  /** Whether the vault, parts of it, or nothing is shared with this plugin. */
  coverage: VaultCoverage;
  /** The most active state of the folders that cover the vault, or null if none does. */
  state: IndexState | null;
  /** Progress while syncing, else null. */
  progress: SyncProgress | null;
  /** Notes in the covering folders, or null when unknown. */
  files: number | null;
  /** Notes and sections that still wait to be read or embedded. */
  pending: number;
  /** Last complete sync of the oldest covering folder (ms since 1970), or null. */
  syncedAt: number | null;
  /** Shared folders that cover the vault (the vault itself, a parent or subfolders). */
  sharedPaths: string[];
  /** Runtime ids of those folders. */
  indexIds: string[];
}

/** An object, or null for anything else. */
function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** A finite number, or null. */
function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** Order of states when several folders cover the vault: the busiest one wins. */
const STATE_RANK: Record<IndexState, number> = { syncing: 4, queued: 3, new: 2, pending: 1, ready: 0 };

/** The state word of one entry, or `ready` for anything this plugin does not know. */
function entryState(value: unknown): IndexState {
  return typeof value === 'string' && value in STATE_RANK ? (value as IndexState) : 'ready';
}

/** Whether an entry is shared for notes; entries from before photos existed have no `content`. */
function sharedForNotes(entry: Record<string, unknown>): boolean {
  const content = entry['content'];
  return !Array.isArray(content) || content.includes('notes');
}

/** The status of a vault nothing covers. */
export const NOT_SHARED: VaultStatus = Object.freeze({
  coverage: 'none',
  state: null,
  progress: null,
  files: null,
  pending: 0,
  syncedAt: null,
  sharedPaths: [],
  indexIds: [],
});

/**
 * Works out from `index.list` whether and how the vault is shared and how far its index is.
 *
 * A folder covers the vault fully when it is the vault or a parent of it, partly when it
 * lies inside the vault. Folders shared only for photos do not count.
 *
 * @param list - The `result` of `index.list`.
 * @param vaultBase - Absolute path of the vault folder.
 * @returns The merged status; {@link NOT_SHARED} when no folder covers the vault.
 */
export function deriveVaultStatus(list: unknown, vaultBase: string): VaultStatus {
  const entries = asRecord(list)?.['indexes'];
  if (!Array.isArray(entries)) {
    return NOT_SHARED;
  }
  let full = false;
  let partial = false;
  let state: IndexState | null = null;
  let progress: SyncProgress | null = null;
  let files: number | null = null;
  let pending = 0;
  let syncedAt: number | null = null;
  let neverSynced = false;
  const sharedPaths: string[] = [];
  const indexIds: string[] = [];
  for (const item of entries) {
    const entry = asRecord(item);
    const path = entry === null ? null : entry['path'];
    if (entry === null || typeof path !== 'string' || !sharedForNotes(entry)) {
      continue;
    }
    if (isWithin(vaultBase, path)) {
      full = true;
    } else if (isWithin(path, vaultBase)) {
      partial = true;
    } else {
      continue;
    }
    sharedPaths.push(path);
    if (typeof entry['index'] === 'string') {
      indexIds.push(entry['index']);
    }
    const s = entryState(entry['state']);
    if (state === null || STATE_RANK[s] > STATE_RANK[state]) {
      state = s;
    }
    const sync = asRecord(entry['sync']);
    if (s === 'syncing' && sync !== null && typeof sync['phase'] === 'string') {
      progress = {
        phase: sync['phase'],
        done: asNumber(sync['done']) ?? 0,
        total: asNumber(sync['total']) ?? 0,
      };
    }
    const n = asNumber(entry['files']);
    if (n !== null) {
      files = (files ?? 0) + n;
    }
    pending += (asNumber(entry['pending_files']) ?? 0) + (asNumber(entry['pending_chunks']) ?? 0);
    const synced = asNumber(entry['synced_at']);
    if (synced === null) {
      neverSynced = true;
    } else if (syncedAt === null || synced < syncedAt) {
      syncedAt = synced;
    }
  }
  if (!full && !partial) {
    return NOT_SHARED;
  }
  return {
    coverage: full ? 'full' : 'partial',
    state,
    progress: state === 'syncing' ? progress : null,
    files,
    pending,
    syncedAt: neverSynced ? null : syncedAt,
    sharedPaths,
    indexIds,
  };
}

/**
 * Applies an `index.progress` notification to a status, so progress moves between polls.
 *
 * @param status - The status to update; it is not changed.
 * @param params - The notification's `params`.
 * @returns An updated copy, or `status` itself when the notification is about another
 *   folder or says nothing new. A `done` phase leaves the status for the next poll.
 */
export function applyProgress(status: VaultStatus, params: unknown): VaultStatus {
  const p = asRecord(params);
  if (p === null || typeof p['index'] !== 'string' || !status.indexIds.includes(p['index'])) {
    return status;
  }
  const phase = p['phase'];
  if (typeof phase !== 'string' || phase === 'done') {
    return status;
  }
  return {
    ...status,
    state: 'syncing',
    progress: { phase, done: asNumber(p['done']) ?? 0, total: asNumber(p['total']) ?? 0 },
  };
}

/**
 * Whether a status describes an index that is still being built or about to be, so a
 * visible panel should keep watching it.
 *
 * @param status - The vault status.
 * @returns True for `new`, `queued` and `syncing`.
 */
export function isBusy(status: VaultStatus): boolean {
  return status.state === 'new' || status.state === 'queued' || status.state === 'syncing';
}

/**
 * Checks the modules a semantic search needs (`index` and `embed`) in the answer to
 * `runtime.hello`.
 *
 * @param hello - The `result` of `runtime.hello`.
 * @returns The problem that blocks the search, or null when both modules can run.
 */
export function moduleProblem(hello: unknown): RuntimeProblem | null {
  const modules = asRecord(asRecord(hello)?.['modules']);
  if (modules === null) {
    return null;
  }
  const index = asRecord(modules['index']);
  if (index === null) {
    return 'unsupported';
  }
  for (const module of [index, asRecord(modules['embed'])]) {
    switch (module?.['state']) {
      case 'not_installed':
        return 'model-missing';
      case 'disabled':
        return 'module-disabled';
      case 'unavailable':
        return 'unavailable';
      default:
        break;
    }
  }
  return null;
}

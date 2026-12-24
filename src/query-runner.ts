import { QUERY_DEBOUNCE_MS } from './constants.ts';
import { cleanQuery } from './query.ts';

/** Callbacks of a {@link QueryRunner}. Only the latest query ever reaches them. */
export interface QueryRunnerHandlers<R> {
  /**
   * The cleaned query changed. Called right away, before the debounce, so a panel can
   * hide or clear itself; `null` means there is nothing to search.
   */
  onQuery(query: string | null): void;
  /** The search for the latest query started (after the debounce). */
  onSearching(query: string): void;
  /** The result of the latest query. Results of older queries are dropped. */
  onResult(query: string, result: R): void;
  /** The search for the latest query threw. */
  onError(query: string, error: unknown): void;
}

/**
 * Turns keystrokes into searches: cleans the query, waits until typing pauses, and drops
 * responses that arrive after a newer query was typed. The runtime cannot cancel a search,
 * so stale responses are ignored rather than aborted.
 */
export class QueryRunner<R> {
  private readonly search: (query: string) => Promise<R>;
  private readonly handlers: QueryRunnerHandlers<R>;
  private readonly debounceMs: number;
  private readonly clean: (raw: string) => string | null;
  private lastRaw: string | null = null;
  private current: string | null = null;
  private seq = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;

  /**
   * @param search - Runs one search; its promise may settle in any order.
   * @param handlers - Receives queries, results and errors of the latest query only.
   * @param debounceMs - Pause in typing before a search starts.
   * @param clean - Turns the raw query into search words, or null to skip.
   */
  constructor(
    search: (query: string) => Promise<R>,
    handlers: QueryRunnerHandlers<R>,
    debounceMs: number = QUERY_DEBOUNCE_MS,
    clean: (raw: string) => string | null = cleanQuery,
  ) {
    this.search = search;
    this.handlers = handlers;
    this.debounceMs = debounceMs;
    this.clean = clean;
  }

  /** The cleaned query the runner currently stands for, or null. */
  get query(): string | null {
    return this.current;
  }

  /**
   * Takes the raw text of a search field. Repeated or equivalent texts (that clean to
   * the same words) start nothing new.
   *
   * @param raw - The text as typed, with search operators.
   */
  update(raw: string): void {
    if (raw === this.lastRaw) {
      return;
    }
    this.lastRaw = raw;
    const query = this.clean(raw);
    if (query === this.current) {
      return;
    }
    this.current = query;
    const seq = this.invalidate();
    this.handlers.onQuery(query);
    if (query !== null) {
      this.timer = setTimeout(() => this.run(seq), this.debounceMs);
    }
  }

  /** Searches the current query again right away, e.g. after the vault was shared. */
  rerun(): void {
    const seq = this.invalidate();
    if (this.current !== null) {
      this.run(seq);
    }
  }

  /** Forgets the pending search and every response still on its way. */
  cancel(): void {
    this.invalidate();
  }

  /** Makes every earlier search stale; returns the sequence number of the next one. */
  private invalidate(): number {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.seq += 1;
    return this.seq;
  }

  private run(seq: number): void {
    this.timer = null;
    const query = this.current;
    if (seq !== this.seq || query === null) {
      return;
    }
    this.handlers.onSearching(query);
    let pending: Promise<R>;
    try {
      pending = this.search(query);
    } catch (error) {
      this.handlers.onError(query, error);
      return;
    }
    pending.then(
      (result) => {
        if (seq === this.seq) {
          this.handlers.onResult(query, result);
        }
      },
      (error: unknown) => {
        if (seq === this.seq) {
          this.handlers.onError(query, error);
        }
      },
    );
  }
}

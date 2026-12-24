import { type App, type HoverParent, type HoverPopover, Notice, setIcon, setTooltip } from 'obsidian';

import { CSS_PREFIX, RUNTIME_INSTALL_URL } from '../constants.ts';
import { type StringKey, formatNumber, t } from '../i18n.ts';
import { QueryRunner } from '../query-runner.ts';
import type { SemanticHit } from '../results.ts';
import type { SearchOutcome, SemanticService, ServiceSnapshot } from '../service.ts';
import type { EmberwickSearchSettings } from '../settings.ts';
import { type RuntimeProblem, type VaultStatus, isBusy } from '../status.ts';
import { openHit, paneFor, triggerHoverPreview } from './open.ts';

/** What a panel needs from the plugin. */
export interface PanelHost {
  /** The Obsidian app. */
  readonly app: App;
  /** The shared runtime service. */
  readonly service: SemanticService;
  /** Current settings. */
  getSettings(): EmberwickSearchSettings;
  /** Persists the settings after a panel changed them (collapse state). */
  saveSettings(): Promise<void>;
}

/** Where a panel lives: a section in the core search pane, the sidebar view or the modal. */
export type PanelMode = 'section' | 'sidebar' | 'modal';

/** Options of a panel. */
export interface PanelOptions {
  /** Called after a hit was opened, e.g. to close the modal. */
  onOpen?: () => void;
}

/** CSS class with the plugin's prefix. */
function cls(name: string): string {
  return `${CSS_PREFIX}-${name}`;
}

/** Text of a runtime problem. */
function problemText(problem: RuntimeProblem, detail: string | null): string {
  const keys: Record<RuntimeProblem, StringKey> = {
    'not-running': 'problemNotRunning',
    'start-failed': 'problemStartFailed',
    'no-account': 'problemNoAccount',
    unreachable: 'problemUnreachable',
    protocol: 'problemProtocol',
    unsupported: 'problemUnsupported',
    'model-missing': 'problemModelMissing',
    'module-disabled': 'problemModuleDisabled',
    unavailable: 'problemUnavailable',
    'no-vault-path': 'problemNoVaultPath',
    error: 'problemError',
  };
  return t(keys[problem], { detail: detail ?? '' });
}

/** Problems worth a "try again" button: they may pass on their own. */
const TRANSIENT: ReadonlySet<RuntimeProblem> = new Set(['unreachable', 'error', 'unavailable']);

/** Problems the user solves by starting the runtime (or installing it first). */
export const STARTABLE: ReadonlySet<RuntimeProblem> = new Set(['not-running', 'start-failed']);

/**
 * Adds the hint where to get the runtime, with a link to its download page.
 *
 * @param parent - Element to add the hint to.
 * @param className - Class of the hint's element.
 */
export function renderInstallHint(parent: HTMLElement, className: string): void {
  const hint = parent.createDiv({ cls: className, text: `${t('installHint')} ` });
  hint.createEl('a', { text: t('installLink'), href: RUNTIME_INSTALL_URL });
}

/**
 * Semantic matches for a query, with the runtime's and the index's state: shared by the
 * section in the search pane, the sidebar view and the modal. Builds its DOM with
 * Obsidian's `createEl` helpers only.
 */
export class SemanticPanel implements HoverParent {
  /** The panel's root element; the owner inserts it where it belongs. */
  readonly el: HTMLElement;
  /** Popover of the page preview, owned by this panel. */
  hoverPopover: HoverPopover | null = null;

  private readonly host: PanelHost;
  private readonly mode: PanelMode;
  private readonly options: PanelOptions;
  private readonly runner: QueryRunner<SearchOutcome>;
  private readonly headerEl: HTMLElement | null = null;
  private readonly countEl: HTMLElement | null = null;
  private readonly bodyEl: HTMLElement;
  private readonly statusEl: HTMLElement;
  private readonly resultsEl: HTMLElement;
  private readonly offSnapshot: () => void;
  private query: string | null = null;
  private searching = false;
  private outcome: SearchOutcome | null = null;
  private releaseWatch: (() => void) | null = null;
  private lastCoverage: string | null = null;
  private destroyed = false;
  private visible: boolean;
  private visibleWaiters: (() => void)[] = [];
  private readonly observer: IntersectionObserver | null = null;

  /**
   * @param host - The plugin's services and settings.
   * @param mode - Where the panel lives; changes header, empty state and visibility.
   * @param options - Callbacks.
   */
  constructor(host: PanelHost, mode: PanelMode, options: PanelOptions = {}) {
    this.host = host;
    this.mode = mode;
    this.options = options;
    this.el = createDiv({ cls: [cls('panel'), cls(`mode-${mode}`)] });
    if (mode === 'section') {
      this.headerEl = this.el.createDiv({ cls: cls('header'), attr: { role: 'button', tabindex: '0' } });
      const icon = this.headerEl.createSpan({ cls: cls('collapse-icon') });
      setIcon(icon, 'chevron-down');
      this.headerEl.createSpan({ cls: cls('title'), text: t('sectionTitle') });
      this.countEl = this.headerEl.createSpan({ cls: cls('count') });
      this.headerEl.addEventListener('click', () => void this.toggleCollapsed());
      this.headerEl.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          void this.toggleCollapsed();
        }
      });
    }
    this.bodyEl = this.el.createDiv({ cls: cls('body') });
    this.statusEl = this.bodyEl.createDiv({ cls: cls('status') });
    this.resultsEl = this.bodyEl.createDiv({ cls: cls('results'), attr: { role: 'list' } });
    this.runner = new QueryRunner<SearchOutcome>((q) => this.searchWhenVisible(q), {
      onQuery: (q) => this.onQuery(q),
      onSearching: () => {
        this.searching = true;
        this.render();
      },
      onResult: (_q, outcome) => {
        this.searching = false;
        this.outcome = outcome;
        this.render();
      },
      onError: (_q, error) => {
        this.searching = false;
        this.outcome = { kind: 'problem', problem: 'error', detail: String(error) };
        this.render();
      },
    });
    this.offSnapshot = this.host.service.subscribe((snapshot) => this.onSnapshot(snapshot));
    // The search pane may keep a query from the last session while it sits in a collapsed
    // sidebar: search (and start the runtime) only once the section is on screen.
    this.visible = mode !== 'section' || typeof IntersectionObserver === 'undefined';
    if (!this.visible) {
      this.observer = new IntersectionObserver((entries) => {
        this.visible = entries.some((e) => e.isIntersecting);
        if (this.visible) {
          this.visibleWaiters.splice(0).forEach((resolve) => resolve());
        }
        this.updateWatching();
      });
      this.observer.observe(this.el);
    }
    this.updateWatching();
    this.render();
  }

  /**
   * Takes the raw text of a search field; searching starts after a pause in typing.
   *
   * @param raw - The query as typed, with Obsidian's search operators.
   */
  setQuery(raw: string): void {
    this.runner.update(raw);
  }

  /**
   * Moves the keyboard focus to the first hit.
   *
   * @returns False when there is no hit to focus.
   */
  focusFirstHit(): boolean {
    const first = this.resultsEl.querySelector<HTMLElement>(`.${cls('hit')}`);
    first?.focus();
    return first !== null;
  }

  /** Searches the current query again, e.g. after the settings changed. */
  rerun(): void {
    this.runner.rerun();
  }

  /** Stops searching, watching and listening, and removes the panel from the page. */
  destroy(): void {
    this.destroyed = true;
    this.runner.cancel();
    this.offSnapshot();
    this.observer?.disconnect();
    this.visibleWaiters.splice(0).forEach((resolve) => resolve());
    this.setWatching(false);
    this.hoverPopover?.unload();
    this.hoverPopover = null;
    this.el.remove();
  }

  private onQuery(query: string | null): void {
    this.query = query;
    // Earlier hits stay (dimmed) until the new ones arrive, so typing does not flicker.
    this.searching = query !== null;
    if (query === null) {
      this.outcome = null;
    }
    this.updateWatching();
    this.render();
  }

  /** Searches once the panel is on screen; a query replaced meanwhile is not sent. */
  private async searchWhenVisible(query: string): Promise<SearchOutcome> {
    if (!this.visible) {
      await new Promise<void>((resolve) => this.visibleWaiters.push(resolve));
      if (this.destroyed || this.runner.query !== query) {
        // Stale: the runner drops this answer anyway.
        return { kind: 'hits', hits: [] };
      }
    }
    return this.host.service.search(query);
  }

  /** The index state is polled only while the panel shows a query on screen. */
  private updateWatching(): void {
    this.setWatching(this.mode !== 'section' || (this.query !== null && this.visible));
  }

  private onSnapshot(snapshot: ServiceSnapshot): void {
    if (this.destroyed) {
      return;
    }
    const state = snapshot.state;
    const coverage = state.kind === 'ready' ? state.vault.coverage : state.kind;
    // Search again once the vault became searchable (shared, or the runtime came back).
    const becameSearchable =
      this.lastCoverage !== null && this.lastCoverage !== coverage && (coverage === 'full' || coverage === 'partial');
    this.lastCoverage = coverage;
    if (becameSearchable && this.query !== null) {
      this.runner.rerun();
    }
    // Only the state part: rebuilding the hits on every progress update would take the
    // keyboard focus away from them.
    if (!this.renderFrame()) {
      this.renderStatus(snapshot);
    }
  }

  private setWatching(on: boolean): void {
    if (on && this.releaseWatch === null) {
      this.releaseWatch = this.host.service.watch();
    } else if (!on && this.releaseWatch !== null) {
      this.releaseWatch();
      this.releaseWatch = null;
    }
  }

  private async toggleCollapsed(): Promise<void> {
    const settings = this.host.getSettings();
    settings.sectionCollapsed = !settings.sectionCollapsed;
    this.render();
    await this.host.saveSettings();
  }

  /** Renders everything: frame, state and hits. */
  private render(): void {
    if (this.renderFrame()) {
      return;
    }
    this.renderStatus(this.host.service.snapshot);
    this.renderResults(this.outcome?.kind === 'hits' ? this.outcome.hits : null);
  }

  /**
   * Updates visibility, collapse state, the searching mark and the count.
   *
   * @returns True when the panel is hidden or destroyed and nothing else needs drawing.
   */
  private renderFrame(): boolean {
    if (this.destroyed) {
      return true;
    }
    const hidden = this.mode === 'section' && this.query === null;
    this.el.toggleClass(cls('hidden'), hidden);
    if (hidden) {
      return true;
    }
    const collapsed = this.mode === 'section' && this.host.getSettings().sectionCollapsed;
    this.el.toggleClass(cls('collapsed'), collapsed);
    this.el.toggleClass(cls('searching'), this.searching);
    if (this.headerEl !== null) {
      this.headerEl.setAttr('aria-expanded', String(!collapsed));
      setTooltip(this.headerEl, collapsed ? t('expand') : t('collapse'));
    }
    const hits = this.outcome?.kind === 'hits' ? this.outcome.hits : null;
    this.countEl?.setText(hits !== null && hits.length > 0 ? String(hits.length) : '');
    return false;
  }

  private renderStatus(snapshot: ServiceSnapshot): void {
    const el = this.statusEl;
    el.empty();
    const outcome = this.outcome;
    const state = snapshot.state;
    if (this.query === null) {
      if (this.mode !== 'section') {
        el.createDiv({ cls: cls('hint'), text: t('emptyHint') });
      }
      return;
    }
    if (state.kind === 'starting') {
      el.createDiv({ cls: [cls('message'), cls('note'), cls('waiting')], text: t('startingRuntime') });
      return;
    }
    if (outcome?.kind === 'problem') {
      this.renderProblem(outcome.problem, outcome.detail);
      return;
    }
    if (outcome === null && state.kind === 'problem') {
      this.renderProblem(state.problem, state.detail);
      return;
    }
    // The service's state is newer than a search's answer: right after sharing, the last
    // answer still says "not shared".
    const notShared = state.kind === 'ready' ? state.vault.coverage === 'none' : outcome?.kind === 'not-shared';
    if (notShared) {
      this.renderShare(snapshot, t('notShared'));
      return;
    }
    if (state.kind === 'ready') {
      if (state.vault.coverage === 'partial') {
        this.renderShare(snapshot, t('partiallyShared'));
      }
      this.renderIndexState(state.vault);
    }
  }

  private renderProblem(problem: RuntimeProblem, detail: string | null): void {
    const box = this.statusEl.createDiv({ cls: [cls('message'), problem === 'not-running' ? cls('calm') : cls('problem')] });
    box.createDiv({ text: problemText(problem, detail) });
    if (STARTABLE.has(problem)) {
      const button = box.createEl('button', { text: t('startButton'), cls: [cls('button'), 'mod-cta'] });
      button.addEventListener('click', () => {
        // The answer to the last search said "not running"; the service's state decides
        // now, and a vault that became searchable is searched again (see onSnapshot).
        this.outcome = null;
        void this.host.service.startRuntime();
        this.render();
      });
      renderInstallHint(box, cls('note'));
    } else if (TRANSIENT.has(problem)) {
      const button = box.createEl('button', { text: t('retry'), cls: cls('button') });
      button.addEventListener('click', () => {
        void this.host.service.refreshStatus().then(() => this.runner.rerun());
      });
    }
  }

  private renderShare(snapshot: ServiceSnapshot, message: string): void {
    const box = this.statusEl.createDiv({ cls: cls('message') });
    box.createDiv({ text: message });
    const share = snapshot.share;
    if (share.state === 'waiting') {
      box.createDiv({ cls: [cls('note'), cls('waiting')], text: t('waitingConsent') });
      return;
    }
    const outcomeKeys: Partial<Record<typeof share.state, StringKey>> = {
      denied: 'shareDenied',
      timeout: 'shareTimeout',
      'no-manager': 'shareNoManager',
    };
    const key = outcomeKeys[share.state];
    if (key !== undefined) {
      box.createDiv({ cls: cls('note'), text: t(key) });
    } else if (share.state === 'failed') {
      box.createDiv({ cls: cls('note'), text: t('shareFailed', { detail: share.detail ?? '' }) });
    }
    const button = box.createEl('button', { text: t('shareButton'), cls: [cls('button'), 'mod-cta'] });
    button.addEventListener('click', () => {
      void this.host.service.shareVault().then((shared) => {
        if (shared) {
          new Notice(t('shareDone'));
        }
      });
    });
    box.createDiv({ cls: cls('note'), text: t('shareExplain') });
  }

  private renderIndexState(vault: VaultStatus): void {
    if (isBusy(vault)) {
      const box = this.statusEl.createDiv({ cls: [cls('message'), cls('progress-box')] });
      const p = vault.progress;
      let label: string;
      if (vault.state === 'new') {
        label = t('indexNew');
      } else if (vault.state === 'queued' || p === null) {
        label = t('indexQueued');
      } else if (p.phase === 'scan') {
        label = t('phaseScan');
      } else if (p.phase === 'read') {
        label = t('phaseRead', { done: p.done, total: p.total });
      } else if (p.phase === 'embed') {
        label = t('phaseEmbed', { done: p.done, total: p.total });
      } else {
        label = t('phaseOther');
      }
      box.createDiv({ text: label });
      const bar = box.createEl('progress', { cls: cls('progress') });
      if (p !== null && p.total > 0 && (p.phase === 'read' || p.phase === 'embed')) {
        bar.max = p.total;
        bar.value = Math.min(p.done, p.total);
      }
      box.createDiv({ cls: cls('note'), text: t('indexIncomplete') });
    } else if (vault.state === 'pending') {
      this.statusEl.createDiv({ cls: [cls('message'), cls('note')], text: t('indexPending') });
    }
  }

  private renderResults(hits: SemanticHit[] | null): void {
    const el = this.resultsEl;
    el.empty();
    if (this.query === null) {
      return;
    }
    if (this.searching && hits === null) {
      el.createDiv({ cls: [cls('hint'), cls('searching-hint')], text: t('searching') });
      return;
    }
    if (hits === null) {
      return;
    }
    if (hits.length === 0) {
      el.createDiv({ cls: cls('hint'), text: t('noResults') });
      return;
    }
    for (const hit of hits) {
      this.renderHit(hit);
    }
  }

  private renderHit(hit: SemanticHit): void {
    const item = this.resultsEl.createDiv({ cls: cls('hit'), attr: { role: 'listitem', tabindex: '0' } });
    const head = item.createDiv({ cls: cls('hit-head') });
    head.createSpan({ cls: cls('hit-title'), text: hit.title });
    const score = head.createSpan({ cls: cls('hit-score'), text: formatNumber(hit.score, 2) });
    score.setAttr('aria-label', t('scoreLabel', { score: formatNumber(hit.score, 2) }));
    if (hit.heading !== null) {
      item.createDiv({ cls: cls('hit-heading'), text: hit.heading });
    }
    if (hit.snippet !== '') {
      item.createDiv({ cls: cls('hit-snippet'), text: hit.snippet });
    }
    const open = (event: MouseEvent | KeyboardEvent): void => {
      void openHit(this.host.app, hit, paneFor(event)).then(() => this.options.onOpen?.());
    };
    item.addEventListener('click', (event) => open(event));
    item.addEventListener('auxclick', (event) => {
      if (event.button === 1) {
        event.preventDefault();
        open(event);
      }
    });
    item.addEventListener('keydown', (event) => this.onHitKey(event, item, open));
    item.addEventListener('mouseover', (event) => {
      triggerHoverPreview(this.host.app, event, item, hit, this);
    });
  }

  private onHitKey(event: KeyboardEvent, item: HTMLElement, open: (event: KeyboardEvent) => void): void {
    if (event.key === 'Enter') {
      event.preventDefault();
      open(event);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const hits = Array.from(this.resultsEl.querySelectorAll<HTMLElement>(`.${cls('hit')}`));
      const index = hits.indexOf(item);
      hits[event.key === 'ArrowDown' ? index + 1 : index - 1]?.focus();
    }
  }
}

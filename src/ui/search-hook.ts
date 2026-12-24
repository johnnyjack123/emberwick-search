import { around } from 'monkey-around';
import type { EventRef, View, Workspace, WorkspaceLeaf } from 'obsidian';

import { PLUGIN_ID } from '../constants.ts';
import { type SearchViewParts, detectSearchView, placeSection } from './detect.ts';
import { type PanelHost, SemanticPanel } from './panel.ts';

/** View type of Obsidian's core search pane. */
const SEARCH_VIEW_TYPE = 'search';

/** Second look at a search view whose parts were not there yet. */
const RETRY_MS = 500;

/** How the integration into the core search pane is doing, for the settings tab. */
export interface HookStatus {
  /**
   * `off` by setting; `idle` without an open search pane; `active` in at least one;
   * `fallback` when a search pane could not be integrated with.
   */
  mode: 'off' | 'idle' | 'active' | 'fallback';
  /** Internal parts that were missing, if any. */
  missing: string[];
}

/** The section in one search view, with its listeners and patches. */
class Attachment {
  readonly view: View;
  private readonly parts: SearchViewParts;
  private readonly panel: SemanticPanel;
  private readonly cleanups: (() => void)[] = [];

  constructor(host: PanelHost, view: View, parts: SearchViewParts) {
    this.view = view;
    this.parts = parts;
    this.panel = new SemanticPanel(host, 'section');
    this.place(host.getSettings().position);

    // Runs inside Obsidian's own search code through the patches below: it must never
    // throw into it.
    const onInput = (): void => {
      try {
        this.panel.setQuery(parts.inputEl.value);
      } catch (error) {
        console.warn(`[${PLUGIN_ID}] semantic search failed to take the query`, error);
      }
    };
    parts.inputEl.addEventListener('input', onInput);
    this.cleanups.push(() => parts.inputEl.removeEventListener('input', onInput));

    // Programmatic changes (a click on a tag, "search in folder", other plugins) set the
    // value without an input event.
    for (const target of parts.patchTargets) {
      const uninstall = around(target.owner as Record<string, (...args: unknown[]) => unknown>, {
        [target.method]: (next: (...args: unknown[]) => unknown) =>
          function (this: unknown, ...args: unknown[]): unknown {
            const result = next.apply(this, args);
            onInput();
            return result;
          },
      });
      this.cleanups.push(uninstall);
    }
    onInput();
  }

  /** Whether the view still shows the elements this attachment was built on. */
  get intact(): boolean {
    return this.parts.inputEl.isConnected && this.parts.resultsEl.isConnected;
  }

  place(position: 'above' | 'below'): void {
    placeSection(this.panel.el, this.parts.resultsEl, position);
  }

  rerun(): void {
    this.panel.rerun();
  }

  dispose(): void {
    for (const cleanup of this.cleanups.splice(0).reverse()) {
      cleanup();
    }
    this.panel.destroy();
  }
}

/**
 * Adds the semantic section to every open core search pane and keeps it there: when
 * panes open or close, when the layout changes and when the settings move it. Everything
 * it adds is removed again by {@link SearchViewHook.stop}.
 */
export class SearchViewHook {
  private readonly host: PanelHost;
  private readonly workspace: Workspace;
  private readonly attachments = new Map<View, Attachment>();
  private readonly failed = new WeakSet<View>();
  private readonly retried = new WeakSet<View>();
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();
  private readonly warned = new Set<string>();
  private readonly missing = new Set<string>();
  private eventRefs: EventRef[] = [];
  private running = false;
  private fallback = false;

  /**
   * @param host - The plugin's services and settings.
   */
  constructor(host: PanelHost) {
    this.host = host;
    this.workspace = host.app.workspace;
  }

  /** How the integration is doing. */
  get status(): HookStatus {
    if (!this.running) {
      return { mode: 'off', missing: [] };
    }
    let mode: HookStatus['mode'] = 'idle';
    if (this.fallback) {
      mode = 'fallback';
    } else if (this.attachments.size > 0) {
      mode = 'active';
    }
    return { mode, missing: [...this.missing] };
  }

  /** Starts watching the workspace for search panes. */
  start(): void {
    if (this.running) {
      return;
    }
    this.running = true;
    const rescan = (): void => this.scan();
    this.eventRefs = [this.workspace.on('layout-change', rescan), this.workspace.on('active-leaf-change', rescan)];
    this.scan();
  }

  /** Removes every section, listener and patch. */
  stop(): void {
    this.running = false;
    for (const ref of this.eventRefs) {
      this.workspace.offref(ref);
    }
    this.eventRefs = [];
    for (const timer of this.timers) {
      clearTimeout(timer);
    }
    this.timers.clear();
    for (const attachment of this.attachments.values()) {
      attachment.dispose();
    }
    this.attachments.clear();
  }

  /** Moves the sections after the position setting changed. */
  applyPosition(): void {
    for (const attachment of this.attachments.values()) {
      attachment.place(this.host.getSettings().position);
    }
  }

  /** Searches again in every section, e.g. after the result settings changed. */
  rerun(): void {
    for (const attachment of this.attachments.values()) {
      attachment.rerun();
    }
  }

  /** Attaches to new search views and lets go of closed or rebuilt ones. */
  scan(): void {
    if (!this.running) {
      return;
    }
    const views = new Set<View>();
    for (const leaf of this.workspace.getLeavesOfType(SEARCH_VIEW_TYPE)) {
      const view = this.loadedView(leaf);
      if (view !== null) {
        views.add(view);
      }
    }
    for (const [view, attachment] of this.attachments) {
      if (!views.has(view) || !attachment.intact) {
        attachment.dispose();
        this.attachments.delete(view);
      } else {
        // Puts the section back if the view rebuilt its content; a no-op when in place.
        attachment.place(this.host.getSettings().position);
      }
    }
    for (const view of views) {
      if (this.attachments.has(view) || this.failed.has(view)) {
        continue;
      }
      this.attach(view);
    }
  }

  /** The leaf's view once Obsidian has really loaded it (leaves load lazily since 1.7). */
  private loadedView(leaf: WorkspaceLeaf): View | null {
    if ((leaf as { isDeferred?: unknown }).isDeferred === true) {
      return null;
    }
    const view = leaf.view;
    return view.getViewType() === SEARCH_VIEW_TYPE ? view : null;
  }

  private attach(view: View): void {
    const detection = detectSearchView(view);
    if (detection.parts === null && !this.retried.has(view)) {
      // A view that was just created may not have built its parts yet: look once more.
      this.retried.add(view);
      const timer = setTimeout(() => {
        this.timers.delete(timer);
        this.scan();
      }, RETRY_MS);
      this.timers.add(timer);
      return;
    }
    for (const part of detection.missing) {
      this.missing.add(part);
    }
    if (detection.parts === null) {
      this.failed.add(view);
      this.fallback = true;
      this.warn(
        `Obsidian's search view has no usable ${detection.missing.join(', ')}; semantic matches are available in the sidebar view and through the command palette instead.`,
      );
      return;
    }
    if (detection.missing.length > 0) {
      this.warn(
        `Obsidian's search view has no ${detection.missing.join(', ')}; using a fallback, so some query changes may be missed.`,
      );
    }
    try {
      this.attachments.set(view, new Attachment(this.host, view, detection.parts));
    } catch (error) {
      this.failed.add(view);
      this.fallback = true;
      this.warn(`Could not add semantic matches to Obsidian's search view: ${String(error)}`);
    }
  }

  /** Logs each distinct problem once per session. */
  private warn(message: string): void {
    if (this.warned.has(message)) {
      return;
    }
    this.warned.add(message);
    console.warn(`[${PLUGIN_ID}] ${message}`);
  }
}

import { ItemView, Modal, type App, SearchComponent, type WorkspaceLeaf } from 'obsidian';

import { CSS_PREFIX, SIDEBAR_VIEW_TYPE } from '../constants.ts';
import { t } from '../i18n.ts';
import { type PanelHost, SemanticPanel } from './panel.ts';

/** Icon of the sidebar view and the ribbon button (Lucide, bundled with Obsidian). */
export const VIEW_ICON = 'sparkles';

/** A search field with a panel below it, for the sidebar view and the modal. */
function buildSearch(
  host: PanelHost,
  parent: HTMLElement,
  mode: 'sidebar' | 'modal',
  onOpen?: () => void,
): { input: SearchComponent; panel: SemanticPanel } {
  const row = parent.createDiv({ cls: `${CSS_PREFIX}-input-row` });
  const panel = new SemanticPanel(host, mode, { onOpen });
  const input = new SearchComponent(row).setPlaceholder(t('inputPlaceholder')).onChange((value) => panel.setQuery(value));
  input.inputEl.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown' && panel.focusFirstHit()) {
      event.preventDefault();
    }
  });
  parent.appendChild(panel.el);
  return { input, panel };
}

/**
 * The plugin's own sidebar view "Semantic search": a search field with semantic matches.
 * Works without Obsidian's core search pane, so it is also the fallback when the
 * integration there is not possible.
 */
export class SemanticSidebarView extends ItemView {
  private readonly host: PanelHost;
  private panel: SemanticPanel | null = null;

  /**
   * @param leaf - The leaf Obsidian opens the view in.
   * @param host - The plugin's services and settings.
   */
  constructor(leaf: WorkspaceLeaf, host: PanelHost) {
    super(leaf);
    this.host = host;
  }

  /**
   * Identifies the view to Obsidian.
   *
   * @returns The view type registered for this view.
   */
  getViewType(): string {
    return SIDEBAR_VIEW_TYPE;
  }

  /**
   * Names the view in its tab header.
   *
   * @returns The localized title.
   */
  getDisplayText(): string {
    return t('sidebarTitle');
  }

  /**
   * Picks the icon of the view's tab.
   *
   * @returns A Lucide icon name.
   */
  override getIcon(): string {
    return VIEW_ICON;
  }

  /** Builds the search field and the panel. */
  override async onOpen(): Promise<void> {
    this.contentEl.empty();
    this.contentEl.addClass(`${CSS_PREFIX}-view`);
    const { input, panel } = buildSearch(this.host, this.contentEl, 'sidebar');
    this.panel = panel;
    input.inputEl.focus();
  }

  /** Stops the panel's searches and watching. */
  override async onClose(): Promise<void> {
    this.panel?.destroy();
    this.panel = null;
  }
}

/**
 * A modal with a search field and semantic matches, opened from the command palette.
 * Opening a match closes it.
 */
export class SemanticSearchModal extends Modal {
  private readonly host: PanelHost;
  private panel: SemanticPanel | null = null;

  /**
   * @param app - The Obsidian app.
   * @param host - The plugin's services and settings.
   */
  constructor(app: App, host: PanelHost) {
    super(app);
    this.host = host;
  }

  /** Builds the search field and the panel. */
  override onOpen(): void {
    this.modalEl.addClass(`${CSS_PREFIX}-modal`);
    this.titleEl.setText(t('sidebarTitle'));
    const { input, panel } = buildSearch(this.host, this.contentEl, 'modal', () => this.close());
    this.panel = panel;
    input.inputEl.focus();
  }

  /** Stops the panel and clears the modal. */
  override onClose(): void {
    this.panel?.destroy();
    this.panel = null;
    this.contentEl.empty();
  }
}

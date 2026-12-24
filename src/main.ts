import {
  FileSystemAdapter,
  Notice,
  Plugin,
  TFile,
  TFolder,
  type WorkspaceLeaf,
  getLanguage,
  normalizePath,
} from 'obsidian';

import { PLUGIN_ID, PLUGIN_NAME, RUNTIME_CLIENT_NAME, RUNTIME_START_URL, SIDEBAR_VIEW_TYPE } from './constants.ts';
import { detectLanguage, setLanguage, t } from './i18n.ts';
import { RuntimeClient } from './runtime/client.ts';
import { runtimePipe } from './runtime/pipe.ts';
import { SemanticService } from './service.ts';
import { DEFAULT_SETTINGS, type EmberwickSearchSettings, normalizeSettings } from './settings.ts';
import type { PanelHost } from './ui/panel.ts';
import { type HookStatus, SearchViewHook } from './ui/search-hook.ts';
import { EmberwickSettingTab, type SettingsHost } from './ui/settings-tab.ts';
import { SemanticSearchModal, SemanticSidebarView, VIEW_ICON } from './ui/views.ts';

/**
 * Entry point of the plugin: semantic matches from the local runtime in Obsidian's search
 * pane, in its own sidebar view and in a modal.
 */
export default class EmberwickSearchPlugin extends Plugin implements PanelHost, SettingsHost {
  /** The shared runtime service; created in `onload`. */
  service!: SemanticService;

  private settingsData: EmberwickSearchSettings = { ...DEFAULT_SETTINGS };
  private client!: RuntimeClient;
  private hook!: SearchViewHook;

  /** Wires everything up; the runtime is only contacted once a search needs it. */
  override async onload(): Promise<void> {
    setLanguage(detectLanguage(getLanguage));
    this.settingsData = normalizeSettings(await this.loadData());

    this.client = new RuntimeClient({
      clientName: RUNTIME_CLIENT_NAME,
      clientVersion: this.manifest.version,
      resolvePipe: () => runtimePipe(),
      startRuntime: () => this.openStartLink(),
      autoStart: () => this.settingsData.runtimeConnected,
      onConnected: () => this.rememberConnection(true),
      onStartFailed: () => this.rememberConnection(false),
    });
    this.service = new SemanticService(
      this.client,
      { basePath: () => this.vaultBasePath(), resolve: (path) => this.resolveVaultPath(path) },
      () => this.settingsData,
    );
    this.hook = new SearchViewHook(this);

    this.registerView(SIDEBAR_VIEW_TYPE, (leaf) => new SemanticSidebarView(leaf, this));
    this.registerHoverLinkSource(PLUGIN_ID, { display: PLUGIN_NAME, defaultMod: true });
    this.addRibbonIcon(VIEW_ICON, t('sidebarTitle'), () => void this.openSidebar());
    this.addCommand({
      id: 'open-search-modal',
      name: t('commandOpenModal'),
      callback: () => new SemanticSearchModal(this.app, this).open(),
    });
    this.addCommand({ id: 'open-sidebar', name: t('commandOpenSidebar'), callback: () => void this.openSidebar() });
    this.addCommand({
      id: 'share-vault',
      name: t('shareButton'),
      callback: () => {
        void this.service.shareVault().then((shared) => {
          if (shared) {
            new Notice(t('shareDone'));
          }
        });
      },
    });
    this.addCommand({ id: 'sync-index', name: t('commandSyncNow'), callback: () => void this.syncNow() });
    this.addSettingTab(new EmberwickSettingTab(this.app, this, this));

    this.app.workspace.onLayoutReady(() => this.applySearchViewSetting());
  }

  /** Removes the sections, stops polling and closes the pipe, so the runtime can exit. */
  override onunload(): void {
    this.hook.stop();
    this.service.dispose();
    this.client.dispose();
  }

  /**
   * Gives panels and the settings tab the settings object, which they change in place.
   *
   * @returns The current settings.
   */
  getSettings(): EmberwickSearchSettings {
    return this.settingsData;
  }

  /** Persists the settings with Obsidian's `saveData`. */
  async saveSettings(): Promise<void> {
    await this.saveData(this.settingsData);
  }

  /** Starts or stops the search pane integration according to the settings. */
  applySearchViewSetting(): void {
    if (this.settingsData.showInSearchView) {
      this.hook.start();
    } else {
      this.hook.stop();
    }
  }

  /** Moves the sections in the search panes to the configured position. */
  applyPosition(): void {
    this.hook.applyPosition();
  }

  /** Searches again in every section after the result settings changed. */
  rerunSearches(): void {
    this.hook.rerun();
  }

  /**
   * Reports on the search pane integration, for the settings tab.
   *
   * @returns Whether it is off, waiting, active or in fallback mode.
   */
  hookStatus(): HookStatus {
    return this.hook.status;
  }

  /** Starts a sync of the vault's index and tells the user whether it started. */
  async syncNow(): Promise<void> {
    if (await this.service.syncNow()) {
      new Notice(t('syncStarted'));
    }
  }

  /**
   * Finds the vault's folder on disk through Obsidian's file system adapter.
   *
   * @returns The absolute path, or null for a vault that is not a local folder.
   */
  vaultBasePath(): string | null {
    const adapter = this.app.vault.adapter;
    return adapter instanceof FileSystemAdapter ? adapter.getBasePath() : null;
  }

  /**
   * Has Windows start the runtime through the link its installer registered. The plugin
   * starts no program itself; without the runtime, Windows asks which app should open
   * the link, which is why this only happens on request or after the runtime answered.
   */
  private openStartLink(): void {
    window.open(RUNTIME_START_URL);
  }

  /**
   * Remembers whether the plugin may start the runtime on its own: yes once it answered,
   * no again after a start that brought no runtime up (e.g. it was uninstalled).
   */
  private rememberConnection(connected: boolean): void {
    if (this.settingsData.runtimeConnected !== connected) {
      this.settingsData.runtimeConnected = connected;
      void this.saveSettings();
    }
  }

  /** Opens the sidebar view, reusing an open one. */
  private async openSidebar(): Promise<void> {
    const workspace = this.app.workspace;
    let leaf: WorkspaceLeaf | null = workspace.getLeavesOfType(SIDEBAR_VIEW_TYPE)[0] ?? null;
    if (leaf === null) {
      leaf = workspace.getRightLeaf(false);
      if (leaf === null) {
        return;
      }
      await leaf.setViewState({ type: SIDEBAR_VIEW_TYPE, active: true });
    }
    await workspace.revealLeaf(leaf);
  }

  /**
   * The exact path of a file Obsidian knows. Windows ignores the case of file names and
   * Obsidian does not, so a path from the runtime may differ in case only.
   */
  private resolveVaultPath(path: string): string | null {
    const normalized = normalizePath(path);
    const direct = this.app.vault.getAbstractFileByPath(normalized);
    const file = direct instanceof TFile ? direct : this.findIgnoringCase(normalized);
    return file !== null && this.canOpen(file) ? file.path : null;
  }

  /** Walks down from the vault root, comparing each name without regard to case. */
  private findIgnoringCase(path: string): TFile | null {
    let folder: TFolder = this.app.vault.getRoot();
    const parts = path.split('/');
    for (const [i, part] of parts.entries()) {
      const name = part.toLowerCase();
      const child = folder.children.find((c) => c.name.toLowerCase() === name);
      if (i === parts.length - 1) {
        return child instanceof TFile ? child : null;
      }
      if (!(child instanceof TFolder)) {
        return null;
      }
      folder = child;
    }
    return null;
  }

  /**
   * Whether Obsidian has a view for the file. The runtime also indexes `.txt` and
   * `.markdown`, which Obsidian only opens when another plugin registered them; the check
   * uses the internal view registry when it exists and accepts only Markdown otherwise.
   */
  private canOpen(file: TFile): boolean {
    if (file.extension === 'md') {
      return true;
    }
    const registry = (this.app as unknown as { viewRegistry?: { getTypeByExtension?: unknown } }).viewRegistry;
    const lookup = registry?.getTypeByExtension;
    return typeof lookup === 'function' && Boolean(lookup.call(registry, file.extension));
  }
}

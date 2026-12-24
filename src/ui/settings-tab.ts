import { type App, Notice, PluginSettingTab, Setting, debounce } from 'obsidian';

import { CSS_PREFIX } from '../constants.ts';
import { type StringKey, formatTime, t } from '../i18n.ts';
import type { SemanticService } from '../service.ts';
import { MAX_RESULTS_RANGE, type EmberwickSearchSettings, type SectionPosition } from '../settings.ts';
import { isWithin } from '../paths.ts';
import type { RuntimeProblem, VaultStatus } from '../status.ts';
import type { HookStatus } from './search-hook.ts';

/** What the settings tab needs from the plugin. */
export interface SettingsHost {
  /** The shared runtime service. */
  readonly service: SemanticService;
  /** Current settings, changed in place by the tab. */
  getSettings(): EmberwickSearchSettings;
  /** Persists the settings. */
  saveSettings(): Promise<void>;
  /** Starts or stops the search pane integration after the toggle changed. */
  applySearchViewSetting(): void;
  /** Moves the sections after the position changed. */
  applyPosition(): void;
  /** Searches again everywhere after the result settings changed. */
  rerunSearches(): void;
  /** How the search pane integration is doing. */
  hookStatus(): HookStatus;
  /** Absolute path of the vault folder, or null. */
  vaultBasePath(): string | null;
  /** Forgets what is cached about the runtime's installation. */
  resetRuntimeLookup(): void;
  /** Starts a sync of the vault's index and tells the user. */
  syncNow(): Promise<void>;
}

/** Status texts of runtime problems in the settings. */
const PROBLEM_KEYS: Record<RuntimeProblem, StringKey> = {
  'not-installed': 'problemNotInstalled',
  unreachable: 'problemUnreachable',
  protocol: 'problemProtocol',
  unsupported: 'problemUnsupported',
  'model-missing': 'problemModelMissing',
  'module-disabled': 'problemModuleDisabled',
  unavailable: 'problemUnavailable',
  'no-vault-path': 'problemNoVaultPath',
  error: 'problemError',
};

/**
 * The plugin's settings: the section in the search pane, the number and minimum score of
 * matches, and a status line for runtime, sharing and index.
 */
export class EmberwickSettingTab extends PluginSettingTab {
  private readonly host: SettingsHost;
  private statusEl: HTMLElement | null = null;
  private actionsEl: HTMLElement | null = null;
  private cleanups: (() => void)[] = [];
  private readonly rerunLater = debounce(() => this.host.rerunSearches(), 400, true);

  /**
   * @param app - The Obsidian app.
   * @param plugin - The plugin, for `PluginSettingTab`.
   * @param host - The plugin's services and settings.
   */
  constructor(app: App, plugin: ConstructorParameters<typeof PluginSettingTab>[1], host: SettingsHost) {
    super(app, plugin);
    this.host = host;
  }

  /** Builds the tab and starts showing the live status. */
  override display(): void {
    this.stopUpdates();
    const { containerEl } = this;
    containerEl.empty();
    containerEl.addClass(`${CSS_PREFIX}-settings`);
    const s = this.host.getSettings();

    new Setting(containerEl)
      .setName(t('settingsShowInSearch'))
      .setDesc(t('settingsShowInSearchDesc'))
      .addToggle((toggle) =>
        toggle.setValue(s.showInSearchView).onChange(async (value) => {
          s.showInSearchView = value;
          await this.host.saveSettings();
          this.host.applySearchViewSetting();
          this.renderStatus();
        }),
      );

    new Setting(containerEl)
      .setName(t('settingsPosition'))
      .setDesc(t('settingsPositionDesc'))
      .addDropdown((dropdown) =>
        dropdown
          .addOption('above', t('positionAbove'))
          .addOption('below', t('positionBelow'))
          .setValue(s.position)
          .onChange(async (value) => {
            s.position = value === 'below' ? 'below' : ('above' satisfies SectionPosition);
            await this.host.saveSettings();
            this.host.applyPosition();
          }),
      );

    new Setting(containerEl)
      .setName(t('settingsMaxResults'))
      .setDesc(t('settingsMaxResultsDesc'))
      .addSlider((slider) =>
        slider
          .setLimits(MAX_RESULTS_RANGE.min, MAX_RESULTS_RANGE.max, 1)
          .setValue(s.maxResults)
          .setDynamicTooltip()
          .onChange(async (value) => {
            s.maxResults = value;
            await this.host.saveSettings();
            this.rerunLater();
          }),
      );

    new Setting(containerEl)
      .setName(t('settingsMinScore'))
      .setDesc(t('settingsMinScoreDesc'))
      .addSlider((slider) =>
        slider
          .setLimits(0, 1, 0.05)
          .setValue(s.minScore)
          .setDynamicTooltip()
          .onChange(async (value) => {
            s.minScore = value;
            await this.host.saveSettings();
            this.rerunLater();
          }),
      );

    new Setting(containerEl).setName(t('settingsStatus')).setHeading();
    this.statusEl = containerEl.createDiv({ cls: `${CSS_PREFIX}-settings-status` });
    this.actionsEl = containerEl.createDiv();
    containerEl.createDiv({ cls: ['setting-item-description', `${CSS_PREFIX}-privacy`], text: t('settingsPrivacy') });

    this.cleanups.push(this.host.service.subscribe(() => this.renderStatus()));
    this.cleanups.push(this.host.service.watch());
    this.renderStatus();
    void this.host.service.refreshStatus();
  }

  /** Stops the live status when the tab closes. */
  override hide(): void {
    this.stopUpdates();
    super.hide();
  }

  private stopUpdates(): void {
    for (const cleanup of this.cleanups.splice(0)) {
      cleanup();
    }
  }

  private renderStatus(): void {
    const el = this.statusEl;
    const actions = this.actionsEl;
    if (el === null || actions === null) {
      return;
    }
    el.empty();
    actions.empty();
    const { state, share } = this.host.service.snapshot;
    const lines: string[] = [];
    let shareable = false;
    let syncable = false;
    if (state.kind === 'unknown') {
      lines.push(t('statusChecking'));
    } else if (state.kind === 'problem') {
      lines.push(t(PROBLEM_KEYS[state.problem], { detail: state.detail ?? '' }));
    } else {
      lines.push(t('statusRuntimeFound', { version: state.runtimeVersion ?? '?' }));
      const vault = state.vault;
      const base = this.host.vaultBasePath();
      // Shared through a folder around the vault rather than the vault itself.
      const parent =
        base === null ? null : (vault.sharedPaths.find((p) => isWithin(base, p) && !isWithin(p, base)) ?? null);
      if (vault.coverage === 'none') {
        lines.push(t('statusVaultNotShared'));
        shareable = true;
      } else {
        if (vault.coverage === 'partial') {
          lines.push(t('statusVaultPartial'));
          shareable = true;
        } else if (parent !== null) {
          lines.push(t('statusVaultSharedVia', { path: parent }));
        } else {
          lines.push(t('statusVaultShared'));
        }
        syncable = true;
        lines.push(this.indexLine(vault));
      }
    }
    if (share.state === 'waiting') {
      lines.push(t('waitingConsent'));
    }
    lines.push(this.hookLine(this.host.hookStatus()));
    for (const line of lines) {
      el.createDiv({ text: line });
    }

    const row = new Setting(actions).addButton((button) =>
      button.setButtonText(t('refreshButton')).onClick(() => {
        this.host.resetRuntimeLookup();
        void this.host.service.refreshStatus();
      }),
    );
    if (shareable) {
      row.addButton((button) =>
        button
          .setButtonText(t('shareButton'))
          .setCta()
          .setDisabled(share.state === 'waiting')
          .onClick(() => {
            void this.host.service.shareVault().then((shared) => {
              if (shared) {
                new Notice(t('shareDone'));
              }
            });
          }),
      );
    }
    if (syncable) {
      row.addButton((button) => button.setButtonText(t('syncButton')).onClick(() => void this.host.syncNow()));
    }
  }

  private indexLine(vault: VaultStatus): string {
    const p = vault.progress;
    switch (vault.state) {
      case 'new':
        return t('indexNew');
      case 'queued':
        return t('indexQueued');
      case 'syncing':
        if (p?.phase === 'read') {
          return t('phaseRead', { done: p.done, total: p.total });
        }
        if (p?.phase === 'embed') {
          return t('phaseEmbed', { done: p.done, total: p.total });
        }
        return p?.phase === 'scan' ? t('phaseScan') : t('phaseOther');
      case 'pending':
        return t('indexPending');
      default:
        return vault.syncedAt === null
          ? t('statusIndexNeverSynced')
          : t('statusIndexReady', { files: vault.files ?? 0, time: formatTime(vault.syncedAt) });
    }
  }

  private hookLine(status: HookStatus): string {
    switch (status.mode) {
      case 'active':
        return t('statusHookActive');
      case 'fallback':
        return t('statusHookFallback', { parts: status.missing.join(', '), command: t('commandOpenModal') });
      case 'idle':
        return t('statusHookIdle');
      default:
        return t('statusHookOff');
    }
  }
}

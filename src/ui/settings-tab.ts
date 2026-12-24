import { type App, Notice, PluginSettingTab, Setting, type SettingDefinitionItem, debounce } from 'obsidian';

import { CSS_PREFIX, RUNTIME_DISPLAY_NAME } from '../constants.ts';
import { type StringKey, formatNumber, formatTime, t } from '../i18n.ts';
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
 * matches, and a status row for runtime, sharing and index.
 *
 * Obsidian 1.13 and later build the tab from {@link getSettingDefinitions}, which also puts
 * the settings into Obsidian's settings search; older versions call {@link display}. Both
 * build every row with the same methods, so the two cannot drift apart.
 */
export class EmberwickSettingTab extends PluginSettingTab {
  private readonly host: SettingsHost;
  private readonly cleanups = new Set<() => void>();
  private redrawStatus: (() => void) | null = null;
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

  /**
   * The rows for Obsidian 1.13 and later. Each row renders itself, because every change has
   * side effects beyond saving the value.
   *
   * @returns The settings, then the status group.
   */
  override getSettingDefinitions(): SettingDefinitionItem[] {
    return [
      {
        name: t('settingsShowInSearch'),
        desc: t('settingsShowInSearchDesc'),
        render: (row) => this.showInSearchRow(row),
      },
      { name: t('settingsPosition'), desc: t('settingsPositionDesc'), render: (row) => this.positionRow(row) },
      {
        name: t('settingsMaxResults'),
        desc: t('settingsMaxResultsDesc'),
        render: (row) => this.maxResultsRow(row, false),
      },
      {
        name: t('settingsMinScore'),
        desc: t('settingsMinScoreDesc'),
        render: (row) => this.minScoreRow(row, false),
      },
      {
        type: 'group',
        heading: t('settingsStatus'),
        items: [
          { name: RUNTIME_DISPLAY_NAME, render: (row) => this.statusRow(row) },
          { name: t('settingsPrivacyName'), desc: t('settingsPrivacy') },
        ],
      },
    ];
  }

  /** Builds the tab on Obsidian before 1.13, which has no setting definitions. */
  override display(): void {
    this.stopUpdates();
    const { containerEl } = this;
    containerEl.empty();
    this.showInSearchRow(new Setting(containerEl));
    this.positionRow(new Setting(containerEl));
    this.maxResultsRow(new Setting(containerEl), true);
    this.minScoreRow(new Setting(containerEl), true);
    new Setting(containerEl).setName(t('settingsStatus')).setHeading();
    this.statusRow(new Setting(containerEl));
    new Setting(containerEl).setName(t('settingsPrivacyName')).setDesc(t('settingsPrivacy'));
  }

  /** Stops the live status when the tab closes. */
  override hide(): void {
    this.stopUpdates();
    super.hide();
  }

  private stopUpdates(): void {
    for (const cleanup of [...this.cleanups]) {
      cleanup();
    }
  }

  private showInSearchRow(row: Setting): void {
    const s = this.host.getSettings();
    row
      .setName(t('settingsShowInSearch'))
      .setDesc(t('settingsShowInSearchDesc'))
      .addToggle((toggle) =>
        toggle.setValue(s.showInSearchView).onChange(async (value) => {
          s.showInSearchView = value;
          await this.host.saveSettings();
          this.host.applySearchViewSetting();
          this.redrawStatus?.();
        }),
      );
  }

  private positionRow(row: Setting): void {
    const s = this.host.getSettings();
    row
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
  }

  /** `legacy`: Obsidian before 1.13 shows no slider value of its own. */
  private maxResultsRow(row: Setting, legacy: boolean): void {
    const s = this.host.getSettings();
    row.setName(t('settingsMaxResults')).setDesc(t('settingsMaxResultsDesc'));
    const show = this.sliderValue(row, legacy, String(s.maxResults));
    row.addSlider((slider) =>
      slider
        .setLimits(MAX_RESULTS_RANGE.min, MAX_RESULTS_RANGE.max, 1)
        .setValue(s.maxResults)
        .onChange(async (value) => {
          s.maxResults = value;
          show(String(value));
          await this.host.saveSettings();
          this.rerunLater();
        }),
    );
  }

  /** `legacy`: Obsidian before 1.13 shows no slider value of its own. */
  private minScoreRow(row: Setting, legacy: boolean): void {
    const s = this.host.getSettings();
    row.setName(t('settingsMinScore')).setDesc(t('settingsMinScoreDesc'));
    const show = this.sliderValue(row, legacy, formatNumber(s.minScore, 2));
    row.addSlider((slider) =>
      slider
        .setLimits(0, 1, 0.05)
        .setValue(s.minScore)
        .onChange(async (value) => {
          s.minScore = value;
          show(formatNumber(value, 2));
          await this.host.saveSettings();
          this.rerunLater();
        }),
    );
  }

  /** A label with the slider's value where Obsidian shows none; returns its updater. */
  private sliderValue(row: Setting, legacy: boolean, text: string): (text: string) => void {
    if (!legacy) {
      return () => undefined;
    }
    const label = row.controlEl.createSpan({ cls: `${CSS_PREFIX}-slider-value`, text });
    return (value) => label.setText(value);
  }

  /** The live status of runtime, sharing, index and search integration, with its actions. */
  private statusRow(row: Setting): () => void {
    row.setName(RUNTIME_DISPLAY_NAME);
    row.settingEl.addClass(`${CSS_PREFIX}-settings-status`);
    const redraw = (): void => this.renderStatus(row);
    const stops = [this.host.service.subscribe(redraw), this.host.service.watch()];
    const stop = (): void => {
      for (const release of stops.splice(0)) {
        release();
      }
      this.cleanups.delete(stop);
      if (this.redrawStatus === redraw) {
        this.redrawStatus = null;
      }
    };
    this.cleanups.add(stop);
    this.redrawStatus = redraw;
    redraw();
    void this.host.service.refreshStatus();
    return stop;
  }

  private renderStatus(row: Setting): void {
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

    row.descEl.empty();
    for (const line of lines) {
      row.descEl.createDiv({ text: line });
    }
    row.clear();
    row.addButton((button) =>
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

import { Plugin } from 'obsidian';

/**
 * Entry point of the plugin. Obsidian loads the default export of the bundled `main.js`.
 */
export default class EmberwickSearchPlugin extends Plugin {
  /** Called by Obsidian when the plugin is enabled. */
  override async onload(): Promise<void> {
    // Features are added in later steps.
  }
}

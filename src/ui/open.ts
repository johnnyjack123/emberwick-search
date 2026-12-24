import { type App, type HoverParent, Keymap, MarkdownView, type PaneType, TFile, type UserEvent } from 'obsidian';

import { PLUGIN_ID } from '../constants.ts';
import { type SemanticHit, headingSegments } from '../results.ts';

/**
 * Where a click should open a note, following Obsidian's conventions: the current tab
 * normally, a new tab with Ctrl/Cmd, a split or window with the usual extra modifiers,
 * a new tab for a middle click.
 *
 * @param event - The click or key press.
 * @returns What `workspace.getLeaf` expects.
 */
export function paneFor(event: UserEvent): PaneType | boolean {
  if (event instanceof MouseEvent && event.type === 'auxclick' && event.button === 1) {
    return 'tab';
  }
  return Keymap.isModEvent(event);
}

/**
 * Opens a hit's note at the matching section.
 *
 * Uses the section's line when the runtime reported one: as ephemeral state, which
 * scrolls the reading view, and as cursor position in the editor. Falls back to the
 * heading as subpath.
 *
 * @param app - The Obsidian app.
 * @param hit - The hit to open.
 * @param pane - From {@link paneFor}: where to open it.
 */
export async function openHit(app: App, hit: SemanticHit, pane: PaneType | boolean): Promise<void> {
  const file = app.vault.getAbstractFileByPath(hit.path);
  if (!(file instanceof TFile)) {
    return;
  }
  const heading = headingSegments(hit.heading).at(-1);
  let eState: Record<string, unknown> | undefined;
  if (hit.line !== null) {
    eState = { line: hit.line };
  } else if (heading !== undefined) {
    eState = { subpath: `#${heading}` };
  }
  const leaf = app.workspace.getLeaf(pane);
  await leaf.openFile(file, { active: true, eState });
  const view = leaf.view;
  if (hit.line !== null && view instanceof MarkdownView && view.getMode() === 'source') {
    const line = Math.min(hit.line, view.editor.lastLine());
    const pos = { line, ch: 0 };
    view.editor.setCursor(pos);
    view.editor.scrollIntoView({ from: pos, to: pos }, true);
  }
}

/**
 * Shows Obsidian's page preview for a hit while Ctrl/Cmd is held (or always, depending on
 * the user's page preview settings for this plugin).
 *
 * @param app - The Obsidian app.
 * @param event - The mouse event over the hit.
 * @param targetEl - The hit's element, where the preview is anchored.
 * @param hit - The hit under the mouse.
 * @param parent - Owner of the preview popover.
 */
export function triggerHoverPreview(
  app: App,
  event: MouseEvent,
  targetEl: HTMLElement,
  hit: SemanticHit,
  parent: HoverParent,
): void {
  app.workspace.trigger('hover-link', {
    event,
    source: PLUGIN_ID,
    hoverParent: parent,
    targetEl,
    linktext: hit.path,
    sourcePath: '',
    state: hit.line !== null ? { scroll: hit.line } : undefined,
  });
}

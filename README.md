# Emberwick Search

Semantic matches in Obsidian's search. While you type in the search pane, a section
**Semantic matches** appears next to the regular results: notes that match the *meaning* of your
query, not only its words. "How do I bake bread?" finds your sourdough note even if it never says
"bake".

The search runs locally in the [Emberwick Runtime](https://github.com/johnnyjack123/emberwick), an
on-device AI runtime. This plugin asks it and shows what it finds.

## Features

- A collapsible section above or below the regular results, with title, matching heading, snippet
  and a subtle similarity score. Click opens the note at that section, Ctrl/Cmd+click in a new tab.
- A sidebar view and the command **Open semantic search**, which also work on their own.
- English and German, following Obsidian's language.

## Requirements

- Obsidian 1.13+ on desktop, **Windows** only for now.
- Emberwick Runtime from a current Emberwick setup, with the semantic search module and an
  embedding model. Older runtimes use a different pipe name and have no start link; update them.
  Without the runtime, the plugin shows a short hint and Obsidian's search works as usual.

## Privacy

- Everything stays on your computer: no network access, no telemetry. The plugin talks only to the
  local runtime over a named pipe that only your Windows account can open.
- The runtime asks before it reads your vault. The first time, the section offers **Share vault for
  semantic search** and the runtime shows its own consent dialog. You can revoke it any time in
  Emberwick Runtime under *Access*.
- The plugin never touches files itself; it only uses Obsidian's API.
- Note: every Obsidian plugin runs inside `Obsidian.exe`, so another plugin could introduce itself
  to the runtime under the same name. Install only plugins you trust.

## Disclosures

As Obsidian's developer policies ask, here is everything the plugin does outside Obsidian's API:

- **Opens a link to start the runtime.** When the runtime isn't running, the plugin opens the link
  `emberwick-runtime:start`. Windows hands it to Emberwick Runtime, which the Emberwick installer
  registered for these links; nothing after the colon reaches the runtime. The plugin opens the link
  only after you clicked **Start Emberwick Runtime**, or on its own once the runtime has answered on
  this computer, because without the runtime Windows would ask which app should open the link. The
  plugin runs no programs itself, reads no registry, and never downloads, installs or updates
  anything.
- **Local connection only.** It talks to the runtime over a Windows named pipe on this computer,
  named after a hash of your Windows account (`USERDOMAIN\USERNAME`). Node.js can't check which
  program created a pipe; the runtime's pipe has an access list that allows only your account, so
  only a program running as you could stand in for it. No network use, no telemetry, no account, no
  payment, no ads.
- **Files.** The plugin itself reads and writes no files beyond its own settings, which Obsidian
  stores. The runtime, a separate program, reads the notes of your vault only after you confirm its
  consent dialog, and keeps its search index on your computer in `%LOCALAPPDATA%\Emberwick\index\`,
  outside the vault, so nothing is added to your vault.

## Installation

Until the plugin is in the community directory, install it by hand:

1. Download `main.js`, `manifest.json` and `styles.css` from the
   [latest release](https://github.com/johnnyjack123/emberwick-search/releases/latest), or build
   them with `npm install` and `npm run build` (Node.js 22.18+).
2. Copy the three files to
   `<your vault>/.obsidian/plugins/emberwick-search/`.
3. Enable **Emberwick Search** under *Settings → Community plugins*.
4. Type a few words in the search pane. The first time, click **Start Emberwick Runtime**; after
   that, the plugin starts it when needed. Share the vault and confirm the runtime's dialog. The
   dialog may open behind Obsidian; check the taskbar.

## Known limits

- Obsidian has no public API for its search pane, so the integration relies on internals that are
  checked before use. If an update changes them, the section stays away, the sidebar view and the
  command keep working, and the developer console names the missing part.
- Search operators such as `path:`, `tag:` or `-word` are removed for the semantic search, not
  applied.
- Matches reflect the runtime's last sync (every 15 minutes on AC power, or *Sync now*).

## Development

```sh
npm install
npm test        # unit tests and a fake runtime on a test pipe
npm run lint    # Obsidian's lint rules: the community review's pinned setup, then the latest
npm run dev     # rebuild main.js on change
```

The product name lives only in `src/constants.ts`. The runtime protocol is described in the
runtime's [`docs/runtime-api.md`](https://github.com/johnnyjack123/emberwick/blob/main/docs/runtime-api.md).

## License

MIT OR Apache-2.0, at your option: [LICENSE-MIT](LICENSE-MIT), [LICENSE-APACHE](LICENSE-APACHE).

The release bundles [monkey-around](https://github.com/pjeby/monkey-around) by PJ Eby (ISC license).

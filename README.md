# Emberwick Search

Semantic matches in Obsidian's search. While you type in the search pane, a section
**"Semantic matches"** appears next to the regular results: notes that match the *meaning* of
your query, not only its words. "How do I bake bread?" finds the note about sourdough even if
it never says "bake".

The search itself runs in the **Emberwick Runtime**, a local AI runtime on your computer. This
plugin is only the front end: it asks the runtime and shows what it finds.

- A section in the core search pane, above or below the regular results (configurable,
  collapsible).
- Each match shows the note's title, the matching section (heading path), a short snippet and a
  subtle similarity score. Click opens the note at that section; Ctrl/Cmd+click (or a middle
  click) opens it in a new tab; Ctrl/Cmd while hovering shows Obsidian's page preview.
- A sidebar view "Semantic search" and the command **"Open semantic search"** (a modal) work on
  their own, also when the integration into the search pane is not possible.
- Commands to share the vault and to sync the index now. No default hotkeys.
- German and English, following Obsidian's language setting.

## Requirements

- Obsidian 1.5 or newer on the **desktop** (the plugin is desktop-only).
- **Windows** with the Emberwick Runtime installed, including its semantic search module and an
  embedding model (the runtime manager "Emberwick Runtime", page "Models"). Without the runtime,
  the plugin shows a short hint and Obsidian's search works as usual.

## Privacy

- **Everything stays on your computer.** The plugin talks only to the local runtime, over a
  named pipe that only your Windows account can open. No network access, no telemetry.
- **The runtime asks before it reads your vault.** The first time, the section offers
  "Share vault for semantic search". The runtime then shows its own consent dialog with the
  program and the folder; nothing is read before you allow it. You can revoke the sharing at any
  time in "Emberwick Runtime" under "Access".
- The runtime indexes `.md`, `.markdown` and `.txt` files, skips hidden folders such as
  `.obsidian` and `.trash`, never writes into the vault and keeps no queries or note contents in
  its log.
- The plugin itself never touches files: it uses only Obsidian's API (`loadData`/`saveData` for
  its settings, the vault and workspace API to open notes).

### Who the runtime thinks it is talking to

The runtime binds a sharing to a program: the name the client gives in `runtime.hello` plus the
folder of its executable. **Every Obsidian plugin runs inside `Obsidian.exe`**, so the runtime
sees this plugin as "`obsidian-emberwick-search` in Obsidian's program folder". Another plugin
installed in the same Obsidian could introduce itself with the same name and use the same
sharing. Install only plugins you trust, as with any Obsidian plugin (they can read the vault
directly anyway).

## Installing by hand

1. Build the plugin (Node.js 22.18 or newer):

   ```sh
   npm install
   npm run build
   ```

2. Create the folder `<your vault>/.obsidian/plugins/emberwick-search/` and copy these three files
   into it:

   - `main.js`
   - `manifest.json`
   - `styles.css`

3. In Obsidian: **Settings → Community plugins**, turn off restricted mode if needed, then enable
   **Emberwick Search**.
4. Open the search pane and type a few words. The section offers to share the vault; confirm in
   the runtime's dialog. The first sync builds the index (the section shows the progress); after
   that, matches appear as you type.

## Settings

- Show semantic matches in the search pane (on/off) and their position (above/below the regular
  results).
- Number of matches and minimum similarity. Similarity scores depend on the runtime's embedding
  model, so the best threshold differs between models.
- A status line: runtime found, vault shared, index state, and whether the search pane
  integration is active. Buttons to refresh, share the vault and sync now.

## Known limits

- **The search pane integration uses Obsidian internals.** Obsidian has no public API for its
  search pane. The plugin reads the pane's query input and results container
  (`searchComponent.inputEl`, `dom.el`, falling back to the DOM classes
  `.search-input-container input` and `.search-result-container`) and wraps `setValue`/`setQuery`
  with `monkey-around` to notice queries set by code (a click on a tag). Every property is
  checked before use. If an Obsidian update changes them, the section stays away, one warning in
  the developer console names the missing part, and the sidebar view and the command keep working.
  Disabling the plugin removes every change.
- **Search operators are removed, not applied.** `path:`, `file:`, `tag:`, `[property]`,
  regular expressions and excluded terms (`-word`) only narrow the regular results; the semantic
  search gets the remaining words. Only the vault itself limits the semantic matches.
- **Matches reflect the last sync.** The runtime syncs shared folders every 15 minutes while the
  computer is plugged in, and new notes are only read on AC power. Use "Sync now" for an
  immediate sync. Notes deleted since then are not shown.
- The section searches only while it is visible, so a query left in a collapsed sidebar does not
  start the runtime.
- The runtime's consent dialog may open behind Obsidian and flash in the taskbar: unlike native
  clients, a plugin cannot hand the foreground to the runtime.
- Windows only; on other systems the plugin shows that the runtime is not installed.

## Development

```sh
npm install
npm test          # node:test with Node's type stripping, including a fake runtime on a test pipe
npm run typecheck
npm run dev       # rebuilds main.js on change
```

- Source in `src/`; the product name lives only in `src/constants.ts`.
- `EMBERWICK_RUNTIME_PIPE` and `EMBERWICK_RUNTIME_EXE` in Obsidian's environment point the plugin
  at a development runtime, like the runtime's own Rust client. The protocol is described in the
  runtime's `docs/runtime-api.md`.

## License

MIT OR Apache-2.0, at your option: see [LICENSE-MIT](LICENSE-MIT) and
[LICENSE-APACHE](LICENSE-APACHE).

---

## Deutsch

**Emberwick Search** zeigt in der Suche von Obsidian zusätzlich **„Semantische Treffer“**: Notizen,
die der *Bedeutung* nach zur Anfrage passen, nicht nur den Wörtern nach. Die Suche selbst läuft in
der **Emberwick Runtime**, der lokalen KI-Laufzeit auf dem Rechner; das Plugin fragt sie und zeigt
die Treffer an.

- Ein eigener Bereich in der Suche, über oder unter den normalen Ergebnissen (einstellbar,
  einklappbar). Jeder Treffer zeigt Titel, passenden Abschnitt, einen kurzen Auszug und dezent die
  Ähnlichkeit. Klick öffnet die Notiz an dieser Stelle, Strg+Klick in einem neuen Tab.
- Eine Seitenleisten-Ansicht „Semantische Suche“ und der Befehl „Semantische Suche öffnen“
  funktionieren auch ohne die Einbindung in die Suche.
- Deutsch und Englisch, je nach Spracheinstellung von Obsidian.

**Voraussetzungen:** Obsidian 1.5 oder neuer am Desktop, Windows mit installierter Emberwick
Runtime samt Modul für die semantische Suche und Einbettungsmodell (in „Emberwick Runtime“ unter
„Modelle“). Ohne Laufzeit zeigt das Plugin nur einen ruhigen Hinweis.

**Datenschutz:** Alles bleibt auf dem Rechner, ohne Netzwerk und ohne Telemetrie. Die Laufzeit
fragt, bevor sie den Tresor liest: Der Bereich bietet „Tresor für die semantische Suche
freigeben“ an, die Laufzeit zeigt dann ihren eigenen Zustimmungsdialog. Die Freigabe lässt sich in
„Emberwick Runtime“ unter „Freigaben“ jederzeit entziehen. Das Plugin selbst greift nie auf Dateien
zu, sondern nutzt nur die API von Obsidian.

**Wer fragt:** Die Laufzeit bindet eine Freigabe an den Namen aus `runtime.hello` und den Ordner
der Programmdatei. Jedes Obsidian-Plugin läuft als `Obsidian.exe`; ein anderes Plugin in derselben
Obsidian-Installation könnte sich mit demselben Namen melden und die Freigabe mitnutzen. Wie bei
jedem Plugin gilt: nur vertrauenswürdige Plugins installieren.

**Von Hand installieren:** `npm install` und `npm run build`, dann `main.js`, `manifest.json` und
`styles.css` nach `<Tresor>/.obsidian/plugins/emberwick-search/` kopieren und das Plugin unter
**Einstellungen → Community-Plugins** einschalten. Danach in der Suche ein paar Wörter tippen, den
Tresor freigeben und im Dialog der Laufzeit bestätigen; der erste Abgleich baut den Index auf.

**Grenzen:** Die Einbindung in die Suche nutzt interne Teile von Obsidian, für die es keine
öffentliche Schnittstelle gibt. Ändert ein Update sie, bleibt der Bereich weg, eine Warnung in der
Entwicklerkonsole nennt den fehlenden Teil, und Seitenleiste und Befehl funktionieren weiter.
Suchoperatoren wie `path:` oder `tag:` werden für die semantische Suche entfernt, nicht angewandt.
Die Treffer zeigen den Stand des letzten Abgleichs (alle 15 Minuten am Netzteil oder „Jetzt
abgleichen“). Der Zustimmungsdialog kann hinter Obsidian aufgehen und in der Taskleiste blinken.

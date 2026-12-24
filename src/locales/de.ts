import type en from './en.ts';

/** German texts; the type makes a missing key a compile error. */
const de: Record<keyof typeof en, string> = {
  sectionTitle: 'Semantische Treffer',
  sidebarTitle: 'Semantische Suche',
  inputPlaceholder: 'Nach Bedeutung suchen …',
  emptyHint: 'Beschreibe, wonach du suchst – auch mit Worten, die in der Notiz nicht vorkommen.',
  searching: 'Suche nach Bedeutung …',
  noResults: 'Keine Notiz passt der Bedeutung nach.',
  collapse: 'Einklappen',
  expand: 'Ausklappen',
  scoreLabel: 'Ähnlichkeit {score}',

  notShared: 'Dieser Tresor ist für die semantische Suche noch nicht freigegeben.',
  partiallyShared: 'Nur Teile dieses Tresors sind für die semantische Suche freigegeben.',
  shareButton: 'Tresor für die semantische Suche freigeben',
  shareExplain: '{runtime} fragt dich, bevor sie eine Notiz liest. Alles bleibt auf diesem Rechner.',
  waitingConsent: 'Bitte bestätige die Freigabe im Fenster von {runtime}. Es kann auch in der Taskleiste blinken.',
  shareDenied: 'Die Freigabe wurde abgelehnt.',
  shareTimeout: 'Auf die Freigabe-Anfrage kam keine Antwort. Du kannst es erneut versuchen.',
  shareNoManager:
    '{runtime} kann nicht nach deiner Zustimmung fragen, weil ihre Verwaltung fehlt. Bitte {runtime} neu installieren.',
  shareFailed: 'Freigeben ging nicht: {detail}',
  shareDone: 'Tresor freigegeben. Der Index wird jetzt aufgebaut.',

  indexNew: 'Der Index wird gleich aufgebaut.',
  indexQueued: 'Der Abgleich wartet auf seinen Start …',
  phaseScan: 'Tresor wird durchsucht …',
  phaseRead: 'Notizen werden gelesen: {done} von {total}',
  phaseEmbed: 'Abschnitte werden eingebettet: {done} von {total}',
  phaseOther: 'Index wird abgeglichen …',
  indexPending: 'Noch sind nicht alle Notizen eingelesen. Neue Notizen liest der Abgleich nur am Netzteil.',
  indexIncomplete: 'Die Treffer sind unvollständig, bis der Index aufgebaut ist.',

  problemNotRunning: 'Für semantische Treffer braucht es {runtime}, die lokale KI-Laufzeit. Sie läuft gerade nicht.',
  problemStartFailed:
    '{runtime} ist nicht gestartet. Hat Windows gefragt, mit welcher App der Link geöffnet werden soll, fehlt {runtime} oder ist zu alt.',
  problemNoAccount:
    '{runtime} lässt sich nicht finden: Obsidian läuft ohne die Windows-Variablen USERDOMAIN und USERNAME, nach denen ihre Verbindung benannt ist.',
  problemUnreachable: '{runtime} antwortet gerade nicht.',
  problemProtocol: 'Diese Version von {runtime} passt nicht zu diesem Plugin. Bitte beide aktualisieren.',
  problemUnsupported: 'Diese Version von {runtime} hat noch keine semantische Suche. Bitte aktualisieren.',
  problemModelMissing:
    'Das Modell für die semantische Suche fehlt. Es lässt sich in {runtime} unter „Modelle“ herunterladen.',
  problemModuleDisabled: 'Die semantische Suche ist in {runtime} abgeschaltet.',
  problemUnavailable: 'Die semantische Suche kann gerade nicht laden: {detail}',
  problemNoVaultPath:
    'Dieser Tresor ist kein Ordner auf diesem Rechner, deshalb gibt es hier keine semantischen Treffer.',
  problemError: 'Die semantische Suche ist fehlgeschlagen: {detail}',
  retry: 'Erneut versuchen',
  startButton: '{runtime} starten',
  startingRuntime: '{runtime} wird gestartet …',
  installHint: 'Noch nicht installiert? {runtime} kommt mit dem Setup von {product}:',
  installLink: '{product} herunterladen',

  commandOpenModal: 'Semantische Suche öffnen',
  commandOpenSidebar: 'Semantische Suche in der Seitenleiste öffnen',
  commandSyncNow: 'Semantischen Index jetzt abgleichen',
  syncStarted: 'Abgleich gestartet.',

  settingsShowInSearch: 'Semantische Treffer in der Suche zeigen',
  settingsShowInSearchDesc:
    'Zeigt in der Suche einen eigenen Bereich mit Notizen, die der Bedeutung nach passen.',
  settingsPosition: 'Position',
  settingsPositionDesc: 'Über oder unter den normalen Suchergebnissen.',
  positionAbove: 'Über den Ergebnissen',
  positionBelow: 'Unter den Ergebnissen',
  settingsMaxResults: 'Anzahl der Treffer',
  settingsMaxResultsDesc: 'Höchstens so viele Notizen zeigen.',
  settingsMinScore: 'Mindestähnlichkeit',
  settingsMinScoreDesc:
    'Treffer mit geringerer Ähnlichkeit ausblenden (0 bis 1). Wie hoch gute Treffer liegen, hängt vom Modell ab.',
  settingsStatus: 'Status',
  settingsPrivacyName: 'Datenschutz',
  settingsPrivacy:
    'Alles bleibt auf diesem Rechner: Die Suche läuft in {runtime}, ohne Netzwerk. Eine Freigabe lässt sich in {runtime} unter „Freigaben“ wieder entziehen.',
  statusChecking: 'Wird geprüft …',
  statusRuntimeFound: '{runtime} gefunden (Version {version}).',
  statusVaultShared: 'Tresor freigegeben.',
  statusVaultSharedVia: 'Tresor über „{path}“ freigegeben.',
  statusVaultPartial: 'Nur Teile des Tresors sind freigegeben.',
  statusVaultNotShared: 'Tresor nicht freigegeben.',
  statusIndexReady: 'Index aktuell: {files} Notizen, zuletzt abgeglichen {time}.',
  statusIndexNeverSynced: 'Index noch nicht aufgebaut.',
  statusHookActive: 'Einbindung in die Suche: aktiv.',
  statusHookFallback:
    'Einbindung in die Suche nicht möglich ({parts}). Die Seitenleiste und der Befehl „{command}“ gehen trotzdem.',
  statusHookIdle: 'Einbindung in die Suche: bereit, wartet auf die Suche.',
  statusHookOff: 'Einbindung in die Suche: aus.',
  refreshButton: 'Aktualisieren',
  syncButton: 'Jetzt abgleichen',
};

export default de;

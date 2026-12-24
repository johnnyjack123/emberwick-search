import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { MAX_QUERY_CHARS } from '../src/constants.ts';
import { cleanQuery } from '../src/query.ts';

describe('cleanQuery', () => {
  it('keeps plain words and collapses whitespace', () => {
    assert.equal(cleanQuery('  wie   backe ich\tBrot  '), 'wie backe ich Brot');
  });

  it('drops filter operators with their values', () => {
    assert.equal(cleanQuery('path:Rezepte Brot backen'), 'Brot backen');
    assert.equal(cleanQuery('file:Brot.md Sauerteig'), 'Sauerteig');
    assert.equal(cleanQuery('tag:#rezept Sauerteig ansetzen'), 'Sauerteig ansetzen');
    assert.equal(cleanQuery('path:"Projekte 2026" Meeting Notizen'), 'Meeting Notizen');
    assert.equal(cleanQuery('file:(a OR b) Urlaub planen'), 'Urlaub planen');
  });

  it('keeps the words of content operators without the operator', () => {
    assert.equal(cleanQuery('line:(Mehl Wasser) Salz'), 'Mehl Wasser Salz');
    assert.equal(cleanQuery('section:Norwegen Fjorde'), 'Norwegen Fjorde');
    assert.equal(cleanQuery('content:"über Nacht" gehen lassen'), 'über Nacht gehen lassen');
    assert.equal(cleanQuery('task-todo:einkaufen Milch'), 'einkaufen Milch');
    assert.equal(cleanQuery('match-case:Rust Projekte'), 'Rust Projekte');
  });

  it('strips quotes but keeps the phrase', () => {
    assert.equal(cleanQuery('"Brot backen" am Wochenende'), 'Brot backen am Wochenende');
  });

  it('drops excluded terms, phrases and groups', () => {
    assert.equal(cleanQuery('Brot -Kuchen backen'), 'Brot backen');
    assert.equal(cleanQuery('Brot -"Hefe Teig" backen'), 'Brot backen');
    assert.equal(cleanQuery('Brot -(Kuchen OR Torte) backen'), 'Brot backen');
    assert.equal(cleanQuery('Brot -path:Archiv backen'), 'Brot backen');
  });

  it('keeps a lone dash and hyphenated words', () => {
    assert.equal(cleanQuery('Nord - Süd Bahn-Strecke'), 'Nord - Süd Bahn-Strecke');
  });

  it('drops property filters, regular expressions and OR', () => {
    assert.equal(cleanQuery('[status:done] Abschluss Bericht'), 'Abschluss Bericht');
    assert.equal(cleanQuery('[aliases] Abschluss'), 'Abschluss');
    assert.equal(cleanQuery('/\\d{4}-\\d{2}/ Jahresplan'), 'Jahresplan');
    assert.equal(cleanQuery('line:/foo bar/ Jahresplan'), 'Jahresplan');
    assert.equal(cleanQuery('Katze OR Hund'), 'Katze Hund');
  });

  it('keeps groups as words', () => {
    assert.equal(cleanQuery('(Katze OR Hund) Futter'), 'Katze Hund Futter');
  });

  it('keeps unknown colons such as times and URLs', () => {
    assert.equal(cleanQuery('Termin 10:30 Zahnarzt'), 'Termin 10:30 Zahnarzt');
  });

  it('removes the hash of tag-like words', () => {
    assert.equal(cleanQuery('#rezept Brot'), 'rezept Brot');
  });

  it('copes with unfinished syntax while typing', () => {
    assert.equal(cleanQuery('Brot "über Nac'), 'Brot über Nac');
    assert.equal(cleanQuery('Brot (Sauerteig'), 'Brot Sauerteig');
    assert.equal(cleanQuery('Brot path:"Rez'), 'Brot');
    assert.equal(cleanQuery('Brot [status'), 'Brot');
    assert.equal(cleanQuery('Brot /reg'), 'Brot /reg');
    assert.equal(cleanQuery('Brot)) backen'), 'Brot backen');
  });

  it('skips queries without enough meaningful characters', () => {
    assert.equal(cleanQuery(''), null);
    assert.equal(cleanQuery('   '), null);
    assert.equal(cleanQuery('ab'), null);
    assert.equal(cleanQuery('path:Rezepte'), null);
    assert.equal(cleanQuery('tag:#a -foo'), null);
    assert.equal(cleanQuery('""'), null);
    assert.equal(cleanQuery('- - -'), null);
  });

  it('accepts short words in other scripts', () => {
    assert.equal(cleanQuery('東京都'), '東京都');
  });

  it('limits the length to what the runtime accepts', () => {
    const long = 'wort '.repeat(1000);
    const cleaned = cleanQuery(long);
    assert.ok(cleaned !== null);
    assert.ok(Array.from(cleaned).length <= MAX_QUERY_CHARS);
  });
});

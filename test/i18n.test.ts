import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';

import { PRODUCT_NAME } from '../src/constants.ts';
import { STRINGS, detectLanguage, format, setLanguage, t } from '../src/i18n.ts';

/** The placeholder names of a text, sorted. */
function placeholders(text: string): string[] {
  return [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1] ?? '').sort();
}

describe('i18n', () => {
  afterEach(() => setLanguage('en'));

  it('has every key in both languages', () => {
    const de = Object.keys(STRINGS.de).sort();
    const en = Object.keys(STRINGS.en).sort();
    assert.deepEqual(de, en);
  });

  it('has no empty texts and no untranslated copies of long texts', () => {
    for (const [key, english] of Object.entries(STRINGS.en)) {
      const german = STRINGS.de[key as keyof typeof STRINGS.de];
      assert.ok(english.trim() !== '', `en.${key} is empty`);
      assert.ok(german.trim() !== '', `de.${key} is empty`);
      if (english.length > 12) {
        assert.notEqual(german, english, `de.${key} is not translated`);
      }
    }
  });

  it('uses the same placeholders in both languages', () => {
    for (const [key, english] of Object.entries(STRINGS.en)) {
      const german = STRINGS.de[key as keyof typeof STRINGS.de];
      assert.deepEqual(placeholders(german), placeholders(english), `placeholders of ${key} differ`);
    }
  });

  it('never spells out the product name', () => {
    for (const lang of ['de', 'en'] as const) {
      for (const [key, text] of Object.entries(STRINGS[lang])) {
        assert.ok(!text.includes(PRODUCT_NAME), `${lang}.${key} names the product; use {runtime}`);
      }
    }
  });

  it("follows Obsidian's language setting", () => {
    assert.equal(detectLanguage(() => 'de'), 'de');
    assert.equal(detectLanguage(() => 'de-AT'), 'de');
    assert.equal(detectLanguage(() => 'fr'), 'en');
    assert.equal(detectLanguage(() => null), 'en');
    assert.equal(
      detectLanguage(() => {
        throw new Error('no storage');
      }),
      'en',
    );
  });

  it('fills in placeholders and the runtime name', () => {
    setLanguage('de');
    assert.equal(t('phaseRead', { done: 3, total: 10 }), 'Notizen werden gelesen: 3 von 10');
    assert.ok(t('problemModuleDisabled').includes(`${PRODUCT_NAME} Runtime`));
    assert.equal(format('{a} {missing}', { a: 1 }), '1 {missing}');
  });
});

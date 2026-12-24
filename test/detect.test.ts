import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { detectSearchView, placeSection } from '../src/ui/detect.ts';

/** Just enough of a DOM element for detection and placement. */
class FakeElement {
  readonly nodeType = 1;
  readonly tagName: string;
  parentElement: FakeElement | null = null;
  readonly children: FakeElement[] = [];
  /** Answers of `querySelector`, by selector. */
  readonly selectors: Record<string, FakeElement> = {};
  /** How often something was inserted into this element. */
  inserts = 0;

  constructor(tagName: string) {
    this.tagName = tagName;
  }

  get nextSibling(): FakeElement | null {
    const siblings = this.parentElement?.children ?? [];
    return siblings[siblings.indexOf(this) + 1] ?? null;
  }

  insertBefore(node: FakeElement, ref: FakeElement | null): FakeElement {
    this.inserts++;
    node.detach();
    const index = ref === null ? this.children.length : this.children.indexOf(ref);
    this.children.splice(index, 0, node);
    node.parentElement = this;
    return node;
  }

  appendChild(node: FakeElement): FakeElement {
    return this.insertBefore(node, null);
  }

  detach(): void {
    if (this.parentElement !== null) {
      const siblings = this.parentElement.children;
      siblings.splice(siblings.indexOf(this), 1);
      this.parentElement = null;
    }
  }

  querySelector(selector: string): FakeElement | null {
    return this.selectors[selector] ?? null;
  }
}

/** A search view as Obsidian builds it: input row, params, native results. */
function searchView(): {
  view: Record<string, unknown>;
  content: FakeElement;
  input: FakeElement;
  results: FakeElement;
} {
  const container = new FakeElement('DIV');
  const content = container.appendChild(new FakeElement('DIV'));
  const inputRow = content.appendChild(new FakeElement('DIV'));
  const input = inputRow.appendChild(new FakeElement('INPUT'));
  content.appendChild(new FakeElement('DIV'));
  const results = content.appendChild(new FakeElement('DIV'));
  container.selectors['.search-input-container input'] = input;
  container.selectors['.search-result-container'] = results;
  const view = {
    containerEl: container,
    searchComponent: { inputEl: input, setValue() {} },
    dom: { el: results },
    setQuery() {},
  };
  return { view, content, input, results };
}

describe('detectSearchView', () => {
  it('uses the internal properties when they are there', () => {
    const { view, input, results } = searchView();
    const d = detectSearchView(view);
    assert.deepEqual(d.missing, []);
    assert.equal(d.parts?.inputEl, input);
    assert.equal(d.parts?.resultsEl, results);
    assert.deepEqual(
      d.parts?.patchTargets.map((p) => p.method),
      ['setValue', 'setQuery'],
    );
  });

  it('falls back to the DOM classes and names what was missing', () => {
    const { view, input, results } = searchView();
    delete view['searchComponent'];
    delete view['dom'];
    const d = detectSearchView(view);
    assert.equal(d.parts?.inputEl, input);
    assert.equal(d.parts?.resultsEl, results);
    assert.deepEqual(d.parts?.patchTargets.map((p) => p.method), ['setQuery']);
    assert.deepEqual(d.missing, ['searchComponent.inputEl', 'dom.el']);
  });

  it('still works without a way to see programmatic changes', () => {
    const { view } = searchView();
    view['searchComponent'] = { inputEl: (view['searchComponent'] as { inputEl: unknown }).inputEl };
    delete view['setQuery'];
    const d = detectSearchView(view);
    assert.ok(d.parts !== null);
    assert.deepEqual(d.missing, ['setQuery']);
  });

  it('gives up without an input or a results container', () => {
    const noInput = searchView();
    delete noInput.view['searchComponent'];
    delete (noInput.view['containerEl'] as FakeElement).selectors['.search-input-container input'];
    assert.equal(detectSearchView(noInput.view).parts, null);

    const noResults = searchView();
    noResults.view['dom'] = { el: 'not an element' };
    delete (noResults.view['containerEl'] as FakeElement).selectors['.search-result-container'];
    const d = detectSearchView(noResults.view);
    assert.equal(d.parts, null);
    assert.ok(d.missing.includes('dom.el'));
  });

  it('gives up when the results container is not in the page', () => {
    const { view, results } = searchView();
    results.detach();
    const d = detectSearchView(view);
    assert.equal(d.parts, null);
    assert.deepEqual(d.missing, ['dom.el.parentElement']);
  });

  it('rejects things that are not views', () => {
    assert.equal(detectSearchView(null).parts, null);
    assert.equal(detectSearchView(42).parts, null);
    assert.equal(detectSearchView({}).parts, null);
  });
});

describe('placeSection', () => {
  it('puts the section above or below the native results, as their sibling', () => {
    const { content, results } = searchView();
    const section = new FakeElement('DIV');
    const s = section as unknown as HTMLElement;
    const r = results as unknown as HTMLElement;

    assert.ok(placeSection(s, r, 'above'));
    assert.equal(section.parentElement, content);
    assert.equal(section.nextSibling, results);

    assert.ok(placeSection(s, r, 'below'));
    assert.equal(results.nextSibling, section);
    assert.equal(content.children.at(-1), section);
  });

  it('does not move a section that is already in place', () => {
    const { content, results } = searchView();
    const section = new FakeElement('DIV') as unknown as HTMLElement;
    placeSection(section, results as unknown as HTMLElement, 'below');
    const before = content.inserts;
    placeSection(section, results as unknown as HTMLElement, 'below');
    assert.equal(content.inserts, before);
  });

  it('reports a results container without a parent', () => {
    const results = new FakeElement('DIV') as unknown as HTMLElement;
    assert.equal(placeSection(new FakeElement('DIV') as unknown as HTMLElement, results, 'above'), false);
  });
});

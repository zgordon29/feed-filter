import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { runUserscript, fixturePaths, FIXTURES, MARK } from './helpers/run-userscript.js';

const SCRIPT = 'youtube.user.js';
const HOME_URL = 'https://m.youtube.com/';
const PLACEHOLDER = path.join(FIXTURES, 'youtube', 'placeholder-home.html');
const load = (opts = {}) => runUserscript({ script: SCRIPT, url: HOME_URL, fixture: PLACEHOLDER, ...opts });

describe('youtube: document-start', () => {
  test('injects its CSS before the page has any content', async () => {
    const { atStart } = await load();
    assert.equal(atStart.bodyWasEmpty, true);
    assert.ok(atStart.style, 'style element present at start');
    assert.match(atStart.style, /a\[href\^="\/shorts\/"\]/);
    assert.match(atStart.style, /a\[href="\/shorts"\]/);
    assert.match(atStart.style, /display: none !important/);
  });

  test('CSS uses no class selectors', async () => {
    const { atStart } = await load();
    assert.doesNotMatch(atStart.style, /(^|[\s,>+~])\.[a-zA-Z_-]/m);
  });
});

describe('youtube: hiding (placeholder fixture)', () => {
  test('hides the Shorts tab, keeps the other tabs', async () => {
    const { byTest, isHidden, errors } = await load();
    assert.equal(byTest('tab-shorts').getAttribute(MARK), 'tab', 'hides the whole tab');
    for (const id of ['tab-home', 'tab-subscriptions', 'tab-you', 'pivot-bar']) {
      assert.equal(isHidden(byTest(id)), false, `${id} stays visible`);
    }
    assert.deepEqual(errors, []);
  });

  test('hides the whole Shorts shelf, heading included, and keeps normal videos', async () => {
    const { byTest, isHidden } = await load();
    assert.equal(byTest('shorts-shelf').getAttribute(MARK), 'shelf');
    assert.equal(isHidden(byTest('video-1')), false);
    assert.equal(isHidden(byTest('video-2')), false);
    assert.equal(isHidden(byTest('feed')), false);
  });

  test('a single Short among normal videos hides only itself', async () => {
    const { byTest, isHidden, flush } = await load();
    byTest('feed').insertAdjacentHTML(
      'beforeend',
      '<div data-test="mixed"><div data-test="lone-short"><a href="/shorts/sssssssss09">Lone short</a></div>' +
        '<div data-test="video-3"><a href="/watch?v=ccccccccccc">Video three</a></div></div>',
    );
    await flush();
    assert.equal(isHidden(byTest('lone-short')), true);
    assert.equal(isHidden(byTest('video-3')), false);
    assert.equal(isHidden(byTest('mixed')), false);
  });

  test('hides a shelf added after load (infinite scroll)', async () => {
    const { byTest, isHidden, flush } = await load();
    byTest('feed').insertAdjacentHTML(
      'beforeend',
      '<div data-test="late-shelf"><h2>Shorts</h2><div><a href="/shorts/sssssssss11">S</a></div>' +
        '<div><a href="/shorts/sssssssss12">S</a></div></div>',
    );
    await flush();
    assert.equal(isHidden(byTest('late-shelf')), true);
    assert.equal(byTest('late-shelf').getAttribute(MARK), 'shelf');
  });

  test('shows a reused block again once it holds a normal video', async () => {
    const { byTest, isHidden, flush } = await load();
    const shelf = byTest('shorts-shelf');
    for (const a of shelf.querySelectorAll('a')) a.setAttribute('href', '/watch?v=ddddddddddd');
    await flush();
    assert.equal(isHidden(shelf), false);
  });
});

describe('youtube: CONFIG and DEBUG', () => {
  test('each hide toggle can be turned off', async () => {
    const { byTest, isHidden, atStart } = await load({ config: { hideShortsTab: false, hideShortsShelves: false } });
    assert.equal(isHidden(byTest('tab-shorts')), false);
    assert.equal(isHidden(byTest('shorts-shelf')), false);
    assert.doesNotMatch(atStart.style, /shorts|Shorts/);
  });

  test('hideShortsTab alone leaves shelves visible', async () => {
    const { byTest, isHidden } = await load({ config: { hideShortsShelves: false } });
    assert.equal(isHidden(byTest('tab-shorts')), true);
    assert.equal(isHidden(byTest('shorts-shelf')), false);
  });

  test('DEBUG outlines matches instead of hiding them, and logs them', async () => {
    const { byTest, atStart, logs } = await load({ config: { DEBUG: true } });
    assert.equal(byTest('shorts-shelf').getAttribute(MARK), 'shelf', 'still marked');
    assert.match(atStart.style, /outline: 3px solid/);
    assert.doesNotMatch(atStart.style, /display: none/);
    assert.ok(logs.some((l) => l.includes('[feed-filter] hid shelf')));
  });
});

describe('youtube: /shorts/ID rewrite', () => {
  const cases = [
    ['/shorts/abcDEF12345', '/watch?v=abcDEF12345'],
    ['/shorts/abc-DEF_123/', '/watch?v=abc-DEF_123'],
    ['/shorts/abcDEF12345?feature=share', '/watch?v=abcDEF12345'],
    ['/shorts/abcDEF12345?t=42', '/watch?v=abcDEF12345&t=42'],
  ];
  for (const [from, to] of cases) {
    test(`loading ${from} opens ${to} before the page draws`, async () => {
      const { atStart } = await runUserscript({ script: SCRIPT, url: `https://m.youtube.com${from}` });
      assert.deepEqual(atStart.navigations, [to]);
    });
  }

  for (const pathname of ['/', '/shorts', '/shorts/', '/watch?v=abcDEF12345', '/@someone/shorts']) {
    test(`loading ${pathname} does not redirect`, async () => {
      const { navigations } = await runUserscript({ script: SCRIPT, url: `https://m.youtube.com${pathname}` });
      assert.deepEqual(navigations, []);
    });
  }

  test('in-app navigation with history.pushState to a Short redirects', async () => {
    const { window, navigations } = await load();
    window.history.pushState({}, '', '/shorts/abcDEF12345');
    assert.deepEqual(navigations, ['/watch?v=abcDEF12345']);
  });

  test('Back/Forward (popstate) onto a Short redirects', async () => {
    const { window, navigations } = await load();
    window.History.prototype.pushState.call(window.history, {}, '', '/shorts/abcDEF12345');
    window.dispatchEvent(new window.PopStateEvent('popstate'));
    assert.deepEqual(navigations, ['/watch?v=abcDEF12345']);
  });

  test('falls back to the DOM observer when the history hook cannot see the change', async () => {
    const { window, document, navigations, flush } = await load();
    window.History.prototype.pushState.call(window.history, {}, '', '/shorts/abcDEF12345');
    document.body.appendChild(document.createElement('div'));
    await flush();
    assert.deepEqual(navigations, ['/watch?v=abcDEF12345']);
  });

  test('redirectShorts can be turned off', async () => {
    const { window, navigations } = await load({ config: { redirectShorts: false } });
    window.history.pushState({}, '', '/shorts/abcDEF12345');
    assert.deepEqual(navigations, []);
  });
});

// Runs against every fixture in test/fixtures/youtube/, including real
// snapshots you add later.
describe('youtube: every fixture', async () => {
  for (const file of await fixturePaths('youtube')) {
    test(path.basename(file), async () => {
      const { document, isHidden, errors } = await runUserscript({ script: SCRIPT, url: HOME_URL, fixture: file });
      assert.deepEqual(errors, [], 'no script errors');
      for (const el of document.querySelectorAll('a[href^="/shorts/"]:not([href="/shorts/"]), a[href="/shorts"]')) {
        assert.equal(isHidden(el), true, `not hidden: ${el.outerHTML.slice(0, 120)}`);
      }
      for (const el of document.querySelectorAll('a[href^="/watch"]')) {
        assert.equal(isHidden(el), false, `normal video hidden: ${el.outerHTML.slice(0, 120)}`);
      }
      for (const el of document.querySelectorAll('body, main, [role="main"]')) {
        assert.equal(el.hasAttribute(MARK), false, `whole-page container hidden: <${el.tagName.toLowerCase()}>`);
      }
    });
  }
});

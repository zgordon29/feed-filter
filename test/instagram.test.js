import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { runUserscript, fixturePaths, FIXTURES, MARK } from './helpers/run-userscript.js';

const SCRIPT = 'instagram.user.js';
const HOME_URL = 'https://www.instagram.com/';
const PLACEHOLDER = path.join(FIXTURES, 'instagram', 'placeholder-home.html');
const load = (opts = {}) => runUserscript({ script: SCRIPT, url: HOME_URL, fixture: PLACEHOLDER, ...opts });

describe('instagram: document-start', () => {
  test('injects its CSS before the page has any content', async () => {
    const { atStart } = await load();
    assert.equal(atStart.bodyWasEmpty, true);
    assert.ok(atStart.style, 'style element present at start');
    assert.match(atStart.style, /a\[href\^="\/reels\/"\]/);
    assert.match(atStart.style, /a\[href="\/explore\/"\]/);
    assert.match(atStart.style, /display: none !important/);
  });

  test('CSS uses no class selectors', async () => {
    const { atStart } = await load();
    assert.doesNotMatch(atStart.style, /(^|[\s,>+~])\.[a-zA-Z_-]/m);
  });
});

describe('instagram: hiding (placeholder fixture)', () => {
  test('hides the Reels and Explore tabs, keeps the rest of the nav', async () => {
    const { byTest, isHidden, errors } = await load();
    assert.equal(isHidden(byTest('tab-reels')), true);
    assert.equal(isHidden(byTest('tab-explore')), true);
    assert.equal(byTest('tab-reels').getAttribute(MARK), 'reels', 'hides the whole nav item, not just the link');
    for (const id of ['tab-home', 'tab-messages', 'tab-profile', 'bottom-nav']) {
      assert.equal(isHidden(byTest(id)), false, `${id} stays visible`);
    }
    assert.deepEqual(errors, []);
  });

  test('hides Reels and suggested posts in the feed, keeps normal posts', async () => {
    const { byTest, isHidden } = await load();
    assert.equal(byTest('post-reel').getAttribute(MARK), 'reels');
    assert.equal(byTest('post-suggested').getAttribute(MARK), 'suggested');
    assert.equal(isHidden(byTest('post-normal')), false);
    assert.equal(isHidden(byTest('feed')), false);
  });

  test('leaves hashtag links (/explore/tags/) in captions alone', async () => {
    const { byTest, isHidden } = await load();
    assert.equal(isHidden(byTest('hashtag-link')), false);
  });

  test('text-only suggested posts stay visible unless the text fallback is on', async () => {
    const off = await load();
    assert.equal(off.isHidden(off.byTest('post-suggested-text')), false);
    const on = await load({ config: { suggestedTextFallback: true } });
    assert.equal(on.byTest('post-suggested-text').getAttribute(MARK), 'suggested-text');
    assert.equal(on.isHidden(on.byTest('post-normal')), false);
  });

  test('hides posts added after load (infinite scroll)', async () => {
    const { document, byTest, isHidden, flush } = await load();
    byTest('feed').insertAdjacentHTML(
      'beforeend',
      '<article data-test="late-reel"><a href="/eve/">eve</a><a href="/reel/EEEE5555/">1h</a></article>' +
        '<article data-test="late-normal"><a href="/fay/">fay</a><a href="/p/FFFF6666/">1h</a></article>',
    );
    await flush();
    assert.equal(isHidden(byTest('late-reel')), true);
    assert.equal(isHidden(byTest('late-normal')), false);
    assert.ok(document.querySelector('style[data-feed-filter-style]').isConnected);
  });

  test('catches a Reel link filled into an existing post later', async () => {
    const { byTest, isHidden, flush } = await load();
    const post = byTest('post-normal');
    post.querySelector('a[href="/p/AAAA1111/"]').setAttribute('href', '/reel/AAAA1111/');
    await flush();
    assert.equal(isHidden(post), true);
  });

  test('shows a reused post again once it no longer holds a Reel', async () => {
    const { byTest, isHidden, flush } = await load();
    const post = byTest('post-reel');
    assert.equal(isHidden(post), true);
    byTest('reel-link').setAttribute('href', '/p/ZZZZ9999/');
    await flush();
    assert.equal(isHidden(post), false);
  });

  test('puts its style back if the page removes it', async () => {
    const { document, flush } = await load();
    document.querySelector('style[data-feed-filter-style]').remove();
    document.body.appendChild(document.createElement('div'));
    await flush();
    assert.ok(document.querySelector('style[data-feed-filter-style]'));
  });
});

describe('instagram: CONFIG and DEBUG', () => {
  test('each hide toggle can be turned off', async () => {
    const { byTest, isHidden, atStart } = await load({
      config: { hideReels: false, hideExplore: false, hideSuggested: false },
    });
    for (const id of ['tab-reels', 'tab-explore', 'post-reel', 'post-suggested']) {
      assert.equal(isHidden(byTest(id)), false, `${id} visible`);
    }
    assert.doesNotMatch(atStart.style, /reel|explore|Suggested/);
  });

  test('DEBUG outlines matches instead of hiding them, and logs them', async () => {
    const { byTest, atStart, logs } = await load({ config: { DEBUG: true } });
    assert.equal(byTest('post-reel').getAttribute(MARK), 'reels', 'still marked');
    assert.match(atStart.style, /outline: 3px solid/);
    assert.doesNotMatch(atStart.style, /display: none/);
    assert.ok(logs.some((l) => l.includes('[feed-filter] hid reels')));
  });

  test('no logging when DEBUG is off', async () => {
    const { logs } = await load();
    assert.deepEqual(logs, []);
  });
});

describe('instagram: redirects', () => {
  for (const pathname of ['/reels/', '/reels/C1234567/', '/explore/', '/explore/tags/sunset/', '/explore']) {
    test(`loading ${pathname} goes home before the page draws`, async () => {
      const { atStart } = await runUserscript({ script: SCRIPT, url: `https://www.instagram.com${pathname}` });
      assert.deepEqual(atStart.navigations, ['/']);
    });
  }

  for (const pathname of ['/', '/p/AAAA1111/', '/reel/AAAA1111/', '/alice/reels/', '/explore/search/', '/explorer_bob/']) {
    test(`loading ${pathname} does not redirect`, async () => {
      const { navigations } = await runUserscript({ script: SCRIPT, url: `https://www.instagram.com${pathname}` });
      assert.deepEqual(navigations, []);
    });
  }

  test('in-app navigation with history.pushState to /reels/ redirects', async () => {
    const { window, navigations } = await load();
    window.history.pushState({}, '', '/reels/C1234567/');
    assert.deepEqual(navigations, ['/']);
  });

  test('in-app navigation with history.replaceState to /explore/ redirects', async () => {
    const { window, navigations } = await load();
    window.history.replaceState({}, '', '/explore/');
    assert.deepEqual(navigations, ['/']);
  });

  test('Back/Forward (popstate) onto /explore/ redirects', async () => {
    const { window, navigations } = await load();
    // Change the URL without going through the script's pushState hook.
    window.History.prototype.pushState.call(window.history, {}, '', '/explore/');
    window.dispatchEvent(new window.PopStateEvent('popstate'));
    assert.deepEqual(navigations, ['/']);
  });

  test('falls back to the DOM observer when the history hook cannot see the change', async () => {
    const { window, document, navigations, flush } = await load();
    window.History.prototype.pushState.call(window.history, {}, '', '/reels/');
    document.body.appendChild(document.createElement('div'));
    await flush();
    assert.deepEqual(navigations, ['/']);
  });

  test('normal in-app navigation does not redirect', async () => {
    const { window, navigations } = await load();
    window.history.pushState({}, '', '/p/AAAA1111/');
    window.history.pushState({}, '', '/direct/inbox/');
    assert.deepEqual(navigations, []);
  });

  test('redirect toggles can be turned off', async () => {
    const { window, navigations } = await load({ config: { redirectReels: false, redirectExplore: false } });
    window.history.pushState({}, '', '/reels/');
    window.history.pushState({}, '', '/explore/');
    assert.deepEqual(navigations, []);
  });
});

// Runs against every fixture in test/fixtures/instagram/, including real
// snapshots you add later.
describe('instagram: every fixture', async () => {
  for (const file of await fixturePaths('instagram')) {
    test(path.basename(file), async () => {
      const { document, isHidden, errors } = await runUserscript({ script: SCRIPT, url: HOME_URL, fixture: file });
      assert.deepEqual(errors, [], 'no script errors');
      const targets = document.querySelectorAll(
        'a[href^="/reels/"], a[href*="/reel/"], a[href="/explore/"], [aria-label="Suggested for you"]',
      );
      for (const el of targets) {
        assert.equal(isHidden(el), true, `not hidden: ${el.outerHTML.slice(0, 120)}`);
      }
      for (const el of document.querySelectorAll('body, main, [role="main"], nav')) {
        assert.equal(el.hasAttribute(MARK), false, `whole-page container hidden: <${el.tagName.toLowerCase()}>`);
      }
    });
  }
});

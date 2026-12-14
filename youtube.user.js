// ==UserScript==
// @name         Feed Filter: YouTube
// @namespace    https://zgordon29.github.io/feed-filter/
// @version      1.0.0
// @description  Hides the Shorts tab and Shorts shelves on m.youtube.com, and opens /shorts/ID links as normal videos.
// @author       zgordon29
// @match        *://m.youtube.com/*
// @run-at       document-start
// @inject-into  auto
// @updateURL    https://zgordon29.github.io/feed-filter/youtube.user.js
// @downloadURL  https://zgordon29.github.io/feed-filter/youtube.user.js
// ==/UserScript==

(function () {
  'use strict';

  const CONFIG = {
    hideShortsTab: true, // the Shorts tab in the bottom bar
    hideShortsShelves: true, // Shorts shelves and single Shorts in feeds, search and channels
    redirectShorts: true, // /shorts/ID opens as /watch?v=ID
    DEBUG: false, // outline matches in red instead of hiding them, and log each one
  };

  if (window.__feedFilterYouTube) return;
  window.__feedFilterYouTube = true;

  const MARK = 'data-feed-filter';
  const TEST = window.__FEED_FILTER_TEST__ || null;

  // Every selector is an href pattern or an aria-label, never a class name.
  const TARGETS = {
    tab: 'a[href="/shorts"], a[href="/shorts/"], [role="tab"][aria-label="Shorts"], a[aria-label="Shorts"]',
    shelf: 'a[href^="/shorts/"]:not([href="/shorts/"])',
  };
  const ENABLED = { tab: CONFIG.hideShortsTab, shelf: CONFIG.hideShortsShelves };
  // When climbing from a link to the block that holds it, never go past these.
  const STOP = 'html, body, main, [role="main"], [role="tablist"], [role="navigation"], nav';
  const NOT_SHORTS_LINK = 'a[href]:not([href^="/shorts/"])';

  const log = (...args) => CONFIG.DEBUG && console.log('[feed-filter]', ...args);
  const navigate = TEST && typeof TEST.navigate === 'function' ? TEST.navigate : (to) => location.replace(to);

  // ---- CSS, in place before the page draws anything ----------------------

  function buildCss() {
    const look = CONFIG.DEBUG
      ? 'outline: 3px solid #ff2d55 !important; outline-offset: -3px !important;'
      : 'display: none !important;';
    const selectors = [`[${MARK}]`];
    if (ENABLED.tab) selectors.push(TARGETS.tab, '[role="tab"]:has(a[href="/shorts"])', '[role="tab"]:has([aria-label="Shorts"])');
    if (ENABLED.shelf) selectors.push(TARGETS.shelf);
    // One rule per selector, so a browser that rejects one (no :has) keeps the rest.
    return selectors.map((s) => `${s} { ${look} }`).join('\n');
  }

  const style = document.createElement('style');
  style.setAttribute('data-feed-filter-style', 'youtube');
  style.textContent = buildCss();

  function ensureStyle() {
    const parent = document.head || document.documentElement;
    if (!style.isConnected && parent) parent.appendChild(style);
  }

  // ---- Finding and marking elements --------------------------------------

  function mark(el, reason) {
    if (!el || el.hasAttribute(MARK)) return;
    el.setAttribute(MARK, reason);
    log('hid', reason, el);
  }

  // Climb from a Shorts link while the parent holds nothing but Shorts links.
  // That lands on the whole shelf (heading included), or on a single Short
  // when it sits among normal videos.
  function shelfFor(link) {
    let el = link;
    for (;;) {
      const parent = el.parentElement;
      if (!parent || parent.matches(STOP) || parent.querySelector(NOT_SHORTS_LINK)) return el;
      el = parent;
    }
  }

  function targetFor(el, reason) {
    if (reason === 'shelf') return shelfFor(el);
    return el.closest('[role="tab"]') || el;
  }

  function each(root, selector, fn) {
    if (root.matches && root.matches(selector)) fn(root);
    if (root.querySelectorAll) root.querySelectorAll(selector).forEach(fn);
  }

  function scan(root) {
    for (const reason of Object.keys(TARGETS)) {
      if (ENABLED[reason]) each(root, TARGETS[reason], (el) => mark(targetFor(el, reason), reason));
    }
  }

  // YouTube reuses elements. If a hidden block no longer holds what got it
  // hidden, show it again.
  function recheck(node) {
    const marked = node.closest && node.closest(`[${MARK}]`);
    if (!marked) return;
    const reason = marked.getAttribute(MARK);
    const sel = TARGETS[reason];
    const still = Boolean(sel) && (marked.matches(sel) || Boolean(marked.querySelector(sel)));
    // A shelf that gained a normal video link is no longer a Shorts-only block.
    const mixed = reason === 'shelf' && Boolean(marked.querySelector(NOT_SHORTS_LINK));
    if (!still || mixed) {
      marked.removeAttribute(MARK);
      log('unhid', reason, marked);
    }
  }

  // ---- /shorts/ID -> /watch?v=ID, including in-app (SPA) navigation ------

  function watchUrlFor(pathname, search) {
    const m = /^\/shorts\/([\w-]+)\/?$/.exec(pathname);
    if (!m) return null;
    const out = new URLSearchParams({ v: m[1] });
    const t = new URLSearchParams(search).get('t');
    if (t) out.set('t', t);
    return `/watch?${out}`;
  }

  let lastRedirectFrom = null;
  function checkRoute() {
    if (!CONFIG.redirectShorts) return;
    const to = watchUrlFor(location.pathname, location.search);
    if (!to || lastRedirectFrom === location.href) return;
    lastRedirectFrom = location.href;
    log('redirect', location.pathname, '->', to);
    navigate(to);
  }

  // Works when the script runs in the page's own context. When Safari keeps
  // it isolated instead, the MutationObserver below catches the route change
  // as soon as YouTube redraws the page.
  function hookHistory() {
    for (const name of ['pushState', 'replaceState']) {
      const original = history[name];
      if (typeof original !== 'function') continue;
      history[name] = function () {
        const result = original.apply(this, arguments);
        checkRoute();
        return result;
      };
    }
    window.addEventListener('popstate', checkRoute);
  }

  // ---- Start --------------------------------------------------------------

  ensureStyle();
  checkRoute();
  hookHistory();
  scan(document);

  new MutationObserver((mutations) => {
    ensureStyle();
    checkRoute();
    for (const m of mutations) {
      const target = m.target.nodeType === 1 ? m.target : m.target.parentElement;
      if (target) recheck(target);
      if (m.type === 'attributes') {
        if (target) scan(target);
        continue;
      }
      for (const node of m.addedNodes) {
        const el = node.nodeType === 1 ? node : node.parentElement;
        if (el) scan(el);
      }
    }
  }).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['href', 'aria-label'] });
})();

// ==UserScript==
// @name         Feed Filter: Instagram
// @namespace    https://zgordon29.github.io/feed-filter/
// @version      1.0.0
// @description  Hides Reels, Explore and suggested posts on instagram.com, and sends /reels/ and /explore/ back to the home feed.
// @author       zgordon29
// @match        *://www.instagram.com/*
// @match        *://instagram.com/*
// @run-at       document-start
// @inject-into  auto
// @updateURL    https://zgordon29.github.io/feed-filter/instagram.user.js
// @downloadURL  https://zgordon29.github.io/feed-filter/instagram.user.js
// ==/UserScript==

(function () {
  'use strict';

  const CONFIG = {
    hideReels: true, // Reels tab, Reels in the feed, and Reels on profiles
    hideExplore: true, // Explore links (on iPhone this is also the Search tab: see README)
    hideSuggested: true, // "Suggested for you" posts, matched by aria-label
    suggestedTextFallback: false, // also match suggested posts by visible text (not href/aria-label, so off by default)
    redirectReels: true, // /reels/... goes to the home feed
    redirectExplore: true, // /explore/... goes to the home feed, except /explore/search/
    DEBUG: false, // outline matches in red instead of hiding them, and log each one
  };

  if (window.__feedFilterInstagram) return;
  window.__feedFilterInstagram = true;

  const MARK = 'data-feed-filter';
  const HOME = '/';
  const TEST = window.__FEED_FILTER_TEST__ || null;

  // Every selector is an href pattern or an aria-label. Instagram's class
  // names are generated and change every few days, so none are used.
  const TARGETS = {
    reels: 'a[href="/reels"], a[href^="/reels/"], a[href$="/reels/"], a[href*="/reel/"]',
    explore: 'a[href="/explore"], a[href="/explore/"]',
    suggested: '[aria-label="Suggested for you"], [aria-label="Suggested posts"], [aria-label="Suggested Posts"]',
  };
  const ENABLED = { reels: CONFIG.hideReels, explore: CONFIG.hideExplore, suggested: CONFIG.hideSuggested };
  const SUGGESTED_TEXT = /^suggested (for you|posts)$/i;
  // When climbing from a link to the block that holds it, never go past these.
  const STOP = 'html, body, main, [role="main"], nav, [role="navigation"], [role="tablist"], [role="list"], [role="feed"]';

  const log = (...args) => CONFIG.DEBUG && console.log('[feed-filter]', ...args);
  const navigate = TEST && typeof TEST.navigate === 'function' ? TEST.navigate : (to) => location.replace(to);

  // ---- CSS, in place before the page draws anything ----------------------

  function buildCss() {
    const look = CONFIG.DEBUG
      ? 'outline: 3px solid #ff2d55 !important; outline-offset: -3px !important;'
      : 'display: none !important;';
    const selectors = [`[${MARK}]`];
    if (ENABLED.reels) selectors.push(TARGETS.reels, 'article:has(a[href*="/reel/"])');
    if (ENABLED.explore) selectors.push(TARGETS.explore);
    if (ENABLED.suggested) selectors.push(TARGETS.suggested, 'article:has([aria-label="Suggested for you"])');
    // One rule per selector, so a browser that rejects one (no :has) keeps the rest.
    return selectors.map((s) => `${s} { ${look} }`).join('\n');
  }

  const style = document.createElement('style');
  style.setAttribute('data-feed-filter-style', 'instagram');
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

  // The largest block around a link that holds no other link: the nav item
  // around a tab, or the thumbnail around a grid link.
  function ownBlock(link) {
    let el = link;
    for (;;) {
      const parent = el.parentElement;
      if (!parent || parent.matches(STOP) || parent.querySelectorAll('a[href]').length > 1) return el;
      el = parent;
    }
  }

  function targetFor(el, reason) {
    if (reason === 'explore') return ownBlock(el);
    return el.closest('article') || (el.matches('a[href]') ? ownBlock(el) : el);
  }

  function each(root, selector, fn) {
    if (root.matches && root.matches(selector)) fn(root);
    if (root.querySelectorAll) root.querySelectorAll(selector).forEach(fn);
  }

  function hasSuggestedText(article) {
    for (const el of article.querySelectorAll('span, div, h2, h3, h4')) {
      if (el.children.length === 0 && SUGGESTED_TEXT.test(el.textContent.trim())) return true;
    }
    return false;
  }

  function scan(root) {
    for (const reason of Object.keys(TARGETS)) {
      if (ENABLED[reason]) each(root, TARGETS[reason], (el) => mark(targetFor(el, reason), reason));
    }
    if (ENABLED.suggested && CONFIG.suggestedTextFallback) {
      const articles = new Set();
      const around = root.closest && root.closest('article');
      if (around) articles.add(around);
      each(root, 'article', (a) => articles.add(a));
      articles.forEach((a) => hasSuggestedText(a) && mark(a, 'suggested-text'));
    }
  }

  // Instagram reuses elements as you scroll. If a hidden block no longer
  // holds what got it hidden, show it again.
  function recheck(node) {
    const marked = node.closest && node.closest(`[${MARK}]`);
    if (!marked) return;
    const reason = marked.getAttribute(MARK);
    const still =
      reason === 'suggested-text'
        ? hasSuggestedText(marked)
        : Boolean(TARGETS[reason]) && (marked.matches(TARGETS[reason]) || Boolean(marked.querySelector(TARGETS[reason])));
    if (!still) {
      marked.removeAttribute(MARK);
      log('unhid', reason, marked);
    }
  }

  // ---- Redirects, including in-app (SPA) navigation ----------------------

  function redirectFor(pathname) {
    if (CONFIG.redirectReels && /^\/reels(\/|$)/.test(pathname)) return HOME;
    if (CONFIG.redirectExplore && /^\/explore(\/|$)/.test(pathname) && !/^\/explore\/search(\/|$)/.test(pathname)) {
      return HOME;
    }
    return null;
  }

  let lastRedirectFrom = null;
  function checkRoute() {
    const to = redirectFor(location.pathname);
    if (!to || lastRedirectFrom === location.href) return;
    lastRedirectFrom = location.href;
    log('redirect', location.pathname, '->', to);
    navigate(to);
  }

  // Works when the script runs in the page's own context. When Safari keeps
  // it isolated instead, the MutationObserver below catches the route change
  // as soon as Instagram redraws the page.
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

// Runs a userscript in jsdom the way Safari's Userscripts app does with
// @run-at document-start: the script runs against a page that has no content
// yet, and the page's content (a fixture) arrives afterwards, so the script's
// MutationObserver has to catch it.
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM, VirtualConsole } from 'jsdom';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const FIXTURES = path.join(ROOT, 'test', 'fixtures');
export const MARK = 'data-feed-filter';

// Turns `key: true` into `key: false` (or back) inside the script's CONFIG.
function applyConfig(source, config) {
  for (const [key, value] of Object.entries(config)) {
    const re = new RegExp(`(\\b${key}\\s*:\\s*)(true|false)`);
    if (!re.test(source)) throw new Error(`CONFIG has no boolean "${key}"`);
    source = source.replace(re, `$1${value}`);
  }
  return source;
}

// A fixture may be a full saved page or just the body's contents.
function bodyOf(html) {
  return /<body[\s>]/i.test(html) ? new JSDOM(html).window.document.body.innerHTML : html;
}

export const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

export async function fixturePaths(site) {
  const dir = path.join(FIXTURES, site);
  return (await readdir(dir)).filter((f) => f.endsWith('.html')).map((f) => path.join(dir, f));
}

/**
 * @param {object} opts
 * @param {string} opts.script   file name at the repo root, e.g. 'instagram.user.js'
 * @param {string} opts.url      page URL the script starts on
 * @param {string} [opts.fixture] path to an HTML fixture added after the script starts
 * @param {object} [opts.config] CONFIG overrides, e.g. { DEBUG: true }
 */
export async function runUserscript({ script, url, fixture, config = {} }) {
  const source = applyConfig(await readFile(path.join(ROOT, script), 'utf8'), config);
  const navigations = [];
  const logs = [];
  const errors = [];

  const virtualConsole = new VirtualConsole();
  virtualConsole.on('log', (...args) => logs.push(args.map(String).join(' ')));
  virtualConsole.on('error', (...args) => errors.push(args.map(String).join(' ')));
  virtualConsole.on('jsdomError', (err) => errors.push(err.message));

  const dom = new JSDOM('<!DOCTYPE html><html><head></head><body></body></html>', {
    url,
    runScripts: 'outside-only',
    pretendToBeVisual: true,
    virtualConsole,
    beforeParse(window) {
      // The scripts send redirects through this hook when it exists, because
      // jsdom cannot follow a real page load. Safari never sets it.
      window.__FEED_FILTER_TEST__ = { navigate: (to) => navigations.push(to) };
    },
  });
  const { window } = dom;
  const { document } = window;

  window.eval(source);

  // State right after document-start, before any page content exists.
  const atStart = {
    bodyWasEmpty: document.body.childNodes.length === 0,
    style: document.querySelector('style[data-feed-filter-style]')?.textContent ?? null,
    navigations: [...navigations],
  };

  if (fixture) {
    document.body.innerHTML = bodyOf(await readFile(fixture, 'utf8'));
    await flush();
  }

  const byTest = (id) => document.querySelector(`[data-test="${id}"]`);
  const isHidden = (el) => Boolean(el && el.closest(`[${MARK}]`));

  return { window, document, navigations, logs, errors, atStart, byTest, isHidden, flush };
}

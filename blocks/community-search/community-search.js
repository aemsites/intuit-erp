/**
 * community-search — "Ask the community" search box that links out to the
 * QuickBooks Learn & Support search (which includes community posts), plus an
 * "Ask the Community" button that opens the new-topic form.
 *
 * It is a plain GET form: no API calls, no tokens. Submitting navigates to
 *   <Search URL>?q=<query>
 * The community's own Algolia key is short-lived, so live typeahead is out of
 * scope for this block.
 *
 * Authored structure (canonical div form; every row optional, label in col 1):
 *   Search URL  | https://quickbooks.intuit.com/learn-support/en-us/help-search/
 *   Placeholder | Search the community
 *   Button      | link — text becomes the label, href the destination
 *
 * CSS: blocks/community-search/community-search.css
 */

import { trackAs } from '../../scripts/tracking.js';

export const DEFAULT_SEARCH_URL = 'https://quickbooks.intuit.com/learn-support/en-us/help-search/';
export const DEFAULT_ASK_URL = 'https://quickbooks.intuit.com/community/topic/new';
const DEFAULT_PLACEHOLDER = 'Search the community';
const DEFAULT_ASK_LABEL = 'Ask the Community';

const SEARCH_ICON = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false"><circle cx="11" cy="11" r="7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M16 16L20 20" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';

/**
 * Accept only http(s) or root-relative URLs; anything else falls back.
 * @param {string} value authored URL
 * @param {string} fallback URL used when value is empty or unsafe
 * @returns {string}
 */
export function safeUrl(value, fallback) {
  const v = (value || '').trim();
  if (/^https?:\/\//i.test(v) || /^\/(?!\/)/.test(v)) return v;
  return fallback;
}

/**
 * Build the destination for a query.
 * @param {string} base search page URL
 * @param {string} query user text
 * @returns {string}
 */
export function buildSearchHref(base, query) {
  const url = new URL(base, window.location.origin);
  url.searchParams.set('q', query.trim());
  return url.href;
}

function readConfig(block) {
  const cfg = {};
  [...block.children].forEach((row) => {
    const [label, value] = row.children;
    const key = label?.textContent.trim().toLowerCase();
    if (key && value) cfg[key] = value;
  });
  return cfg;
}

export default function decorate(block) {
  const cfg = readConfig(block);
  const searchUrl = safeUrl(
    cfg['search url']?.querySelector('a')?.href || cfg['search url']?.textContent,
    DEFAULT_SEARCH_URL,
  );
  const placeholder = cfg.placeholder?.textContent.trim() || DEFAULT_PLACEHOLDER;
  const askLink = cfg.button?.querySelector('a');
  const askUrl = safeUrl(askLink?.href, DEFAULT_ASK_URL);
  const askLabel = askLink?.textContent.trim()
    || cfg.button?.textContent.trim()
    || DEFAULT_ASK_LABEL;

  block.textContent = '';

  const form = document.createElement('form');
  form.className = 'community-search-form';
  form.setAttribute('role', 'search');
  form.method = 'get';
  form.action = searchUrl;

  const icon = document.createElement('span');
  icon.className = 'community-search-icon';
  icon.innerHTML = SEARCH_ICON;

  const input = document.createElement('input');
  input.type = 'search';
  input.name = 'q';
  input.required = true;
  input.autocomplete = 'off';
  input.placeholder = placeholder;
  input.setAttribute('aria-label', placeholder);

  const submit = document.createElement('button');
  submit.type = 'submit';
  submit.className = 'community-search-submit';
  submit.textContent = 'Search';

  form.append(icon, input, submit);

  // Never navigate on blank or whitespace-only input.
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!input.value.trim()) {
      input.focus();
      return;
    }
    window.location.assign(buildSearchHref(searchUrl, input.value));
  });

  const or = document.createElement('span');
  or.className = 'community-search-or';
  or.textContent = 'or';

  const ask = document.createElement('a');
  ask.className = 'button primary community-search-ask';
  ask.href = askUrl;
  ask.textContent = askLabel;

  block.append(form, or, ask);
  trackAs('community_search', block, { key: 'community_search' });
}

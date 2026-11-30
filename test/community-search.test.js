import { describe, it, expect } from 'vitest';
import decorate, {
  safeUrl, buildSearchHref, DEFAULT_SEARCH_URL, DEFAULT_ASK_URL,
} from '../blocks/community-search/community-search.js';

const row = (label, html) => `<div><div>${label}</div><div>${html}</div></div>`;

function makeBlock(rows = '') {
  document.body.innerHTML = `<main><div class="community-search">${rows}</div></main>`;
  const block = document.querySelector('.community-search');
  decorate(block);
  return block;
}

describe('safeUrl', () => {
  it('keeps http(s) and root-relative URLs', () => {
    expect(safeUrl('https://a.com/x', 'f')).toBe('https://a.com/x');
    expect(safeUrl('/community/topic/new', 'f')).toBe('/community/topic/new');
  });

  it('falls back for empty, javascript:, data: and protocol-relative values', () => {
    expect(safeUrl('', 'f')).toBe('f');
    expect(safeUrl('javascript:alert(1)', 'f')).toBe('f'); // eslint-disable-line no-script-url
    expect(safeUrl('data:text/html,hi', 'f')).toBe('f');
    expect(safeUrl('//evil.com', 'f')).toBe('f');
  });
});

describe('buildSearchHref', () => {
  it('sets a trimmed, encoded q param and keeps the path', () => {
    const href = buildSearchHref(DEFAULT_SEARCH_URL, '  payroll & taxes ');
    const url = new URL(href);
    expect(url.pathname).toBe('/learn-support/en-us/help-search/');
    expect(url.searchParams.get('q')).toBe('payroll & taxes');
  });
});

describe('community-search block', () => {
  it('renders a GET search form and the Ask button with defaults', () => {
    const block = makeBlock();
    const form = block.querySelector('form');
    expect(form.getAttribute('role')).toBe('search');
    expect(form.method).toBe('get');
    expect(form.action).toBe(DEFAULT_SEARCH_URL);
    const input = form.querySelector('input[name="q"]');
    expect(input.required).toBe(true);
    expect(input.getAttribute('aria-label')).toBe('Search the community');
    const ask = block.querySelector('a.community-search-ask');
    expect(ask.getAttribute('href')).toBe(DEFAULT_ASK_URL);
    expect(ask.textContent).toBe('Ask the Community');
  });

  it('uses authored placeholder, search URL and button', () => {
    const block = makeBlock(
      row('Search URL', '<a href="https://example.com/search/">x</a>')
      + row('Placeholder', 'Find an answer')
      + row('Button', '<a href="https://example.com/ask">Post a question</a>'),
    );
    expect(block.querySelector('form').action).toBe('https://example.com/search/');
    expect(block.querySelector('input').placeholder).toBe('Find an answer');
    const ask = block.querySelector('a.community-search-ask');
    expect(ask.getAttribute('href')).toBe('https://example.com/ask');
    expect(ask.textContent).toBe('Post a question');
  });

  it('ignores an unsafe authored button URL', () => {
    const block = makeBlock(row('Button', '<a href="javascript:alert(1)">Bad</a>')); // eslint-disable-line no-script-url
    expect(block.querySelector('a.community-search-ask').getAttribute('href')).toBe(DEFAULT_ASK_URL);
  });

  it('does not submit on blank input', () => {
    const block = makeBlock();
    const input = block.querySelector('input');
    input.value = '   ';
    const evt = new Event('submit', { cancelable: true, bubbles: true });
    block.querySelector('form').dispatchEvent(evt);
    expect(evt.defaultPrevented).toBe(true);
  });
});

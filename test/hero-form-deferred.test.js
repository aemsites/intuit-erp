import {
  describe, it, expect, afterEach, vi,
} from 'vitest';

// hero.js -> fragment.js -> scripts.js self-invokes loadPage() at import time; stub it.
vi.mock('../scripts/scripts.js', () => ({ decorateMain: vi.fn(), decorateExternalLinks: vi.fn() }));

const { default: decorate } = await import('../blocks/hero/hero.js');

function makeFormHero() {
  const section = document.createElement('div');
  section.className = 'section hero-container';
  const block = document.createElement('div');
  block.className = 'hero form block';
  block.innerHTML = `
    <div><div>/fragments/request-a-detailed-demo</div></div>
    <div><div><h1>Headline</h1><p>Copy</p></div></div>
  `;
  section.append(block);
  document.body.append(section);
  return block;
}

describe('hero (form) — form is filled in after decorate resolves', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  it('resolves decorate before the form fragment has loaded, then fills the skeleton', async () => {
    let resolveFetch;
    const fetchMock = vi.fn(() => new Promise((resolve) => { resolveFetch = resolve; }));
    vi.stubGlobal('fetch', fetchMock);

    const block = makeFormHero();
    await decorate(block); // would hang here if decorate still awaited the fragment

    const card = block.querySelector('.hero-form');
    expect(card, 'form card is rendered immediately').not.toBeNull();
    expect(card.classList.contains('is-loading'), 'as a skeleton that reserves height').toBe(true);
    expect(block.querySelector('.hero-copy h1').textContent).toBe('Headline');

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(fetchMock.mock.calls[0][0]).toBe('/fragments/request-a-detailed-demo.plain.html');
    resolveFetch({ ok: true, text: () => Promise.resolve('<div><h2>Request a demo</h2></div>') });

    await vi.waitFor(() => expect(card.classList.contains('is-loading')).toBe(false));
    expect(card.textContent).toContain('Request a demo');
    expect(card.querySelector('.hero-form-loading')).toBeNull();
  });

  it('keeps the reserved height until the Marketo fields are embedded', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({
      ok: true,
      text: () => Promise.resolve('<div><h3>Request a demo</h3><form id="mktoForm_1448"></form></div>'),
    })));

    const block = makeFormHero();
    await decorate(block);
    const card = block.querySelector('.hero-form');

    await vi.waitFor(() => expect(card.querySelector('form')).not.toBeNull());
    await new Promise((resolve) => { setTimeout(resolve, 50); });
    expect(card.classList.contains('is-loading'), 'still reserved: no fields yet').toBe(true);

    // form.js embeds Marketo later (e.g. when the block scrolls into view)
    card.querySelector('form').append(document.createElement('input'));
    await vi.waitFor(() => expect(card.classList.contains('is-loading')).toBe(false));
  });

  it('shows the error message and drops the skeleton when the fragment fails to load', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({ ok: false })));

    const block = makeFormHero();
    await decorate(block);
    const card = block.querySelector('.hero-form');

    await vi.waitFor(() => expect(card.classList.contains('is-loading')).toBe(false));
    expect(card.textContent).toContain('Sorry, something went wrong');
  });
});

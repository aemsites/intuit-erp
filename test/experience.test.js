import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';

// Mock the fragment loader so applyLayer's applyFragment never pulls in scripts.js.
vi.mock('../blocks/fragment/fragment.js', () => ({
  loadFragment: vi.fn(),
}));

// eslint-disable-next-line import/first
import {
  fragmentPath, casToPath, buildContext, resolveIvid,
  collectRequest, collectExperiments, collectSlots, sameTargetAsExp, hasEagerWork,
  experimentDecision, pznDecision, pznRecord, ixpRecord,
  ensureAppVars, flushAppVars, recordPzn, recordPznPage, recordIxp, resetAnalytics,
  stampPzn, stampExperiment,
  fetchExperience, applyPage, applyLayer,
  mergeExperience, collectSwapRequest, resolveSwappedSlots,
  applyPageExperience, applyEagerLayers, applyLazyLayers, applyLazyExperience,
  prepareExperienceTracking, buildPerfPayload, summarizeLayoutShifts,
  whenFullStoryReady, notifyFullStory,
} from '../scripts/experience.js';
// eslint-disable-next-line import/first
import { loadFragment } from '../blocks/fragment/fragment.js';

function main(html) {
  const m = document.createElement('main');
  m.innerHTML = html;
  return m;
}

function setMeta(name, content) {
  const m = document.createElement('meta');
  m.setAttribute('name', name);
  m.setAttribute('content', content);
  document.head.appendChild(m);
}

// A consolidated-response builder: experiments keyed by id, personalisation by name.
function expResp(id, {
  contentId = '/fragments/exp/a',
  treatmentId = 'T1', experimentId = id, experimentIdVersion = '2',
} = {}) {
  return {
    experiments: {
      [id]: {
        payload: JSON.stringify({ contentId }),
        trackingAttributes: { treatmentId, experimentId, experimentIdVersion },
      },
    },
  };
}
function pznResp(name, { contentId = '/fragments/pzn/a', offerId = 'offer-1' } = {}) {
  return {
    personalisation: {
      [name]: {
        payload: { template: 'content', contentId },
        trackingAttributes: { offerId },
      },
    },
  };
}

beforeEach(() => {
  document.head.innerHTML = '';
  document.body.innerHTML = '';
  resetAnalytics();
  delete window.appVars;
  window.localStorage.clear();
  // Run the idle-deferred analytics flush synchronously for deterministic asserts.
  window.requestIdleCallback = (cb) => { cb(); return 0; };
  // restoreMocks wipes the factory's implementation before each test; re-arm a
  // fragment loader that returns decorated content.
  loadFragment.mockImplementation(async (path) => {
    const m = document.createElement('main');
    m.innerHTML = `<div data-frag="${path}">FRAG</div>`;
    return m;
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  delete window.requestIdleCallback;
  delete window.coreServiceAdapter;
  resetAnalytics();
  delete window.appVars;
  window.localStorage.clear();
  document.cookie = 'ivid=; expires=Thu, 01 Jan 1970 00:00:00 GMT';
});

describe('fragmentPath / casToPath', () => {
  it('makes a bare ref root-absolute and leaves an absolute one alone', () => {
    expect(fragmentPath('fragments/pzn/a')).toBe('/fragments/pzn/a');
    expect(fragmentPath('/fragments/pzn/a')).toBe('/fragments/pzn/a');
  });
  it('reduces an absolute URL to its pathname (no cross-origin .plain.html)', () => {
    expect(fragmentPath('https://main--x--y.aem.live/fragments/exp/a')).toBe('/fragments/exp/a');
  });
  it('returns null for an empty ref or non-string', () => {
    expect(fragmentPath('')).toBeNull();
    expect(fragmentPath(null)).toBeNull();
    expect(fragmentPath({})).toBeNull();
  });
  // Security: the ref is untrusted response data. We keep ONLY the pathname, fetched
  // from our own origin — the ref's host can never redirect the fetch off-origin.
  it('discards the host of a protocol-relative or cross-origin ref (same-origin path only)', () => {
    expect(fragmentPath('//evil.com/fragments/x')).toBe('/fragments/x');
    expect(fragmentPath('https://evil.com/fragments/x?token=1#h')).toBe('/fragments/x');
  });
  it('rejects non-http(s) schemes and a bare-root ref', () => {
    expect(fragmentPath('javascript:alert(1)')).toBeNull();
    expect(fragmentPath('data:text/html,<script>x</script>')).toBeNull();
    expect(fragmentPath('/')).toBeNull();
  });
  it('percent-encodes unsafe characters in the path', () => {
    expect(fragmentPath('/frag ment/a')).toBe('/frag%20ment/a');
  });
  it('casToPath normalizes a bare casId to a path (single resolution seam)', () => {
    expect(casToPath('c7EfF7rYM')).toBe('/c7EfF7rYM');
    expect(casToPath('/fragments/pzn/a')).toBe('/fragments/pzn/a');
  });
});

describe('buildContext', () => {
  it('carries front-end signals and NOT zoominfo firmographics', () => {
    const ctx = buildContext('/pricing');
    expect(ctx).toMatchObject({
      permalink: '/pricing', deviceType: expect.any(String), newVisitor: true,
    });
    expect(ctx.locale).toBeTruthy();
    expect(Object.keys(ctx).some((k) => k.startsWith('zi_c_'))).toBe(false);
    expect(ctx).not.toHaveProperty('zoominfo');
  });
  it('sends the full URL as permalink and the pathname as casId, plus ivid from the cookie', () => {
    document.cookie = 'ivid=cookie-ivid';
    const ctx = buildContext('https://erp.intuit.com/products/enterprise-suite');
    expect(ctx.permalink).toBe('https://erp.intuit.com/products/enterprise-suite');
    expect(ctx.casId).toBe('/products/enterprise-suite');
    expect(ctx.ivid).toBe('cookie-ivid');
  });
  it('sends locale with underscore (en_US), not BCP 47 hyphen (en-US)', () => {
    const orig = window.location.href;
    window.history.replaceState({}, '', `${orig.split('?')[0]}?locale=en-US`);
    const ctx = buildContext('/pricing');
    expect(ctx.locale).toBe('en_US');
    window.history.replaceState({}, '', orig);
  });
  it('includes of1Intent when a behavior profile exists', () => {
    const domain = window.location.hostname.replace(/^www\./, '');
    window.localStorage.setItem('of1_behavior_profiles', JSON.stringify({
      [domain]: {
        domain,
        interests: [{ topic: 'payroll' }],
        intentProfile: { topIntent: 'researching' },
        pageVisits: [{ path: '/a' }],
        entryContext: { source: 'organic-search' },
      },
    }));
    const ctx = buildContext();
    expect(ctx.of1Intent).toMatchObject({ topIntent: 'researching', journeyStage: 'consideration' });
  });
  it('omits of1Intent when there is no profile', () => {
    expect(buildContext()).not.toHaveProperty('of1Intent');
  });
  it('passes all URL query params as context.queryParams for the pzn layer', () => {
    const orig = window.location.href;
    try {
      window.history.replaceState({}, '', `${orig.split('?')[0]}?cid=UBERMOBILITYAPPFATEJOURNEYTV&utm_source=email`);
      expect(buildContext('/sandbox/hp').queryParams)
        .toBe('cid=UBERMOBILITYAPPFATEJOURNEYTV&utm_source=email');
    } finally {
      window.history.replaceState({}, '', orig);
    }
  });
  it('omits queryParams when the URL has no search string', () => {
    const orig = window.location.href;
    try {
      window.history.replaceState({}, '', orig.split('?')[0]);
      expect(buildContext('/sandbox/hp')).not.toHaveProperty('queryParams');
    } finally {
      window.history.replaceState({}, '', orig);
    }
  });
  it('strips preview query params from the default permalink and queryParams', () => {
    const orig = window.location.href;
    try {
      window.history.replaceState({}, '', `${orig.split('?')[0]}?preview=true&previewContext=%7B%7D&locale=en-US&cid=ABC`);
      const ctx = buildContext();
      expect(ctx.permalink).not.toContain('preview=true');
      expect(ctx.permalink).not.toContain('previewContext');
      expect(ctx.permalink).toContain('locale=en-US');
      expect(ctx.queryParams).toBe('locale=en-US&cid=ABC');
      expect(ctx.queryParams).not.toContain('preview');
    } finally {
      window.history.replaceState({}, '', orig);
    }
  });
});

describe('preview + queryParams', () => {
  // ?preview=true still drives the preview seam; preview keys stay off body queryParams.
  it('keeps the preview orchestrator flow when the page URL has preview + other params', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 200 }));
    const orig = window.location.href;
    try {
      window.history.replaceState({}, '', `${orig.split('?')[0]}?preview=true&cid=UBERMOBILITYAPPFATEJOURNEYTV&utm_source=email`);
      const ctx = buildContext('/sandbox/hp');
      expect(ctx.queryParams).toBe('cid=UBERMOBILITYAPPFATEJOURNEYTV&utm_source=email');
      await fetchExperience({ experimentIds: ['1'], accessPointNames: [] }, ctx);
      const url = new URL(globalThis.fetch.mock.calls[0][0], 'http://localhost');
      expect(url.searchParams.get('preview')).toBe('true');
      const body = JSON.parse(globalThis.fetch.mock.calls[0][1].body);
      expect(body.mockAttributesEnabled).toBe(true);
      expect(body.context.queryParams).toBe('cid=UBERMOBILITYAPPFATEJOURNEYTV&utm_source=email');
    } finally {
      window.history.replaceState({}, '', orig);
    }
  });
});

describe('resolveIvid', () => {
  it('reads the ivid cookie, else undefined; ignores any ?ivid= param', () => {
    expect(resolveIvid()).toBeUndefined();
    window.history.replaceState({}, '', '?ivid=url-xyz');
    expect(resolveIvid()).toBeUndefined(); // URL param no longer honored
    document.cookie = 'ivid=cookie-abc';
    expect(resolveIvid()).toBe('cookie-abc'); // cookie is the only source
    window.history.replaceState({}, '', window.location.pathname);
  });
});

describe('collectRequest', () => {
  it('gathers page + section ids/names, de-duped, with IXP-over-PZN precedence', () => {
    setMeta('experiment-id', '111');
    setMeta('personalization-id', 'PagePzn');
    document.body.appendChild(main(
      '<div data-exp="222"></div>'
      + '<div data-pzn="alpha"></div>'
      + '<div data-pzn="alpha"></div>' // dup
      + '<div data-pzn="beta" data-exp="333"></div>', // same target ⇒ IXP wins, pzn dropped
    ));
    const req = collectRequest(document);
    expect(req.experimentIds.sort()).toEqual(['111', '222', '333']);
    expect(req.accessPointNames.sort()).toEqual(['PagePzn', 'alpha']);
  });
  it('drops a non-numeric page experiment-id and ignores experiment-label (labels unsupported)', () => {
    setMeta('experiment-id', 'not-a-number');
    setMeta('experiment-label', 'MyLabel');
    document.body.appendChild(main('<div data-exp="Homepage_Hero"></div>'));
    const req = collectRequest(document);
    expect(req.experimentIds).toEqual([]);
  });
  it('returns empty lists on a page with no tags', () => {
    document.body.appendChild(main('<div class="hero"></div>'));
    expect(collectRequest(document)).toEqual({ experimentIds: [], accessPointNames: [] });
  });
  it('includes a block-scoped slot whose block has only a class, not yet data-block-name (regression)', () => {
    // Exactly the pipeline payload shape: the section carries data-pzn + data-pzn-block and
    // the block is <div class="cards"> — data-block-name is not stamped until decorateMain,
    // which runs AFTER collectRequest. The id/name must still reach the orchestrator.
    document.body.appendChild(main(
      '<div data-pzn="SBSEGQBMContentAemPznIxpTest" data-pzn-block="cards"><div class="cards"></div></div>'
      + '<div data-exp="385944" data-exp-block="cards"><div class="cards"></div></div>',
    ));
    const req = collectRequest(document);
    expect(req.accessPointNames).toContain('SBSEGQBMContentAemPznIxpTest');
    expect(req.experimentIds).toContain('385944');
  });
});

describe('collectExperiments', () => {
  it('finds numeric data-exp sections; section fidelity by default', () => {
    const m = main('<div data-exp="385944"><p>base</p></div><div class="hero"></div>');
    const exps = collectExperiments(m);
    expect(exps).toHaveLength(1);
    expect(exps[0]).toMatchObject({ id: '385944', fidelity: 'section' });
    expect(exps[0].el).toBe(m.querySelector('[data-exp]'));
  });
  it('scopes to the named block (block fidelity) for data-exp-block', () => {
    const m = main('<div data-exp="385944" data-exp-block="cards"><div class="cards" data-block-name="cards"></div></div>');
    const exps = collectExperiments(m);
    expect(exps[0].fidelity).toBe('block');
    expect(exps[0].el).toBe(m.querySelector('[data-block-name="cards"]'));
  });
  it('resolves a block-scoped target by CLASS when data-block-name is absent (pre-decorate timing)', () => {
    // Pipeline HTML before decorateMain: the block is <div class="cards"> with no data-block-name.
    const m = main('<div data-exp="385944" data-exp-block="cards"><div class="cards"></div></div>');
    const exps = collectExperiments(m);
    expect(exps).toHaveLength(1);
    expect(exps[0]).toMatchObject({ id: '385944', fidelity: 'block' });
    expect(exps[0].el).toBe(m.querySelector('.cards'));
  });
  it('drops non-numeric ids (labels no longer supported) and honors { skip }', () => {
    expect(collectExperiments(main('<div data-exp="Homepage_Hero"></div>'))).toEqual([]);
    const m = main('<div data-exp="1"></div><div data-exp="2"></div>');
    expect(collectExperiments(m, m.querySelector('[data-exp]')).map((e) => e.id)).toEqual(['2']);
  });
  it('carries append=true only when data-exp-mode is "append"', () => {
    expect(collectExperiments(main('<div data-exp="1" data-exp-mode="append"></div>'))[0].append).toBe(true);
    expect(collectExperiments(main('<div data-exp="1"></div>'))[0].append).toBe(false);
  });
});

describe('collectSlots + sameTargetAsExp (IXP precedence)', () => {
  it('reads the placement verbatim; whole-section target', () => {
    const m = main('<div data-pzn="alpha"><p>base</p></div>');
    const slots = collectSlots(m);
    expect(slots).toHaveLength(1);
    expect(slots[0].placement).toBe('alpha');
  });
  it('drops a pzn slot when the same target also carries an experiment', () => {
    expect(collectSlots(main('<div data-pzn="p" data-exp="385944"></div>'))).toEqual([]);
    expect(sameTargetAsExp(main('<div data-pzn="p" data-exp="1"></div>').firstChild)).toBe(true);
  });
  it('keeps pzn when exp targets a different block', () => {
    const m = main('<div data-pzn="p" data-pzn-block="cards" data-exp="1" data-exp-block="hero"><div class="cards" data-block-name="cards"></div><div class="hero" data-block-name="hero"></div></div>');
    expect(collectSlots(m)).toHaveLength(1);
  });
  it('resolves a block-scoped pzn target by CLASS when data-block-name is absent (pre-decorate timing)', () => {
    const m = main('<div data-pzn="AemPznIxpTest" data-pzn-block="cards"><div class="cards"></div></div>');
    const slots = collectSlots(m);
    expect(slots).toHaveLength(1);
    expect(slots[0].placement).toBe('AemPznIxpTest');
    expect(slots[0].el).toBe(m.querySelector('.cards'));
  });
  it('carries append=true only when data-pzn-mode is "append"', () => {
    expect(collectSlots(main('<div data-pzn="a" data-pzn-mode="append"></div>'))[0].append).toBe(true);
    expect(collectSlots(main('<div data-pzn="a"></div>'))[0].append).toBe(false);
  });
});

describe('hasEagerWork (above-the-fold gate)', () => {
  beforeEach(() => { document.body.innerHTML = '<main></main>'; });
  it('true for a page-level experiment', () => {
    setMeta('experiment-id', '376648');
    expect(hasEagerWork(document)).toBe(true);
  });
  it('true for a page-level personalization', () => {
    setMeta('personalization-id', 'HomeHero');
    expect(hasEagerWork(document)).toBe(true);
  });
  it('false when only the first section carries a target (default shows, lazy swaps it)', () => {
    document.body.innerHTML = '<main><div class="section" data-pzn="alpha"></div></main>';
    expect(hasEagerWork(document)).toBe(false);
  });
  it('false when targets live only below the first section', () => {
    document.body.innerHTML = '<main>'
      + '<div class="section"></div>'
      + '<div class="section" data-pzn="beta"></div>'
      + '</main>';
    expect(hasEagerWork(document)).toBe(false);
  });
  it('false with no targets at all', () => {
    expect(hasEagerWork(document)).toBe(false);
  });
  it('counts any experiment-id metadata as eager work (numeric-id validation is collectRequest\'s job)', () => {
    setMeta('experiment-id', 'not-a-number');
    expect(hasEagerWork(document)).toBe(true);
  });
  it('false when the first RAW (pre-decorate) section carries a target', () => {
    document.body.innerHTML = '<main><div data-pzn="alpha"></div><div></div></main>';
    expect(hasEagerWork(document)).toBe(false);
  });
  it('false when RAW targets live only below the first section', () => {
    document.body.innerHTML = '<main>'
      + '<div></div>'
      + '<div data-pzn="beta"></div>'
      + '</main>';
    expect(hasEagerWork(document)).toBe(false);
  });
});

describe('experimentDecision / pznDecision', () => {
  it('parses the experiment payload JSON + tracking attributes', () => {
    const d = experimentDecision(expResp('376648'), '376648');
    expect(d).toEqual({
      contentId: '/fragments/exp/a',
      treatmentId: 'T1',
      experimentId: '376648',
      experimentIdVersion: '2',
    });
  });
  it('treats a blank or whitespace-only contentId as a control arm', () => {
    ['', '   ', null].forEach((contentId) => {
      expect(experimentDecision(expResp('376648', { contentId }), '376648').contentId).toBeNull();
    });
  });
  it('returns null for an id absent from the response', () => {
    expect(experimentDecision(expResp('1'), '2')).toBeNull();
    expect(experimentDecision({}, '1')).toBeNull();
  });
  it('reads the pzn contentId (from payload.contentId) + offerId case-insensitively', () => {
    const d = pznDecision(pznResp('SBSEG_Modal'), 'sbseg_modal');
    expect(d).toEqual({ contentId: '/fragments/pzn/a', offerId: 'offer-1' });
  });
  it('reads the fragment path from an object payload contentId', () => {
    const resp = {
      personalisation: {
        x: {
          payload: { template: 'content', contentId: 'fragments/pzn/slot1-hospitality' },
          trackingAttributes: { offerId: 'o' },
        },
      },
    };
    expect(pznDecision(resp, 'x')).toEqual({ contentId: 'fragments/pzn/slot1-hospitality', offerId: 'o' });
  });
  it('yields a null contentId when an object payload omits contentId (offer still returned)', () => {
    const resp = {
      personalisation: { x: { payload: { template: 'content' }, trackingAttributes: { offerId: 'o' } } },
    };
    expect(pznDecision(resp, 'x')).toEqual({ contentId: null, offerId: 'o' });
  });
  it('tolerates a legacy raw-string payload and the American spelling `personalization`', () => {
    const resp = { personalization: { x: { payload: '/p', trackingAttributes: { offerId: 'o' } } } };
    expect(pznDecision(resp, 'x')).toEqual({ contentId: '/p', offerId: 'o' });
  });
  it('returns null for a name absent from the response', () => {
    expect(pznDecision(pznResp('a'), 'b')).toBeNull();
    expect(pznDecision({}, 'a')).toBeNull();
  });
});

describe('record shapes', () => {
  it('pznRecord: ECS keys with the replacement contentId as content id', () => {
    expect(pznRecord('alpha', { contentId: '/frag', offerId: 'o1' })).toEqual({
      personalization_placement: 'alpha',
      personalization_id: 'o1',
      personalization_action: 'im',
      personalization_workflow: 'marketing',
      content_id: '/frag',
      externalContentIdentifier: '/frag',
    });
  });
  it('pznRecord: offer-only controls omit content identifiers', () => {
    expect(pznRecord('alpha', { contentId: null, offerId: 'o1' })).toEqual({
      personalization_placement: 'alpha',
      personalization_id: 'o1',
      personalization_action: 'im',
      personalization_workflow: 'marketing',
    });
  });
  it('pznRecord: null when there is no offer', () => {
    expect(pznRecord('alpha', { contentId: null, offerId: undefined })).toBeNull();
  });
  it('ixpRecord: treatment carries a replacement; control does not', () => {
    const treat = ixpRecord({
      experimentId: '376648', experimentIdVersion: '2', treatmentId: 'T1',
      contentId: '/rep',
    }, '/page');
    expect(treat).toEqual({
      experiment_id: '376648',
      experiment_version: '2',
      experiment_treatment: 'T1',
      original_content_id: '/page',
      replacement_content_id: '/rep',
    });
    const control = ixpRecord({
      experimentId: '376648', experimentIdVersion: '2', treatmentId: 'T1', contentId: null,
    }, '/page');
    expect(control).not.toHaveProperty('replacement_content_id');
    expect(control.original_content_id).toBe('/page');
  });
  it('ixpRecord: null without experiment identity', () => {
    expect(ixpRecord({ contentId: '/r' }, '/p')).toBeNull();
  });
});

describe('analytics buffers on window.appVars', () => {
  it('flushes deduped real arrays into the three channels', () => {
    recordPzn([{ personalization_id: 'o1', a: 1 }, { personalization_id: 'o1', a: 2 }]);
    recordIxp([{ experiment_id: 'e1' }]);
    recordPznPage([{ personalization_id: 'p1' }]);
    flushAppVars();
    expect(window.appVars.pznRecDetailsArr).toEqual([{ personalization_id: 'o1', a: 1 }]);
    expect(window.appVars.ixpDetailsArr).toEqual([{ experiment_id: 'e1' }]);
    expect(window.appVars.pznPageRecDetailsArr).toEqual([{ personalization_id: 'p1' }]);
  });
  it('ensureAppVars reuses an existing object', () => {
    window.appVars = { foo: 1 };
    expect(ensureAppVars()).toBe(window.appVars);
    expect(window.appVars.foo).toBe(1);
  });
});

describe('stamping', () => {
  it('stampPzn writes placement + id (blank values skipped)', () => {
    const el = document.createElement('div');
    stampPzn(el, { personalization_placement: 'alpha', personalization_id: 'o1' });
    expect(el.getAttribute('data-pzn-placement')).toBe('alpha');
    expect(el.getAttribute('data-pzn-id')).toBe('o1');
    const el2 = document.createElement('div');
    stampPzn(el2, { personalization_placement: '', personalization_id: 'o2' });
    expect(el2.hasAttribute('data-pzn-placement')).toBe(false);
  });
  it('stampPzn writes the full data-pzn-* set the click tracker walks (action/workflow/model)', () => {
    const el = document.createElement('div');
    stampPzn(el, {
      personalization_placement: 'alpha',
      personalization_id: 'o1',
      personalization_action: 'im',
      personalization_workflow: 'marketing',
      model_name: 'm1',
      model_version: 'v2',
    });
    expect(el.getAttribute('data-pzn-action')).toBe('im');
    expect(el.getAttribute('data-pzn-workflow')).toBe('marketing');
    expect(el.getAttribute('data-pzn-model-name')).toBe('m1');
    expect(el.getAttribute('data-pzn-model-version')).toBe('v2');
  });
  it('stampPzn omits model/action attributes a record does not carry (matches prod)', () => {
    const el = document.createElement('div');
    stampPzn(el, { personalization_placement: 'alpha', personalization_id: 'o1' });
    expect(el.hasAttribute('data-pzn-action')).toBe(false);
    expect(el.hasAttribute('data-pzn-workflow')).toBe(false);
    expect(el.hasAttribute('data-pzn-model-name')).toBe(false);
  });
  it('stampExperiment writes id/version/treatment', () => {
    const el = document.createElement('div');
    stampExperiment(el, { experiment_id: '1', experiment_version: '2', experiment_treatment: 'T' });
    expect(el.getAttribute('data-experiment-id')).toBe('1');
    expect(el.getAttribute('data-experiment-version')).toBe('2');
    expect(el.getAttribute('data-treatment-id')).toBe('T');
  });
});

describe('fetchExperience', () => {
  it('POSTs the consolidated body and returns the parsed response', async () => {
    const payload = expResp('1');
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify(payload), { status: 200, headers: { 'content-type': 'application/json' } }),
    );
    const ctx = { locale: 'en_US' };
    const res = await fetchExperience({ experimentIds: ['1'], accessPointNames: ['a'] }, ctx);
    expect(res).toEqual(payload);

    const [url, opts] = globalThis.fetch.mock.calls[0];
    expect(url).toBe('/api/intuit-orchestrator');
    expect(opts.method).toBe('POST');
    expect(opts.credentials).toBe('include');
    expect(opts.headers['content-type']).toBe('application/json');
    expect(opts.headers.intuit_tid).toMatch(/^[\w-]+$/); // a non-empty correlation id (UUID or base36)
    expect(JSON.parse(opts.body)).toEqual({
      experimentIds: ['1'], accessPointName: ['a'], context: { locale: 'en_US' },
    });
  });
  it('honors the experience-api-base metadata override', async () => {
    setMeta('experience-api-base', 'https://qa.example/svc/');
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 200 }));
    await fetchExperience({ experimentIds: ['1'], accessPointNames: [] }, {});
    expect(globalThis.fetch.mock.calls[0][0]).toBe('https://qa.example/svc/intuit-orchestrator');
  });
  it('adds ?preview=true and previewContext as query params in preview mode', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 200 }));
    const ctx = { locale: 'fr_FR', deviceType: 'Desktop', of1Intent: { topIntent: 'purchase' } };
    await fetchExperience({ experimentIds: ['1'], accessPointNames: [] }, ctx, { preview: true });
    const url = new URL(globalThis.fetch.mock.calls[0][0], 'http://localhost');
    expect(url.pathname).toBe('/api/intuit-orchestrator');
    expect(url.searchParams.get('preview')).toBe('true');
    expect(JSON.parse(url.searchParams.get('previewContext'))).toEqual(ctx);
    expect(JSON.parse(globalThis.fetch.mock.calls[0][1].body)).toEqual({
      experimentIds: ['1'],
      accessPointName: [],
      context: {
        ...ctx,
        mockData: { mockAttributes: ctx },
      },
      mockAttributesEnabled: true,
    });
  });
  it('lets opts.preview win over a stale ?preview=true page query', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 200 }));
    const orig = window.location.href;
    try {
      const stale = encodeURIComponent(JSON.stringify({ locale: 'de_DE' }));
      window.history.replaceState({}, '', `${orig.split('?')[0]}?preview=true&previewContext=${stale}`);
      const edited = { locale: 'fr_FR' };
      await fetchExperience({ experimentIds: ['1'], accessPointNames: [] }, edited, { preview: true });
      const url = new URL(globalThis.fetch.mock.calls[0][0], 'http://localhost');
      expect(url.searchParams.get('preview')).toBe('true');
      expect(JSON.parse(url.searchParams.get('previewContext'))).toEqual(edited);
      expect(JSON.parse(globalThis.fetch.mock.calls[0][1].body).context.mockData.mockAttributes)
        .toEqual(edited);
    } finally {
      window.history.replaceState({}, '', orig);
    }
  });
  it('forwards only preview + previewContext from a ?preview=true page query', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 200 }));
    const orig = window.location.href;
    try {
      const attrs = { permalink: '/drafts/amol/accounting', ivid: 'b6c2eeb3-9a89-4d0d-b229-27b5da6d7ac4' };
      const previewContext = JSON.stringify(attrs);
      window.history.replaceState({}, '', `${orig.split('?')[0]}?preview=true&previewContext=${encodeURIComponent(previewContext)}&utm_source=email&gclid=abc`);
      const ctx = { locale: 'en_US', deviceType: 'Desktop', ivid: 'kept-from-context' };
      await fetchExperience({ experimentIds: ['1'], accessPointNames: [] }, ctx);
      const url = new URL(globalThis.fetch.mock.calls[0][0], 'http://localhost');
      expect(url.searchParams.get('preview')).toBe('true');
      expect(url.searchParams.get('previewContext')).toBe(previewContext);
      expect(url.searchParams.has('utm_source')).toBe(false);
      expect(url.searchParams.has('gclid')).toBe(false);
      expect(JSON.parse(globalThis.fetch.mock.calls[0][1].body)).toEqual({
        experimentIds: ['1'],
        accessPointName: [],
        context: {
          ...ctx,
          mockData: {
            mockAttributes: { ...attrs, locale: 'en_US' },
          },
        },
        mockAttributesEnabled: true,
      });
    } finally {
      window.history.replaceState({}, '', orig);
    }
  });
  describe('preview exp -> mockExperiments', () => {
    const call = async (ctx, opts) => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 200 }));
      await fetchExperience({ experimentIds: ['1'], accessPointNames: [] }, ctx, opts);
      const [rawUrl, init] = globalThis.fetch.mock.calls[0];
      return {
        url: new URL(rawUrl, 'http://localhost'),
        body: JSON.parse(init.body),
      };
    };
    const withPage = async (previewContext, fn) => {
      const orig = window.location.href;
      try {
        window.history.replaceState({}, '', `${orig.split('?')[0]}?preview=true&previewContext=${encodeURIComponent(JSON.stringify(previewContext))}`);
        await fn();
      } finally {
        window.history.replaceState({}, '', orig);
      }
    };
    const exp = [{ id: '434663', treatmentId: 940743 }];

    it('1. opts.preview: maps exp to numeric mockExperiments and strips exp', async () => {
      const ctx = { locale: 'en_US', exp, deviceType: 'Desktop' };
      const { url, body } = await call(ctx, { preview: true });
      expect(body.context.mockExperiments).toEqual([{ experimentId: 434663, mockTreatmentId: 940743 }]);
      expect(body.context.mockData.mockAttributes).toEqual({ locale: 'en_US', deviceType: 'Desktop' });
      expect(body.context).not.toHaveProperty('exp');
      expect(body.context.deviceType).toBe('Desktop');
      expect(JSON.parse(url.searchParams.get('previewContext')).exp).toEqual(exp);
      expect(ctx.exp).toEqual(exp); // caller's context not mutated
    });
    it('2. page ?preview=true&previewContext: same mapping', async () => {
      await withPage({ exp, permalink: '/x' }, async () => {
        const { url, body } = await call({ locale: 'en_US' });
        expect(body.context.mockExperiments).toEqual([{ experimentId: 434663, mockTreatmentId: 940743 }]);
        expect(body.context.mockData.mockAttributes).not.toHaveProperty('exp');
        expect(body.context.mockData.mockAttributes.permalink).toBe('/x');
        expect(body.context).not.toHaveProperty('exp');
        expect(JSON.parse(url.searchParams.get('previewContext')).exp).toEqual(exp);
      });
    });
    it('3. no exp: no mockExperiments key, mockAttributes unchanged', async () => {
      const ctx = { locale: 'fr_FR' };
      const { body } = await call(ctx, { preview: true });
      expect(body.context).not.toHaveProperty('mockExperiments');
      expect(body.context.mockData.mockAttributes).toEqual(ctx);
    });
    it('4a. drops invalid entries and keeps valid ones', async () => {
      const bad = [
        { id: '', treatmentId: 1 }, { id: null, treatmentId: 1 }, { id: true, treatmentId: 1 },
        { id: [], treatmentId: 1 }, { id: ' 12 ', treatmentId: 1 }, { id: 1.5, treatmentId: 1 },
        { id: -3, treatmentId: 1 }, { id: Infinity, treatmentId: 1 }, { id: 0, treatmentId: 1 },
        { id: 5, treatmentId: 0 }, { id: 5, treatmentId: '' }, { id: 5 },
        null, 'x', 7, [], { id: 9, treatmentId: 2 },
      ];
      const { body } = await call({ exp: bad }, { preview: true });
      expect(body.context.mockExperiments).toEqual([{ experimentId: 9, mockTreatmentId: 2 }]);
      expect(body.context).not.toHaveProperty('exp');
      expect(body.context.mockData.mockAttributes).not.toHaveProperty('exp');
    });
    it('4b. all-invalid: key absent, exp still stripped, caller-supplied base ignored', async () => {
      const ctx = { exp: [{ id: 0, treatmentId: 0 }, null], mockExperiments: [{ experimentId: 1, mockTreatmentId: 1 }] };
      const { url, body } = await call(ctx, { preview: true });
      expect(body.context).not.toHaveProperty('mockExperiments');
      expect(body.context).not.toHaveProperty('exp');
      expect(body.context.mockData.mockAttributes).not.toHaveProperty('exp');
      expect(JSON.parse(url.searchParams.get('previewContext')).exp).toEqual(ctx.exp);
    });
    it('4c. duplicate id keeps first', async () => {
      const { body } = await call({
        exp: [{ id: 1, treatmentId: 2 }, { id: '1', treatmentId: 3 }, { id: 4, treatmentId: 5 }],
      }, { preview: true });
      expect(body.context.mockExperiments).toEqual([
        { experimentId: 1, mockTreatmentId: 2 }, { experimentId: 4, mockTreatmentId: 5 },
      ]);
    });
    it('5. non-preview: body unchanged, exp passes through', async () => {
      const ctx = { locale: 'en_US', exp };
      const { url, body } = await call(ctx);
      expect(url.search).toBe('');
      expect(body).toEqual({ experimentIds: ['1'], accessPointName: [], context: ctx });
    });
    it('6. opts.preview with stale page exp: tool exp wins', async () => {
      await withPage({ exp: [{ id: 111, treatmentId: 222 }] }, async () => {
        const { body } = await call({ exp }, { preview: true });
        expect(body.context.mockExperiments).toEqual([{ experimentId: 434663, mockTreatmentId: 940743 }]);
      });
    });
  });
  it('honors opts.baseUrl and leaves the URL query-free without preview', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 200 }));
    await fetchExperience({ experimentIds: ['1'], accessPointNames: [] }, {}, {
      baseUrl: 'https://preview.example/api/',
    });
    expect(globalThis.fetch.mock.calls[0][0]).toBe('https://preview.example/api/intuit-orchestrator');
  });
  it('fails open (null) on a non-ok response and on a thrown error', async () => {
    const error = vi.fn();
    window.coreServiceAdapter = { logger: { error } };
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('', { status: 500 }));
    expect(await fetchExperience({ experimentIds: ['1'], accessPointNames: [] }, {})).toBeNull();
    expect(error).toHaveBeenCalledWith(
      'experience-orchestrator-failed',
      expect.objectContaining({ intuitTid: expect.stringMatching(/^[\w-]+$/), reason: 'http-error', status: 500 }),
    );
    globalThis.fetch.mockRejectedValueOnce(new Error('network'));
    expect(await fetchExperience({ experimentIds: ['1'], accessPointNames: [] }, {})).toBeNull();
    expect(error).toHaveBeenCalledWith(
      'experience-orchestrator-failed',
      expect.objectContaining({ intuitTid: expect.stringMatching(/^[\w-]+$/), reason: 'network-error' }),
    );
  });
});

describe('fetchExperience mda-attributes header', () => {
  const orig = window.location.href;
  const send = async (qs, opts) => {
    window.history.replaceState({}, '', `${orig.split('?')[0]}${qs}`);
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 200 }));
    await fetchExperience({ experimentIds: ['1'], accessPointNames: [] }, {}, opts);
    return globalThis.fetch.mock.calls[0][1];
  };
  const q = (v) => `?mda-attributes=${encodeURIComponent(v)}`;
  const obj = { zoominfo_zi_c_industry_primary: 'Construction' };
  beforeEach(() => sessionStorage.clear());
  afterEach(() => {
    sessionStorage.clear();
    window.history.replaceState({}, '', orig);
  });

  it('sends the param as the header and persists it to sessionStorage', async () => {
    const { headers } = await send(q(JSON.stringify(obj)));
    expect(JSON.parse(headers['mda-attributes'])).toEqual(obj);
    expect(JSON.parse(sessionStorage.getItem('mda-attributes'))).toEqual(obj);
  });
  it('falls back to sessionStorage when the param is absent', async () => {
    sessionStorage.setItem('mda-attributes', JSON.stringify(obj));
    const { headers } = await send('');
    expect(JSON.parse(headers['mda-attributes'])).toEqual(obj);
  });
  it('ignores invalid JSON, keeps stored value, and uses it', async () => {
    const stored = JSON.stringify({ a: 'stored' });
    sessionStorage.setItem('mda-attributes', stored);
    const { headers } = await send(q('{not json'));
    expect(sessionStorage.getItem('mda-attributes')).toBe(stored);
    expect(JSON.parse(headers['mda-attributes'])).toEqual({ a: 'stored' });
  });
  it.each([['array', '[1,2]'], ['string', '"x"'], ['null', 'null']])('ignores a %s param and does not overwrite storage', async (_n, v) => {
    const stored = JSON.stringify({ a: 'stored' });
    sessionStorage.setItem('mda-attributes', stored);
    const { headers } = await send(q(v));
    expect(sessionStorage.getItem('mda-attributes')).toBe(stored);
    expect(JSON.parse(headers['mda-attributes'])).toEqual({ a: 'stored' });
  });
  it('escapes non-Latin1 characters so the header is ASCII and round-trips', async () => {
    const o = { city: 'Zürich 東京 😀' };
    const { headers } = await send(q(JSON.stringify(o)));
    const h = headers['mda-attributes'];
    expect([...h].every((c) => c.charCodeAt(0) <= 0x7e)).toBe(true);
    expect(JSON.parse(h)).toEqual(o);
  });
  it('omits the header when there is no valid source', async () => {
    const { headers } = await send(q('[1]'));
    expect(Object.keys(headers)).not.toContain('mda-attributes');
  });
  it('is sent in preview mode too', async () => {
    const { headers } = await send(q(JSON.stringify(obj)), { preview: true });
    expect(JSON.parse(headers['mda-attributes'])).toEqual(obj);
  });
  it('keeps intuit_tid and content-type alongside the header', async () => {
    const { headers } = await send(q(JSON.stringify(obj)));
    expect(headers['content-type']).toBe('application/json');
    expect(headers.intuit_tid).toMatch(/^[\w-]+$/);
    expect(headers['mda-attributes']).toBeTruthy();
  });
});

describe('applyPage (whole-page swap, before decorate)', () => {
  beforeEach(() => { document.body.innerHTML = '<main><div class="hero">BASE</div></main>'; });

  it('swaps <main>, stamps it, and records exposure for a page experiment', async () => {
    setMeta('experiment-id', '376648');
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response('<div class="hero">VARIATION</div>', { status: 200, headers: { 'content-type': 'text/html' } }),
    );
    await applyPage(document, expResp('376648', { contentId: '/fragments/exp/page' }));

    expect(globalThis.fetch).toHaveBeenCalledWith('/fragments/exp/page.plain.html', expect.anything());
    expect(document.querySelector('main').innerHTML).toContain('VARIATION');
    expect(document.querySelector('main').getAttribute('data-treatment-id')).toBe('T1');
    expect(window.appVars.ixpDetailsArr[0]).toMatchObject({ experiment_id: '376648', replacement_content_id: '/fragments/exp/page' });
    // Lets hero.js (etc.) tell a swapped-in variant apart from the original at the
    // same URL — see enhanceDashboardAnimation's page-swap guard.
    expect(document.querySelector('main').dataset.pageSwapped).toBe('true');
  });

  it('maps a trailing-slash variation path to /index for the .plain.html fetch', async () => {
    setMeta('experiment-id', '376648');
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response('<div class="hero">V</div>', { status: 200, headers: { 'content-type': 'text/html' } }),
    );
    await applyPage(document, expResp('376648', { contentId: '/experiments/foo/' }));
    expect(globalThis.fetch).toHaveBeenCalledWith('/experiments/foo/index.plain.html', expect.anything());
  });

  it('does not record treatment exposure when the page swap fails', async () => {
    setMeta('experiment-id', '376648');
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('', { status: 500 }));

    expect(await applyPage(
      document,
      expResp('376648', { contentId: '/fragments/exp/page' }),
    )).toBe(false);
    expect(window.appVars).toBeUndefined();
  });

  it('leaves the baseline but records exposure on a control arm (replacement == original)', async () => {
    setMeta('experiment-id', '376648');
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    await applyPage(document, expResp('376648', { contentId: '' }));
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(document.querySelector('main').innerHTML).toContain('BASE');
    expect(window.appVars.ixpDetailsArr[0]).not.toHaveProperty('replacement_content_id');
    expect(document.querySelector('main').dataset.pageSwapped).toBeUndefined();
  });

  it('swaps + records for a page personalization (pznPage channel)', async () => {
    setMeta('personalization-id', 'HomeHero');
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response('<div>PZN</div>', { status: 200, headers: { 'content-type': 'text/html' } }),
    );
    await applyPage(document, pznResp('HomeHero', { contentId: '/fragments/pzn/home' }));
    expect(document.querySelector('main').innerHTML).toContain('PZN');
    expect(document.querySelector('main').getAttribute('data-pzn-id')).toBe('offer-1');
    expect(window.appVars.pznPageRecDetailsArr[0]).toMatchObject({ personalization_placement: 'HomeHero' });
  });

  it('IXP wins when the page carries both experiment-id and personalization-id', async () => {
    setMeta('experiment-id', '376648');
    setMeta('personalization-id', 'HomeHero');
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response('<div>EXP</div>', { status: 200, headers: { 'content-type': 'text/html' } }),
    );
    const resp = { ...expResp('376648'), ...pznResp('HomeHero') };
    await applyPage(document, resp);
    expect(window.appVars.ixpDetailsArr).toHaveLength(1);
    expect(window.appVars.pznPageRecDetailsArr).toEqual([]);
  });

  it('track:false swaps <main> but emits no analytics (read-only preview)', async () => {
    setMeta('experiment-id', '376648');
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response('<div class="hero">VARIATION</div>', { status: 200, headers: { 'content-type': 'text/html' } }),
    );
    await applyPage(document, expResp('376648', { contentId: '/fragments/exp/page' }), undefined, { track: false });
    const el = document.querySelector('main');
    expect(el.innerHTML).toContain('VARIATION'); // the swap still happens
    expect(el.hasAttribute('data-treatment-id')).toBe(false); // no click-tracker stamp
    expect(window.appVars).toBeUndefined(); // no appVars records buffered/flushed
  });

  it('returns true when a whole-page swap actually lands', async () => {
    setMeta('experiment-id', '376648');
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response('<div class="hero">V</div>', { status: 200, headers: { 'content-type': 'text/html' } }),
    );
    expect(await applyPage(document, expResp('376648', { contentId: '/fragments/exp/page' }))).toBe(true);
  });

  it('returns false when nothing swaps (control arm, missing decision, no page tag)', async () => {
    setMeta('experiment-id', '376648');
    expect(await applyPage(document, expResp('376648', { contentId: '' }))).toBe(false);
    expect(await applyPage(document, {})).toBe(false); // id absent from response
    document.head.innerHTML = '';
    expect(await applyPage(document, expResp('376648'))).toBe(false); // no page-level tag
  });
});

describe('mergeExperience', () => {
  it('unions the experiments + pzn maps, follow-up winning on collisions', () => {
    const base = { experiments: { 1: 'a', 2: 'a' }, personalisation: { X: 'x' }, other: 1 };
    const extra = { experiments: { 2: 'b', 3: 'b' }, personalisation: { Y: 'y' } };
    expect(mergeExperience(base, extra)).toEqual({
      experiments: { 1: 'a', 2: 'b', 3: 'b' }, personalisation: { X: 'x', Y: 'y' }, other: 1,
    });
  });
  it('tolerates the `personalization` spelling in the base', () => {
    const merged = mergeExperience({ personalization: { X: 'x' } }, { personalisation: { Y: 'y' } });
    expect(merged.personalisation).toEqual({ X: 'x', Y: 'y' });
  });
  it('returns the present side when the other is missing', () => {
    const base = { experiments: {} };
    expect(mergeExperience(base, null)).toBe(base);
    expect(mergeExperience(null, { experiments: {} })).toEqual({ experiments: {} });
  });
});

describe('collectSwapRequest', () => {
  it('collects section + block slots but NEVER page-level metadata (recursion guard)', () => {
    setMeta('experiment-id', '111'); // page-level — must be ignored
    setMeta('personalization-id', 'PagePzn'); // page-level — must be ignored
    const m = main(
      '<div data-exp="222" class="section"></div>'
      + '<div data-pzn="alpha" class="section"></div>'
      + '<div data-pzn="beta" data-pzn-block="hero" class="section"><div data-block-name="hero" class="hero"></div></div>',
    );
    const req = collectSwapRequest(m);
    expect(req.experimentIds.sort()).toEqual(['222']);
    expect(req.accessPointNames.sort()).toEqual(['alpha', 'beta']);
  });
  it('returns empty lists for a null root or a slot-free root', () => {
    expect(collectSwapRequest(null)).toEqual({ experimentIds: [], accessPointNames: [] });
    expect(collectSwapRequest(main('<div class="section"></div>')))
      .toEqual({ experimentIds: [], accessPointNames: [] });
  });
});

describe('resolveSwappedSlots (post-swap second call)', () => {
  beforeEach(() => { window.hlx = { experienceResponse: expResp('999') }; });
  afterEach(() => { delete window.hlx; });

  it('is a no-op with no fetch when the swapped content has no section/block slots', async () => {
    document.body.innerHTML = '<main><div class="section"><div data-block-name="hero" class="hero"></div></div></main>';
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const { firstSectionAffected, done } = resolveSwappedSlots(document);
    await done;
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(firstSectionAffected).toBe(false);
    expect(window.hlx.experienceResponse).toEqual(expResp('999'));
  });

  it('makes ONE more call for the fresh slots and merges into experienceResponse', async () => {
    document.body.innerHTML = '<main>'
      + '<div data-exp="222" class="section"></div>' // first section ⇒ affected
      + '<div data-pzn="alpha" class="section"></div>'
      + '</main>';
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ ...expResp('222'), ...pznResp('alpha') }), {
        status: 200, headers: { 'content-type': 'application/json' },
      }),
    );
    const { firstSectionAffected, done } = resolveSwappedSlots(document);
    expect(firstSectionAffected).toBe(true);
    await done;
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    const body = JSON.parse(globalThis.fetch.mock.calls[0][1].body);
    expect(body.experimentIds.sort()).toEqual(['222']);
    expect(body.accessPointName.sort()).toEqual(['alpha']);
    // base 999 kept, new 222 + alpha merged in
    expect(window.hlx.experienceResponse.experiments['999']).toBeTruthy();
    expect(window.hlx.experienceResponse.experiments['222']).toBeTruthy();
    expect(window.hlx.experienceResponse.personalisation.alpha).toBeTruthy();
  });

  it('reports firstSectionAffected=false when only below-the-fold sections carry slots', async () => {
    document.body.innerHTML = '<main>'
      + '<div class="section"><div data-block-name="hero" class="hero"></div></div>' // first: no slots
      + '<div data-pzn="beta" class="section"></div>' // below-fold slot
      + '</main>';
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify(pznResp('beta')), { status: 200, headers: { 'content-type': 'application/json' } }),
    );
    const { firstSectionAffected, done } = resolveSwappedSlots(document);
    await done;
    expect(firstSectionAffected).toBe(false);
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    expect(window.hlx.experienceResponse.personalisation.beta).toBeTruthy();
  });

  it('fails open (keeps baseline) when the second call errors', async () => {
    document.body.innerHTML = '<main><div data-exp="222" class="section"></div></main>';
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('network'));
    const base = window.hlx.experienceResponse;
    const { done } = resolveSwappedSlots(document);
    await done;
    expect(window.hlx.experienceResponse).toBe(base);
  });

  it('returns a no-op for a document with no main', async () => {
    document.body.innerHTML = '';
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const { firstSectionAffected, done } = resolveSwappedSlots(document);
    await done;
    expect(firstSectionAffected).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('applyLayer (section/block swaps, from the cached response)', () => {
  it('replaces a section experiment target and stamps it; no network call', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const m = main('<div data-exp="376648"></div>');
    await applyLayer(m, expResp('376648', { contentId: '/fragments/exp/a' }));
    expect(loadFragment).toHaveBeenCalledWith('/fragments/exp/a');
    const el = m.querySelector('[data-exp]');
    expect(el.querySelector('[data-frag]')).toBeTruthy();
    expect(el.getAttribute('data-treatment-id')).toBe('T1');
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(window.appVars.ixpDetailsArr).toHaveLength(1);
  });

  it('does not record personalization exposure when its fragment fails to load', async () => {
    loadFragment.mockResolvedValue(null);
    const m = main('<div data-pzn="alpha"></div>');

    await applyLayer(m, pznResp('alpha', { contentId: '/fragments/pzn/a' }));

    expect(window.appVars).toBeUndefined();
  });

  it('resolves a bare contentId through casToPath before loading', async () => {
    const m = main('<div data-pzn="alpha"></div>');
    await applyLayer(m, pznResp('alpha', { contentId: 'c7EfF7rYM' }));
    expect(loadFragment).toHaveBeenCalledWith('/c7EfF7rYM');
  });

  it('applies a block-scoped decision to the named block, not the section', async () => {
    const m = main('<div data-pzn="alpha" data-pzn-block="cards"><div class="cards" data-block-name="cards"></div></div>');
    await applyLayer(m, pznResp('alpha'));
    expect(loadFragment).toHaveBeenCalledTimes(1);
    const block = m.querySelector('[data-block-name="cards"]');
    expect(block.querySelector('[data-frag]')).toBeTruthy();
    expect(block.getAttribute('data-pzn-id')).toBe('offer-1');
    expect(m.querySelector('[data-pzn]').hasAttribute('data-pzn-id')).toBe(false);
  });

  it('honors { skip } to leave the first/LCP section for the eager phase', async () => {
    const m = main('<div data-pzn="alpha"></div><div data-pzn="beta"></div>');
    await applyLayer(m, { personalisation: {
      alpha: { payload: '/a', trackingAttributes: { offerId: 'oa' } },
      beta: { payload: '/b', trackingAttributes: { offerId: 'ob' } },
    } }, { skip: m.querySelector('[data-pzn]') });
    expect(loadFragment).toHaveBeenCalledTimes(1);
    expect(loadFragment).toHaveBeenCalledWith('/b');
  });

  it('records exposure but does not swap a control experiment (no replacement)', async () => {
    const m = main('<div data-exp="376648"></div>');
    await applyLayer(m, expResp('376648', { contentId: '' }));
    expect(loadFragment).not.toHaveBeenCalled();
    expect(window.appVars.ixpDetailsArr).toHaveLength(1);
  });

  it('records exposure but does not swap an offer-only personalization control', async () => {
    const m = main('<div data-pzn="alpha"></div>');
    await applyLayer(m, pznResp('alpha', { contentId: null, offerId: 'offer-1' }));
    expect(loadFragment).not.toHaveBeenCalled();
    expect(window.appVars.pznRecDetailsArr).toEqual([{
      personalization_placement: 'alpha',
      personalization_id: 'offer-1',
      personalization_action: 'im',
      personalization_workflow: 'marketing',
    }]);
    expect(m.querySelector('[data-pzn]').hasAttribute('data-pzn-id')).toBe(false);
  });

  it('IXP precedence: a target with both exp and pzn gets only the experiment swap', async () => {
    const m = main('<div data-exp="376648" data-pzn="alpha"></div>');
    const resp = { ...expResp('376648', { contentId: '/exp' }), ...pznResp('alpha', { contentId: '/pzn' }) };
    await applyLayer(m, resp);
    expect(loadFragment).toHaveBeenCalledTimes(1);
    expect(loadFragment).toHaveBeenCalledWith('/exp');
  });

  it('does not stamp when the swap does not land (loadFragment returns null)', async () => {
    loadFragment.mockResolvedValueOnce(null);
    const m = main('<div data-pzn="alpha"></div>');
    await applyLayer(m, pznResp('alpha'));
    expect(m.querySelector('[data-pzn]').hasAttribute('data-pzn-id')).toBe(false);
  });

  it('track:false swaps the section but emits no analytics (read-only preview)', async () => {
    const m = main('<div data-exp="376648"></div>');
    await applyLayer(m, expResp('376648', { contentId: '/fragments/exp/a' }), { track: false });
    const el = m.querySelector('[data-exp]');
    expect(el.querySelector('[data-frag]')).toBeTruthy(); // the swap still happens
    expect(el.hasAttribute('data-treatment-id')).toBe(false); // no click-tracker stamp
    expect(window.appVars).toBeUndefined(); // no appVars records buffered/flushed
  });

  it('is a no-op on a null response', async () => {
    const m = main('<div data-pzn="alpha"></div>');
    await applyLayer(m, null);
    expect(loadFragment).not.toHaveBeenCalled();
  });

  it('append mode (data-pzn-mode) appends the fragment, preserving existing content', async () => {
    const m = main('<div data-pzn="alpha" data-pzn-mode="append"><p class="base">keep</p></div>');
    await applyLayer(m, pznResp('alpha', { contentId: '/frag' }));
    const el = m.querySelector('[data-pzn]');
    expect(el.querySelector('.base')).toBeTruthy(); // existing content preserved
    expect(el.querySelector('[data-frag]')).toBeTruthy(); // fragment appended
  });

  it('append mode works for experiments too (data-exp-mode)', async () => {
    const m = main('<div data-exp="376648" data-exp-mode="append"><p class="base">keep</p></div>');
    await applyLayer(m, expResp('376648', { contentId: '/frag' }));
    const el = m.querySelector('[data-exp]');
    expect(el.querySelector('.base')).toBeTruthy();
    expect(el.querySelector('[data-frag]')).toBeTruthy();
  });

  it('default (swap) mode replaces existing content', async () => {
    const m = main('<div data-pzn="alpha"><p class="base">gone</p></div>');
    await applyLayer(m, pznResp('alpha', { contentId: '/frag' }));
    const el = m.querySelector('[data-pzn]');
    expect(el.querySelector('.base')).toBeFalsy();
    expect(el.querySelector('[data-frag]')).toBeTruthy();
  });
});

describe('FullStory swap notification', () => {
  // FS's stub is a *function* with an .event method — the guard checks typeof === 'function'.
  function stubFullStory() {
    const event = vi.fn();
    window.FS = Object.assign(function fs() {}, { event });
    window._fs_namespace = 'FS';
    return event;
  }
  // A macrotask flush so the fire-and-forget .then() (and any pending poll) settles.
  const tick = () => new Promise((r) => { setTimeout(r, 0); });

  afterEach(() => {
    delete window.FS;
    delete window._fs_namespace;
  });

  describe('whenFullStoryReady', () => {
    it('is memoized — one poll per page', () => {
      expect(whenFullStoryReady()).toBe(whenFullStoryReady());
    });
    it('resolves the FS function when present', async () => {
      const event = stubFullStory();
      const fs = await whenFullStoryReady();
      expect(typeof fs).toBe('function');
      expect(fs.event).toBe(event);
    });
    it('resolves null when FS never loads (fail-open timeout)', async () => {
      expect(await whenFullStoryReady({ intervalMs: 5, timeoutMs: 20 })).toBeNull();
    });
  });

  describe('notifyFullStory', () => {
    it('fires the event with { id, name } when FS is present', async () => {
      const event = stubFullStory();
      notifyFullStory('Experiment Viewed', 't1', 'e1');
      await tick();
      expect(event).toHaveBeenCalledWith('Experiment Viewed', { id: 't1', name: 'e1' });
    });
    it('is a no-op when the id is falsy', async () => {
      const event = stubFullStory();
      notifyFullStory('Experiment Viewed', undefined, 'e1');
      await tick();
      expect(event).not.toHaveBeenCalled();
    });
    it('gives up after the timeout and does not fire for a late-loading FS', async () => {
      notifyFullStory('Experiment Viewed', 't1', 'e1', { intervalMs: 5, timeoutMs: 20 });
      await new Promise((r) => { setTimeout(r, 50); });
      const event = stubFullStory(); // FS arrives only after the poll gave up
      await tick();
      expect(event).not.toHaveBeenCalled();
    });
  });

  describe('from applyPage', () => {
    beforeEach(() => { document.body.innerHTML = '<main><div class="hero">BASE</div></main>'; });

    it('fires "Experiment Viewed" {id:treatmentId, name:experimentId} on a page IXP swap', async () => {
      const event = stubFullStory();
      setMeta('experiment-id', '376648');
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(
        new Response('<div>VARIATION</div>', { status: 200, headers: { 'content-type': 'text/html' } }),
      );
      await applyPage(document, expResp('376648', { treatmentId: 'T1', contentId: '/fragments/exp/page' }));
      await tick();
      expect(event).toHaveBeenCalledWith('Experiment Viewed', { id: 'T1', name: '376648' });
    });

    it('fires "Personalization Viewed" {id:offerId, name:placement} on a page PZN swap', async () => {
      const event = stubFullStory();
      setMeta('personalization-id', 'HomeHero');
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(
        new Response('<div>PZN</div>', { status: 200, headers: { 'content-type': 'text/html' } }),
      );
      await applyPage(document, pznResp('HomeHero', { contentId: '/fragments/pzn/home', offerId: 'offer-1' }));
      await tick();
      expect(event).toHaveBeenCalledWith('Personalization Viewed', { id: 'offer-1', name: 'HomeHero' });
    });

    it('does NOT fire on a control arm (no swap)', async () => {
      const event = stubFullStory();
      setMeta('experiment-id', '376648');
      await applyPage(document, expResp('376648', { contentId: '' }));
      await tick();
      expect(event).not.toHaveBeenCalled();
    });
  });

  describe('from applyLayer', () => {
    it('fires "Experiment Viewed" on a section IXP swap', async () => {
      const event = stubFullStory();
      const m = main('<div data-exp="376648"></div>');
      await applyLayer(m, expResp('376648', { treatmentId: 'T1', contentId: '/fragments/exp/a' }));
      await tick();
      expect(event).toHaveBeenCalledWith('Experiment Viewed', { id: 'T1', name: '376648' });
    });

    it('fires "Personalization Viewed" on a section PZN swap', async () => {
      const event = stubFullStory();
      const m = main('<div data-pzn="alpha"></div>');
      await applyLayer(m, pznResp('alpha', { offerId: 'offer-1' }));
      await tick();
      expect(event).toHaveBeenCalledWith('Personalization Viewed', { id: 'offer-1', name: 'alpha' });
    });

    it('does NOT fire when the swap fails (loadFragment returns null)', async () => {
      const event = stubFullStory();
      loadFragment.mockResolvedValueOnce(null);
      const m = main('<div data-pzn="alpha"></div>');
      await applyLayer(m, pznResp('alpha'));
      await tick();
      expect(event).not.toHaveBeenCalled();
    });

    it('does NOT fire on a null response', async () => {
      const event = stubFullStory();
      const m = main('<div data-pzn="alpha"></div>');
      await applyLayer(m, null);
      await tick();
      expect(event).not.toHaveBeenCalled();
    });
  });
});

describe('phase entry points (applyPageExperience / applyEagerLayers / applyLazyLayers)', () => {
  beforeEach(() => { delete window.hlx; document.body.innerHTML = '<main></main>'; });
  afterEach(() => { delete window.hlx; });

  it('applyPageExperience: no tags ⇒ false, no fetch, but still guards', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    expect(await applyPageExperience(document)).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(window.hlx.pageExperienceApplied).toBe(true);
  });

  it('applyPageExperience: runs once — a second call never fetches (guard)', async () => {
    setMeta('personalization-id', 'HomeHero');
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify(pznResp('HomeHero', { contentId: null })), {
        status: 200, headers: { 'content-type': 'application/json' },
      }),
    );
    await applyPageExperience(document);
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    await applyPageExperience(document);
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
  });

  it('applyPageExperience: page experiment ⇒ caches response, swaps <main>, returns true', async () => {
    setMeta('experiment-id', '376648');
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(
        JSON.stringify(expResp('376648', { contentId: '/fragments/exp/page' })),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ))
      .mockResolvedValueOnce(new Response(
        '<div class="hero">V</div>',
        { status: 200, headers: { 'content-type': 'text/html' } },
      ));
    expect(await applyPageExperience(document)).toBe(true);
    expect(window.hlx.experienceResponse).toBeTruthy();
    expect(document.querySelector('main').innerHTML).toContain('V');
  });

  it('applyPageExperience: below-fold-only slots ⇒ fires+caches the fetch but does NOT await or swap', async () => {
    // The only target is in the SECOND section; the first/LCP section has none.
    document.body.innerHTML = '<main>'
      + '<div class="section"></div>'
      + '<div class="section" data-pzn="beta"></div>'
      + '</main>';
    // A decision fetch that never settles — if applyPageExperience awaited it, this would hang.
    let resolveFetch;
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementationOnce(
      () => new Promise((resolve) => { resolveFetch = resolve; }),
    );
    expect(await applyPageExperience(document)).toBe(false); // returns without blocking reveal
    expect(fetchSpy).toHaveBeenCalledTimes(1); // still fired — warms the cache for the lazy phase
    expect(window.hlx.experienceResponsePromise).toBeTruthy(); // cached for applyLazyLayers
    expect(document.querySelector('main').children).toHaveLength(2); // no page swap happened
    // settle the dangling decision so no timer/promise leaks into the next test
    resolveFetch(new Response(JSON.stringify(pznResp('beta', { contentId: '/fragments/pzn/b' })), {
      status: 200, headers: { 'content-type': 'application/json' },
    }));
    await window.hlx.experienceResponsePromise;
  });

  it('applyPageExperience: a first-section target fires the decision but does not block reveal', async () => {
    document.body.innerHTML = '<main><div class="section" data-pzn="alpha"></div></main>';
    let resolveFetch;
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementationOnce(
      () => new Promise((resolve) => { resolveFetch = resolve; }),
    );
    expect(await applyPageExperience(document)).toBe(false);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(document.querySelector('main').innerHTML).toContain('data-pzn="alpha"');
    resolveFetch(new Response(JSON.stringify(pznResp('alpha', { contentId: null })), {
      status: 200, headers: { 'content-type': 'application/json' },
    }));
    await window.hlx.experienceResponsePromise;
  });

  it('applyEagerLayers: no-op without a cached response', async () => {
    window.hlx = {};
    await expect(applyEagerLayers(document, false)).resolves.toBeUndefined();
  });

  it('applyEagerLayers: leaves the first section to the lazy phase when the page was not swapped', async () => {
    window.hlx = { experienceResponse: pznResp('alpha', { contentId: '/fragments/pzn/a' }) };
    document.body.innerHTML = '<main><div class="section" data-pzn="alpha"></div></main>';
    await applyEagerLayers(document, false);
    expect(loadFragment).not.toHaveBeenCalled();
    expect(window.hlx.experienceFirstSectionHandled).toBeUndefined();

    await applyLazyLayers(document);
    expect(loadFragment).toHaveBeenCalledWith('/fragments/pzn/a');
    expect(window.appVars.pznRecDetailsArr[0]).toMatchObject({ personalization_placement: 'alpha' });
  });

  it('applyLazyLayers: hands each swapped target to onApplied without waiting for slower swaps', async () => {
    window.hlx = {
      experienceResponse: mergeExperience(
        pznResp('alpha', { contentId: '/fragments/pzn/a' }),
        pznResp('beta', { contentId: '/fragments/pzn/b' }),
      ),
    };
    document.body.innerHTML = '<main><div class="section" data-pzn="alpha"></div>'
      + '<div class="section" data-pzn="beta"></div></main>';
    const defaultLoad = loadFragment.getMockImplementation();
    loadFragment.mockImplementation((path) => (path === '/fragments/pzn/b'
      ? new Promise(() => {})
      : defaultLoad(path)));
    const hero = document.querySelector('[data-pzn="alpha"]');
    const onApplied = vi.fn();
    applyLazyLayers(document, onApplied);
    await vi.waitFor(() => expect(onApplied).toHaveBeenCalledWith(hero));
    expect(hero.querySelector('[data-frag="/fragments/pzn/a"]')).toBeTruthy();
    expect(onApplied).toHaveBeenCalledTimes(1);
    expect(loadFragment).toHaveBeenCalledWith('/fragments/pzn/b');
  });

  it('applyLazyLayers: loads the variant image before swapping a painted first section', async () => {
    window.hlx = { experienceResponse: pznResp('alpha', { contentId: '/fragments/pzn/a' }) };
    document.body.innerHTML = '<main><div class="section" data-section-status="loaded" data-pzn="alpha">'
      + '<p>Default hero</p></div></main>';
    let img;
    loadFragment.mockImplementation(async () => {
      const m = document.createElement('main');
      m.innerHTML = '<div><img src="/variant.png" loading="lazy" alt=""></div>';
      img = m.querySelector('img');
      return m;
    });
    const hero = document.querySelector('[data-pzn="alpha"]');
    const done = applyLazyLayers(document);
    await vi.waitFor(() => expect(img?.loading).toBe('eager'));
    expect(hero.textContent).toContain('Default hero');

    img.dispatchEvent(new Event('load'));
    await done;
    expect(hero.querySelector('img')).toBe(img);
  });

  it('applyLazyLayers: waits for every variant image, not just an icon that comes first', async () => {
    window.hlx = { experienceResponse: pznResp('alpha', { contentId: '/fragments/pzn/a' }) };
    document.body.innerHTML = '<main><div class="section" data-section-status="loaded" data-pzn="alpha">'
      + '<p>Default hero</p></div></main>';
    let icon;
    let heroImg;
    loadFragment.mockImplementation(async () => {
      const m = document.createElement('main');
      m.innerHTML = '<div><img class="icon" src="/icon.svg" loading="lazy" alt="">'
        + '<img src="/hero.png" loading="lazy" alt=""></div>';
      [icon, heroImg] = m.querySelectorAll('img');
      return m;
    });

    const done = applyLazyLayers(document);
    await vi.waitFor(() => expect(heroImg?.loading).toBe('eager'));
    icon.dispatchEvent(new Event('load'));
    await new Promise((r) => { setTimeout(r, 20); });
    expect(document.querySelector('[data-pzn="alpha"]').textContent).toContain('Default hero');
    heroImg.dispatchEvent(new Event('load'));
    await done;
    expect(document.querySelector('[data-pzn="alpha"] img:last-child')).toBe(heroImg);
  });

  it('applyLazyLayers: leaves a painted section alone while the visitor is using it', async () => {
    window.hlx = { experienceResponse: pznResp('alpha', { contentId: '/fragments/pzn/a' }) };
    loadFragment.mockImplementation(async () => {
      const m = document.createElement('main');
      m.innerHTML = '<div><p>Variant</p></div>';
      return m;
    });
    const paint = () => {
      document.body.innerHTML = '<main><div class="section" data-section-status="loaded" data-pzn="alpha">'
        + '<form><input name="email" value=""><button>Go</button></form></div></main>';
      return document.querySelector('[data-pzn="alpha"]');
    };

    let hero = paint();
    const typed = hero.querySelector('input');
    typed.value = 'a@b.co';
    typed.dispatchEvent(new Event('input', { bubbles: true }));
    await applyLazyLayers(document);
    expect(typed.value).toBe('a@b.co');
    expect(hero.dataset.pznPlacement).toBeUndefined();

    hero = paint();
    hero.querySelector('button').focus();
    await applyLazyLayers(document);
    expect(hero.querySelector('button')).not.toBeNull();
    hero.querySelector('button').blur();

    // A value set by page code is not the visitor using the section.
    hero = paint();
    hero.querySelector('input').value = 'prefilled';
    await applyLazyLayers(document);
    expect(hero.textContent).toContain('Variant');
    expect(hero.dataset.pznPlacement).toBe('alpha');

    const paintSelect = () => {
      document.body.innerHTML = '<main><div class="section" data-section-status="loaded" data-pzn="alpha">'
        + '<select><option disabled>Pick</option><option>A</option></select></div></main>';
      return document.querySelector('[data-pzn="alpha"]');
    };
    hero = paintSelect();
    await applyLazyLayers(document);
    expect(hero.textContent).toContain('Variant');

    hero = paintSelect();
    hero.querySelector('select').selectedIndex = 1;
    hero.querySelector('select').dispatchEvent(new Event('change', { bubbles: true }));
    await applyLazyLayers(document);
    expect(hero.querySelector('select')).not.toBeNull();
  });

  it('applyLazyLayers: records neither arm for a painted section the visitor is using', async () => {
    window.hlx = { experienceResponse: pznResp('alpha', { contentId: null, offerId: 'offer-1' }) };
    document.body.innerHTML = '<main><div class="section" data-section-status="loaded" data-pzn="alpha">'
      + '<input name="q"></div></main>';
    const input = document.querySelector('input');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await applyLazyLayers(document);
    expect(window.appVars?.pznRecDetailsArr ?? []).toHaveLength(0);

    document.body.innerHTML = '<main><div class="section" data-section-status="loaded" data-pzn="alpha">'
      + '<input name="q"></div></main>';
    await applyLazyLayers(document);
    expect(window.appVars.pznRecDetailsArr).toHaveLength(1);
  });

  it('applyLazyLayers: a block-scoped slot counts focus anywhere in its section, and never loads the fragment', async () => {
    window.hlx = { experienceResponse: pznResp('alpha', { contentId: '/fragments/pzn/a' }) };
    const paint = () => {
      document.body.innerHTML = '<main><div class="section" data-section-status="loaded" data-pzn="alpha" data-pzn-block="cards">'
        + '<div class="cards" data-block-name="cards"><p>Default</p></div>'
        + '<div class="form"><button>Go</button></div></div></main>';
      return document.querySelector('[data-pzn="alpha"]');
    };
    loadFragment.mockImplementation(async () => {
      const m = document.createElement('main');
      m.innerHTML = '<div><p>Variant</p></div>';
      return m;
    });

    let section = paint();
    section.querySelector('button').focus();
    await applyLazyLayers(document);
    expect(loadFragment).not.toHaveBeenCalled();
    expect(section.textContent).toContain('Default');
    expect(window.appVars?.pznRecDetailsArr ?? []).toHaveLength(0);
    section.querySelector('button').blur();

    section = paint();
    await applyLazyLayers(document);
    expect(loadFragment).toHaveBeenCalledOnce();
    expect(section.textContent).toContain('Variant');
  });

  it('applyLazyLayers: does not wait for the variant image below the first section', async () => {
    window.hlx = { experienceResponse: pznResp('alpha', { contentId: '/fragments/pzn/a' }) };
    document.body.innerHTML = '<main><div class="section" data-section-status="loaded"><p>Hero</p></div>'
      + '<div class="section" data-section-status="loaded" data-pzn="alpha"><p>Default</p></div></main>';
    let img;
    loadFragment.mockImplementation(async () => {
      const m = document.createElement('main');
      m.innerHTML = '<div><img src="/variant.png" loading="lazy" alt=""></div>';
      img = m.querySelector('img');
      return m;
    });

    await applyLazyLayers(document);
    expect(img.getAttribute('loading')).toBe('lazy');
    expect(img.loading).toBeUndefined();
    expect(document.querySelector('[data-pzn="alpha"] img')).toBe(img);
  });

  it('applyLazyLayers: swaps a painted first section anyway if the variant image fails or stalls', async () => {
    window.hlx = { experienceResponse: pznResp('alpha', { contentId: '/fragments/pzn/a' }) };
    const paint = () => {
      document.body.innerHTML = '<main><div class="section" data-section-status="loaded" data-pzn="alpha">'
        + '<p>Default hero</p></div></main>';
      return document.querySelector('[data-pzn="alpha"]');
    };
    let img;
    loadFragment.mockImplementation(async () => {
      const m = document.createElement('main');
      m.innerHTML = '<div><img src="/variant.png" loading="lazy" alt=""></div>';
      img = m.querySelector('img');
      return m;
    });

    let hero = paint();
    let done = applyLazyLayers(document);
    await vi.waitFor(() => expect(img?.loading).toBe('eager'));
    img.dispatchEvent(new Event('error'));
    await done;
    expect(hero.querySelector('img')).toBe(img);

    vi.useFakeTimers();
    try {
      img = null;
      hero = paint();
      done = applyLazyLayers(document);
      await vi.advanceTimersByTimeAsync(0);
      expect(img?.loading).toBe('eager');
      await vi.advanceTimersByTimeAsync(1999);
      expect(hero.textContent).toContain('Default hero');
      await vi.advanceTimersByTimeAsync(1);
      await done;
      expect(hero.querySelector('img')).toBe(img);
    } finally {
      vi.useRealTimers();
    }
  });

  it('applyEagerLayers: still applies the first section before reveal when a page-level decision did not swap the page', async () => {
    setMeta('personalization-id', 'HomeHero');
    window.hlx = {
      experienceResponse: mergeExperience(
        pznResp('HomeHero', { contentId: null }),
        pznResp('alpha', { contentId: '/fragments/pzn/a' }),
      ),
    };
    document.body.innerHTML = '<main><div class="section" data-pzn="alpha"></div></main>';
    await applyEagerLayers(document, false);
    expect(loadFragment).toHaveBeenCalledWith('/fragments/pzn/a');
    expect(window.hlx.experienceFirstSectionHandled).toBe(true);
  });

  it('applyLazyLayers: skips the first section once eager handled it after a page swap', async () => {
    window.hlx = {
      experienceResponse: pznResp('alpha', { contentId: '/fragments/pzn/a' }),
      experienceFirstSectionHandled: true,
    };
    document.body.innerHTML = '<main><div class="section" data-pzn="alpha"></div></main>';
    await applyLazyLayers(document);
    expect(loadFragment).not.toHaveBeenCalled();
  });

  it('applyEagerLayers: pageSwapped ⇒ 2nd call resolves swapped-in slots, merges, applies first section', async () => {
    window.hlx = { experienceResponse: expResp('999') };
    document.body.innerHTML = '<main><div class="section" data-pzn="beta"></div></main>';
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify(pznResp('beta', { contentId: '/fragments/pzn/b' })), {
        status: 200, headers: { 'content-type': 'application/json' },
      }),
    );
    await applyEagerLayers(document, true);
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    expect(window.hlx.experienceResponse.personalisation.beta).toBeTruthy();
    expect(loadFragment).toHaveBeenCalledWith('/fragments/pzn/b');
  });

  it('retains a slow post-swap decision for lazy regions without blocking eager paint', async () => {
    vi.useFakeTimers();
    try {
      window.hlx = { experienceResponse: expResp('999') };
      document.body.innerHTML = '<main>'
        + '<div class="section"></div>'
        + '<div class="section" data-pzn="beta"></div>'
        + '</main>';
      let resolveDecision;
      vi.spyOn(globalThis, 'fetch').mockImplementationOnce((_url, { signal }) => new Promise((resolve, reject) => {
        resolveDecision = () => resolve(new Response(
          JSON.stringify(pznResp('beta', { contentId: '/fragments/pzn/b' })),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ));
        signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      }));

      await applyEagerLayers(document, true);
      await vi.advanceTimersByTimeAsync(3000);
      resolveDecision();
      await window.hlx.experienceSwapResolved;
      await applyLazyLayers(document);

      expect(window.hlx.experienceResponse.personalisation.beta).toBeTruthy();
      expect(loadFragment).toHaveBeenCalledWith('/fragments/pzn/b');
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not report a slow post-swap first-section decision that missed the paint budget', async () => {
    vi.useFakeTimers();
    try {
      window.requestIdleCallback = vi.fn(() => 1);
      window.hlx = { experienceResponse: expResp('999') };
      document.body.innerHTML = '<main><div class="section" data-pzn="beta"></div></main>';
      let resolveDecision;
      vi.spyOn(globalThis, 'fetch').mockImplementationOnce((_url, { signal }) => new Promise((resolve, reject) => {
        resolveDecision = () => resolve(new Response(
          JSON.stringify(pznResp('beta', { contentId: '/fragments/pzn/b' })),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ));
        signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      }));

      let eagerSettled = false;
      const eager = applyEagerLayers(document, true).then(() => { eagerSettled = true; });
      await vi.advanceTimersByTimeAsync(1500);
      expect(eagerSettled).toBe(true);

      await vi.advanceTimersByTimeAsync(1500);
      resolveDecision();
      await window.hlx.experienceSwapResolved;
      await eager;
      prepareExperienceTracking();

      expect(window.hlx.experienceResponse.personalisation.beta).toBeTruthy();
      expect(loadFragment).not.toHaveBeenCalledWith('/fragments/pzn/b');
      expect(window.appVars.pznRecDetailsArr).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('applyLazyLayers: swaps below-the-fold sections', async () => {
    window.hlx = { experienceResponse: pznResp('gamma', { contentId: '/fragments/pzn/g' }) };
    document.body.innerHTML = '<main>'
      + '<div class="section"></div>'
      + '<div class="section" data-pzn="gamma"></div>'
      + '</main>';
    await applyLazyLayers(document);
    expect(loadFragment).toHaveBeenCalledWith('/fragments/pzn/g');
    expect(window.appVars.pznRecDetailsArr[0]).toMatchObject({
      personalization_placement: 'gamma',
      personalization_id: 'offer-1',
    });
  });

  it('flushes a successful late lazy exposure before tracking proceeds', async () => {
    window.requestIdleCallback = vi.fn(() => 1);
    window.hlx = { experienceResponse: pznResp('gamma', { contentId: '/fragments/pzn/g' }) };
    document.body.innerHTML = '<main>'
      + '<div class="section"></div>'
      + '<div class="section" data-pzn="gamma"></div>'
      + '</main>';
    let resolveFragment;
    loadFragment.mockImplementation(() => new Promise((resolve) => {
      resolveFragment = () => {
        const m = document.createElement('main');
        m.innerHTML = '<div>late treatment</div>';
        resolve(m);
      };
    }));

    const tracking = applyLazyExperience(document);
    await new Promise((resolve) => { setTimeout(resolve, 0); });
    resolveFragment();
    await tracking;

    expect(window.appVars.pznRecDetailsArr[0]).toMatchObject({
      personalization_placement: 'gamma',
      personalization_id: 'offer-1',
    });
  });

  it('bounds the tracking wait when lazy application never settles', async () => {
    vi.useFakeTimers();
    try {
      window.hlx = { experienceResponse: pznResp('gamma', { contentId: '/fragments/pzn/g' }) };
      document.body.innerHTML = '<main>'
        + '<div class="section"></div>'
        + '<div class="section" data-pzn="gamma"></div>'
        + '</main>';
      loadFragment.mockImplementation(() => new Promise(() => {}));
      let trackingSettled = false;
      const tracking = applyLazyExperience(document)
        .then(() => { trackingSettled = true; });

      await vi.advanceTimersByTimeAsync(4999);
      expect(trackingSettled).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(trackingSettled).toBe(true);
      expect(window.appVars.pznRecDetailsArr).toEqual([]);
      await tracking;
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not record late decisions for page regions that never rendered', async () => {
    setMeta('personalization-id', 'HomeHero');
    document.body.innerHTML = '<main>'
      + '<div class="section" data-exp="376648"></div>'
      + '<div class="section" data-pzn="gamma"></div>'
      + '</main>';
    window.requestIdleCallback = vi.fn(() => 1);
    const response = mergeExperience(
      mergeExperience(
        pznResp('HomeHero', { contentId: '/fragments/pzn/page' }),
        expResp('376648', { contentId: '/fragments/exp/hero' }),
      ),
      pznResp('gamma', { contentId: '/fragments/pzn/g' }),
    );
    window.hlx = { experienceResponsePromise: Promise.resolve(response) };
    loadFragment.mockImplementation(() => new Promise(() => {}));

    let visualSettled = false;
    applyLazyLayers(document).then(() => { visualSettled = true; });
    await prepareExperienceTracking();
    await new Promise((resolve) => { setTimeout(resolve, 0); });

    expect(window.appVars.pznPageRecDetailsArr).toEqual([]);
    expect(window.appVars.ixpDetailsArr).toEqual([]);
    expect(window.appVars.pznRecDetailsArr).toEqual([]);
    expect(loadFragment).toHaveBeenCalledWith('/fragments/exp/hero');
    expect(loadFragment).toHaveBeenCalledWith('/fragments/pzn/g');
    expect(visualSettled).toBe(false);
  });

  it('uses decisions merged while lazy layers wait for a swapped page', async () => {
    let finishSwap;
    window.hlx = {
      experienceResponse: expResp('999', { contentId: null }),
      experienceSwapResolved: new Promise((resolve) => { finishSwap = resolve; }),
    };
    document.body.innerHTML = '<main>'
      + '<div class="section"></div>'
      + '<div class="section" data-pzn="gamma"></div>'
      + '</main>';

    const lazy = applyLazyLayers(document);
    window.hlx.experienceResponse = mergeExperience(
      window.hlx.experienceResponse,
      pznResp('gamma', { contentId: '/fragments/pzn/g' }),
    );
    finishSwap();
    await lazy;

    expect(loadFragment).toHaveBeenCalledWith('/fragments/pzn/g');
  });

  it('preserves the eager visual budget without reporting an unrendered late decision', async () => {
    vi.useFakeTimers();
    try {
      document.body.innerHTML = '<main><div class="section" data-pzn="gamma"></div></main>';
      window.requestIdleCallback = vi.fn(() => 1);
      let resolveDecision;
      vi.spyOn(globalThis, 'fetch').mockImplementationOnce((_url, { signal }) => new Promise((resolve, reject) => {
        resolveDecision = resolve;
        signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      }));

      const eager = applyPageExperience(document);
      await vi.advanceTimersByTimeAsync(1500);
      expect(await eager).toBe(false);

      resolveDecision(new Response(JSON.stringify(pznResp('gamma', { contentId: null })), {
        status: 200, headers: { 'content-type': 'application/json' },
      }));
      await prepareExperienceTracking();

      expect(window.appVars.pznRecDetailsArr).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('aborts a stalled page fragment at the eager visual deadline', async () => {
    vi.useFakeTimers();
    let resolveFragment;
    try {
      setMeta('personalization-id', 'HomeHero');
      document.body.innerHTML = '<main><p>Baseline</p></main>';
      vi.spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(new Response(
          JSON.stringify(pznResp('HomeHero', { contentId: '/fragments/pzn/page' })),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ))
        .mockImplementationOnce((_url, { signal }) => new Promise((resolve, reject) => {
          resolveFragment = resolve;
          signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
        }));

      let settled = false;
      let result;
      const eager = applyPageExperience(document).then((value) => {
        settled = true;
        result = value;
      });
      await vi.advanceTimersByTimeAsync(1500);

      expect(settled).toBe(true);
      expect(result).toBe(false);
      expect(document.querySelector('main').textContent).toContain('Baseline');
      await eager;
    } finally {
      resolveFragment?.(new Response('<p>Late</p>', { status: 200 }));
      await vi.runAllTimersAsync();
      vi.useRealTimers();
    }
  });

  it('applyLazyLayers: no-op without a cached response', async () => {
    window.hlx = {};
    await expect(applyLazyLayers(document)).resolves.toBeUndefined();
  });
});

describe('buildPerfPayload', () => {
  const measure = (name, duration) => ({ name, duration });
  const resource = (startTime, requestStart, responseStart, responseEnd) => ({
    startTime, requestStart, responseStart, responseEnd,
  });

  it('flattens measures, orchestrator calls, paint and nav timing into Splunk-friendly keys', () => {
    const payload = buildPerfPayload({
      measures: [
        measure('exp:eager-decision', 412.34),
        measure('exp:page-swap', 88.06),
        measure('exp:first-section-swap', 51.9),
        measure('exp:eager-total', 640.21),
        measure('exp:lazy-layers', 120.55),
        { ...measure('consent:stack', 144.44), startTime: 700 },
        { ...measure('consent:settle', 50.04), startTime: 844.44 },
        { ...measure('consent:total', 194.48), startTime: 700 },
      ],
      layoutShifts: [{
        startTime: 750,
        value: 0.0123,
        hadRecentInput: false,
        sources: [{ node: document.createElement('main') }],
      }],
      orchestrator: [resource(10, 12, 400.2, 422.5), resource(900, 902, 1100, 1150)],
      lcp: { startTime: 1234.56 },
      fcp: { startTime: 800.12 },
      nav: { responseStart: 55.5, domContentLoadedEventEnd: 700.7, loadEventEnd: 1500.9 },
    });
    expect(payload).toMatchObject({
      event: 'experience-perf',
      eagerDecisionMs: 412.3,
      pageSwapMs: 88.1,
      firstSectionSwapMs: 51.9,
      eagerTotalMs: 640.2,
      lazyLayersMs: 120.6,
      consentStackMs: 144.4,
      consentSettleMs: 50,
      consentTotalMs: 194.5,
      cls: 0.0123,
      consentWindowShift: 0.0123,
      orchestratorCalls: 2,
      orchestratorMs: 412.5,
      orchestratorTtfbMs: 388.2,
      orchestrator2Ms: 250,
      orchestrator2TtfbMs: 198,
      lcpMs: 1234.6,
      fcpMs: 800.1,
      ttfbMs: 55.5,
      domContentLoadedMs: 700.7,
      loadMs: 1500.9,
    });
  });

  it('includes page details', () => {
    document.head.innerHTML = `
      <meta name="template" content="blog-page">
      <meta name="experiment-id" content="42">
      <meta name="personalization-id" content="hero-slot">
    `;
    document.documentElement.lang = 'en';
    const payload = buildPerfPayload({});
    expect(payload.pageUrl).toBe(window.location.href);
    expect(payload.pagePath).toBe(window.location.pathname);
    expect(payload.pageTemplate).toBe('blog-page');
    expect(payload.pageExperimentId).toBe('42');
    expect(payload.pagePersonalizationId).toBe('hero-slot');
    expect(payload.pageLocale).toBe('en');
    expect(payload.viewportWidth).toBe(window.innerWidth);
  });

  it('omits absent metrics instead of sending nulls/zeros', () => {
    document.head.innerHTML = '';
    const payload = buildPerfPayload({
      nav: { responseStart: 40, domContentLoadedEventEnd: 300, loadEventEnd: 0 },
    });
    expect(payload.orchestratorCalls).toBe(0);
    expect(payload).not.toHaveProperty('orchestratorMs');
    expect(payload).not.toHaveProperty('lcpMs');
    expect(payload).not.toHaveProperty('fcpMs');
    expect(payload).not.toHaveProperty('loadMs'); // loadEventEnd 0 = not fired yet
    expect(payload).not.toHaveProperty('pageTemplate');
    expect(payload).not.toHaveProperty('pageExperimentId');
    expect(payload.ttfbMs).toBe(40);
    expect(payload.domContentLoadedMs).toBe(300);
  });

  it('includes intuit_tid and failure details from callMeta', () => {
    const payload = buildPerfPayload({
      callMeta: [
        { intuitTid: 'tid-aaa', ok: true, status: 200 },
        {
          intuitTid: 'tid-bbb', ok: false, status: 504, reason: 'http-error',
        },
      ],
    });
    expect(payload).toMatchObject({
      orchestratorIntuitTid: 'tid-aaa',
      orchestrator2IntuitTid: 'tid-bbb',
      orchestrator2Ok: false,
      orchestrator2Status: 504,
      orchestrator2Reason: 'http-error',
    });
    expect(payload).not.toHaveProperty('orchestratorOk');
  });
});

describe('layout-shift attribution', () => {
  it('separates direct OneTrust sources from shifts correlated with the consent window', () => {
    const banner = document.createElement('div');
    banner.id = 'onetrust-banner-sdk';
    const bannerButton = document.createElement('button');
    banner.append(bannerButton);
    const hero = document.createElement('main');
    hero.className = 'hero authored-copy';
    hero.textContent = 'Never include this text in telemetry';

    const summary = summarizeLayoutShifts([
      {
        startTime: 100,
        value: 0.01,
        hadRecentInput: false,
        sources: [{ node: bannerButton }],
      },
      {
        startTime: 150,
        value: 0.02,
        hadRecentInput: false,
        sources: [{ node: hero }],
      },
      {
        startTime: 160,
        value: 0.5,
        hadRecentInput: true,
        sources: [{ node: hero }],
      },
    ], [{ name: 'consent:total', startTime: 90, duration: 100 }]);

    expect(summary).toMatchObject({
      cls: 0.03,
      layoutShiftCount: 2,
      onetrustDirectShift: 0.01,
      consentWindowShift: 0.03,
      topLayoutShiftSource: 'main.hero.authored-copy',
      topLayoutShiftSourceScore: 0.02,
    });
    expect(JSON.stringify(summary)).not.toContain(hero.textContent);
  });

  it('uses the maximum CLS session window and starts a new window at a one-second gap', () => {
    const summary = summarizeLayoutShifts([
      {
        startTime: 10, value: 0.04, hadRecentInput: false, sources: [],
      },
      {
        startTime: 1010, value: 0.05, hadRecentInput: false, sources: [],
      },
    ]);
    expect(summary.cls).toBe(0.05);
  });
});

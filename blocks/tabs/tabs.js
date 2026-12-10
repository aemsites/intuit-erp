import { BP_TABLET, BP_DESKTOP } from '../../scripts/breakpoints.js';
import { slug } from '../../scripts/tracking.js';
import { decorateVideo, isMp4Link } from '../../scripts/media-video.js';

const CITE_PREFIX = /^<cite>\s*/i;
const BLOCKISH = 'picture, img, h2, h3, h4, h5, h6, p, ul, ol, blockquote';

function flattenCell(cell) {
  if (!cell) return;
  for (let guard = 0; guard < 50; guard += 1) {
    const bad = [...cell.querySelectorAll('p')].find((p) => p.querySelector(BLOCKISH));
    if (!bad) break;
    bad.replaceWith(...bad.childNodes);
  }
}

function isLinkOnly(el) {
  if (el.tagName === 'A') return true;
  if (el.tagName !== 'P') return false;
  const links = el.querySelectorAll('a');
  return links.length === 1 && el.textContent.trim() === links[0].textContent.trim();
}

function extractLabel(cell) {
  const icon = cell ? cell.querySelector('.icon, img') : null;
  const label = cell ? cell.textContent.replace(/:[a-z0-9-]+:/gi, '').trim() : '';
  return { icon, label };
}

export function parseContent(cell) {
  flattenCell(cell);
  const nodes = cell ? [...cell.children] : [];

  const quote = nodes.find((el) => el.tagName === 'BLOCKQUOTE') || null;
  // Authored position of the quote among top-level cell children, used below to
  // keep the CTA link on whichever side of the quote it was authored on, instead
  // of forcing a single fixed order once the CTA is lifted out of bodyNodes.
  const quoteIndex = quote ? nodes.indexOf(quote) : -1;
  const citeParagraph = nodes.find((el) => el.tagName === 'P' && CITE_PREFIX.test(el.textContent.trim()));
  const citeEl = cell ? cell.querySelector('cite') : null;
  let attribution = null;
  if (citeEl) attribution = citeEl.textContent.trim();
  else if (citeParagraph) attribution = citeParagraph.textContent.trim().replace(CITE_PREFIX, '');

  const rest = nodes.filter((el) => el !== quote && el !== citeParagraph && el.tagName !== 'CITE');
  const heading = rest.find((el) => /^H[1-6]$/.test(el.tagName)) || null;
  const headingTag = heading ? heading.tagName.toLowerCase() : 'h3';
  const headingIndex = heading ? rest.indexOf(heading) : -1;

  let media = null;
  let eyebrow = null;
  let cta = null;
  let ctaBeforeQuote = true;
  const bodyNodes = [];
  // extra pictures, rendered only by .industry, .questions and .blueberry
  const extraMedia = [];
  // `.mp4` links, the panel video (horizontal variants)
  const videoLinks = [];

  rest.forEach((el, i) => {
    if (el === heading) return;
    const mp4 = (el.matches('a') ? [el] : [...el.querySelectorAll('a[href]')]).filter(isMp4Link);
    if (mp4.length) {
      videoLinks.push(...mp4);
      if (!el.querySelector('picture, img')) return;
    }
    const pic = el.matches('picture, img') ? el : el.querySelector('picture, img');
    if (pic && !media) { media = pic.closest('picture') || pic; return; }
    if (pic) { extraMedia.push(pic.closest('picture') || pic); return; }
    if (isLinkOnly(el)) {
      const link = el.tagName === 'A' ? el : el.querySelector('a');
      cta = { href: link.getAttribute('href'), text: link.textContent.trim() };
      if (quoteIndex !== -1) ctaBeforeQuote = nodes.indexOf(el) < quoteIndex;
      return;
    }
    if (!el.textContent.trim()) return;
    if (el.tagName === 'P' && headingIndex !== -1 && i < headingIndex && !eyebrow) {
      eyebrow = el;
      return;
    }
    bodyNodes.push(el);
  });

  return {
    media,
    extraMedia,
    videoLinks,
    eyebrow,
    heading,
    headingTag,
    bodyNodes,
    cta,
    ctaBeforeQuote,
    quote,
    attribution,
  };
}

// optional `logo: <color>, quote: <color>` line in the label cell (.questions)
const TILE_TOKEN = /^\s*(?:logo|quote)\s*:/i;

function extractTiles(cell) {
  const tiles = {};
  if (!cell) return tiles;
  [...cell.querySelectorAll('p')].filter((p) => TILE_TOKEN.test(p.textContent)).forEach((p) => {
    p.textContent.split(/[,;]/).forEach((pair) => {
      const [key, value] = pair.split(':').map((s) => s && s.trim().toLowerCase());
      if ((key === 'logo' || key === 'quote') && value) tiles[key] = value.replace(/\s+/g, '-');
    });
    p.remove();
  });
  return tiles;
}

// optional `open: true` line in the label cell marks the tab shown open on load (all variants);
// any `open: <value>` line is stripped from the label, only true/yes opens the tab
const OPEN_TOKEN = /^\s*open\s*:\s*(\S*)\s*$/i;

function extractOpen(cell) {
  if (!cell) return false;
  let open = false;
  [...cell.querySelectorAll('p')].forEach((p) => {
    const match = OPEN_TOKEN.exec(p.textContent);
    if (!match) return;
    if (/^(true|yes)$/i.test(match[1])) open = true;
    p.remove();
  });
  return open;
}

export function parseItems(block) {
  return [...block.children].map((row) => {
    const cells = [...row.children];
    const tiles = extractTiles(cells[0]);
    const open = extractOpen(cells[0]);
    return {
      ...extractLabel(cells[0]), ...parseContent(cells[1]), tiles, open,
    };
  });
}

// first item authored `open: true`, else the first tab
export function defaultIndex(items) {
  const idx = items.findIndex((item) => item.open);
  return idx === -1 ? 0 : idx;
}

function appendBody(container, bodyNodes, className) {
  bodyNodes.forEach((el) => {
    const node = el.cloneNode(true);
    node.classList.add(className);
    container.append(node);
  });
}

function buildHeading(item, tag, className) {
  const h = document.createElement(tag);
  h.className = className;
  h.innerHTML = item.heading.innerHTML;
  return h;
}

function buildEyebrow(item, className) {
  const p = document.createElement('p');
  p.className = className;
  p.innerHTML = item.eyebrow.innerHTML;
  return p;
}

function buildCta(item, className) {
  const a = document.createElement('a');
  a.className = className;
  a.href = item.cta.href;
  a.textContent = item.cta.text;
  const identity = [slug(item.label), slug(item.cta.text)].filter(Boolean).join('-');
  if (identity) a.dataset.trackId = `tabs:${identity}`;
  return a;
}

// `cta`, when supplied, is appended inside the figure after the attribution.
// The source site treats a link authored after the quote as part of the
// quotation itself — it sits within the quote's tinted panel, below the cite,
// sharing its left rule — rather than as a sibling block underneath it.
function buildQuote(item, className, cta = null) {
  const fig = document.createElement('figure');
  fig.className = className;
  const bq = document.createElement('blockquote');
  bq.innerHTML = item.quote.innerHTML;
  fig.append(bq);
  if (item.attribution) {
    const cite = document.createElement('cite');
    cite.textContent = item.attribution;
    fig.append(cite);
  }
  if (cta) fig.append(cta);
  return fig;
}

// Renders the CTA link and the quote in the order they were authored relative
// to each other (tracked as `ctaBeforeQuote` in parseContent), rather than a
// single hardcoded order that would misplace either one depending on how a
// given panel was authored.
//
// A CTA authored *after* the quote belongs to the quotation and is rendered
// inside the figure, below the attribution, matching the source site. Authored
// before, it stays a sibling ahead of the quote. With no quote to anchor it,
// the CTA is simply appended.
function appendCtaAndQuote(container, item, ctaClass, quoteClass) {
  const cta = item.cta ? buildCta(item, ctaClass) : null;
  if (!item.quote) {
    if (cta) container.append(cta);
    return;
  }
  const ctaInsideQuote = cta && !item.ctaBeforeQuote;
  if (cta && !ctaInsideQuote) container.append(cta);
  container.append(buildQuote(item, quoteClass, ctaInsideQuote ? cta : null));
}

function fillCopy(item, copy, cls) {
  if (item.eyebrow) copy.append(buildEyebrow(item, cls.eyebrow));
  if (item.heading) copy.append(buildHeading(item, item.headingTag, cls.heading));
  appendBody(copy, item.bodyNodes, cls.body);
  appendCtaAndQuote(copy, item, cls.cta, cls.quote);
}

/* ---- base (unclassed): horizontal tablist, crossfade + directional media slide -- */

const HORIZONTAL_CLASSES = {
  eyebrow: 'eyebrow', heading: 'tab-h3', body: 'tab-body', cta: 'tab-cta button', quote: 'tab-quote',
};

function buildHorizontalPanel(item, index) {
  const panel = document.createElement('div');
  panel.className = index === 0 ? 'tab-panel is-active' : 'tab-panel';
  panel.id = `tab-panel-${index}`;

  const media = document.createElement('div');
  media.className = 'tab-media';
  const mediaInner = document.createElement('div');
  mediaInner.className = 'tab-media-inner';
  if (item.media) mediaInner.append(item.media);
  mediaInner.append(...item.videoLinks);
  media.append(mediaInner);

  const copy = document.createElement('div');
  copy.className = 'tab-copy';
  fillCopy(item, copy, HORIZONTAL_CLASSES);

  panel.append(media, copy);
  return panel;
}

function renderHorizontalTabs(block, items) {
  const panels = items.map(buildHorizontalPanel);

  const tablist = document.createElement('div');
  tablist.className = 'tabs';
  tablist.setAttribute('role', 'tablist');

  const tabButtons = items.map((item, i) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = i === 0 ? 'tab active' : 'tab';
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-selected', i === 0 ? 'true' : 'false');
    btn.setAttribute('aria-controls', panels[i].id);
    if (item.icon) {
      item.icon.classList.add('tab-icon');
      btn.append(item.icon);
    }
    btn.append(document.createTextNode(item.label));
    return btn;
  });
  tablist.append(...tabButtons);

  const panelWrap = document.createElement('div');
  panelWrap.className = 'tab-panel-wrap';
  panelWrap.append(...panels);

  const tabBar = document.createElement('div');
  tabBar.className = 'tab-bar';
  const prevBtn = document.createElement('button');
  prevBtn.type = 'button';
  prevBtn.className = 'tab-nav tab-nav-prev';
  prevBtn.setAttribute('aria-label', 'Previous tab');
  const nextBtn = document.createElement('button');
  nextBtn.type = 'button';
  nextBtn.className = 'tab-nav tab-nav-next';
  nextBtn.setAttribute('aria-label', 'Next tab');
  tabBar.append(prevBtn, tablist, nextBtn);

  const activeIndex = () => tabButtons.findIndex((b) => b.classList.contains('active'));

  const updateArrows = () => {
    const max = tablist.scrollWidth - tablist.clientWidth - 1;
    tabBar.classList.toggle('tabs-fit', max <= 0);
    prevBtn.disabled = tablist.scrollLeft <= 0;
    nextBtn.disabled = tablist.scrollLeft >= max;
  };

  // .horizontal.ies below 768px stacks every panel, so the strip acts as an index;
  // .sticky keeps real tabs there instead: sticky strip, active panel only
  const horizontalIes = block.classList.contains('horizontal') && block.classList.contains('ies');
  const sticky = horizontalIes && block.classList.contains('sticky');
  const stacked = horizontalIes && !sticky;
  const mqStack = window.matchMedia('(width < 768px)');

  const syncHeight = () => {
    // collapse first: absolutely positioned panels can't report less than the wrapper height
    panelWrap.style.height = '0px';
    const heights = panels.map((p) => p.scrollHeight);
    panelWrap.style.height = `${Math.max(...heights, 0)}px`;
  };

  // only the active panel's video plays, unless panels are stacked
  const videoUpdates = panels.map((panel) => decorateVideo(panel.querySelector('.tab-media-inner'), {
    isActive: () => panel.classList.contains('is-active') || (stacked && mqStack.matches),
  }));
  const updateVideos = () => videoUpdates.forEach((update) => update());
  mqStack.addEventListener('change', updateVideos);

  const select = (idx, { scroll = true } = {}) => {
    tabButtons.forEach((b, i) => {
      b.classList.toggle('active', i === idx);
      b.setAttribute('aria-selected', i === idx ? 'true' : 'false');
    });
    panels.forEach((p, i) => {
      p.classList.toggle('is-active', i === idx);
      p.classList.toggle('is-before', i < idx);
      p.classList.toggle('is-after', i > idx);
    });
    updateVideos();
    if (scroll) tabButtons[idx].scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  };
  // no scrollIntoView on load, it would jump the page to the block
  select(defaultIndex(items), { scroll: false });

  prevBtn.addEventListener('click', () => select(Math.max(0, activeIndex() - 1)));
  nextBtn.addEventListener('click', () => select(Math.min(tabButtons.length - 1, activeIndex() + 1)));
  tablist.addEventListener('scroll', updateArrows, { passive: true });
  window.addEventListener('resize', updateArrows);

  let spyLock = 0;

  tablist.addEventListener('click', (e) => {
    const target = e.target.closest('.tab');
    if (!target) return;
    const idx = tabButtons.indexOf(target);
    select(idx);
    if (stacked && mqStack.matches) {
      spyLock = Date.now() + 900;
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      panels[idx].scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
    } else if (sticky && mqStack.matches) {
      // a shorter tab can leave the view past its end: bring it back under the stuck strip
      const stuckAt = parseFloat(getComputedStyle(tabBar).top) || 0;
      const offset = panelWrap.getBoundingClientRect().top - tabBar.offsetHeight - stuckAt;
      if (offset < 0) window.scrollBy({ top: offset });
    }
  });

  if (stacked && 'IntersectionObserver' in window) {
    const spy = new IntersectionObserver((entries) => {
      if (!mqStack.matches || Date.now() < spyLock) return;
      entries.filter((en) => en.isIntersecting).forEach((en) => {
        const idx = panels.indexOf(en.target);
        if (idx === -1 || idx === activeIndex()) return;
        select(idx, { scroll: false });
        tablist.scrollTo({ left: tabButtons[idx].offsetLeft - 20, behavior: 'smooth' });
      });
    }, { rootMargin: '-30% 0px -60% 0px' });
    panels.forEach((panel) => spy.observe(panel));
  }

  const refresh = () => {
    syncHeight();
    updateArrows();
  };
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(refresh);
    panels.forEach((p) => ro.observe(p));
    ro.observe(tablist);
  }
  panelWrap.querySelectorAll('img').forEach((img) => {
    if (img.complete) return;
    img.addEventListener('load', syncHeight, { once: true });
  });
  window.addEventListener('resize', syncHeight);

  block.replaceChildren(tabBar, panelWrap);
  refresh();
  requestAnimationFrame(refresh);
}

/* ---- .pill: vertical pill rail, true ARIA tablist ------------------------- */

const PILL_CLASSES = {
  heading: 'vt-heading', body: 'vt-body', cta: 'vt-cta button', quote: 'vt-quote', eyebrow: 'eyebrow',
};

function buildPillTab(item, index) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'vt-tab';
  btn.id = `vt-tab-${index}`;
  btn.setAttribute('role', 'tab');
  btn.setAttribute('aria-selected', index === 0 ? 'true' : 'false');
  btn.tabIndex = index === 0 ? 0 : -1;

  if (item.icon) {
    item.icon.className = 'vt-tab-icon';
    btn.append(item.icon);
  }

  const label = document.createElement('span');
  label.className = 'vt-tab-label';
  label.textContent = item.label;
  btn.append(label);

  const chevron = document.createElement('span');
  chevron.className = 'vt-tab-chevron';
  chevron.setAttribute('aria-hidden', 'true');
  chevron.innerHTML = '<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M9 6l6 6-6 6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  btn.append(chevron);

  return btn;
}

function buildPillPanel(item, index) {
  const panel = document.createElement('div');
  panel.className = index === 0 ? 'vt-panel is-active' : 'vt-panel';
  panel.id = `vt-panel-${index}`;
  panel.setAttribute('role', 'tabpanel');
  panel.setAttribute('aria-labelledby', `vt-tab-${index}`);
  panel.tabIndex = 0;

  if (item.media) {
    const wrap = document.createElement('div');
    wrap.className = 'vt-media';
    wrap.append(item.media);
    panel.append(wrap);
  }

  const copy = document.createElement('div');
  copy.className = 'vt-copy';
  fillCopy(item, copy, PILL_CLASSES);
  panel.append(copy);
  return panel;
}

function renderPillTabs(block, items) {
  const tabs = items.map(buildPillTab);
  const panels = items.map(buildPillPanel);
  tabs.forEach((tab, i) => tab.setAttribute('aria-controls', panels[i].id));

  const nav = document.createElement('div');
  nav.className = 'vt-nav';
  nav.setAttribute('role', 'tablist');
  nav.setAttribute('aria-orientation', 'vertical');
  nav.append(...tabs);

  const panelsWrap = document.createElement('div');
  panelsWrap.className = 'vt-panels';
  panelsWrap.append(...panels);

  const activate = (index) => {
    tabs.forEach((tab, i) => {
      tab.setAttribute('aria-selected', i === index ? 'true' : 'false');
      tab.tabIndex = i === index ? 0 : -1;
    });
    panels.forEach((panel, i) => panel.classList.toggle('is-active', i === index));
  };

  nav.addEventListener('click', (e) => {
    const btn = e.target.closest('.vt-tab');
    if (!btn) return;
    const idx = tabs.indexOf(btn);
    if (idx !== -1) activate(idx);
  });

  nav.addEventListener('keydown', (e) => {
    const current = tabs.indexOf(document.activeElement);
    if (current === -1) return;
    let next = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (current + 1) % tabs.length;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (current - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = tabs.length - 1;
    if (next === null) return;
    e.preventDefault();
    activate(next);
    tabs[next].focus();
  });

  activate(defaultIndex(items));
  block.replaceChildren(nav, panelsWrap);
}

/* ---- .vertical: disclosure accordion, shared media column ----------------- */

const VERTICAL_STACKED_QUERY = `(width < ${BP_TABLET}px)`;
// .vertical.ies keeps the stacked list through tablet, accordion from desktop up
const IES_STACKED_QUERY = `(width < ${BP_DESKTOP}px)`;

function renderVerticalAccordion(block, items) {
  const acc = document.createElement('div');
  acc.className = 'vt-acc';

  const mediaCol = document.createElement('div');
  mediaCol.className = 'vt-media-col';

  const headers = [];
  const regions = [];
  const medias = [];
  const initialIndex = defaultIndex(items);

  items.forEach((item, i) => {
    const open = i === initialIndex;

    const wrap = document.createElement('div');
    wrap.className = open ? 'vt-item is-open' : 'vt-item';

    const header = document.createElement('button');
    header.type = 'button';
    header.className = 'vt-tab';
    header.id = `vt-acc-${i}`;
    header.setAttribute('aria-expanded', open ? 'true' : 'false');
    header.setAttribute('aria-controls', `vt-region-${i}`);
    if (item.icon) {
      item.icon.className = 'vt-tab-icon';
      header.append(item.icon);
    }
    const label = document.createElement('span');
    label.className = 'vt-tab-label';
    label.textContent = item.label;
    header.append(label);

    const region = document.createElement('div');
    region.className = 'vt-region';
    region.id = `vt-region-${i}`;
    region.setAttribute('role', 'region');
    region.setAttribute('aria-labelledby', `vt-acc-${i}`);
    region.hidden = !open;
    if (item.eyebrow) region.append(buildEyebrow(item, 'eyebrow'));
    appendBody(region, item.bodyNodes, 'vt-body');
    appendCtaAndQuote(region, item, 'vt-cta button', 'vt-quote');

    wrap.append(header, region);

    if (item.media) {
      const itemMedia = document.createElement('div');
      itemMedia.className = 'vt-item-media';
      // optional 2nd picture = mobile/tablet image for the stacked layout
      const [mobilePic] = item.extraMedia;
      if (mobilePic) itemMedia.classList.add('has-mobile-pic');
      itemMedia.append((mobilePic || item.media).cloneNode(true));
      region.append(itemMedia);
    }

    acc.append(wrap);

    const mw = document.createElement('div');
    mw.className = open ? 'vt-media is-active' : 'vt-media';
    if (item.media) mw.append(item.media);
    mediaCol.append(mw);

    headers.push(header);
    regions.push(region);
    medias.push(mw);
  });

  const wraps = [...acc.children];
  let openIndex = initialIndex;

  const setOpen = (index) => {
    openIndex = index;
    wraps.forEach((w, i) => w.classList.toggle('is-open', i === index));
    headers.forEach((h, i) => h.setAttribute('aria-expanded', i === index ? 'true' : 'false'));
    regions.forEach((r, i) => { r.hidden = i !== index; });
    medias.forEach((m, i) => m.classList.toggle('is-active', i === index));
  };

  const mq = window.matchMedia(block.classList.contains('ies') ? IES_STACKED_QUERY : VERTICAL_STACKED_QUERY);

  const applyMode = () => {
    const stacked = mq.matches;
    acc.classList.toggle('is-stacked', stacked);
    if (stacked) {
      regions.forEach((r) => { r.hidden = false; });
      headers.forEach((h) => {
        h.removeAttribute('aria-expanded');
        h.removeAttribute('aria-controls');
        h.disabled = true;
      });
    } else {
      headers.forEach((h, i) => {
        h.setAttribute('aria-controls', regions[i].id);
        h.disabled = false;
      });
      setOpen(openIndex);
    }
  };

  applyMode();
  mq.addEventListener('change', applyMode);

  acc.addEventListener('click', (e) => {
    if (mq.matches) return;
    const header = e.target.closest('.vt-tab');
    if (!header) return;
    const idx = headers.indexOf(header);
    if (idx !== -1) setOpen(idx);
  });

  acc.addEventListener('keydown', (e) => {
    const current = headers.indexOf(document.activeElement);
    if (current === -1) return;
    let next = null;
    if (e.key === 'ArrowDown') next = (current + 1) % headers.length;
    else if (e.key === 'ArrowUp') next = (current - 1 + headers.length) % headers.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = headers.length - 1;
    if (next === null) return;
    e.preventDefault();
    headers[next].focus();
  });

  block.replaceChildren(acc, mediaCol);
}

/* ---- .vertical-panel: dark rail (desktop) / accordion (mobile), full panel per item -- */

const VP_DESKTOP_QUERY = `(min-width: ${BP_DESKTOP}px)`;

function buildVpTab(item, index) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'it-tab';
  btn.id = `it-tab-${index}`;
  btn.setAttribute('aria-expanded', index === 0 ? 'true' : 'false');
  btn.tabIndex = index === 0 ? 0 : -1;

  if (item.icon) btn.append(item.icon);

  const label = document.createElement('span');
  label.className = 'it-tab-label';
  label.textContent = item.label;
  btn.append(label);

  const chevron = document.createElement('span');
  chevron.className = 'it-chevron';
  chevron.setAttribute('aria-hidden', 'true');
  chevron.innerHTML = '<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M6 9l6 6 6-6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  btn.append(chevron);

  return btn;
}

function buildVpPanel(item, index, { multiMedia = false } = {}) {
  const panel = document.createElement('div');
  panel.className = index === 0 ? 'it-panel is-active' : 'it-panel';
  panel.id = `it-panel-${index}`;
  panel.setAttribute('role', 'region');
  panel.setAttribute('aria-labelledby', `it-tab-${index}`);

  const copy = document.createElement('div');
  copy.className = 'it-copy';
  if (item.eyebrow) copy.append(buildEyebrow(item, 'eyebrow'));
  if (item.heading) copy.append(buildHeading(item, item.headingTag, 'it-heading'));

  // The quote (if present) is always rendered as a panel-level block after
  // `.it-copy`/`.it-media`, not inside `.it-copy-body`. The CTA link has no
  // fixed home: it stays with the body copy unless it was authored after the
  // quote, in which case it renders inside the quote figure, below the
  // attribution, which is how the source site presents it.
  const cta = item.cta ? buildCta(item, 'it-cta') : null;
  const ctaInsideQuote = !!cta && !!item.quote && !item.ctaBeforeQuote;

  const copyBody = document.createElement('div');
  copyBody.className = 'it-copy-body';
  appendBody(copyBody, item.bodyNodes, 'it-body');
  if (cta && !ctaInsideQuote) copyBody.append(cta);
  copy.append(copyBody);
  panel.append(copy);

  if (item.media) {
    const wrap = document.createElement('div');
    wrap.className = 'it-media';
    wrap.append(item.media);
    if (multiMedia && item.extraMedia?.length) wrap.append(...item.extraMedia);
    panel.append(wrap);
  }

  if (item.quote) panel.append(buildQuote(item, 'it-quote', ctaInsideQuote ? cta : null));

  return panel;
}

// bold the name in a "Name, Role" attribution (.questions, .blueberry)
function boldCiteName(panel) {
  const cite = panel.querySelector('.it-quote cite');
  const comma = cite ? cite.textContent.indexOf(',') : -1;
  if (comma > 0) {
    const name = document.createElement('strong');
    name.textContent = cite.textContent.slice(0, comma + 1);
    const role = cite.textContent.slice(comma + 1);
    cite.replaceChildren(name, role);
  }
}

// .questions: a lone picture is the photo; with two, the first is the logo
const QUESTION_TILE_COLORS = ['blue', 'navy', 'brown', 'pink', 'light-blue', 'gray', 'wintermint', 'white'];

function decorateQuestionTiles(panel, item) {
  const pics = [...panel.querySelectorAll('.it-media picture, .it-media > img')];
  const photo = pics.length ? pics[pics.length - 1] : null;
  const logo = pics.length > 1 ? pics[0] : null;
  if (photo) photo.classList.add('it-photo');
  if (logo) logo.classList.add('it-logo');
  panel.classList.toggle('no-logo', !logo);

  const targets = { logo, quote: panel.querySelector('.it-quote') };
  Object.entries(targets).forEach(([key, el]) => {
    const color = item.tiles?.[key];
    if (el && QUESTION_TILE_COLORS.includes(color)) el.classList.add(`tile-${color}`);
  });

  boldCiteName(panel);
}

const isVpDesktop = () => !!(window.matchMedia && window.matchMedia(VP_DESKTOP_QUERY).matches);

function activateVp(tabs, panels, index, focusIndex = index) {
  const roving = index === -1 ? focusIndex : index;
  tabs.forEach((tab, i) => {
    tab.setAttribute('aria-expanded', i === index ? 'true' : 'false');
    tab.tabIndex = i === roving ? 0 : -1;
  });
  panels.forEach((panel, i) => panel.classList.toggle('is-active', i === index));
}

// mobile accordion: once a tab opens, bring it below the fixed header when the
// tab or its panel ends up outside the viewport (e.g. a panel above it collapsed)
function revealVpTab(tab, panel) {
  const navHeight = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--nav-height')) || 0;
  const offset = navHeight + 8;
  const { top } = tab.getBoundingClientRect();
  const { bottom } = panel.getBoundingClientRect();
  if (top >= offset && bottom <= window.innerHeight) return;
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  window.scrollTo({ top: window.scrollY + top - offset, behavior: reduce ? 'auto' : 'smooth' });
}

function renderVerticalPanel(block, items) {
  const tabs = items.map(buildVpTab);
  const multiMedia = ['industry', 'questions', 'blueberry'].some((v) => block.classList.contains(v));
  const panels = items.map((item, i) => buildVpPanel(item, i, { multiMedia }));
  if (block.classList.contains('questions')) panels.forEach((p, i) => decorateQuestionTiles(p, items[i]));
  if (block.classList.contains('blueberry')) panels.forEach(boldCiteName);
  tabs.forEach((tab, i) => tab.setAttribute('aria-controls', panels[i].id));

  const nav = document.createElement('div');
  nav.className = 'it-nav';
  items.forEach((_, i) => {
    const itemEl = document.createElement('div');
    itemEl.className = 'it-item';
    itemEl.append(tabs[i], panels[i]);
    nav.append(itemEl);
  });

  function syncHeight() {
    if (!isVpDesktop()) { block.style.minHeight = ''; return; }
    const active = panels.find((p) => p.classList.contains('is-active'));
    if (active) block.style.minHeight = `${active.offsetHeight}px`;
  }

  nav.addEventListener('click', (e) => {
    const btn = e.target.closest('.it-tab');
    if (!btn) return;
    const idx = tabs.indexOf(btn);
    if (idx === -1) return;
    const mobile = !isVpDesktop();
    const collapse = mobile && btn.getAttribute('aria-expanded') === 'true';
    activateVp(tabs, panels, collapse ? -1 : idx, idx);
    syncHeight();
    if (mobile && !collapse) requestAnimationFrame(() => revealVpTab(btn, panels[idx]));
  });

  nav.addEventListener('keydown', (e) => {
    const current = tabs.indexOf(document.activeElement);
    if (current === -1) return;
    let next = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (current + 1) % tabs.length;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (current - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = tabs.length - 1;
    if (next === null) return;
    e.preventDefault();
    activateVp(tabs, panels, next);
    tabs[next].focus();
    syncHeight();
  });

  activateVp(tabs, panels, defaultIndex(items));
  block.replaceChildren(nav);
  syncHeight();
  window.addEventListener('resize', () => {
    if (isVpDesktop() && !panels.some((p) => p.classList.contains('is-active'))) {
      const focused = tabs.findIndex((t) => t.tabIndex === 0);
      activateVp(tabs, panels, focused === -1 ? 0 : focused);
    }
    syncHeight();
  });
  nav.querySelectorAll('.it-media img').forEach((img) => img.addEventListener('load', syncHeight));

  // Panel size can change after this first paint (block CSS still loading, web
  // fonts swapping, images decoding), which a one-off offsetHeight read misses.
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(syncHeight);
    panels.forEach((p) => ro.observe(p));
  }
}

// .ies: an optional first row with a single cell holding a heading becomes the
// block header — copy before the heading is the eyebrow, copy after it the subtitle.
// A leading h6 followed by another heading is treated as the eyebrow.
function extractIesHeader(block) {
  const row = block.firstElementChild;
  if (!row || row.children.length !== 1) return null;
  const cell = row.firstElementChild;
  flattenCell(cell);
  const nodes = [...cell.children].filter((el) => el.textContent.trim());
  const headings = nodes.filter((el) => /^H[1-6]$/.test(el.tagName));
  const title = headings.find((el) => el.tagName !== 'H6') || headings[0];
  if (!title) return null;

  const titleIndex = nodes.indexOf(title);
  const header = document.createElement('div');
  header.className = 'tabs-header';
  nodes.forEach((el, i) => {
    if (i < titleIndex) el.classList.add('tabs-eyebrow');
    else if (i === titleIndex) el.classList.add('tabs-title');
    else el.classList.add('tabs-subtitle');
    header.append(el);
  });
  row.remove();
  return header;
}

export default function decorate(block) {
  const ies = block.classList.contains('ies');
  const horizontalIes = ies && block.classList.contains('horizontal');
  // a bare `ies` is the vertical accordion without the glow; `horizontal ies` stays a tab strip
  if (ies && !horizontalIes) block.classList.add('vertical', 'no-gradient');
  const header = ies ? extractIesHeader(block) : null;
  const items = parseItems(block);
  if (block.classList.contains('pill')) renderPillTabs(block, items);
  else if (block.classList.contains('vertical')) renderVerticalAccordion(block, items);
  else if (block.classList.contains('vertical-panel')) renderVerticalPanel(block, items);
  else renderHorizontalTabs(block, items);
  if (header) block.prepend(header);
}

/**
 * media-text — media + text split rows (index migration, pricing, accounting, erp-solutions).
 *
 * Section head (h2 + optional intro/eyebrow) is authored as default content.
 * Each block ROW = one unit. Cell 1 = text (eyebrow p / heading / body / cta),
 * cell 2 = media (<img> or arbitrary markup). Cell 2 may be omitted (text-only).
 *
 * A single row can also be flipped without a variant by authoring the media
 * cell before the text cell; that cue is ignored when .reverse is present so
 * the two don't compound (see the rowReverse comment below).
 *
 * Variants:
 *   (default)  text left, media right; multiple rows alternate media right→left
 *   .reverse   first row media LEFT (then alternates); also used for single media-left rows
 *   .cyan      pale-cyan band skin (pricing "Switch now and save")
 *   .agave     pale-blue band skin (ai-agents "From questions to clarity")
 *   .center    text-only, centered single column (pricing "Built for the way")
 *   .center.ies   One Intuit skin for .center (light-blue band)
 *   .cards     2-up cards, media below text (index "migration path")
 *   .power     feature-list + media (erp-solutions "Powering complex …")
 *   .compare   2-up alternating-skin comparison cards, media pinned to the
 *              card bottom (erp-solutions "Move to a modern ERP" / solution-cards)
 *   .compare.ies  One Intuit comparison cards; a trailing link paragraph is a footnote
 *   .compare.ies-cards  light cards; first row (eyebrow / heading / subcopy) is the in-block head
 *   .ies       One Intuit split rows (e.g. `reverse, ies`): an optional first row with a
 *              single heading-only cell becomes the block title; rows take an optional
 *              eyebrow and an optional trailing text link
 *   .ies.pepper  Pepper band + Blueberry copy; add .checklist for 24px check bullets
 *   .ies.feature  Pepper band, badge eyebrow, square media, pill CTA
 *   .events    One Intuit events feature row (extends .ies): Date/Time lines, pill CTA
 *   .square    square media, 520/555px desktop columns, no section padding
 *   MP4        `.mp4` link in the media cell plays as a looping video (image = poster)
 *   NN-NN      column width split for the default/reverse rows, e.g. `(70-30)`
 *              gives the text column 70% and the media column 30%. Still
 *              stacks to a single column below 769px like the default split.
 * CSS: blocks/media-text/media-text.css
 */
import { buildBlock, loadBlock } from '../../scripts/aem.js';
import { videoInfo } from '../video/video-info.js';
import { trackAs, slug, labelFor } from '../../scripts/tracking.js';

const SPLIT_RE = /^(\d{1,3})-(\d{1,3})$/;

// The AI-agents promo's primary CTA is the one media-text CTA prod tags with an authored
// residue: the upstream `feature` component's `feature|<name>_cta` id + `feature-<name>-cta`
// WA link (object_detail = ui_object_detail = the id; see CLICK-TRACKING.md — this is the
// JS-derived counterpart of a single sheet row). It's keyed on the /ai-agents destination
// (the promo's stable route) so the block's OTHER CTAs — "Refer a client", "Download the
// study", etc. — stay generic loose-content derives. `<name>` is the button label's slug.
const AI_AGENTS_RE = /\/ai-agents\/?(?:[?#].*)?$/;

function featurePayload(el) {
  if (el.tagName !== 'A' || !el.classList.contains('button')) return null;
  if (!AI_AGENTS_RE.test(el.getAttribute('href') || '')) return null;
  const base = slug(labelFor(el)); // "Explore agents" -> "explore-agents"
  if (!base) return null;
  const id = `feature|${base.replace(/-/g, '_')}_cta`; // -> feature|explore_agents_cta
  return {
    'object-detail': id,
    'ui-object-detail': id,
    'ui-object': 'button',
    'wa-link': `feature-${base}-cta`, // -> feature-explore-agents-cta
  };
}

// A short bold lead-in immediately followed by a <br> and body copy is a
// highlighted callout (matched by shape, not by what the label says).
const CALLOUT_LABEL_MAX_WORDS = 4;

function calloutLead(p) {
  const first = p.firstElementChild;
  if (!first || first.tagName !== 'STRONG') return null;
  if (first.nextSibling?.nodeName !== 'BR') return null;
  const label = first.textContent.trim();
  if (!label || label.split(/\s+/).length > CALLOUT_LABEL_MAX_WORDS) return null;
  return first;
}

function buildCopy(textCell, { newTabCta = false, callouts = true } = {}) {
  const copy = document.createElement('div');
  copy.className = 'media-copy';
  if (textCell) [...textCell.childNodes].forEach((n) => copy.append(n));
  // CTAs inside a media-text rendered by the `fragment` block — a DA content
  // fragment reused across many pages — open in a new tab so a reader doesn't
  // lose their place in the article they're on. CTAs authored directly on a page
  // are left alone.
  if (newTabCta) {
    copy.querySelectorAll('.button-wrapper a').forEach((a) => {
      a.target = '_blank';
      a.rel = 'noopener';
    });
  }
  const heading = copy.querySelector('h2, h3, h4');
  // eyebrow = a paragraph that precedes the heading and is not a button/link
  const eyebrowPs = [];
  [...copy.querySelectorAll('p')].forEach((p) => {
    if (p.classList.contains('button-wrapper')) return;
    if (p.querySelector('a')) {
      // a plain (non-button) link paragraph after the heading is a trailing text link
      // eslint-disable-next-line no-bitwise -- compareDocumentPosition returns a bitmask
      if (heading && (p.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_PRECEDING)) {
        p.classList.add('media-link');
      }
      return;
    }
    const lead = callouts ? calloutLead(p) : null;
    if (lead) {
      const callout = document.createElement('div');
      callout.className = 'media-callout';
      const label = document.createElement('p');
      label.className = 'media-callout-label';
      label.textContent = lead.textContent.trim();
      const body = document.createElement('p');
      body.className = 'media-callout-body';
      // drop the leading label run and its trailing <br>, keep the rest
      [...p.childNodes].forEach((n) => { if (n !== lead) body.append(n); });
      while (body.firstChild && body.firstChild.nodeName === 'BR') body.firstChild.remove();
      callout.append(label, body);
      p.replaceWith(callout);
      return;
    }
    // eslint-disable-next-line no-bitwise -- compareDocumentPosition returns a bitmask
    if (heading && (p.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING)) {
      p.classList.add('eyebrow', 'media-eyebrow');
      eyebrowPs.push(p);
    } else {
      p.classList.add('media-body');
    }
  });
  // an eyebrow "paragraph" that is only an icon image (no text), immediately
  // followed by the capitalised title, is a source icon+title pair (e.g.
  // /accounting/business-forecasting) — pair them into one row so the icon
  // sits before the title instead of stacking above it. Anything else (no
  // icon, or an icon with no adjacent title) is left as plain eyebrow text.
  const iconP = eyebrowPs.find((p) => !p.textContent.trim() && p.querySelector('picture, img'));
  const titleP = iconP?.nextElementSibling;
  if (iconP && titleP?.classList.contains('media-eyebrow') && titleP.textContent.trim()) {
    const row = document.createElement('div');
    row.className = 'media-eyebrow-row';
    copy.insertBefore(row, iconP);
    iconP.classList.remove('eyebrow', 'media-eyebrow');
    iconP.classList.add('media-eyebrow-icon');
    row.append(iconP, titleP);
  }
  return copy;
}

// A compare-card bullet may open with a status glyph (✓ / – / ✗) choosing that
// line's icon; without one the card keeps its positional default (see CSS).
const LIST_MARKER_RE = /^\s*([✓–✗])\s+/;
const LIST_MARKER_CLASS = { '✓': 'li-check', '–': 'li-dash', '✗': 'li-x' };

function markListItem(li) {
  const first = li.firstChild;
  if (!first || first.nodeType !== Node.TEXT_NODE) return;
  const m = first.textContent.match(LIST_MARKER_RE);
  if (!m) return;
  first.textContent = first.textContent.slice(m[0].length);
  li.classList.add(LIST_MARKER_CLASS[m[1]]);
}

const MP4_RE = /\.mp4(?:$|[?#])/i;
const isMp4Link = (a) => MP4_RE.test(a.getAttribute('href') || '');
const isMediaCell = (c) => !!c.querySelector('picture, img')
  || [...c.querySelectorAll('a[href]')].some(isMp4Link);

/** Replaces `.mp4` links in a media cell with a muted, looping video and a pause toggle. */
function decorateVideo(vis) {
  const links = [...vis.querySelectorAll('a[href]')].filter(isMp4Link);
  if (!links.length) return;
  const compact = window.matchMedia('(width < 1024px)').matches;
  const src = ((compact && links[1]) || links[0]).getAttribute('href');
  links.forEach((a) => {
    const p = a.closest('p');
    if (p && vis.contains(p) && !p.querySelector('picture, img')) p.remove(); else a.remove();
  });

  const posterImg = vis.querySelector('img');
  const fallback = posterImg?.closest('picture') || posterImg;
  const fallbackP = fallback?.closest('p');

  const video = document.createElement('video');
  video.muted = true;
  video.setAttribute('muted', '');
  video.playsInline = true;
  video.setAttribute('playsinline', '');
  video.loop = true;
  video.preload = 'none';
  video.src = src;
  if (posterImg) video.poster = posterImg.currentSrc || posterImg.src;
  const label = posterImg?.getAttribute('alt')?.trim();
  if (label) video.setAttribute('aria-label', label); else video.setAttribute('aria-hidden', 'true');

  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'media-video-toggle';
  const sync = () => {
    toggle.setAttribute('aria-label', video.paused ? 'Play video' : 'Pause video');
    toggle.dataset.state = video.paused ? 'paused' : 'playing';
  };
  let userPaused = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const play = () => video.play().catch(sync);
  toggle.addEventListener('click', () => {
    userPaused = !video.paused;
    if (userPaused) video.pause(); else play();
  });
  video.addEventListener('play', sync);
  video.addEventListener('pause', sync);
  sync();

  const frame = document.createElement('div');
  frame.className = 'media-video';
  video.addEventListener('error', () => {
    video.remove();
    toggle.remove();
    frame.classList.add('is-fallback');
  });
  if (fallback) {
    fallback.classList.add('media-video-fallback');
    frame.append(fallback);
  }
  if (fallbackP && !fallbackP.textContent.trim() && !fallbackP.children.length) fallbackP.remove();
  frame.append(video, toggle);
  vis.append(frame);

  new IntersectionObserver(([entry]) => {
    if (entry.isIntersecting && !userPaused) play();
    else if (!entry.isIntersecting && !video.paused) video.pause();
  }, { threshold: 0.25 }).observe(frame);
}

export default function decorate(block) {
  // .events extends the .ies split-row layout
  if (block.classList.contains('events')) block.classList.add('ies');
  const splitMatch = [...block.classList].map((c) => c.match(SPLIT_RE)).find(Boolean);
  if (splitMatch) block.style.setProperty('--split', `${splitMatch[1]}fr ${splitMatch[2]}fr`);

  const hasReverse = block.classList.contains('reverse');
  const isCards = block.classList.contains('cards');
  const isCompare = block.classList.contains('compare');
  const isPower = block.classList.contains('power');
  const isCenter = block.classList.contains('center');
  const rows = [...block.children];
  // True when this media-text arrived via the `fragment` block (see
  // fragment.js). Checked here, while the fragment's markup is still inside the
  // detached `main[data-fragment]` it builds, so `.closest('.fragment')` is
  // not yet usable.
  const insideFragment = !!block.closest('[data-fragment]');

  if (isCenter) {
    const copy = buildCopy(rows[0] && rows[0].firstElementChild, { newTabCta: insideFragment });
    copy.classList.add('media-center');
    block.replaceChildren(copy);
    return;
  }

  if (isCompare) {
    let head = null;
    const [headCell, ...headExtra] = rows[0] ? [...rows[0].children] : [];
    if (block.classList.contains('ies-cards') && headCell && !headExtra.length
      && headCell.querySelector('h1, h2, h3') && !headCell.querySelector('ul, ol, picture, img')) {
      head = document.createElement('div');
      head.className = 'compare-head';
      [...buildCopy(headCell).children].forEach((el) => head.append(el));
      rows.shift();
    }
    const grid = document.createElement('div');
    grid.className = 'compare-grid';
    rows.forEach((row, i) => {
      const cells = [...row.children];
      const card = document.createElement('article');
      card.className = `compare-card ${i % 2 === 0 ? 'compare-blue' : 'compare-sand'}`;
      const copy = buildCopy(cells[0], { newTabCta: insideFragment });
      copy.querySelectorAll('ul > li').forEach(markListItem);
      [...copy.children].forEach((el) => card.append(el));
      if (cells[1]) {
        const vis = document.createElement('div');
        vis.className = 'compare-visual';
        [...cells[1].childNodes].forEach((n) => vis.append(n));
        card.append(vis);
      }
      grid.append(card);
    });
    if (head) block.replaceChildren(head, grid); else block.replaceChildren(grid);
    // The compare presentation is the migrated two-card carousel. Preserve
    // that structural identity even though EDS renders the slots as static
    // cards: the sheet already keys their residue under `cards:*`, and prod's
    // click trail is rw_cards_container|carousel|rw_card_N.
    trackAs('rw_cards_container', block, {
      key: 'cards',
      payload: featurePayload,
      items: {
        '.compare-grid': 'carousel',
        '.compare-card': (i) => `rw_card_${i + 1}`,
      },
    });
    return;
  }

  if (isCards) {
    const grid = document.createElement('div');
    grid.className = 'mig-grid';
    rows.forEach((row) => {
      const cells = [...row.children];
      const card = document.createElement('article');
      card.className = 'mig-card';
      const copy = buildCopy(cells[0], { newTabCta: insideFragment });
      [...copy.children].forEach((el) => card.append(el));
      if (cells[1]) {
        const vis = document.createElement('div');
        vis.className = 'mig-visual';
        [...cells[1].childNodes].forEach((n) => vis.append(n));

        // detect a video-host link in the visual cell; if found, compose a
        // `video` block using the EDS buildBlock/loadBlock pipeline instead of
        // rendering a static poster link.  Non-video cards (step lists, plain
        // images on /index, /pricing, etc.) are completely untouched.
        const videoLink = vis.querySelector('a[href]');
        const info = videoLink ? videoInfo(videoLink.getAttribute('href')) : null;
        if (info) {
          // extract the authored poster img (if present) so the video block
          // can use the already-published thumbnail rather than the fallback
          const img = vis.querySelector('img');
          // build a video block: one row, one column containing [link, img]
          // (matches the structure that buildVideoAutoBlocks produces for
          // section-level video paragraphs — see scripts.js:204)
          const elems = [videoLink];
          if (img) elems.push(img);
          const videoBlock = buildBlock('video', { elems });
          // set blockName so loadBlock can resolve the JS/CSS paths;
          // skip decorateBlock() to avoid adding video-wrapper/-container
          // classes that would alter section background/padding via video.css
          videoBlock.dataset.blockName = 'video';
          vis.replaceChildren(videoBlock);
          // fire-and-forget: card grid renders synchronously; the video block
          // (poster + play button) fills in once loadBlock resolves
          loadBlock(videoBlock);
        } else {
          // normalise the "Migrating progression" step list (robust to class stripping)
          const list = vis.querySelector('ul');
          if (list) {
            list.classList.add('mig-steps');
            const head = vis.querySelector('p');
            if (head) head.classList.add('mig-visual-head');
            list.querySelectorAll('li').forEach((li) => {
              if (/^\s*✓/.test(li.textContent)) {
                li.classList.add('done');
                li.textContent = li.textContent.replace(/^\s*✓\s*/, '');
                const tick = document.createElement('span');
                tick.className = 'tick';
                tick.textContent = '✓';
                li.prepend(tick);
              }
            });
          }
        }
        card.append(vis);
      }
      grid.append(card);
    });
    block.replaceChildren(grid);
    return;
  }

  if (isPower) {
    const row = rows[0];
    const cells = [...row.children];
    const grid = document.createElement('div');
    grid.className = 'power-grid';
    const list = document.createElement('div');
    list.className = 'power-list';
    // group heading + following paragraph(s) into feature items
    const src = cells[0];
    let item = null;
    [...src.children].forEach((el) => {
      if (/^H[2-4]$/.test(el.tagName)) {
        item = document.createElement('article');
        item.className = 'power-item';
        if (!list.children.length) item.classList.add('featured');
        list.append(item);
      }
      if (item) item.append(el); else { item = document.createElement('article'); item.className = 'power-item'; item.append(el); list.append(item); }
    });
    grid.append(list);
    if (cells[1]) {
      const media = document.createElement('div');
      media.className = 'power-media';
      [...cells[1].childNodes].forEach((n) => media.append(n));
      grid.append(media);
    }
    block.replaceChildren(grid);
    return;
  }

  // default / reverse / cyan — media+text split rows
  const frag = document.createDocumentFragment();
  // .ies: a first row that is a single heading-only cell is the block title
  const [firstCell, ...extraCells] = rows[0] ? [...rows[0].children] : [];
  if (block.classList.contains('ies') && firstCell && !extraCells.length
    && firstCell.querySelector('h1, h2, h3') && !firstCell.querySelector('picture, img')) {
    const title = document.createElement('div');
    title.className = 'media-title';
    [...firstCell.childNodes].forEach((n) => title.append(n));
    frag.append(title);
    rows.shift();
  }
  rows.forEach((row, i) => {
    const cells = [...row.children];
    // The text cell can carry its own small icon image (e.g. business-forecasting),
    // so "first cell with an image" is not a reliable way to find the media cell.
    // The heading is the unambiguous signal: whichever cell has it is the text
    // cell, and the media cell is the *other* one with an image or `.mp4` link.
    const headingCell = cells.find((c) => c.querySelector('h2, h3, h4'));
    const mediaCell = headingCell
      ? cells.find((c) => c !== headingCell && isMediaCell(c))
      : cells.find(isMediaCell);
    const textCell = headingCell || cells.find((c) => c !== mediaCell) || cells[0];
    const rowEl = document.createElement('div');
    rowEl.className = 'media-row';
    // Media-left is expressed two ways, and they must not compound:
    //  - the `.reverse` variant, which alternates sides down a multi-row block
    //  - authoring the media cell BEFORE the text cell in a single row
    // The authored-order cue is only consulted when `.reverse` is absent,
    // otherwise a row that is both (/events) would flip twice and land back on
    // the right.
    const mediaAuthoredFirst = !!mediaCell && cells.indexOf(mediaCell) < cells.indexOf(textCell);
    const rowReverse = hasReverse
      ? (i % 2 === 0)
      : (mediaAuthoredFirst || i % 2 === 1);
    if (rowReverse) rowEl.classList.add('row-reverse');
    // .events keeps authored bold inline (no callout)
    rowEl.append(buildCopy(textCell, { newTabCta: insideFragment, callouts: !block.classList.contains('events') }));
    if (mediaCell) {
      const vis = document.createElement('div');
      vis.className = 'media-visual';
      [...mediaCell.childNodes].forEach((n) => vis.append(n));
      decorateVideo(vis);
      rowEl.append(vis);
    }
    frag.append(rowEl);
  });
  block.replaceChildren(frag);

  // Click tracking: media-text CTAs are generic loose `page` content links, so opt the block
  // in with NO trail (prod emits no ui_access_point on them — keep the `page` superset) and let
  // the per-CTA deriver stamp the AI-agents promo CTA's authored `feature|…` residue. Not
  // returned: the variant paths above early-`return;` with no value (consistent-return).
  trackAs(null, block, { key: 'media-text', payload: featurePayload });
}

/**
 * cards — generic card grid, with shape variants:
 *   .carousel   plain photo cards in a single scrolling row (events,
 *               financial-services, professional-services)
 *   .boxed      white rounded card (photo + text) in a single scrolling row,
 *               centered when it doesn't fill the row (oa)
 *   .icons      small (56px) icon + optional eyebrow + heading + body,
 *               unboxed, fixed 3-up (account-management, compare,
 *               human-capital-management, migration, oa "One view...")
 *   .list       vertical stack of horizontal image+text rows, no heading —
 *               the link paragraph's own text is the title, an optional
 *               eyebrow paragraph doubles as a category label (blog rail
 *               "download" promos, e.g. fragments/right-rail)
 *   .ies        One Intuit icon tiles, 1-up / 2-up / 4-up by breakpoint
 *   .ies-product  image + eyebrow + title + body, 1-up / 2-up by breakpoint
 *   .ies-showcase dark band: centered header (badge, eyebrow, h2, subcopy) over 1/2/3-up
 *               image tiles with title + body; the image is the finished tile art
 *   .ies-grid   image + title + body grid, 3-up / 2-up / 1-up; the section's h2 + p
 *               above it are the centred title and subtitle
 *   .ies-carousel  pepper cards with an inset photo and "Read more" link in a
 *               scrolling row; use on its own, not with .carousel/.dark. A leading
 *               single-cell heading row renders as the title inside the block.
 *   .tiles      white rounded tiles on a Pepper band: a first tile whose bold lead
 *               ("299%") is followed by text is the stat tile (logo, stat, rule,
 *               footnote); the others are centred award tiles (badge, bold title, line)
 *   .links      light tiles, each a title + one "Compare" link; the whole tile is the link
 *   .tinted.blue.four  four light-blue text cards;  .tinted.two  two image cards (orange, blue)
 *   .tinted.stat  tinted cards; an optional first row with a single heading
 *               cell becomes the section title, a card without an image a stat
 * .carousel/.boxed combine with the .accent/.dark tone classes (section
 * background) independently — see cards.css.
 *
 * The body cell is flowing text: an italic-only paragraph anywhere in it
 * becomes the eyebrow, an authored heading tag becomes the card title,
 * everything else stays as body copy untouched.
 *
 * CSS: blocks/cards/cards.css
 */
import { createOptimizedPicture } from '../../scripts/aem.js';
import { trackAs } from '../../scripts/tracking.js';

const SCROLL_SHAPE_CLASSES = ['carousel', 'boxed', 'ies-carousel'];
const CARD_TONES = {
  'light-blue': '#d6e8f8',
  blueberry: '#0d0031',
  peach: '#ffcec4',
  brown: '#883f1c',
};
const HEX_COLOR_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const CARD_BG_COLORS = ['sky', 'agave', 'tofu', 'sky-blue', 'light-gray', 'wintermint', 'navy'];

// The scroll carousel's prev/next arrows report prod's `rw_carousel_control` object with a
// semantic `arrow_left`/`arrow_right` detail + matching link_name — not the derived button +
// aria-label. Keyed on the nav-button classes; every other CTA derives normally. The block's
// linkName:false drops the derived link_name, so the arrow supplies its own (prod authors it).
export function navArrowPayload(el) {
  if (!el.classList) return null;
  let side = null;
  if (el.classList.contains('cards-nav-prev')) side = 'left';
  else if (el.classList.contains('cards-nav-next')) side = 'right';
  if (!side) return null;
  const detail = `arrow_${side}`;
  return {
    'ui-object': 'rw_carousel_control',
    'ui-object-detail': detail,
    'custom-properties': { link_name: `rw_carousel_control-${detail}` },
  };
}

function buildNavButton(direction, label) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = `cards-nav cards-nav-${direction}`;
  btn.setAttribute('aria-label', label);
  const points = direction === 'prev' ? '5.6,1 1.4,5 5.6,9' : '1.4,1 5.6,5 1.4,9';
  btn.innerHTML = `<svg viewBox="0 0 7 10" aria-hidden="true"><polyline points="${points}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  return btn;
}

/**
 * Wraps already-decorated card rows in a native horizontally-scrolling
 * viewport (touch/trackpad swipe works for free) with a progress bar + "X of
 * Y" counter + prev/next buttons. The controls are only shown once the cards
 * actually overflow the viewport — a 3-card row that fits on one screen (oa)
 * gets no controls at all.
 * @param {Element} block The .cards block (already has .carousel or .boxed)
 */
function enhanceScroll(block) {
  const cards = [...block.children];

  const track = document.createElement('div');
  track.className = 'cards-track';
  track.append(...cards);

  const viewport = document.createElement('div');
  viewport.className = 'cards-viewport';
  viewport.append(track);

  // content-card carousels (icons/editorial) page with dots; photo carousels
  // keep the "X of Y" counter + progress bar
  const useDots = ['editorial', 'icons', 'ies-carousel'].some((c) => block.classList.contains(c));

  const counter = document.createElement('p');
  counter.className = 'cards-counter';

  const barFill = document.createElement('div');
  barFill.className = 'cards-progress-fill';
  const barTrack = document.createElement('div');
  barTrack.className = 'cards-progress-track';
  barTrack.append(barFill);

  const dots = document.createElement('div');
  dots.className = 'cards-dots';

  const prevBtn = buildNavButton('prev', 'Previous cards');
  const nextBtn = buildNavButton('next', 'Next cards');
  const buttons = document.createElement('div');
  buttons.className = 'cards-nav-buttons';
  buttons.append(prevBtn, nextBtn);

  const controls = document.createElement('div');
  controls.className = 'cards-controls';
  if (useDots) controls.append(dots, buttons);
  else controls.append(counter, barTrack, buttons);

  block.append(viewport, controls);

  const update = () => {
    const { scrollWidth, clientWidth, scrollLeft } = viewport;
    const maxScroll = scrollWidth - clientWidth;
    const overflowing = maxScroll > 1;
    controls.hidden = !overflowing;
    if (!overflowing) return;
    const gap = block.classList.contains('ies-carousel')
      ? parseFloat(getComputedStyle(track).columnGap) || 0 : 0;
    const pages = Math.ceil((scrollWidth + gap) / (clientWidth + gap));
    const page = Math.min(pages, Math.round(scrollLeft / clientWidth) + 1);
    if (useDots) {
      if (dots.children.length !== pages) {
        dots.replaceChildren(...Array.from({ length: pages }, (_, i) => {
          const dot = document.createElement('button');
          dot.type = 'button';
          dot.className = 'cards-dot';
          dot.setAttribute('aria-label', `Go to slide ${i + 1}`);
          dot.addEventListener('click', () => viewport.scrollTo({ left: i * clientWidth, behavior: 'smooth' }));
          return dot;
        }));
      }
      [...dots.children].forEach((dot, i) => dot.classList.toggle('is-active', i === page - 1));
    } else {
      counter.textContent = `${page} of ${pages}`;
      barFill.style.width = `${(scrollLeft / maxScroll) * 100}%`;
    }
    prevBtn.disabled = scrollLeft <= 0;
    nextBtn.disabled = scrollLeft >= maxScroll - 1;
  };

  prevBtn.addEventListener('click', () => viewport.scrollBy({ left: -viewport.clientWidth, behavior: 'smooth' }));
  nextBtn.addEventListener('click', () => viewport.scrollBy({ left: viewport.clientWidth, behavior: 'smooth' }));
  viewport.addEventListener('scroll', () => window.requestAnimationFrame(update), { passive: true });
  window.addEventListener('resize', update);

  // block.js's CSS loads in parallel with (not before) this decorate() call,
  // so the very first synchronous update() below can run against unstyled
  // (block-stacked, not flex-row) content and wrongly conclude nothing
  // overflows. A ResizeObserver re-checks the moment the real layout — from
  // the CSS finishing, images loading, fonts swapping, etc. — actually lands,
  // instead of leaving the controls stuck until the next manual scroll/resize.
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(update).observe(track);
  }

  update();
}

// Shared singleton — one floating cursor element for every carousel on the page.
let focusCursorEl;

function getFocusCursor() {
  if (focusCursorEl) return focusCursorEl;
  const el = document.createElement('div');
  el.className = 'cards-focus-cursor';
  el.setAttribute('aria-hidden', 'true');
  const chevron = (side, points) => `<svg class="cards-cursor-chevron cards-cursor-chevron-${side}" viewBox="0 0 6 10" aria-hidden="true"><polyline points="${points}" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  el.innerHTML = `${chevron('left', '4.5,1 1,5 4.5,9')}<span class="cards-cursor-dot"></span>${chevron('right', '1.5,1 5,5 1.5,9')}`;
  document.body.append(el);
  focusCursorEl = el;
  return el;
}

/**
 * Adds the erp.intuit.com "camera-focus" cursor over a carousel viewport. The
 * ring follows the pointer while it's inside the viewport, hiding the native
 * cursor. Fine pointers only — touch devices keep the default experience.
 * @param {Element} block The .cards.carousel block (post-enhanceScroll)
 */
function attachFocusCursor(block) {
  const viewport = block.querySelector('.cards-viewport');
  if (!viewport) return;
  if (!window.matchMedia || !window.matchMedia('(pointer: fine)').matches) return;

  let raf = 0;
  let x = 0;
  let y = 0;
  const render = () => {
    raf = 0;
    // center the 96px ring on the pointer
    getFocusCursor().style.transform = `translate(${x - 48}px, ${y - 48}px)`;
  };
  const isMouse = (e) => !e.pointerType || e.pointerType === 'mouse';

  viewport.addEventListener('pointermove', (e) => {
    if (!isMouse(e)) return;
    x = e.clientX;
    y = e.clientY;
    if (!raf) raf = window.requestAnimationFrame(render);
  }, { passive: true });

  viewport.addEventListener('pointerenter', (e) => {
    if (!isMouse(e)) return;
    x = e.clientX;
    y = e.clientY;
    render();
    getFocusCursor().classList.add('is-enabled');
    viewport.classList.add('cards-cursor-active');
  });

  viewport.addEventListener('pointerleave', () => {
    if (focusCursorEl) focusCursorEl.classList.remove('is-enabled');
    viewport.classList.remove('cards-cursor-active');
  });

  viewport.addEventListener('pointerdown', (e) => {
    if (isMouse(e) && focusCursorEl) focusCursorEl.classList.add('is-mouse-down');
  });
  window.addEventListener('pointerup', () => {
    if (focusCursorEl) focusCursorEl.classList.remove('is-mouse-down');
  });
}

// A leading row whose only cell holds just a heading becomes an h2 title.
function takeTitleRow(block) {
  const row = block.firstElementChild;
  const cells = row ? [...row.children] : [];
  if (cells.length !== 1) return null;
  const nodes = [...cells[0].children];
  if (nodes.length !== 1 || !/^H[1-6]$/.test(nodes[0].tagName)) return null;
  const title = document.createElement('h2');
  title.className = 'cards-title';
  title.innerHTML = nodes[0].innerHTML;
  row.remove();
  return title;
}

function takeProductHeader(block) {
  const row = block.firstElementChild;
  const cells = row ? [...row.children] : [];
  if (cells.length !== 1 || cells[0].querySelector('picture, img')) return null;
  const nodes = [...cells[0].children];
  const at = nodes.findIndex((n) => /^H[1-6]$/.test(n.tagName));
  if (at === -1) return null;

  const header = document.createElement('div');
  header.className = 'cards-header';
  const para = (node, cls) => {
    const text = node.textContent.trim();
    if (!text) return null;
    const p = document.createElement('p');
    p.className = cls;
    p.innerHTML = node.innerHTML;
    return p;
  };
  const eyebrow = nodes.slice(0, at).filter((n) => n.tagName === 'P').map((n) => para(n, 'cards-header-eyebrow'));
  const title = document.createElement('h2');
  title.className = 'cards-header-title';
  title.innerHTML = nodes[at].innerHTML;
  const sub = nodes.slice(at + 1).filter((n) => n.tagName === 'P').map((n) => para(n, 'cards-header-sub'));
  header.append(...eyebrow.filter(Boolean), title, ...sub.filter(Boolean));
  row.remove();
  return header;
}

function brightness(hex) {
  const h = hex.length === 4 ? [...hex.slice(1)].map((c) => c + c).join('') : hex.slice(1);
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  return (r * 299 + g * 587 + b * 114) / 1000;
}

function applyCardColors(block) {
  [...block.children].forEach((card) => {
    const cell = card.children[2];
    const value = cell && !cell.querySelector('img, picture, a') ? cell.textContent.trim().toLowerCase() : '';
    const color = CARD_TONES[value] || (HEX_COLOR_RE.test(value) ? value : '');
    if (color) cell.remove();
    const bg = color || CARD_TONES['light-blue'];
    card.classList.add('cards-card-colored');
    card.style.setProperty('--card-bg', bg);
    if (brightness(bg) < 140) card.classList.add('cards-card-dark');
  });
}

export default function decorate(block) {
  const isIcons = block.classList.contains('icons') || block.classList.contains('ies');
  const isStat = block.classList.contains('tinted') && block.classList.contains('stat');
  const sectionTitle = isStat ? takeTitleRow(block) : null;
  const inlineTitle = block.classList.contains('ies-carousel') ? takeTitleRow(block) : null;
  const isShowcase = block.classList.contains('ies-showcase');
  const productHeader = block.classList.contains('ies-product') || isShowcase
    ? takeProductHeader(block) : null;
  // two paragraphs before the title: the first becomes the pill badge
  const headerEyebrows = productHeader?.querySelectorAll('.cards-header-eyebrow');
  if (isShowcase && headerEyebrows?.length > 1) {
    headerEyebrows[0].classList.replace('cards-header-eyebrow', 'cards-header-badge');
  }
  if (block.classList.contains('icons') && block.classList.contains('colors')) applyCardColors(block);

  [...block.children].forEach((row) => {
    [...row.children].forEach((cell) => {
      const img = cell.querySelector('picture > img');
      if (img && cell.children.length === 1) {
        cell.classList.add('cards-card-image');
        const width = isIcons ? '150' : '750';
        img.closest('picture').replaceWith(createOptimizedPicture(img.src, img.alt, false, [{ width }]));
      } else {
        cell.classList.add('cards-card-body');
        cell.querySelectorAll('p').forEach((p) => {
          const only = p.children.length === 1 ? p.children[0] : null;
          if (only?.tagName === 'EM' && p.textContent.trim() === only.textContent.trim()) {
            p.classList.add('eyebrow', 'cards-eyebrow');
            only.replaceWith(...only.childNodes);
          }
        });
      }
    });
  });

  // .icons: production lays the icon inline with the eyebrow label (icon left,
  // label right) and drops the title/body below that row. Group the icon +
  // eyebrow into a header row so CSS can render them side by side; the title
  // and body stay in .cards-card-body untouched.
  if (isIcons) {
    [...block.children].forEach((card) => {
      const icon = card.querySelector(':scope > .cards-card-image');
      const eyebrow = card.querySelector(':scope > .cards-card-body > .cards-eyebrow');
      if (!icon) return;
      const head = document.createElement('div');
      head.className = 'cards-card-head';
      head.append(icon);
      if (eyebrow) head.append(eyebrow);
      card.prepend(head);
    });
  }

  if (block.classList.contains('carousel') || block.classList.contains('ies-carousel')) {
    [...block.children].forEach((card) => {
      const links = card.querySelectorAll('.cards-card-body a');
      if (links.length !== 1) return;
      const [link] = links;
      const title = card.querySelector('.cards-card-body h3');
      link.classList.add('cards-card-link');
      if (title) link.setAttribute('aria-label', `${title.textContent.trim()}: ${link.textContent.trim()}`);
    });
  }

  if (block.classList.contains('minimal')) {
    [...block.children].forEach((card) => {
      const body = card.querySelector('.cards-card-body');
      const first = body?.querySelector('a[href]');
      if (!first) return;
      const link = document.createElement('a');
      link.href = first.href;
      link.className = 'cards-card-link';
      body.querySelectorAll('a[href]').forEach((a) => a.replaceWith(...a.childNodes));
      link.append(...body.childNodes);
      body.append(link);
    });
  }

  if (block.classList.contains('tiles')) {
    [...block.children].forEach((card) => {
      const lead = card.querySelector('.cards-card-body p');
      const strong = lead?.firstElementChild;
      if (strong?.tagName === 'STRONG' && lead.textContent.trim() !== strong.textContent.trim()) {
        card.classList.add('cards-stat');
      }
    });
  }

  const bgColor = CARD_BG_COLORS.find((c) => block.classList.contains(c));
  if (bgColor) {
    block.classList.add('colored-bg-cards');
    block.style.setProperty('--cards-bg', `var(--${bgColor})`);
  }

  if (SCROLL_SHAPE_CLASSES.some((c) => block.classList.contains(c))) {
    enhanceScroll(block);
  }
  if (inlineTitle) block.prepend(inlineTitle);

  // the camera-focus cursor is for photo carousels only, not content cards
  if (block.classList.contains('carousel')
    && !block.classList.contains('editorial')
    && !block.classList.contains('icons')) {
    attachFocusCursor(block);
  }
  // the title sits outside the grid so it never becomes a grid item
  if (sectionTitle) block.before(sectionTitle);
  if (productHeader) block.before(productHeader);

  // Trail: rw_cards_container|carousel|rw_card_N (the `carousel` middle only exists
  // for scroll variants; static grids are rw_cards_container|rw_card_N).
  return trackAs('rw_cards_container', block, {
    key: 'cards',
    linkName: false, // prod omits it on ~half the card CTAs; sheet fills the rest
    payload: navArrowPayload, // prev/next arrows -> rw_carousel_control|arrow_left|arrow_right
    items: {
      '.cards-track, .cards-track > *':
        (i, el) => (el.classList.contains('cards-track') ? 'carousel' : `rw_card_${i}`),
      // the prev/next arrows + dots live in .cards-controls (sibling of .cards-track);
      // prod reports them at the carousel level -> rw_cards_container|carousel (not a card).
      '.cards-controls': 'carousel',
    },
  });
}

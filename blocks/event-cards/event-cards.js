/**
 * event-cards — auto-populated grid of events, driven entirely by
 * /events/query-index.json (see helix-query.yaml). Each event is authored as
 * a DA structured-content document under /events/ (see
 * docs.da.live/developers/guides/structured-content) — publishing one is
 * enough to make it appear here, no block config, no authored rows.
 *
 * Variants (status field on the structured-content doc selects the bucket):
 *   .upcoming    events with status "upcoming", soonest first
 *   .on-demand   events with status "on-demand", newest first
 *   .ies         One Intuit skin; the text authored in the block cell becomes its title
 *
 * date/endDate/time/location/speakers are all optional and rendered as labelled
 * rows only when authored, so an evergreen webinar and a dated conference can
 * share the same grid. A multi-day event authors endDate and renders
 * "start - end" on one Date row.
 *
 * When a bucket has more events than fit in one row, the grid becomes a
 * one-row-per-page carousel (arrows + dots), same mechanics as
 * blocks/stat-band's carousel — paged by whole rows via a single
 * translateX(-100%) per page, no per-card scroll.
 * CSS: blocks/event-cards/event-cards.css
 */
import { createOptimizedPicture } from '../../scripts/aem.js';
import { loadIndex, formatDate } from '../../scripts/content-index.js';
import { BP_DESKTOP, BP_TABLET } from '../../scripts/breakpoints.js';
import { trackAs } from '../../scripts/tracking.js';

const INDEX_PATH = '/events/query-index.json';

// 3 per page on desktop, 2 on tablet, 1 on mobile — mirrors prod's on-demand row.
function eventsPerView() {
  if (window.innerWidth >= BP_DESKTOP) return 3;
  if (window.innerWidth >= BP_TABLET) return 2;
  return 1;
}

// The events carousel's prev/next arrows report prod's `rw_carousel_control` object with a
// semantic arrow_left/arrow_right detail + matching link_name (mirrors cards.js navArrowPayload).
function eventArrowPayload(el) {
  if (!el.classList) return null;
  let side = null;
  if (el.classList.contains('prev')) side = 'left';
  else if (el.classList.contains('next')) side = 'right';
  if (!side) return null;
  const detail = `arrow_${side}`;
  return {
    'ui-object': 'rw_carousel_control',
    'ui-object-detail': detail,
    'custom-properties': { link_name: `rw_carousel_control-${detail}` },
  };
}

// chevron shared with the cards ies-carousel arrows
function chevron(direction) {
  const points = direction === 'prev' ? '5.6,1 1.4,5 5.6,9' : '1.4,1 5.6,5 1.4,9';
  return `<svg viewBox="0 0 7 10" aria-hidden="true"><polyline points="${points}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}

function buildCarousel(block, track) {
  const viewport = document.createElement('div');
  viewport.className = 'events-viewport';
  track.before(viewport);
  viewport.append(track);

  const dots = document.createElement('div');
  dots.className = 'events-dots';
  const prevBtn = document.createElement('button');
  prevBtn.type = 'button';
  prevBtn.className = 'events-arrow prev';
  prevBtn.setAttribute('aria-label', 'Previous events');
  prevBtn.dataset.trackId = 'cards:previous-events';
  prevBtn.innerHTML = chevron('prev');
  const nextBtn = document.createElement('button');
  nextBtn.type = 'button';
  nextBtn.className = 'events-arrow next';
  nextBtn.setAttribute('aria-label', 'Next events');
  nextBtn.dataset.trackId = 'cards:next-events';
  nextBtn.innerHTML = chevron('next');
  const nav = document.createElement('div');
  nav.className = 'events-nav';
  nav.append(prevBtn, nextBtn);
  const controls = document.createElement('div');
  controls.className = 'events-controls';
  controls.append(dots, nav);
  block.append(controls);

  const cards = [...track.children];
  let perView = eventsPerView();
  let totalGroups = Math.ceil(cards.length / perView);
  let current = 0;

  function updateDots() {
    [...dots.children].forEach((dot, i) => dot.classList.toggle('active', i === current));
  }

  function updateButtons() {
    controls.hidden = totalGroups <= 1;
    prevBtn.disabled = current <= 0;
    nextBtn.disabled = current >= totalGroups - 1;
  }

  // A page advances by perView cards plus the gap that follows it, so shift by
  // (100% + gap) per page. Plain -100% drifts right by one gap per page and
  // clips the last card.
  function applyTransform() {
    track.style.transform = `translateX(calc(${-current} * (100% + var(--event-gap))))`;
  }

  function goTo(idx) {
    current = Math.max(0, Math.min(idx, totalGroups - 1));
    applyTransform();
    updateDots();
    updateButtons();
  }

  function buildDots() {
    dots.innerHTML = '';
    for (let i = 0; i < totalGroups; i += 1) {
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = 'dot';
      dot.setAttribute('aria-label', `Go to events group ${i + 1} of ${totalGroups}`);
      dot.addEventListener('click', () => goTo(i));
      dots.append(dot);
    }
    updateDots();
  }

  function syncLayout() {
    const next = eventsPerView();
    if (next !== perView) {
      perView = next;
      block.style.setProperty('--cards-per-view', perView);
      totalGroups = Math.ceil(cards.length / perView);
      if (current > totalGroups - 1) current = totalGroups - 1;
      buildDots();
      updateButtons();
      goTo(current);
    }
    applyTransform();
  }

  block.style.setProperty('--cards-per-view', perView);
  prevBtn.addEventListener('click', () => goTo(current - 1));
  nextBtn.addEventListener('click', () => goTo(current + 1));
  window.addEventListener('resize', syncLayout);

  buildDots();
  updateButtons();
  requestAnimationFrame(applyTransform);
}

/** One "Label: value" detail row, matching the original's bold-label layout. */
function detailRow(label, value) {
  const p = document.createElement('p');
  p.className = 'event-card-detail';
  const strong = document.createElement('strong');
  strong.textContent = label;
  p.append(strong, `: ${value}`);
  return p;
}

// "October 26, 2026" + "October 28, 2026" -> "October 26-28, 2026"; a range that
// crosses a month keeps both month names, one that crosses a year keeps both years.
function eventDates(item) {
  const start = formatDate(item.date);
  if (!String(item.endDate || '').trim()) return start;
  const end = formatDate(item.endDate);
  if (end === start) return start;
  const [startMd, startYear] = start.split(', ');
  const [endMd, endYear] = end.split(', ');
  if (!startYear || !endYear || startYear !== endYear) return `${start} - ${end}`;
  const [startMonth, startDay] = startMd.split(' ');
  const [endMonth, endDay] = endMd.split(' ');
  if (startMonth !== endMonth) return `${startMd} - ${endMd}, ${startYear}`;
  return `${startMonth} ${startDay}-${endDay}, ${startYear}`;
}

function cardHTML(item) {
  const card = document.createElement('div');
  card.className = 'event-card';

  const picWrap = document.createElement('div');
  picWrap.className = 'event-card-image';
  if (item.image) {
    picWrap.append(createOptimizedPicture(item.image, item.title, false, [{ width: '750' }]));
  }

  const body = document.createElement('div');
  body.className = 'event-card-body';

  if (item.type) {
    const eyebrow = document.createElement('p');
    eyebrow.className = 'event-card-type';
    eyebrow.textContent = item.type;
    body.append(eyebrow);
  }

  const title = document.createElement('h3');
  title.textContent = item.title;
  body.append(title);

  if (item.description) {
    const desc = document.createElement('p');
    desc.className = 'event-card-description';
    desc.textContent = item.description;
    body.append(desc);
  }

  // only the fields this event actually authored, in the original's order
  const details = [
    ['Date', item.date && eventDates(item)],
    ['Time', item.time],
    ['Location', item.location],
    ['Speaker', item.speakers],
  ].filter(([, value]) => value && String(value).trim());

  if (details.length) {
    const wrap = document.createElement('div');
    wrap.className = 'event-card-details';
    details.forEach(([label, value]) => wrap.append(detailRow(label, value)));
    body.append(wrap);
  }

  if (item.ctaUrl && item.ctaLabel) {
    const cta = document.createElement('a');
    cta.className = 'button secondary';
    cta.href = item.ctaUrl;
    cta.textContent = item.ctaLabel;
    if (/^https?:\/\//.test(item.ctaUrl)) {
      cta.target = '_blank';
      cta.rel = 'noopener';
    }
    body.append(cta);
  }

  card.append(picWrap, body);
  return card;
}

function pinRank(item) {
  const n = Number(item.order);
  return String(item.order ?? '').trim() && Number.isFinite(n) ? n : Number.MAX_SAFE_INTEGER;
}

function byDate(a, b, newestFirst) {
  const diff = newestFirst
    ? new Date(b.date) - new Date(a.date)
    : new Date(a.date) - new Date(b.date);
  return Number.isNaN(diff) ? 0 : diff;
}

export default async function decorate(block) {
  const wantsOnDemand = block.classList.contains('on-demand');
  const status = wantsOnDemand ? 'on-demand' : 'upcoming';
  // .ies: the authored cell text is the block title (rendered inside the block)
  const titleText = block.classList.contains('ies') ? block.textContent.trim() : '';
  block.textContent = '';
  if (titleText) {
    const heading = document.createElement('h2');
    heading.className = 'events-title';
    heading.textContent = titleText;
    block.append(heading);
  }

  // an untitled row is not a real event (e.g. the /events listing page, which
  // the index glob picks up) — a status default would otherwise show it as blank
  const items = [...await loadIndex(INDEX_PATH)]
    .filter((item) => item.title && item.title.trim())
    .filter((item) => (item.status || 'upcoming').trim() === status)
    .filter((item) => {
      if (wantsOnDemand) return true;
      const last = String(item.endDate || '').trim() || item.date;
      if (!last || !String(last).trim()) return true;
      const when = new Date(last);
      if (Number.isNaN(when.getTime())) return true;
      const startOfToday = new Date();
      startOfToday.setHours(0, 0, 0, 0);
      return when >= startOfToday;
    })
    .sort((a, b) => pinRank(a) - pinRank(b) || byDate(a, b, wantsOnDemand));

  const grid = document.createElement('div');
  grid.className = 'event-grid';
  items.forEach((item) => grid.append(cardHTML(item)));
  block.append(grid);

  // per-view count depends on the viewport, so always build the carousel for 2+ cards
  if (items.length > 1) {
    grid.classList.add('events-track');
    buildCarousel(block, grid);
  }

  // Click tracking: prod's rw_cards_container carousel — each .event-card is an rw_card_N slot and
  // the arrows report rw_carousel_control (eventArrowPayload). key:'cards' so the CTA ids
  // (cards:<label>, via the label fallback) resolve the sheet's authored wa-links; linkName:false.
  return trackAs('rw_cards_container', block, {
    key: 'cards',
    linkName: false,
    payload: eventArrowPayload,
    items: {
      '.event-grid, .event-grid > *': (i, el) => (el.classList.contains('event-grid') ? 'carousel' : `rw_card_${i}`),
      '.events-controls': 'carousel',
    },
  });
}

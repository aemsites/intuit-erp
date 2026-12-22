/**
 * Bootstraps the self-contained Vev "Future of Finance" experience.
 *
 * The experience is a Vev SPA: report-embed.min.js is the original Vev embed
 * bundle (markup + inline styles + runtime loaders), stored in this repo. It
 * must run as a real <script> so `document.currentScript.after()` can mount the
 * markup in place and the Vev React runtime initializes its scroll interactions
 * — injecting the markup via innerHTML instead leaves the animations unwired.
 * So we append the bundle as a script inside the widget rather than fetching it.
 *
 * The bundle carries two local patches (search `eds-carousel-fix` and `eds-lcp-fix`):
 * - eds-carousel-fix: appends a <style> to its shadow root so the testimonial carousel's
 *   stacked quote frames hug their content and reveal one at a time, instead of stretching
 *   to the full grid row and overlapping under the EDS runtime.
 * - eds-lcp-fix: the hero <img> (the page's LCP element) gets fetchpriority="high".
 *
 * Performance: this widget is the first section, so its hero image is the LCP. The image
 * only exists inside the embed's JS string, so the browser can't discover it until the
 * bundle has downloaded and run. We therefore warm the Vev origins and preload the hero
 * image (same srcset the bundle renders) as soon as this module executes.
 */

const VEV_CDN = 'https://cdn.vev.design';
const VEV_JS = 'https://js.vev.design';
const HERO_PATH = 'private/xbLUnBP4YERTZZCT52YhedWDsil1/image/EXjDdwnvgZ_2l1llo.jpg';
const HERO_WIDTHS = [320, 640, 960, 1280];

function addHint(rel, attrs) {
  const link = document.createElement('link');
  link.rel = rel;
  Object.entries(attrs).forEach(([k, v]) => link.setAttribute(k, v));
  document.head.append(link);
}

/**
 * Preconnects to the Vev origins and preloads the hero image. Runs once.
 */
function warmUp() {
  if (document.head.querySelector('link[data-vev-hint]')) return;
  addHint('preconnect', { href: VEV_CDN, crossorigin: '', 'data-vev-hint': '' });
  addHint('preconnect', { href: VEV_JS, crossorigin: '', 'data-vev-hint': '' });
  const img = (w) => `${VEV_CDN}/cdn-cgi/image/f=auto,q=82${w ? `,w=${w}` : ''}/${HERO_PATH}`;
  const srcset = [...HERO_WIDTHS.map((w) => `${img(w)} ${w}w`), `${img()} 2000w`].join(',');
  addHint('preload', {
    as: 'image',
    imagesrcset: srcset,
    fetchpriority: 'high',
    'data-vev-hint': '',
  });
}

export default async function decorate(widget) {
  if (widget.querySelector('script[data-vev-embed]')) return;
  warmUp();
  const script = document.createElement('script');
  script.src = new URL('./report-embed.min.js', import.meta.url).href;
  script.dataset.vevEmbed = '';
  widget.appendChild(script);
}

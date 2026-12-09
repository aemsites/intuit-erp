const MP4_RE = /\.mp4(?:$|[?#])/i;

export const isMp4Link = (a) => MP4_RE.test(a.getAttribute('href') || '');

/** Turns `.mp4` links into a looping video (image = poster); returns a play/pause re-check. */
export function decorateVideo(container, { isActive = () => true } = {}) {
  const links = [...container.querySelectorAll('a[href]')].filter(isMp4Link);
  if (!links.length) return () => {};
  const compact = window.matchMedia('(width < 1024px)').matches;
  const src = ((compact && links[1]) || links[0]).getAttribute('href');
  links.forEach((a) => {
    const p = a.closest('p');
    if (p && container.contains(p) && !p.querySelector('picture, img')) p.remove(); else a.remove();
  });

  const posterImg = container.querySelector('img');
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
  let onScreen = false;
  const play = () => video.play().catch(sync);
  const update = () => {
    if (onScreen && isActive() && !userPaused) play();
    else if (!video.paused) video.pause();
  };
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
  container.append(frame);

  new IntersectionObserver(([entry]) => {
    onScreen = entry.isIntersecting;
    update();
  }, { threshold: 0.25 }).observe(frame);

  return update;
}

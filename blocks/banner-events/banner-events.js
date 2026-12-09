/**
 * Banner events: centered headline + supporting copy over a gradient background.
 * Authored as a single cell (heading, then copy). An optional image (in its own row or
 * in the cell) replaces the default gradient background.
 * @param {Element} block The block element
 */
export default function decorate(block) {
  const copy = document.createElement('div');
  copy.className = 'banner-events-copy';
  let bgSrc = '';

  [...block.children].forEach((row) => {
    [...row.children].forEach((cell) => {
      const pic = cell.querySelector('picture, img');
      const hasText = cell.textContent.trim();
      if (pic && !hasText) {
        bgSrc = bgSrc || (pic.querySelector('img') || pic).currentSrc || (pic.querySelector('img') || pic).src;
        return;
      }
      cell.querySelectorAll('picture, img').forEach((el) => {
        bgSrc = bgSrc || (el.querySelector('img') || el).src;
        el.remove();
      });
      copy.append(...cell.childNodes);
    });
  });

  copy.querySelectorAll('p').forEach((p) => {
    if (!p.textContent.trim() && !p.children.length) p.remove();
  });

  block.replaceChildren(copy);
  if (bgSrc) {
    block.style.setProperty('--banner-events-bg', `url("${bgSrc}")`);
    block.classList.add('custom-bg');
  }
}

/**
 * help-rail — right-hand rail of a help article: promo cards + related articles.
 * Placed in the same section as help-article-header, which turns the section into
 * "article | rail" on desktop (the rail drops below the article on mobile).
 *
 * Authored structure: one row per rail item, one cell each. The item type is
 * detected from its content:
 *   - contains a list (ul)        → "Related articles": heading (h3/h4), then a list where each
 *                                   item is a link followed by the author line ("By QuickBooks")
 *   - contains an image           → promo card (heading, image, text, **bold link** button)
 *   - anything else               → sign-in card (heading, text, **bold link** button)
 *
 * CSS: blocks/help-rail/help-rail.css
 */
export default function decorate(block) {
  const items = [...block.children].map((row) => {
    const cell = row.firstElementChild;
    if (!cell) return null;

    const item = document.createElement(cell.querySelector('ul') ? 'nav' : 'div');
    if (cell.querySelector('ul')) {
      item.className = 'help-rail-related';
      item.setAttribute('aria-label', cell.querySelector('h1, h2, h3, h4')?.textContent.trim() || 'Related articles');
    } else if (cell.querySelector('img')) {
      item.className = 'help-rail-card help-rail-promo';
    } else {
      item.className = 'help-rail-card help-rail-signin';
    }
    item.innerHTML = cell.innerHTML;
    return item;
  }).filter(Boolean);

  block.replaceChildren(...items);
}

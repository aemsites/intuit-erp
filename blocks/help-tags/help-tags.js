/**
 * help-tags — row of small grey pills ("applies to" products) at the end of a help article.
 *
 * Authored structure (1 row, 1 cell): a bulleted list, one product per item.
 * Items that are links stay links.
 *
 * CSS: blocks/help-tags/help-tags.css
 */
export default function decorate(block) {
  const items = [...block.querySelectorAll('li')];
  const list = document.createElement('ul');
  list.className = 'help-tags-list';
  items.forEach((li) => {
    const tag = document.createElement('li');
    tag.innerHTML = li.innerHTML;
    list.append(tag);
  });
  block.replaceChildren(list);
}

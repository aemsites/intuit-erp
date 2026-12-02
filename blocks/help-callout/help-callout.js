/**
 * help-callout — short highlighted message inside a help article.
 *
 * Variants:
 *   (default) / tip — optional icon image + one paragraph, no box
 *   note            — paragraph inside a bordered box ("Note: …")
 *   vote            — centered grey bar ("You must sign in to vote")
 *
 * Authored structure (1 row):
 *   cell 1 — optional icon image (omit the cell, or leave it without an image, for none)
 *   cell 2 — the message (links and bold allowed)
 * A single-cell row is treated as the message only.
 *
 * CSS: blocks/help-callout/help-callout.css
 */
export default function decorate(block) {
  const row = block.firstElementChild;
  if (!row) return;
  const cells = [...row.children];
  const textCell = cells[cells.length - 1];
  const iconCell = cells.length > 1 ? cells[0] : null;

  const box = document.createElement('div');
  box.className = 'help-callout-box';

  const icon = iconCell && iconCell.querySelector('img');
  if (icon) {
    icon.classList.add('help-callout-icon');
    icon.setAttribute('loading', 'lazy');
    box.append(icon.closest('picture') || icon);
  }

  const text = document.createElement('div');
  text.className = 'help-callout-text';
  text.innerHTML = textCell.innerHTML;
  box.append(text);

  block.replaceChildren(box);
}

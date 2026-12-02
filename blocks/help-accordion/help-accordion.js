/**
 * help-accordion — collapsed expandable sections for step-by-step help content.
 *
 * Authored structure: one row per section, collapsed by default.
 *   cell 1 — the section title
 *   cell 2 — the content (typically an ordered list of steps; rich text allowed)
 * Built on native <details>/<summary>, so it is keyboard accessible with no extra script.
 *
 * CSS: blocks/help-accordion/help-accordion.css
 */
const CHEVRON = '<svg class="help-accordion-chevron" width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M18.53 10.03 12 16.56l-6.53-6.53 1.06-1.06L12 14.44l5.47-5.47 1.06 1.06Z"/></svg>';

export default function decorate(block) {
  const items = [...block.children].map((row) => {
    const [titleCell, bodyCell] = [...row.children];
    if (!titleCell) return null;

    const details = document.createElement('details');
    details.className = 'help-accordion-item';

    const summary = document.createElement('summary');
    const title = document.createElement('span');
    title.textContent = titleCell.textContent.trim();
    summary.append(title);
    summary.insertAdjacentHTML('beforeend', CHEVRON);

    const body = document.createElement('div');
    body.className = 'help-accordion-body';
    if (bodyCell) body.innerHTML = bodyCell.innerHTML;

    details.append(summary, body);
    return details;
  }).filter(Boolean);

  block.replaceChildren(...items);
}

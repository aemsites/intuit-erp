/**
 * help-article-header — header of a Learn & Support help article: author badge,
 * article title (h1) and a meta line (byline • likes • last updated).
 *
 * It is also the layout anchor of the article page: it groups everything in its
 * section except the `help-rail` wrapper into a main column so the section can
 * render as "article | right rail" on desktop (see the CSS).
 *
 * Authored structure (3 rows):
 *   Row 1 — cell 1: author image, cell 2: author name (p) + organisation (p)
 *   Row 2 — cell 1: the article title (heading)
 *   Row 3 — cell 1: byline ("By Intuit"), cell 2: likes (number), cell 3: last updated text
 *
 * CSS: blocks/help-article-header/help-article-header.css
 */

const THUMB = '<svg class="help-article-header-icon" width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M9 21h9c.83 0 1.54-.5 1.84-1.22l3.02-7.05c.09-.23.14-.47.14-.73v-2c0-1.1-.9-2-2-2h-6.31l.95-4.57.03-.32c0-.41-.17-.79-.44-1.06L14.17 1 7.59 7.59C7.22 7.95 7 8.45 7 9v10c0 1.1.9 2 2 2Zm0-12 4.34-4.34L12 10h9v2l-3 7H9V9ZM1 9h4v12H1z"/></svg>';
const CLOCK = '<svg class="help-article-header-icon" width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9.25" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M12 6.5V12l3.5 2" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';

/**
 * Groups every direct child of the section (except the right rail) into one main
 * column element, leaving the rail as its sibling.
 * @param {Element} block the help-article-header block
 */
function buildLayout(block) {
  const section = block.closest('.section');
  if (!section || section.querySelector(':scope > .help-article-main')) return;
  const rail = section.querySelector(':scope > .help-rail-wrapper');
  const main = document.createElement('div');
  main.className = 'help-article-main';
  [...section.children].forEach((child) => {
    if (child !== rail) main.append(child);
  });
  section.prepend(main);
}

const textOf = (el) => (el ? el.textContent.trim() : '');

export default function decorate(block) {
  const [authorRow, titleRow, metaRow] = [...block.children];

  const header = document.createElement('div');
  header.className = 'help-article-header-inner';

  // author badge
  if (authorRow) {
    const [imgCell, nameCell] = [...authorRow.children];
    const author = document.createElement('div');
    author.className = 'help-article-header-author';
    const pic = imgCell && imgCell.querySelector('picture, img');
    if (pic) author.append(pic);
    const lines = nameCell ? [...nameCell.querySelectorAll('p')] : [];
    const names = document.createElement('div');
    names.className = 'help-article-header-names';
    const name = document.createElement('span');
    name.className = 'help-article-header-name';
    name.textContent = lines.length ? textOf(lines[0]) : textOf(nameCell);
    names.append(name);
    if (lines[1]) {
      const org = document.createElement('span');
      org.textContent = textOf(lines[1]);
      names.append(org);
    }
    author.append(names);
    header.append(author);
  }

  // title
  if (titleRow) {
    const heading = titleRow.querySelector('h1, h2, h3');
    const h1 = document.createElement('h1');
    h1.textContent = heading ? textOf(heading) : textOf(titleRow);
    header.append(h1);
  }

  // meta line
  if (metaRow) {
    const [byline, likes, updated] = [...metaRow.children].map(textOf);
    const meta = document.createElement('p');
    meta.className = 'help-article-header-meta';
    const parts = [];
    if (byline) parts.push(`<span class="help-article-header-byline">${byline}</span>`);
    if (likes) parts.push(`<span class="help-article-header-likes">${THUMB}<span>${likes}</span></span>`);
    if (updated) parts.push(`<span class="help-article-header-updated">${CLOCK}<span>${updated}</span></span>`);
    meta.innerHTML = parts.join('<span class="help-article-header-sep" aria-hidden="true">•</span>');
    header.append(meta);
  }

  block.replaceChildren(header);
  buildLayout(block);
}

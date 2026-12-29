// The long-text pages (Use the data, About): a sticky list of contents beside a column of sections.

import { h } from './util.js?v=f7be764fc4';

export const DOI = (doi, text) => h('a', { href: 'https://doi.org/' + doi, rel: 'noopener', target: '_blank' }, text);

/**
 * groups: [[heading or null, [[id, title, ...body], ...]], ...]. The first section carries the page's h1.
 * `target`: the id of the section to open on (`#/about?trees`).
 */
export function renderProse(root, groups, target) {
  let first = true;
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const secs = [];
  const toc = groups.map(([heading, sections]) => [
    h('p', { class: 'toc-h' }, heading),
    h(
      'ul',
      null,
      sections.map(([id, title, ...body]) => {
        const el = h('section', { class: 'prose-sec', id: 'sec-' + id, 'aria-labelledby': 'h-' + id }, h(first ? 'h1' : 'h2', { id: 'h-' + id, class: first ? 'lead' : null }, title), ...body);
        first = false;
        secs.push(el);
        return h('li', null, h('button', { type: 'button', class: 'linkbtn', onclick: () => el.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' }) }, title));
      }),
    ),
  ]);
  // Beside the text the contents are always open; above it, on a narrow window, they are folded so the page starts with its title.
  const beside = matchMedia('(min-width: 901px)');
  const fold = h('details', { open: beside.matches }, h('summary', null, 'On this page'), toc);
  const onWidth = () => (fold.open = beside.matches);
  beside.addEventListener('change', onWidth);
  root.replaceChildren(h('div', { class: 'page about' }, h('nav', { class: 'toc', 'aria-label': 'On this page' }, fold), h('div', { class: 'prose-col' }, secs)));
  const open = target && secs.find((el) => el.id === 'sec-' + target);
  if (open) requestAnimationFrame(() => open.scrollIntoView({ block: 'start' }));
  return () => beside.removeEventListener('change', onWidth);
}

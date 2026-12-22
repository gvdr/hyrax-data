// The long-text pages (Use the data, About): a sticky list of contents beside a column of sections.

import { h } from './util.js?v=d0ded1f472';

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
  root.replaceChildren(h('div', { class: 'page about' }, h('nav', { class: 'toc', 'aria-label': 'On this page' }, toc), h('div', { class: 'prose-col' }, secs)));
  const open = target && secs.find((el) => el.id === 'sec-' + target);
  if (open) requestAnimationFrame(() => open.scrollIntoView({ block: 'start' }));
}

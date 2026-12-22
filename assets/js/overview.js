// The home page: what the collection is, the ways into it, and what a download holds. The tools (table, timeline, quality plot) are on the
// Datasets page and the interactive figure is on the Metaweb page.

import { h, fmtInt } from './util.js?v=d0ded1f472';
import { buildHero } from './hero.js?v=d0ded1f472';
import { TYPES, TREES, TIMES, isNetwork, setsHref } from './facets.js?v=d0ded1f472';

const testOf = (list, key) => list.find((x) => x[0] === key)[2];

export function renderOverview(root, app) {
  const nets = app.sets.filter(isNetwork);
  const count = (test) => nets.filter(test).length;
  const nBoth = count(testOf(TREES, 'both'));
  const nPast = count(testOf(TIMES, 'past'));

  const hero = buildHero(app, {
    title: 'Species interaction networks linked to dated phylogenies',
    name: [h('b', null, 'DAT HYRAX'), ': ', h('b', null, 'DAT'), 'ed p', h('b', null, 'HY'), 'logenies and ', h('b', null, 'R'), 'ecords of ', h('b', null, 'A'), 'ncient and e', h('b', null, 'X'), 'tant interactions'],
    framing: `The collection brings ${fmtInt(nets.length)} interaction datasets from published sources into one format and matches their taxa to dated trees. ${fmtInt(nBoth)} have a tree on both sides of the network, and ${fmtInt(nPast)} hold past links beside present-day ones. Pick a dataset, download it, and run your own analysis.`,
    actions: h('p', { class: 'hero-actions' }, h('a', { class: 'btn', href: setsHref() }, 'Find a dataset'), h('a', { class: 'btn ghost', href: '#/guide' }, 'Use the data')),
  });

  const entry = (href, label, note, n) => h('li', null, h('a', { href }, label), n == null ? null : h('span', { class: 'n' }, fmtInt(n)), note ? h('p', null, note) : null);
  const column = (title, items) => h('div', null, h('h3', null, title), h('ul', { class: 'ways' }, items));
  const ways = h(
    'section',
    { class: 'home-sec', 'aria-labelledby': 'ways-h' },
    h('h2', { id: 'ways-h' }, 'Start from what you need'),
    h(
      'div',
      { class: 'ways-grid' },
      column('By the data in them', [
        entry(setsHref({ trees: 'both' }), 'Networks with a dated tree on both sides', 'For cophylogeny, phylogenetic signal and ancestral reconstruction.', nBoth),
        entry(setsHref({ age: 'past' }), 'Networks with present and past links', 'Fit on the present, then compare with what was recorded in the past.', nPast),
        entry(setsHref({ age: 'deep' }), 'Links older than 2.58 million years', 'Fossil assemblages, from the Cambrian to the Neogene.', count(testOf(TIMES, 'deep'))),
        entry(setsHref({ kind: 'foodweb' }), 'Food webs', 'One set of taxa, eating and eaten.', count((s) => s.kind === 'foodweb')),
      ]),
      column('By interaction', TYPES.filter(([k]) => k !== 'other').map(([k, label]) => entry(setsHref({ type: k }), label, null, count((s) => s.types.includes(k))))),
      column('Across all datasets', [
        entry('#/metaweb', 'Metaweb', 'Every link in one table. Look up a taxon and see its recorded partners.'),
        entry('#/metatree', 'Metatree', 'The clade trees joined on one time axis.'),
        entry(setsHref({ kind: 'tree_resource' }), 'Reference trees', 'Dated trees on their own, without interactions.', app.sets.length - nets.length),
      ]),
    ),
  );

  const file = (name, what) => [h('dt', null, name), h('dd', null, what)];
  const inside = h(
    'section',
    { class: 'home-sec', 'aria-labelledby': 'zip-h' },
    h('h2', { id: 'zip-h' }, 'What you download'),
    h('p', { class: 'prose' }, 'One zip per dataset, always laid out the same way. taxa.csv is the bridge between the network and the trees.'),
    h(
      'dl',
      { class: 'facts files' },
      file('links.csv', 'Who interacts with whom, with the interaction, time layer, evidence type and references of each link.'),
      file('taxa.csv', 'Every taxon in the network and the tree tip it corresponds to.'),
      file('trees/', 'The dated trees, in Newick format with branch lengths in millions of years.'),
      file('README.md', 'How the dataset was built, its known problems, its licence and what to cite.'),
    ),
    h('p', null, h('a', { href: '#/guide?load' }, 'Load a dataset in R'), ' · ', h('a', { href: '#/set/birds_plants' }, 'See an example: birds and plant families')),
  );

  const note = h(
    'section',
    { class: 'home-sec', 'aria-label': 'What the data can support' },
    h('p', { class: 'prose' }, 'These datasets are inputs for inference. Nothing here establishes that a particular ancient interaction took place. ', h('a', { href: '#/about' }, 'About the collection'), '.'),
  );

  root.replaceChildren(h('div', { class: 'page overview' }, hero.el, ways, inside, note));
  return hero.destroy;
}

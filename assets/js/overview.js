// The home page: what the collection is, the ways into it, and what a download holds. The tools (table, timeline, quality plot) are on the
// Datasets page and the interactive figure is on the Metaweb page.

import { h, fmtInt } from './util.js?v=737f9b0789';
import { buildHero } from './hero.js?v=737f9b0789';
import { TYPES, TREES, TIMES, isNetwork, setsHref } from './facets.js?v=737f9b0789';

const testOf = (list, key) => list.find((x) => x[0] === key)[2];

export function renderOverview(root, app) {
  const nets = app.sets.filter(isNetwork);
  const count = (test) => nets.filter(test).length;
  const nBoth = count(testOf(TREES, 'both'));
  const nPast = count(testOf(TIMES, 'past'));
  // Networks of one survey or compilation share a citation: count each citation once.
  const nSources = new Set(nets.map((x) => (x.citation || x.id).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim())).size;

  const hero = buildHero(app, {
    title: 'Species interaction networks linked to dated phylogenies',
    name: [h('b', null, 'DAT HYRAX'), ': ', h('b', null, 'DAT'), 'ed p', h('b', null, 'HY'), 'logenies and ', h('b', null, 'R'), 'ecords of ', h('b', null, 'A'), 'ncient and e', h('b', null, 'X'), 'tant interactions'],
    framing: `${fmtInt(nets.length)} interaction networks from ${fmtInt(nSources)} cited sources (a compilation counts once), in one format and matched to dated phylogenies: ${fmtInt(nBoth)} with trees on both sides, ${fmtInt(nPast)} spanning present and past layers.`,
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
      column('By coverage and time', [
        entry(setsHref({ trees: 'both' }), 'Trees on both sides', 'Cophylogeny, phylogenetic signal and ancestral reconstruction.', nBoth),
        entry(setsHref({ age: 'past' }), 'Present and past links', 'Modern networks paired with historical or fossil layers.', nPast),
        entry(setsHref({ age: 'deep' }), 'Links older than 2.58 Ma', 'Fossil assemblages, Cambrian to Neogene.', count(testOf(TIMES, 'deep'))),
        entry(setsHref({ kind: 'foodweb' }), 'Food webs', 'Consumers and resources in one network.', count((s) => s.kind === 'foodweb')),
      ]),
      column('By interaction', TYPES.filter(([k]) => k !== 'other').map(([k, label]) => entry(setsHref({ type: k }), label, null, count((s) => s.types.includes(k))))),
      column('Across all datasets', [
        entry('#/metaweb', 'Metaweb', 'All recorded links in one searchable table.'),
        entry('#/metatree', 'Metatree', 'Published clade chronograms joined on one time axis.'),
        entry(setsHref({ kind: 'tree_resource' }), 'Reference trees', 'Standalone dated trees without interaction links.', app.sets.length - nets.length),
      ]),
    ),
  );

  const file = (name, what) => [h('dt', null, name), h('dd', null, what)];
  const inside = h(
    'section',
    { class: 'home-sec', 'aria-labelledby': 'zip-h' },
    h('h2', { id: 'zip-h' }, 'What you download'),
    h('p', { class: 'prose' }, 'One zip per dataset, always in the same layout:'),
    h(
      'dl',
      { class: 'facts files' },
      file('links.csv', 'Interaction pairs, type, time layer, evidence and references.'),
      file('taxa.csv', 'Taxa mapped to tree tips.'),
      file('trees/', 'Dated Newick trees (branch lengths in Myr).'),
      file('README.md', 'Build notes, caveats, licence and citation.'),
    ),
    h('p', null, h('a', { href: '#/guide?load' }, 'Load in R'), ' · ', h('a', { href: '#/set/birds_plants' }, 'Example: birds and plant families')),
  );

  const note = h(
    'section',
    { class: 'home-sec', 'aria-label': 'What the data can support' },
    h('p', { class: 'prose' }, 'These datasets are inputs for inference; nothing here validates a particular ancient interaction. ', h('a', { href: '#/about' }, 'About the collection'), '.'),
  );

  root.replaceChildren(h('div', { class: 'page overview' }, hero.el, ways, inside, note));
  return hero.destroy;
}

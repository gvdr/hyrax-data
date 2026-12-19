import { h, fmtInt } from './util.js';
import { resetLinked } from './linked.js';
import { buildRuler } from './ruler.js';
import { buildPlot } from './plot.js';
import { buildHero } from './hero.js';
import { buildExample } from './example.js';
import { pendingCounts, pendingText } from './waiting.js';
import { helpReview, reviewOf } from './review.js';
import { buildSetsTable, FILTER, filterToQuery, filterFromQuery } from './settable.js';

export function renderOverview(root, app) {
  resetLinked();
  const { sets, navigate } = app;
  const table = buildSetsTable(sets, { mode: 'compact', navigate });
  const ruler = buildRuler(sets, { navigate, onAgeFilter: (a) => table.setAgeEq(a) });
  const plot = buildPlot(sets, { navigate });
  const idx = app.index;

  const hero = buildHero(
    app,
    'How much can present-day interaction networks and dated trees say about past interactions?',
    'HYRAX collects the inputs: networks, phylogenies and dated layers. They are not validated ancient interactions; the quality plot shows how far each set can be trusted as input.',
  );
  const example = buildExample(app);

  const work = h(
    'div',
    { class: 'work' },
    plot.el,
    h('section', { class: 'sets-panel', 'aria-labelledby': 'sets-h' }, h('h2', { id: 'sets-h' }, 'Sets'), table.bar, table.wrap),
  );

  const kinds = {};
  for (const s of sets) kinds[s.kind] = (kinds[s.kind] || 0) + 1;
  const multi = sets.filter((s) => s.layers.length > 1);
  const deep = sets.filter((s) => s.oldest != null && s.oldest > 2.58);
  const read = h(
    'section',
    { class: 'read' },
    h(
      'div',
      { class: 'prose' },
      h('h2', null, 'What is here'),
      h(
        'p',
        null,
        `${idx.n_sets - (kinds.tree_resource || 0)} interaction sets: ${kinds.bipartite || 0} bipartite, ${kinds.foodweb || 0} food webs and ${kinds.multitime || 0} multi-time, plus ${kinds.tree_resource || 0} reference trees (dated phylogenies with no interaction data, used to place taxa). Each pairs links with dated trees for the clades that interact. ${multi.length} sets carry more than one time layer, and ${deep.length} reach back beyond the Quaternary.`,
      ),
      h(
        'p',
        null,
        `Full data are published for the ${idx.n_open} sets that may be redistributed: those under an open licence, those under a non-commercial licence (free to reuse for non-commercial work, with attribution), and those whose source states no licence, which are shared as factual data with the source to cite. ${idx.n_metadata_only ? `The other ${idx.n_metadata_only} are restricted by their source and appear with counts, quality and a link to it, and say why nothing more is shown.` : 'Every set has its data.'}`,
      ),
      h('p', null, h('a', { href: '#/sets' }, 'All sets'), ' · ', h('a', { href: '#/catalogue' }, 'Candidates not yet built'), ' · ', h('a', { href: '#/about' }, 'About HYRAX')),
    ),
  );

  const pend = pendingCounts(idx.pending);
  const pendLine = pend ? h('p', { class: 'pending' }, pendingText(pend), '. ', h('a', { href: '#/catalogue?waiting=any' }, 'See them in the catalogue'), '.') : null;
  // Help review: the unreviewed sets where a reviewer is most useful, and how far the review has got.
  const rc = idx.review_counts && typeof idx.review_counts === 'object' ? idx.review_counts : null;
  const nTotal = sets.length;
  const nReviewed = rc && Number.isFinite(Number(rc.reviewed)) ? Number(rc.reviewed) : sets.filter((x) => reviewOf(x).status === 'reviewed').length;
  const todo = helpReview(sets, 6);
  const helpLine = todo.length
    ? h(
        'p',
        { class: 'pending help' },
        h('b', null, 'Help review. '),
        `${fmtInt(nReviewed)} of ${fmtInt(nTotal)} sets are reviewed. Sets to start with: `,
        todo.map((x, i) => [i ? ', ' : null, h('a', { href: '#/set/' + x.id }, x.id)]),
        '. ',
        h('a', { href: '#/sets?review=unreviewed' }, 'All unreviewed sets'),
        '.',
      )
    : null;
  root.replaceChildren(h('div', { class: 'page overview' }, hero.el, example ? example.el : null, pendLine, helpLine, ruler.el, work, read));
  table.update();
  return () => {
    hero.destroy();
    if (example) example.destroy();
    ruler.destroy();
    plot.destroy();
  };
}

export function renderSets(root, app, query) {
  resetLinked();
  const { sets, navigate } = app;
  filterFromQuery(query);
  const table = buildSetsTable(sets, {
    mode: 'full',
    navigate,
    onQuery: () => {
      const qs = filterToQuery();
      history.replaceState(null, '', '#/sets' + (qs ? '?' + qs : ''));
    },
  });
  const ruler = buildRuler(sets, { navigate, onAgeFilter: (a) => table.setAgeEq(a) });
  const head = h(
    'section',
    { class: 'page-head' },
    h('h1', null, 'Sets'),
    h('p', null, `${fmtInt(app.index.n_sets)} sets in all (interaction sets and reference trees): ${fmtInt(app.index.n_open)} with data${app.index.n_metadata_only ? `, ${fmtInt(app.index.n_metadata_only)} metadata-only` : ''}. The table lists interaction sets; the kind filter also lists the reference trees. Filter by kind, age or openness, sort any column, and open a set for its tree, matrix, layers, licence and download.`),
  );
  root.replaceChildren(h('div', { class: 'page sets-page' }, ruler.el, head, h('section', { class: 'sets-panel full', 'aria-label': 'Sets table' }, table.bar, table.wrap)));
  table.update();
  return () => ruler.destroy();
}

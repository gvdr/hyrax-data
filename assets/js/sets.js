import { h, fmtInt } from './util.js?v=73a193c781';
import { resetLinked } from './linked.js?v=73a193c781';
import { buildRuler } from './ruler.js?v=73a193c781';
import { buildSetsTable, filterToQuery, filterFromQuery } from './settable.js?v=73a193c781';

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
  const rulerSlot = h('div', { class: 'ruler lazy-ruler' }); // the ruler is built a frame later: the table is what the page is for
  const head = h(
    'section',
    { class: 'page-head' },
    h('h1', null, 'Sets'),
    h('p', null, `${fmtInt(app.index.n_sets)} entries in total (interaction datasets and reference trees), ${app.index.n_open === app.index.n_sets ? 'all with downloadable data' : `${fmtInt(app.index.n_open)} with data and ${fmtInt(app.index.n_metadata_only)} metadata-only`}. By default the table lists interaction sets; use the kind filter to include standalone reference trees. Open any row to view its phylogeny, matrix, time layers, licence, and download.`),
  );
  root.replaceChildren(h('div', { class: 'page sets-page' }, rulerSlot, head, h('section', { class: 'sets-panel full', 'aria-label': 'Sets table' }, table.bar, table.wrap)));
  table.update();
  let ruler = null;
  let alive = true;
  requestAnimationFrame(() =>
    setTimeout(() => {
      if (!alive) return;
      ruler = buildRuler(sets, { navigate, onAgeFilter: (a) => table.setAgeEq(a) });
      rulerSlot.replaceWith(ruler.el);
    }),
  );
  return () => {
    alive = false;
    if (ruler) ruler.destroy();
  };
}

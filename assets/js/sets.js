import { h, fmtInt } from './util.js?v=c93b1d0436';
import { resetLinked } from './linked.js?v=c93b1d0436';
import { isNetwork, segmented } from './facets.js?v=c93b1d0436';
import { buildSetsTable, FILTER, filterToQuery, filterFromQuery } from './settable.js?v=c93b1d0436';

const VIEWS = [
  ['list', 'List'],
  ['timeline', 'Timeline'],
  ['quality', 'Quality plot'],
];

export function renderSets(root, app, query) {
  resetLinked();
  const { sets, navigate } = app;
  filterFromQuery(query);
  const saveUrl = () => {
    const qs = filterToQuery();
    history.replaceState(null, '', '#/sets' + (qs ? '?' + qs : ''));
  };
  const table = buildSetsTable(app, { onQuery: saveUrl });
  const rulerSlot = h('div', { hidden: true });
  const plotSlot = h('div', { hidden: true });
  const parts = new Map();
  let alive = true;

  // The timeline and the plot are built the first time they are opened. Both follow the filters: marks of filtered-out datasets are dimmed.
  const mount = async (view) => {
    if (view === 'list' || parts.has(view)) return;
    parts.set(view, null);
    const part =
      view === 'timeline'
        ? (await import('./ruler.js?v=c93b1d0436')).buildRuler(sets, { navigate, onAgeFilter: (a) => table.setAgeEq(a) })
        : (await import('./plot.js?v=c93b1d0436')).buildPlot(sets, { navigate });
    if (!alive) return part.destroy();
    parts.set(view, part);
    (view === 'timeline' ? rulerSlot : plotSlot).append(part.el);
    table.update();
  };
  const show = (view) => {
    FILTER.view = view;
    rulerSlot.hidden = view !== 'timeline';
    plotSlot.hidden = view !== 'quality';
    table.wrap.hidden = view === 'quality';
    mount(view);
  };

  const nets = sets.filter(isNetwork).length;
  const head = h(
    'section',
    { class: 'page-head' },
    h('h1', null, 'Datasets'),
    h('p', null, `${fmtInt(nets)} interaction networks, listed with the best tree coverage first: the percentage is the share of links whose taxa are tips of a dated tree. Where few are, many datasets also come as a network of families. Open one to see its trees and matrix, sources and licence, or download it from here. `, h('a', { href: '#/guide' }, 'How to use the data'), '.'),
  );
  const views = segmented('View', VIEWS, FILTER.view, (v) => {
    show(v);
    table.update();
  });
  root.replaceChildren(
    h(
      'div',
      { class: 'page sets-page' },
      head,
      h('section', { class: 'sets-panel full', 'aria-label': 'Datasets' }, table.bar, h('div', { class: 'view-row' }, views, table.count), rulerSlot, plotSlot, table.wrap),
      h('p', { class: 'after-table' }, 'Looking for something that is not here? The ', h('a', { href: '#/catalogue' }, 'candidate list'), ' shows what is planned and what is waiting for its source files.'),
    ),
  );
  show(FILTER.view);
  table.update();
  return () => {
    alive = false;
    for (const p of parts.values()) if (p) p.destroy();
  };
}

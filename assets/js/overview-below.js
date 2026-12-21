// The overview below the hero: the time ruler, the quality plot and the sets table. Built after the hero is drawn, each in its own task.

import { buildRuler } from './ruler.js?v=3ea6e57508';
import { buildPlot } from './plot.js?v=3ea6e57508';
import { buildSetsTable } from './settable.js?v=3ea6e57508';
import { h, yieldNow } from './util.js?v=3ea6e57508';

export async function buildBelow(app, rulerSlot, work, alive) {
  const { sets, navigate } = app;
  const parts = [];
  const table = buildSetsTable(sets, { mode: 'compact', navigate });
  await yieldNow();
  if (!alive()) return { destroy() {} };
  const ruler = buildRuler(sets, { navigate, onAgeFilter: (a) => table.setAgeEq(a) });
  parts.push(ruler);
  rulerSlot.replaceWith(ruler.el);
  await yieldNow();
  if (!alive()) return { destroy: () => parts.forEach((p) => p.destroy()) };
  const plot = buildPlot(sets, { navigate });
  parts.push(plot);
  work.classList.remove('lazy');
  work.replaceChildren(plot.el, h('section', { class: 'sets-panel', 'aria-labelledby': 'sets-h' }, h('h2', { id: 'sets-h' }, 'Sets'), table.bar, table.wrap));
  await yieldNow();
  if (alive()) table.update();
  return { destroy: () => parts.forEach((p) => p.destroy()) };
}

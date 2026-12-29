import { h, tip, roving, fmtAge, observeWidth } from './util.js?v=abfe67b548';
import { rulerPos, periodBar, AXIS_MARKS, axisLabel, ageWords, fmtAgeFull } from './ics.js?v=abfe67b548';
import { register, bindHot, setHot } from './linked.js?v=abfe67b548';

/**
 * The deep-time ruler: the oldest layer of every dataset, Cambrian to present on a log scale.
 * A mark always stands at its age. Datasets that fall within a few pixels share one mark, which is taller and carries
 * their number; they are never spread along the axis, where a shift would read as another age.
 */
export function buildRuler(sets, { navigate, onAgeFilter }) {
  const placed = sets.filter((s) => s.oldest != null).sort((a, b) => b.oldest - a.oldest || (a.id < b.id ? -1 : 1));
  const unplaced = sets.length - placed.length;

  const cap = h(
    'p',
    { class: 'ruler-cap' },
    h('b', null, 'Oldest link layer per dataset'),
    ', Cambrian to present on a log scale (age + 0.01 Ma). Numbers count the datasets that share a mark.',
    unplaced ? ` ${unplaced} standalone reference trees omitted.` : null,
  );
  const ticks = h('div', { class: 'ticks' });
  const rw = h('div', {
    class: 'rw',
    role: 'group',
    'aria-label': 'Datasets placed by the age of their oldest layer. Left and right arrow keys move between marks; Enter opens the dataset, or lists the datasets that share the mark.',
  });
  const axis = h('div', { class: 'axis', 'aria-hidden': 'true' });
  let bar = periodBar(1200);
  rw.append(ticks, bar, axis);
  const el = h('section', { class: 'ruler', 'aria-label': 'Deep-time ruler' }, cap, rw);

  // One element per dataset carries its highlighted and dimmed states (linked.js); the mark it sits in shows them (site.css).
  const dots = placed.map((s) => {
    const dot = h('i');
    register(s.id, dot);
    return dot;
  });
  let marks = [];
  roving(rw, () => marks.map((m) => m.el));

  /** One dataset: its page. Several: the table, filtered to their ages. */
  const open = (m) => (m.members.length === 1 ? navigate('/set/' + m.members[0].id) : onAgeFilter([m.to, m.from]));
  const ages = (m) => (m.from === m.to ? fmtAge(m.from) : `${fmtAge(m.from)} to ${m.to === 0 ? 'present' : fmtAge(m.to)}`);

  for (const m of AXIS_MARKS) {
    const pos = rulerPos(m);
    const l = h('span', { text: axisLabel(m) });
    l.style.left = pos * 100 + '%';
    l.className = m === AXIS_MARKS[0] ? 'first' : m === 0 ? 'last' : m === 145 || m === 66 || m === 0.0117 ? 'opt' : '';
    axis.append(l);
  }

  const NEAR = 3; // px: closer marks could not be told apart
  function layout() {
    const W = rw.clientWidth;
    if (!W) return;
    // `placed` runs from old to young, so neighbours on the axis are neighbours in the list
    marks = [];
    placed.forEach((s, i) => {
      const x = rulerPos(s.oldest) * W;
      let m = marks[marks.length - 1];
      if (!m || x - m.x0 >= NEAR) marks.push((m = { x0: x, from: s.oldest, members: [], dots: [] }));
      m.to = s.oldest;
      m.members.push(s);
      m.dots.push(dots[i]);
    });
    const most = Math.max(...marks.map((m) => m.members.length));
    for (const m of marks) {
      // at the age most of its datasets have
      const n = new Map();
      for (const s of m.members) n.set(s.oldest, (n.get(s.oldest) || 0) + 1);
      m.x = rulerPos([...n].reduce((a, b) => (b[1] > a[1] ? b : a))[0]) * W;
      const one = m.members.length === 1;
      m.el = h(
        'button',
        {
          class: one ? 'tick' : 'tick many',
          type: 'button',
          tabindex: m === marks[0] ? 0 : -1,
          'aria-label': one ? `${m.members[0].id}, oldest layer ${ages(m)}` : `${m.members.length} datasets, oldest layer ${ages(m)}`,
          onclick: () => open(m),
        },
        m.dots,
        h('span'),
      );
      m.el.style.left = m.x + 'px';
      m.el.style.height = Math.round(12 + 16 * Math.sqrt((m.members.length - 1) / Math.max(1, most - 1))) + 'px';
      bindHot(m.el, () => m.members.map((s) => s.id));
    }
    ticks.replaceChildren(...marks.map((m) => m.el));
    const nb = periodBar(W);
    bar.replaceWith(nb);
    bar = nb;
  }
  const stopObserving = observeWidth(rw, layout);

  // Pointer: the nearest mark within a few pixels.
  const t = tip();
  function nearest(e) {
    const r = rw.getBoundingClientRect();
    const x = e.clientX - r.left;
    let best = null;
    let bd = 7;
    for (const m of marks) {
      const d = Math.abs(m.x - x);
      if (d < bd) {
        bd = d;
        best = m;
      }
    }
    return best;
  }
  rw.addEventListener('pointermove', (e) => {
    const c = nearest(e);
    if (!c) {
      setHot(null);
      t.hide();
      rw.style.cursor = '';
      return;
    }
    rw.style.cursor = 'pointer';
    setHot(c.members.map((s) => s.id));
    const lines = [h('b', { title: c.from === c.to ? fmtAgeFull(c.from) : null }, ages(c)), ` · ${[...new Set([ageWords(c.from), ageWords(c.to)])].join(' and ')}`, h('br')];
    const shown = c.members.slice(0, 6);
    for (const s of shown) lines.push(h('span', { class: 'tl' }, s.id), h('br'));
    if (c.members.length > shown.length) lines.push(`and ${c.members.length - shown.length} more`);
    if (c.members.length > 1) lines.push(h('br'), h('i', null, 'Click to filter the table to these datasets'));
    t.show(lines, e.clientX, e.clientY);
  });
  rw.addEventListener('pointerleave', () => {
    setHot(null);
    t.hide();
  });
  rw.addEventListener('click', (e) => {
    if (e.target.closest('.tick')) return;
    const c = nearest(e);
    if (!c) return;
    t.hide();
    open(c);
  });

  return {
    el,
    destroy() {
      stopObserving();
      t.hide();
    },
  };
}

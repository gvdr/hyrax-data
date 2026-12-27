import { h, tip, roving, fmtAge, observeWidth } from './util.js?v=fce204f3d3';
import { rulerPos, periodBar, AXIS_MARKS, axisLabel, ageWords, fmtAgeFull } from './ics.js?v=fce204f3d3';
import { register, bindHot, setHot } from './linked.js?v=fce204f3d3';

/**
 * The deep-time ruler: one tick per set at its oldest layer, Cambrian to present on a log scale.
 * Tall ticks are open sets, short ticks are metadata-only. Hover or focus highlights the set everywhere.
 */
export function buildRuler(sets, { navigate, onAgeFilter }) {
  const placed = sets.filter((s) => s.oldest != null).sort((a, b) => b.oldest - a.oldest || (a.id < b.id ? -1 : 1));
  const unplaced = sets.length - placed.length;

  const cap = h(
    'p',
    { class: 'ruler-cap' },
    h('b', null, 'Oldest link layer of each dataset'),
    `, Cambrian to present on a log scale (age + 0.01 Ma).${sets.some((s) => !s.open) ? ' Tall ticks: published data. Short ticks: metadata only.' : ''}`,
    unplaced ? ` ${unplaced} standalone reference trees have no link layers and are omitted.` : null,
  );
  const ticks = h('div', { class: 'ticks' });
  const rw = h('div', {
    class: 'rw',
    role: 'group',
    'aria-label': 'Sets placed by the age of their oldest layer. Left and right arrow keys move between sets; Enter opens one.',
  });
  const axis = h('div', { class: 'axis', 'aria-hidden': 'true' });
  let bar = periodBar(1200);
  rw.append(ticks, bar, axis);
  const el = h('section', { class: 'ruler', 'aria-label': 'Deep-time ruler' }, cap, rw);

  const buttons = placed.map((s, i) => {
    const b = h(
      'button',
      {
        class: 'tick ' + (s.open ? 'open' : 'meta'),
        type: 'button',
        tabindex: i === 0 ? 0 : -1,
        'aria-label': `${s.id}, oldest layer ${fmtAge(s.oldest)}, ${s.open ? 'open' : 'metadata-only'}`,
        style: { '--i': i },
        onclick: () => navigate('/set/' + s.id),
      },
      h('span'),
    );
    register(s.id, b);
    bindHot(b, () => [s.id]);
    ticks.append(b);
    return b;
  });
  roving(rw, () => buttons);

  for (const m of AXIS_MARKS) {
    const pos = rulerPos(m);
    const l = h('span', { text: axisLabel(m) });
    l.style.left = pos * 100 + '%';
    l.className = m === AXIS_MARKS[0] ? 'first' : m === 0 ? 'last' : m === 145 || m === 66 || m === 0.0117 ? 'opt' : '';
    axis.append(l);
  }

  let xs = [];
  function layout() {
    const W = rw.clientWidth;
    if (!W) return;
    const gap = W < 600 ? 1.6 : 2.4;
    // Sets sharing an age are spread a little around it so every tick stays visible.
    const groups = new Map();
    placed.forEach((s, i) => {
      if (!groups.has(s.oldest)) groups.set(s.oldest, []);
      groups.get(s.oldest).push(i);
    });
    xs = new Array(placed.length);
    for (const [age, idx] of groups) {
      const x0 = rulerPos(age) * W;
      const span = (idx.length - 1) * gap;
      const start = Math.min(Math.max(x0 - span / 2, 3), W - 3 - span);
      idx.forEach((i, k) => {
        xs[i] = start + k * gap;
        buttons[i].style.left = xs[i] + 'px';
      });
    }
    const nb = periodBar(W);
    bar.replaceWith(nb);
    bar = nb;
  }
  const stopObserving = observeWidth(rw, layout);

  // Pointer: nearest tick within a few pixels decides the cluster of sets of the same age.
  const t = tip();
  function nearest(e) {
    const r = rw.getBoundingClientRect();
    const x = e.clientX - r.left;
    let best = -1;
    let bd = 7;
    for (let i = 0; i < xs.length; i++) {
      const d = Math.abs(xs[i] - x);
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    if (best < 0) return null;
    const age = placed[best].oldest;
    return { age, members: placed.filter((s) => s.oldest === age) };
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
    const lines = [h('b', { title: fmtAgeFull(c.age) }, fmtAge(c.age)), ` · ${ageWords(c.age)}`, h('br')];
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
    if (c.members.length === 1) navigate('/set/' + c.members[0].id);
    else onAgeFilter(c.age);
  });

  return {
    el,
    destroy() {
      stopObserving();
      t.hide();
    },
  };
}

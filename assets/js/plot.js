import { h, s as svg, tip, roving, fmtInt, fmtAge, fmtScore, clamp, observeWidth, fewRefs } from './util.js';
import { ageColour, periodOf, UNITS, PRESENT } from './ics.js';
import { register, unregister, bindHot } from './linked.js';

const INK = '#1d2733';
const NO_AGE = '#cfd6de';
const META_WHY = 'Metadata only: the source restricts redistribution.';
const FEW_REFS = 'Few listed references: completeness is near-saturated by construction, so this set is left out of the top-right reading.';

/** Tooltip lines of a set on the plot: scores, size, and the two caveats that change how the dot reads. */
function dotLines(x, scores) {
  const out = [h('b', null, x.id)];
  if (scores) out.push(h('br'), `Phylogeny ${fmtScore(x.quality.phylo_score)} · sampling ${fmtScore(x.quality.sampling_score)}`);
  out.push(h('br'), `${fmtInt(x.counts.taxa)} taxa · oldest layer ${x.oldest == null ? 'none' : fmtAge(x.oldest)}`);
  if (!x.open) out.push(h('br'), META_WHY);
  if (scores && fewRefs(x.quality)) out.push(h('br'), FEW_REFS);
  return out;
}

/** Quality plot: phylogeny robustness against sampling completeness, one dot per set with both scores. */
export function buildPlot(sets, { navigate }) {
  const scored = sets.filter((x) => x.scored);
  const unscored = sets.filter((x) => !x.scored);
  const noScore = unscored.filter((x) => !x.quality || (x.quality.phylo_score == null && x.quality.sampling_score == null)).length;
  const oneAxis = unscored.length - noScore;
  const maxTaxa = Math.max(1, ...scored.map((x) => x.counts.taxa || 0));

  const wrap = h('div', { class: 'plot-svg' });
  const t = tip();
  let dots = [];

  const title = h('h2', { id: 'plot-h' }, 'Quality of inputs');
  const sub = h(
    'p',
    { class: 'sub' },
    `${scored.length} ${scored.length === 1 ? 'set has' : 'sets have'} both scores, one dot each. Fill: oldest period or epoch reached. Size: taxa.`,
  );
  const key = h(
    'ul',
    { class: 'key' },
    h('li', null, h('span', { class: 'mk open', 'aria-hidden': 'true' }), 'Open'),
    h('li', null, h('span', { class: 'mk meta', 'aria-hidden': 'true' }), 'Metadata only: the source restricts redistribution'),
    scored.some((x) => fewRefs(x.quality)) ? h('li', null, h('span', { class: 'mk caveat', 'aria-hidden': 'true' }, '*'), 'Few listed references: faded, and left out of the top-right reading') : null,
  );
  // Period key: the chart units that the oldest layers of these sets fall in, oldest first.
  const used = new Set(sets.filter((x) => x.oldest != null).map((x) => periodOf(x.oldest).name));
  const periodKey = h(
    'ul',
    { class: 'key pkey', 'aria-label': 'Oldest period reached' },
    [PRESENT, ...UNITS].reverse().filter((u) => used.has(u.name)).map((u) => h('li', null, h('i', { class: 'sw', style: { background: u.hex } }), u.name)),
  );

  // Not-yet-scored squares, oldest first.
  const order = [...unscored].sort((a, b) => (b.oldest ?? -1) - (a.oldest ?? -1) || (a.id < b.id ? -1 : 1));
  const squares = order.map((x, i) => {
    const a = h('a', {
      class: 'sq ' + (x.open ? 'open' : 'meta'),
      href: '#/set/' + x.id,
      tabindex: i === 0 ? 0 : -1,
      'aria-label': `${x.id}, not scored, ${x.oldest == null ? 'no layers' : 'oldest layer ' + fmtAge(x.oldest)}, ${x.open ? 'open' : 'metadata-only'}`,
      style: { '--c': x.oldest == null ? NO_AGE : ageColour(x.oldest) },
    });
    register(x.id, a);
    bindHot(a, () => [x.id]);
    const sqTip = () => [h('b', null, x.id), h('br'), `Not scored · oldest layer ${x.oldest == null ? 'none' : fmtAge(x.oldest)}`, x.open ? null : [h('br'), META_WHY]];
    a.addEventListener('pointerenter', (e) => t.show(sqTip(), e.clientX, e.clientY));
    a.addEventListener('pointermove', (e) => t.show(sqTip(), e.clientX, e.clientY));
    a.addEventListener('pointerleave', () => t.hide());
    a.addEventListener('blur', () => t.hide());
    return a;
  });
  const sqBox = h('div', { class: 'squares', role: 'group', 'aria-label': 'Sets not yet scored, oldest first' }, squares);
  roving(sqBox, () => squares);
  const ns = h(
    'div',
    { class: 'ns' },
    h('b', null, `${unscored.length} ${unscored.length === 1 ? 'set' : 'sets'} not yet scored`),
    ' ',
    h('span', { class: 'sub' }, `${noScore} without scores${oneAxis ? `, ${oneAxis} with only one axis` : ''}; no dot is drawn. Squares: oldest period.`),
    sqBox,
  );

  const el = h('section', { class: 'plot', 'aria-labelledby': 'plot-h' }, title, sub, wrap, key, periodKey, unscored.length ? ns : null);

  let lastW = 0;
  function draw() {
    const W = Math.max(260, wrap.clientWidth);
    if (W === lastW) return;
    lastW = W;
    for (const d of dots) unregister(d.x.id, d.g);
    const H = clamp(Math.round(W * 0.78), 270, 440);
    const m = { l: 52, r: 14, t: 26, b: 46 };
    const iw = W - m.l - m.r;
    const ih = H - m.t - m.b;
    const X = (v) => m.l + v * iw;
    const Y = (v) => m.t + (1 - v) * ih;
    const root = svg('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'group', 'aria-label': `Quality plot. ${scored.length} sets with both scores.` });
    root.append(svg('rect', { x: m.l, y: m.t, width: iw, height: ih, fill: '#fff', stroke: '#cfd6de' }));
    for (const v of [0, 0.25, 0.5, 0.75, 1]) {
      root.append(svg('line', { x1: m.l, x2: m.l + iw, y1: Y(v), y2: Y(v), class: 'grid' }));
      root.append(svg('line', { y1: m.t, y2: m.t + ih, x1: X(v), x2: X(v), class: 'grid' }));
      root.append(svg('text', { x: m.l - 7, y: Y(v) + 4, 'text-anchor': 'end' }, String(v)));
      root.append(svg('text', { x: X(v), y: m.t + ih + 16, 'text-anchor': 'middle' }, String(v)));
    }
    root.append(svg('text', { x: m.l + iw / 2, y: H - 6, 'text-anchor': 'middle', class: 'ax' }, 'Sampling completeness (0 to 1)'));
    root.append(svg('text', { transform: `translate(13 ${m.t + ih / 2}) rotate(-90)`, 'text-anchor': 'middle', class: 'ax' }, 'Phylogeny robustness (0 to 1)'));
    root.append(svg('text', { x: m.l + iw, y: m.t - 8, 'text-anchor': 'end', class: 'corner' }, W < 520 ? 'top right: robust tree, well sampled' : 'top right: robust tree, well sampled (not read from dots marked *)'));

    dots = [];
    // Largest first so small dots stay on top, and the pre-Quaternary dots are painted last of all.
    const deep = (x) => (x.oldest != null && x.oldest > 2.58 ? 1 : 0);
    const sorted = [...scored].sort((a, b) => deep(a) - deep(b) || (b.counts.taxa || 0) - (a.counts.taxa || 0));
    // Positions first, so every always-on label can look for a side that crosses no dot.
    const pts = sorted.map((x) => ({ x, cx: X(x.quality.sampling_score), cy: Y(x.quality.phylo_score), r: 6 + 7 * Math.sqrt((x.counts.taxa || 0) / maxTaxa) }));
    const placed = [];
    const hitsDot = (b, self) => pts.some((q) => q !== self && b.x0 < q.cx + q.r + 2 && b.x1 > q.cx - q.r - 2 && b.y0 < q.cy + q.r + 2 && b.y1 > q.cy - q.r - 2);
    const hitsLabel = (b) => placed.some((q) => b.x0 < q.x1 && b.x1 > q.x0 && b.y0 < q.y1 && b.y1 > q.y0);
    const inFrame = (b) => b.x0 >= m.l && b.x1 <= W - 4 && b.y0 >= m.t && b.y1 <= m.t + ih;
    const lowest = Math.max(...pts.map((q) => q.cy + q.r));
    let belowRow = 0;
    const labelAt = (q) => {
      const text = W < 500 && q.x.id.length > 18 ? q.x.id.slice(0, 17) + '…' : q.x.id;
      const w = text.length * 6.9;
      const sides = [
        { dx: q.r + 6, anchor: 'start', box: (x0) => ({ x0, x1: x0 + w }) },
        { dx: -(q.r + 6), anchor: 'end', box: (x0) => ({ x0: x0 - w, x1: x0 }) },
      ];
      for (const sd of sides) {
        const xx = q.cx + sd.dx;
        const b = { ...sd.box(xx), y0: q.cy - 8, y1: q.cy + 8 };
        if (inFrame(b) && !hitsDot(b, q) && !hitsLabel(b)) {
          placed.push(b);
          return { text, x: xx, y: q.cy + 4, anchor: sd.anchor };
        }
      }
      // No free side: set the name in the empty area below the cluster, tied to its dot by a 1px leader.
      const y = Math.min(lowest + 20 + belowRow * 15, m.t + ih - 6);
      belowRow++;
      const x0 = clamp(q.cx - w / 2, m.l + 2, W - 4 - w);
      placed.push({ x0, x1: x0 + w, y0: y - 11, y1: y + 4 });
      // Run the leader straight down from the dot, sliding along its edge to miss any dot below.
      let lx = q.cx;
      const clear = (xx) => !pts.some((o) => o !== q && Math.abs(o.cx - xx) < o.r + 2 && o.cy > q.cy && o.cy - o.r < y);
      for (const dx of [0, -3, 3, -6, 6, -q.r * 0.7, q.r * 0.7]) {
        if (clear(q.cx + dx)) {
          lx = q.cx + dx;
          break;
        }
      }
      const ly = q.cy + Math.sqrt(Math.max(0, q.r * q.r - (lx - q.cx) ** 2));
      return { text, x: x0 + w / 2, y, anchor: 'middle', leader: { x1: lx, y1: ly, x2: lx, y2: y - 11 } };
    };
    // Leaders sit beneath every dot, so a leader never crosses over a mark.
    const under = svg('g', { class: 'leaders', 'aria-hidden': 'true' });
    root.append(under);
    for (const q of pts) {
      const { x, cx, cy, r } = q;
      const col = x.oldest == null ? NO_AGE : ageColour(x.oldest);
      const few = fewRefs(x.quality);
      const label = `${x.id}: phylogeny ${fmtScore(x.quality.phylo_score)}, sampling ${fmtScore(x.quality.sampling_score)}, ${fmtInt(x.counts.taxa)} taxa, oldest layer ${x.oldest == null ? 'none' : fmtAge(x.oldest)}, ${x.open ? 'open' : 'metadata only, the source restricts redistribution'}${few ? ', few listed references, not read in the top-right corner' : ''}`;
      const g = svg('a', { href: '#/set/' + x.id, class: 'dot ' + (x.open ? 'open' : 'meta') + (deep(x) ? ' deep' : '') + (few ? ' few' : ''), 'aria-label': label, tabindex: -1 });
      g.append(svg('circle', { class: 'halo', cx, cy, r: r + 6 }));
      if (x.open) {
        g.append(svg('circle', { cx, cy, r, fill: col, stroke: INK, 'stroke-width': 1.5 }));
      } else {
        g.append(svg('circle', { cx, cy, r: r - 2, fill: '#fff', stroke: col, 'stroke-width': 4 }));
        g.append(svg('circle', { cx, cy, r: r - 0.75, fill: 'none', stroke: INK, 'stroke-width': 1.5, 'stroke-dasharray': '3 2' }));
      }
      if (few) g.append(svg('text', { x: cx + r * 0.72, y: cy - r * 0.55, class: 'caveat-mark', 'aria-hidden': 'true' }, '*'));
      // Names are always on for the pre-Quaternary dots, and appear on hover or focus for the rest.
      const lab = deep(x) ? labelAt(q) : null;
      const flip = cx > m.l + iw * 0.55 || cx + r + 6 + x.id.length * 6.9 > W - 4;
      const near = lab || { text: x.id, x: flip ? cx - r - 6 : cx + r + 6, y: cy + 4, anchor: flip ? 'end' : 'start' };
      if (lab && lab.leader) under.append(svg('line', { x1: lab.leader.x1, y1: lab.leader.y1, x2: lab.leader.x2, y2: lab.leader.y2, class: 'leader' }));
      g.append(svg('text', { x: near.x, y: near.y, 'text-anchor': near.anchor, class: 'dlabel' }, near.text));
      register(x.id, g);
      bindHot(g, () => [x.id]);
      g.addEventListener('pointermove', (e) => t.show(dotLines(x, true), e.clientX, e.clientY));
      g.addEventListener('pointerleave', () => t.hide());
      g.addEventListener('blur', () => t.hide());
      g.addEventListener('focus', () => {
        const b = g.getBoundingClientRect();
        t.show(dotLines(x, true), b.right, b.top);
      });
      root.append(g);
      dots.push({ g, x });
    }
    wrap.replaceChildren(root);
    // Reading order for the keyboard: by sampling, then phylogeny.
    const kb = dots.map((d) => d).sort((a, b) => a.x.quality.sampling_score - b.x.quality.sampling_score || a.x.quality.phylo_score - b.x.quality.phylo_score).map((d) => d.g);
    kb.forEach((g, i) => (g.tabIndex = i === 0 ? 0 : -1));
    root.addEventListener('keydown', (e) => handleKey(e, kb));
    root.addEventListener('focusin', (e) => {
      const g = e.target.closest && e.target.closest('a.dot');
      if (g) kb.forEach((k) => (k.tabIndex = k === g ? 0 : -1));
    });
  }

  function handleKey(e, kb) {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    const i = kb.indexOf(document.activeElement);
    if (i < 0) return;
    const n = clamp(i + (e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 1), 0, kb.length - 1);
    e.preventDefault();
    kb[n].focus();
  }

  const stopObserving = observeWidth(wrap, () => draw());
  return {
    el,
    destroy() {
      stopObserving();
      t.hide();
    },
  };
}

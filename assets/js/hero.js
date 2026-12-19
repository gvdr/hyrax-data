// The overview hero: every recorded link of the metaweb between families of the metatree, drawn as curves bundled along the tree
// (Holten 2006, hierarchical edge bundling) around a circular tree whose radius is time. Data: data/hero.json, written by build/hero.R.
// Colour is time and nothing else (ics.js): present-day and Holocene links are drawn faint so the deep ones show.

import { h, fmtInt, fetchJSON, roving, observeWidth } from './util.js';
import { periodOf, hexToRgb, fmtAge } from './ics.js';

const SLATE = '#1d2733';
const ON = '#e8edf2';
const ON2 = '#9fb0c1';
const BETA = 0.85; // bundling strength: 0 is straight lines, 1 follows the tree
const GAP = (5 * Math.PI) / 180; // an empty wedge at the left for the time axis
const A0 = Math.PI + GAP / 2;
const SPAN = 2 * Math.PI - GAP;
const YOUNG = 0.0117; // Ma: present-day, Holocene and historical layers are "young" (muted)
const PLEISTOCENE = 2.58;
// [age in Ma, label]; a ring without a label is still drawn
const RINGS = [
  [66, ''],
  [145, '145'],
  [252, ''],
  [539, '539'],
  [1000, '1000'],
  [2000, '2000 Ma'],
];
const FONT = 'Geist, system-ui, sans-serif';
// Width and alpha by link count (five steps), the same for every time class.
const BIN_ALPHA = [0.0035, 0.005, 0.008, 0.012, 0.02];
const BIN_LW = [0.5, 0.6, 0.75, 0.95, 1.25];
const BIN_ALPHA_HOT = [0.022, 0.032, 0.046, 0.065, 0.095];
const BIN_ALPHA_SPOT = [0.35, 0.45, 0.55, 0.68, 0.8];
const binOf = (n) => (n < 2 ? 0 : n < 8 ? 1 : n < 40 ? 2 : n < 250 ? 3 : 4);

/** Geometry that does not depend on the screen: node angles, radii and every edge's bundled path in the unit disk. */
export function prepare(D) {
  const L = D.leaves.name.length;
  const N = D.nodes.parent.length;
  const par = Int32Array.from(D.nodes.parent);
  const hgt = Float32Array.from(D.nodes.h);
  let hmax = 0;
  for (let i = 0; i < N; i++) if (hgt[i] > hmax) hmax = hgt[i];
  const rn = new Float32Array(N);
  for (let i = 0; i < N; i++) rn[i] = 1 - Math.sqrt(hgt[i] / hmax);
  const th = new Float32Array(N);
  const sum = new Float64Array(N);
  const cnt = new Int32Array(N);
  const amin = new Float32Array(N).fill(99);
  const amax = new Float32Array(N).fill(-99);
  for (let i = 0; i < L; i++) th[i] = A0 + ((i + 0.5) / L) * SPAN;
  // leaves first, then internal nodes from the last: internal nodes are numbered in preorder, so every child has a larger id than its parent
  const up = (n) => {
    const p = par[n];
    if (p < 0) return;
    sum[p] += th[n];
    cnt[p]++;
    if (th[n] < amin[p]) amin[p] = th[n];
    if (th[n] > amax[p]) amax[p] = th[n];
  };
  for (let n = 0; n < L; n++) up(n);
  for (let n = N - 1; n >= L; n--) {
    th[n] = sum[n] / cnt[n];
    up(n);
  }
  const depth = new Int32Array(N);
  for (let n = L; n < N; n++) depth[n] = par[n] < 0 ? 0 : depth[par[n]] + 1;
  for (let n = 0; n < L; n++) depth[n] = depth[par[n]] + 1;
  const px = new Float32Array(N);
  const py = new Float32Array(N);
  for (let n = 0; n < N; n++) {
    px[n] = rn[n] * Math.cos(th[n]);
    py[n] = rn[n] * Math.sin(th[n]);
  }

  // bundled paths: control points along the tree from one leaf to the other through their common ancestor
  const E = D.edges.a.length;
  const off = new Uint32Array(E + 1);
  const chunks = [];
  let total = 0;
  const cx = [];
  const cy = [];
  for (let e = 0; e < E; e++) {
    let x = D.edges.a[e];
    let y = D.edges.b[e];
    const A = [];
    const B = [];
    while (depth[x] > depth[y]) {
      A.push(x);
      x = par[x];
    }
    while (depth[y] > depth[x]) {
      B.push(y);
      y = par[y];
    }
    while (x !== y) {
      A.push(x);
      B.push(y);
      x = par[x];
      y = par[y];
    }
    A.push(x);
    const path = A.concat(B.reverse());
    const n = path.length;
    cx.length = n + 4;
    cy.length = n + 4;
    const x0 = px[path[0]];
    const y0 = py[path[0]];
    const dx = px[path[n - 1]] - x0;
    const dy = py[path[n - 1]] - y0;
    for (let i = 0; i < n; i++) {
      const t = n > 1 ? i / (n - 1) : 0;
      cx[i + 2] = BETA * px[path[i]] + (1 - BETA) * (x0 + t * dx);
      cy[i + 2] = BETA * py[path[i]] + (1 - BETA) * (y0 + t * dy);
    }
    cx[0] = cx[1] = cx[2];
    cy[0] = cy[1] = cy[2];
    cx[n + 3] = cx[n + 2] = cx[n + 1];
    cy[n + 3] = cy[n + 2] = cy[n + 1];
    const dist = Math.hypot(dx, dy);
    const S = Math.max(8, Math.min(26, Math.round(8 + 16 * dist)));
    const segs = n + 1;
    const out = new Float32Array(S * 2);
    for (let k = 0; k < S; k++) {
      const u = (k / (S - 1)) * segs;
      const sg = Math.min(Math.floor(u), segs - 1);
      const t = u - sg;
      const t2 = t * t;
      const t3 = t2 * t;
      const b0 = (1 - t) ** 3 / 6;
      const b1 = (3 * t3 - 6 * t2 + 4) / 6;
      const b2 = (-3 * t3 + 3 * t2 + 3 * t + 1) / 6;
      const b3 = t3 / 6;
      out[2 * k] = b0 * cx[sg] + b1 * cx[sg + 1] + b2 * cx[sg + 2] + b3 * cx[sg + 3];
      out[2 * k + 1] = b0 * cy[sg] + b1 * cy[sg + 1] + b2 * cy[sg + 2] + b3 * cy[sg + 3];
    }
    chunks.push(out);
    off[e] = total;
    total += out.length;
  }
  off[E] = total;
  const pts = new Float32Array(total);
  for (let e = 0; e < E; e++) pts.set(chunks[e], off[e]);

  // top clades with leaves: contiguous runs around the circle
  const clades = D.clades.map((c) => ({ ...c, first: -1, last: -1, leaves: 0 }));
  for (let i = 0; i < L; i++) {
    const c = clades[D.leaves.clade[i]];
    if (c.first < 0) c.first = i;
    c.last = i;
    c.leaves++;
  }
  const shown = clades.map((c, i) => i).filter((i) => clades[i].top && clades[i].first >= 0).sort((a, b) => clades[a].first - clades[b].first); // in circular order
  const cladeOf = Int32Array.from(D.leaves.clade);
  const cladeEdges = clades.map(() => []);
  for (let e = 0; e < E; e++) {
    const ca = cladeOf[D.edges.a[e]];
    const cb = cladeOf[D.edges.b[e]];
    cladeEdges[ca].push(e);
    if (cb !== ca) cladeEdges[cb].push(e);
  }
  return { D, L, N, par, hgt, hmax, rn, th, amin, amax, E, pts, off, clades, shown, cladeOf, cladeEdges: cladeEdges.map((a) => Int32Array.from(a)) };
}

const rgbOf = (age) => hexToRgb(periodOf(age).hex);

/**
 * The links of the chosen type (null: all) as entries: one per (pair of families, time unit), with its link count. Each entry is its own
 * curve, so a pair with one old link among many recent ones draws a recent curve and a separate old one. Also the total per pair.
 */
function weigh(M, typeIdx) {
  const A = M.D.ages.length;
  const dense = new Int32Array(M.E * A);
  const types = typeIdx == null ? M.D.types : [M.D.types[typeIdx]];
  for (const t of types) for (let j = 0; j < t.edge.length; j++) dense[t.edge[j] * A + t.age[j]] += t.n[j];
  const edgeN = new Int32Array(M.E);
  let ne = 0;
  for (let q = 0; q < dense.length; q++) if (dense[q]) ne++;
  const e = new Int32Array(ne);
  const g = new Uint8Array(ne);
  const n = new Int32Array(ne);
  const byClade = M.clades.map(() => []);
  let k = 0;
  for (let q = 0; q < dense.length; q++) {
    if (!dense[q]) continue;
    const ed = Math.floor(q / A);
    e[k] = ed;
    g[k] = q % A;
    n[k] = dense[q];
    edgeN[ed] += dense[q];
    const ca = M.cladeOf[M.D.edges.a[ed]];
    const cb = M.cladeOf[M.D.edges.b[ed]];
    byClade[ca].push(k);
    if (cb !== ca) byClade[cb].push(k);
    k++;
  }
  return { e, g, n, edgeN, all: Int32Array.from({ length: ne }, (_, i) => i), byClade: byClade.map((a) => Int32Array.from(a)) };
}

/**
 * Stroke entries, batched by (time unit, weight): one path per batch, oldest batches last so they sit on top. Width and alpha depend on the
 * link count alone, the same in every time class; only the colour is the time. With `spot`, recent links are dimmed and older ones drawn
 * brighter than their count (the "Highlight deep time" view).
 */
function paintEdges(ctx, M, W, idx, k, cx, cy, Rt, hot, spot) {
  const { ages } = M.D;
  const nb = ages.length * 5;
  const counts = new Int32Array(nb + 1);
  const keyOf = (q) => W.g[q] * 5 + binOf(W.n[q]);
  for (let i = 0; i < idx.length; i++) counts[keyOf(idx[i]) + 1]++;
  for (let i = 0; i < nb; i++) counts[i + 1] += counts[i];
  const sorted = new Int32Array(idx.length);
  const pos = counts.slice();
  for (let i = 0; i < idx.length; i++) sorted[pos[keyOf(idx[i])]++] = idx[i];
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const trace = (from, to) => {
    ctx.beginPath();
    for (let q = from; q < to; q++) {
      const e = W.e[sorted[q]];
      const a = M.off[e];
      const b = M.off[e + 1];
      ctx.moveTo(cx + Rt * M.pts[a], cy + Rt * M.pts[a + 1]);
      for (let p = a + 2; p < b; p += 2) ctx.lineTo(cx + Rt * M.pts[p], cy + Rt * M.pts[p + 1]);
    }
  };
  for (let key = 0; key < nb; key++) {
    const from = counts[key];
    const to = counts[key + 1];
    if (from === to) continue;
    const bin = key % 5;
    const age = ages[Math.floor(key / 5)];
    const [r, gg, b] = rgbOf(age);
    const lw = BIN_LW[bin] * k * (hot ? 1.15 : 1);
    const alpha = (hot ? BIN_ALPHA_HOT : BIN_ALPHA)[bin];
    if (spot && age > YOUNG) {
      // the spotlight: opaque, a little wider, with a halo for the oldest
      if (age > PLEISTOCENE) {
        ctx.lineWidth = (lw + 2.4 * k) * 1;
        ctx.strokeStyle = `rgba(${r},${gg},${b},0.07)`;
        trace(from, to);
        ctx.stroke();
      }
      ctx.lineWidth = lw * 1.6;
      ctx.strokeStyle = `rgba(${r},${gg},${b},${BIN_ALPHA_SPOT[bin]})`;
      trace(from, to);
      ctx.stroke();
    } else {
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineWidth = lw;
      ctx.strokeStyle = `rgba(${r},${gg},${b},${alpha * (spot ? 0.3 : 1)})`;
      trace(from, to);
      ctx.stroke();
      ctx.globalCompositeOperation = 'source-over';
    }
  }
}

function layout(M, W, H, labels, k) {
  const room = labels ? 128 * k : 0;
  const Rt = Math.max(60, Math.min(H / 2 - (labels ? 38 * k : 8), W / 2 - (labels ? room + 14 : 8)));
  return { W, H, cx: W / 2, cy: H / 2, Rt, labels, k };
}

function paintTree(ctx, M, G, alpha, noRings) {
  const { cx, cy, Rt, k } = G;
  if (!noRings) {
    // time rings
    ctx.save();
    ctx.lineWidth = 1 * k;
    ctx.strokeStyle = 'rgba(159,176,193,0.2)';
    ctx.setLineDash([2 * k, 4 * k]);
    for (const [age] of RINGS) {
      if (age >= M.hmax) continue;
      ctx.beginPath();
      ctx.arc(cx, cy, Rt * (1 - Math.sqrt(age / M.hmax)), A0, A0 + SPAN);
      ctx.stroke();
    }
    ctx.restore();
  }
  // branches: a radial stroke to every node, an arc at every internal node
  ctx.beginPath();
  ctx.lineWidth = 0.8 * k;
  ctx.strokeStyle = `rgba(174,188,203,${alpha})`;
  for (let n = 0; n < M.N; n++) {
    const p = M.par[n];
    if (p < 0) continue;
    const t = M.th[n];
    const c = Math.cos(t);
    const s = Math.sin(t);
    ctx.moveTo(cx + Rt * M.rn[p] * c, cy + Rt * M.rn[p] * s);
    ctx.lineTo(cx + Rt * M.rn[n] * c, cy + Rt * M.rn[n] * s);
  }
  ctx.stroke();
  ctx.beginPath();
  for (let n = M.L; n < M.N; n++) {
    if (M.amax[n] - M.amin[n] <= 0) continue;
    ctx.moveTo(cx + Rt * M.rn[n] * Math.cos(M.amin[n]), cy + Rt * M.rn[n] * Math.sin(M.amin[n]));
    ctx.arc(cx, cy, Rt * M.rn[n], M.amin[n], M.amax[n]);
  }
  ctx.stroke();
}

function paintAxis(ctx, M, G) {
  const { cx, cy, Rt, k } = G;
  ctx.font = `500 ${10.5 * k}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const [age, text] of RINGS) {
    if (age >= M.hmax || !text) continue;
    const x = cx - Rt * (1 - Math.sqrt(age / M.hmax));
    const w = ctx.measureText(text).width + 6 * k;
    ctx.fillStyle = 'rgba(29,39,51,0.92)';
    ctx.fillRect(x - w / 2, cy - 7 * k, w, 14 * k);
    ctx.fillStyle = ON2;
    ctx.fillText(text, x, cy);
  }
}

/** The clade arcs and their labels' resting positions; labels are pushed apart so none overlap. */
function placeLabels(ctx, M, G) {
  const { cx, cy, Rt, k } = G;
  ctx.font = `500 ${12.5 * k}px ${FONT}`;
  const items = M.shown.map((ci) => {
    const c = M.clades[ci];
    const a0 = A0 + (c.first / M.L) * SPAN;
    const a1 = A0 + ((c.last + 1) / M.L) * SPAN;
    const am = (a0 + a1) / 2;
    const right = Math.cos(am) >= 0;
    const rr = Rt + 26 * k;
    return { ci, a0, a1, am, right, ax: cx + (Rt + 10 * k) * Math.cos(am), ay: cy + (Rt + 10 * k) * Math.sin(am), y: cy + rr * Math.sin(am), x: cx + rr * Math.cos(am), w: ctx.measureText(c.label).width };
  });
  for (const side of [true, false]) {
    const list = items.filter((i) => i.right === side).sort((a, b) => a.y - b.y);
    const gap = 17 * k;
    for (let it = 0; it < 80; it++) {
      for (let i = 1; i < list.length; i++) if (list[i].y - list[i - 1].y < gap) {
        const d = (gap - (list[i].y - list[i - 1].y)) / 2;
        list[i].y += d;
        list[i - 1].y -= d;
      }
    }
    for (const l of list) {
      l.y = Math.max(10 * k, Math.min(G.H - 10 * k, l.y));
      // keep the label on the ring's outer side: x follows the circle at the label's own height
      const dy = Math.max(-(Rt + 26 * k) + 1, Math.min(Rt + 26 * k - 1, l.y - cy));
      l.x = cx + (side ? 1 : -1) * Math.sqrt((Rt + 26 * k) ** 2 - dy * dy);
      l.box = { x0: side ? l.x - 4 * k : l.x - l.w - 4 * k, x1: side ? l.x + l.w + 4 * k : l.x + 4 * k, y0: l.y - 9 * k, y1: l.y + 9 * k };
    }
  }
  return items;
}

function paintClades(ctx, M, G, labels, state) {
  const { cx, cy, Rt, k } = G;
  const hot = state.clade;
  const partners = state.partners;
  const anyHot = hot != null;
  ctx.lineCap = 'butt';
  for (const l of labels) {
    const is = l.ci === hot;
    const part = partners && partners.has(l.ci);
    const dim = anyHot && !is && !part;
    ctx.beginPath();
    ctx.arc(cx, cy, Rt + 9 * k, l.a0 + 0.0012, l.a1 - 0.0012);
    ctx.lineWidth = (is ? 6 : part ? 5 : 4) * k;
    ctx.strokeStyle = is ? '#ffffff' : part ? ON : dim ? 'rgba(159,176,193,0.35)' : 'rgba(174,188,203,0.85)';
    ctx.stroke();
    if (!G.labels) continue;
    ctx.beginPath();
    ctx.moveTo(l.ax + Math.cos(l.am) * 4 * k, l.ay + Math.sin(l.am) * 4 * k);
    ctx.lineTo(l.x + (l.right ? -2 : 2) * k, l.y);
    ctx.lineWidth = 1 * k;
    ctx.strokeStyle = is || part ? 'rgba(232,237,242,0.7)' : 'rgba(159,176,193,0.35)';
    ctx.stroke();
    ctx.font = `${is ? 600 : 500} ${12.5 * k}px ${FONT}`;
    ctx.textAlign = l.right ? 'left' : 'right';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = is ? '#ffffff' : part ? ON : dim ? 'rgba(159,176,193,0.55)' : ON;
    ctx.fillText(M.clades[l.ci].label, l.x + (l.right ? 3 : -3) * k, l.y);
  }
}

/** Render the whole figure at a given size without any interaction: the mobile poster. */
export function renderPoster(D, size) {
  const M = prepare(D);
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d');
  const k = 1.3; // line weights tuned on the 1200 px poster
  ctx.fillStyle = SLATE;
  ctx.fillRect(0, 0, size, size);
  const G = layout(M, size, size, false, k);
  G.Rt = size / 2 - 24 * k;
  paintTree(ctx, M, G, 0.2);
  const W = weigh(M, null);
  paintEdges(ctx, M, W, W.all, k, G.cx, G.cy, G.Rt, false, false);
  paintTree(ctx, M, G, 0.3, true);
  paintClades(ctx, M, G, placeLabels(ctx, M, G), { clade: null, partners: null });
  return cv;
}

/** Key of time colours: one entry per chart unit that holds links, with the number of links and its oldest age. */
function timeKey(D) {
  const byUnit = new Map();
  const ageN = new Float64Array(D.ages.length);
  for (const t of D.types) for (let j = 0; j < t.edge.length; j++) ageN[t.age[j]] += t.n[j];
  D.ages.forEach((a, i) => {
    const u = periodOf(a);
    const cur = byUnit.get(u.name) || { unit: u, n: 0, old: a };
    cur.n += ageN[i];
    cur.old = Math.max(cur.old, a);
    byUnit.set(u.name, cur);
  });
  return [...byUnit.values()].sort((x, y) => x.old - y.old);
}

const MOBILE = () => window.matchMedia('(max-width: 700px)').matches;

export function buildHero(app, question, framing) {
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const narrow = MOBILE();
  const status = h('p', { class: 'hero-status', role: 'status' }, 'Drawing the metaweb on the metatree');
  const reading = h('div', { class: 'hero-read', 'aria-live': 'polite' });
  const typeBar = h('div', { class: 'hero-types', role: 'group', 'aria-label': 'Interaction type' });
  const keyEl = h('ul', { class: 'hero-key', 'aria-label': 'Time colours' });
  const capEl = h('p', { class: 'hero-cap' });
  const proxies = h('ul', { class: 'sr', 'aria-label': 'Clades of the metatree' });
  const stage = h('div', { class: 'hero-stage' });
  const alt = h('p', { class: 'sr', id: 'hero-alt' });
  const fig = h('figure', { class: 'hero-fig', 'aria-labelledby': 'hero-alt' }, stage, alt, proxies);
  const top = h('div', { class: 'hero-top' }, h('h1', { id: 'hero-h' }, question), h('p', { class: 'hero-frame' }, framing));
  const spotRow = h('div', { class: 'hero-spot' });
  const side = h('div', { class: 'hero-side' }, narrow ? null : typeBar, narrow ? null : spotRow, narrow ? null : reading, keyEl);
  const foot = h('div', { class: 'hero-foot' }, capEl);
  const el = h('section', { class: 'hero', 'aria-labelledby': 'hero-h' }, top, side, fig, foot, status);

  let alive = true;
  let stopObserve = () => {};
  let raf = 0;
  let animRaf = 0;
  const cleanup = () => {
    alive = false;
    stopObserve();
    cancelAnimationFrame(raf);
    cancelAnimationFrame(animRaf);
  };

  const hyperlink = (name) => '#/metaweb?clade=' + encodeURIComponent(name);
  // a leaf made of unclassified tips has no family to look up: it opens its clade
  const nameFor = (D, leaf, c) => (leaf >= 0 && !D.leaves.name[leaf].endsWith(' (unclassified)') ? D.leaves.name[leaf] : c.query);

  fetchJSON('data/hero.json')
    .then(async (D) => {
      if (!alive) return;
      const c = D.counts;
      const M = prepare(D);
      const clades = M.clades;
      const order = M.shown.map((i) => clades[i].label);
      capEl.replaceChildren(
        'Every recorded link in HYRAX between families of the metatree: a union of records, not an ecosystem. ',
        `${fmtInt(c.links_placed)} of ${fmtInt(c.links_metaweb)} links have both taxa in one of ${fmtInt(c.leaves)} families; ${fmtInt(c.links_between)} join two different families and are drawn as ${fmtInt(c.edges)} curves. The other ${fmtInt(c.links_unplaced)} involve a taxon that could not be placed on a family. Curves follow the tree through their common ancestor; the radius is time on a square-root scale.`,
      );
      const key = timeKey(D);
      keyEl.replaceChildren(
        ...key.map((q) =>
          h(
            'li',
            null,
            h('i', { class: 'sw', style: { background: q.unit.hex } }),
            h('span', null, q.unit.name === 'Holocene' ? 'Holocene and historical' : q.unit.name, q.old > 0 && q.unit.name !== 'Holocene' ? ` · ${fmtAge(q.old)}` : ''),
            h('b', null, fmtInt(q.n)),
          ),
        ),
        h('li', { class: 'note' }, 'Every curve is drawn by its link count, whatever its age; the colour is the age of the links in it.'),
      );
      alt.textContent = `A circular tree of ${fmtInt(c.leaves)} families with ${fmtInt(c.links_between)} recorded links drawn between them. Around the circle, clockwise from the gap at the left: ${order.join(', ')}. Radius is time, from the root at the centre to the present at the rim. The links among the families of the largest clades are overwhelmingly present-day; the few with older dates (Eocene, Messel, 47.5 million years; Cambrian, 505 million years) are drawn in their period colours.`;

      if (narrow) {
        // a static picture; the data are fetched only for the counts and the order of the clades
        stage.replaceChildren(h('img', { class: 'hero-poster', src: 'assets/img/hero.webp', width: 1200, height: 1200, alt: '', decoding: 'async' }));
        keyEl.append(h('li', { class: 'note' }, `Around the circle, clockwise from the gap at the left: ${order.join(', ')}.`));
        status.remove();
        return;
      }

      // --- interactive canvas ---
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const view = h('canvas', { class: 'hero-canvas', 'aria-hidden': 'true' });
      stage.replaceChildren(view);
      const baseCv = document.createElement('canvas');
      let G = null;
      let labels = [];
      let weights = weigh(M, null);
      let typeIdx = null;
      let spot = false;
      const state = { clade: undefined, partners: null, leaf: -1, partnerLeaves: [] };
      let reveal = 1;
      let drawn = false;

      const compose = () => {
        raf = 0;
        if (!G) return;
        const ctx = view.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, G.W, G.H);
        ctx.save();
        if (reveal < 1) {
          ctx.beginPath();
          ctx.arc(G.cx, G.cy, (G.Rt + 140) * reveal, 0, 2 * Math.PI);
          ctx.clip();
        }
        ctx.drawImage(baseCv, 0, 0, G.W, G.H);
        if (state.clade != null) {
          ctx.fillStyle = 'rgba(29,39,51,0.80)';
          ctx.beginPath();
          ctx.arc(G.cx, G.cy, G.Rt + 3, 0, 2 * Math.PI);
          ctx.fill();
          paintEdges(ctx, M, weights, weights.byClade[state.clade], 1.05, G.cx, G.cy, G.Rt, true, spot);
          // the partner families light up at the rim
          ctx.fillStyle = ON;
          for (const lf of state.partnerLeaves) {
            const a = M.th[lf];
            const r = G.Rt * M.rn[lf];
            ctx.beginPath();
            ctx.arc(G.cx + r * Math.cos(a), G.cy + r * Math.sin(a), 1.7, 0, 2 * Math.PI);
            ctx.fill();
          }
        }
        if (state.leaf >= 0) {
          const a = M.th[state.leaf];
          const r = G.Rt * M.rn[state.leaf];
          ctx.beginPath();
          ctx.arc(G.cx + r * Math.cos(a), G.cy + r * Math.sin(a), 4.5, 0, 2 * Math.PI);
          ctx.lineWidth = 1.5;
          ctx.strokeStyle = '#fff';
          ctx.stroke();
        }
        paintClades(ctx, M, G, labels, state);
        ctx.restore();
      };
      const schedule = () => {
        if (!raf) raf = requestAnimationFrame(compose);
      };

      const drawBase = () => {
        const W = view.clientWidth;
        const H = view.clientHeight;
        if (!W || !H) return false;
        view.width = baseCv.width = Math.round(W * dpr);
        view.height = baseCv.height = Math.round(H * dpr);
        G = layout(M, W, H, true, 1);
        const ctx = baseCv.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, W, H);
        paintTree(ctx, M, G, 0.2);
        paintEdges(ctx, M, weights, weights.all, 1, G.cx, G.cy, G.Rt, false, spot);
        paintTree(ctx, M, G, 0.3, true);
        paintAxis(ctx, M, G);
        // leaf ticks: extinct leaves end short of the rim
        ctx.fillStyle = 'rgba(232,237,242,0.55)';
        for (let i = 0; i < M.L; i++) {
          const a = M.th[i];
          const r = G.Rt * M.rn[i];
          ctx.fillRect(G.cx + r * Math.cos(a) - 0.5, G.cy + r * Math.sin(a) - 0.5, 1, 1);
        }
        const mctx = view.getContext('2d');
        mctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        labels = placeLabels(mctx, M, G);
        return true;
      };

      // ---- reading: partners of a clade ----
      const partnerStats = (ci) => {
        const by = new Map();
        const leaves = new Set();
        let total = 0;
        for (const e of M.cladeEdges[ci]) {
          const n = weights.edgeN[e];
          if (!n) continue;
          const a = M.D.edges.a[e];
          const b = M.D.edges.b[e];
          const ca = M.cladeOf[a];
          const cb = M.cladeOf[b];
          const other = ca === ci ? cb : ca;
          const ol = ca === ci ? b : a;
          total += n;
          by.set(other, (by.get(other) || 0) + n);
          if (other !== ci) leaves.add(ol);
          else {
            leaves.add(a);
            leaves.add(b);
          }
        }
        return { by, leaves, total };
      };
      const setHot = (ci, leaf) => {
        const next = ci == null ? null : ci;
        if (next === state.clade && leaf === state.leaf) return;
        state.clade = next;
        state.leaf = leaf;
        if (next == null) {
          state.partners = null;
          state.partnerLeaves = [];
          reading.replaceChildren(
            h('p', { class: 'hr-name' }, 'Hover a clade to light its partners'),
            h('p', { class: 'hr-text' }, 'The curves that leave a clade arrive at the clades it has recorded links with. Click to open it in the Metaweb.'),
          );
        } else {
          const st = partnerStats(next);
          state.partners = new Set([...st.by.keys()].filter((x) => x !== next));
          state.partnerLeaves = [...st.leaves];
          const c = clades[next];
          const top = [...st.by.entries()].filter(([x]) => x !== next).sort((p, q) => q[1] - p[1] || p[0] - q[0]);
          const within = st.by.get(next) || 0;
          const fam = leaf >= 0 && !D.leaves.name[leaf].endsWith(' (unclassified)') ? D.leaves.name[leaf] : null;
          const nm = fam ? `${fam}, ${c.label}` : c.label;
          const parts = top.slice(0, 4).map(([x, n]) => `${clades[x].label} ${fmtInt(n)}`);
          reading.replaceChildren(
            h('p', { class: 'hr-name' }, nm),
            h(
              'p',
              { class: 'hr-text' },
              st.total
                ? `${fmtInt(st.total)} recorded links${typeIdx == null ? '' : ' of this type'} between its families and ${top.length} other ${top.length === 1 ? 'clade' : 'clades'}${within && !top.length ? ' (all within the clade)' : ''}${parts.length ? `: ${parts.join(', ')}${top.length > 4 ? ' and others' : ''}.` : '.'}`
                : `No recorded links${typeIdx == null ? '' : ' of this type'} between its families and the rest of the metatree.`,
            ),
            h('p', { class: 'hr-act' }, h('a', { href: hyperlink(fam || c.query) }, `Open ${fam || c.label} in the Metaweb`)),
          );
        }
        schedule();
      };
      setHot(null, -1);

      // ---- pointer ----
      const hit = (ev) => {
        const rect = view.getBoundingClientRect();
        const x = ev.clientX - rect.left;
        const y = ev.clientY - rect.top;
        for (const l of labels) if (x >= l.box.x0 && x <= l.box.x1 && y >= l.box.y0 && y <= l.box.y1) return { ci: l.ci, leaf: -1 };
        const dx = x - G.cx;
        const dy = y - G.cy;
        const r = Math.hypot(dx, dy);
        if (r < 0.45 * G.Rt || r > G.Rt + 30) return null;
        let t = Math.atan2(dy, dx) - A0;
        t = ((t % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
        const li = Math.floor((t / SPAN) * M.L);
        if (li < 0 || li >= M.L) return null;
        return { ci: M.cladeOf[li], leaf: r <= G.Rt + 12 ? li : -1 };
      };
      let pend = null;
      view.addEventListener('pointermove', (ev) => {
        pend = ev;
        if (view.dataset.pm) return;
        view.dataset.pm = '1';
        requestAnimationFrame(() => {
          delete view.dataset.pm;
          const hh = hit(pend);
          view.style.cursor = hh ? 'pointer' : 'default';
          if (hh) setHot(hh.ci, hh.leaf);
          else setHot(null, -1);
        });
      });
      view.addEventListener('pointerleave', () => setHot(null, -1));
      view.addEventListener('click', (ev) => {
        if (ev.pointerType && ev.pointerType !== 'mouse') {
          const hh = hit(ev);
          if (hh) setHot(hh.ci, hh.leaf);
          return;
        }
        const hh = hit(ev);
        if (!hh) return;
        const c = clades[hh.ci];
        app.navigate('/metaweb?clade=' + encodeURIComponent(nameFor(D, hh.leaf, c)));
      });

      // ---- keyboard and screen readers: one real button per clade, driving the same highlight ----
      const btns = M.shown.map((ci) => {
        const b = h('button', { type: 'button', tabindex: '-1' }, `${clades[ci].label}, ${fmtInt(clades[ci].leaves)} ${clades[ci].leaves === 1 ? 'family' : 'families'}`);
        b.addEventListener('focus', () => setHot(ci, -1));
        b.addEventListener('click', () => app.navigate('/metaweb?clade=' + encodeURIComponent(clades[ci].query)));
        return b;
      });
      btns[0].tabIndex = 0;
      proxies.replaceChildren(...btns.map((b) => h('li', null, b)));
      roving(proxies, () => btns, () => {});
      proxies.addEventListener('focusout', (e) => {
        if (!proxies.contains(e.relatedTarget)) setHot(null, -1);
      });

      // ---- type filter ----
      const tbtns = [];
      const mk = (label, count, idx) => {
        const b = h('button', { type: 'button', class: 'tbtn wide', 'aria-pressed': String(idx == null) }, label, h('span', { class: 'n' }, fmtInt(count)));
        b.addEventListener('click', () => {
          typeIdx = idx;
          tbtns.forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
          weights = weigh(M, typeIdx);
          drawBase();
          const keep = state.clade;
          state.clade = -1;
          setHot(keep, state.leaf);
          schedule();
        });
        tbtns.push(b);
        return b;
      };
      typeBar.replaceChildren(h('span', { class: 'hero-label' }, 'Interaction type'), mk('All', c.links_between, null), ...D.types.map((t, i) => mk(t.label, t.links, i)));

      // ---- spotlight: an explicit view where deep time is drawn brighter than its share ----
      let deepN = 0;
      let allN = 0;
      for (const t of D.types) for (let j = 0; j < t.n.length; j++) {
        allN += t.n[j];
        if (D.ages[t.age[j]] > YOUNG) deepN += t.n[j];
      }
      const spotBtn = h('button', { type: 'button', class: 'tbtn wide', 'aria-pressed': 'false' }, 'Highlight deep time');
      spotBtn.addEventListener('click', () => {
        spot = !spot;
        spotBtn.setAttribute('aria-pressed', String(spot));
        drawBase();
        schedule();
      });
      spotRow.replaceChildren(
        spotBtn,
        h('span', { class: 'hero-hint' }, `${fmtInt(deepN)} of ${fmtInt(allN)} links are dated older than the Holocene (Pleistocene to Cambrian). Every curve is drawn by its link count; this view dims recent links and draws those brighter than their share.`),
      );

      // ---- first draw and resize ----
      const start = () => {
        if (!alive) return;
        if (!drawBase()) return;
        status.remove();
        if (!drawn && !reduce) {
          drawn = true;
          const t0 = performance.now();
          const step = (now) => {
            const u = Math.max(0, Math.min(1, (now - t0) / 1100));
            reveal = u >= 1 ? 1 : 1 - Math.pow(2, -10 * u);
            compose();
            if (u < 1) animRaf = requestAnimationFrame(step);
          };
          animRaf = requestAnimationFrame(step);
        } else {
          drawn = true;
          reveal = 1;
          compose();
        }
      };
      try {
        await Promise.race([document.fonts.load(`500 12px Geist`), new Promise((r) => setTimeout(r, 400))]);
      } catch {
        /* the fallback face is used */
      }
      start();
      let lastW = view.clientWidth;
      let lastH = view.clientHeight;
      stopObserve = observeWidth(stage, () => {
        if (view.clientWidth === lastW && view.clientHeight === lastH) return;
        lastW = view.clientWidth;
        lastH = view.clientHeight;
        if (drawBase()) schedule();
      });
    })
    .catch((e) => {
      if (!alive) return;
      console.error(e);
      status.replaceChildren(`The picture did not load: ${e.message || e}.`);
    });

  return { el, destroy: cleanup };
}

// What the overview hero draws with vectors: the circular tree, the time axis and the clade arcs and labels. The curves are not drawn
// here: they are rasters made at build time by build/hero-raster.mjs, which shares this file's geometry (and draws the mobile picture's tree with it).
// The tree is circular, the radius is time (square-root scale, root at the centre), the leaves are the families of data/hero.json in circular order.

export const SLATE = '#1d2733';
export const ON = '#e8edf2';
export const ON2 = '#9fb0c1';
export const GAP = (5 * Math.PI) / 180; // an empty wedge at the left for the time axis
export const A0 = Math.PI + GAP / 2;
export const SPAN = 2 * Math.PI - GAP;
export const YOUNG = 0.0117; // Ma: present-day, Holocene and historical layers are "young" (muted)
// [age in Ma, label]; a ring without a label is still drawn
export const RINGS = [
  [66, ''],
  [145, '145'],
  [252, ''],
  [539, '539'],
  [1000, '1000'],
  [2000, '2000 Ma'],
];
export const FONT = 'Geist, system-ui, sans-serif';

// The rasters are drawn for a tree of radius REF_R css pixels in a square of 2 * (REF_R + PAD) css pixels, at 1x and at 2x.
export const REF_R = 340;
export const PAD = 6;
export const FRAME = 2 * (REF_R + PAD);

/** Node angles and radii, and the clades as runs of leaves. D needs clades, leaves {name, clade} and nodes {parent, h}. */
export function prepareTree(D) {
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
  // top clades with leaves: contiguous runs around the circle
  const clades = D.clades.map((c) => ({ ...c, first: -1, last: -1, leaves: 0 }));
  for (let i = 0; i < L; i++) {
    const c = clades[D.leaves.clade[i]];
    if (c.first < 0) c.first = i;
    c.last = i;
    c.leaves++;
  }
  const shown = clades.map((c, i) => i).filter((i) => clades[i].top && clades[i].first >= 0).sort((a, b) => clades[a].first - clades[b].first); // in circular order
  return { D, L, N, par, hgt, hmax, rn, th, amin, amax, clades, shown, cladeOf: Int32Array.from(D.leaves.clade) };
}

/** Where the tree sits in a W x H box. With labels there is room for the clade names around it. */
export function layout(M, W, H, labels, k) {
  const room = labels ? 128 * k : 0;
  const Rt = Math.max(60, Math.min(H / 2 - (labels ? 38 * k : 8), W / 2 - (labels ? room + 14 : 8)));
  return { W, H, cx: W / 2, cy: H / 2, Rt, labels, k };
}

export function paintTree(ctx, M, G, alpha, noRings) {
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

export function paintAxis(ctx, M, G) {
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

/** Leaf ticks: extinct leaves end short of the rim. */
export function paintTicks(ctx, M, G) {
  ctx.fillStyle = 'rgba(232,237,242,0.55)';
  for (let i = 0; i < M.L; i++) {
    const a = M.th[i];
    const r = G.Rt * M.rn[i];
    ctx.fillRect(G.cx + r * Math.cos(a) - 0.5, G.cy + r * Math.sin(a) - 0.5, 1, 1);
  }
}

/** The clade arcs and their labels' resting positions; labels are pushed apart so none overlap. */
export function placeLabels(ctx, M, G) {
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

export function paintClades(ctx, M, G, labels, state) {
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

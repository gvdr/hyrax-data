// Draws the curves of the overview hero into rasters (called by hero-raster.mjs in headless Chrome). The page draws the tree, the axis and the
// clade labels with vectors (assets/js/hero-paint.js); this file draws what would cost the page 38,000 curves: the links, bundled along the tree.
// Reads data/hero.json (links per type and time unit) and build/hero-geom.bin (the bundled curves, written by hero.R).
// A frame is opaque: the curves are drawn on a transparent canvas and the result is laid over the slate, so it is what the screen shows.

import { prepareTree, layout, paintTree, paintClades, placeLabels, SLATE, ON, REF_R, FRAME } from '../assets/js/hero-paint.js';
import { periodOf, hexToRgb } from '../assets/js/ics.js';

const YOUNG = 0.0117; // Ma
const PLEISTOCENE = 2.58;
// Width and alpha by link count (five steps), the same for every time class.
const BIN_ALPHA = [0.0035, 0.005, 0.008, 0.012, 0.02];
const BIN_LW = [0.5, 0.6, 0.75, 0.95, 1.25];
const BIN_ALPHA_HOT = [0.022, 0.032, 0.046, 0.065, 0.095];
const BIN_ALPHA_SPOT = [0.35, 0.45, 0.55, 0.68, 0.8];
const binOf = (n) => (n < 2 ? 0 : n < 8 ? 1 : n < 40 ? 2 : n < 250 ? 3 : 4);
const rgbOf = (age) => hexToRgb(periodOf(age).hex);

const D = await (await fetch('../data/hero.json')).json();
const buf = await (await fetch('hero-geom.bin')).arrayBuffer();
const M = prepareTree(D);
{
  const E = new Uint32Array(buf, 0, 1)[0];
  if (E !== D.edges.a.length) throw new Error(`hero-geom.bin has ${E} curves, hero.json ${D.edges.a.length} edges: run hero.R again`);
  const S = new Uint8Array(buf, 4, E);
  const off = new Uint32Array(E + 1);
  for (let e = 0; e < E; e++) off[e + 1] = off[e] + 2 * S[e];
  M.E = E;
  M.off = off;
  M.pts = new Float32Array(buf, 4 + Math.ceil(E / 4) * 4, off[E]);
}

/** The links of the chosen type (null: all) as entries: one per (pair of families, time unit), with its link count. */
function weigh(typeIdx) {
  const A = D.ages.length;
  const dense = new Int32Array(M.E * A);
  const types = typeIdx == null ? D.types : [D.types[typeIdx]];
  for (const t of types) for (let j = 0; j < t.edge.length; j++) dense[t.edge[j] * A + t.age[j]] += t.n[j];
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
    const ca = M.cladeOf[D.edges.a[ed]];
    const cb = M.cladeOf[D.edges.b[ed]];
    byClade[ca].push(k);
    if (cb !== ca) byClade[cb].push(k);
    k++;
  }
  return { e, g, n, all: Int32Array.from({ length: ne }, (_, i) => i), byClade: byClade.map((a) => Int32Array.from(a)) };
}

/**
 * Stroke entries, batched by (time unit, weight): one path per batch, oldest batches last so they sit on top. Width and alpha depend on the
 * link count alone, the same in every time class; only the colour is the time. With `spot`, recent links are dimmed and older ones drawn
 * brighter than their count (the "Highlight deep time" view).
 */
function paintEdges(ctx, W, idx, k, cx, cy, Rt, hot, spot) {
  const { ages } = D;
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
        ctx.lineWidth = lw + 2.4 * k;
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

const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });

async function encode(layer, quality) {
  const out = canvas(layer.width, layer.height);
  const o = out.getContext('2d');
  o.fillStyle = SLATE;
  o.fillRect(0, 0, out.width, out.height);
  o.drawImage(layer, 0, 0);
  const blob = await new Promise((r) => out.toBlob(r, 'image/webp', quality));
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

const weights = new Map();
const weighed = (typeIdx) => {
  const key = typeIdx == null ? 'all' : typeIdx;
  if (!weights.has(key)) weights.set(key, weigh(typeIdx));
  return weights.get(key);
};

/** The clades that have a link in a state (the frames that exist), in clade order. */
window.hoverable = (typeIdx) => {
  const W = weighed(typeIdx);
  return M.shown.filter((ci) => W.byClade[ci].length).sort((a, b) => a - b);
};

/**
 * One frame, FRAME x FRAME css pixels at `scale` device pixels per css pixel. Without `clade`: every link of the state. With `clade`: the same dimmed, the links of that clade drawn on top in their brighter "hot" weights, and a dot at each partner family
 * on the rim. The page draws the rest (the tree's upper strokes, the axis, the ticks, the clade arcs and labels) with vectors.
 */
const layers = new Map();
/** The state's whole drawing (every link), kept: each hover frame of the state starts from a copy of it. */
function stateLayer(scale, typeIdx, spot) {
  const key = `${scale}|${typeIdx}|${spot}`;
  if (!layers.has(key)) {
    if (layers.size > 2) layers.clear();
    const cv = canvas(FRAME * scale, FRAME * scale);
    const ctx = cv.getContext('2d');
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    const W = weighed(typeIdx);
    paintEdges(ctx, W, W.all, 1, FRAME / 2, FRAME / 2, REF_R, false, spot);
    layers.set(key, cv);
  }
  return layers.get(key);
}

window.frame = async ({ scale, typeIdx, spot, clade, quality }) => {
  const base = stateLayer(scale, typeIdx, spot);
  if (clade == null) return encode(base, quality);
  const cv = canvas(FRAME * scale, FRAME * scale);
  const ctx = cv.getContext('2d');
  ctx.drawImage(base, 0, 0);
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  const G = { W: FRAME, H: FRAME, cx: FRAME / 2, cy: FRAME / 2, Rt: REF_R, k: 1, labels: false };
  const W = weighed(typeIdx);
  ctx.fillStyle = 'rgba(29,39,51,0.80)';
  ctx.beginPath();
  ctx.arc(G.cx, G.cy, G.Rt + 3, 0, 2 * Math.PI);
  ctx.fill();
  paintEdges(ctx, W, W.byClade[clade], 1.05, G.cx, G.cy, G.Rt, true, spot);
  const leaves = new Set();
  for (const q of W.byClade[clade]) {
    const e = W.e[q];
    const a = D.edges.a[e];
    const b = D.edges.b[e];
    if (M.cladeOf[a] === clade && M.cladeOf[b] === clade) {
      leaves.add(a);
      leaves.add(b);
    } else leaves.add(M.cladeOf[a] === clade ? b : a);
  }
  ctx.fillStyle = ON;
  for (const lf of leaves) {
    const a = M.th[lf];
    const r = G.Rt * M.rn[lf];
    ctx.beginPath();
    ctx.arc(G.cx + r * Math.cos(a), G.cy + r * Math.sin(a), 1.7, 0, 2 * Math.PI);
    ctx.fill();
  }
  return encode(cv, quality);
};

/** The picture for small screens: the whole figure, no labels, size x size pixels. */
window.poster = async ({ size, quality }) => {
  const cv = canvas(size, size);
  const ctx = cv.getContext('2d');
  const k = (1.3 * size) / 1200; // line weights tuned on a 1200 px poster
  ctx.fillStyle = SLATE; // links are added onto the slate here (the screen figure adds them on nothing, then lays the sum on the slate): the poster's own, brighter look
  ctx.fillRect(0, 0, size, size);
  const G = layout(M, size, size, false, k);
  G.Rt = size / 2 - 24 * k;
  const W = weighed(null);
  paintTree(ctx, M, G, 0.2);
  paintEdges(ctx, W, W.all, k, G.cx, G.cy, G.Rt, false, false);
  paintTree(ctx, M, G, 0.3, true);
  paintClades(ctx, M, G, placeLabels(ctx, M, G), { clade: null, partners: null });
  return encode(cv, quality);
};

window.nTypes = D.types.length;
window.ready = true;

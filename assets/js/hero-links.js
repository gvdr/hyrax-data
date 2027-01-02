// The links of one clade, drawn when the reader hovers it: a direct arc from each family to its partner, over the dimmed figure.
// The figure at rest bundles all links along the tree (a raster, see hero.js). There a few links would follow the tree's branches through the
// centre and be lost, so the hover leaves the tree: an arc shows only which two families are linked, not how they are related.
// Strength follows the number of arcs: four links are drawn nearly opaque, twenty thousand faint enough to show where they gather.

import { fetchJSON } from './util.js?v=8aead083be';
import { ageColour } from './ics.js?v=8aead083be';
import { YOUNG, ON } from './hero-paint.js?v=8aead083be';

const WIDTH = [1, 1.15, 1.35, 1.65, 2.1]; // by link count, five steps
const WEIGHT = [0.7, 0.85, 1, 1.25, 1.6];
const SLICE = 500; // arcs per frame: the largest clade fills in within a second
const binOf = (n) => (n < 2 ? 0 : n < 8 ? 1 : n < 40 ? 2 : n < 250 ? 3 : 4);

let loading = null;
/** Who is linked to whom, family by family (data/hero.json); fetched once, when first needed. */
export function loadLinks() {
  loading ??= fetchJSON('data/hero.json').catch((e) => {
    loading = null; // a later hover tries again
    throw e;
  });
  return loading;
}

/** The arcs of a clade for one interaction type (null: all): one per pair of families and time unit, the weak first and the old last, on top. */
export function arcsOf(D, M, clade, typeIdx) {
  const A = D.ages.length;
  const sum = new Map();
  for (const t of typeIdx == null ? D.types : [D.types[typeIdx]]) {
    for (let j = 0; j < t.edge.length; j++) {
      const e = t.edge[j];
      if (M.cladeOf[D.edges.a[e]] !== clade && M.cladeOf[D.edges.b[e]] !== clade) continue;
      const k = e * A + t.age[j];
      sum.set(k, (sum.get(k) || 0) + t.n[j]);
    }
  }
  return [...sum]
    .map(([k, n]) => ({ a: D.edges.a[Math.floor(k / A)], b: D.edges.b[Math.floor(k / A)], age: D.ages[k % A], n }))
    .sort((x, y) => x.age - y.age || x.n - y.n);
}

/**
 * Draws the arcs, and a dot on each partner family. A clade can have 20,000 arcs, so this only marks the families: call the returned function
 * once per frame, which draws the next SLICE of arcs, until it returns true.
 * `spot`: the "Highlight deep time" view, where recent links step back.
 */
export function paintArcs(ctx, M, G, arcs, clade, spot) {
  const { cx, cy, Rt } = G;
  const ends = new Set();
  for (const { a, b } of arcs) {
    const ina = M.cladeOf[a] === clade;
    const inb = M.cladeOf[b] === clade;
    if (!ina || inb) ends.add(a);
    if (!inb || ina) ends.add(b);
  }
  ctx.fillStyle = ON;
  const size = ends.size < 60 ? 2.6 : 1.6;
  const dots = () => {
    ctx.globalAlpha = 1;
    for (const f of ends) {
      ctx.beginPath();
      ctx.arc(cx + Rt * M.rn[f] * Math.cos(M.th[f]), cy + Rt * M.rn[f] * Math.sin(M.th[f]), size, 0, 2 * Math.PI);
      ctx.fill();
    }
  };
  dots();
  const base = Math.min(0.8, 0.8 * Math.pow(50 / Math.max(1, arcs.length), 0.6));
  ctx.lineCap = 'round';
  const draw = ({ a, b, age, n }) => {
    const old = age > YOUNG;
    const bin = binOf(n);
    const ta = M.th[a];
    const tb = M.th[b];
    const ra = Rt * M.rn[a];
    const rb = Rt * M.rn[b];
    // families side by side are joined near the rim, families across the circle through the middle
    let d = Math.abs(ta - tb);
    if (d > Math.PI) d = 2 * Math.PI - d;
    const mx = Math.cos(ta) + Math.cos(tb);
    const my = Math.sin(ta) + Math.sin(tb);
    const len = Math.hypot(mx, my) || 1;
    const rc = Math.min(ra, rb) * 0.86 * (1 - d / Math.PI);
    const alpha = Math.min(1, base * WEIGHT[bin]); // the link count alone, the same in every time class
    ctx.globalAlpha = !spot ? alpha : old ? 0.9 : alpha * 0.3;
    ctx.lineWidth = WIDTH[bin];
    ctx.strokeStyle = ageColour(age);
    ctx.beginPath();
    ctx.moveTo(cx + ra * Math.cos(ta), cy + ra * Math.sin(ta));
    ctx.quadraticCurveTo(cx + (rc * mx) / len, cy + (rc * my) / len, cx + rb * Math.cos(tb), cy + rb * Math.sin(tb));
    ctx.stroke();
  };
  let i = 0;
  return () => {
    const stop = Math.min(arcs.length, i + SLICE);
    while (i < stop) draw(arcs[i++]);
    if (i < arcs.length) return false;
    dots(); // over the arcs
    return true;
  };
}

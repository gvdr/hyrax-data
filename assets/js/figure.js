// Tree-and-matrix figure on canvas: dated trees drawn to scale on the margins, the interaction matrix between
// them, cells coloured by the time layer of the link. Built for ~10,000 tips and ~120,000 links.

import { parseNewick } from './newick.js?v=8aead083be';
import { PERIODS, periodOf, ageColour, hexToRgb, layerColours, niceTicks, fmtAge, fmtTick, fmtAgeFull, ageWords } from './ics.js?v=8aead083be';
import { h, s as svg, icon, clamp, fmtInt, tip, observeWidth } from './util.js?v=8aead083be';
import { FAN_PX, METHOD_CODE, METHOD_DASH, METHOD_LABEL, METHOD_SHORT, GRAFT_METHODS, augment, makeResolver, isNodePlacement, markGrafted, feasibilityOf, feasibilityWords } from './place.js?v=8aead083be';

const BG = '#1d2733';
const TREE = '#aebccb';
const TXT = '#e8edf2';
const MUTED = '#93a5b7';
const GRID = 'rgba(255,255,255,0.075)';
const SEP = 'rgba(255,255,255,0.30)';
const CLIP_MA = 600;

function packColour(hex) {
  const [r, g, b] = hexToRgb(hex);
  return (255 << 24) | (b << 16) | (g << 8) | r;
}

/**
 * `taxa.name` and `taxa.resolved` (set files, schema 2) are objects {"<taxon index>": string} holding only the taxa where the value differs from
 * `taxon`; "" is stored for a taxon with no name or not resolved. A taxon with no key has the value of `taxon`. Schema 1 files hold the whole
 * array; it is read the same way ("" or null is none).
 */
export function taxaCol(T, col, i) {
  const c = T[col];
  if (Array.isArray(c)) return c[i] == null || c[i] === '' ? null : c[i];
  return c && Object.hasOwn(c, i) ? c[i] : T.taxon[i];
}

/**
 * Build the data model: axes with tip order, link positions, colours.
 * view: { variant, trees } as from treeVariants() (the published trees when absent). For a set without links,
 * treeChoice picks one tree of the view.
 */
export function buildModel(set, view, treeChoice) {
  const T = set.taxa;
  const nT = T.taxon.length;
  const trees = set.trees;
  const L = set.links;
  const nL = L.a.length;
  const GT = T.graft_tree || null;
  const GP = T.graft_tip || null;
  // The genus-collapsed tree of a published tree: each taxon's tip in it (the published tree cut at genus).
  const CT = T.collapsed_tree || null;
  const CP = T.collapsed_tip || null;
  const role = (t) => trees[t].role || 'published';
  const parsed = new Map();
  let key2idx = null;
  const keyMap = () => key2idx || (key2idx = new Map(T.taxon.map((k, i) => [k, i])));
  const labelMaps = new Map();
  const labelMap = (t) => {
    if (!labelMaps.has(t)) {
      const m = new Map();
      trees[t].tips.forEach((l, j) => {
        if (!m.has(l)) m.set(l, j);
      });
      labelMaps.set(t, m);
    }
    return labelMaps.get(t);
  };
  // A tree that is not ultrametric stores the height from its root to its youngest tip as root age.
  // The taxa placed on its tips carry their ages, so the whole tree is shifted onto calendar age.
  // Taxa are matched to tips through their own tree/tip indices: taxon keys are not tip labels.
  // Alternative trees of the same taxa (several dating runs of one topology, or a grafted tree beside its published tree)
  // carry no taxa of their own; their tips are aged through the tip labels they share with a tree that does.
  let labelAge = null;
  function shiftToCalendar(P, t) {
    let sum = 0;
    let n = 0;
    for (let i = 0; i < nT; i++) {
      const j = T.tree[i] === t ? T.tip[i] : GT && GT[i] === t ? GP[i] : CT && CT[i] === t ? CP[i] : -1;
      if (j >= 0 && T.age_ma[i] != null) {
        sum += T.age_ma[i] - P.age[j];
        n++;
      }
    }
    if (!n) {
      if (!labelAge) {
        labelAge = new Map();
        for (let i = 0; i < nT; i++) {
          if (T.tree[i] >= 0 && T.tip[i] >= 0 && T.age_ma[i] != null) labelAge.set(trees[T.tree[i]].tips[T.tip[i]], T.age_ma[i]);
        }
      }
      const labels = trees[t].tips;
      for (let j = 0; j < P.nTips; j++) {
        const a = labelAge.get(labels[j]);
        if (a !== undefined) {
          sum += a - P.age[j];
          n++;
        }
      }
    }
    if (!n) return;
    const s = sum / n;
    if (Math.abs(s) < 1e-9) return;
    for (let k = 0; k < P.nNodes; k++) {
      P.age[k] += s;
      P.minTipAge[k] += s;
    }
    P.rootAge += s;
  }
  const parse = (t) => {
    if (!parsed.has(t)) {
      const P = parseNewick(trees[t].newick, trees[t].root_age_ma);
      if (!trees[t].ultrametric && !trees[t].calendar) shiftToCalendar(P, t); // `calendar`: the root age is a calendar age already
      parsed.set(t, P);
    }
    return parsed.get(t);
  };

  const model = { set, nL, T, trees, parse, treeOnly: nL === 0, view: view || null, fanText: new Array(nT).fill(null), unresolved: 0 };
  const posOf = new Int32Array(nT).fill(-1);

  // The side of every tree: the side of the taxa on its tips, else that of the published tree it extends.
  const treeSide = new Array(trees.length);
  for (let i = 0; i < nT; i++) {
    if (T.tree[i] >= 0 && treeSide[T.tree[i]] === undefined) treeSide[T.tree[i]] = T.side[i];
    if (GT && GT[i] >= 0 && treeSide[GT[i]] === undefined) treeSide[GT[i]] = T.side[i];
    if (CT && CT[i] >= 0 && treeSide[CT[i]] === undefined) treeSide[CT[i]] = T.side[i];
  }
  const idOf = new Map(trees.map((t, i) => [t.id, i]));
  // A genus-collapsed tree is the published tree cut at genus, named `<tree>_collapsed`.
  const isCollapsedTree = (t) => trees[t].role === 'collapsed' || /_collapsed$/.test(trees[t].id);
  const baseOf = (t) => trees[t].base ?? (isCollapsedTree(t) ? trees[t].id.replace(/_collapsed$/, '') : null);
  trees.forEach((t, i) => {
    const b = baseOf(i);
    if (treeSide[i] === undefined && b != null && idOf.has(b) && treeSide[idOf.get(b)] !== undefined) treeSide[i] = treeSide[idOf.get(b)];
  });

  // A family-level tree that no taxon sits on (its tips stand for whole clades) belongs to the side whose taxa are
  // placed at its nodes. Each side takes the tree that holds most of its placements, and goes on taking trees while one
  // holds placements that its other trees do not.
  if (!model.treeOnly) {
    const bare = trees.map((t, i) => i).filter((i) => treeSide[i] === undefined && role(i) === 'published' && !isCollapsedTree(i));
    const resolverOf = (ts) => (ts.length ? makeResolver(ts.map((t) => ({ P: parse(t), labels: trees[t].tips }))) : () => null);
    for (const sd of new Set(T.side)) {
      while (bare.length) {
        const held = resolverOf(trees.map((t, i) => i).filter((i) => treeSide[i] === sd && role(i) === 'published' && !isCollapsedTree(i)));
        let best = -1;
        let bestN = 0;
        for (const t of bare) {
          const res = resolverOf([t]);
          let n = 0;
          for (let i = 0; i < nT; i++) if (T.side[i] === sd && T.tree[i] < 0 && isNodePlacement(T.placement[i]) && !held(T.placement[i]) && res(T.placement[i])) n++;
          if (n > bestN) {
            best = t;
            bestN = n;
          }
        }
        if (best < 0) break;
        treeSide[best] = sd;
        bare.splice(bare.indexOf(best), 1);
      }
    }
  }

  // The trees drawn: those of the variant, and the published trees it leaves alone.
  const drawn = (() => {
    const want = new Set(view && view.trees ? view.trees : trees.map((t, i) => i).filter((i) => role(i) === 'published' && !isCollapsedTree(i)));
    const variant = view ? view.variant : 'published';
    const replaced = new Set();
    for (const t of want) {
      // a grafted tree stands for the tree it extends, and for the trees that one extends in turn
      let b = baseOf(t);
      while (b != null && idOf.has(b) && !replaced.has(idOf.get(b))) {
        replaced.add(idOf.get(b));
        b = baseOf(idOf.get(b));
      }
    }
    const covered = new Set([...want].filter((t) => !replaced.has(t)).map((t) => treeSide[t]));
    for (let p = 0; p < trees.length; p++) {
      if (want.has(p) || replaced.has(p) || role(p) !== 'published' || isCollapsedTree(p)) continue;
      if (variant === 'published' || variant === 'grafted' || variant === 'collapsed' || !covered.has(treeSide[p])) want.add(p);
    }
    for (const r of replaced) want.delete(r);
    return [...want].sort((a, b) => a - b);
  })();
  model.viewTrees = drawn;

  function finishAxis(axis) {
    axis.n = axis.taxonAt.length;
    axis.hasTree = axis.bands.length > 0;
    axis.fullMax = 0;
    axis.fullMin = Infinity;
    axis.nFan = 0;
    axis.graftTips = [0, 0, 0, 0];
    for (const b of axis.bands) {
      axis.fullMax = Math.max(axis.fullMax, b.parsed.rootAge);
      axis.fullMin = Math.min(axis.fullMin, b.parsed.minTipAge[b.parsed.root]);
      axis.nFan += b.nFan;
      for (let k = 1; k < 4; k++) axis.graftTips[k] += b.graftTips[k];
    }
    axis.hasFan = axis.nFan > 0;
    axis.bandOf = (p) => {
      for (const b of axis.bands) if (p >= b.start && p < b.start + b.n) return b;
      return null;
    };
    return axis;
  }

  /**
   * One axis from trees treeIdxs (in order), the taxa sideOk accepts, and the placement of each: on the tip it has in a
   * drawn tree, else at the node its placement names (a fan), else after the trees when it has links (`linked`).
   * byKey: a tree-only set; after index and tip-label matching, fall back to matching taxon key against tip label.
   */
  function layout(treeIdxs, sideOk, linked, byKey) {
    const infos = treeIdxs.map((t) => ({ tree: t, P: parse(t), labels: trees[t].tips }));
    const bandOfT = new Int16Array(nT).fill(-1);
    const tipOfT = new Int32Array(nT).fill(-1);
    const mine = [];
    for (let i = 0; i < nT; i++) if (sideOk(T.side[i])) mine.push(i);
    // viaCol: the taxon sits on a genus tip of a collapsed tree (the published tree cut at genus), not on a tip of its own
    const viaCol = new Uint8Array(nT);
    const take = (i, k, j, col) => {
      bandOfT[i] = k;
      tipOfT[i] = j;
      if (col) viaCol[i] = 1;
    };
    for (const i of mine) {
      for (let k = 0; k < infos.length; k++) {
        const t = infos[k].tree;
        const n = infos[k].P.nTips;
        if (T.tree[i] === t && T.tip[i] >= 0 && T.tip[i] < n) take(i, k, T.tip[i]);
        else if (GT && GT[i] === t && GP[i] >= 0 && GP[i] < n) take(i, k, GP[i]);
        else if (CT && CT[i] === t && CP[i] >= 0 && CP[i] < n) take(i, k, CP[i], true);
        else continue;
        break;
      }
    }
    // A taxon whose own tree is not drawn (the published tree in a grafted/collapsed view, or an alternative dating run) is found by its tip label.
    for (const i of mine) {
      if (bandOfT[i] >= 0) continue;
      const cands = [];
      if (T.tree[i] >= 0 && T.tip[i] >= 0) cands.push(trees[T.tree[i]].tips[T.tip[i]]);
      if (GT && GT[i] >= 0 && GP[i] >= 0) cands.push(trees[GT[i]].tips[GP[i]]);
      if (CT && CT[i] >= 0 && CP[i] >= 0) cands.push(trees[CT[i]].tips[CP[i]]);
      if (!cands.length) continue;
      for (let k = 0; k < infos.length && bandOfT[i] < 0; k++) {
        const lm = labelMap(infos[k].tree);
        for (const l of cands) {
          const j = lm.get(l);
          if (j !== undefined) {
            take(i, k, j);
            break;
          }
        }
      }
    }
    if (byKey && infos.length) {
      const lm = labelMap(infos[0].tree);
      for (const i of mine) {
        if (bandOfT[i] >= 0 || T.tree[i] >= 0 || isNodePlacement(T.placement[i])) continue;
        const j = lm.get(T.taxon[i]);
        if (j !== undefined) take(i, 0, j);
      }
    }
    // Taxa with a node placement and no tip in a drawn tree hang at their node.
    const groups = infos.map(() => new Map());
    const resolve = infos.length ? makeResolver(infos) : null;
    for (const i of mine) {
      if (bandOfT[i] >= 0 || !resolve || !isNodePlacement(T.placement[i])) continue;
      const r = resolve(T.placement[i]);
      if (!r) {
        model.unresolved++;
        continue;
      }
      const key = (r.stem ? 's' : 'n') + r.node;
      if (!groups[r.band].has(key)) groups[r.band].set(key, { node: r.node, stem: r.stem, taxa: [] });
      groups[r.band].get(key).taxa.push(i);
      model.fanText[i] = r.text;
      bandOfT[i] = -2 - r.band;
    }
    const bands = [];
    let pos = 0;
    const placedAt = [];
    for (let k = 0; k < infos.length; k++) {
      const { tree, P, labels } = infos[k];
      const gs = [...groups[k].values()];
      const aug = gs.length ? augment(P, gs) : null;
      const P2 = aug ? aug.P : P;
      const n = P2.nTips;
      const lab = new Array(n).fill('');
      const codes = new Uint8Array(n);
      const gt = trees[tree].grafted_tips;
      const gm = trees[tree].grafted_method;
      const graftTips = [0, 0, 0, 0];
      for (let j = 0; j < labels.length; j++) lab[aug ? aug.tipMap[j] : j] = labels[j];
      if (Array.isArray(gt) && gt.length) {
        for (let q = 0; q < gt.length; q++) {
          const c = METHOD_CODE[gm && gm[q]] || 1;
          codes[aug ? aug.tipMap[gt[q]] : gt[q]] = c;
          graftTips[c]++;
        }
        markGrafted(P2, codes);
      }
      const band = { tree, start: pos, n, parsed: P2, labels: lab, codes, graftTips, members: new Int32Array(n), fanTaxon: aug ? aug.fanTaxon : null, nFan: aug ? aug.fanTaxon.reduce((s, x) => s + (x >= 0 ? 1 : 0), 0) : 0 };
      bands.push(band);
      placedAt.push(aug);
      pos += n;
    }
    const treeEnd = pos;
    let linkedTips = 0;
    let off = 0;
    for (const i of mine) if (bandOfT[i] === -1 && linked[i]) off++;
    const taxonAt = new Int32Array(treeEnd + off).fill(-1);
    let tipTaxa = 0;
    let collapsedTaxa = 0;
    let collapsedTips = 0;
    for (const i of mine) {
      const k = bandOfT[i];
      if (k >= 0) {
        const aug = placedAt[k];
        const p = bands[k].start + (aug ? aug.tipMap[tipOfT[i]] : tipOfT[i]);
        taxonAt[p] = i;
        posOf[i] = p;
        if (linked[i]) linkedTips++;
        if (viaCol[i]) {
          collapsedTaxa++;
          if (bands[k].members[p - bands[k].start]++ === 0) collapsedTips++;
        } else tipTaxa++;
      } else if (k === -1 && linked[i]) {
        taxonAt[pos] = i;
        posOf[i] = pos++;
      }
    }
    // fan leaves: the taxa of a group, in order
    bands.forEach((b) => {
      if (!b.fanTaxon) return;
      for (let q = 0; q < b.n; q++) {
        const i = b.fanTaxon[q];
        if (i >= 0) {
          taxonAt[b.start + q] = i;
          posOf[i] = b.start + q;
          if (linked[i]) linkedTips++;
        }
      }
    });
    return finishAxis({ bands, taxonAt, treeEnd, linkedTips, offTree: off, tipTaxa, collapsedTaxa, collapsedTips });
  }

  if (model.treeOnly) {
    const t = drawn[clamp(treeChoice || 0, 0, drawn.length - 1)];
    const all = new Uint8Array(nT).fill(1);
    const axis = layout([t], () => true, all, true);
    axis.placed = axis.taxonAt.reduce((s, x) => s + (x >= 0 ? 1 : 0), 0);
    model.rows = axis;
    model.cols = null;
    model.layers = [];
    model.nLinks = 0;
    return model;
  }

  const isWeb = T.side.includes('web');
  const rowLinked = new Uint8Array(nT);
  const colLinked = new Uint8Array(nT);
  for (let k = 0; k < nL; k++) {
    rowLinked[L.a[k]] = 1;
    colLinked[L.b[k]] = 1;
  }
  if (isWeb) for (let i = 0; i < nT; i++) rowLinked[i] = colLinked[i] = rowLinked[i] | colLinked[i];

  const sideTrees = (ok) => drawn.filter((t) => treeSide[t] !== undefined && ok(treeSide[t]));
  const rows = layout(sideTrees(isWeb ? () => true : (sd) => sd === 'a'), isWeb ? () => true : (sd) => sd === 'a', rowLinked, false);
  const cols = isWeb ? rows : layout(sideTrees((sd) => sd === 'b'), (sd) => sd === 'b', colLinked, false);
  model.rows = rows;
  model.cols = cols;
  model.isWeb = isWeb;

  // Links, ordered so that the oldest layer is painted last (on top).
  const layers = set.layers;
  model.layers = layers;
  const colours = layerColours(layers);
  model.layerColours = colours;
  const col32 = new Uint32Array(layers.length);
  colours.forEach((c, i) => (col32[i] = packColour(c)));
  model.col32 = col32;
  const rank = layers.map((l, i) => i).sort((x, y) => layers[x].age_ma - layers[y].age_ma || x - y);
  const rankOf = new Int32Array(layers.length);
  rank.forEach((li, r) => (rankOf[li] = r));

  const lr = new Int32Array(nL);
  const lc = new Int32Array(nL);
  let nValid = 0;
  const counts = new Int32Array(layers.length + 1);
  const valid = new Uint8Array(nL);
  for (let k = 0; k < nL; k++) {
    const r = posOf[L.a[k]];
    const c = posOf[L.b[k]];
    lr[k] = r;
    lc[k] = c;
    if (r >= 0 && c >= 0) {
      valid[k] = 1;
      nValid++;
      counts[rankOf[L.layer[k]] + 1]++;
    }
  }
  for (let r = 0; r < layers.length; r++) counts[r + 1] += counts[r];
  const order = new Int32Array(nValid);
  const fill = counts.slice();
  for (let k = 0; k < nL; k++) if (valid[k]) order[fill[rankOf[L.layer[k]]]++] = k;
  model.lr = lr;
  model.lc = lc;
  model.order = order;
  model.nLinks = nValid;

  // Row index for hit tests: links grouped by row position.
  const rowStart = new Int32Array(rows.n + 1);
  for (let k = 0; k < nL; k++) if (valid[k]) rowStart[lr[k] + 1]++;
  for (let i = 0; i < rows.n; i++) rowStart[i + 1] += rowStart[i];
  const rowLinks = new Int32Array(nValid);
  const rf = rowStart.slice();
  for (let k = 0; k < nL; k++) if (valid[k]) rowLinks[rf[lr[k]]++] = k;
  model.rowStart = rowStart;
  model.rowLinks = rowLinks;
  return model;
}

function nameAt(model, axis, pos) {
  const i = axis.taxonAt[pos];
  const b = axis.bandOf(pos);
  // a collapsed genus tip is named by its genus, not by the one taxon the row happens to hold
  if (i >= 0 && b && b.members[pos - b.start] > 0 && b.labels[pos - b.start]) return b.labels[pos - b.start];
  if (i >= 0) return taxaCol(model.T, 'name', i) || model.T.taxon[i];
  if (b) return b.labels[pos - b.start] ?? '';
  return '';
}

const SUPPORT_LABEL = [null, 'Two independent sources', 'One study or database', 'Expert list only', 'Repeated iNaturalist observations', 'Single iNaturalist observation'];

export function buildFigure(model) {
  const { rows, cols } = model;
  const treeOnly = model.treeOnly;
  const t = tip();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const visible = new Array(model.layers.length).fill(true);
  // Support rank of each link (1 strongest to 5 weakest), only in the sets that have it
  const supportOf = treeOnly ? null : model.set.links.support_rank || null;
  const shownRank = new Array(6).fill(true);
  const shown = (k) => visible[model.set.links.layer[k]] && (!supportOf || shownRank[supportOf[k]]);
  let full = false; // show the whole depth even when a tree is older than CLIP_MA

  const base = h('canvas', { 'aria-hidden': 'true' });
  const over = h('canvas', { 'aria-hidden': 'true', class: 'over' });
  const plate = h(
    'div',
    {
      class: 'plate',
      tabindex: '0',
      role: 'group',
      'aria-label': treeOnly ? 'Dated tree. Arrow keys pan, plus and minus zoom, zero resets. A text summary follows the figure.' : 'Tree and interaction matrix. Arrow keys pan, plus and minus zoom, zero resets. A text summary follows the figure.',
    },
    base,
    over,
  );
  const status = h('p', { class: 'fig-status', 'aria-live': 'off' });

  let W = 0;
  let H = 0;
  const view = { r0: 0, rn: rows.n, c0: 0, cn: cols ? cols.n : 0 };
  let G = null;
  let raf = 0;
  let hover = null;

  const aMaxOf = (axis) => (axis && axis.hasTree ? (axis.fullMax > CLIP_MA && !full ? CLIP_MA : axis.fullMax) || 1 : 1);
  // When every tip is a fossil the time axis starts a little before the youngest tip instead of at the present.
  const aMinOf = (axis) => {
    if (!axis || !axis.hasTree) return 0;
    const hi = aMaxOf(axis);
    return axis.fullMin > 1 && axis.fullMin < hi ? Math.max(0, axis.fullMin - 0.04 * (hi - axis.fullMin)) : 0;
  };
  const clippedAny = () => (rows.hasTree && rows.fullMax > CLIP_MA) || (cols && cols.hasTree && cols.fullMax > CLIP_MA);

  function geometry() {
    const narrow = W < 560;
    const pad = 8;
    const hasCols = !!cols;
    const rt = rows.hasTree;
    const ct = hasCols && cols.hasTree;
    const gr = narrow ? 0 : hasCols ? clamp(W * 0.17, 108, 190) : clamp(W * 0.3, 160, 280);
        const tw = rt ? (hasCols ? clamp(W * 0.2, 64, 230) : W - gr - pad * 2 - 10) : hasCols ? 22 : 0;
    // Room at the young end of a tree for the stubs of the taxa placed at a node.
    const frR = rows.hasFan ? Math.min(FAN_PX, tw * 0.3) : 0;
    const frC = cols && cols.hasFan ? FAN_PX : 0;
    const th = ct ? clamp(H * 0.19, 54, 130) : hasCols ? 20 : 0;
    const axisReserve = rt ? 34 : hasCols ? 22 : 0;
    const mx = pad + tw + (tw ? 6 : 0);
    const my = pad + th + (th ? 6 : 0);
    const mw = hasCols ? W - mx - gr - pad : 0;
    // Room under the matrix for column names only once they are readable.
    const gb = narrow || !hasCols || mw / view.cn < 10 ? 0 : clamp(H * 0.11, 60, 76);
    const mh = H - my - Math.max(gb, axisReserve) - pad;
    return { narrow, pad, tw, th, frR, frC, gr, gb, mx, my, mw, mh, tx: pad, ty: pad, aMaxR: aMaxOf(rows), aMaxC: aMaxOf(cols), aMinR: aMinOf(rows), aMinC: aMinOf(cols) };
  }

  function clampView() {
    const minR = clamp(Math.floor(G.mh / 44), 3, rows.n);
    view.rn = clamp(view.rn, Math.min(minR, rows.n), rows.n);
    view.r0 = clamp(view.r0, 0, rows.n - view.rn);
    if (cols) {
      const minC = clamp(Math.floor(G.mw / 44), 3, cols.n);
      view.cn = clamp(view.cn, Math.min(minC, cols.n), cols.n);
      view.c0 = clamp(view.c0, 0, cols.n - view.cn);
    }
  }

  function resize() {
    const w = plate.clientWidth;
    if (!w) return;
    W = w;
    const narrow = W < 560;
    H = narrow ? Math.round(clamp(W * 1.15, 420, 560)) : Math.round(clamp(window.innerHeight * 0.76, 480, 780));
    plate.style.height = H + 'px';
    for (const c of [base, over]) {
      c.width = Math.round(W * dpr);
      c.height = Math.round(H * dpr);
      c.style.width = W + 'px';
      c.style.height = H + 'px';
    }
    G = geometry();
    clampView();
    schedule();
  }

  function schedule() {
    if (!raf) raf = requestAnimationFrame(draw);
  }

  // ---- drawing ----

  function lineTo(ctx, vert, a1, u1, a2, u2) {
    if (vert) {
      ctx.moveTo(u1, a1);
      ctx.lineTo(u2, a2);
    } else {
      ctx.moveTo(a1, u1);
      ctx.lineTo(a2, u2);
    }
  }

  function drawTree(ctx, band, o) {
    const P = band.parsed;
    const { childStart, childEnd, childList, lo, hi, u, age, minTipAge, parent } = P;
    const start = band.start;
    const pitch = o.pitch;
    const vs = o.vs;
    const ve = o.ve;
    const aPx = (a) => o.a0 + (o.aMax - (a < o.aMin ? o.aMin : a > o.aMax ? o.aMax : a)) * o.scale;
    const uPx = (uu) => o.u0 + (start + uu - vs) * pitch;
    const { realEnd, fan, graftEdge, hasGraftKid } = P;
    const stack = [P.root];
    const marks = [];
    // Solid branches go on the context path; grafted branches (one dash pattern per method) and fan stubs on their own.
    const dashed = [null, null, null, null];
    const dashPath = (m) => dashed[m] || (dashed[m] = new Path2D());
    const fanPath = fan ? new Path2D() : null;
    const fanEnds = [];
    const pathOf = (n) => (graftEdge && graftEdge[n] ? dashPath(graftEdge[n]) : ctx);
    ctx.beginPath();
    while (stack.length) {
      const n = stack.pop();
      if (start + hi[n] + 1 <= vs || start + lo[n] >= ve) continue;
      const un = uPx(u[n]);
      const par = parent[n];
      if (n < P.nTips && fan && fan[n]) {
        const a0 = aPx(age[par]);
        lineTo(fanPath, o.vert, a0, un, a0 + FAN_PX, un);
        fanEnds.push(a0 + FAN_PX, un);
        continue;
      }
      const an = aPx(age[n]);
      if (par >= 0) lineTo(pathOf(n), o.vert, aPx(age[par]), un, an, un);
      if (n < P.nTips) {
        if (pitch >= 3 && age[n] > 0.5) marks.push(an, un, age[n]);
        continue;
      }
      const span = (hi[n] - lo[n] + 1) * pitch;
      if (span < 1.4) {
        lineTo(pathOf(n), o.vert, an, un, aPx(minTipAge[n]), un);
        continue;
      }
      const a = childStart[n];
      const b = childEnd[n];
      const re = realEnd[n];
      if (hasGraftKid && hasGraftKid[n]) {
        // a bar between a grafted branch and its neighbour is dashed
        for (let j = a + 1; j < re; j++) {
          const c0 = childList[j - 1];
          const c1 = childList[j];
          const m = graftEdge[c1] || graftEdge[c0];
          lineTo(m ? dashPath(m) : ctx, o.vert, an, uPx(u[c0]), an, uPx(u[c1]));
        }
      } else lineTo(pathOf(n), o.vert, an, uPx(u[childList[a]]), an, uPx(u[childList[re - 1]]));
      if (b > re) lineTo(fanPath, o.vert, an, uPx(u[childList[re - 1]]), an, uPx(u[childList[b - 1]]));
      for (let j = a; j < b; j++) stack.push(childList[j]);
    }
    ctx.stroke();
    if (dashed.some(Boolean) || fanPath) {
      ctx.save();
      ctx.strokeStyle = MUTED;
      for (let m = 1; m < 4; m++) {
        if (!dashed[m]) continue;
        ctx.setLineDash(METHOD_DASH[m]);
        ctx.stroke(dashed[m]);
      }
      if (fanPath) {
        ctx.setLineDash([2.5, 2]);
        ctx.stroke(fanPath);
        ctx.setLineDash([]);
        ctx.fillStyle = BG;
        ctx.strokeStyle = TXT;
        const r = clamp(pitch / 2 - 0.5, 1.4, 2.6);
        if (pitch >= 3.5) {
          ctx.beginPath();
          for (let k = 0; k < fanEnds.length; k += 2) {
            const x = o.vert ? fanEnds[k + 1] : fanEnds[k];
            const y = o.vert ? fanEnds[k] : fanEnds[k + 1];
            ctx.moveTo(x + r, y);
            ctx.arc(x, y, r, 0, Math.PI * 2);
          }
          ctx.fill();
          ctx.stroke();
        }
      }
      ctx.restore();
    }
    if (marks.length) {
      const sz = Math.min(5, Math.max(2, pitch - 1));
      for (let k = 0; k < marks.length; k += 3) {
        ctx.fillStyle = ageColour(marks[k + 2]);
        const a = marks[k];
        const uu = marks[k + 1];
        if (o.vert) ctx.fillRect(uu - sz / 2, a - 1, sz, 3);
        else ctx.fillRect(a - 1, uu - sz / 2, 3, sz);
      }
    }
  }

  function paintMatrix(ctx) {
    const { mx, my, mw, mh } = G;
    if (!cols || mw < 4 || mh < 4) return;
    const wD = Math.round(mw * dpr);
    const hD = Math.round(mh * dpr);
    const img = ctx.createImageData(wD, hD);
    const buf = new Uint32Array(img.data.buffer);
    buf.fill(0xff33271d);
    const sx = wD / view.cn;
    const sy = hD / view.rn;
    const { lr, lc, order } = model;
    const col32 = model.col32;
    const L = model.set.links;
    const MIN = Math.max(2, Math.round(1.5 * dpr));
    const r0 = view.r0;
    const r1 = view.r0 + view.rn;
    const c0 = view.c0;
    const c1 = view.c0 + view.cn;
    const gap = sx >= 7 * dpr && sy >= 7 * dpr ? 1 : 0;
    for (let q = 0; q < order.length; q++) {
      const k = order[q];
      const r = lr[k];
      const c = lc[k];
      if (r < r0 - 1 || r >= r1 || c < c0 - 1 || c >= c1) continue;
      if (!shown(k)) continue;
      const li = L.layer[k];
      let x = (c - c0) * sx;
      let y = (r - r0) * sy;
      let w = sx;
      let hh = sy;
      if (w < MIN) {
        x -= (MIN - w) / 2;
        w = MIN;
      }
      if (hh < MIN) {
        y -= (MIN - hh) / 2;
        hh = MIN;
      }
      let xi = Math.floor(x);
      let yi = Math.floor(y);
      let xe = Math.floor(x + w) - gap;
      let ye = Math.floor(y + hh) - gap;
      if (xe <= xi) xe = xi + 1;
      if (ye <= yi) ye = yi + 1;
      if (xi < 0) xi = 0;
      if (yi < 0) yi = 0;
      if (xe > wD) xe = wD;
      if (ye > hD) ye = hD;
      const colr = col32[li];
      for (let yy = yi; yy < ye; yy++) {
        const rowOff = yy * wD;
        for (let xx = xi; xx < xe; xx++) buf[rowOff + xx] = colr;
      }
    }
    ctx.putImageData(img, Math.round(mx * dpr), Math.round(my * dpr));
  }

  function axisTicksPx(aMin, aMax) {
    return niceTicks(aMax, G.narrow ? 3 : 5, aMin);
  }

  function periodStrip(ctx, vert, a0, scale, aMin, aMax, x, y) {
    for (const p of PERIODS) {
      if (p.from >= aMax) break;
      if (p.to <= aMin) continue;
      const from = Math.max(p.from, aMin);
      const to = Math.min(p.to, aMax);
      const p1 = a0 + (aMax - to) * scale;
      const p2 = a0 + (aMax - from) * scale;
      ctx.fillStyle = p.hex;
      if (vert) ctx.fillRect(x, p1, 5, p2 - p1);
      else ctx.fillRect(p1, y, p2 - p1, 5);
    }
  }

  function draw() {
    raf = 0;
    if (!W) return;
    G = geometry();
    clampView();
    const ctx = base.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = BG;
    ctx.fillRect(0, 0, base.width, base.height);
    paintMatrix(ctx);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const { mx, my, mw, mh, tx, ty, tw, th, frR, frC, aMaxR, aMaxC, aMinR, aMinC } = G;
    const sR = (tw - frR) / (aMaxR - aMinR);
    const sC = (th - frC) / (aMaxC - aMinC);
    const rpitch = mh / view.rn;
    const cpitch = cols ? mw / view.cn : 0;

    // grid in cells when zoomed in
    if (cols && rpitch >= 10) {
      ctx.strokeStyle = GRID;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let p = Math.ceil(view.r0); p <= view.r0 + view.rn; p++) {
        const y = Math.round(my + (p - view.r0) * rpitch) + 0.5;
        ctx.moveTo(mx, y);
        ctx.lineTo(mx + mw, y);
      }
      ctx.stroke();
    }
    if (cols && cpitch >= 10) {
      ctx.strokeStyle = GRID;
      ctx.beginPath();
      for (let p = Math.ceil(view.c0); p <= view.c0 + view.cn; p++) {
        const x = Math.round(mx + (p - view.c0) * cpitch) + 0.5;
        ctx.moveTo(x, my);
        ctx.lineTo(x, my + mh);
      }
      ctx.stroke();
    }

    // row tree
    if (rows.hasTree && tw > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(tx, my, tw + 3, mh);
      ctx.clip();
      const ticks = axisTicksPx(aMinR, aMaxR);
      ctx.strokeStyle = GRID;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (const v of ticks) {
        const x = Math.round(tx + (aMaxR - v) * sR) + 0.5;
        ctx.moveTo(x, my);
        ctx.lineTo(x, my + mh);
      }
      ctx.stroke();
      ctx.strokeStyle = TREE;
      ctx.lineWidth = 1;
      for (const b of rows.bands) {
        drawTree(ctx, b, { vert: false, pitch: rpitch, vs: view.r0, ve: view.r0 + view.rn, u0: my, a0: tx, aMax: aMaxR, aMin: aMinR, scale: sR });
      }
      ctx.restore();
      // time axis under the tree
      periodStrip(ctx, false, tx, sR, aMinR, aMaxR, 0, my + mh + 3);
      ctx.fillStyle = MUTED;
      ctx.font = '10.5px Geist, sans-serif';
      ctx.textBaseline = 'alphabetic';
      for (const v of ticks) {
        const x = tx + (aMaxR - v) * sR;
        ctx.textAlign = v === 0 ? 'right' : v === ticks[ticks.length - 1] && x < tx + 14 ? 'left' : 'center';
        ctx.fillText(v === 0 ? '0' : fmtTick(v), x, my + mh + 22);
      }
      ctx.textAlign = 'left';
      ctx.fillText(aMaxR === CLIP_MA && rows.fullMax > CLIP_MA ? 'Ma, clipped at 600' : 'Ma', tx, my + mh + 33);
    }
    // column tree
    if (cols && cols.hasTree && th > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(mx, ty, mw, th + 3);
      ctx.clip();
      const ticks = axisTicksPx(aMinC, aMaxC);
      ctx.strokeStyle = GRID;
      ctx.beginPath();
      for (const v of ticks) {
        const y = Math.round(ty + (aMaxC - v) * sC) + 0.5;
        ctx.moveTo(mx, y);
        ctx.lineTo(mx + mw, y);
      }
      ctx.stroke();
      ctx.strokeStyle = TREE;
      ctx.lineWidth = 1;
      for (const b of cols.bands) {
        drawTree(ctx, b, { vert: true, pitch: cpitch, vs: view.c0, ve: view.c0 + view.cn, u0: mx, a0: ty, aMax: aMaxC, aMin: aMinC, scale: sC });
      }
      ctx.restore();
      if (!G.narrow) {
        periodStrip(ctx, true, ty, sC, aMinC, aMaxC, mx + mw + 4, 0);
        ctx.fillStyle = MUTED;
        ctx.font = '10.5px Geist, sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        for (const v of ticks) {
          const y = ty + (aMaxC - v) * sC;
          ctx.fillText(v === 0 ? '0 Ma' : fmtTick(v), mx + mw + 14, Math.min(Math.max(y, ty + 6), ty + th - 4));
        }
        ctx.textBaseline = 'alphabetic';
      }
    }

    // an axis without a tree says so
    if (cols && (!rows.hasTree || !cols.hasTree)) {
      ctx.fillStyle = MUTED;
      ctx.font = '10.5px Geist, sans-serif';
      ctx.textBaseline = 'middle';
      if (!rows.hasTree) {
        ctx.save();
        ctx.translate(tx + 11, my + mh / 2);
        ctx.rotate(-Math.PI / 2);
        ctx.textAlign = 'center';
        ctx.fillText(mh > 150 ? 'no tree for this side' : 'no tree', 0, 0);
        ctx.restore();
      }
      if (!cols.hasTree) {
        ctx.textAlign = 'center';
        ctx.fillText('no tree for this side', mx + mw / 2, ty + 10);
      }
      ctx.textBaseline = 'alphabetic';
      ctx.textAlign = 'left';
    }

    // band separators and labels
    drawBands(ctx, rows, false, rpitch, view.r0, view.rn);
    if (cols && cols !== rows) drawBands(ctx, cols, true, cpitch, view.c0, view.cn);
    else if (cols === rows) drawBands(ctx, cols, true, cpitch, view.c0, view.cn, true);

    drawLabels(ctx, rpitch, cpitch);
    updateStatus(rpitch, cpitch);
    drawOverlay();
  }

  function drawBands(ctx, axis, vert, pitch, v0, vn, noLabels) {
    const { mx, my, mw, mh, tx, ty, tw, th } = G;
    const marks = axis.bands.map((b) => ({ pos: b.start, label: model.trees[b.tree].clade || model.trees[b.tree].id, n: b.n }));
    if (axis.offTree > 0) marks.push({ pos: axis.treeEnd, label: 'no tip in a tree', n: axis.offTree, off: true });
    ctx.save();
    ctx.beginPath();
    if (vert) ctx.rect(mx, my, mw, mh);
    else ctx.rect(tx, my, tw + (cols ? mw + 6 : 0), mh);
    ctx.clip();
    ctx.strokeStyle = SEP;
    ctx.lineWidth = 1;
    ctx.font = '600 10.5px Geist, sans-serif';
    ctx.textBaseline = 'alphabetic';
    marks.forEach((m, i) => {
      if (m.pos <= v0 - 1 || m.pos >= v0 + vn + 0.01) {
        if (!(m.pos <= v0 && m.pos + m.n > v0)) return;
      }
      const p = (vert ? mx : my) + (m.pos - v0) * pitch;
      if (i > 0 && m.pos > v0) {
        ctx.beginPath();
        if (vert) {
          ctx.moveTo(Math.round(p) + 0.5, my);
          ctx.lineTo(Math.round(p) + 0.5, my + mh);
        } else {
          ctx.moveTo(tx, Math.round(p) + 0.5);
          ctx.lineTo(mx + mw, Math.round(p) + 0.5);
        }
        ctx.stroke();
      }
    });
    if (!noLabels && !vert && tw > 0 && axis.hasTree) {
      ctx.textAlign = 'left';
      for (const m of marks) {
        const y = my + (Math.max(m.pos, v0) - v0) * pitch;
        const bandPx = Math.min(m.n, m.pos + m.n - v0) * pitch;
        if (bandPx < 16 || y > my + mh - 6) continue;
        const maxW = tw - 8;
        const label = fit(ctx, m.label, maxW);
        ctx.lineWidth = 3;
        ctx.strokeStyle = BG;
        ctx.strokeText(label, tx + 4, y + 12);
        ctx.fillStyle = m.off ? MUTED : TXT;
        ctx.fillText(label, tx + 4, y + 12);
      }
    }
    ctx.restore();
  }

  function fit(ctx, text, maxW) {
    if (ctx.measureText(text).width <= maxW) return text;
    let lo = 1;
    let hi = text.length;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (ctx.measureText(text.slice(0, mid) + '…').width <= maxW) lo = mid;
      else hi = mid - 1;
    }
    return text.slice(0, lo) + '…';
  }

  function drawLabels(ctx, rpitch, cpitch) {
    const { mx, my, mw, mh, gr, gb } = G;
    ctx.font = '11px Geist, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = MUTED;
    if (gr > 0 && rpitch < 9) {
      const x = (cols ? mx + mw : G.tx + G.tw) + 10;
      ctx.fillText(cols ? 'Zoom in to read' : 'Zoom in to', x, my + 10);
      ctx.fillText(cols ? 'row names' : 'read tip names', x, my + 25);
    }
    if (cols && gb === 0 && !G.narrow) {
      ctx.fillText('Zoom in to read column names', mx + 2, my + mh + 16);
    }
    if (gr > 0 && rpitch >= 9) {
      const x = (cols ? mx + mw : G.tx + G.tw) + 8;
      const maxW = gr - 12;
      const r1 = Math.min(rows.n, Math.ceil(view.r0 + view.rn));
      for (let p = Math.floor(view.r0); p < r1; p++) {
        const y = my + (p + 0.5 - view.r0) * rpitch;
        if (y < my || y > my + mh) continue;
        const i = rows.taxonAt[p];
        ctx.fillStyle = i >= 0 ? TXT : MUTED;
        ctx.fillText(fit(ctx, nameAt(model, rows, p), maxW), x, y);
      }
    }
    if (cols && gb > 0 && cpitch >= 10) {
      const c1 = Math.min(cols.n, Math.ceil(view.c0 + view.cn));
      const maxW = gb - 10;
      for (let p = Math.floor(view.c0); p < c1; p++) {
        const x = mx + (p + 0.5 - view.c0) * cpitch;
        if (x < mx || x > mx + mw) continue;
        const i = cols.taxonAt[p];
        ctx.save();
        ctx.translate(x, my + mh + 8);
        ctx.rotate(Math.PI / 2);
        ctx.fillStyle = i >= 0 ? TXT : MUTED;
        ctx.fillText(fit(ctx, nameAt(model, cols, p), maxW), 0, 0);
        ctx.restore();
      }
    }
    ctx.textBaseline = 'alphabetic';
  }

  function updateStatus(rpitch, cpitch) {
    const r1 = Math.min(rows.n, Math.ceil(view.r0 + view.rn));
    const rr = `${treeOnly ? 'tips' : 'rows'} ${fmtInt(Math.floor(view.r0) + 1)} to ${fmtInt(r1)} of ${fmtInt(rows.n)}`;
    let cc = '';
    if (cols) {
      const c1 = Math.min(cols.n, Math.ceil(view.c0 + view.cn));
      cc = `, columns ${fmtInt(Math.floor(view.c0) + 1)} to ${fmtInt(c1)} of ${fmtInt(cols.n)}`;
    }
    const labelled = rpitch >= 9 || (cols && cpitch >= 10);
    status.textContent = `${rr}${cc}. ${labelled ? '' : 'Zoom in for labels. '}${matchMedia('(pointer: coarse)').matches ? `${cols ? 'Tap a link' : 'Tap a tip'} for details, pinch to zoom, drag to pan.` : 'Scroll to zoom, drag to pan, Shift+drag to box-zoom.'}`;
  }

  // ---- hover ----

  function drawOverlay() {
    const ctx = over.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (box) {
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1;
      ctx.fillRect(box.x0, box.y0, box.x1 - box.x0, box.y1 - box.y0);
      ctx.strokeRect(box.x0 + 0.5, box.y0 + 0.5, box.x1 - box.x0, box.y1 - box.y0);
    }
    if (!hover) return;
    const { mx, my, mw, mh, tx, ty, tw, th } = G;
    const rpitch = mh / view.rn;
    const cpitch = cols ? mw / view.cn : 0;
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    if (hover.row != null) {
      const y = my + (hover.row - view.r0) * rpitch;
      const hh = Math.max(rpitch, 1.5);
      if (y + hh >= my && y <= my + mh) ctx.fillRect(tx, y, tw + (cols ? mw + 6 : 0) + (treeOnly ? 0 : 0), hh);
    }
    if (hover.col != null && cols) {
      const x = mx + (hover.col - view.c0) * cpitch;
      const ww = Math.max(cpitch, 1.5);
      if (x + ww >= mx && x <= mx + mw) ctx.fillRect(x, ty, ww, th + mh + (th ? 6 : 0));
    }
    if (hover.cell && hover.row != null && hover.col != null) {
      const x = mx + (hover.col - view.c0) * cpitch;
      const y = my + (hover.row - view.r0) * rpitch;
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x - 1.5, y - 1.5, Math.max(cpitch, 3) + 3, Math.max(rpitch, 3) + 3);
    }
  }

  function hit(px, py) {
    const { mx, my, mw, mh, tx, ty, th, tw, gr } = G;
    const rpitch = mh / view.rn;
    const cpitch = cols ? mw / view.cn : 0;
    const out = { row: null, col: null, cell: false, links: [] };
    const inRows = py >= my && py < my + mh;
    const rightEdge = (cols ? mx + mw : tx + tw) + gr;
    const inMatrix = cols && px >= mx && px < mx + mw;
    if (inRows && px >= tx && px < rightEdge) {
      out.row = Math.min(rows.n - 1, Math.max(0, Math.floor(view.r0 + (py - my) / rpitch)));
    }
    if (cols && px >= mx && px < mx + mw && py >= ty && py < my + mh + (G.gb || 0)) {
      if (py < my + mh || G.gb) out.col = Math.min(cols.n - 1, Math.max(0, Math.floor(view.c0 + (px - mx) / cpitch)));
    }
    if (inMatrix && inRows) {
      out.cell = true;
      const tol = rpitch < 4 || cpitch < 4 ? 1.5 : 0.01;
      const rLo = Math.max(0, Math.floor(view.r0 + (py - my - tol) / rpitch));
      const rHi = Math.min(rows.n - 1, Math.floor(view.r0 + (py - my + tol) / rpitch));
      const cLo = view.c0 + (px - mx - tol) / cpitch;
      const cHi = view.c0 + (px - mx + tol) / cpitch;
      const { rowStart, rowLinks, lc } = model;
      const L = model.set.links;
      let n = 0;
      for (let r = rLo; r <= rHi; r++) {
        for (let q = rowStart[r]; q < rowStart[r + 1]; q++) {
          const k = rowLinks[q];
          const c = lc[k];
          if (c + 1 > cLo && c < cHi && shown(k)) {
            out.links.push(k);
            n++;
          }
        }
      }
      if (out.links.length) {
        const ages = model.layers;
        out.links.sort((a, b) => ages[L.layer[b]].age_ma - ages[L.layer[a]].age_ma);
        const k0 = out.links[0];
        out.row = model.lr[k0];
        out.col = model.lc[k0];
      }
    }
    return out;
  }

  /**
   * What a finger tap selects: the link under it, else the nearest link whose cell, widened to a 24 px target, holds the point.
   * An empty cell selects nothing.
   */
  function tapHit(px, py) {
    const res = hit(px, py);
    if (!res.cell || res.links.length) return res;
    const { mx, my, mw, mh } = G;
    const rpitch = mh / view.rn;
    const cpitch = mw / view.cn;
    const tx = Math.max(0, 12 - cpitch / 2);
    const ty = Math.max(0, 12 - rpitch / 2);
    const { rowStart, rowLinks, lc } = model;
    const rLo = Math.max(0, Math.floor(view.r0), Math.floor(view.r0 + (py - my - ty) / rpitch));
    const rHi = Math.min(rows.n, Math.ceil(view.r0 + view.rn), Math.floor(view.r0 + (py - my + ty) / rpitch) + 1);
    let best = Infinity;
    let at = null;
    for (let r = rLo; r < rHi; r++) {
      const y = my + (r - view.r0) * rpitch;
      const dy = Math.max(y - py, py - y - rpitch, 0);
      for (let q = rowStart[r]; q < rowStart[r + 1]; q++) {
        const c = lc[rowLinks[q]];
        if (c + 1 <= view.c0 || c >= view.c0 + view.cn || !shown(rowLinks[q])) continue;
        const x = mx + (c - view.c0) * cpitch;
        const dx = Math.max(x - px, px - x - cpitch, 0);
        const d = Math.hypot(dx, dy);
        if (dx <= tx && dy <= ty && d < best) {
          best = d;
          at = [x + cpitch / 2, y + rpitch / 2];
        }
      }
    }
    return at ? hit(clamp(at[0], mx, mx + mw - 0.01), clamp(at[1], my, my + mh - 0.01)) : { row: null, col: null, cell: false, links: [] };
  }

  function taxonLines(axis, pos, role) {
    const i = axis.taxonAt[pos];
    const T = model.T;
    const b = axis.bandOf(pos);
    const out = [];
    if (i >= 0) {
      out.push(h('div', { class: 'tn' }, role ? h('span', { class: 'role' }, role + ' ') : null, h('b', null, nameAt(model, axis, pos))));
      const bits = [];
      if (!(b && b.members[pos - b.start] > 0)) {
        const as = taxaCol(T, 'resolved', i);
        if (as && as !== taxaCol(T, 'name', i)) bits.push('as ' + as);
        if (T.rank[i]) bits.push(T.rank[i]);
        if (T.status[i]) bits.push(T.status[i] + (T.age_ma[i] ? ' ' + fmtAge(T.age_ma[i]) : ''));
      }
      if (bits.length) out.push(h('div', { class: 'tm' }, bits.join(' · ')));
      const q = b ? pos - b.start : -1;
      if (b && b.members[q] > 0) {
        const nm = b.members[q];
        out.push(h('div', { class: 'tm' }, `Collapsed genus tip from the published tree (${nm > 1 ? `${nm} taxa` : '1 taxon'} in this dataset).`));
        out.push(h('div', { class: 'tm' }, `tree ${model.trees[b.tree].id}`));
      } else if (b && b.fanTaxon && b.fanTaxon[q] >= 0) {
        out.push(h('div', { class: 'tm' }, 'Placed at a node; position within it unknown.'));
        out.push(h('div', { class: 'tm' }, `${model.fanText[i] || T.placement[i]} · tree ${model.trees[b.tree].id}`));
      } else if (b && b.codes[q]) {
        out.push(h('div', { class: 'tm' }, `Grafted tip (${METHOD_SHORT[GRAFT_METHODS[b.codes[q] - 1]]}), added to the published tree.`));
        out.push(h('div', { class: 'tm' }, `tree ${model.trees[b.tree].id}`));
      } else out.push(h('div', { class: 'tm' }, b ? `tree ${model.trees[b.tree].id}` : `placement: ${T.placement[i]}`));
      const pf = feasibilityOf(model.set, i);
      if (pf) out.push(h('div', { class: 'tm' }, `${T.placement[i]}: ${feasibilityWords(pf)}`));
    } else {
      out.push(h('div', { class: 'tn' }, role ? h('span', { class: 'role' }, role + ' ') : null, h('b', null, nameAt(model, axis, pos) || 'tip')));
      out.push(h('div', { class: 'tm' }, b ? `tree ${model.trees[b.tree].id}, tip without a taxon${model.treeOnly ? '' : ' in this dataset'}` : 'not in a tree'));
    }
    return out;
  }

  function tipContent(res) {
    const L = model.set.links;
    const dict = model.set.dict;
    const out = [];
    if (res.cell && res.links.length) {
      const k = res.links[0];
      const li = L.layer[k];
      const layer = model.layers[li];
      out.push(...taxonLines(rows, res.row, model.isWeb ? 'consumer' : 'row'));
      out.push(h('div', { class: 'sep' }));
      out.push(...taxonLines(cols, res.col, model.isWeb ? 'resource' : 'column'));
      out.push(h('div', { class: 'sep' }));
      const sw = h('i', { class: 'sw', style: { background: model.layerColours[li] } });
      out.push(h('div', { class: 'tm' }, sw, ` Layer ${layer.layer}, ${fmtAge(layer.age_ma)} (${ageWords(layer.age_ma)})`));
      const ev = dict.evidence[L.evidence[k]];
      const it = dict.interaction[L.interaction[k]];
      out.push(h('div', { class: 'tm' }, `Evidence: ${ev}${it ? ' · ' + it : ''}`));
      const extra = [];
      if (L.certainty && L.certainty[k] >= 0 && dict.certainty) extra.push('certainty ' + dict.certainty[L.certainty[k]]);
      if (L.n_records && L.n_records[k]) extra.push(L.n_records[k] + (L.n_records[k] === 1 ? ' record' : ' records'));
      if (L.n_refs && L.n_refs[k]) extra.push(L.n_refs[k] + (L.n_refs[k] === 1 ? ' reference' : ' references'));
      if (L.weight && L.weight[k] != null) extra.push('weight ' + L.weight[k]);
      if (L.n_species_links) extra.push(`${fmtInt(L.n_species_links[k])} link${L.n_species_links[k] === 1 ? '' : 's'} of the dataset pooled here`);
      if (L.site && L.site[k] >= 0 && dict.site) extra.push('site ' + dict.site[L.site[k]]);
      if (extra.length) out.push(h('div', { class: 'tm' }, extra.join(' · ')));
      if (supportOf) out.push(h('div', { class: 'tm' }, `Support ${supportOf[k]} of 5: ${SUPPORT_LABEL[supportOf[k]].toLowerCase()}`));
      if (res.links.length > 1) out.push(h('div', { class: 'tm more' }, `${res.links.length - 1} more link${res.links.length > 2 ? 's' : ''} under this pixel (oldest shown). Zoom in.`));
    } else if (res.row != null && res.col != null && res.cell) {
      const pitch = G.mh / view.rn;
      if (pitch < 3) return null;
      out.push(...taxonLines(rows, res.row, model.isWeb ? 'consumer' : 'row'));
      out.push(...taxonLines(cols, res.col, model.isWeb ? 'resource' : 'column'));
      out.push(h('div', { class: 'tm more' }, 'No link in this cell.'));
    } else if (res.row != null) {
      out.push(...taxonLines(rows, res.row, null));
    } else if (res.col != null) {
      out.push(...taxonLines(cols, res.col, null));
    } else return null;
    return out;
  }

  let moveRaf = 0;
  let lastPt = null;
  function onMove(e) {
    if (dragging) return;
    lastPt = e;
    if (moveRaf) return;
    moveRaf = requestAnimationFrame(() => {
      moveRaf = 0;
      const r = plate.getBoundingClientRect();
      const px = lastPt.clientX - r.left;
      const py = lastPt.clientY - r.top;
      const res = hit(px, py);
      hover = res.row != null || res.col != null ? res : null;
      const c = tipContent(res);
      if (c) t.show(c, lastPt.clientX, lastPt.clientY);
      else t.hide();
      drawOverlay();
    });
  }
  function clearHover() {
    hover = null;
    t.hide();
    drawOverlay();
  }
  function onLeave(e) {
    // a finger "leaves" the moment it lifts: what it tapped stays until the next touch or a scroll
    if (dragging || e.pointerType === 'touch') return;
    clearHover();
  }

  let tapped = null; // aborts the listeners that close a tapped card
  function closeTap() {
    if (!tapped) return;
    tapped.abort();
    tapped = null;
    clearHover();
  }
  function openTap(px, py) {
    const res = tapHit(px, py);
    const c = tipContent(res);
    if (!c) return;
    hover = res;
    const r = plate.getBoundingClientRect();
    t.show(c, r.left + px, r.top + py);
    drawOverlay();
    tapped = new AbortController();
    const { signal } = tapped;
    document.addEventListener('pointerdown', closeTap, { signal, capture: true });
    window.addEventListener('scroll', closeTap, { signal, passive: true });
  }

  // ---- zoom, pan, brush ----

  let dragging = null;
  let box = null;
  const pointers = new Map();
  let pinch = null;

  function zoomAxis(which, f, fr, fc) {
    if (which !== 'c') {
      const focus = view.r0 + fr * view.rn;
      const nrn = clamp(view.rn * f, 1, rows.n);
      view.r0 = focus - fr * nrn;
      view.rn = nrn;
    }
    if (cols && which !== 'r') {
      const focus = view.c0 + fc * view.cn;
      const ncn = clamp(view.cn * f, 1, cols.n);
      view.c0 = focus - fc * ncn;
      view.cn = ncn;
    }
    clampView();
    schedule();
  }

  function frac(px, py) {
    const { mx, my, mw, mh } = G;
    return [clamp((py - my) / mh, 0, 1), cols ? clamp((px - mx) / mw, 0, 1) : 0.5];
  }

  function zoomBy(f, px, py, which) {
    const [fr, fc] = frac(px ?? G.mx + G.mw / 2, py ?? G.my + G.mh / 2);
    zoomAxis(which || 'b', f, fr, fc);
  }

  function onWheel(e) {
    e.preventDefault();
    const r = plate.getBoundingClientRect();
    const px = e.clientX - r.left;
    const py = e.clientY - r.top;
    const f = Math.exp(e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0016));
    const { mx, my, mw, mh } = G;
    let which = 'b';
    if (cols && py < my && px >= mx) which = 'c';
    else if (px < mx || (cols && px >= mx + mw)) which = 'r';
    if (e.shiftKey) which = which === 'r' ? 'c' : which === 'c' ? 'r' : 'c';
    if (!cols) which = 'r';
    zoomBy(f, px, py, which);
  }

  function onDown(e) {
    if (e.button != null && e.button > 0) return;
    plate.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const r = plate.getBoundingClientRect();
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2 - r.left, cy: (a.y + b.y) / 2 - r.top };
      dragging = null;
      return;
    }
    dragging = { x: e.clientX, y: e.clientY, r0: view.r0, c0: view.c0, moved: false, shift: e.shiftKey, px: e.clientX - r.left, py: e.clientY - r.top, type: e.pointerType };
    t.hide();
  }

  function onDrag(e) {
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const r = plate.getBoundingClientRect();
    if (pinch && pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch.d > 0 && d > 0) {
        zoomBy(pinch.d / d, pinch.cx, pinch.cy, 'b');
        pinch.d = d;
      }
      return;
    }
    if (!dragging) return e.pointerType === 'touch' ? undefined : onMove(e);
    const dx = e.clientX - dragging.x;
    const dy = e.clientY - dragging.y;
    if (!dragging.moved && Math.hypot(dx, dy) < (dragging.type === 'touch' ? 10 : 4)) return;
    dragging.moved = true;
    if (dragging.shift) {
      const px = e.clientX - r.left;
      const py = e.clientY - r.top;
      box = { x0: Math.min(dragging.px, px), y0: Math.min(dragging.py, py), x1: Math.max(dragging.px, px), y1: Math.max(dragging.py, py) };
      drawOverlay();
      return;
    }
    const rp = G.mh / view.rn;
    view.r0 = dragging.r0 - dy / rp;
    if (cols) view.c0 = dragging.c0 - dx / (G.mw / view.cn);
    clampView();
    plate.classList.add('panning');
    schedule();
  }

  function onUp(e) {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    const d = dragging;
    dragging = null;
    plate.classList.remove('panning');
    if (!d) return;
    if (box) {
      const b = box;
      box = null;
      if (b.x1 - b.x0 > 6 && b.y1 - b.y0 > 6) {
        const { mx, my, mw, mh } = G;
        const r0 = view.r0 + ((b.y0 - my) / mh) * view.rn;
        const r1 = view.r0 + ((b.y1 - my) / mh) * view.rn;
        view.r0 = clamp(r0, 0, rows.n);
        view.rn = Math.max(1, Math.min(rows.n, r1) - view.r0);
        if (cols) {
          const c0 = view.c0 + ((b.x0 - mx) / mw) * view.cn;
          const c1 = view.c0 + ((b.x1 - mx) / mw) * view.cn;
          view.c0 = clamp(c0, 0, cols.n);
          view.cn = Math.max(1, Math.min(cols.n, c1) - view.c0);
        }
        clampView();
      }
      schedule();
      return;
    }
    if (!d.moved && d.type === 'touch' && e.type === 'pointerup') openTap(d.px, d.py);
  }

  function onDbl(e) {
    closeTap();
    const r = plate.getBoundingClientRect();
    zoomBy(0.5, e.clientX - r.left, e.clientY - r.top, 'b');
  }

  function onKey(e) {
    const step = 0.18;
    let handled = true;
    switch (e.key) {
      case 'ArrowUp': view.r0 -= view.rn * step; break;
      case 'ArrowDown': view.r0 += view.rn * step; break;
      case 'ArrowLeft': if (cols) view.c0 -= view.cn * step; break;
      case 'ArrowRight': if (cols) view.c0 += view.cn * step; break;
      case '+': case '=': zoomBy(0.6); return;
      case '-': case '_': zoomBy(1 / 0.6); return;
      case '0': case 'Home': reset(); return;
      default: handled = false;
    }
    if (handled) {
      e.preventDefault();
      clampView();
      schedule();
    }
  }

  function reset() {
    view.r0 = 0;
    view.rn = rows.n;
    view.c0 = 0;
    view.cn = cols ? cols.n : 0;
    clampView();
    schedule();
  }

  plate.addEventListener('wheel', onWheel, { passive: false });
  plate.addEventListener('pointerdown', onDown);
  plate.addEventListener('pointermove', onDrag);
  plate.addEventListener('pointerup', onUp);
  plate.addEventListener('pointercancel', onUp);
  plate.addEventListener('pointerleave', onLeave);
  plate.addEventListener('dblclick', onDbl);
  plate.addEventListener('keydown', onKey);

  // ---- controls ----

  const tools = h('div', { class: 'fig-tools' });
  const btn = (label, ic, fn) => {
    const b = h('button', { type: 'button', class: 'tbtn', 'aria-label': label, title: label, onclick: fn }, icon(ic));
    return b;
  };
  tools.append(btn('Zoom in', 'plus', () => zoomBy(0.6)), btn('Zoom out', 'minus', () => zoomBy(1 / 0.6)), btn('Reset view', 'reset', reset));
  let depthBtn = null;
  if (clippedAny()) {
    depthBtn = h('button', { type: 'button', class: 'tbtn wide', 'aria-pressed': 'false' }, 'Full tree depth');
    depthBtn.addEventListener('click', () => {
      full = !full;
      depthBtn.setAttribute('aria-pressed', String(full));
      G = geometry();
      schedule();
    });
    tools.append(depthBtn);
  }

  // Layer legend: also toggles
  const legend = h('div', { class: 'legend', role: 'group', 'aria-label': 'Time layers' });
  if (!treeOnly) {
    const counts = new Array(model.layers.length).fill(0);
    const L = model.set.links;
    for (let q = 0; q < model.order.length; q++) counts[L.layer[model.order[q]]]++;
    const idx = model.layers.map((l, i) => i).sort((a, b) => model.layers[b].age_ma - model.layers[a].age_ma || a - b);
    for (const i of idx) {
      const l = model.layers[i];
      const sw = h('i', { class: 'sw', style: { background: model.layerColours[i] } });
      if (model.layers.length === 1) {
        legend.append(h('span', { class: 'lay-chip' }, sw, h('span', { class: 'ln' }, l.layer), h('span', { class: 'la', title: fmtAgeFull(l.age_ma) }, fmtAge(l.age_ma)), h('span', { class: 'lc' }, `${fmtInt(counts[i])} links`)));
      } else {
        const b = h('button', { type: 'button', class: 'lay-chip', 'aria-pressed': 'true', title: `${l.layer}, ${fmtAgeFull(l.age_ma)}. Click to hide or show its links.` }, sw, h('span', { class: 'ln' }, l.layer), h('span', { class: 'la' }, fmtAge(l.age_ma)), h('span', { class: 'lc' }, fmtInt(counts[i])));
        b.addEventListener('click', () => {
          visible[i] = !visible[i];
          b.setAttribute('aria-pressed', String(visible[i]));
          schedule();
        });
        legend.append(b);
      }
    }
  }

  // Support legend: hides or shows the links of each rank
  let support = null;
  if (supportOf) {
    const n = new Array(6).fill(0);
    for (let q = 0; q < model.order.length; q++) n[supportOf[model.order[q]]]++;
    support = h('div', { class: 'legend support', role: 'group', 'aria-label': 'Support for the links, strongest first' }, h('span', { class: 'lg-name' }, 'Support'));
    for (let r = 1; r <= 5; r++) {
      if (!n[r]) continue;
      const b = h('button', { type: 'button', class: 'lay-chip', 'aria-pressed': 'true', title: `${SUPPORT_LABEL[r]}. Click to hide or show these links.` }, h('span', { class: 'ln' }, `${r} ${SUPPORT_LABEL[r]}`), h('span', { class: 'lc' }, fmtInt(n[r])));
      b.addEventListener('click', () => {
        shownRank[r] = !shownRank[r];
        b.setAttribute('aria-pressed', String(shownRank[r]));
        schedule();
      });
      support.append(b);
    }
  }

  // Key to the marks of the tree: taxa placed at a node, and tips grafted by each method.
  const key = h('div', { class: 'tree-key', role: 'group', 'aria-label': 'Marks on the tree' });
  const nFan = (rows.nFan || 0) + (cols && cols !== rows ? cols.nFan : 0);
  const gTips = [0, 0, 0, 0];
  for (const ax of cols && cols !== rows ? [rows, cols] : [rows]) for (let m = 1; m < 4; m++) gTips[m] += ax.graftTips[m];
  const glyph = (dash, fanMark) =>
    svg(
      'svg',
      { class: 'kg', width: 30, height: 12, viewBox: '0 0 30 12', 'aria-hidden': 'true' },
      svg('line', { x1: 1, y1: 6, x2: fanMark ? 20 : 29, y2: 6, 'stroke-dasharray': dash ? dash.join(' ') : null }),
      fanMark ? svg('circle', { cx: 24, cy: 6, r: 3.2, class: 'hollow' }) : null,
    );
  const nGenus = (rows.collapsedTips || 0) + (cols && cols !== rows ? cols.collapsedTips : 0);
  if (nGenus) key.append(h('span', { class: 'key-chip' }, glyph(null, false), h('span', null, 'Genus tip: the published tree cut at genus'), h('span', { class: 'lc' }, fmtInt(nGenus))));
  if (nFan) key.append(h('span', { class: 'key-chip' }, glyph([2.5, 2], true), h('span', null, 'Placed at a node; position within it unknown'), h('span', { class: 'lc' }, fmtInt(nFan))));
  for (let m = 1; m < 4; m++) {
    if (gTips[m]) key.append(h('span', { class: 'key-chip' }, glyph(METHOD_DASH[m], false), h('span', null, METHOD_LABEL[GRAFT_METHODS[m - 1]]), h('span', { class: 'lc' }, fmtInt(gTips[m]))));
  }
  const el = h('div', { class: 'fig' }, h('div', { class: 'fig-bar' }, legend, tools), support, key.childElementCount ? key : null, plate, status);
  const stopObserving = observeWidth(plate, () => resize());

  return {
    el,
    destroy() {
      stopObserving();
      cancelAnimationFrame(raf);
      closeTap();
      t.hide();
    },
  };
}

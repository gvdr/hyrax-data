// Tree-and-matrix figure on canvas: dated trees drawn to scale on the margins, the interaction matrix between
// them, cells coloured by the time layer of the link. Built for ~10,000 tips and ~120,000 links.

import { parseNewick } from './newick.js';
import { PERIODS, periodOf, ageColour, hexToRgb, layerColours, niceTicks, fmtAge, fmtTick, fmtAgeFull, ageWords } from './ics.js';
import { h, icon, clamp, fmtInt, tip, observeWidth } from './util.js';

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

/** Build the data model: axes with tip order, link positions, colours. */
export function buildModel(set, treeChoice) {
  const T = set.taxa;
  const nT = T.taxon.length;
  const trees = set.trees;
  const L = set.links;
  const nL = L.a.length;
  const parsed = new Map();
  let key2idx = null;
  const keyMap = () => key2idx || (key2idx = new Map(T.taxon.map((k, i) => [k, i])));
  // A tree that is not ultrametric stores the height from its root to its youngest tip as root age.
  // The taxa placed on its tips carry their ages, so the whole tree is shifted onto calendar age.
  // Taxa are matched to tips through their own tree/tip indices: taxon keys are not tip labels.
  // Alternative trees of the same taxa (several dating runs of one topology) carry no taxa of their own; their
  // tips are aged through the tip labels they share with a tree that does.
  let labelAge = null;
  function shiftToCalendar(P, t) {
    let sum = 0;
    let n = 0;
    for (let i = 0; i < T.tree.length; i++) {
      const j = T.tip[i];
      if (T.tree[i] === t && j >= 0 && T.age_ma[i] != null) {
        sum += T.age_ma[i] - P.age[j];
        n++;
      }
    }
    if (!n) {
      if (!labelAge) {
        labelAge = new Map();
        for (let i = 0; i < T.tree.length; i++) {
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
      if (!trees[t].ultrametric) shiftToCalendar(P, t);
      parsed.set(t, P);
    }
    return parsed.get(t);
  };

  const model = { set, nL, T, trees, parse, treeOnly: nL === 0 };
  const posOf = new Int32Array(nT).fill(-1);

  function bandOf(axis, pos) {
    for (const b of axis.bands) if (pos >= b.start && pos < b.start + b.n) return b;
    return null;
  }

  function finishAxis(axis) {
    axis.n = axis.taxonAt.length;
    axis.hasTree = axis.bands.length > 0;
    axis.fullMax = 0;
    axis.fullMin = Infinity;
    for (const b of axis.bands) {
      axis.fullMax = Math.max(axis.fullMax, b.parsed.rootAge);
      axis.fullMin = Math.min(axis.fullMin, b.parsed.minTipAge[b.parsed.root]);
    }
    axis.bandOf = (p) => bandOf(axis, p);
    return axis;
  }

  if (model.treeOnly) {
    const t = clamp(treeChoice || 0, 0, trees.length - 1);
    const p = parse(t);
    const km = keyMap();
    const taxonAt = new Int32Array(p.nTips).fill(-1);
    const labels = trees[t].tips;
    let placed = 0;
    for (let j = 0; j < p.nTips; j++) {
      const idx = km.get(labels[j]);
      if (idx !== undefined) {
        taxonAt[j] = idx;
        placed++;
      }
    }
    const axis = finishAxis({ bands: [{ tree: t, start: 0, n: p.nTips, parsed: p }], taxonAt, treeEnd: p.nTips, linkedTips: 0, offTree: 0 });
    axis.placed = placed;
    model.rows = axis;
    model.cols = null;
    model.layers = [];
    model.nLinks = 0;
    return model;
  }

  const treeSide = new Array(trees.length);
  for (let i = 0; i < nT; i++) if (T.tree[i] >= 0 && treeSide[T.tree[i]] === undefined) treeSide[T.tree[i]] = T.side[i];
  const isWeb = T.side.includes('web');
  const rowLinked = new Uint8Array(nT);
  const colLinked = new Uint8Array(nT);
  for (let k = 0; k < nL; k++) {
    rowLinked[L.a[k]] = 1;
    colLinked[L.b[k]] = 1;
  }
  if (isWeb) for (let i = 0; i < nT; i++) rowLinked[i] = colLinked[i] = rowLinked[i] | colLinked[i];

  function buildAxis(sideOk, linked) {
    const bands = [];
    let pos = 0;
    const startOf = new Map();
    for (let t = 0; t < trees.length; t++) {
      if (treeSide[t] === undefined || !sideOk(treeSide[t])) continue;
      const p = parse(t);
      bands.push({ tree: t, start: pos, n: p.nTips, parsed: p });
      startOf.set(t, pos);
      pos += p.nTips;
    }
    const treeEnd = pos;
    let off = 0;
    for (let i = 0; i < nT; i++) if (sideOk(T.side[i]) && (T.tree[i] < 0 || !startOf.has(T.tree[i])) && linked[i]) off++;
    const taxonAt = new Int32Array(treeEnd + off).fill(-1);
    let linkedTips = 0;
    for (let i = 0; i < nT; i++) {
      if (!sideOk(T.side[i])) continue;
      if (T.tree[i] >= 0 && startOf.has(T.tree[i])) {
        const b = bands.find((x) => x.tree === T.tree[i]);
        if (T.tip[i] >= 0 && T.tip[i] < b.n) {
          const p = b.start + T.tip[i];
          taxonAt[p] = i;
          posOf[i] = p;
          if (linked[i]) linkedTips++;
          continue;
        }
      }
      if (linked[i]) {
        taxonAt[pos] = i;
        posOf[i] = pos++;
      }
    }
    return finishAxis({ bands, taxonAt, treeEnd, linkedTips, offTree: off });
  }

  const rows = buildAxis(isWeb ? () => true : (sd) => sd === 'a', rowLinked);
  const cols = isWeb ? rows : buildAxis((sd) => sd === 'b', colLinked);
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
  if (i >= 0) return model.T.name[i] || model.T.taxon[i];
  const b = axis.bandOf(pos);
  if (b) return model.trees[b.tree].tips[pos - b.start] ?? '';
  return '';
}

export function buildFigure(model, opts = {}) {
  const { rows, cols } = model;
  const treeOnly = model.treeOnly;
  const t = tip();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const visible = new Array(model.layers.length).fill(true);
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
    const th = ct ? clamp(H * 0.19, 54, 130) : hasCols ? 20 : 0;
    const axisReserve = rt ? 34 : hasCols ? 22 : 0;
    const mx = pad + tw + (tw ? 6 : 0);
    const my = pad + th + (th ? 6 : 0);
    const mw = hasCols ? W - mx - gr - pad : 0;
    // Room under the matrix for column names only once they are readable.
    const gb = narrow || !hasCols || mw / view.cn < 10 ? 0 : clamp(H * 0.11, 60, 76);
    const mh = H - my - Math.max(gb, axisReserve) - pad;
    return { narrow, pad, tw, th, gr, gb, mx, my, mw, mh, tx: pad, ty: pad, aMaxR: aMaxOf(rows), aMaxC: aMaxOf(cols), aMinR: aMinOf(rows), aMinC: aMinOf(cols) };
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
    const stack = [P.root];
    const marks = [];
    ctx.beginPath();
    while (stack.length) {
      const n = stack.pop();
      if (start + hi[n] + 1 <= vs || start + lo[n] >= ve) continue;
      const un = uPx(u[n]);
      const an = aPx(age[n]);
      const par = parent[n];
      if (par >= 0) lineTo(ctx, o.vert, aPx(age[par]), un, an, un);
      if (n < P.nTips) {
        if (pitch >= 3 && age[n] > 0.5) marks.push(an, un, age[n]);
        continue;
      }
      const span = (hi[n] - lo[n] + 1) * pitch;
      if (span < 1.4) {
        lineTo(ctx, o.vert, an, un, aPx(minTipAge[n]), un);
        continue;
      }
      const a = childStart[n];
      const b = childEnd[n];
      lineTo(ctx, o.vert, an, uPx(u[childList[a]]), an, uPx(u[childList[b - 1]]));
      for (let j = a; j < b; j++) stack.push(childList[j]);
    }
    ctx.stroke();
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
    const { lr, lc, order, col32 } = model;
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
      const li = L.layer[k];
      if (!visible[li]) continue;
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
    const { mx, my, mw, mh, tx, ty, tw, th, aMaxR, aMaxC, aMinR, aMinC } = G;
    const sR = tw / (aMaxR - aMinR);
    const sC = th / (aMaxC - aMinC);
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
    status.textContent = `${rr}${cc}. ${labelled ? '' : 'Zoom in to read labels. '}Scroll to zoom, drag to pan, Shift and drag to zoom to a box.`;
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
          if (c + 1 > cLo && c < cHi && visible[L.layer[k]]) {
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

  function taxonLines(axis, pos, role) {
    const i = axis.taxonAt[pos];
    const T = model.T;
    const b = axis.bandOf(pos);
    const out = [];
    if (i >= 0) {
      out.push(h('div', { class: 'tn' }, role ? h('span', { class: 'role' }, role + ' ') : null, h('b', null, T.name[i] || T.taxon[i])));
      const bits = [];
      if (T.resolved[i] && T.resolved[i] !== T.name[i]) bits.push('as ' + T.resolved[i]);
      if (T.rank[i]) bits.push(T.rank[i]);
      if (T.status[i]) bits.push(T.status[i] + (T.age_ma[i] ? ' ' + fmtAge(T.age_ma[i]) : ''));
      if (bits.length) out.push(h('div', { class: 'tm' }, bits.join(' · ')));
      out.push(h('div', { class: 'tm' }, b ? `tree ${model.trees[b.tree].id}` : `placement: ${T.placement[i]}`));
    } else {
      out.push(h('div', { class: 'tn' }, role ? h('span', { class: 'role' }, role + ' ') : null, h('b', null, nameAt(model, axis, pos) || 'tip')));
      out.push(h('div', { class: 'tm' }, b ? `tree ${model.trees[b.tree].id}, tip without a taxon${model.treeOnly ? '' : ' in this set'}` : 'not in a tree'));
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
      if (L.site && L.site[k] >= 0 && dict.site) extra.push('site ' + dict.site[L.site[k]]);
      if (extra.length) out.push(h('div', { class: 'tm' }, extra.join(' · ')));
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
  function onLeave() {
    if (dragging) return;
    hover = null;
    t.hide();
    drawOverlay();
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
    if (!dragging) return onMove(e);
    const dx = e.clientX - dragging.x;
    const dy = e.clientY - dragging.y;
    if (!dragging.moved && Math.hypot(dx, dy) < 4) return;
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
    if (!d.moved && d.type === 'touch') {
      const res = hit(d.px, d.py);
      hover = res.row != null || res.col != null ? res : null;
      const c = tipContent(res);
      const r = plate.getBoundingClientRect();
      if (c) t.show(c, r.left + d.px, r.top + d.py);
      else t.hide();
      drawOverlay();
    }
  }

  function onDbl(e) {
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

  const el = h('div', { class: 'fig' }, h('div', { class: 'fig-bar' }, legend, tools), plate, status);
  const stopObserving = observeWidth(plate, () => resize());

  return {
    el,
    destroy() {
      stopObserving();
      cancelAnimationFrame(raf);
      t.hide();
    },
  };
}

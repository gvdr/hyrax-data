// The Metatree page: one dated tree of the clade chronograms of the store, with the evidence for how far to trust it.
// Static: everything comes from data/metatree/summary.json (and links to the files beside it). No query engine.

import { h, s, fmtInt, fmtBytes, fetchJSON } from './util.js?v=73a193c781';
import { assetFor } from './assets.js?v=73a193c781';

const DATA = 'data/metatree/';
const SECONDARY = 'secondary calibration';

const fmtMa = (v) => (v == null || !Number.isFinite(Number(v)) ? '–' : Number(v) >= 100 ? Math.round(Number(v)).toLocaleString('en-US') : (Math.round(Number(v) * 10) / 10).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 1 }));
const fmtRatio = (v) => (v == null || !Number.isFinite(Number(v)) ? '–' : (Math.round(Number(v) * 100) / 100).toFixed(2));
const pct = (v, d = 0) => (v == null ? '–' : (Number(v) * 100).toFixed(d) + '%');
const median = (a) => {
  const b = a.filter(Number.isFinite).sort((x, y) => x - y);
  if (!b.length) return null;
  const m = b.length >> 1;
  return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2;
};
const noBrackets = (t) => String(t || '').replace(/\s*\[[^\]]*\]\s*$/, '');

const FILE_NOTE = {
  'metatree_reference.tre.gz': 'the reference tree (Newick, compressed): every clade at its median-built crown',
  'metatree_reference.tre': 'the reference tree (Newick, uncompressed)',
  'tips.csv.gz': 'one row per tip: clade, rank, status, age, family and accepted GBIF id (compressed)',
  'clades.csv': 'the clades: source, citation, version, licence, tips, crown ages, samples',
  'join_nodes.csv': 'the joins above the clades, with their ages and the independent estimates',
  'validation.csv': 'every validation row behind the summaries below',
  'conflicts.csv': 'where the draws disagree with the backbone age order, and what was done',
  'draws.csv': 'which sample of each clade went into each draw',
  'draw_join_ages.csv': 'the join ages of every draw',
  'integrity_check.csv': 'ages read back from the written trees against the ages built',
  'superseded_tips.csv': 'tips of a host tree replaced by a nested clade',
  'provenance.json': 'build date, seed, backbone, and every input',
  'README.md': 'how the tree is built, in full',
  'summary.json': 'the summary this page reads',
  'variants/README.md': 'how the two variants were made',
  'variants/fallback_groups.csv': 'store taxa with no clade chronogram, by taxonomic group',
  'variants/fallback_tips.csv': 'the tips of the family-level fallback tree',
  'variants/metatree_fallback_taxon_tree.tre': 'the family-level fallback tree (a taxon tree, not a species tree)',
  'variants/tact/grafted_tips.csv': 'the tips added by TACT, with their anchor',
  'variants/tact/metatree_tact_reference.tre.gz': 'the reference tree with TACT grafts (compressed)',
  'variants/tact/metatree_tact_posterior_10_draws.tre.gz': '10 posterior draws with TACT grafts, one Newick per line (compressed)',
};

/** Minimal CSV reader (quoted fields, doubled quotes); the join table is a few kB. */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let f = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          f += '"';
          i++;
        } else q = false;
      } else f += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') {
      row.push(f);
      f = '';
    } else if (ch === '\n') {
      row.push(f);
      rows.push(row);
      row = [];
      f = '';
    } else if (ch !== '\r') f += ch;
  }
  if (f || row.length) {
    row.push(f);
    rows.push(row);
  }
  const head = rows.shift() || [];
  return rows.filter((r) => r.length === head.length).map((r) => Object.fromEntries(head.map((k, i) => [k, r[i]])));
}

function section(id, title, ...kids) {
  return h('section', { class: 'block', 'aria-labelledby': id }, h('h2', { id }, title), kids);
}

function plainTable(head, rows, opts = {}) {
  return h(
    'div',
    { class: 'tbl-scroll' },
    h(
      'table',
      { class: 'plain compact mt-table ' + (opts.cls || '') },
      h('thead', null, h('tr', null, head.map(([w, num]) => h('th', { scope: 'col', class: num ? 'n' : '' }, w)))),
      h('tbody', null, rows),
    ),
  );
}

const badge = (text, cls = 't2') => h('span', { class: 'flag ' + cls }, text);

// ---- clade overview tree --------------------------------------------------------------------------------------------

function parseNewick(text) {
  let i = 0;
  const node = () => {
    const n = { kids: [], name: '', len: 0 };
    if (text[i] === '(') {
      i++;
      do {
        if (text[i] === ',') i++;
        n.kids.push(node());
      } while (text[i] === ',');
      i++; // the closing parenthesis
    }
    let j = i;
    while (j < text.length && !',:();'.includes(text[j])) j++;
    n.name = text.slice(i, j);
    i = j;
    if (text[i] === ':') {
      j = ++i;
      while (j < text.length && !',();'.includes(text[j])) j++;
      n.len = parseFloat(text.slice(i, j)) || 0;
      i = j;
    }
    return n;
  };
  return node();
}

/** "Mammalia___Cetacea__6238_tips" to its readable label and tip count. */
function leafInfo(name) {
  const m = /^(.*?)_{2}(\d+)_tips$/.exec(name);
  if (!m) return { label: name.replace(/_+/g, ' ').trim(), tips: null };
  const label = m[1].replace(/_+$/, '').replace(/_{3,}/g, ' + ').replace(/_{2}/g, ', ').replace(/_/g, ' ').trim();
  return { label, tips: Number(m[2]) };
}

function overviewTree(S) {
  const root = parseNewick(S.overview_newick);
  const rootAge = Number(S.counts?.root_age_ma) || 1;
  const leaves = [];
  (function walk(n, depth) {
    n.depth = depth;
    n.kids.forEach((k) => walk(k, depth + k.len));
    if (!n.kids.length) leaves.push(n);
  })(root, 0);
  const ROW = 42;
  const left = 16;
  const right = 330;
  const W = 1000;
  const top = 26;
  const plotR = W - right;
  const H = top + leaves.length * ROW + 40;
  leaves.forEach((l, k) => (l.y = top + ROW * (k + 0.5)));
  (function place(n) {
    if (n.kids.length) {
      n.kids.forEach(place);
      n.y = (n.kids[0].y + n.kids[n.kids.length - 1].y) / 2;
    }
  })(root);
  // Square-root time axis: the deep joins stay on the page and the clade crowns stay apart.
  const xOf = (age) => left + (1 - Math.sqrt(Math.max(age, 0) / rootAge)) * (plotR - left);
  const joins = S.joins || [];
  const joinFor = (age) => {
    let best = null;
    for (const j of joins) if (Math.abs(j.ref_age_ma - age) <= Math.max(2, age * 0.02) && (!best || Math.abs(j.ref_age_ma - age) < Math.abs(best.ref_age_ma - age))) best = j;
    return best;
  };
  const els = [];
  const taken = []; // label boxes already placed, so that crowded joins do not print over each other
  const fits = (b) => !taken.some((t) => b.x < t.x + t.w && t.x < b.x + b.w && b.y < t.y + t.h && t.y < b.y + b.h);
  const ticks = [0, 50, 250, 500, 1000, 2000, 3000, 4000].filter((t) => t <= rootAge);
  for (const t of ticks) {
    els.push(s('line', { x1: xOf(t), x2: xOf(t), y1: top - 8, y2: H - 34, class: 'mt-grid' }));
    els.push(s('text', { x: xOf(t), y: H - 18, class: 'mt-tick', 'text-anchor': 'middle' }, fmtMa(t)));
  }
  els.push(s('text', { x: (left + plotR) / 2, y: H - 3, class: 'mt-axis', 'text-anchor': 'middle' }, 'Ma before present (square-root scale)'));
  (function draw(n) {
    const age = rootAge - n.depth;
    const x = xOf(age);
    for (const k of n.kids) {
      const kx = xOf(rootAge - k.depth);
      els.push(s('line', { x1: x, x2: kx, y1: k.y, y2: k.y, class: 'mt-br' }));
      draw(k);
    }
    if (n.kids.length) {
      els.push(s('line', { x1: x, x2: x, y1: n.kids[0].y, y2: n.kids[n.kids.length - 1].y, class: 'mt-br' }));
      const j = joinFor(age);
      const shown = j ? j.median : age;
      els.push(s('circle', { cx: x, cy: n.y, r: 4, class: 'mt-join' }, s('title', null, `${j ? `${j.label || 'unnamed node'}: ` : ''}reference age ${fmtMa(j ? j.ref_age_ma : age)} Ma${j ? `, draws median ${fmtMa(j.median)} Ma (95% ${fmtMa(j.q025)}–${fmtMa(j.q975)}). Secondary calibration.` : ''}`)));
      const txt = fmtMa(shown);
      const w = txt.length * 6.6 + 4;
      const spots = [
        [x + 8, n.y - 8, 'start', x + 8],
        [x + 8, n.y + 17, 'start', x + 8],
        [x - 8, n.y - 8, 'end', x - 8 - w],
        [x - 8, n.y + 17, 'end', x - 8 - w],
      ];
      for (const [tx, ty, anchor, bx] of spots) {
        const box = { x: bx, y: ty - 11, w, h: 14 };
        if (!fits(box)) continue;
        taken.push(box);
        els.push(s('text', { x: tx, y: ty, class: 'mt-age', 'text-anchor': anchor }, txt));
        break;
      }
    }
  })(root);
  for (const l of leaves) {
    const x = xOf(rootAge - l.depth);
    const { label, tips } = leafInfo(l.name);
    els.push(s('line', { x1: x, x2: plotR + 6, y1: l.y, y2: l.y, class: 'mt-lead' }));
    els.push(s('rect', { x: x - 4, y: l.y - 4, width: 8, height: 8, class: 'mt-leaf' }, s('title', null, `${label}: crown ${fmtMa(rootAge - l.depth)} Ma`)));
    els.push(s('text', { x: plotR + 12, y: l.y + 4, class: 'mt-lab' }, label.length > 40 ? label.slice(0, 39) + '…' : label, tips != null ? s('tspan', { class: 'mt-n' }, `  ${fmtInt(tips)}`) : null));
  }
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, width: '100%', role: 'img', class: 'mt-svg', 'aria-label': 'The 13 top-level clades hung from the backbone, joins labelled with the median of their 100 draws, on a time axis' }, els);
  return h('div', { class: 'tbl-scroll' }, h('div', { class: 'mt-svgwrap' }, svg));
}

// ---- sections -----------------------------------------------------------------------------------------------------------

function cladeTable(S) {
  const cl = S.clades || [];
  const byId = new Map(cl.map((c) => [c.id, c]));
  const top = cl.filter((c) => !c.nested_in).sort((a, b) => b.tips - a.tips);
  const ordered = [];
  for (const t of top) {
    ordered.push(t);
    cl.filter((c) => c.nested_in === t.id).sort((a, b) => b.tips - a.tips).forEach((c) => ordered.push(c));
  }
  for (const c of cl) if (!ordered.includes(c)) ordered.push(c); // a nested clade whose host is missing still shows
  const rows = ordered.map((c) => {
    const nested = !!c.nested_in;
    const host = nested ? byId.get(c.nested_in) : null;
    const single = Number(c.samples_available) === 1;
    return h(
      'tr',
      { class: nested ? 'nested' : '' },
      h('th', { scope: 'row' }, nested ? h('span', { class: 'mt-nest', 'aria-hidden': 'true' }, '↳ ') : null, c.label, nested ? h('span', { class: 'sub-inline' }, ` nested in ${host ? host.label : c.nested_in}`) : null),
      h('td', { class: 'n' }, fmtInt(c.tips)),
      h('td', { class: 'mt-share' }, h('span', { class: 'mt-bar', style: `width:${Math.max(0.6, Number(c.share) * 100).toFixed(2)}%`, 'aria-hidden': 'true' }), h('span', { class: 'mt-pct' }, pct(c.share, c.share < 0.01 ? 2 : 1))),
      h('td', { class: 'n' }, single ? [fmtMa(c.crown_median_ma), h('span', { class: 'sub-inline' }, ' one published tree')] : [fmtMa(c.crown_median_ma), h('span', { class: 'sub-inline' }, ` [${fmtMa(c.crown_q025_ma)}–${fmtMa(c.crown_q975_ma)}]`)]),
      h('td', { class: 'n' }, `${fmtInt(c.samples_used)} of ${fmtInt(c.samples_available)}`),
      h('td', null, h('span', null, c.source), c.version ? h('span', { class: 'sub-inline mt-block' }, c.version) : null, c.citation ? h('details', { class: 'mt-cite' }, h('summary', null, 'Cite'), h('span', null, c.citation)) : null),
      h('td', null, c.licence || '–'),
    );
  });
  return plainTable([['Clade'], ['Tips', 1], ['Share of tips'], ['Crown, Ma (median [95%])', 1], ['Samples used of available', 1], ['Source and version'], ['Licence']], rows, { cls: 'mt-clades' });
}

function joinTable(S) {
  const labels = new Map((S.clades || []).map((c) => [c.id, c.label]));
  const rows = (S.joins || []).map((j) => {
    const ids = String(j.leaves || '').split('|').filter(Boolean);
    const names = ids.map((i) => labels.get(i) || i);
    const dr = j.delrisco_usable === false ? '*' : '';
    const tt = j.ttol_usable === false ? '*' : '';
    return h(
      'tr',
      null,
      h('td', { class: 'n' }, String(j.node)),
      h('td', null, j.label || h('span', { class: 'muted' }, '(unnamed in Open Tree)')),
      h('td', null, h('details', { class: 'mt-cite' }, h('summary', null, `${ids.length} clade${ids.length === 1 ? '' : 's'}`), h('span', null, names.join(', ')))),
      h('td', { class: 'n' }, fmtMa(j.ref_age_ma)),
      h('td', { class: 'n' }, `${fmtMa(j.q025)}–${fmtMa(j.q975)}`),
      h('td', { class: 'n' }, j.delrisco_ma == null ? '–' : fmtMa(j.delrisco_ma) + dr),
      h('td', { class: 'n' }, j.ttol_ma == null ? '–' : fmtMa(j.ttol_ma) + tt),
      h('td', null, j.status || '–'),
      h('td', null, badge(SECONDARY)),
    );
  });
  return plainTable([['Node', 1], ['Taxon'], ['Joins'], ['Reference age, Ma', 1], ['Draws, 95%', 1], ['Del Risco', 1], ['TTOL', 1], ['Status'], ['Dating']], rows);
}

function validationBlock(S) {
  const V = S.validation || {};
  const out = [];
  const li = (...k) => h('li', null, ...k);
  const rng = (o) => (o && o.min != null ? `${fmtRatio(o.min)} to ${fmtRatio(o.max)}` : '–');

  // (a) crown ages equal their sources, and are read back from the written tree
  const maxRow = (V.integrity || []).find((r) => /^max \|parsed/.test(r.item || ''));
  const maxDev = maxRow ? Math.abs(Number(maxRow.value)) : null;
  const cs = V.crown_vs_source;
  out.push(
    li(
      h('b', null, 'Crown ages equal their sources. '),
      cs ? `All ${cs.clades} clade crowns of the reference tree equal the crown age of their source tree (largest deviation of the ratio from 1: ${cs.max_abs_ratio_dev === 0 ? '0' : Number(cs.max_abs_ratio_dev).toExponential(1)}). ` : null,
      maxDev != null ? `Read back from the written trees (the reference tree and three draws), they differ from the ages built by at most ${(Math.round(maxDev * 1e4) / 1e4).toLocaleString('en-US')} Ma, which is the rounding of the edge lengths.` : null,
    ),
  );
  // (b) crown ages against Del Risco and TTOL
  const cd = V.crown_vs_delrisco;
  const ct = V.crown_vs_ttol;
  out.push(
    li(
      h('b', null, 'Crown ages against independent dated trees. '),
      cd ? `Against Del Risco et al. 2024: median ratio metatree over reference ${fmtRatio(cd.median_ratio)} (range ${rng(cd)}) over the ${cd.clades} clades that match like for like. ` : null,
      ct ? `Against TTOL (Hedges et al. 2015): median ${fmtRatio(ct.median_ratio)} (range ${rng(ct)}) over ${ct.clades} clades. ` : null,
      'Clades that are not like for like with the reference clade (plankton, total-group whales, bacteria, trilobites, dinosaurs) are left out of these ranges.',
    ),
  );
  // (c) join ages against independent estimates
  const jt = (V.join_vs_ttol || []).map((r) => Number(r.ratio)).filter(Number.isFinite);
  const within = jt.filter((r) => Math.abs(r - 1) <= 0.25).length;
  out.push(
    li(
      h('b', null, 'Join ages against independent estimates. '),
      jt.length ? `Against TTOL at ${jt.length} nodes: median ratio ${fmtRatio(median(jt))} (range ${fmtRatio(Math.min(...jt))} to ${fmtRatio(Math.max(...jt))}); ${within} of ${jt.length} within 25%. ` : null,
      'Against the outgroup splits of the VertLife sets and one literature value:',
    ),
  );
  const ji = (V.join_vs_independent || []).map((r) =>
    h('tr', null, h('td', null, noBrackets(r.node)), h('td', { class: 'n' }, fmtMa(r.metatree_ma)), h('td', { class: 'n' }, fmtMa(r.independent_ma)), h('td', { class: 'n' }, fmtRatio(r.ratio)), h('td', null, r.estimate || '–', r.note ? h('span', { class: 'sub-inline mt-block' }, r.note) : null)),
  );
  const independent = ji.length ? plainTable([['Node'], ['Metatree, Ma', 1], ['Independent, Ma', 1], ['Ratio', 1], ['Estimate']], ji) : null;
  // (d) error model
  const em = (V.error_model || []).map((r) => h('tr', null, h('td', null, /Ma$/.test(r.node_age_ma) ? r.node_age_ma : r.node_age_ma + ' Ma'), h('td', { class: 'n' }, fmtInt(r.n)), h('td', { class: 'n' }, fmtRatio(r.median_ratio_delrisco_over_clade)), h('td', { class: 'n' }, `${fmtRatio(r.q025)}–${fmtRatio(r.q975)}`)));
  const emTable = em.length ? plainTable([['Clade node age'], ['Nodes', 1], ['Median Del Risco over clade chronogram', 1], ['Spread (95%)', 1]], em) : null;
  return { list: h('ul', { class: 'mt-val' }, out), independent, emTable };
}

function conflictTable(S) {
  const word = {
    join_age_raised_in_draws: 'Join age raised in some draws',
    nested_clade_crown_older_than_host_node: 'Nested clade older than its host node',
  };
  const rows = (S.conflicts || [])
    .slice()
    .sort((a, b) => Number(/no conflict/.test(a.type)) - Number(/no conflict/.test(b.type)) || Number(b.share_of_draws) - Number(a.share_of_draws))
    .map((c) => h('tr', null, h('td', null, word[c.type] || String(c.type).replace(/_/g, ' ')), h('td', null, noBrackets(c.item)), h('td', null, c.detail || '–'), h('td', null, c.resolution || '–'), h('td', { class: 'n' }, c.share_of_draws == null ? '–' : pct(c.share_of_draws))));
  return plainTable([['Kind'], ['Where'], ['What happened'], ['Resolution'], ['Share of draws', 1]], rows);
}

function fileRow(f, app) {
  const name = f.file || f.name;
  const asset = assetFor(app, DATA + name);
  const base = name.split('/').pop();
  const note = FILE_NOTE[name] || FILE_NOTE[base] || (/^metatree_posterior_part/.test(base) ? 'posterior draws, one Newick tree per line (compressed)' : '');
  return h('tr', null, h('td', null, h('a', { href: asset ? asset.url : DATA + name, download: asset ? null : '' }, name)), h('td', { class: 'n' }, fmtBytes(asset ? asset.size : f.bytes)), h('td', null, note, asset ? h('span', { class: 'sub-inline mt-block' }, `Hosted as a GitHub release asset${asset.sha256 ? ` (sha256 ${asset.sha256.slice(0, 12)}…)` : ''}`) : null), h('td', { class: 'mt-md5', title: 'md5 ' + (f.md5 || '') }, f.md5 ? f.md5.slice(0, 8) : ''));
}

export async function renderMetatree(root, app) {
  document.title = 'Metatree · HYRAX';
  root.replaceChildren(h('div', { class: 'page state' }, h('div', { class: 'loading', role: 'status' }, h('p', null, 'Loading the metatree summary'), h('div', { class: 'prog' }, h('i')))));
  let S;
  try {
    S = await fetchJSON(DATA + 'summary.json');
  } catch (e) {
    root.replaceChildren(h('div', { class: 'page state' }, h('h1', null, 'The metatree is not published yet'), h('p', null, `${DATA}summary.json could not be read (${e.message}).`), h('p', null, h('a', { href: '#/' }, 'Back to the overview'))));
    return;
  }
  // summary.json does not say whether a reference tree could date a join node; join_nodes.csv does.
  try {
    const rows = parseCsv(await (await fetch(DATA + 'join_nodes.csv')).text());
    const byNode = new Map(rows.map((r) => [String(r.bb_node), r]));
    for (const j of S.joins || []) {
      const r = byNode.get(String(j.node));
      if (r) {
        j.delrisco_usable = r.delrisco_usable === 'TRUE';
        j.ttol_usable = r.ttol_usable === 'TRUE';
      }
    }
  } catch {
    /* the starred marks are then left off */
  }
  const c = S.counts || {};
  const nested = (S.clades || []).filter((x) => x.nested_in).length;
  const files = S.files || [];
  const nameOf = (f) => f.file || f.name;
  const has = (n) => files.some((f) => nameOf(f) === n);
  const parts = files.filter((f) => /^metatree_posterior_part\d+of\d+\.tre\.gz$/.test(nameOf(f))).sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
  const partMb = parts.length ? Math.round(parts.reduce((a, f) => a + f.bytes, 0) / parts.length / 1e6) : null;
  const totalMb = parts.reduce((a, f) => a + f.bytes, 0) / 1e6;
  const drawsPerPart = parts.length && c.draws ? Math.round(c.draws / parts.length) : null;
  const fb = S.variants?.fallback || {};
  const tact = S.variants?.tact || {};
  const cladeLabel = new Map((S.clades || []).map((x) => [x.id, x.label]));

  const mainFiles = files.filter((f) => !nameOf(f).startsWith('variants/'));
  const order = (f) => {
    const n = nameOf(f);
    const i = ['metatree_reference.tre.gz', 'metatree_reference.tre'].indexOf(n);
    if (i >= 0) return i;
    if (/^metatree_posterior_part/.test(n)) return 10 + Number(/part(\d+)/.exec(n)[1]);
    const k = ['tips.csv.gz', 'clades.csv', 'join_nodes.csv', 'validation.csv', 'conflicts.csv', 'provenance.json', 'README.md', 'summary.json'].indexOf(n);
    return k >= 0 ? 30 + k : 100;
  };
  mainFiles.sort((a, b) => order(a) - order(b) || nameOf(a).localeCompare(nameOf(b)));

  const page = h(
    'article',
    { class: 'page metatree' },
    h('header', { class: 'page-head' }, h('h1', null, 'Metatree'), h('p', null, 'One dated tree of the clade chronograms behind the HYRAX sets, with every clade kept as its authors published it and the joins between clades dated from a second source.')),
    h(
      'div',
      { class: 'banner mt-banner' },
      h('div', null, h('p', null, h('b', null, 'Assembled from published trees; joins secondary-dated; for cross-clade questions, not for divergence-time claims.')), h('p', null, 'An input and an index: nothing here validates any ancient interaction.')),
    ),
    h(
      'p',
      { class: 'mt-facts' },
      `${fmtInt(c.tips)} tips · ${fmtInt(c.clades)} clades (${fmtInt(c.top_level_clades)} top-level${nested ? `, ${fmtInt(nested)} nested in them` : ''}) · ${fmtInt(c.draws)} posterior draws · root at ${fmtMa(c.root_age_ma)} Ma. `,
      S.backbone ? `Backbone: ${S.backbone.source || 'Open Tree of Life synthetic tree'}, synthesis ${S.backbone.synthesis}${S.backbone.ott ? ` (OTT ${S.backbone.ott})` : ''}${S.backbone.manual ? `; one manual placement: ${S.backbone.manual}` : ''}. ` : null,
      S.built ? `Built ${String(S.built).slice(0, 10)}${S.seed ? `, seed ${S.seed}` : ''}. ` : null,
      h('a', { href: DATA + 'README.md' }, 'How it is built'),
      '.',
    ),

    section('mt-clades', 'Clades', h('p', { class: 'prose' }, `Each clade is a published chronogram grafted whole at its crown and never re-resolved inside. Where the store has a clade whose taxa are tips of a larger tree, it replaces them and is listed under its host. Crown ages are the median and 95% of the samples used; a clade with one published tree has no spread.`), cladeTable(S)),

    S.overview_newick
      ? section('mt-tree', 'The backbone between the clades', h('p', { class: 'prose' }, `The ${fmtInt(c.top_level_clades)} top-level clades hang from the Open Tree backbone as single leaves; the square marks each clade's crown and the figure after its name is its tip count. Join nodes carry the median of their draws; where several joins crowd together the label is left off and every age is in the table below. This is the skeleton of the metatree, not its ${fmtInt(c.tips)} tips.`), overviewTree(S))
      : null,

    section(
      'mt-joins',
      'Joins between clades',
      h('p', { class: 'prose' }, h('b', null, 'Every join is a secondary calibration. '), 'The nodes above the clades are dated by matching their taxa to a dated reference tree (Del Risco et al. 2024; Hedges et al. 2015 TTOL where Del Risco cannot date the node), not by fossils or molecular dating of their own. Deep joins are the weakest part: any distance across major clades, plants to animals for example, inherits the secondary-dating error.'),
      joinTable(S),
      h('p', { class: 'sub' }, '* the reference tree could not date this node (a leaf had too few reference tips, or the matched clade held outside tips). Ages in Ma. “Draws” is the 95% range of the posterior draws; their spread comes from the error model below.'),
    ),

    (() => {
      const v = validationBlock(S);
      return section(
        'mt-val',
        'Validation',
        h('p', { class: 'prose' }, 'What was checked, and how far the ages can be trusted. The full table is ', h('a', { href: DATA + 'validation.csv' }, 'validation.csv'), '.'),
        v.list,
        v.independent,
        h('p', { class: 'prose' }, h('b', null, 'Error model of the secondary dates. '), 'Each draw gives every join age a random error taken from how far Del Risco ages differ from the clade chronograms at the family nodes inside them, at a similar age:'),
        v.emTable,
        h('p', { class: 'prose' }, h('b', null, 'Conflicts. '), 'Where a draw would put a join node younger than a clade below it, or a nested clade older than its host node, the rule applied is shown. Joins not listed keep their order in every draw.'),
        conflictTable(S),
      );
    })(),

    section(
      'mt-dl',
      'Downloads',
      h('p', { class: 'prose' }, parts.length ? `The posterior is ${parts.length} × ${partMb} MB (${Math.round(totalMb)} MB in all): ${drawsPerPart} draws per file, one Newick tree per line, ${fmtInt(c.draws)} draws in total.${parts.some((f) => assetFor(app, DATA + nameOf(f))) ? ' The parts are hosted as GitHub release assets, not files of this site.' : ''} The reference tree alone is a small file kept on this site.` : `${fmtInt(c.draws)} posterior draws, one Newick tree per line.`),
      plainTable([['File'], ['Size', 1], ['What it is'], ['md5']], mainFiles.map((f) => fileRow(f, app))),
    ),

    section(
      'mt-var',
      'Variants',
      h('p', { class: 'prose' }, 'The default is published clades only. Two variants are opt-in and are never mixed into the default files; ', has('variants/README.md') ? h('a', { href: DATA + 'variants/README.md' }, 'variants/README.md') : 'the variants README', ' says how each was made.'),
      h(
        'ul',
        { class: 'mt-how' },
        h(
          'li',
          null,
          h('b', null, 'TACT grafts. '),
          `The reference tree and ${fmtInt(tact.draws ?? 10)} draws with species added to sampled genera by taxonomy (TACT). `,
          tact.grafted_tips != null ? `${fmtInt(tact.grafted_tips)} tips are grafted` : 'Grafted tips',
          (tact.by_clade || []).length ? ` (${tact.by_clade.map((b) => `${cladeLabel.get(b.clade) || b.clade} ${fmtInt(b.N)}`).join(', ')})` : null,
          has('variants/tact/grafted_tips.csv') ? [' and listed in ', h('a', { href: DATA + 'variants/tact/grafted_tips.csv' }, 'variants/tact/grafted_tips.csv'), '.'] : '. The tree files are not published yet.',
          ' Grafted tips are placed by taxonomy, not by sequence.',
        ),
        h(
          'li',
          null,
          h('b', null, 'Taxon-tree fallback. '),
          fb.n_taxa != null ? `${fmtInt(fb.n_taxa)} rows of the metaweb name pass (a taxon in several sets counts once per set) fall into ${fmtInt(fb.n_groups)} higher groups; ${fmtInt(fb.n_no)} of those rows sit in a group with no clade chronogram. Many of them have no resolved class at all (unresolved, genus-only or unmatched names), so this is not a count of known taxa without a tree. ` : null,
          h('a', { href: DATA + 'variants/fallback_groups.csv' }, 'variants/fallback_groups.csv'),
          ' lists those groups. ',
          h('a', { href: DATA + 'variants/metatree_fallback_taxon_tree.tre' }, 'variants/metatree_fallback_taxon_tree.tre'),
          ` is a family-level tree${fb.n_tips != null ? ` of ${fmtInt(fb.n_tips)} Del Risco families${fb.n_fam_store != null ? ` (of ${fmtInt(fb.n_fam_store)} resolved families in the store)` : ''}` : ''}, not a species tree.`,
        ),
      ),
      files.some((f) => nameOf(f).startsWith('variants/')) ? plainTable([['File'], ['Size', 1], ['What it is'], ['md5']], files.filter((f) => nameOf(f).startsWith('variants/')).sort((a, b) => nameOf(a).localeCompare(nameOf(b))).map((f) => fileRow(f, app))) : null,
    ),

    section('mt-lic', 'Licences', h('p', { class: 'prose' }, 'Mixed per clade: see the Licence column of the clade table. The GTDB bacteria are CC BY-SA 4.0. Cite every source listed in ', h('a', { href: DATA + 'clades.csv' }, 'clades.csv'), ' for the clades you use; the table above carries the citation of each.')),
  );
  root.replaceChildren(page);
}

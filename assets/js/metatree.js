// The Metatree page: one dated tree of the clade chronograms of the store, with the evidence for how far to trust it.
// Static: everything comes from data/metatree/summary.json (and links to the files beside it). No query engine.

import { h, s, fmtInt, fmtBytes, fetchJSON } from './util.js?v=77b33fe24b';
import { assetFor } from './assets.js?v=77b33fe24b';
import { renderProse } from './prose.js?v=77b33fe24b';

const DATA = 'data/metatree/';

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
  'variants/fallback_groups.csv': 'dataset taxa with no clade chronogram, by taxonomic group',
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

/** A long table or list, folded under what it holds. */
const fold = (title, ...kids) => h('details', { class: 'mt-fold' }, h('summary', null, title), kids);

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
  const ROW = 32;
  const left = 16;
  const right = 236;
  const W = 640;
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
    els.push(s('text', { x: plotR + 12, y: l.y + 4, class: 'mt-lab' }, label.length > 29 ? label.slice(0, 28) + '…' : label, tips != null ? s('tspan', { class: 'mt-n' }, `  ${fmtInt(tips)}`) : null));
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
      h(
        'th',
        { scope: 'row' },
        nested ? h('span', { class: 'mt-nest', 'aria-hidden': 'true' }, '↳ ') : null,
        c.label,
        nested ? h('span', { class: 'sub-inline' }, ` in ${host ? host.label : c.nested_in}`) : null,
        h('details', { class: 'mt-cite' }, h('summary', null, 'Source and licence'), h('span', null, c.source), c.version ? h('span', null, c.version) : null, c.citation ? h('span', null, c.citation) : null, h('span', null, `Licence: ${c.licence || '–'}`)),
      ),
      h('td', { class: 'n' }, fmtInt(c.tips)),
      h('td', { class: 'n' }, fmtMa(c.crown_median_ma), single ? null : h('span', { class: 'sub-inline mt-block mt-size' }, `${fmtMa(c.crown_q025_ma)}–${fmtMa(c.crown_q975_ma)}`)),
      h('td', { class: 'n' }, single ? 'one tree' : `${fmtInt(c.samples_used)} of ${fmtInt(c.samples_available)}`),
    );
  });
  return plainTable([['Clade'], ['Tips', 1], ['Crown, Ma', 1], ['Samples used', 1]], rows, { cls: 'mt-clades' });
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
      h('th', { scope: 'row' }, j.label ? j.label.replace(/_/g, ' ') : 'Unnamed', h('details', { class: 'mt-cite' }, h('summary', null, `Joins ${ids.length} clade${ids.length === 1 ? '' : 's'}`), h('span', null, names.join(', ')), h('span', null, `Node ${j.node}. Age from: ${j.status || '–'}`))),
      h('td', { class: 'n' }, fmtMa(j.ref_age_ma)),
      h('td', { class: 'n' }, `${fmtMa(j.q025)}–${fmtMa(j.q975)}`),
      h('td', { class: 'n' }, j.delrisco_ma == null ? '–' : fmtMa(j.delrisco_ma) + dr),
      h('td', { class: 'n' }, j.ttol_ma == null ? '–' : fmtMa(j.ttol_ma) + tt),
    );
  });
  return plainTable([['Join'], ['Age, Ma', 1], ['In the draws (95%)', 1], ['Del Risco', 1], ['TTOL', 1]], rows, { cls: 'mt-joins' });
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
      h('b', null, 'Crown ages match sources. '),
      cs ? `All ${cs.clades} reference crowns match their source trees (max ratio deviation ${cs.max_abs_ratio_dev === 0 ? '0' : Number(cs.max_abs_ratio_dev).toExponential(1)}). ` : null,
      maxDev != null ? `Parsed back from written trees, ages agree within ${(Math.round(maxDev * 1e4) / 1e4).toLocaleString('en-US')} Ma (edge-length rounding).` : null,
    ),
  );
  // (b) crown ages against Del Risco and TTOL
  const cd = V.crown_vs_delrisco;
  const ct = V.crown_vs_ttol;
  out.push(
    li(
      h('b', null, 'Crown ages vs independent trees. '),
      cd ? `Del Risco et al. 2024: median ratio ${fmtRatio(cd.median_ratio)} (range ${rng(cd)}, ${cd.clades} comparable clades). ` : null,
      ct ? `TTOL (Hedges et al. 2015): median ${fmtRatio(ct.median_ratio)} (range ${rng(ct)}, ${ct.clades} clades). ` : null,
      'Non-comparable clades (plankton, total-group whales, bacteria, trilobites, dinosaurs) excluded.',
    ),
  );
  // (c) join ages against independent estimates
  const jt = (V.join_vs_ttol || []).map((r) => Number(r.ratio)).filter(Number.isFinite);
  const within = jt.filter((r) => Math.abs(r - 1) <= 0.25).length;
  out.push(
    li(
      h('b', null, 'Join ages vs independent estimates. '),
      jt.length ? `TTOL (${jt.length} nodes): median ratio ${fmtRatio(median(jt))} (range ${fmtRatio(Math.min(...jt))} to ${fmtRatio(Math.max(...jt))}; ${within} of ${jt.length} within 25%). ` : null,
      'Outgroup splits of VertLife and literature values are in the table below.',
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
  return h('tr', null, h('td', null, h('a', { href: asset ? asset.url : DATA + name, download: asset ? null : '' }, name)), h('td', { class: 'n mt-size' }, fmtBytes(asset ? asset.size : f.bytes)), h('td', null, note));
}

export async function renderMetatree(root, app, query) {
  document.title = 'Metatree · HYRAX';
  root.replaceChildren(h('div', { class: 'page state' }, h('div', { class: 'loading', role: 'status' }, h('p', null, 'Loading the metatree summary'), h('div', { class: 'prog' }, h('i')))));
  let S;
  try {
    S = await fetchJSON(DATA + 'summary.json');
  } catch (e) {
    root.replaceChildren(h('div', { class: 'page state' }, h('h1', null, 'The metatree is not published yet'), h('p', null, `${DATA}summary.json could not be read (${e.message}).`), h('p', null, h('a', { href: '#/' }, 'Back to home'))));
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

  const v = validationBlock(S);
  const inVariants = (f) => nameOf(f).startsWith('variants/');
  const FIRST = /^(metatree_reference\.tre\.gz|metatree_posterior_part\d+of\d+\.tre\.gz|tips\.csv\.gz|clades\.csv)$/;
  const fileTable = (fs) => plainTable([['File'], ['Size', 1], ['What it is']], fs.map((f) => fileRow(f, app)));
  const frozen = app?.index?.frozen_products?.metatree;
  const p = (...k) => h('p', null, ...k);

  return renderProse(
    root,
    [
      [
        'The tree',
        [
          [
            'about',
            'Metatree',
            frozen ? h('p', { class: 'frame' }, h('b', null, `Frozen as of ${frozen.as_of}. `), frozen.note) : null,
            p('One dated tree that joins the published clade trees behind HYRAX. Each clade tree is kept as published; the joins between them are dated from other studies.'),
            h(
              'ul',
              null,
              h('li', null, h('b', null, `${fmtInt(c.tips)} tips`), ` in ${fmtInt(c.clades)} clades: ${fmtInt(c.top_level_clades)} at the top level${nested ? ` and ${fmtInt(nested)} nested in them` : ''}.`),
              h('li', null, h('b', null, `${fmtInt(c.draws)} draws`), ' that vary the clade trees and the dates of the joins younger than 478 Ma.'),
              h('li', null, h('b', null, `Root at ${fmtMa(c.root_age_ma)} Ma`), ', the last common ancestor of bacteria and eukaryotes.'),
            ),
            h('p', { class: 'frame' }, h('b', null, 'For comparisons across clades, not for dating them. '), 'The deep joins rest on secondary dates. Like all HYRAX data, the tree is an input for analysis and does not establish ancient interactions.'),
          ],
          S.overview_newick ? ['backbone', 'How the clades connect', p(`The ${fmtInt(c.top_level_clades)} top-level clades on the Open Tree of Life. Squares are crowns, the numbers at the joins are median ages in Ma, and the numbers after the names are tips.`), overviewTree(S), S.backbone ? h('p', { class: 'sub' }, `Topology: ${S.backbone.source || 'Open Tree of Life synthetic tree'}, ${S.backbone.synthesis}${S.backbone.ott ? ` (taxonomy ${S.backbone.ott})` : ''}${S.backbone.manual ? `. Placed by hand: ${S.backbone.manual}` : ''}.`) : null] : null,
          ['clades', 'The clades', p('Every clade is one published tree, attached whole at its crown. A nested clade (\u21B3) replaces the tips it shares with its host. Crown ages are medians, with the 95% interval across samples.'), cladeTable(S)],
        ].filter(Boolean),
      ],
      [
        'How far to trust it',
        [
          ['joins', 'Dates of the joins', p('The joins are dated with the family tree of Del Risco et al. (2024), or with the TimeTree of Life (TTOL; Hedges et al. 2015) where that cannot be used. The older joins have the same age in every draw: neither study gives an interval, so their uncertainty is not known.'), joinTable(S), h('p', { class: 'sub' }, '* this tree could not date the join.')],
          ['checks', 'Checks against other trees', v.list, v.independent ? fold('Joins against outgroup splits and the literature', v.independent) : null, p('Every row is in ', h('a', { href: DATA + 'validation.csv' }, 'validation.csv'), '.')],
          [
            'draws',
            'What the draws vary',
            p('A draw takes one sample of each clade tree and shifts the joins younger than 478 Ma by an error. The error is the spread between Del Risco et al. and the clade trees at the families both have.'),
            v.emTable ? fold('Size of the error by age', v.emTable) : null,
            p('Where a shifted join would be younger than a clade under it, the join is made older, or a nested clade hangs from an older branch, so that every parent stays older than its children.'),
            (S.conflicts || []).length ? fold('Where that happened, and how often', conflictTable(S)) : null,
          ],
        ],
      ],
      [
        'Get it',
        [
          [
            'files',
            'Downloads',
            p(parts.length ? `The ${fmtInt(c.draws)} draws come in ${parts.length} files of ${drawsPerPart} trees (about ${partMb} MB each).` : `${fmtInt(c.draws)} draws, one Newick tree per line.`),
            fileTable(mainFiles.filter((f) => FIRST.test(nameOf(f)))),
            fold('All other files: joins, checks, draws and provenance', fileTable(mainFiles.filter((f) => !FIRST.test(nameOf(f))))),
            S.built ? h('p', { class: 'sub' }, `Built ${String(S.built).slice(0, 10)}${S.seed ? `, seed ${S.seed}` : ''}. `, h('a', { href: DATA + 'README.md' }, 'Build notes'), '.') : null,
          ],
          [
            'variants',
            'Variants',
            p('The files above hold published clades only. Two variants add taxa they lack (', has('variants/README.md') ? h('a', { href: DATA + 'variants/README.md' }, 'how they were made') : 'see the build notes', ').'),
      h(
        'ul',
        { class: 'mt-how' },
        h(
          'li',
          null,
          h('b', null, 'TACT grafts. '),
          `Reference tree and ${fmtInt(tact.draws ?? 10)} draws with `,
          tact.grafted_tips != null ? `${fmtInt(tact.grafted_tips)} species added taxonomically` : 'species added taxonomically',
          (tact.by_clade || []).length ? ` (${tact.by_clade.map((b) => `${cladeLabel.get(b.clade) || b.clade} ${fmtInt(b.N)}`).join(', ')})` : null,
          has('variants/tact/grafted_tips.csv') ? [' — see ', h('a', { href: DATA + 'variants/tact/grafted_tips.csv' }, 'grafted_tips.csv'), '.'] : '. Tree files not yet published.',
          ' Placements are taxonomic, not molecular.',
        ),
        h(
          'li',
          null,
          h('b', null, 'Taxon-tree fallback. '),
          fb.n_taxa != null ? `${fmtInt(fb.n_taxa)} dataset-taxon entries span ${fmtInt(fb.n_groups)} higher groups, ${fmtInt(fb.n_no)} without a clade chronogram (including unresolved and genus-only names). ` : null,
          h('a', { href: DATA + 'variants/fallback_groups.csv' }, 'fallback_groups.csv'),
          ' lists those groups; ',
          h('a', { href: DATA + 'variants/metatree_fallback_taxon_tree.tre' }, 'metatree_fallback_taxon_tree.tre'),
          ` provides a family-level tree${fb.n_tips != null ? ` (${fmtInt(fb.n_tips)} Del Risco families${fb.n_fam_store != null ? ` of ${fmtInt(fb.n_fam_store)} resolved HYRAX families` : ''})` : ''}.`,
        ),
      ),
            files.some(inVariants) ? fold('Files of the variants', fileTable(files.filter(inVariants).sort((a, b) => nameOf(a).localeCompare(nameOf(b))))) : null,
          ],
          ['cite', 'Licences and citation', p('Licences differ between clades (the bacteria, from GTDB, are CC BY-SA 4.0). Cite the source of every clade you use: it is under each clade above and in ', h('a', { href: DATA + 'clades.csv' }, 'clades.csv'), '. Then ', h('a', { href: '#/about?cite' }, 'cite HYRAX'), '.')],
        ],
      ],
    ],
    query,
  );
}

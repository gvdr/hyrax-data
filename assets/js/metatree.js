// The Metatree page: one dated tree of the clade chronograms of the store, with the evidence for how far to trust it.
// Static: everything comes from data/metatree/summary.json (and links to the files beside it). No query engine.

import { h, s, fmtInt, fmtBytes, fetchJSON, linkify } from './util.js?v=58d0f0df2d';
import { assetFor } from './assets.js?v=58d0f0df2d';
import { renderProse, DOI } from './prose.js?v=58d0f0df2d';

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
  'metatree_reference.tre.gz': 'reference tree (gzipped Newick; median crown per clade)',
  'metatree_reference.tre': 'reference tree (Newick)',
  'tips.csv.gz': 'tip table: clade, rank, status, age, family and GBIF ID (gzipped)',
  'clades.csv': 'clade sources, citations, versions, licences, tip counts and crown ages',
  'join_nodes.csv': 'backbone join ages and independent estimates',
  'validation.csv': 'full validation table',
  'conflicts.csv': 'age-order conflicts across draws and their resolutions',
  'draws.csv': 'source sample index per clade for each draw',
  'draw_join_ages.csv': 'join ages for each draw',
  'integrity_check.csv': 'written vs built node-age round-trip check',
  'superseded_tips.csv': 'host-tree tips replaced by nested clades',
  'provenance.json': 'build date, seed, backbone and input hashes',
  'README.md': 'full build notes',
  'summary.json': 'summary JSON for this page',
  'variants/README.md': 'variant build notes',
  'variants/fallback_groups.csv': 'taxa without a clade chronogram, by group',
  'variants/fallback_tips.csv': 'tips of the family-level fallback tree',
  'variants/metatree_fallback_taxon_tree.tre': 'family-level fallback taxon tree',
  'variants/tact/grafted_tips.csv': 'TACT-grafted tips and anchors',
  'variants/tact/metatree_tact_reference.tre.gz': 'reference tree with TACT grafts (gzipped)',
  'variants/tact/metatree_tact_posterior_10_draws.tre.gz': '10 posterior draws with TACT grafts (gzipped Newick)',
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
        h('details', { class: 'mt-cite' }, h('summary', null, 'Source and licence'), h('span', null, linkify(c.source)), c.citation ? h('span', null, linkify(c.citation)) : null, c.version ? h('span', null, linkify(c.version)) : null, h('span', null, `Licence: ${c.licence || '–'}`)),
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
  return plainTable([['Join'], ['Age, Ma', 1], ['95% interval', 1], ['Del Risco', 1], ['TTOL', 1]], rows, { cls: 'mt-joins' });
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
  const emTable = em.length ? plainTable([['Clade node age'], ['Nodes', 1], ['Median ratio (Del Risco / clade)', 1], ['95% range', 1]], em) : null;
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
  return plainTable([['Kind'], ['Where'], ['Detail'], ['Resolution'], ['Draws', 1]], rows);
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
  root.replaceChildren(h('div', { class: 'page state' }, h('div', { class: 'loading', role: 'status' }, h('p', null, 'Loading metatree summary\u2026'), h('div', { class: 'prog' }, h('i')))));
  let S;
  try {
    S = await fetchJSON(DATA + 'summary.json');
  } catch (e) {
    root.replaceChildren(h('div', { class: 'page state' }, h('h1', null, 'Metatree not published'), h('p', null, `${DATA}summary.json could not be read (${e.message}).`), h('p', null, h('a', { href: '#/' }, 'Back to home'))));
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
  const fileTable = (fs) => plainTable([['File'], ['Size', 1], ['Contents']], fs.map((f) => fileRow(f, app)));
  const frozen = app?.index?.frozen_products?.metatree;
  const p = (...k) => h('p', null, ...k);

  return renderProse(
    root,
    [
      [
        'Overview',
        [
          [
            'about',
            'Metatree',
            frozen ? h('p', { class: 'frame' }, h('b', null, `Frozen as of ${frozen.as_of}. `), frozen.note) : null,
            p('A single dated phylogeny joining HYRAX\u2019s published clade chronograms. Each clade tree is kept intact; deeper joins between clades use secondary calibrations.'),
            h(
              'ul',
              null,
              h('li', null, h('b', null, `${fmtInt(c.tips)} tips`), ` across ${fmtInt(c.clades)} clades (${fmtInt(c.top_level_clades)} top-level${nested ? `, ${fmtInt(nested)} nested` : ''}).`),
              h('li', null, h('b', null, `${fmtInt(c.draws)} draws`), ' varying clade samples and join ages younger than 478 Ma.'),
              h('li', null, h('b', null, `Root at ${fmtMa(c.root_age_ma)} Ma`), ' (last common ancestor of bacteria and eukaryotes).'),
            ),
            h('p', { class: 'frame' }, h('b', null, 'Built for cross-clade comparisons. '), 'Deep joins rest on secondary calibrations. Like all HYRAX data, this tree is an input for inference and does not validate ancient interactions.'),
          ],
          S.overview_newick ? ['backbone', 'Backbone', p(`The ${fmtInt(c.top_level_clades)} top-level clades on the Open Tree of Life backbone. Squares mark clade crowns; node labels show median ages (Ma); right-hand numbers give tip counts.`), overviewTree(S), S.backbone ? h('p', { class: 'sub' }, `Topology: ${S.backbone.source || 'Open Tree of Life synthetic tree'}, ${S.backbone.synthesis}${S.backbone.ott ? ` (taxonomy ${S.backbone.ott})` : ''}${S.backbone.manual ? `. Manual placements: ${S.backbone.manual}` : ''}.`) : null] : null,
          ['clades', 'Clades', p('Each clade is a published chronogram attached intact at its crown; nested clades (\u21B3) replace overlapping tips in their host tree. Crown ages show medians and 95% intervals across samples.'), cladeTable(S)],
        ].filter(Boolean),
      ],
      [
        'Dates and validation',
        [
          ['joins', 'Join ages', p('Deep joins are dated from ', DOI('10.1111/jse.13053', 'Del Risco et al. (2024)'), ', falling back to the TimeTree of Life (TTOL; ', DOI('10.1093/molbev/msv037', 'Hedges et al. 2015'), ') where unavailable. Older joins are fixed across draws because neither source provides age intervals.'), joinTable(S), h('p', { class: 'sub' }, '* source tree could not date this join.')],
          ['checks', 'Validation', v.list, v.independent ? fold('Independent join-age comparisons', v.independent) : null, p('Full validation table: ', h('a', { href: DATA + 'validation.csv' }, 'validation.csv'), '.')],
          [
            'draws',
            'Posterior draws',
            p('Each draw pairs one sample per clade tree and perturbs joins younger than 478 Ma using the empirical spread between Del Risco et al. (2024) and overlapping clade chronograms.'),
            v.emTable ? fold('Calibration error by age', v.emTable) : null,
            p('When a perturbed join would fall below a descendant clade, the join is shifted older (or the nested clade moved stemward) to preserve ancestor\u2013descendant order.'),
            (S.conflicts || []).length ? fold('Age-order conflicts across draws', conflictTable(S)) : null,
          ],
        ],
      ],
      [
        'Downloads',
        [
          [
            'files',
            'Files',
            p(parts.length ? `The ${fmtInt(c.draws)} draws are split across ${parts.length} files of ${drawsPerPart} trees (~${partMb} MB each).` : `${fmtInt(c.draws)} draws, one Newick tree per line.`),
            fileTable(mainFiles.filter((f) => FIRST.test(nameOf(f)))),
            fold('Additional files (joins, validation, draws, provenance)', fileTable(mainFiles.filter((f) => !FIRST.test(nameOf(f))))),
            S.built ? h('p', { class: 'sub' }, `Built ${String(S.built).slice(0, 10)}${S.seed ? `, seed ${S.seed}` : ''}. `, h('a', { href: DATA + 'README.md' }, 'Build notes'), '.') : null,
          ],
          [
            'variants',
            'Variants',
            p('The main files contain published clade chronograms only. Two supplementary variants extend coverage to unplaced taxa (', has('variants/README.md') ? h('a', { href: DATA + 'variants/README.md' }, 'build notes') : 'see build notes', ').'),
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
          has('variants/tact/grafted_tips.csv') ? [' (', h('a', { href: DATA + 'variants/tact/grafted_tips.csv' }, 'grafted_tips.csv'), ').'] : '. Tree files not yet published.',
          ' Taxonomic placements only.',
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
            files.some(inVariants) ? fold('Variant files', fileTable(files.filter(inVariants).sort((a, b) => nameOf(a).localeCompare(nameOf(b))))) : null,
          ],
          ['cite', 'Licences and citation', p('Licences vary by clade (GTDB bacteria are CC BY-SA 4.0). Cite each clade source used (listed above and in ', h('a', { href: DATA + 'clades.csv' }, 'clades.csv'), ') alongside ', h('a', { href: '#/about?cite' }, 'HYRAX'), '.')],
        ],
      ],
    ],
    query,
  );
}

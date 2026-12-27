import { joinReasons, h, icon, fewRefs, fmtInt, fmtAge, fmtBytes, fmtScore, isHttp, linkify, fetchJSON, observeWidth, yieldNow } from './util.js?v=fce204f3d3';
import { treeVariants, validationWords, variantLabel, VARIANT_INFO, SOURCE_LABEL, METHOD_SHORT, GRAFT_FAMILY_MAX, GRAFT_TESTED_MAX, FEASIBILITY_NOTE } from './place.js?v=fce204f3d3';
import { periodBar, rulerPos, parentPeriod, layerColours, ageWords, AXIS_MARKS, axisLabel, fmtAgeFull } from './ics.js?v=fce204f3d3';
import { buildModel, buildFigure } from './figure.js?v=fce204f3d3';
import { treeChip, coverText, linkCoverText, viewShare } from './treemark.js?v=fce204f3d3';
import { assetFor, downloadOf, hostedNote } from './assets.js?v=fce204f3d3';
import { typeWords, timeWords, segmented } from './facets.js?v=fce204f3d3';
import { filterToQuery } from './settable.js?v=fce204f3d3';
import { loaderCode, codeBlock } from './code.js?v=fce204f3d3';
import { reviewOf, statusMark, reviewerBlock, reviewUrl, errorUrl, openErrorsUrl, STATUS_WORD } from './review.js?v=fce204f3d3';
import { resetLinked } from './linked.js?v=fce204f3d3';

const setCache = new Map();

const EVIDENCE_NOTE = 'ordered from strongest to weakest evidence';
const METRICS = [
  ['row_tree_support', 'Tree support, rows', 'mean share of posterior trees that contain each clade'],
  ['col_tree_support', 'Tree support, columns', 'mean share of posterior trees that contain each clade'],
  ['row_tree_penalty', 'Tree penalty, rows', 'deduction applied to the phylogeny score'],
  ['col_tree_penalty', 'Tree penalty, columns', 'deduction applied to the phylogeny score'],
  ['row_surrogate_share', 'Stand-in tips, rows', 'share of stand-in tips'],
  ['col_surrogate_share', 'Stand-in tips, columns', 'share of stand-in tips'],
  ['polytomies_resolved', 'Polytomies resolved at random', 'count'],
  ['link_completeness', 'Link completeness', 'observed links divided by estimated total links'],
  ['n_sources', 'Sources behind the links', 'networks, references or source entries'],
  ['row_singleton_share', 'Singleton share, rows', 'taxa with exactly one link'],
  ['col_singleton_share', 'Singleton share, columns', 'taxa with exactly one link'],
  ['effort_degree_rho', 'Effort and degree correlation', 'Spearman rho'],
];

export function treeFlags(t) {
  const txt = [t.choice, t.clade, t.source].filter(Boolean).join(' | ');
  const ch = t.choice || '';
  const f = [];
  if (/UPGMA/i.test(txt)) f.push({ tier: 2, basis: true, label: 'UPGMA clock tree' });
  if (/rescal|single factor/i.test(ch)) f.push({ tier: 2, basis: true, label: 'Rescaled tree' });
  if (/tips are famil|family tree|family-level|collapsed to (one tip per )?famil|family-collapsed|to families/i.test(txt)) f.push({ tier: 2, basis: true, label: 'Family-level tips' });
  if (/extant terminals|extant-only/i.test(txt)) f.push({ tier: 2, basis: true, label: 'Extant-only tree' });
  if (/\bMCC\b|maximum clade credibility|consensus|median tree|median-age|published median/i.test(ch)) f.push({ tier: 2, label: 'Summary tree (MCC or consensus)' });
  if (!t.posterior) f.push({ tier: 2, label: 'No posterior' });
  return f;
}

function chips(flags) {
  return flags.map((f) => h('span', { class: 'flag t' + f.tier }, f.tier === 1 ? icon('warn') : null, f.label));
}

/** Counts in the store's scoring text come unformatted ("37634 links"). */
function formatCounts(text) {
  return text.replace(/\b(\d{4,})(?=\s+(?:links|taxa|row|rows|col|column|columns|unplaced|posterior|internal|tips|samples|refs|nodes))/g, (m) => Number(m).toLocaleString('en-US'));
}

function accessMark(s) {
  return h('span', { class: s.open ? 'acc open' : 'acc meta' }, h('span', { class: 'mk', 'aria-hidden': 'true' }), s.open ? 'Open' : 'Metadata-only');
}

function fact(label, value) {
  if (value == null || value === '') return null;
  return [h('dt', null, label), h('dd', null, value)];
}

function sidesText(s) {
  const a = s.sides?.a;
  const b = s.sides?.b;
  if (!a && !b) return null;
  if (s.kind === 'foodweb' || !b) return a;
  return h('span', null, h('span', { class: 'side' }, 'a'), ' ', a, h('br'), h('span', { class: 'side' }, 'b'), ' ', b);
}

function countsText(s) {
  const c = s.counts;
  const bs = c.by_side || {};
  const parts = [];
  if (bs.web != null) parts.push(`${fmtInt(bs.web)} nodes`);
  else {
    if (bs.a != null) parts.push(`${fmtInt(bs.a)} on side a`);
    if (bs.b != null) parts.push(`${fmtInt(bs.b)} on side b`);
  }
  return `${fmtInt(c.taxa)} taxa` + (parts.length ? ` (${parts.join(', ')})` : '');
}

function reasonText(s) {
  const word = s.redistribution === 'restricted' ? 'restricted' : 'unknown';
  const why =
    s.redistribution === 'restricted'
      ? 'The source restricts redistribution.'
      : 'The licence is not stated, or does not clearly allow redistribution.';
  return { word, why };
}

/** The weak ingredients a quality score can fall back on, in plain words. */
const KIND_PLAIN = {
  alternative_trees: { short: 'alternative trees', words: 'This tree lacks a posterior sample and clade support values, so support is estimated from agreement with other published trees of the same taxa. Because that check is coarser than posterior support, it appears as a hollow marker on an uncertainty range rather than a headline score.' },
  refs_proxy: { short: 'reference proxy', words: 'These links lack record counts, so completeness is estimated from how many references list each link. Because reference counts are a rough proxy for reporting frequency, the result appears as a hollow marker on an uncertainty range rather than a headline score.' },
};
const BASIS_TEXT = { licence: 'allowed by an open licence', licence_nc: 'allowed under a non-commercial licence (CC BY-NC)', facts_no_licence: 'as factual data: the source states no licence', restricted: 'restricted by the source' };
const SIDE_NAME = { a: 'Side a', b: 'Side b', web: 'All taxa' };
const SOURCE_ORDER = ['published', 'collapsed_genus', 'taxonomic_addition', 'pbdb_scaffold', 'clade_tree_graft', 'node_placed', 'unplaced'];

/** Share as a short percentage: "none" for zero, "<1%" below one percent. */
function share(v) {
  if (!v) return 'none';
  const p = v * 100;
  return p < 1 ? '<1%' : p >= 99.5 && p < 100 ? '>99%' : Math.round(p) + '%';
}

/** Per taxon, where its tip comes from, counted per side from the index (`tree_provenance`), then the validation of each grafted or scaffold tree. */
function provenanceBlock(s, set, dl) {
  const prov = s.tree_provenance;
  if (!prov) return null;
  const sides = Object.keys(prov);
  const rows = SOURCE_ORDER.filter((k) => k === 'published' || sides.some((sd) => prov[sd][k]));
  const totals = Object.fromEntries(sides.map((sd) => [sd, SOURCE_ORDER.reduce((n, k) => n + (prov[sd][k] || 0), 0)]));
  const head = h('tr', null, h('th', { scope: 'col' }, 'Where the tip comes from'), sides.map((sd) => h('th', { scope: 'col', class: 'n' }, SIDE_NAME[sd] || sd)));
  const body = rows.map((k) =>
    h('tr', null, h('th', { scope: 'row' }, SOURCE_LABEL[k]), sides.map((sd) => h('td', { class: 'n' }, fmtInt(prov[sd][k] || 0), totals[sd] ? h('span', { class: 'rng' }, ` (${pct(prov[sd][k] || 0, totals[sd])})`) : null))),
  );
  const out = h(
    'div',
    { class: 'prov' },
    h('p', { class: 'prose' }, 'Each taxon is mapped to a tip on a published dated tree, a collapsed genus tip, a taxonomically added tip, an internal node (drawn as a fan without implying position within the clade), or left unplaced. Grafted and taxon trees are provided as separate opt-in variants alongside the published tree.'),
    h('div', { class: 'tbl-scroll' }, h('table', { class: 'plain narrow' }, h('caption', { class: 'sr' }, 'Taxa by the source of their tip, per side'), h('thead', null, head), h('tbody', null, body))),
  );
  const derived = (set ? set.trees : []).filter((t) => t.role === 'grafted' || t.role === 'scaffold');
  for (const t of derived) {
    const v = validationWords(t.validation, t.role);
    const nTips = (t.grafted_tips || []).length;
    out.append(
      h(
        'div',
        { class: 'valid' },
        h('h3', null, t.id, h('span', { class: 'sub-inline' }, t.role === 'scaffold' ? ' · taxon tree, not a phylogeny' : ` · extends ${t.base || 'the published tree'}`)),
        h('p', { class: 'sub' }, `${fmtInt(nTips)} of ${fmtInt(t.n_tips)} tips were added outside a published dated tree.`),
        v.lines.length ? h('ul', { class: 'vlines' }, v.lines.map((l) => h('li', null, l))) : h('p', { class: 'sub' }, 'No hold-out validation is recorded for this tree.'),
      ),
    );
  }
  if (s.has_grafted && s.open) {
    out.append(
      h(
        'p',
        { class: 'sub' },
        'In the ',
        h('a', { href: dl.href, download: dl.asset ? null : '' }, 'download'),
        ': grafted.csv (every grafted tip with its method, anchor, source and seed), graft_validation.csv (the hold-out and sensitivity tests) and graft_review.csv (name matches to check by hand), and WHICH_TREE.md. ',
        h('a', { href: '#/about?trees' }, 'How trees are assembled'),
        '.',
      ),
    );
  }
  return out;
}


const NOT_ASSESSABLE_FOSSILS = 'Not assessable for this set: its trees keep only the fossils placed on them, so a placement cannot be tested against the posterior.';
const reasonsText = (m) => Object.entries(m || {}).map(([k, n]) => `${FEASIBILITY_NOTE[k] || k} (${fmtInt(n)})`).join('; ');

/** Header line of the node placements: the distribution of the feasibility over the set's assessable node-placed taxa (index entry). */
function nodePlacementText(s) {
  const f = s.placement_feasibility;
  if (!f) return null;
  const na = f.n_taxa - f.n_assessable;
  const reasons = Object.keys(f.not_assessable || {});
  if (!f.n_assessable) return reasons.length === 1 && reasons[0] === 'fossil_only_tree' ? `${NOT_ASSESSABLE_FOSSILS} (${fmtInt(f.n_taxa)} taxa are placed at a node.)` : `Not assessable for this set (${fmtInt(f.n_taxa)} taxa placed at a node): ${reasonsText(f.not_assessable)}.`;
  return `${fmtInt(f.n_taxa)} ${f.n_taxa === 1 ? 'taxon' : 'taxa'} placed at a node; of the ${fmtInt(f.n_assessable)} assessable, the rule holds in 95% or more of the draws for ${fmtInt(f.ge95)}, in 50% to under 95% for ${fmtInt(f.from50_to95)}, in under 50% for ${fmtInt(f.lt50)} (consistency with the posterior, not correctness)${na ? `; ${fmtInt(na)} not assessable (${reasonsText(f.not_assessable)})` : ''}`;
}

/** Header line of the overlaps: the sets that record the same interactions (same pair of taxa, type and time layer). */
function overlapsText(s, app) {
  const o = s.overlaps;
  if (!o || !s.counts.links) return null;
  if (!o.n_sets) return 'none: no other set records the same pair of taxa with the same interaction type and time layer';
  const link = (id) => (app.byId.has(id) ? h('a', { href: '#/set/' + id }, id) : id);
  return [
    o.top.map((x, i) => [i ? '; ' : null, link(x.id), ` (${fmtInt(x.shared_interactions)} shared ${x.shared_interactions === 1 ? 'interaction' : 'interactions'})`]),
    o.n_sets > o.top.length ? `; and ${fmtInt(o.n_sets - o.top.length)} more` : null,
  ];
}

/**
 * Node placements across the posterior draws. Every assessable node-placed taxon (stem, crown or mrca) has the share of the draws in
 * which its placement rule resolves, with the failures by reason. That is the consistency of the rule with the posterior; it says nothing
 * about whether the placement is correct. A taxon whose placement tree keeps only fossils placed on it, whose named group is not a clade
 * on the reference tree, or whose crown names one tip, is not assessable: the share would measure the group list, not the draws.
 */
function nodePlacementBlock(set) {
  const f = set.placement_feasibility;
  const n = f.taxa.length;
  const ks = f.taxa.map((_, k) => k);
  const assessable = ks.filter((k) => f.note[k] == null);
  const not = ks.filter((k) => f.note[k] != null);
  const share = (k) => f.resolved[k] / f.n_instances[k];
  const bands = [
    ['95% or more of the draws', (x) => x >= 0.95],
    ['50% to under 95%', (x) => x >= 0.5 && x < 0.95],
    ['under 50%', (x) => x < 0.5],
  ];
  const everyDraw = assessable.filter((k) => f.resolved[k] === f.n_instances[k]).length;
  const name = (k) => {
    const i = f.taxa[k];
    return set.taxa.name[i] || set.taxa.taxon[i];
  };
  const failWords = (k) =>
    f.note[k] != null
      ? `not assessable: ${FEASIBILITY_NOTE[f.note[k]] || f.note[k]}`
      : [[f.non_monophyletic[k], 'not monophyletic'], [f.ambiguous[k], 'ambiguous'], [f.missing_anchor[k], 'anchor missing']]
          .filter((x) => x[0] > 0)
          .map((x) => `${fmtInt(x[0])} ${x[1]}`)
          .join(', ') || '–';
  const row = (k) =>
    h('tr', null, h('td', null, name(k)), h('td', null, set.taxa.placement[f.taxa[k]]), h('td', { class: 'n' }, f.note[k] != null ? '–' : f.on_reference[k] ? `reference tree only: ${f.resolved[k] ? 'holds' : 'does not hold'}` : `${fmtInt(f.resolved[k])} of ${fmtInt(f.n_instances[k])} draws`), h('td', { class: 'n' }, f.note[k] != null ? '–' : `${Math.round(share(k) * 100)}%`), h('td', null, failWords(k)));
  const table = (list) =>
    h('div', { class: 'tbl-scroll' }, h('table', { class: 'plain compact' }, h('thead', null, h('tr', null, ['Taxon', 'Placement', 'Holds in', 'Share', 'Where it fails'].map((c, i) => h('th', { scope: 'col', class: i === 2 || i === 3 ? 'n' : '' }, c)))), h('tbody', null, list.map(row))));
  const intro = h('p', { class: 'prose' }, `${fmtInt(n)} ${n === 1 ? 'taxon is' : 'taxa are'} placed at a node (the stem, crown or most recent common ancestor of a named group) rather than on a tip of their own.`);
  const reasonCount = {};
  for (const k of not) reasonCount[f.note[k]] = (reasonCount[f.note[k]] || 0) + 1;
  const onlyFossils = Object.keys(reasonCount).length === 1 && reasonCount.fossil_only_tree;
  const notBlock = not.length
    ? h(
        'div',
        null,
        h('p', { class: 'prose' }, assessable.length ? `${fmtInt(not.length)} of them are not assessable: ${reasonsText(reasonCount)}. For these the share of draws would measure the list of members of the group, not the posterior, so none is shown and they are left out of the counts above.` : onlyFossils ? NOT_ASSESSABLE_FOSSILS : `Not assessable for this set: ${reasonsText(reasonCount)}. The share of draws would measure the list of members of the group, not the posterior, so none is shown.`),
      )
    : null;
  if (!assessable.length) {
    const all0 = h('details', { class: 'summary' }, h('summary', null, `All ${fmtInt(n)} node-placed taxa, with the reason`));
    let b0 = false;
    all0.addEventListener('toggle', () => {
      if (!all0.open || b0) return;
      b0 = true;
      all0.append(table(ks.slice(0, 5000)));
    });
    return h('div', { class: 'nodeplace' }, intro, notBlock, h('p', { class: 'prose' }, h('b', null, 'Consistency, not correctness. '), 'Where a share is shown it says how consistent the placement rule is with the posterior; it never says that a placement is right, and nothing here validates any ancient interaction.'), all0);
  }
  const worst = assessable.filter((k) => share(k) < 1).sort((a, b) => share(a) - share(b) || a - b);
  const all = h('details', { class: 'summary' }, h('summary', null, `All ${fmtInt(n)} node-placed taxa, least consistent first${not.length ? ', then the not assessable' : ''}`));
  let built = false;
  all.addEventListener('toggle', () => {
    if (!all.open || built) return;
    built = true;
    all.append(table([...assessable].sort((a, b) => share(a) - share(b) || a - b).concat(not).slice(0, 5000)));
  });
  const nDraws = [...new Set(assessable.map((k) => f.n_instances[k]))].sort((a, b) => a - b);
  const m = assessable.length;
  return h(
    'div',
    { class: 'nodeplace' },
    intro,
    h('p', { class: 'prose' }, `For each of the ${fmtInt(m)} assessable ones, the placement rule was run on ${nDraws.length === 1 ? `each of the ${fmtInt(nDraws[0])} draws` : `every posterior draw the set holds (${fmtInt(nDraws[0])} to ${fmtInt(nDraws[nDraws.length - 1])} per tree)`} and counted where it resolves to one node. It fails in a draw when a named group is not a clade there (not monophyletic), when an anchor is missing from the tree, or when it names no single node (ambiguous: a label on several tips, or the crown of a single tip).`),
    h('p', { class: 'prose' }, h('b', null, 'Consistency, not correctness. '), 'The share is how consistent the placement rule is with the posterior. It does not say that the placement is right: a rule that resolves in every draw can still be wrong, and nothing here validates any ancient interaction.'),
    notBlock,
    h('div', { class: 'tbl-scroll' }, h('table', { class: 'plain narrow' }, h('caption', { class: 'sr' }, 'Assessable node-placed taxa by the share of draws in which the placement resolves'), h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Placement resolves in'), h('th', { scope: 'col', class: 'n' }, 'Taxa'), h('th', { scope: 'col', class: 'n' }, 'Share of assessable taxa'))), h('tbody', null, bands.map(([label, test]) => {
      const c = assessable.filter((k) => test(share(k))).length;
      return h('tr', null, h('th', { scope: 'row' }, label), h('td', { class: 'n' }, fmtInt(c)), h('td', { class: 'n' }, `${((c / m) * 100).toFixed(c === m || c === 0 ? 0 : 1)}%`));
    })))),
    h('p', { class: 'sub' }, `${fmtInt(everyDraw)} of ${fmtInt(m)} resolve in every draw. Hover a taxon in the figure to see its own count. The same counts, with the reason for each taxon that is not assessable, are in placement_feasibility.csv of the download.`),
    worst.length ? h('div', null, h('h3', null, `Least consistent placements${worst.length > 10 ? ' (10 of ' + fmtInt(worst.length) + ')' : ''}`), table(worst.slice(0, 10))) : null,
    all,
  );
}

/** Toggle between the tree variants of a set, and the table that says what each is for. onPick(variant) redraws the figure. */
/** "Posterior (619 samples, 12 MB, GitHub release)" as a link, for a tree whose posterior is hosted outside the zip; null when it has no url. */
function posteriorLink(app, t) {
  const p = t.posterior;
  if (!p || typeof p.url !== 'string' || !isHttp(p.url) || !p.url.startsWith('https://')) return null;
  const asset = assetFor(app, p.url.split('?')[0].split('/').pop());
  const bytes = asset ? asset.size : p.bytes ?? p.size_bytes ?? p.size;
  const host = p.host === 'github_release' || !p.host ? 'GitHub release' : String(p.host).replace(/_/g, ' ');
  const bits = [p.n_samples != null ? `${fmtInt(p.n_samples)} samples` : null, bytes ? fmtBytes(bytes) : null, host].filter(Boolean);
  return h('a', { href: p.url, target: '_blank', rel: 'noopener', title: asset && asset.sha256 ? 'sha256 ' + asset.sha256 : '' }, `Posterior (${bits.join(', ')})`);
}

function treePicker(variants, set, onPick, current, app) {
  const buttons = new Map();
  const seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Tree shown in the figure' });
  // The graft share per side, with the limits of the same-mask simulation where it passes them.
  const overText = (v) => (v > GRAFT_TESTED_MAX ? ' (>60%, above the tested range)' : v > GRAFT_FAMILY_MAX ? ' (>10%, over the limit for family anchors)' : null);
  const sideText = (f, variant) => {
    if (variant === 'collapsed') return 'none (no imputation)';
    if (!f) return '–';
    const parts = Object.entries(f).map(([sd, v]) => [h('span', null, sd === 'web' ? share(v) : `${SIDE_NAME[sd] ? SIDE_NAME[sd].toLowerCase() : sd} ${share(v)}`), variant === 'grafted' && overText(v) ? h('b', { class: 'over' }, overText(v)) : null]);
    return parts.length ? parts.map((p, i) => [i ? h('br') : null, p]) : '–';
  };
  const ageOf = (v) => {
    if (v.variant !== 'grafted' && v.variant !== 'scaffold') return '–';
    for (const t of v.trees) {
      const w = validationWords(set.trees[t].validation, set.trees[t].role);
      if (w.age) return w.age;
    }
    return 'not tested';
  };
  // One link per tree of the variant that has a hosted posterior; the grafted and taxon trees have none of their own.
  const postCell = (v) => {
    const links = v.trees.map((t) => posteriorLink(app, set.trees[t])).filter(Boolean);
    return links.length ? links.map((l, i) => [i ? h('br') : null, l]) : '–';
  };
  const rows = [];
  for (const v of variants) {
    const b = h('button', { type: 'button', class: 'tbtn wide', 'aria-pressed': String(v.variant === current) }, variantLabel(v.variant, variants));
    b.addEventListener('click', () => onPick(v.variant));
    buttons.set(v.variant, b);
    seg.append(b);
    const link = h('button', { type: 'button', class: 'linkbtn' }, variantLabel(v.variant, variants));
    link.addEventListener('click', () => onPick(v.variant));
    const info = VARIANT_INFO[v.variant];
    rows.push(h('tr', null, h('th', { scope: 'row' }, link), h('td', null, info.what), h('td', null, sideText(v.fraction, v.variant)), h('td', { class: 'n' }, ageOf(v)), h('td', null, postCell(v)), h('td', null, info.suits)));
  }
  const table = h(
    'details',
    { class: 'chooser' },
    h('summary', null, 'Which tree should I use? ', h('span', { class: 'sub-inline' }, 'Use the published tree for headline analyses, and grafted or taxon trees for sensitivity checks and group-level work.')),
    h(
      'div',
      { class: 'tbl-scroll' },
      h(
        'table',
        { class: 'plain compact' },
        h('caption', { class: 'sr' }, 'Tree variants of this set and the analyses each suits'),
        h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Tree'), h('th', { scope: 'col' }, 'What it is'), h('th', { scope: 'col' }, 'Grafted tips'), h('th', { scope: 'col', class: 'n' }, 'Age error when tested'), h('th', { scope: 'col' }, 'Posterior'), h('th', { scope: 'col' }, 'Suits'))),
        h('tbody', null, rows),
      ),
    ),
    h('p', { class: 'sub' }, 'Use grafted trees for sensitivity analyses only. In our simulations interaction signal and network reconstruction stayed within tolerance up to 10% grafted tips when anchored at a family and 60% at a genus, but trait rates and Blomberg\u2019s K were distorted at every share. ', h('a', { href: '#/guide?tree-choice' }, 'Which tree to use'), '.'),
  );
  return { seg, table, setCurrent: (v) => buttons.forEach((b, k) => b.setAttribute('aria-pressed', String(k === v))) };
}

/** Mini ruler of the layers of one set. */
function layerRuler(layers) {
  if (!layers.length) return null;
  const rw = h('div', { class: 'mrw' });
  const labels = h('div', { class: 'mlabels', 'aria-hidden': 'true' });
  const ticks = h('div', { class: 'mticks', 'aria-hidden': 'true' });
  const axis = h('div', { class: 'axis', 'aria-hidden': 'true' });
  let bar = periodBar(900);
  rw.append(labels, ticks, bar, axis);
  for (const m of AXIS_MARKS) {
    const l = h('span', { text: axisLabel(m) });
    l.style.left = rulerPos(m) * 100 + '%';
    l.className = m === AXIS_MARKS[0] ? 'first' : m === 0 ? 'last' : m === 145 || m === 66 || m === 0.0117 ? 'opt' : '';
    axis.append(l);
  }
  const groups = new Map();
  for (const l of layers) {
    if (!groups.has(l.age_ma)) groups.set(l.age_ma, []);
    groups.get(l.age_ma).push(l.layer);
  }
  const items = [...groups.entries()].sort((a, b) => b[0] - a[0]);
  function layout() {
    const W = rw.clientWidth;
    if (!W) return;
    const nb = periodBar(W);
    bar.replaceWith(nb);
    bar = nb;
    ticks.replaceChildren();
    labels.replaceChildren();
    const rowsEnd = [-1e9, -1e9, -1e9];
    for (const [age, names] of items) {
      const x = rulerPos(age) * W;
      const t = h('i', { class: 'mt' });
      t.style.left = x + 'px';
      ticks.append(t);
      const text = names.length > 2 ? `${names[0]} and ${names.length - 1} more` : names.join(', ');
      const w = text.length * 6.4 + 8;
      const right = x + w > W - 4;
      const x0 = right ? x - w : x;
      let placed = -1;
      for (let r = 0; r < rowsEnd.length; r++) {
        if (x0 > rowsEnd[r] + 6) {
          placed = r;
          break;
        }
      }
      if (placed < 0) continue;
      rowsEnd[placed] = x0 + w;
      const lab = h('span', { class: 'ml' }, text);
      lab.style.left = x0 + 'px';
      lab.style.top = placed * 15 + 'px';
      lab.style.width = w + 'px';
      lab.style.textAlign = right ? 'right' : 'left';
      labels.append(lab);
    }
    const used = rowsEnd.filter((v) => v > -1e8).length;
    rw.style.setProperty('--lr', String(Math.max(1, used)));
  }
  const stopObserving = observeWidth(rw, layout);
  return { el: h('div', { class: 'mini' }, rw), destroy: stopObserving };
}

function layersTable(s, descriptions) {
  const layers = [...s.layers].sort((a, b) => b.age_ma - a.age_ma);
  if (descriptions && !layers.some((l) => descriptions.get(l.layer))) descriptions = null;
  // one layer with one age and no description: the sentence and the ruler above have said all of it
  if (layers.length === 1 && !descriptions && (layers[0].age_min_ma ?? layers[0].age_ma) === (layers[0].age_max_ma ?? layers[0].age_ma)) return '';
  const cols = layerColours(s.layers);
  const colOf = new Map(s.layers.map((l, i) => [l.layer, cols[i]]));
  const maxN = Math.max(1, ...layers.map((l) => l.n_links));
  const head = h('tr', null, h('th', { scope: 'col' }, 'Layer'), h('th', { scope: 'col' }, 'Period'), h('th', { scope: 'col', class: 'n' }, 'Age'), h('th', { scope: 'col', class: 'n' }, 'Links'), descriptions ? h('th', { scope: 'col' }, 'Description') : null);
  const body = layers.map((l) =>
    h(
      'tr',
      null,
      h('td', { class: 'ln' }, h('i', { class: 'sw', style: { background: colOf.get(l.layer) } }), l.layer),
      h('td', null, parentPeriod(l.age_ma).name, ageWords(l.age_ma) !== parentPeriod(l.age_ma).name ? h('span', { class: 'sub-inline' }, ` · ${ageWords(l.age_ma)}`) : null),
      h('td', { class: 'n', title: fmtAgeFull(l.age_ma) }, fmtAge(l.age_ma), l.age_min_ma != null && l.age_max_ma != null && (l.age_min_ma !== l.age_ma || l.age_max_ma !== l.age_ma) ? h('span', { class: 'rng', title: `${fmtAgeFull(l.age_min_ma)} to ${fmtAgeFull(l.age_max_ma)}` }, ` (${fmtAge(l.age_min_ma)} to ${fmtAge(l.age_max_ma)})`) : null),
      h('td', { class: 'n bars' }, h('span', { class: 'bar', style: { width: Math.max(l.n_links ? 2 : 0, (l.n_links / maxN) * 100) + 'px' } }), fmtInt(l.n_links)),
      descriptions ? h('td', { class: 'desc' }, descriptions.get(l.layer) || '') : null,
    ),
  );
  const taxaOnly = s.counts.links > 0 && layers.some((l) => l.n_links === 0);
  return h(
    'div',
    { class: 'tbl-scroll' },
    h('table', { class: descriptions ? 'plain' : 'plain narrow' }, h('caption', { class: 'sr' }, 'Time layers of this set'), h('thead', null, head), h('tbody', null, body)),
    taxaOnly ? h('p', { class: 'sub' }, 'Layers with zero links record fossil taxa without dated interactions; the oldest link age reflects the earliest layer that contains links.') : null,
  );
}

const EVIDENCE_LABEL = { adna: 'aDNA', gut_contents: 'Gut contents', pollen_load: 'Pollen load', expert_metaweb: 'Expert metaweb', inferred_model: 'Inferred model' };

function pct(v, total) {
  const p = (v / total) * 100;
  if (p >= 10) return Math.round(p) + '%';
  if (p >= 0.1) return p.toFixed(1) + '%';
  return '<0.1%';
}

function evidenceBlock(s) {
  const order = s.__evidenceOrder;
  const ev = s.evidence || {};
  const keys = Object.keys(ev).sort((a, b) => order.indexOf(a) - order.indexOf(b));
  const total = keys.reduce((n, k) => n + ev[k], 0);
  if (!keys.length) return h('p', { class: 'muted' }, 'This dataset contains no interaction links.');
  const label = (k) => EVIDENCE_LABEL[k] || k.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
  if (keys.length === 1) return h('p', { class: 'prose' }, `All ${fmtInt(total)} links have the same evidence type: `, h('b', null, label(keys[0])), '.');
  const max = Math.max(...keys.map((k) => ev[k]));
  return h(
    'div',
    { class: 'evidence' },
    h('p', { class: 'sub' }, `${fmtInt(total)} links by evidence type, ${EVIDENCE_NOTE}.`),
    h(
      'ul',
      null,
      keys.map((k) =>
        h(
          'li',
          null,
          h('span', { class: 'el' }, label(k)),
          h('span', { class: 'eb' }, h('i', { style: { width: Math.max(2, (ev[k] / max) * 100) + '%' } })),
          h('span', { class: 'en' }, fmtInt(ev[k])),
          h('span', { class: 'ep' }, pct(ev[k], total)),
        ),
      ),
    ),
  );
}

function qualityBlock(s, qtext) {
  const isRef = s.kind === 'tree_resource';
  const q = s.quality;
  if (!q) return h('p', { class: 'muted' }, 'Quality scores have not yet been computed for this dataset.');
  const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
  // A withheld score says why, gives the range it could take, and shows a weak estimate where one exists.
  const withheldNote = (lo, hi, weak, kind) => {
    const bits = [`Withheld: ${joinReasons(q.withheld_reason) ? joinReasons(q.withheld_reason).replace(/[.]$/, '') : 'an ingredient the score needs is missing for this set'}.`];
    if (isNum(lo) && isNum(hi) && hi > lo) bits.push(`It could lie between ${fmtScore(lo)} and ${fmtScore(hi)}.`);
    if (isNum(weak)) bits.push(`A weak estimate, from ${KIND_PLAIN[kind] ? KIND_PLAIN[kind].short : kind || 'a weaker ingredient'}, is ${fmtScore(weak)}.`);
    return bits.join(' ');
  };
  const meter = (label, v, hint, w) =>
    h(
      'div',
      { class: 'meter' },
      h('div', { class: 'mh' }, h('span', null, label), h('b', null, fmtScore(v))),
      h('div', { class: 'mb', role: 'img', 'aria-label': `${label} ${fmtScore(v)} of 1` }, v == null ? null : h('i', { style: { width: v * 100 + '%' } })),
      h('p', { class: 'sub' }, v == null ? (w === 'ref' ? 'Not applicable: standalone reference trees have no interaction links.' : withheldNote(...w)) : hint),
    );
  const known = new Set([...METRICS.map((m) => m[0]), 'phylo_score', 'sampling_score', 'basis', 'withheld_reason', 'phylo_support_kind', 'completeness_kind', 'weak_basis']);
  const caveats = Object.entries(q).filter(([k, v]) => !known.has(k) && typeof v === 'string' && v.trim()).map(([, v]) => v);
  const rows = METRICS.filter(([k]) => typeof q[k] === 'number').map(([k, label, note]) => h('tr', null, h('th', { scope: 'row' }, label), h('td', { class: 'n' }, k === 'n_sources' || k === 'polytomies_resolved' ? fmtInt(q[k]) : fmtScore(q[k])), h('td', { class: 'note' }, note)));
  return h(
    'div',
    { class: 'quality' },
    h('div', { class: 'meters' }, meter('Phylogeny robustness', q.phylo_score, 'Tree support and how few tips are stand-ins.', [q.phylo_lo, q.phylo_hi, q.phylo_score_weak, q.phylo_support_kind]), meter('Sampling completeness', q.sampling_score, 'Link completeness, singleton share and effort.', isRef ? 'ref' : [q.sampling_lo, q.sampling_hi, q.sampling_score_weak, q.completeness_kind])),
    ...[q.phylo_support_kind, q.completeness_kind].filter((k) => KIND_PLAIN[k]).map((k) => h('p', { class: 'basis' }, h('b', null, 'Weak estimate: ' + KIND_PLAIN[k].short + '. '), KIND_PLAIN[k].words)),
    typeof q.weak_basis === 'string' && q.weak_basis.trim() ? h('p', { class: 'basis' }, h('b', null, 'Basis for weak estimates: '), formatCounts(q.weak_basis)) : null,
    typeof q.basis === 'string' && q.basis.trim() ? h('p', { class: 'basis' }, h('b', null, 'Scoring basis: '), formatCounts(q.basis)) : null,
    caveats.map((c) => (/read it with care|few reference|only \d+ listed reference/i.test(c) ? h('p', { class: 'caveat' }, icon('warn'), h('span', null, h('b', null, 'Caveat: '), formatCounts(c))) : h('p', { class: 'basis' }, h('b', null, 'Notes: '), formatCounts(c)))),
    rows.length ? h('div', { class: 'tbl-scroll' }, h('table', { class: 'plain compact' }, h('caption', { class: 'sr' }, 'Components of the quality scores'), h('tbody', null, rows))) : null,
    qtext && !(typeof q.basis === 'string' && q.basis.trim()) && (qtext.support_basis || qtext.completeness_basis || (qtext.notes && !caveats.includes(qtext.notes)))
      ? h(
          'dl',
          { class: 'qtext facts' },
          fact('Support basis', qtext.support_basis),
          fact('Completeness basis', qtext.completeness_basis),
          caveats.includes(qtext.notes) ? null : fact('Notes', qtext.notes),
        )
      : null,
    h('p', { class: 'sub' }, 'Screening summaries rather than validated quality benchmarks. ', h('a', { href: '#/about?quality' }, 'How quality is scored'), '.'),
  );
}

function treeCards(set, s, app) {
  // A tree that is not ultrametric is placed in calendar time by the ages of the taxa on its tips, or on tips of the
  // same name in another tree of the set (alternative dating runs of one topology); with none, only its shape is known.
  const anchored = new Set();
  const aged = new Set();
  set.taxa.tree.forEach((t, i) => {
    if (t >= 0 && set.taxa.tip[i] >= 0 && set.taxa.age_ma[i] != null) {
      anchored.add(t);
      aged.add(set.trees[t].tips[set.taxa.tip[i]]);
    }
  });
  set.trees.forEach((t, ti) => {
    if (!anchored.has(ti) && t.tips.some((l) => aged.has(l))) anchored.add(ti);
  });
  return h(
    'div',
    { class: 'trees' },
    set.trees.map((t, ti) => {
      const standIn = (Array.isArray(s.stand_in) ? s.stand_in : []).find((e) => e.tree_id === t.id);
      // The "Stand-in" chip comes from the store only; the text-derived notes stay plain and are dropped where the store already says why.
      const roleFlag = t.role === 'grafted' ? [{ tier: 2, label: 'Grafted tree: sensitivity only' }] : t.role === 'scaffold' ? [{ tier: 2, label: 'Taxon tree, not a phylogeny' }] : [];
      const flags = [...(standIn ? [{ tier: 1, label: 'Stand-in tree' }] : []), ...roleFlag, ...treeFlags(t).filter((f) => !(standIn && f.basis))];
      const p = t.posterior;
      return h(
        'article',
        { class: 'tree-card' },
        h('header', null, h('h3', null, t.id), h('p', { class: 'clade' }, t.clade), flags.length ? h('p', { class: 'flags' }, chips(flags)) : null),
        h(
          'dl',
          { class: 'facts tight' },
          fact('Tips', fmtInt(t.n_tips)),
          t.base ? fact('Extends', t.base) : null,
          (t.grafted_tips || []).length ? fact('Grafted tips', `${fmtInt(t.grafted_tips.length)} of ${fmtInt(t.n_tips)}, by ${[...new Set(t.grafted_method)].map((m) => METHOD_SHORT[m] || m).join(', ')}`) : null,
          fact(t.ultrametric ? 'Root age' : 'Root to youngest tip', t.root_age_ma != null ? t.ultrametric ? fmtAge(t.root_age_ma) : fmtAge(t.root_age_ma).replace(' Ma', ' Myr') : null),
          fact('Branch lengths', t.ultrametric ? 'ultrametric' : 'not ultrametric (tips have different ages)'),
          !t.ultrametric && !anchored.has(ti)
            ? fact('Calendar time', `Unanchored in absolute time: no tip carries a calendar age, so branch lengths measure Myr back from the youngest tip rather than Ma.${s.counts.links && !set.taxa.tree.includes(ti) ? ' Omitted from the figure because no taxon in this set maps to it.' : ''}`)
            : null,
          standIn ? fact('Stand-in', standIn.reason) : null,
          fact('Choice', t.choice),
          fact('Source', t.source),
          fact('Posterior', p ? (posteriorLink(app, t) ? [posteriorLink(app, t), `. ${p.source}`] : `${fmtInt(p.n_samples)} samples. ${p.source}${p.in_download ? ' Included in the download.' : ' Omitted from the zip (file too large).'}`) : 'No posterior sample available.'),
        ),
      );
    }),
  );
}

/** The extra views of a set (index `views`): the same links with other tips. Each is a set file and a download of its own. */
const VIEWS = {
  family: {
    label: 'Families',
    folder: '_family',
    text: (s, v) => [
      `The links pooled by family: ${fmtInt(v.links)} pairs of families, placed on a dated family tree`,
      v.nematode_tree ? ' and, for nematodes, a tree of their own' : '',
      `. ${Math.round(100 * viewShare(s, 'family'))}% of the dataset\u2019s links join two families on a tree, against ${Math.round((100 * s.links_on_trees.both) / s.counts.links)}% of species pairs. It suits questions about deep history and says nothing about species within a family. `,
      h('a', { href: '#/guide?families' }, 'When to use it'),
      '.',
    ],
  },
  opentree: {
    label: 'Open Tree',
    folder: '_opentree',
    text: (s, v) => [
      `The same links, with ${v.sides.map((x) => (x === 'web' ? 'all taxa' : `side ${x}`)).join(' and ')} on the dated Open Tree of Life, which holds more of these species than the dataset\u2019s own trees. `,
      `${Math.round(100 * viewShare(s, 'opentree'))}% of the links join two species on a tree, against ${Math.round((100 * s.links_on_trees.both) / s.counts.links)}%. Only species close to a published date are used; other ages are interpolated, so trust the branching more than the branch lengths.`,
    ],
  },
};

function figureCaption(model) {
  const T = model.T;
  const n = T.taxon.length;
  const axes = model.cols && model.cols !== model.rows ? [model.rows, model.cols] : [model.rows];
  let tipTaxa = 0;
  let atNode = 0;
  let genTaxa = 0;
  let genTips = 0;
  for (const ax of axes) {
    atNode += ax.nFan;
    tipTaxa += ax.tipTaxa;
    genTaxa += ax.collapsedTaxa;
    genTips += ax.collapsedTips;
  }
  const rest = n - tipTaxa - genTaxa - atNode;
  const v = model.view ? model.view.variant : 'published';
  const over = model.view && model.view.fraction && Object.values(model.view.fraction).some((x) => x > GRAFT_TESTED_MAX);
  const lead = v === 'grafted' ? ` Showing the grafted variant (sensitivity analyses only): dashed, lighter branches indicate taxonomically added tips${over ? ', more than 60% on at least one side (above the simulated range)' : ''}.` : v === 'scaffold' ? ' Showing the classification-based taxon tree: node ages are first-appearance bounds and dashed branches represent the taxonomic scaffold.' : v === 'collapsed' ? ' Showing the genus-collapsed view of the published tree (one tip per monophyletic genus, without imputation).' : '';
  const cover = ` ${fmtInt(tipTaxa)} of ${fmtInt(n)} taxa are tips of a drawn tree${genTips ? `; ${fmtInt(genTips)} genera are tips of the published tree cut at genus, and hold ${fmtInt(genTaxa)} taxa` : ''}${atNode ? `; ${fmtInt(atNode)} are placed at a node and drawn as a fan of short dashed branches with a hollow end, with no position inside the clade implied` : ''}${rest > 0 ? `; ${fmtInt(rest)} ${rest === 1 ? 'has' : 'have'} no place in these trees${model.unresolved ? ` (${fmtInt(model.unresolved)} name${model.unresolved === 1 ? 's' : ''} a node the tree does not contain)` : ''}` : ''}.`;
  const tail = ' Cells are coloured by the time layer of the link.' + lead + cover;
  if (model.isWeb) {
    return (model.rows.hasTree ? 'One tree on both axes, drawn to scale in Ma; tips in tree order.' : 'This set has no tree for its taxa, so rows and columns are listed without one.') + ' Rows are consumers, columns are what they eat.' + tail;
  }
  const side = (axis, which, where) => (axis.hasTree ? `the tree of side ${which} on the ${where}` : `no tree for side ${which} (its taxa have no tip), so its ${where} are listed without one`);
  return `${side(model.rows, 'a', 'rows').replace(/^./, (c) => c.toUpperCase())}; ${side(model.cols, 'b', 'columns')}. Trees are drawn to scale in Ma with tips in tree order.${tail}`;
}

function figureSummary(model, s) {
  if (!model) return null;
  const rows = [];
  const bandRows = (axis, label) => {
    for (const b of axis.bands) {
      const t = model.trees[b.tree];
      let withTaxa = 0;
      for (let p = b.start; p < b.start + b.n; p++) if (axis.taxonAt[p] >= 0) withTaxa++;
      rows.push(h('tr', null, h('th', { scope: 'row' }, label), h('td', null, t.id), h('td', { class: 'n' }, fmtInt(b.n - b.nFan)), h('td', { class: 'n' }, fmtInt(withTaxa - b.nFan)), h('td', { class: 'n' }, fmtInt(b.nFan)), h('td', { class: 'n' }, fmtAge(b.parsed.rootAge)), h('td', { class: 'n' }, fmtAge(Math.max(0, b.parsed.minTipAge[b.parsed.root])))));
    }
    if (axis.offTree) rows.push(h('tr', null, h('th', { scope: 'row' }, label), h('td', null, 'no tip in a tree'), h('td', { class: 'n' }, fmtInt(axis.offTree)), h('td', { class: 'n' }, fmtInt(axis.offTree)), h('td', { class: 'n' }, '0'), h('td', { class: 'n' }, '–'), h('td', { class: 'n' }, '–')));
  };
  if (model.treeOnly) {
    bandRows(model.rows, 'Tips');
  } else if (model.isWeb) {
    bandRows(model.rows, 'Rows and columns');
  } else {
    bandRows(model.rows, 'Rows (side a)');
    bandRows(model.cols, 'Columns (side b)');
  }
  return h(
    'details',
    { class: 'summary' },
    h('summary', null, 'Text summary of the figure'),
    h('p', null, model.treeOnly ? `A dated tree drawn to scale in Myr. ${fmtInt(model.rows.n)} tips.` : `${fmtInt(model.nLinks)} links drawn between ${fmtInt(model.rows.n)} ${model.isWeb ? 'consumers' : 'rows'} and ${fmtInt(model.cols.n)} ${model.isWeb ? 'resources' : 'columns'}, coloured by time layer. Rows and columns follow tree order, then taxa without a tip.`),
    h('div', { class: 'tbl-scroll' }, h('table', { class: 'plain compact' }, h('thead', null, h('tr', null, h('th', null, 'Axis'), h('th', null, 'Tree'), h('th', { class: 'n' }, 'Tips'), h('th', { class: 'n' }, 'With a taxon'), h('th', { class: 'n' }, 'Placed at a node'), h('th', { class: 'n' }, 'Root age'), h('th', { class: 'n' }, 'Youngest tip'))), h('tbody', null, rows))),
  );
}

export function renderSet(root, app, id) {
  resetLinked();
  const s = app.byId.get(id);
  if (!s) {
    document.title = 'Unknown dataset · HYRAX';
    root.replaceChildren(
      h('div', { class: 'page state' }, h('h1', null, 'No such dataset'), h('p', null, `There is no dataset called "${id}" in this collection.`), h('p', null, h('a', { href: '#/sets' }, 'Browse the datasets'))),
    );
    return null;
  }
  document.title = `${s.id} · HYRAX`;
  s.__evidenceOrder = app.index.evidence_order;
  const cleanups = [];

  // ---- header ----
  const reason = reasonText(s);
  const dl = downloadOf(app, s);
  const actions = h('aside', { class: 'actions', 'aria-label': 'Download and source' });
  if (s.open) {
    actions.append(
      h('a', { class: 'btn primary', href: dl.href, download: dl.asset ? null : '' }, icon('down'), `Download zip${dl.size ? ' (' + fmtBytes(dl.size) + ')' : ''}`),
      ...(dl.asset ? [h('p', { class: 'sub' }, `This file is ${hostedNote(dl.asset)}.`)] : []), // (Element.append would print a null as the word)
      h('p', { class: 'sub' }, `Links, taxa and trees, with README, licence and citation.${s.posterior && s.posterior.trees ? ' Posterior samples are separate files, linked under Trees below.' : ''}`),
    );
    if (s.basis === 'licence_nc') actions.append(h('p', { class: 'sub facts-note' }, 'Released under CC BY-NC: reusable for non-commercial work with attribution.'));
    if (s.basis === 'facts_no_licence') actions.append(h('p', { class: 'sub facts-note' }, 'Shared as factual data (no licence stated by the source); please cite the original source.'));
  } else {
    actions.append(h('p', { class: 'nodata' }, h('b', null, 'No data are published for this set.'), ` Redistribution is recorded as ${reason.word}; the reason is explained below.`));
  }
  const sourceUrl = isHttp(s.source_url) ? s.source_url : null;
  if (sourceUrl) actions.append(h('a', { class: 'btn', href: sourceUrl, target: '_blank', rel: 'noopener' }, 'Original source', icon('external')));
  if (s.open) actions.append(h('p', { class: 'sub' }, h('a', { href: '#/guide' }, 'How to use the data'), ' · ', h('a', { href: errorUrl(s.id), target: '_blank', rel: 'noopener' }, 'Report an error')));

  // A reference tree is a dated phylogeny with no interaction data by design; interaction sets use it to place their taxa.
  const isRef = s.kind === 'tree_resource';
  const idsOf = (list) => (Array.isArray(list) ? list.map((e) => (typeof e === 'string' ? e : e && (e.id || e.set))).filter(Boolean) : []);
  const setLinks = (ids) => ids.map((id, i) => [i ? ', ' : null, app.byId.has(id) ? h('a', { href: '#/set/' + id }, id) : id]);
  const usedBy = idsOf(s.used_by);
  const usesTrees = idsOf(s.uses_trees);
  const refNote = isRef
    ? [
        h('p', { class: 'ref-note' }, 'Standalone reference phylogeny without interaction links, used by interaction datasets to place taxa.'),
        usedBy.length ? h('p', { class: 'ref-used' }, h('b', null, 'Used by: '), setLinks(usedBy)) : h('p', { class: 'ref-used' }, 'Published as a standalone dated phylogeny; not yet referenced by an interaction set.'),
      ]
    : null;

  const rv = reviewOf(s);
  const errorsLink = () => h('a', { href: openErrorsUrl(s.id), target: '_blank', rel: 'noopener' }, `${rv.open_data_errors} open data ${rv.open_data_errors === 1 ? 'error' : 'errors'}`);

  const citeText = s.citation || '';
  const copyBtn = h('button', { type: 'button', class: 'linkbtn' }, 'Copy citation');
  copyBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(citeText);
      copyBtn.textContent = 'Copied';
    } catch {
      copyBtn.textContent = 'Copy failed: select the text instead';
    }
    setTimeout(() => (copyBtn.textContent = 'Copy citation'), 2000);
  });

  // Back to the list as the reader left it: its filters are still held by the table's module.
  const listQuery = filterToQuery();
  // Facts that decide whether the dataset fits stay in view; the rest are one click away.
  const moreFacts = [
    fact('Kind', s.kind === 'tree_resource' ? 'reference tree' : s.kind),
    fact('Interaction, as recorded', s.interaction),
    fact('Time frame', s.time_frame),
    fact('Placed on a tree', s.counts.taxa ? `${fmtInt(s.counts.tip_placed)} of ${fmtInt(s.counts.taxa)} taxa have a tip` : null),
    fact('Node placements', nodePlacementText(s)),
    fact('Overlaps with', overlapsText(s, app)),
    !isRef && usesTrees.length ? fact('Reference trees used', setLinks(usesTrees)) : null,
  ];
  const header = h(
    'header',
    { class: 'set-head' },
    h('div', { class: 'sh-top' },
      h('p', { class: 'crumb' }, h('a', { href: '#/sets' + (listQuery ? '?' + listQuery : '') }, 'Datasets'), ' / ', s.id),
      h('h1', null, s.title || s.id),
      s.open ? null : h('p', { class: 'marks' }, accessMark(s)),
      refNote,
    ),
    actions,
    h('div', { class: 'sh-main' },
      h(
        'dl',
        { class: 'facts' },
        fact('Interaction', typeWords(s)),
        fact(s.kind === 'foodweb' || isRef ? 'Taxa' : 'Between', sidesText(s)),
        fact('Size', `${countsText(s)} · ${fmtInt(s.counts.links)} links${s.counts.pairs != null && s.counts.pairs !== s.counts.links ? ` (${fmtInt(s.counts.pairs)} pairs)` : ''} · ${fmtInt(s.counts.layers)} ${s.counts.layers === 1 ? 'layer' : 'layers'} · ${fmtInt(s.counts.trees)} ${s.counts.trees === 1 ? 'tree' : 'trees'}`),
        fact('Trees', h('span', { class: 'tree-cover' }, treeChip(s), ' ', coverText(s))),
        fact('Links on trees', isRef ? null : linkCoverText(s)),
        fact('Time', timeWords(s)),
        fact('Region', s.region),
        fact('Licence', s.licence),
        fact('Redistribution', BASIS_TEXT[s.basis] || s.redistribution),
        fact('Citation', h('span', { class: 'cite' }, linkify(citeText), ' ', copyBtn)),
      ),
      h('details', { class: 'summary' }, h('summary', null, 'More facts'), h('dl', { class: 'facts' }, moreFacts)),
      s.open ? h('details', { class: 'summary' }, h('summary', null, 'Load it in R'), codeBlock(loaderCode(s.id, dl.href), `R: download and read ${s.id}`)) : null,
    ),
  );

  const page = h('article', { class: 'page set' }, header);

  const bannerSlot = h('div', { class: 'banner-slot' });
  page.append(bannerSlot);
  const standIns = Array.isArray(s.stand_in) ? s.stand_in : [];
  const derivedIds = new Set((Array.isArray(s.tree_variants) ? s.tree_variants : []).filter((v) => v.variant === 'grafted' || v.variant === 'scaffold').flatMap((v) => v.tree_ids || []));
  const showBanner = () => {
    if (!standIns.length) return bannerSlot.replaceChildren();
    bannerSlot.replaceChildren(
      h(
        'div',
        { class: 'banner' },
        icon('warn'),
        h(
          'div',
          null,
          h('p', null, h('b', null, 'Stand-in or derived tree. '), s.open ? 'Read the notes under Trees below before relying on branch lengths or tip placement.' : 'Only metadata is published here, so the tree itself cannot be shown.', standIns.some((e) => derivedIds.has(e.tree_id)) ? ' Grafted and taxon trees are opt-in variants for sensitivity checks rather than the default view.' : ''),
          h('ul', null, standIns.map((e) => h('li', null, h('b', null, e.tree_id), e.clade ? ` (${e.clade})` : '', e.reason ? ': ' + e.reason : '', /[.!?]$/.test(e.reason || '') ? '' : '.'))),
        ),
      ),
    );
  };
  showBanner();

  // A set that cannot be shown explains why where its figure would be, with the licence value and the source.
  const noData = s.open
    ? null
    : h(
        'section',
        { class: 'block nodata-block', 'aria-labelledby': 'nodata-h' },
        h('h2', { id: 'nodata-h' }, 'Data not published (redistribution restricted)'),
        h(
          'p',
          { class: 'prose' },
          `HYRAX publishes full datasets wherever redistribution is permitted (open or non-commercial licences, or factual records without a stated licence). Because this source restricts redistribution, only metadata, counts, time layers, and quality scores are shown here. ${reason.why}`,
        ),
        h('dl', { class: 'facts' }, fact('Licence', s.licence), fact('Redistribution', s.redistribution)),
        sourceUrl
          ? h('p', null, h('a', { class: 'btn', href: sourceUrl, target: '_blank', rel: 'noopener' }, 'Go to the source', icon('external')))
          : h('p', { class: 'prose' }, 'This set is compiled from several sources. Each is listed in the citation above, with a link where it has a DOI.'),
      );

  // ---- layers ----
  const mini = layerRuler(s.layers);
  const layersSec = h('section', { class: 'block', 'aria-labelledby': 'layers-h' }, h('h2', { id: 'layers-h' }, s.layers.length > 1 ? `${s.layers.length} time layers` : s.layers.length === 1 ? 'One time layer' : 'No time layers'));
  if (!s.layers.length) {
    layersSec.append(h('p', { class: 'prose' }, 'Standalone reference tree without interaction links or time layers.'));
  } else {
    if (s.layers.length === 1) layersSec.append(h('p', { class: 'prose' }, `All links in this dataset belong to a single time layer: ${s.layers[0].layer}, ${fmtAge(s.layers[0].age_ma)} (${ageWords(s.layers[0].age_ma)}).`));
    else layersSec.append(h('p', { class: 'prose' }, 'Each link is tagged by its time layer, plotted below on a log age scale (layers within the same geological period use distinct tints).'));
    cleanups.push(mini.destroy);
    layersSec.append(mini.el);
  }
  let layerTableHolder = h('div');
  if (s.layers.length) layersSec.append(layerTableHolder);
  layerTableHolder.append(...(s.layers.length ? [layersTable(s, null)] : []));

  // ---- figure / loading ----
  const figSlot = h('section', { class: 'block figure-block', 'aria-labelledby': 'fig-h' });
  if (s.open) {
    figSlot.append(h('h2', { id: 'fig-h' }, s.counts.links ? 'Tree and interaction matrix' : 'Dated tree'));
    page.append(figSlot);
  } else page.append(noData);
  if (!isRef) page.append(layersSec);

  // ---- evidence ----
  if (s.counts.links) page.append(h('section', { class: 'block', 'aria-labelledby': 'ev-h' }, h('h2', { id: 'ev-h' }, 'Evidence types'), evidenceBlock(s)));

  // ---- the checks: each is folded behind its finding, so the page can be read without opening any ----
  const fold = (title, finding) => {
    const body = h('div', { class: 'fold-body' });
    return { el: h('details', { class: 'fold' }, h('summary', null, h('h2', null, title), h('span', { class: 'finding' }, finding)), body), body };
  };
  const q = s.quality;
  const score = (v) => (v == null ? 'withheld' : fmtScore(v));
  const trees = fold('Trees', `${fmtInt(s.counts.trees)} ${s.counts.trees === 1 ? 'tree' : 'trees'}: sources, dating and posterior samples`);
  const prov = fold('Where the tips come from', s.counts.taxa ? `${fmtInt(s.counts.tip_placed)} of ${fmtInt(s.counts.taxa)} taxa have a tip` : '');
  const f = s.placement_feasibility;
  const nodes = fold('Taxa placed at a node', f ? `${fmtInt(f.n_taxa)} ${f.n_taxa === 1 ? 'taxon' : 'taxa'}, ${f.n_assessable ? `${fmtInt(f.n_assessable)} testable across the posterior trees` : 'none testable across the posterior trees'}` : '');
  const quality = fold('Quality', q ? `Phylogeny ${score(q.phylo_score)}${isRef ? '' : `, sampling ${score(q.sampling_score)}`}${fewRefs(q) ? '; few listed references, read with care' : ''}` : 'not scored');
  const review = fold('Review', `${STATUS_WORD[rv.status]}, ${rv.open_data_errors ? fmtInt(rv.open_data_errors) : 'no'} open data ${rv.open_data_errors === 1 ? 'error' : 'errors'}`);
  quality.body.append(qualityBlock(s, null));
  review.body.append(
    h('p', { class: 'rv-line' }, statusMark(s), ' ', errorsLink(), '.'),
    reviewerBlock(s),
    h('p', { class: 'sub' }, 'Independent reviewers check datasets against their original sources, and the maintainer confirms each verdict. ', h('a', { href: '#/about?review' }, 'How datasets are reviewed'), '.'),
    h('p', null, h('a', { class: 'btn', href: reviewUrl(s.id), target: '_blank', rel: 'noopener' }, 'Review this dataset', icon('external'))),
  );
  page.append(
    h(
      'section',
      { class: 'block', 'aria-labelledby': 'checks-h' },
      h('h2', { id: 'checks-h' }, 'Before you rely on it'),
      ...(s.open ? [trees.el] : []),
      ...(s.open && s.tree_provenance ? [prov.el] : []),
      ...(s.open && f ? [nodes.el] : []),
      quality.el,
      review.el,
    ),
  );

  root.replaceChildren(page);

  // ---- data load ----
  let figure = null;
  let cancelled = false;
  cleanups.push(() => {
    cancelled = true;
    if (figure) figure.destroy();
  });

  if (s.open) {
    const progress = h('div', { class: 'loading', role: 'status' }, h('p', null, 'Loading dataset…'), h('div', { class: 'prog' }, h('i')), h('p', { class: 'sub', id: 'prog-text' }, ''));
    figSlot.append(progress);
    const load = () => {
      progress.replaceChildren(h('p', null, 'Loading dataset…'), h('div', { class: 'prog' }, h('i')), h('p', { class: 'sub' }, ''));
      const bar = progress.querySelector('.prog i');
      const text = progress.querySelector('.sub');
      const getSet = setCache.has(id)
        ? Promise.resolve(setCache.get(id))
        : fetchJSON(s.set, (got, total) => {
            const tot = total || s.set_bytes;
            bar.style.width = Math.min(100, (got / tot) * 100) + '%';
            text.textContent = `${fmtBytes(got)} of ${fmtBytes(tot)}`;
          }, s.set_bytes).then((d) => {
            setCache.set(id, d);
            return d;
          });
      getSet
        .then((set) => {
          if (cancelled) return;
          progress.replaceChildren(h('p', null, 'Drawing'));
          requestAnimationFrame(() => setTimeout(() => finish(set), 0));
        })
        .catch((e) => {
          if (cancelled) return;
          progress.replaceChildren(h('p', { class: 'err' }, `Could not load the dataset: ${e.message}.`), h('button', { type: 'button', class: 'btn', onclick: load }, 'Try again'));
        });
    };
    const finish = async (set) => {
      if (cancelled) return;
      progress.remove();
      // Layer descriptions
      const desc = new Map(set.layers.map((l) => [l.layer, l.description]));
      if (s.layers.length) layerTableHolder.replaceChildren(layersTable(s, desc));
      trees.body.append(treeCards(set, s, app));
      quality.body.replaceChildren(qualityBlock(s, set.quality_text));
      await yieldNow(); // the page is cut into tasks: the text above, the provenance, the model, the drawing
      if (cancelled) return;
      // Provenance of the tips, and the tests of the grafted trees
      const variants = treeVariants(set, s);
      const provEl = provenanceBlock(s, set, dl);
      if (provEl) prov.body.append(provEl);
      if (set.placement_feasibility) nodes.body.append(nodePlacementBlock(set));
      // Figure
      let treeChoice = 0;
      let current = variants.some((v) => v.variant === s.default_variant) ? s.default_variant : 'published';
      const holder = h('div', { class: 'fig-holder' });
      const summaryHolder = h('div');
      let model = null;
      let sel = null;
      let buildId = 0;
      const build = async (first) => {
        const mine = ++buildId;
        if (figure) figure.destroy();
        figure = null;
        model = buildModel(set, variants.find((v) => v.variant === current), treeChoice);
        if (first) {
          await yieldNow();
          if (cancelled || mine !== buildId) return;
        }
        figure = buildFigure(model);
        holder.replaceChildren(figure.el);
        summaryHolder.replaceChildren(figureSummary(model, s));
        if (sel) {
          sel.replaceChildren(...model.viewTrees.map((t, i) => h('option', { value: i }, `${set.trees[t].id} · ${fmtInt(set.trees[t].n_tips)} tips`)));
          sel.value = String(treeChoice);
          sel.parentElement.hidden = model.viewTrees.length < 2;
        }
        if (!model.treeOnly) introHolder.replaceChildren(h('p', { class: 'prose' }, figureCaption(model)));
      };
      const introHolder = h('div');
      const intro = [];
      let picker = null;
      // The extra views have a figure of their own, drawn in place of the species figure.
      const speciesOnly = h('div');
      const viewNote = h('div', { 'aria-live': 'polite' });
      const viewKeys = Object.keys(VIEWS).filter((k) => s.views?.[k]);
      const showView = async (key) => {
        speciesOnly.hidden = key !== 'species';
        if (key === 'species') {
          viewNote.replaceChildren();
          return build();
        }
        const mine = ++buildId;
        const view = VIEWS[key];
        const v = s.views[key];
        if (figure) figure.destroy();
        figure = null;
        introHolder.replaceChildren();
        summaryHolder.replaceChildren();
        holder.replaceChildren(h('p', { class: 'loading' }, 'Loading…'));
        viewNote.replaceChildren(
          h('p', { class: 'prose' }, view.text(s, v)),
          h('p', null, h('a', { class: 'btn', href: v.download, download: '' }, icon('down'), `Download this version (${fmtBytes(v.download_bytes)})`)),
          h('details', { class: 'summary' }, h('summary', null, 'Load it in R'), codeBlock(loaderCode(s.id + view.folder, v.download), `R: download and read ${s.id}${view.folder}`)),
        );
        try {
          const file = setCache.get(v.set) || (await fetchJSON(v.set, null, v.set_bytes));
          setCache.set(v.set, file);
          if (cancelled || mine !== buildId) return;
          model = buildModel(file, treeVariants(file, null)[0], 0);
          figure = buildFigure(model);
          holder.replaceChildren(figure.el);
          summaryHolder.replaceChildren(figureSummary(model, s));
          introHolder.replaceChildren(h('p', { class: 'prose' }, figureCaption(model)));
        } catch (e) {
          if (cancelled || mine !== buildId) return;
          holder.replaceChildren(h('p', { class: 'err' }, `Could not load this version: ${e.message}.`), h('button', { type: 'button', class: 'btn', onclick: () => showView(key) }, 'Try again'));
        }
      };
      if (viewKeys.length) {
        const seg = segmented('Network shown', [['species', 'As recorded'], ...viewKeys.map((k) => [k, VIEWS[k].label])], 'species', showView);
        intro.push(h('div', { class: 'tree-toggle' }, h('span', { class: 'tt-label' }, 'Network shown'), seg), viewNote, speciesOnly);
      }
      if (variants.length > 1) {
        picker = treePicker(variants, set, (v) => {
          if (v === current) return;
          current = v;
          treeChoice = 0;
          picker.setCurrent(v);
          build();
        }, current, app);
        const row = [h('div', { class: 'tree-toggle' }, h('span', { class: 'tt-label' }, 'Tree shown'), picker.seg), picker.table];
        if (viewKeys.length) speciesOnly.append(...row);
        else intro.push(...row);
      }
      intro.push(introHolder);
      if (!s.counts.links) {
        sel = h('select', { id: 'treepick', 'aria-label': 'Tree to show' });
        sel.addEventListener('change', () => {
          treeChoice = Number(sel.value);
          build();
        });
        intro.push(h('p', { class: 'prose' }, 'Standalone dated phylogeny drawn to scale in Ma. On non-ultrametric trees, tips end at their respective ages and carry a marker in their geological period colour.'));
        intro.push(h('div', { class: 'pick' }, h('label', { for: 'treepick' }, 'Tree'), sel));
      }
      figSlot.append(...intro, holder, summaryHolder);
      await yieldNow();
      if (!cancelled) build(true);
    };
    load();
  }

  return () => {
    for (const c of cleanups) c();
  };
}

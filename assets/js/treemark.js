// Which sides of a set have a tree. A user decision (2026-12-18) makes this the one place where colour is not time: a
// fill says whether the rows (side a), the columns (side b), both or neither are on a tree. The colours are muted, tested
// for deuteranopia and protanopia (see DESIGN.md), and every use carries a text label, so colour is never the only channel.

import { h } from './util.js?v=54dbaefd95';

/** A side counts as "on a tree" when at least this share of its taxa can be drawn on one. */
export const TREE_MIN = 0.25;
/** tip_source values drawable in the default variant: a tip of the published tree, a collapsed genus tip, or a fan at a node. */
const DRAWABLE = ['published', 'collapsed_genus', 'node_placed'];
/** Those with a tip of their own; a taxon at a node only shares its clade's position. */
const OWN_TIP = ['published', 'collapsed_genus'];
/** Shares of the links on trees that part one band of the default order from the next. */
const BANDS = [0.9, 0.75, 0.5, 0.25];

export const TREE_COLOURS = { none: '#b8bec6', both: '#3d4651', rows: '#62803a', cols: '#3a64a8', ref: '#ffffff' };
/** Text on each fill: white where the fill is dark enough (4.5:1 or more), ink on the light grey and on white. */
export const TREE_TEXT = { none: '#1d2733', both: '#ffffff', rows: '#ffffff', cols: '#ffffff', ref: '#1d2733' };
export const STATE_SHORT = { both: 'both', rows: 'rows', cols: 'columns', none: 'none', ref: 'reference tree' };
export const STATE_WORD = { both: 'Tree on both sides', rows: 'Tree on rows only', cols: 'Tree on columns only', none: 'No tree', ref: 'Reference tree' };
/** Sort rank of a state, most trees first. */
export const STATE_RANK = { both: 3, rows: 2, cols: 1, none: 0, ref: -1 };

/** Share of the taxa of a side with a tip of their own; null when the data do not say. */
function ownShare(s, side) {
  const row = s.tree_provenance?.[side];
  if (!row) return null;
  const total = Object.values(row).reduce((n, v) => n + (Number(v) || 0), 0);
  return total ? OWN_TIP.reduce((n, k) => n + (Number(row[k]) || 0), 0) / total : 0;
}

/**
 * Share of the links a method can use with the set's own trees: those whose taxa are tips on every side that has a tree (both ends when both
 * sides have one, one end otherwise). Null without a tree.
 */
export function linkShare(s) {
  const state = treeCover(s).state;
  const n = { both: s.links_on_trees?.both, rows: s.links_on_trees?.a, cols: s.links_on_trees?.b }[state];
  return n == null || !s.counts.links ? null : n / s.counts.links;
}

/** Share of the links that an extra view (`family`, `opentree`) puts on trees; null when the set has no such view. */
export function viewShare(s, key) {
  const v = s.views?.[key];
  return v ? v.on_trees / s.counts.links : null;
}

/** Sort value of a set's trees: the state first, then the band of its share of links. */
export function coverRank(s) {
  const share = linkShare(s) ?? 0;
  return STATE_RANK[treeCover(s).state] * 10 + BANDS.filter((b) => share >= b).length;
}

/** Whether a tree of the set's default view is a stand-in. */
export function standInByDefault(s) {
  const shown = (s.tree_variants || []).find((v) => v.variant === s.default_variant);
  return !!shown && (s.stand_in || []).some((t) => shown.tree_ids.includes(t.tree_id));
}

const SIDE_WORD = { a: 'Rows (side a)', b: 'Columns (side b)', web: 'All taxa' };

/** { sides: { a: { share, n, total, has }, ... }, split, state } from the index `tree_provenance`; state is both, rows, cols, none or ref. */
export function treeCover(s) {
  const prov = s.tree_provenance;
  const sides = {};
  const keys = prov ? Object.keys(prov) : [];
  for (const k of keys) {
    const row = prov[k] || {};
    const total = Object.values(row).reduce((n, v) => n + (Number(v) || 0), 0);
    const n = DRAWABLE.reduce((m, d) => m + (Number(row[d]) || 0), 0);
    sides[k] = { total, n, share: total ? n / total : 0, has: total > 0 && n / total >= TREE_MIN };
  }
  if (!keys.length) {
    // no provenance in the data: judge the set by the share of its taxa that have a tip
    const total = s.counts ? s.counts.taxa || 0 : 0;
    const n = s.counts ? s.counts.tip_placed || 0 : 0;
    sides.web = { total, n, share: total ? n / total : 0, has: total > 0 && n / total >= TREE_MIN };
  }
  // a bipartite set has a row side and a column side; a food web (one tree on both axes) is both or none
  const split = s.kind !== 'foodweb' && s.kind !== 'tree_resource' && !('web' in sides) && ('a' in sides || 'b' in sides);
  if (split) {
    sides.a = sides.a || { total: 0, n: 0, share: 0, has: false };
    sides.b = sides.b || { total: 0, n: 0, share: 0, has: false };
  }
  let state;
  if (s.kind === 'tree_resource') state = 'ref';
  else if (split) state = sides.a.has && sides.b.has ? 'both' : sides.a.has ? 'rows' : sides.b.has ? 'cols' : 'none';
  else state = Object.values(sides).some((x) => x.has) ? 'both' : 'none';
  return { sides, split, state };
}

const pc = (v) => (v > 0 && v < 0.005 ? '<1%' : Math.round(v * 100) + '%');

/** The exact shares, in words, for tooltips, the header fact and aria labels. */
export function coverText(s) {
  const c = treeCover(s);
  const part = (k) => {
    const x = c.sides[k];
    const own = ownShare(s, k);
    const tips = own != null && pc(own) !== pc(x.share) ? `, ${pc(own)} with a tip of their own` : '';
    return `${SIDE_WORD[k] || k}: ${pc(x.share)} of ${x.total} taxa on a tree${tips}${x.has ? '' : ` (under ${Math.round(TREE_MIN * 100)}%)`}`;
  };
  const keys = c.split ? ['a', 'b'] : Object.keys(c.sides);
  if (c.state === 'ref') return `${STATE_WORD.ref}: a dated tree with no interaction data`;
  return `${STATE_WORD[c.state]}. ${keys.map(part).join(' · ')}`;
}

/** Inline style of a state's fill. */
export const fillStyle = (state) => ({ background: TREE_COLOURS[state], color: TREE_TEXT[state] });

/** A share rounded down, so that it never reads as a higher band. */
const floorPc = (v) => `${v > 0 && v < 0.01 ? '<1' : Math.floor(v * 100 + 1e-9)}%`;

/** The short label with the share of linkShare: "both 95%". */
function shareLabel(s, state) {
  const v = linkShare(s);
  return v == null ? STATE_SHORT[state] : `${STATE_SHORT[state]} ${floorPc(v)}`;
}

/** "95% of its links join two taxa that are tips; 97% join two families on a tree", for the header fact and tooltips. */
export function linkCoverText(s) {
  const v = linkShare(s);
  if (v == null) return '';
  const own = `${floorPc(v)} of the links ${treeCover(s).state === 'both' ? 'join two taxa that are both tips' : 'have a tip on the side with a tree'}`;
  const more = [
    [viewShare(s, 'opentree'), 'with the dated Open Tree'],
    [viewShare(s, 'family'), 'as a network of families'],
  ].filter(([x]) => x != null);
  return own + more.map(([x, w]) => `; ${floorPc(x)} ${w}`).join('') + '.';
}

/** A table cell: the state's fill with its short label and share. */
export function treeCell(s, extraClass = '') {
  const c = treeCover(s);
  const fam = viewShare(s, 'family');
  const title = [linkCoverText(s), coverText(s)].filter(Boolean).join(' ');
  const td = h('td', { class: 'tcover ' + extraClass, title, style: fillStyle(c.state) }, shareLabel(s, c.state), fam == null ? null : h('span', { class: 'fam' }, `families ${floorPc(fam)}`));
  if (c.state === 'ref') td.classList.add('ref');
  return td;
}

/** A small inline chip (header fact, sub-lines): the fill and its label, with the share where no text beside it gives it. */
export function treeChip(s, withShare = false) {
  const c = treeCover(s);
  return h('span', { class: 'tchip' + (c.state === 'ref' ? ' ref' : ''), style: fillStyle(c.state) }, withShare ? shareLabel(s, c.state) : STATE_SHORT[c.state]);
}

/** A round swatch for the plot key. */
export function keySwatch(state) {
  return h('span', { class: 'tsw', style: { background: TREE_COLOURS[state] }, 'aria-hidden': 'true' });
}

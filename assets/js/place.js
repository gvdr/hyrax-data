// Where a taxon sits in the trees that are drawn: on a tip, or at a node as a fan.
//
// A taxon that has a placement (stem:, crown:, mrca:) but no tip in any tree is NOT given a position: the figure draws
// it as a short, marked stub hanging from the node (or from the middle of the stem branch) where it was placed, so that
// no position inside the clade is implied. This module finds that node and builds the tree with the fan leaves added.

import { assemble } from './newick.js?v=2f7fe79383';

/** Pixel length of a fan stub, and so of the margin kept for it at the young end of a tree. */
export const FAN_PX = 10;

export const GRAFT_METHODS = ['taxonomic_addition', 'pbdb_scaffold', 'clade_tree_graft'];
/** Method codes in the drawing: 0 is a published tip. */
export const METHOD_CODE = { taxonomic_addition: 1, pbdb_scaffold: 2, clade_tree_graft: 3 };
export const METHOD_LABEL = {
  taxonomic_addition: 'Added by taxonomic addition (TACT)',
  pbdb_scaffold: 'PBDB taxon-tree tip',
  clade_tree_graft: 'Clade tree grafted into a taxon tree',
};
export const METHOD_SHORT = { taxonomic_addition: 'taxonomic addition (TACT)', pbdb_scaffold: 'PBDB taxon tree', clade_tree_graft: 'clade tree graft' };
/** Dash patterns of canvas strokes and of the legend glyphs: the method is told by form, never by colour. */
export const METHOD_DASH = [null, [4, 3], [1.5, 3], [6, 2, 1.5, 2]];

export const SOURCE_LABEL = {
  published: 'Tip of a published tree',
  collapsed_genus: 'Genus tip of the published tree cut at genus',
  taxonomic_addition: 'Tip added by taxonomic addition (TACT)',
  pbdb_scaffold: 'Tip of a PBDB taxon tree',
  clade_tree_graft: 'Tip of a clade tree grafted into a taxon tree',
  node_placed: 'Placed at a node, no tip',
  unplaced: 'Unplaced',
};

const NODE_PLACEMENT = /^(stem|crown|mrca):(.+)$/;

/** Why a placement's feasibility is not shown (a taxon's `note` in placement_feasibility): it would not be a property of the posterior. */
export const FEASIBILITY_NOTE = {
  fossil_only_tree: 'its tree keeps only the fossils placed on it',
  clade_not_monophyletic_on_reference: 'the group it names is not a clade on the reference tree',
  single_member_clade: 'the crown of a group with a single tip',
};

/**
 * Placement feasibility of taxon i (index into set.taxa): how many of the draws the set holds resolve its node placement.
 * null when the taxon has none; `note` is set when it is not assessable (then the counts are not a share of the posterior).
 * It measures how consistent the placement rule is with the posterior, not whether the placement is right.
 */
export function feasibilityOf(set, i) {
  const f = set.placement_feasibility;
  if (!f) return null;
  if (!f.__at) f.__at = new Map(f.taxa.map((t, k) => [t, k]));
  const k = f.__at.get(i);
  if (k === undefined) return null;
  return { n: f.n_instances[k], resolved: f.resolved[k], nonMonophyletic: f.non_monophyletic[k], ambiguous: f.ambiguous[k], missingAnchor: f.missing_anchor[k], onReference: !!f.on_reference[k], note: f.note[k] ?? null };
}

/** "placement holds in 87 of 100 draws" (on the reference tree when the tree has no posterior); "not assessable: ..." for a taxon with a note. */
export function feasibilityWords(f) {
  if (f.note) return `placement not assessable: ${FEASIBILITY_NOTE[f.note] || f.note}`;
  return f.onReference ? `placement ${f.resolved ? 'holds' : 'does not hold'} on the reference tree (no posterior draws)` : `placement holds in ${f.resolved} of ${f.n} ${f.n === 1 ? 'draw' : 'draws'}`;
}

/** True for a placement string that names a node (not `tip` or `unplaced`). */
export function isNodePlacement(p) {
  return typeof p === 'string' && NODE_PLACEMENT.test(p);
}

/** Smallest node whose tip range holds tips ja and jb. */
export function mrcaOf(P, ja, jb) {
  let n = ja;
  while (!(P.lo[n] <= jb && P.hi[n] >= jb)) n = P.parent[n];
  return n;
}

/**
 * Resolver of placement strings against a list of bands { P, labels }. Tip labels are tried first; then a clade name is
 * taken as the genus of the tips named Genus_species; last, a code such as `Hy_Braconi` (a truncated family name
 * with an order prefix) is matched as a unique prefix of a tip label.
 */
export function makeResolver(infos) {
  const cache = new Map();
  const maps = infos.map((b) => {
    const m = new Map();
    b.labels.forEach((l, j) => {
      if (!m.has(l)) m.set(l, j);
    });
    return m;
  });
  let genera = null;
  const genusMap = () => {
    if (genera) return genera;
    genera = infos.map((b) => {
      const g = new Map();
      b.labels.forEach((l, j) => {
        const k = l.indexOf('_');
        if (k > 0) {
          const name = l.slice(0, k);
          if (!g.has(name)) g.set(name, [j, j]);
          else g.get(name)[1] = j;
          g.get(name)[0] = Math.min(g.get(name)[0], j);
          g.get(name)[1] = Math.max(g.get(name)[1], j);
        }
      });
      return g;
    });
    return genera;
  };
  // Node of a clade name in band k: a tip, the node of a genus, or the unique tip a code points at.
  function node(k, name) {
    const j = maps[k].get(name);
    if (j !== undefined) return j;
    const g = genusMap()[k].get(name);
    if (g) return g[0] === g[1] ? g[0] : mrcaOf(infos[k].P, g[0], g[1]);
    const code = name.replace(/^[A-Za-z]{1,3}_/, '').toLowerCase();
    if (code.length >= 4 && code !== name.toLowerCase()) {
      let hit = -1;
      const labels = infos[k].labels;
      for (let q = 0; q < labels.length; q++) {
        if (labels[q].toLowerCase().startsWith(code)) {
          if (hit >= 0) return -1;
          hit = q;
        }
      }
      return hit;
    }
    return -1;
  }
  /** { band, node, stem, text } or null. `stem` hangs the fan on the branch above the node. */
  return function resolve(p) {
    if (cache.has(p)) return cache.get(p);
    let out = null;
    const m = NODE_PLACEMENT.exec(p);
    if (m) {
      const kind = m[1];
      const names = kind === 'mrca' ? m[2].split(',') : [m[2]];
      for (let k = 0; k < infos.length && !out; k++) {
        const P = infos[k].P;
        const ns = names.map((x) => node(k, x));
        if (ns.some((x) => x < 0)) continue;
        let n = ns[0];
        if (ns.length > 1) {
          for (let q = 1; q < ns.length; q++) {
            if (ns[q] < P.nTips && n < P.nTips) n = mrcaOf(P, Math.min(n, ns[q]), Math.max(n, ns[q]));
            else n = -2;
          }
          if (n === -2) continue;
        }
        const leaf = n < P.nTips;
        const nm = (x) => (x < P.nTips ? infos[k].labels[x] : null);
        const clade = leaf ? nm(n).replace(/_/g, ' ') : names.length > 1 ? `the ancestor of ${names.map((x) => x.replace(/_/g, ' ')).join(' and ')}` : `the ancestor of ${names[0]}`;
        const stem = kind === 'stem' || leaf;
        const text = stem ? `on the branch leading to ${clade}` : kind === 'crown' ? `inside the crown of ${names[0]} (${P.hi[n] - P.lo[n] + 1} tips)` : `at ${clade} (${P.hi[n] - P.lo[n] + 1} tips)`;
        out = { band: k, node: n, stem, text };
      }
    }
    cache.set(p, out);
    return out;
  };
}

/**
 * Parsed tree P with fan leaves added. groups: [{ node, stem, taxa: [taxon index] }]. A fan at a node becomes extra
 * children of that node, in taxon order after its real children; a stem fan sits on a new node in the middle of the branch
 * above the node. Returns { P, tipMap (old tip to new leaf), fanTaxon (new leaf to taxon, -1 for tips) }.
 */
export function augment(P, groups) {
  const nodeFans = new Map();
  const stemFans = new Map();
  for (const g of groups) {
    const m = g.stem && P.parent[g.node] >= 0 ? stemFans : nodeFans;
    if (!m.has(g.node)) m.set(g.node, []);
    m.get(g.node).push(...g.taxa);
  }
  const len = (n) => (P.parent[n] >= 0 ? Math.max(0, P.age[P.parent[n]] - P.age[n]) : 0);
  const leafLen = [];
  const fanFlag = [];
  const fanTaxon = [];
  const internals = [];
  const tipMap = new Int32Array(P.nTips);
  const newLeaf = (l, taxon) => {
    leafLen.push(l);
    fanFlag.push(taxon >= 0 ? 1 : 0);
    fanTaxon.push(taxon);
    return leafLen.length - 1;
  };
  const finish = (n, ref) => {
    const st = stemFans.get(n);
    if (!st) return ref;
    const half = len(n) / 2;
    if (ref >= 0) leafLen[ref] = half;
    else internals[-ref - 1].len = half;
    const kids = [ref];
    for (const t of st) kids.push(newLeaf(0, t));
    internals.push({ kids, len: half, nReal: 1 });
    return -internals.length;
  };
  let rootRef = 0;
  const stack = [{ n: P.root, k: P.childStart[P.root], kids: [] }];
  while (stack.length) {
    const f = stack[stack.length - 1];
    if (f.k < P.childEnd[f.n]) {
      const c = P.childList[f.k++];
      if (c < P.nTips) {
        const ref = newLeaf(len(c), -1);
        tipMap[c] = ref;
        f.kids.push(finish(c, ref));
      } else stack.push({ n: c, k: P.childStart[c], kids: [] });
    } else {
      stack.pop();
      const nReal = f.kids.length;
      const nf = nodeFans.get(f.n);
      if (nf) for (const t of nf) f.kids.push(newLeaf(0, t));
      internals.push({ kids: f.kids, len: len(f.n), nReal });
      const ref = finish(f.n, -internals.length);
      if (stack.length) stack[stack.length - 1].kids.push(ref);
      else rootRef = ref;
    }
  }
  const Pn = assemble(leafLen, internals, rootRef, P.rootAge, Uint8Array.from(fanFlag));
  return { P: Pn, tipMap, fanTaxon: Int32Array.from(fanTaxon) };
}

/**
 * Mark the branches that exist only because of grafted tips. codes[leaf] is a METHOD_CODE (0 for a tip that is not
 * grafted). graftEdge[n] is the method of the branch above n when every tip under n is grafted; hasGraftKid[n] says a
 * node has such a child, so its vertical bar is drawn piece by piece. Fan leaves are neutral.
 */
export function markGrafted(P, codes) {
  const N = P.nNodes;
  const edge = new Uint8Array(N);
  const hasKid = new Uint8Array(N);
  for (let n = 0; n < P.nTips; n++) edge[n] = codes[n];
  for (let n = P.nTips; n < N; n++) {
    let m = -1;
    for (let j = P.childStart[n]; j < P.childEnd[n]; j++) {
      const c = P.childList[j];
      if (c < P.nTips && P.fan && P.fan[c]) continue;
      if (m === -1) m = edge[c];
      else if (edge[c] === 0 || m === 0) m = 0;
    }
    edge[n] = m > 0 ? m : 0;
  }
  for (let n = P.nTips; n < N; n++) {
    for (let j = P.childStart[n]; j < P.realEnd[n]; j++) {
      if (edge[P.childList[j]] > 0) {
        hasKid[n] = 1;
        break;
      }
    }
  }
  P.graftEdge = edge;
  P.hasGraftKid = hasKid;
}

// ---- tree variants ----

/**
 * Limits of the same-mask simulation (methods/samemask-README.md, Threshold) on the share of grafted tips: tips anchored at family rank stay
 * within tolerance up to 10%, tips anchored at genus rank up to 60%, the most that was tested.
 */
export const GRAFT_FAMILY_MAX = 0.1;
export const GRAFT_TESTED_MAX = 0.6;

export const VARIANT_LABEL = { published: 'Published tree', collapsed: 'Genus-collapsed (published tree cut at genus)', grafted: 'With grafted tips', scaffold: 'Taxon tree (scaffold)' };

/** The name of a variant in the toggle: with a genus-collapsed tree beside it, the published tree is the species tree. */
export function variantLabel(variant, variants) {
  return variant === 'published' && variants.some((v) => v.variant === 'collapsed') ? 'Species tree' : VARIANT_LABEL[variant];
}

const isCollapsedId = (t) => t.role === 'collapsed' || /_collapsed$/.test(t.id);

export const VARIANT_INFO = {
  published: {
    what: 'Original phylogeny as published by its authors; taxa without tips appear as fans at their assigned nodes.',
    suits: 'Headline analyses.',
  },
  collapsed: {
    what: 'Published tree pruned to one tip per monophyletic genus, shared by all taxa in that genus without imputation.',
    suits: 'Genus-level analyses and unit-level means where species are missing from sampled genera.',
  },
  grafted: {
    what: 'Published tree augmented by taxonomic addition (TACT) across at least 100 posterior draws; grafted branches are dashed.',
    suits: 'Sensitivity runs for interaction signal (Mantel-type) and ancestral reconstruction, up to 10% grafted tips when anchored at a family and 60% at a genus. Avoid for trait rates (σ²), Blomberg\u2019s K, or other branch-length statistics.',
  },
  scaffold: {
    what: 'Classification-based taxon tree from the Paleobiology Database, with node ages as first-appearance bounds rather than divergence times.',
    suits: 'Broad group-level comparisons only.',
  },
};

/**
 * The tree variants of a set, each with the tree indices it draws. From the set's index entry (`tree_variants`) when it
 * has one, otherwise from the roles of its trees. Always starts with the published variant.
 */
export function treeVariants(set, entry) {
  const trees = set.trees;
  const idx = new Map(trees.map((t, i) => [t.id, i]));
  const role = (t) => trees[t].role || 'published';
  const out = [];
  const listed = Array.isArray(entry?.tree_variants) ? entry.tree_variants : null;
  if (listed && listed.length) {
    for (const v of listed) {
      const ids = (v.tree_ids || []).map((x) => idx.get(x)).filter((x) => x !== undefined);
      if (ids.length) out.push({ variant: v.variant, trees: ids, fraction: v.graft_fraction_by_side || null });
    }
  }
  if (!out.some((v) => v.variant === 'published')) {
    const ids = trees.map((t, i) => i).filter((i) => role(i) === 'published' && !isCollapsedId(trees[i]));
    out.unshift({ variant: 'published', trees: ids.length ? ids : trees.map((t, i) => i), fraction: null });
  }
  for (const [r, variant] of [['grafted', 'grafted'], ['scaffold', 'scaffold']]) {
    if (out.some((v) => v.variant === variant)) continue;
    const ids = trees.map((t, i) => i).filter((i) => role(i) === r);
    if (ids.length) out.push({ variant, trees: ids, fraction: null });
  }
  if (!out.some((v) => v.variant === 'collapsed')) {
    const ids = trees.map((t, i) => i).filter((i) => isCollapsedId(trees[i]));
    if (ids.length) out.push({ variant: 'collapsed', trees: ids, fraction: null });
  }
  const order = ['collapsed', 'published', 'grafted', 'scaffold'];
  return out.sort((a, b) => order.indexOf(a.variant) - order.indexOf(b.variant));
}

/**
 * Plain-words summary of the validation rows of a grafted or scaffold tree (`validation` of its trees[] entry).
 * Rows: { metric, rank, median, iqr_lo, iqr_hi, n, test?, variant? }.
 */
export function validationWords(rows, role) {
  if (!Array.isArray(rows) || !rows.length) return { lines: [], age: null };
  const fmt = (v) => (v >= 100 ? Math.round(v).toString() : v >= 10 ? v.toFixed(1) : v >= 1 ? v.toFixed(1) : v.toPrecision(2));
  const by = (m) => rows.filter((r) => r.metric === m && r.median != null);
  const lines = [];
  let age = null;
  const holdout = by('abs_err_myr');
  if (holdout.length) {
    const parts = holdout.map((r) => `${fmt(r.median)} Myr${r.iqr_lo != null && r.iqr_hi != null ? ` (middle half ${fmt(r.iqr_lo)} to ${fmt(r.iqr_hi)})` : ''} for ${r.rank ? `taxa grafted within ${/^[aeiou]/i.test(r.rank) ? 'an' : 'a'} ${r.rank}` : 'grafted taxa'}${r.n ? `, ${r.n} resamples` : ''}`);
    lines.push(`In hold-out tests on known tips, grafted attachment ages differed by a median of ${parts.join('; ')}.`);
    const meds = holdout.map((r) => r.median);
    age = meds.length === 1 || Math.min(...meds) === Math.max(...meds) ? fmt(meds[0]) + ' Myr' : `${fmt(Math.min(...meds))} to ${fmt(Math.max(...meds))} Myr`;
  }
  const rel = by('rel_err');
  if (rel.length) {
    const r = rel[0];
    lines.push(`Relative to the true attachment age, the median error is ${(r.median * 100).toFixed(r.median < 0.1 ? 1 : 0)}%${rel.length > 1 ? ' at the lowest rank tested' : ''}.`);
  }
  const mae = by('mae_myr').filter((r) => /vs_real/.test(r.test || '') && /\(used\)/.test(r.variant || ''));
  if (mae.length) {
    const r = mae[0];
    lines.push(`Node ages are off by a median of ${fmt(r.median)} Myr against the real tree${role === 'scaffold' ? ' where one is known' : ''}.`);
    age = age || fmt(r.median) + ' Myr';
  }
  const nrf = by('nrf');
  if (nrf.length) {
    const r = nrf[0];
    lines.push(`Topology differs from the true tree by a normalised Robinson-Foulds distance of ${r.median.toFixed(2)} (0 is identical, 1 is nothing shared).`);
  }
  if (!lines.length) {
    const r = rows.find((x) => x.median != null);
    if (r) lines.push(`Tested on known tips: ${r.metric.replace(/_/g, ' ')} median ${fmt(r.median)}${r.rank ? ` at rank ${r.rank}` : ''}.`);
    else lines.push(`Hold-out validation could not be run (no group was large enough${rows[0].rank ? ` at rank ${rows[0].rank}` : ''}), so attachment-age error is unknown.`);
  }
  return { lines, age };
}

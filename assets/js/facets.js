// What a reader filters datasets by: interaction type, which sides have a tree, and time. One definition for the counts on the home page
// and for the filters of the Datasets page, so a count there is always the number of rows its link opens.

import { h, vurl, fmtAge } from './util.js?v=708d71eea3';
import { treeCover, coverRank, standInByDefault } from './treemark.js?v=708d71eea3';

/** Interaction types of the links, in the wording of the metaweb's vocabulary; three small ones are read together as symbiosis. */
export const TYPES = [
  ['predation', 'Predation'],
  ['herbivory', 'Herbivory'],
  ['parasitism', 'Parasitism'],
  ['frugivory_seed_dispersal', 'Frugivory and seed dispersal'],
  ['pollination', 'Pollination'],
  ['symbiosis', 'Symbiosis'],
  ['other', 'Other'],
];
const TYPE_LABEL = Object.fromEntries(TYPES);
const GROUP = { mycorrhiza: 'symbiosis', mutualism_other: 'symbiosis', commensalism: 'symbiosis' };

export const TREES = [
  ['both', 'Dated tree on both sides', (s) => s.cover === 'both'],
  ['any', 'Dated tree on at least one side', (s) => s.cover !== 'none'],
  ['none', 'No tree', (s) => s.cover === 'none'],
];

export const TIMES = [
  ['past', 'Present and past links', (s) => s.linkAges.includes(0) && s.linkAges.some((a) => a > 0)],
  ['multi', 'Links in more than one time layer', (s) => s.linkAges.length > 1],
  ['present', 'Present-day links only', (s) => s.oldest === 0],
  ['recent', 'Oldest links: Holocene or historical', (s) => s.oldest > 0 && s.oldest <= 0.0117],
  ['pleistocene', 'Oldest links: Pleistocene', (s) => s.oldest > 0.0117 && s.oldest <= 2.58],
  ['deep', 'Has links older than 2.58 Ma', (s) => s.oldest > 2.58],
  ['mesozoic', 'Has links older than 66 Ma', (s) => s.oldest > 66],
];

const test = (list, key) => {
  const e = list.find((x) => x[0] === key);
  return e ? e[2] : () => true;
};
export const treesOk = (key, s) => test(TREES, key)(s);
export const timeOk = (key, s) => test(TIMES, key)(s);

export const isNetwork = (s) => s.kind !== 'tree_resource';

const KIND_WORD = { foodweb: 'food web', multitime: 'multi-time', tree_resource: 'reference tree' };
/** The kind of a dataset or candidate in the words of the filters. */
export const kindWord = (k) => KIND_WORD[k] || (k || '').replace(/_/g, ' ');

/** A title as shown: a capital first, and the multiplication sign between two sides. The files keep the source's own form. */
const shownTitle = (t) => t.replace(/ x /g, ' × ').replace(/^[a-z]/, (c) => c.toUpperCase());

/** Interaction types by set id, most links first: data/metaweb/interaction_map_used.csv, one row per set and source wording. */
export async function loadTypes() {
  const res = await fetch(vurl('data/metaweb/interaction_map_used.csv'));
  if (!res.ok) throw new Error(`data/metaweb/interaction_map_used.csv: HTTP ${res.status}`);
  const bySet = new Map();
  for (const line of (await res.text()).split(/\r?\n/).slice(1)) {
    // stage_id, interaction_raw (free text, may hold commas), interaction, type_basis, n_links
    const m = /^([^,]+),.*,([a-z_]+),([a-z_]+),(\d+)$/.exec(line);
    if (!m) continue;
    const type = GROUP[m[2]] || m[2];
    if (!bySet.has(m[1])) bySet.set(m[1], new Map());
    const n = bySet.get(m[1]);
    n.set(type, (n.get(type) || 0) + Number(m[4]));
  }
  return new Map([...bySet].map(([id, n]) => [id, [...n].sort((a, b) => b[1] - a[1]).map(([t]) => t)]));
}

/** Fields derived once per set: interaction types, tree cover, the ages at which it has links, and the text the search box looks in. */
export function deriveFacets(s, types) {
  s.types = types.get(s.id) || [];
  s.cover = treeCover(s).state;
  s.coverRank = coverRank(s);
  s.standInShown = standInByDefault(s);
  // layers with fossil taxa but no links do not date any interaction
  s.linkAges = [...new Set(s.layers.filter((l) => l.n_links > 0).map((l) => l.age_ma))];
  s.oldest = s.linkAges.length ? Math.max(...s.linkAges) : null;
  const written = s.title;
  if (written) s.title = shownTitle(written);
  // both forms of the title, so a search finds "birds x plants" and "birds × plants"
  s.haystack = [s.id, written, s.title, s.kind, kindWord(s.kind), s.interaction, typeWords(s), s.region, s.time_frame, s.licence].filter(Boolean).join(' ').toLowerCase();
}

/** "Pollination, frugivory and seed dispersal" */
export function typeWords(s) {
  const text = s.types.map((t) => (TYPE_LABEL[t] || t).toLowerCase()).join(', ');
  return text.replace(/^./, (c) => c.toUpperCase());
}

/** When the links of a set date from: "Present", "Present to 47.5 Ma", "Present to 57 yr ago", "47.5 Ma"; null without links. */
export function timeWords(s) {
  if (s.oldest == null) return null;
  if (s.oldest === 0) return 'Present';
  const ago = (a) => fmtAge(a).replace(/yr$/, 'yr ago');
  const youngest = Math.min(...s.linkAges);
  return youngest === s.oldest ? ago(s.oldest) : `${youngest === 0 ? 'Present' : fmtAge(youngest)} to ${ago(s.oldest)}`;
}

/** A link to the Datasets page with these filters (the parameter names of settable.js). */
export const setsHref = (params) => '#/sets' + (params ? '?' + new URLSearchParams(params) : '');

/** A segmented row of buttons, one pressed. */
export function segmented(label, options, current, onPick) {
  const buttons = options.map(([key, text]) => h('button', { type: 'button', class: 'tbtn wide', 'aria-pressed': String(key === current), onclick: () => pick(key) }, text));
  const pick = (key) => {
    options.forEach(([k], i) => buttons[i].setAttribute('aria-pressed', String(k === key)));
    onPick(key);
  };
  return h('div', { class: 'seg', role: 'group', 'aria-label': label }, buttons);
}

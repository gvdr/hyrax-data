import { h, icon, fmtInt, fmtScore, fmtAge, fmtBytes } from './util.js?v=8aead083be';
import { ageColour, fmtAgeFull } from './ics.js?v=8aead083be';
import { register, bindHot, setVisible } from './linked.js?v=8aead083be';
import { treeCell, treeChip } from './treemark.js?v=8aead083be';
import { reviewOf, STATUS_WORD, STATUS_RANK } from './review.js?v=8aead083be';
import { TYPES, TREES, TIMES, treesOk, timeOk, isNetwork, kindWord, typeWords, timeWords } from './facets.js?v=8aead083be';
import { downloadOf } from './assets.js?v=8aead083be';

const DEFAULTS = { kind: '', type: '', trees: '', age: '', review: '', open: false, scored: false, q: '', ages: null, sort: 'trees', dir: -1, more: false, view: 'list' };
export const FILTER = { ...DEFAULTS };

const KINDS = [
  ['', 'All networks'],
  ['bipartite', 'Bipartite'],
  ['foodweb', 'Food webs'],
  ['multitime', 'Multi-time'],
  ['tree_resource', 'Reference trees'],
  ['all', 'Everything'],
];
const VIEW_KEYS = ['list', 'timeline', 'quality'];

/** The default table lists interaction networks; "Reference trees" lists the dated trees with no interaction data; "Everything" lists both. */
function inKind(s) {
  const k = FILTER.kind;
  if (k === 'all') return true;
  return k ? s.kind === k : isNetwork(s);
}

function matches(s) {
  const f = FILTER;
  if (!inKind(s)) return false;
  if (f.type && !s.types.includes(f.type)) return false;
  if (f.trees && !treesOk(f.trees, s)) return false;
  if (f.age && !timeOk(f.age, s)) return false;
  if (f.review && reviewOf(s).status !== f.review) return false;
  if (f.ages && !(s.oldest != null && s.oldest >= f.ages[0] && s.oldest <= f.ages[1])) return false;
  if (f.open && !s.open) return false;
  if (f.scored && !s.scored) return false;
  return !f.q || s.haystack.includes(f.q.toLowerCase());
}

function band(s) {
  const sorted = [...s.layers].sort((a, b) => b.age_ma - a.age_ma);
  const names = sorted.map((l) => `${l.layer} (${fmtAge(l.age_ma)})`).join(', ');
  return h(
    'span',
    { class: 'band', title: names },
    sorted.map((l) => h('i', { style: { background: ageColour(l.age_ma) } })),
  );
}

const CHUNK = 30;

const COLS = {
  id: {
    label: 'Dataset',
    get: (s) => s.title || s.id,
    cell: (s) =>
      h('td', { class: 'id' }, h('a', { href: '#/set/' + s.id, title: s.title || s.id }, s.title || s.id), h('span', { class: 'ttl' }, s.id), h('span', { class: 'sub-sm' }, treeChip(s, true), ` ${[typeWords(s), `${fmtInt(s.counts.taxa)} taxa`].filter(Boolean).join(' · ')}`)),
  },
  type: { label: 'Interaction', get: (s) => typeWords(s), cell: (s) => h('td', { class: 'wrap' }, typeWords(s) || '–') },
  trees: { label: 'Links on trees', get: (s) => s.coverRank, cell: (s) => treeCell(s) },
  taxa: { label: 'Taxa', num: true, get: (s) => s.counts.taxa, cell: (s) => h('td', { class: 'n' }, fmtInt(s.counts.taxa)) },
  links: { label: 'Links', num: true, get: (s) => s.counts.links, cell: (s) => h('td', { class: 'n' }, fmtInt(s.counts.links)) },
  oldest: { label: 'Time', get: (s) => s.oldest, cell: (s) => h('td', { class: 'lay', title: s.oldest == null ? '' : 'Oldest links: ' + fmtAgeFull(s.oldest) }, s.layers.length ? band(s) : null, timeWords(s) || '–') },
  kind: { label: 'Kind', more: true, get: (s) => s.kind, cell: (s) => h('td', { class: 'wrap' }, kindWord(s.kind)) },
  region: { label: 'Region', more: true, get: (s) => s.region || '', cell: (s) => h('td', { class: 'txt', title: s.region || '' }, s.region || '–') },
  phylo: { label: 'Phylogeny score', more: true, num: true, get: (s) => s.quality?.phylo_score ?? null, cell: (s) => h('td', { class: 'n' }, fmtScore(s.quality?.phylo_score)) },
  samp: { label: 'Sampling score', more: true, num: true, get: (s) => s.quality?.sampling_score ?? null, cell: (s) => h('td', { class: 'n' }, fmtScore(s.quality?.sampling_score)) },
  review: { label: 'Review', more: true, get: (s) => STATUS_RANK[reviewOf(s).status], cell: (s) => h('td', { class: 'wrap' }, STATUS_WORD[reviewOf(s).status]) },
  get: {
    label: 'Download',
    get: (s) => s.download_bytes ?? null,
    cell: (s, app) => {
      if (!s.open) return h('td', { class: 'getc' }, 'Metadata only');
      const dl = downloadOf(app, s);
      return h('td', { class: 'getc' }, h('a', { href: dl.href, download: dl.asset ? null : '', 'aria-label': `Download ${s.id}, zip, ${fmtBytes(dl.size)}` }, icon('down'), fmtBytes(dl.size)));
    },
  },
};
const ASCENDING_FIRST = new Set(['id', 'type', 'kind', 'region', 'get']);
const NUMERIC = new Set(['taxa', 'links', 'phylo', 'samp', 'get']);

function sortWords() {
  if (FILTER.sort === 'trees') return FILTER.dir < 0 ? 'best tree coverage first' : 'least tree coverage first';
  if (FILTER.sort === 'oldest') return FILTER.dir < 0 ? 'oldest links first' : 'youngest links first';
  const by = COLS[FILTER.sort].label.toLowerCase();
  if (NUMERIC.has(FILTER.sort)) return `by ${FILTER.sort === 'get' ? 'download size' : by}, ${FILTER.dir < 0 ? 'largest' : 'smallest'} first`;
  return `by ${by}, ${FILTER.dir > 0 ? 'ascending' : 'descending'}`;
}

export function buildSetsTable(app, { onQuery }) {
  const { sets, navigate } = app;
  const restricted = sets.some((s) => !s.open);

  // Toolbar: the filters that decide whether a dataset fits are always there; the rest open on request.
  const option = ([v, l]) => h('option', { value: v }, l);
  const select = (key, label, opts) => {
    const el = h('select', { 'aria-label': label }, opts.map(option));
    el.addEventListener('change', () => {
      FILTER[key] = el.value;
      if (key === 'age') FILTER.ages = null;
      update();
    });
    return el;
  };
  const check = (key, label) => {
    const el = h('input', { type: 'checkbox' });
    el.addEventListener('change', () => {
      FILTER[key] = el.checked;
      if (key === 'more') layoutColumns();
      update();
    });
    return [el, h('label', { class: 'chk' }, el, label)];
  };
  const q = h('input', { type: 'search', placeholder: 'Search by name, taxon group or region', 'aria-label': 'Search datasets', class: 'find', autocomplete: 'off', spellcheck: 'false' });
  const inputs = {
    type: select('type', 'Interaction', [['', 'Any interaction'], ...TYPES]),
    trees: select('trees', 'Trees', [['', 'Any trees'], ...TREES]),
    age: select('age', 'Time', [['', 'Any time'], ...TIMES]),
    kind: select('kind', 'Kind', KINDS),
    review: select('review', 'Review status', [['', 'Any review status'], ...Object.entries(STATUS_WORD)]),
  };
  const [scored, scoredLabel] = check('scored', 'Both quality scores');
  const [open, openLabel] = check('open', 'With data only');
  const [more, moreLabel] = check('more', 'Show more columns');
  const chip = h('button', { type: 'button', class: 'chip', hidden: true }, '');
  const clear = h('button', { type: 'button', class: 'linkbtn', hidden: true }, 'Clear filters');
  const count = h('p', { class: 'count', 'aria-live': 'polite' });
  const extra = h('details', { class: 'more-filters' }, h('summary', null, 'More options'), h('div', { class: 'filters' }, inputs.kind, inputs.review, scoredLabel, restricted ? openLabel : null, moreLabel));
  const bar = h('div', { role: 'search' }, h('div', { class: 'filters' }, q, inputs.type, inputs.trees, inputs.age, chip, clear), extra);

  // Table
  const head = h('tr');
  const ths = {};
  for (const [key, c] of Object.entries(COLS)) {
    const btn = h('button', { type: 'button', class: 'sortbtn' }, c.label, h('span', { class: 'arr' }));
    btn.addEventListener('click', () => {
      if (FILTER.sort === key) FILTER.dir = -FILTER.dir;
      else {
        FILTER.sort = key;
        FILTER.dir = ASCENDING_FIRST.has(key) ? 1 : -1;
      }
      update();
    });
    const th = h('th', { scope: 'col', class: (c.num ? 'n ' : '') + (c.more ? 'opt ' : '') + 'col-' + key }, btn);
    ths[key] = th;
    head.append(th);
  }
  const body = h('tbody');
  const rows = new Map();
  const makeRow = (s) => {
    const tr = h('tr', { class: 'row' });
    for (const [key, c] of Object.entries(COLS)) {
      const td = c.cell(s, app);
      td.classList.add('col-' + key);
      if (c.more) td.classList.add('opt');
      tr.append(td);
    }
    tr.addEventListener('click', (e) => {
      if (e.target.closest('a')) return;
      navigate('/set/' + s.id);
    });
    register(s.id, tr);
    bindHot(tr, () => [s.id], { scrollOnFocus: false });
    rows.set(s.id, tr);
    return tr;
  };
  const emptyRow = h(
    'tr',
    { class: 'empty', hidden: true },
    h('td', { colspan: Object.keys(COLS).length }, h('p', null, 'No dataset matches these filters.'), h('button', { type: 'button', class: 'linkbtn', onclick: resetFilters }, 'Clear filters')),
  );
  body.append(emptyRow);
  const table = h('table', { class: 'sets full' }, h('caption', { class: 'sr' }, 'Datasets in the collection. Column headers sort the table.'), h('thead', null, head), body);
  const wrap = h('div', { class: 'tbl-wrap', tabindex: '-1' }, table);
  const layoutColumns = () => wrap.classList.toggle('more', FILTER.more);

  function resetFilters() {
    const { sort, dir, more: cols, view } = FILTER;
    Object.assign(FILTER, DEFAULTS, { sort, dir, more: cols, view });
    syncInputs();
    update();
  }

  function syncInputs() {
    q.value = FILTER.q;
    for (const [key, el] of Object.entries(inputs)) el.value = FILTER[key];
    open.checked = FILTER.open;
    scored.checked = FILTER.scored;
    more.checked = FILTER.more;
    layoutColumns();
    // an option set from the address must be seen
    if (FILTER.kind || FILTER.review || FILTER.scored || FILTER.open || FILTER.more) extra.open = true;
  }

  function cmp(a, b) {
    const col = COLS[FILTER.sort];
    const va = col.get(a);
    const vb = col.get(b);
    // Missing values always sort last.
    const na = va == null || va === '';
    const nb = vb == null || vb === '';
    if (na || nb) return na === nb ? (a.id < b.id ? -1 : 1) : na ? 1 : -1;
    const r = (typeof va === 'string' ? va.localeCompare(vb) : va - vb) * FILTER.dir;
    // within a band of tree coverage: sets shown on their own trees before stand-ins, then the richest network
    return r || (FILTER.sort === 'trees' ? a.standInShown - b.standInShown || b.counts.links - a.counts.links : 0) || (a.id < b.id ? -1 : 1);
  }

  // Rows are made and shown a screenful at a time (CHUNK, then more after each paint): a table of a hundred rows made at once is one long task.
  let current = [];
  let cap = CHUNK;
  let growing = false;
  function place() {
    const target = current.slice(0, cap);
    const inTarget = new Set(target.map((s) => s.id));
    for (const [id, tr] of rows) tr.hidden = !inTarget.has(id);
    // put the listed rows in order, moving only those that are not already in place (a move makes the browser lay the row out again)
    let cur = body.firstChild;
    for (const s of target) {
      const tr = rows.get(s.id) || makeRow(s);
      tr.hidden = false;
      if (tr === cur) cur = cur.nextSibling;
      else body.insertBefore(tr, cur);
    }
  }
  function grow() {
    if (growing) return;
    growing = true;
    const step = () => {
      cap += CHUNK;
      place();
      if (cap < current.length) requestAnimationFrame(() => setTimeout(step));
      else growing = false;
    };
    requestAnimationFrame(() => setTimeout(step));
  }

  function update() {
    const list = sets.filter(matches).sort(cmp);
    current = list;
    place();
    if (cap < list.length) grow();
    emptyRow.hidden = list.length > 0;
    const f = FILTER;
    const active = !!(f.kind || f.type || f.trees || f.age || f.review || f.open || f.scored || f.q || f.ages);
    clear.hidden = !active;
    chip.hidden = !f.ages;
    if (f.ages) {
      const [young, old] = f.ages.map(fmtAge);
      const words = `Oldest links ${young === old ? old : `${old} to ${f.ages[0] === 0 ? 'present' : young}`}`;
      chip.replaceChildren(words, icon('x'));
      chip.setAttribute('aria-label', `${words}. Remove this filter`);
    }
    count.textContent = `${fmtInt(list.length)} of ${fmtInt(sets.filter(inKind).length)}${f.view === 'quality' ? '' : ', ' + sortWords()}`;
    for (const [key, th] of Object.entries(ths)) {
      const on = key === f.sort;
      th.classList.toggle('sorted', on);
      th.setAttribute('aria-sort', on ? (f.dir > 0 ? 'ascending' : 'descending') : 'none');
      th.querySelector('.arr').replaceChildren(on ? icon(f.dir > 0 ? 'sortup' : 'sortdown') : '');
    }
    setVisible(active ? new Set(list.map((s) => s.id)) : null);
    onQuery();
  }

  q.addEventListener('input', () => {
    FILTER.q = q.value.trim();
    update();
  });
  chip.addEventListener('click', () => {
    FILTER.ages = null;
    update();
  });
  clear.addEventListener('click', resetFilters);

  syncInputs();
  return {
    bar,
    count,
    wrap,
    update,
    /** Only datasets whose oldest layer lies in [youngest, oldest], in Ma. */
    setAges(range) {
      FILTER.ages = range;
      FILTER.age = '';
      syncInputs();
      update();
    },
  };
}

/** The filters as the query of the page's address; empty for the default view. */
export function filterToQuery() {
  const p = new URLSearchParams();
  for (const k of ['kind', 'type', 'trees', 'age', 'review', 'q']) if (FILTER[k]) p.set(k, FILTER[k]);
  if (FILTER.open) p.set('open', '1');
  if (FILTER.scored) p.set('scored', '1');
  if (FILTER.ages) p.set('at', [...new Set(FILTER.ages)].join('_'));
  if (FILTER.sort !== DEFAULTS.sort || FILTER.dir !== DEFAULTS.dir) {
    p.set('sort', FILTER.sort);
    p.set('dir', FILTER.dir > 0 ? 'asc' : 'desc');
  }
  if (FILTER.more) p.set('cols', 'all');
  if (FILTER.view !== 'list') p.set('view', FILTER.view);
  return p.toString();
}

/** The address is the whole state: a link without a query opens the default view. A value it does not know is ignored. */
export function filterFromQuery(qs) {
  const p = new URLSearchParams(qs || '');
  const known = (key, options) => (options.some(([k]) => k === p.get(key)) ? p.get(key) : '');
  const at = (p.get('at') || '').split('_').map((v) => (v === '' ? NaN : Number(v)));
  Object.assign(FILTER, DEFAULTS, {
    kind: known('kind', KINDS),
    type: known('type', TYPES),
    trees: known('trees', TREES),
    age: known('age', TIMES),
    review: known('review', Object.entries(STATUS_WORD)),
    open: p.get('open') === '1',
    scored: p.get('scored') === '1',
    q: p.get('q') || '',
    ages: at.every(Number.isFinite) ? [at[0], at[at.length - 1]] : null,
    more: p.get('cols') === 'all',
    view: VIEW_KEYS.includes(p.get('view')) ? p.get('view') : 'list',
  });
  if (Object.hasOwn(COLS, p.get('sort') || '')) {
    FILTER.sort = p.get('sort');
    FILTER.dir = p.get('dir') === 'asc' ? 1 : -1;
  }
}

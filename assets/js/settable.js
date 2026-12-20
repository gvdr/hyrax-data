import { h, icon, fmtInt, fmtScore, fmtAge } from './util.js?v=73a193c781';
import { ageColour, fmtAgeFull } from './ics.js?v=73a193c781';
import { register, bindHot, setVisible } from './linked.js?v=73a193c781';
import { treeCell, treeChip, treeCover, STATE_RANK } from './treemark.js?v=73a193c781';
import { reviewOf, STATUS_WORD, STATUS_RANK } from './review.js?v=73a193c781';

export const FILTER = { kind: '', age: '', review: '', open: false, scored: false, q: '', ageEq: null, sort: 'oldest', dir: -1 };

const KINDS = ['bipartite', 'foodweb', 'multitime'];
const AGE_OPTS = [
  ['', 'Any age'],
  ['present', 'Present only'],
  ['recent', 'Reaches Holocene or historical'],
  ['pleistocene', 'Reaches Pleistocene'],
  ['deep', 'Older than 2.58 Ma'],
  ['mesozoic', 'Older than 66 Ma'],
  ['none', 'No layers (reference trees)'],
];

function ageOk(key, a) {
  switch (key) {
    case 'present': return a === 0;
    case 'recent': return a != null && a > 0 && a <= 0.0117;
    case 'pleistocene': return a != null && a > 0.0117 && a <= 2.58;
    case 'deep': return a != null && a > 2.58;
    case 'mesozoic': return a != null && a > 66;
    case 'none': return a == null;
    default: return true;
  }
}

/** The default table lists interaction sets; "Reference trees" lists the dated trees with no interaction data; "Everything" lists both. */
function inKind(s) {
  const k = FILTER.kind;
  if (k === 'all') return true;
  if (!k) return s.kind !== 'tree_resource';
  return s.kind === k;
}

export function matches(s) {
  const f = FILTER;
  if (!inKind(s)) return false;
  if (f.age && !ageOk(f.age, s.oldest)) return false;
  if (f.review && reviewOf(s).status !== f.review) return false;
  if (f.ageEq != null && s.oldest !== f.ageEq) return false;
  if (f.open && !s.open) return false;
  if (f.scored && !s.scored) return false;
  if (f.q) {
    const q = f.q.toLowerCase();
    if (!s.haystack.includes(q)) return false;
  }
  return true;
}

function band(s) {
  if (!s.layers.length) return h('span', { class: 'none' }, '–');
  const sorted = [...s.layers].sort((a, b) => b.age_ma - a.age_ma);
  const names = sorted.map((l) => `${l.layer} (${fmtAge(l.age_ma)})`).join(', ');
  return h(
    'span',
    { class: 'band', title: names },
    sorted.map((l) => h('i', { style: { background: ageColour(l.age_ma) } })),
  );
}

function access(s, mode) {
  return h('span', { class: s.open ? 'acc open' : 'acc meta', title: s.open ? 'Open' : 'Metadata-only' }, h('span', { class: 'mk', 'aria-hidden': 'true' }), s.open ? h('span', { class: 'acc-t' }, 'Open') : mode === 'full' ? [h('span', { class: 'acc-t acc-long' }, 'Metadata-only'), h('span', { class: 'acc-t acc-short' }, 'Metadata')] : h('span', { class: 'acc-t' }, 'Metadata'));
}

const CHUNK = 30;

const COLS = {
  id: {
    label: 'Set',
    get: (s) => s.id,
    cell: (s, mode) =>
      h('td', { class: 'id' }, h('a', { href: '#/set/' + s.id, title: s.title || s.id }, s.id), mode === 'full' ? h('span', { class: 'ttl' }, s.title) : null, h('span', { class: 'sub-sm' }, treeChip(s), ` ${s.kind} · ${fmtInt(s.counts.taxa)} taxa`)),
  },
  kind: { label: 'Kind', get: (s) => s.kind, cell: (s) => h('td', { class: 'kind' }, s.kind) },
  review: { label: 'Review', get: (s) => STATUS_RANK[reviewOf(s).status], cell: (s) => h('td', { class: 'rvcell' }, STATUS_WORD[reviewOf(s).status]) },
  trees: { label: 'Trees', get: (s) => STATE_RANK[treeCover(s).state], cell: (s) => treeCell(s) },
  interaction: { label: 'Interaction', get: (s) => s.interaction || '', cell: (s) => h('td', { class: 'txt' }, s.interaction || '–') },
  region: { label: 'Region', get: (s) => s.region || '', cell: (s) => h('td', { class: 'txt' }, s.region || '–') },
  taxa: { label: 'Taxa', num: true, get: (s) => s.counts.taxa, cell: (s) => h('td', { class: 'n' }, fmtInt(s.counts.taxa)) },
  links: { label: 'Links', num: true, get: (s) => s.counts.links, cell: (s) => h('td', { class: 'n' }, fmtInt(s.counts.links)) },
  layers: { label: 'Layers', get: (s) => s.layers.length, cell: (s) => h('td', { class: 'lay' }, band(s), h('span', { class: 'n' }, s.layers.length || '')) },
  oldest: { label: 'Oldest layer', num: true, get: (s) => s.oldest, cell: (s) => h('td', { class: 'n oldest', title: s.oldest == null ? '' : fmtAgeFull(s.oldest) }, s.oldest == null ? '–' : fmtAge(s.oldest)) },
  phylo: { label: 'Phylogeny', num: true, get: (s) => s.quality?.phylo_score ?? null, cell: (s) => h('td', { class: 'n' }, fmtScore(s.quality?.phylo_score)) },
  samp: { label: 'Sampling', num: true, get: (s) => s.quality?.sampling_score ?? null, cell: (s) => h('td', { class: 'n' }, fmtScore(s.quality?.sampling_score)) },
  access: { label: 'Access', get: (s) => (s.open ? 0 : 1), cell: (s, mode) => h('td', { class: 'accc' }, access(s, mode)) },
};

const SORT_WORDS = { review: 'by review status', trees: 'trees first', oldest: 'oldest first', id: 'by name', kind: 'by kind', taxa: 'by taxa', links: 'by links', layers: 'by layers', phylo: 'by phylogeny score', samp: 'by sampling score', access: 'open first', interaction: 'by interaction', region: 'by region' };

export function buildSetsTable(sets, { mode, navigate, onChange, onQuery }) {
  const cols = mode === 'full' ? ['id', 'kind', 'trees', 'interaction', 'region', 'taxa', 'links', 'layers', 'oldest', 'phylo', 'samp', 'access', 'review'] : ['id', 'kind', 'trees', 'taxa', 'links', 'layers', 'oldest', 'access'];

  // Toolbar
  const q = h('input', { type: 'search', placeholder: 'Find by name, region, interaction', 'aria-label': 'Find a set', value: FILTER.q, class: 'find', autocomplete: 'off', spellcheck: 'false' });
  const kind = h('select', { 'aria-label': 'Kind' }, h('option', { value: '' }, 'Interaction sets'), KINDS.map((k) => h('option', { value: k }, k)), h('option', { value: 'tree_resource' }, 'Reference trees'), h('option', { value: 'all' }, 'Everything'));
  const age = h('select', { 'aria-label': 'Age reached by the oldest layer' }, AGE_OPTS.map(([v, l]) => h('option', { value: v }, l)));
  const review = h('select', { 'aria-label': 'Review status' }, h('option', { value: '' }, 'Any review status'), Object.entries(STATUS_WORD).map(([k, w]) => h('option', { value: k }, w)));
  const open = h('input', { type: 'checkbox' });
  const scored = h('input', { type: 'checkbox' });
  const chip = h('button', { type: 'button', class: 'chip', hidden: true }, '');
  const clear = h('button', { type: 'button', class: 'linkbtn', hidden: true }, 'Clear filters');
  const count = h('p', { class: 'count', 'aria-live': 'polite' });
  const bar = h(
    'div',
    { class: 'filters', role: 'search' },
    q,
    kind,
    age,
    review,
    h('label', { class: 'chk' }, open, 'Open only'),
    h('label', { class: 'chk' }, scored, 'Scored only'),
    chip,
    clear,
    count,
  );

  // Table
  const head = h('tr');
  const ths = {};
  for (const key of cols) {
    const c = COLS[key];
    const btn = h('button', { type: 'button', class: 'sortbtn' }, c.label, h('span', { class: 'arr' }));
    btn.addEventListener('click', () => {
      if (FILTER.sort === key) FILTER.dir = -FILTER.dir;
      else {
        FILTER.sort = key;
        FILTER.dir = key === 'id' || key === 'kind' || key === 'interaction' || key === 'region' || key === 'access' ? 1 : -1;
      }
      update();
    });
    const th = h('th', { scope: 'col', class: (c.num ? 'n ' : '') + 'col-' + key }, btn);
    ths[key] = th;
    head.append(th);
  }
  const body = h('tbody');
  const rows = new Map();
  const makeRow = (s) => {
    const tr = h('tr', { class: 'row' });
    for (const key of cols) {
      const td = COLS[key].cell(s, mode);
      td.classList.add('col-' + key);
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
    h('td', { colspan: cols.length }, h('p', null, 'No set matches these filters.'), h('button', { type: 'button', class: 'linkbtn', onclick: resetFilters }, 'Clear filters')),
  );
  body.append(emptyRow);
  const table = h('table', { class: 'sets ' + mode }, h('caption', { class: 'sr' }, 'Sets in the collection. Column headers sort the table.'), h('thead', null, head), body);
  const wrap = h('div', { class: 'tbl-wrap', tabindex: '-1' }, table);

  function resetFilters() {
    Object.assign(FILTER, { kind: '', age: '', review: '', open: false, scored: false, q: '', ageEq: null });
    syncInputs();
    update();
  }

  function syncInputs() {
    q.value = FILTER.q;
    kind.value = FILTER.kind;
    age.value = FILTER.age;
    review.value = FILTER.review;
    open.checked = FILTER.open;
    scored.checked = FILTER.scored;
  }

  function cmp(a, b) {
    const col = COLS[FILTER.sort];
    let va = col.get(a);
    let vb = col.get(b);
    // Missing values always sort last.
    const na = va == null || va === '';
    const nb = vb == null || vb === '';
    if (na || nb) return na === nb ? (a.id < b.id ? -1 : 1) : na ? 1 : -1;
    let r = typeof va === 'string' ? va.localeCompare(vb) : va - vb;
    if (r === 0) return a.id < b.id ? -1 : 1;
    return r * FILTER.dir;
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
    const visible = new Set(list.map((s) => s.id));
    current = list;
    place();
    if (cap < list.length) grow();
    emptyRow.hidden = list.length > 0;
    const active = FILTER.kind || FILTER.age || FILTER.review || FILTER.open || FILTER.scored || FILTER.q || FILTER.ageEq != null;
    clear.hidden = !active;
    chip.hidden = FILTER.ageEq == null;
    if (FILTER.ageEq != null) {
      chip.replaceChildren(`Oldest layer ${fmtAge(FILTER.ageEq)}`, icon('x'));
      chip.setAttribute('aria-label', `Oldest layer ${fmtAge(FILTER.ageEq)}. Remove this filter`);
    }
    const words = FILTER.sort === 'oldest' ? (FILTER.dir < 0 ? 'oldest first' : 'youngest first') : `${SORT_WORDS[FILTER.sort] || ''}, ${FILTER.dir > 0 ? 'ascending' : 'descending'}`;
    count.textContent = `Showing ${list.length} of ${sets.filter(inKind).length}, ${words}`;
    for (const [key, th] of Object.entries(ths)) {
      const on = key === FILTER.sort;
      th.classList.toggle('sorted', on);
      th.setAttribute('aria-sort', on ? (FILTER.dir > 0 ? 'ascending' : 'descending') : 'none');
      const arr = th.querySelector('.arr');
      arr.replaceChildren(on ? icon(FILTER.dir > 0 ? 'sortup' : 'sortdown') : '');
    }
    setVisible(active ? visible : null);
    if (onChange) onChange(list);
    if (onQuery) onQuery();
  }

  q.addEventListener('input', () => {
    FILTER.q = q.value.trim();
    update();
  });
  kind.addEventListener('change', () => {
    FILTER.kind = kind.value;
    update();
  });
  age.addEventListener('change', () => {
    FILTER.age = age.value;
    FILTER.ageEq = null;
    update();
  });
  review.addEventListener('change', () => {
    FILTER.review = review.value;
    update();
  });
  open.addEventListener('change', () => {
    FILTER.open = open.checked;
    update();
  });
  scored.addEventListener('change', () => {
    FILTER.scored = scored.checked;
    update();
  });
  chip.addEventListener('click', () => {
    FILTER.ageEq = null;
    update();
  });
  clear.addEventListener('click', resetFilters);

  syncInputs();
  return { bar, wrap, update, setAgeEq(a) { FILTER.ageEq = a; FILTER.age = ''; syncInputs(); update(); }, reset: resetFilters };
}

export function filterToQuery() {
  const p = new URLSearchParams();
  if (FILTER.kind) p.set('kind', FILTER.kind);
  if (FILTER.age) p.set('age', FILTER.age);
  if (FILTER.review) p.set('review', FILTER.review);
  if (FILTER.open) p.set('open', '1');
  if (FILTER.scored) p.set('scored', '1');
  if (FILTER.q) p.set('q', FILTER.q);
  if (FILTER.ageEq != null) p.set('at', String(FILTER.ageEq));
  if (FILTER.sort !== 'oldest' || FILTER.dir !== -1) {
    p.set('sort', FILTER.sort);
    p.set('dir', FILTER.dir > 0 ? 'asc' : 'desc');
  }
  return p.toString();
}

export function filterFromQuery(qs) {
  const p = new URLSearchParams(qs || '');
  if (![...p.keys()].length) return;
  Object.assign(FILTER, { kind: p.get('kind') || '', age: p.get('age') || '', review: STATUS_WORD[p.get('review')] ? p.get('review') : '', open: p.get('open') === '1', scored: p.get('scored') === '1', q: p.get('q') || '', ageEq: p.has('at') ? Number(p.get('at')) : null });
  if (p.get('sort') && COLS[p.get('sort')]) {
    FILTER.sort = p.get('sort');
    FILTER.dir = p.get('dir') === 'asc' ? 1 : -1;
  }
}

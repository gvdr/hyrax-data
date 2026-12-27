import { h, icon, fetchJSON, isHttp, fmtInt, linkify } from './util.js?v=fce204f3d3';
import { WAIT_ORDER, WAIT_LABEL } from './waiting.js?v=fce204f3d3';
import { kindWord } from './facets.js?v=fce204f3d3';

const state = { q: '', kind: '', time: '', status: '', access: '', waiting: '', sort: 'id', dir: 1 };

function uniq(list, key) {
  return [...new Set(list.map((c) => c[key]).filter(Boolean))].sort();
}

const num = (v) => (v && /^\d+$/.test(String(v).trim()) ? fmtInt(Number(v)) : v);
function sizeText(c) {
  const taxa = [c.n_a, c.n_b].filter(Boolean).map(num).join(' × ');
  return [taxa ? taxa + ' taxa' : null, c.n_links ? num(c.n_links) + ' links' : null].filter(Boolean);
}

// The survey's own assessment of a candidate, kept in the detail as "Assessed as".
const ASSESSED = { built: 'built', ready: 'ready to download', assemble: 'needs assembly', blocked: 'blocked', idea: 'idea' };

// Where a candidate stands now. The survey assessment (`status`, `feasibility`) says what it looked like before anyone built it,
// so it never decides the label here: built sets win, then what a blocked candidate waits for, then the queue.
const NOW = { built: 'Built', waiting: 'Waiting for data', queued: 'Queued', skipped: 'Skipped', idea: 'Idea, not queued' };
const NOW_ORDER = ['built', 'waiting', 'queued', 'skipped', 'idea'];
// `queue_wave` is the wave of the build queue a todo candidate sits in (null when it is not in the queue). Data without that field
// fall back to the survey: an idea there is taken as not queued.
function nowOf(c, hasWave) {
  if (c.__staged.length || c.build_status === 'staged') return 'built';
  if (c.__wait || c.build_status === 'blocked') return 'waiting';
  if (c.build_status === 'skipped') return 'skipped';
  return (hasWave ? c.queue_wave != null : c.status !== 'idea') ? 'queued' : 'idea';
}

export async function renderCatalogue(root, app, query) {
  // `?waiting=any` or `?waiting=<kind>` opens the catalogue on the candidates that wait for data.
  const qw = /(?:^|&)waiting=([a-z_]+)/.exec(query || '');
  if (qw) state.waiting = qw[1] === 'any' || WAIT_ORDER.includes(qw[1]) ? qw[1] : '';
  if (!app.catalogue) {
    root.replaceChildren(h('div', { class: 'page state' }, h('div', { class: 'loading', role: 'status' }, h('p', null, 'Loading candidates…'), h('div', { class: 'prog' }, h('i')))));
    try {
      app.catalogue = await fetchJSON('data/catalogue.json');
    } catch (e) {
      root.replaceChildren(h('div', { class: 'page state' }, h('h1', null, 'Could not load the candidate list'), h('p', null, e.message), h('button', { class: 'btn', type: 'button', onclick: () => renderCatalogue(root, app).then(() => {}) }, 'Try again')));
      return null;
    }
  }
  const cands = app.catalogue.candidates;
  const hasWave = cands.some((c) => 'queue_wave' in c);
  for (const c of cands) {
    c.__hay = [c.id, c.system, c.clade_a, c.clade_b, c.interaction, c.region_biome, c.data_source, c.notes].filter(Boolean).join(' ').toLowerCase();
    c.__staged = (c.staged || []).filter(Boolean);
    c.__wait = c.waiting_for && !c.__staged.length ? (WAIT_ORDER.includes(c.waiting_for) ? c.waiting_for : 'other') : c.build_status === 'blocked' && !c.__staged.length ? 'other' : null;
    c.__now = nowOf(c, hasWave);
    c.__expected = Array.isArray(c.expected_files) ? c.expected_files.filter(Boolean).join(', ') : c.expected_files;
  }
  const waitCount = (k) => cands.filter((c) => c.__wait && (k === 'any' || c.__wait === k)).length;

  const q = h('input', { type: 'search', class: 'find', placeholder: 'Find by name, clade, interaction, source', 'aria-label': 'Find a candidate', value: state.q, autocomplete: 'off', spellcheck: 'false' });
  const sel = (label, key, opts) => {
    const s = h('select', { 'aria-label': label }, h('option', { value: '' }, label), opts.map((o) => h('option', { value: o }, key === 'status' ? NOW[o] : key === 'kind' ? kindWord(o) : o.replace(/_/g, ' '))));
    s.value = state[key];
    s.addEventListener('change', () => {
      state[key] = s.value;
      update();
    });
    return s;
  };
  const kind = sel('Any kind', 'kind', uniq(cands, 'kind'));
  const time = sel('Any time frame', 'time', uniq(cands, 'time_frame'));
  const status = sel('Any status', 'status', NOW_ORDER.filter((k) => cands.some((c) => c.__now === k)));
  const access = sel('Any data access', 'access', uniq(cands, 'data_access'));
  const count = h('p', { class: 'count', 'aria-live': 'polite' });
  const clear = h('button', { type: 'button', class: 'linkbtn', hidden: true }, 'Clear filters');
  const bar = h('div', { class: 'filters', role: 'search' }, q, kind, time, status, access, clear, count);
  // Candidates waiting for their data: one toggle for all, one per kind (Dryad first). The kind is in the label; no colour carries it.
  const waitBtns = new Map();
  const waitBar = waitCount('any')
    ? h(
        'div',
        { class: 'wait-filters', role: 'group', 'aria-label': 'Candidates waiting for data' },
        ...['any', ...WAIT_ORDER.filter((k) => waitCount(k))].map((k) => {
          const b = h('button', { type: 'button', class: 'tbtn wide' + (k === 'any' ? ' all' : ''), 'aria-pressed': String(state.waiting === k) }, k === 'any' ? 'Waiting for data' : k === 'other' ? 'Other reason' : WAIT_LABEL[k], ' ', h('span', { class: 'wn' }, waitCount(k)));
          b.addEventListener('click', () => {
            state.waiting = state.waiting === k ? '' : k;
            update();
          });
          waitBtns.set(k, b);
          return b;
        }),
      )
    : null;

  const COLS = [
    ['id', 'Candidate'],
    ['kind', 'Kind'],
    ['time_frame', 'Time frame'],
    ['size', 'Size (taxa, links)'],
    ['fossil_interactions', 'Past interactions'],
    ['data_access', 'Data access'],
    ['status', 'Status'],
  ];
  const head = h('tr');
  const ths = {};
  for (const [key, label] of COLS) {
    const th = h('th', { scope: 'col', class: key === 'size' ? 'n size' : '' });
    if (key === 'size') th.append(label);
    else {
      const b = h('button', { type: 'button', class: 'sortbtn' }, label, h('span', { class: 'arr' }));
      b.addEventListener('click', () => {
        if (state.sort === key) state.dir = -state.dir;
        else {
          state.sort = key;
          state.dir = 1;
        }
        update();
      });
      th.append(b);
    }
    ths[key] = th;
    head.append(th);
  }
  const body = h('tbody');
  const rows = new Map();
  const details = new Map();
  for (const c of cands) {
    const open = { v: false };
    const toggle = h('button', { type: 'button', class: 'disc', 'aria-expanded': 'false', 'aria-label': `Details for ${c.id}` }, icon('plus'));
    const size = sizeText(c);
    const statusCell = () => {
      if (c.__now === 'built') {
        const ids = c.__staged;
        return h('td', { class: 'txt status built' }, h('b', null, NOW.built), ids.length ? h('span', { class: 'sub-inline built-sets' }, ids.slice(0, 3).map((id, i) => [i ? ', ' : null, app.byId.has(id) ? h('a', { href: '#/set/' + id }, id) : id]), ids.length > 3 ? ` and ${ids.length - 3} more` : null) : null);
      }
      if (c.__now === 'waiting') return h('td', { class: 'txt status' }, h('span', { class: 'flag ' + (c.__wait === 'dryad_login' ? 't1' : 't2'), title: c.waiting_detail || '' }, WAIT_LABEL[c.__wait || 'other']));
      if (c.__now === 'skipped') return h('td', { class: 'txt status' }, NOW.skipped, c.skip_reason ? h('span', { class: 'sub-inline built-sets' }, c.skip_reason) : null);
      if (c.__now === 'queued') return h('td', { class: 'txt status' }, NOW.queued, c.queue_wave != null ? h('span', { class: 'sub-inline built-sets' }, `wave ${c.queue_wave}`) : null);
      return h('td', { class: 'txt status' }, NOW.idea);
    };
    const tr = h(
      'tr',
      { class: 'row' },
      h('td', { class: 'id' }, h('div', { class: 'idgrid' }, toggle, h('span', { class: 'idtxt' }, h('span', { class: 'cid' }, c.id), h('span', { class: 'ttl' }, c.system || '')))),
      h('td', { class: 'kind' }, kindWord(c.kind) || '–'),
      h('td', { class: 'txt' }, c.time_frame || '–'),
      h('td', { class: 'n size' }, size.length ? size.map((t, i) => h('span', { class: 'sz' }, t)) : '–'),
      h('td', { class: 'txt' }, (c.fossil_interactions || '–').replace(/_/g, ' ')),
      h('td', { class: 'txt' }, (c.data_access || '–').replace(/_/g, ' ')),
      statusCell(),
    );
    const dl = h(
      'dl',
      { class: 'facts tight' },
      ...[
        ['Assessed as', c.status ? [ASSESSED[c.status] || c.status, c.feasibility ? `, feasibility ${c.feasibility} of 5` : null] : null],
        ['Skipped because', c.__now === 'skipped' ? c.skip_reason : null],
        ['Waiting for', c.__wait ? [WAIT_LABEL[c.__wait], c.waiting_detail ? [': ', ...linkify(c.waiting_detail)] : null] : null],
        ['Expected files', c.__wait ? c.__expected : null],
        ['Clade a', c.clade_a],
        ['Clade b', c.clade_b],
        ['Interaction', c.interaction],
        ['Region', c.region_biome],
        ['Data source', c.data_source],
        ['Licence', c.licence],
        ['Tree a', c.tree_a_source],
        ['Tree b', c.tree_b_source],
        ['Fossil lineages', c.fossil_lineages_note],
        ['Past interaction source', c.fossil_interaction_source],
        ['Overlap', c.overlap_note],
        ['Notes', c.notes],
        ['Checked', c.verified ? c.verified.replace(/_/g, ' ') : null],
      ]
        .filter(([, v]) => v)
        .flatMap(([k, v]) => [h('dt', null, k), h('dd', null, v)]),
      c.data_url ? [h('dt', null, 'Link'), h('dd', null, isHttp(c.data_url) ? h('a', { href: c.data_url, target: '_blank', rel: 'noopener' }, c.data_url) : c.data_url)] : null,
    );
    const dtr = h('tr', { class: 'detail', hidden: true }, h('td', { colspan: COLS.length }, dl));
    toggle.addEventListener('click', () => {
      open.v = !open.v;
      toggle.setAttribute('aria-expanded', String(open.v));
      toggle.replaceChildren(icon(open.v ? 'minus' : 'plus'));
      dtr.hidden = !open.v || tr.hidden;
    });
    rows.set(c.id, tr);
    details.set(c.id, dtr);
    c.__tr = tr;
    c.__open = open;
    body.append(tr, dtr);
  }
  const empty = h('tr', { class: 'empty', hidden: true }, h('td', { colspan: COLS.length }, h('p', null, 'No candidate matches these filters.'), h('button', { type: 'button', class: 'linkbtn', onclick: reset }, 'Clear filters')));
  body.append(empty);
  const table = h('table', { class: 'sets cat' }, h('caption', { class: 'sr' }, 'Candidate datasets not necessarily built'), h('thead', null, head), body);
  const wrap = h('div', { class: 'tbl-wrap', tabindex: '-1' }, table);

  function ok(c) {
    if (state.kind && c.kind !== state.kind) return false;
    if (state.time && c.time_frame !== state.time) return false;
    if (state.status && c.__now !== state.status) return false;
    if (state.access && c.data_access !== state.access) return false;
    if (state.waiting && !(c.__wait && (state.waiting === 'any' || c.__wait === state.waiting))) return false;
    if (state.q && !c.__hay.includes(state.q.toLowerCase())) return false;
    return true;
  }
  function sortVal(c) {
    return state.sort === 'id' ? c.id : state.sort === 'status' ? (NOW_ORDER.indexOf(c.__now) + 1) * 10 + (c.__wait ? WAIT_ORDER.indexOf(c.__wait) : 0) : c[state.sort] || '';
  }
  function reset() {
    Object.assign(state, { q: '', kind: '', time: '', status: '', access: '', waiting: '' });
    q.value = '';
    kind.value = time.value = status.value = access.value = '';
    update();
  }
  function update() {
    const rank = (c) => (c.__wait ? WAIT_ORDER.indexOf(c.__wait) : 99);
    const list = cands.filter(ok).sort((a, b) => {
      // among the waiting, Dryad downloads come first
      if (state.waiting && rank(a) !== rank(b)) return rank(a) - rank(b);
      const va = sortVal(a);
      const vb = sortVal(b);
      if (!va !== !vb) return !va ? 1 : -1;
      return String(va).localeCompare(String(vb)) * state.dir || (a.id < b.id ? -1 : 1);
    });
    const shown = new Set(list.map((c) => c.id));
    for (const c of cands) {
      c.__tr.hidden = !shown.has(c.id);
      details.get(c.id).hidden = c.__tr.hidden || !c.__open.v;
    }
    for (const c of list) {
      body.insertBefore(c.__tr, empty);
      body.insertBefore(details.get(c.id), empty);
    }
    empty.hidden = list.length > 0;
    const active = state.q || state.kind || state.time || state.status || state.access || state.waiting;
    for (const [k, b] of waitBtns) b.setAttribute('aria-pressed', String(state.waiting === k));
    clear.hidden = !active;
    count.textContent = `Showing ${list.length} of ${cands.length} candidates`;
    for (const [key, th] of Object.entries(ths)) {
      const on = key === state.sort;
      th.setAttribute('aria-sort', on ? (state.dir > 0 ? 'ascending' : 'descending') : 'none');
      const arr = th.querySelector('.arr');
      if (arr) arr.replaceChildren(on ? icon(state.dir > 0 ? 'sortup' : 'sortdown') : '');
    }
  }
  q.addEventListener('input', () => {
    state.q = q.value.trim();
    update();
  });
  clear.addEventListener('click', reset);

  root.replaceChildren(
    h(
      'div',
      { class: 'page catalogue-page' },
      h('section', { class: 'page-head' }, h('p', { class: 'crumb' }, h('a', { href: '#/sets' }, 'Datasets'), ' / candidates'), h('h1', null, 'Candidate datasets'), h('p', null, `The planning list behind HYRAX: ${fmtInt(app.catalogue.n)} studies considered for the collection. For data you can use now, go to `, h('a', { href: '#/sets' }, 'Datasets'), '. Sizes, licences, and access notes come from the planning survey, and entries checked only via literature search still need verification. Built candidates link to their dataset; the others say what is missing.')),
      h('section', { class: 'sets-panel full', 'aria-label': 'Candidates' }, bar, waitBar, wrap),
    ),
  );
  update();
  return null;
}

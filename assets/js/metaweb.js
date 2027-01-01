// The Metaweb page: a union index of every link in HYRAX, queried in the browser with a self-hosted DuckDB-WASM.
// The engine and its 35 MB of WebAssembly are fetched only when this page is opened, from assets/duckdb/ (no CDN).
// Everything that comes out of the tables is set as text (h() uses text nodes), and user SQL runs in the page's own sandbox.

import * as duckdb from '../duckdb/duckdb-browser.mjs?v=b37c959716';
import { h, fmtInt, fetchJSON, whenNear, citation, reference } from './util.js?v=b37c959716';
import { buildHero } from './hero.js?v=b37c959716';
import { fmtAge, ageWords } from './ics.js?v=b37c959716';
import { assetFor, hostedNote } from './assets.js?v=b37c959716';
import { buildGroups, parseGroup } from './metaweb-group.js?v=b37c959716';

const DATA = 'data/metaweb/';
const ENGINE = (f) => new URL('../duckdb/' + f, import.meta.url).href;

const TYPES = ['pollination', 'frugivory_seed_dispersal', 'herbivory', 'predation', 'parasitism', 'mutualism_other', 'commensalism', 'mycorrhiza', 'other'];
const TYPE_WORD = { frugivory_seed_dispersal: 'frugivory and seed dispersal', mutualism_other: 'other mutualism' };
const typeWord = (t) => TYPE_WORD[t] || (t || '–').replace(/_/g, ' ');
const BASIS_WORD = { licence: 'open licence', facts_no_licence: 'factual data, no licence', licence_nc: 'non-commercial (CC BY-NC)' };
const TB_WORD = { direct: 'direct', generic_trophic: 'generic trophic', stage_context: 'dataset context' };

const DOWNLOADS = [
  ['taxa.csv', 'all taxa (merged or dataset-local)'],
  ['links.csv.gz', 'all links (gzipped)'],
  ['stage_taxa.csv.gz', 'dataset taxon rows mapped to metaweb IDs (gzipped)'],
  ['sources.csv', 'datasets: title, citation, licence and redistribution basis (cite these)'],
  ['review.csv', 'unmerged names flagged for review'],
  ['interaction_vocabulary.csv', 'the nine interaction categories, partner roles (a, b) and typical effects'],
  ['LICENCE.txt', 'table licence'],
  ['taxa.parquet', 'taxa.csv in Parquet (used by this page)'],
  ['links.parquet', 'links.csv.gz in Parquet (used by this page)'],
  ['sources.parquet', 'sources.csv in Parquet (used by this page)'],
  ['stage_taxa.parquet', 'stage_taxa.csv.gz in Parquet (used by this page)'],
  ['refs.parquet', 'references behind the links: citation and web address (used by this page)'],
  ['interactions.parquet', 'de-duplicated interactions (one row per taxon pair, type and time layer)'],
];

const CANNED = [
  {
    key: 'shared',
    title: 'Species in the most datasets',
    note: 'Merged species ordered by number of datasets with links.',
    sql: `SELECT accepted_name, n_link_stages AS datasets_with_links, n_stages AS datasets, n_links
FROM taxa
WHERE rank = 'species' AND merged
ORDER BY n_link_stages DESC, n_links DESC
LIMIT 50`,
  },
  {
    key: 'fossil',
    title: 'Fossil taxa with links',
    note: 'Taxa recorded as fossil in at least one dataset, oldest first.',
    sql: `SELECT accepted_name, rank, max_age_ma, n_links, stages AS datasets
FROM taxa
WHERE has_fossil AND n_links > 0
ORDER BY max_age_ma DESC NULLS LAST, n_links DESC
LIMIT 100`,
  },
  {
    key: 'types',
    title: 'Links by interaction type',
    note: 'Generic trophic records are filed under predation (type_basis = generic_trophic).',
    sql: `SELECT interaction, type_basis, count(*) AS n_links, count(DISTINCT stage_id) AS datasets
FROM links
GROUP BY ALL
ORDER BY n_links DESC`,
  },
  {
    key: 'bands',
    title: 'Interaction type by age band',
    note: 'Time-layer ages per link (unaged links counted as unknown).',
    sql: `SELECT interaction,
  CASE WHEN age_ma IS NULL THEN '6 unknown'
       WHEN age_ma = 0 THEN '1 present'
       WHEN age_ma <= 0.0117 THEN '2 Holocene and historical'
       WHEN age_ma <= 2.58 THEN '3 Pleistocene'
       WHEN age_ma <= 66 THEN '4 Cenozoic before the Quaternary'
       ELSE '5 Mesozoic and older' END AS age_band,
  count(*) AS n_links
FROM links
GROUP BY ALL
ORDER BY interaction, age_band`,
  },
];

// The de-duplicated layer exists only in builds from the data model: its query is offered when counts.json counts interactions.
const INTERACTIONS_QUERY = {
  key: 'unique',
  title: 'Unique interactions (de-duplicated)',
  note: 'Links are dataset rows; records merge rows per source; unique interactions merge records sharing a taxon pair, type and time layer across sources. in_2plus_sources counts interactions supported by 2+ distinct non-inferred citations (upstream reuse not tracked).',
  sql: `WITH u AS (
  SELECT interaction, count(*) AS unique_interactions, sum(n_records)::BIGINT AS records,
         count(*) FILTER (WHERE n_sources_not_inferred >= 2) AS in_2plus_sources
  FROM interactions GROUP BY interaction),
l AS (SELECT interaction, count(*) AS links FROM links GROUP BY interaction)
SELECT u.interaction, l.links, u.records, u.unique_interactions, u.in_2plus_sources
FROM u LEFT JOIN l USING (interaction)
ORDER BY u.unique_interactions DESC`,
};

const num = (v) => (typeof v === 'bigint' ? Number(v) : v);

/** Arrow result to plain rows (BigInt counts become numbers). */
function toRows(res) {
  const cols = res.schema.fields.map((f) => f.name);
  return { cols, rows: res.toArray().map((r) => Object.fromEntries(cols.map((c) => [c, num(r[c])]))) };
}

const likeEscape = (s) => s.replace(/[\\%_]/g, (m) => '\\' + m);

function badge(basis) {
  return h('span', { class: 'flag ' + (basis === 'licence_nc' ? 't1' : 't2'), title: BASIS_WORD[basis] || basis || '' }, BASIS_WORD[basis] || basis || '–');
}

function setLink(app, id) {
  return app.byId && app.byId.has(id) ? h('a', { href: '#/set/' + id }, id) : h('span', null, id);
}

/** A cell of set links from a `;`-separated list of set ids: the first few, the rest behind a disclosure. */
function setsCell(app, list) {
  const ids = String(list).split(';');
  const links = (xs) => xs.map((s, i) => [i ? ', ' : null, setLink(app, s)]);
  if (ids.length <= 4) return h('td', null, links(ids));
  return h('td', null, links(ids.slice(0, 3)), h('details', { class: 'mw-more' }, h('summary', null, `${ids.length - 3} more datasets`), links(ids.slice(3))));
}

function resultTable(cols, rows, cell) {
  const head = h('tr', null, cols.map((c) => h('th', { scope: 'col' }, c)));
  const body = rows.map((r) => h('tr', null, cols.map((c) => (cell && cell(c, r[c], r)) || h('td', null, r[c] == null ? '–' : typeof r[c] === 'number' ? (Number.isInteger(r[c]) ? fmtInt(r[c]) : String(Math.round(r[c] * 1e6) / 1e6)) : String(r[c])))));
  return h('div', { class: 'tbl-scroll' }, h('table', { class: 'plain compact mw-table' }, h('thead', null, head), h('tbody', null, body)));
}

export function renderMetaweb(root, app, query) {
  document.title = 'Metaweb · HYRAX';
  let db = null;
  let conn = null;
  let cancelled = false;
  let hasIx = false; // the build has the de-duplicated interactions table (counts.json: interactions)
  const status = h('div', { class: 'loading', role: 'status' }, h('p', null, 'Loading DuckDB query engine…'), h('div', { class: 'prog' }, h('i')), h('p', { class: 'sub' }, 'About 35 MB, downloaded once from this site and cached by your browser.'));
  const body = h('div', { class: 'mw-body', hidden: true });
  // The interactive figure of all links, above the search and the tables. It needs no query engine, so it can be used while that loads.
  const figSlot = h('div', { class: 'mw-fig' });
  let hero = null;
  let showClade = null; // opens the group of a clade, once the engine runs
  let wanted = null; // the clade clicked before that
  const page = h(
    'article',
    { class: 'page metaweb' },
    h('header', { class: 'page-head' }, h('h1', null, 'Metaweb'), h('p', null, 'All HYRAX links in one queryable table, with taxa merged across datasets on exact or synonym GBIF matches. Browse the figure, search a taxon or clade, or run SQL.')),
    app?.index?.frozen_products?.metaweb ? h('div', { class: 'banner', role: 'note' }, h('p', null, h('strong', null, `Frozen as of ${app.index.frozen_products.metaweb.as_of}. `), app.index.frozen_products.metaweb.note)) : null,
    h(
      'div',
      { class: 'banner mw-banner' },
      h('div', null, h('p', null, h('b', null, 'Combined index of published records. '), 'Sampling effort varies across studies, types and ages are pooled, and missing pairs only mean no record is included. Pollination networks in mut_poll_wol_m_pl also appear pooled by family in mut_poll_global_compilations_wol_families; exclude one before counting evidence.')),
    ),
    h('div', { class: 'mw-facts' }, 'Loading counts…'),
    figSlot,
    status,
    body,
  );
  root.replaceChildren(page);
  const stopNear = whenNear(figSlot, 300, () => {
    hero = buildHero(app, {
      controls: true,
      title: 'All links on one tree',
      framing: 'Family-level links bundled along the metatree. Filter by interaction type or highlight deep time.',
      onClade: (name) => {
        if (showClade) return showClade(name);
        wanted = name;
        status.scrollIntoView({ block: 'center' });
      },
    });
    figSlot.append(hero.el);
  });
  const factsEl = page.querySelector('.mw-facts');
  const bar = status.querySelector('.prog i');

  const run = async (sql, ...params) => {
    if (params.length) {
      const st = await conn.prepare(sql);
      try {
        return toRows(await st.query(...params));
      } finally {
        await st.close();
      }
    }
    return toRows(await conn.query(sql));
  };

  /** A plain message and the download links, in place of the engine. */
  function unsupported(message) {
    status.replaceChildren(h('p', { class: 'err' }, message), h('p', { class: 'prose' }, 'You can still download the CSV or Parquet tables directly.'), downloadList());
    factsEl.textContent = '';
  }

  const downloadList = () =>
    h(
      'ul',
      { class: 'mw-dl' },
      DOWNLOADS.filter(([f]) => hasIx || f !== 'interactions.parquet').map(([name, d]) => {
        // A table is gzipped once it passes 50 MB: take the file the release holds.
        const other = name.endsWith('.gz') ? name.slice(0, -3) : name + '.gz';
        const f = !assetFor(app, DATA + name) && assetFor(app, DATA + other) ? other : name;
        const a = assetFor(app, DATA + f);
        return h('li', null, h('a', { href: a ? a.url : DATA + f, download: a ? null : '' }, f), d ? ' ' + d : '', a ? h('span', { class: 'sub-inline', title: a.sha256 ? 'sha256 ' + a.sha256 : '' }, ` (${hostedNote(a)})`) : null);
      }),
    );

  async function start() {
    let counts = null;
    try {
      counts = await fetchJSON(DATA + 'counts.json');
    } catch {
      status.replaceChildren(h('p', { class: 'err' }, 'The metaweb tables are not published yet.'), h('p', { class: 'sub' }, `Expected files are under ${DATA}.`));
      factsEl.textContent = '';
      return;
    }
    hasIx = counts.interactions != null;
    // One build only (WebAssembly exception handling, in every current browser). Without it the page says so and offers the files.
    let features = { wasmExceptions: false };
    try {
      features = await duckdb.getPlatformFeatures();
    } catch {
      /* treated as unsupported */
    }
    if (!features.wasmExceptions || typeof Worker === 'undefined') {
      unsupported('This browser lacks WebAssembly exception handling required by DuckDB-WASM (supported in current Chrome, Firefox, Safari and Edge).');
      return;
    }
    const bundle = { mainModule: ENGINE('duckdb-eh.wasm'), mainWorker: ENGINE('duckdb-browser-eh.worker.js'), pthreadWorker: null };
    const worker = new Worker(bundle.mainWorker);
    db = new duckdb.AsyncDuckDB(new duckdb.ConsoleLogger(duckdb.LogLevel.WARNING), worker);
    await db.instantiate(bundle.mainModule, bundle.pthreadWorker, (p) => {
      if (p && p.bytesTotal) bar.style.width = Math.min(60, (p.bytesLoaded / p.bytesTotal) * 60) + '%';
    });
    if (cancelled) return db.terminate();
    conn = await db.connect();
    // Each table is read over HTTP by range where the server allows it; otherwise the file is fetched whole.
    const names = ['taxa', 'links', 'sources', 'stage_taxa', 'refs', ...(hasIx ? ['interactions'] : [])];
    let done = 0;
    for (const t of names) {
      const url = new URL(DATA + t + '.parquet', location.href).href;
      let ok = false;
      try {
        await db.registerFileURL(t + '.parquet', url, duckdb.DuckDBDataProtocol.HTTP, false);
        await conn.query(`SELECT count(*) FROM read_parquet('${t}.parquet')`);
        ok = true;
      } catch (e) {
        console.warn(`${t}.parquet: reading by range failed, fetching the whole file`, e);
        await db.dropFile(t + '.parquet').catch(() => {});
      }
      if (!ok) {
        const buf = new Uint8Array(await (await fetch(url)).arrayBuffer());
        await db.registerFileBuffer(t + '.parquet', buf);
      }
      await conn.query(`CREATE OR REPLACE VIEW ${t === 'links' ? 'links_all' : t} AS SELECT * FROM read_parquet('${t}.parquet')`);
      bar.style.width = 60 + (++done / names.length) * 40 + '%';
      if (cancelled) return;
    }
    await conn.query('CREATE OR REPLACE VIEW links AS SELECT * FROM links_all');
    status.remove();
    body.hidden = false;
    await buildUi(counts);
  }

  async function buildUi(counts) {
    const q1 = async (sql) => (await run(sql)).rows[0] || {};
    const tc = await q1("SELECT count(*) AS n, count(*) FILTER (WHERE merged) AS merged, count(*) FILTER (WHERE NOT merged) AS local FROM taxa");
    // the model-predicted GloBI links sit in a pseudo-source flagged `inferred`: counted apart, never as a set
    const lc = await q1("SELECT count(*) FILTER (WHERE NOT coalesce(inferred, false)) AS n, count(*) FILTER (WHERE coalesce(inferred, false)) AS inf, count(*) FILTER (WHERE licence_basis = 'licence_nc') AS nc, count(DISTINCT stage_id) FILTER (WHERE licence_basis = 'licence_nc') AS nc_sets FROM links_all");
    const sc = await q1('SELECT count(*) FILTER (WHERE NOT coalesce(inferred, false)) AS n FROM sources');
    const ixc = hasIx ? await q1("SELECT count(*) AS n, count(*) FILTER (WHERE n_sources_not_inferred >= 2) AS multi FROM interactions") : null;
    const bb = [counts.backbone_version, counts.backbone_dataset_key].filter(Boolean);
    factsEl.replaceChildren(
      h(
        'p',
        null,
        `${fmtInt(tc.n)} taxa and ${fmtInt(lc.n)} links from ${fmtInt(sc.n)} datasets`,
        lc.inf > 0 ? `, plus ${fmtInt(lc.inf)} model-predicted GloBI links` : null,
        ixc ? ` (${fmtInt(ixc.n)} unique interactions)` : null,
        '.',
      ),
      h(
        'details',
        { class: 'summary' },
        h('summary', null, 'How taxa and links are counted'),
        h('p', null, `${fmtInt(tc.merged)} taxa merge across datasets via exact or synonym GBIF matches; ${fmtInt(tc.local)} stay local. Fuzzy and above-species names are never merged (see `, h('a', { href: assetFor(app, DATA + 'review.csv')?.url || DATA + 'review.csv' }, 'review.csv'), ').', bb.length ? ` GBIF Backbone ${counts.backbone_version || ''}${counts.backbone_dataset_key ? ` (${counts.backbone_dataset_key})` : ''}.` : null),
        ixc ? h('p', null, `Unique interactions merge records sharing a taxon pair, interaction type and time layer; ${fmtInt(ixc.multi)} have records from 2+ distinct citations (model predictions excluded; upstream reuse not tracked).`) : null,
        h('p', null, 'Generic trophic records are filed under predation (type_basis = generic_trophic).'),
      ),
    );

    // ---- licence note: every link is included (HYRAX is non-commercial research); non-commercial source terms pass through to reusers ----
    const licBar = lc.nc > 0
      ? h('div', { class: 'mw-lic' }, h('span', { class: 'sub' }, `${fmtInt(lc.nc)} links from ${fmtInt(lc.nc_sets)} ${lc.nc_sets === 1 ? 'dataset' : 'datasets'} carry CC BY-NC terms (licence_basis = licence_nc). Filter licence_basis <> 'licence_nc' to exclude them.`))
      : null;

    // ---- taxon search ----
    const input = h('input', { type: 'search', class: 'find', placeholder: 'Taxon or group (e.g. Homo sapiens, Primates)', 'aria-label': 'Search a taxon or group', autocomplete: 'off', spellcheck: 'false', role: 'combobox', 'aria-expanded': 'false', 'aria-controls': 'mw-hits' });
    const hits = h('ul', { class: 'mw-hits', id: 'mw-hits', role: 'listbox', hidden: true });
    const card = h('div', { class: 'mw-card', 'aria-live': 'polite' });
    const partnersEl = h('div', { class: 'mw-partners' });
    let token = 0;
    let timer = 0;
    let focal = null;
    const closeHits = () => {
      hits.hidden = true;
      input.setAttribute('aria-expanded', 'false');
    };
    const groups = buildGroups({
      app,
      run,
      db: () => db,
      card,
      out: partnersEl,
      typeWord,
      refsCell: (r) => refsCell(r),
      taxonLink: (mid, text) => taxonLink(mid, text),
      onOpen: (g) => {
        focal = null;
        token++;
        closeHits();
        input.value = g.name;
      },
    });
    async function search() {
      const text = input.value.trim();
      const mine = ++token;
      if (text.length < 2) {
        hits.hidden = true;
        input.setAttribute('aria-expanded', 'false');
        return;
      }
      const pat = '%' + likeEscape(text) + '%';
      const pre = likeEscape(text) + '%';
      const found = await groups.search(pre);
      const { rows } = await run(
        `SELECT mid, coalesce(accepted_name, names, mid) AS name, rank, n_links, merged, kind FROM taxa WHERE accepted_name ILIKE ? ESCAPE '\\' OR names ILIKE ? ESCAPE '\\' ORDER BY (accepted_name ILIKE ? ESCAPE '\\') DESC, n_links DESC NULLS LAST, accepted_name LIMIT 12`,
        pat,
        pat,
        pre,
      );
      if (mine !== token) return;
      const option = (name, words, act) => {
        const b = h('button', { type: 'button', role: 'option' }, h('b', null, name), h('span', { class: 'sub-inline' }, words));
        b.addEventListener('click', act);
        return h('li', null, b);
      };
      const head = (text) => h('li', { class: 'mw-hh', role: 'presentation' }, text);
      hits.replaceChildren(
        ...(found.length ? [head('Groups'), ...found.map((g) => option(g.name, ` ${g.rank}${g.rank === 'kingdom' ? '' : ` \u00B7 ${g.kingdom}`} \u00B7 ${fmtInt(g.n_taxa)} ${g.n_taxa === 1 ? 'taxon' : 'taxa'}`, () => groups.open(g)))] : []),
        ...(rows.length ? [found.length ? head('Taxa') : null, ...rows.map((r) => option(r.name, ` ${r.rank || ''} \u00B7 ${fmtInt(r.n_links)} ${r.n_links === 1 ? 'link' : 'links'}${r.merged ? '' : ' \u00B7 one dataset only'}`, () => pick(r.mid)))].filter(Boolean) : []),
        ...(found.length || rows.length ? [] : [h('li', { class: 'none' }, 'No matching taxon or group.')]),
      );
      hits.hidden = false;
      input.setAttribute('aria-expanded', 'true');
    }
    input.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(search, 180);
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        const first = hits.querySelector('button');
        if (first) first.click();
      } else if (e.key === 'Escape') hits.hidden = true;
    });

    // The id is encoded twice because the router decodes the whole hash once before the page reads it.
    const taxonHref = (mid) => '#/metaweb?taxon=' + encodeURIComponent(encodeURIComponent(mid));
    // A partner link opens that taxon in place: going through the router would rebuild the page and reload the engine.
    function taxonLink(mid, text) {
      const a = h('a', { href: taxonHref(mid) }, text);
      a.addEventListener('click', (e) => {
        e.preventDefault();
        pick(mid);
        card.scrollIntoView({ block: 'start' });
      });
      return a;
    }
    /** The number of references of a link; a click shows them, each linked to its page when it has one. */
    function refsCell(r) {
      const ids = [...new Set(String(r.refs || '').split(';').map((x) => x.trim()).filter(Boolean))];
      if (!ids.length) return h('td', { class: 'n' }, r.n_refs == null ? '–' : fmtInt(r.n_refs));
      const n = r.n_refs == null ? ids.length : r.n_refs;
      const btn = h('button', { type: 'button', class: 'linkbtn', 'aria-expanded': 'false', 'aria-label': `${fmtInt(n)} ${n === 1 ? 'reference' : 'references'}, show` }, fmtInt(n));
      let row = null;
      btn.addEventListener('click', async () => {
        if (row) {
          row.hidden = !row.hidden;
          btn.setAttribute('aria-expanded', String(!row.hidden));
          return;
        }
        const tr = btn.closest('tr');
        const cell = h('td', { colspan: String(tr.children.length) }, 'Loading references\u2026');
        row = h('tr', { class: 'mw-refs' }, cell);
        tr.after(row);
        btn.setAttribute('aria-expanded', 'true');
        try {
          const { rows } = await run(`SELECT ref_id, citation, link FROM refs WHERE stage_id = ? AND ref_id IN (${ids.map(() => '?').join(', ')}) ORDER BY citation, ref_id`, r.stage_id, ...ids);
          // a source can list one paper under several ids
          const seen = [...new Map(rows.map((x) => [`${x.citation}|${x.link}`, x])).values()];
          const li = (x) => h('li', null, reference(x.citation || x.ref_id, x.link));
          cell.replaceChildren(h('ul', null, seen.slice(0, 20).map(li)), seen.length > 20 ? h('details', { class: 'mw-more' }, h('summary', null, `${fmtInt(seen.length - 20)} more`), h('ul', null, seen.slice(20).map(li))) : '');
        } catch (e) {
          cell.replaceChildren(h('span', { class: 'err' }, String(e.message || e)));
        }
      });
      return h('td', { class: 'n' }, btn);
    }
    async function pick(mid) {
      closeHits();
      const { rows } = await run('SELECT * FROM taxa WHERE mid = ?', mid);
      if (!rows.length) {
        card.replaceChildren(h('p', null, 'No such taxon.'));
        return;
      }
      focal = rows[0];
      input.value = focal.accepted_name || focal.names || mid;
      history.replaceState(null, '', taxonHref(mid));
      const t = focal;
      const stages = String(t.stages || '').split(';').filter(Boolean);
      const names = String(t.names || '').split('|').filter(Boolean);
      const cls = groups.lineage(t);
      card.replaceChildren(
        h('h2', null, t.accepted_name || t.names || mid),
        h(
          'dl',
          { class: 'facts' },
          h('dt', null, 'Rank'),
          h('dd', null, [t.rank || '–', t.rank_source ? ` (${t.rank_source})` : null]),
          h('dt', null, 'Classification'),
          h('dd', null, cls.length ? cls : '–'),
          h('dt', null, 'Identity'),
          h('dd', null, t.kind === 'gbif' ? ['GBIF ', t.gbif_key ? h('a', { href: 'https://www.gbif.org/species/' + encodeURIComponent(t.gbif_key), target: '_blank', rel: 'noopener' }, String(t.gbif_key)) : null, t.merged ? ', merged across datasets' : ''] : 'Local to one dataset (no GBIF match)'),
          t.flag || t.review ? [h('dt', null, 'Flag'), h('dd', null, [t.flag, t.review ? ' (listed in review.csv)' : null])] : null,
          h('dt', null, 'In datasets'),
          h('dd', null, stages.length ? stages.map((s, i) => [i ? ', ' : null, setLink(app, s)]) : '–', ` (${fmtInt(t.n_stages)} datasets, ${fmtInt(t.n_link_stages)} with links)`),
          h('dt', null, 'Links'),
          h('dd', null, fmtInt(t.n_links)),
          t.has_fossil ? [h('dt', null, 'Fossil'), h('dd', null, `recorded as fossil${t.max_age_ma != null ? `, oldest ${fmtAge(t.max_age_ma)}` : ''}`)] : null,
          h('dt', null, 'Names in datasets'),
          h('dd', null, names.slice(0, 12).join('; ') + (names.length > 12 ? `; and ${names.length - 12} more` : '')),
        ),
      );
      await showPartners();
    }

    // ---- partners ----
    const flt = { interaction: '', stage: '', band: '', sort: 'age', view: 'links' };
    let partnerRows = [];
    async function showPartners() {
      partnersEl.replaceChildren(h('p', { class: 'sub' }, 'Loading partners…'));
      const mid = focal.mid;
      const { rows } = await run(
        `SELECT CASE WHEN l.a = ? THEN l.b ELSE l.a END AS other, (l.a = ?) AS focal_is_a, coalesce(t.accepted_name, t.names) AS partner, t.rank AS partner_rank, l.interaction, l.type_basis, l.evidence, l.layer, l.age_ma, l.stage_id, l.n_records, l.n_refs, l.refs, l.licence_basis
         FROM links l LEFT JOIN taxa t ON t.mid = CASE WHEN l.a = ? THEN l.b ELSE l.a END
         WHERE l.a = ? OR l.b = ? ORDER BY l.age_ma DESC NULLS LAST, partner LIMIT 5001`,
        mid,
        mid,
        mid,
        mid,
        mid,
      );
      partnerRows = rows;
      drawPartners();
    }
    const bandOf = (a) => (a == null ? 'unknown' : a === 0 ? 'present' : a <= 0.0117 ? 'Holocene and historical' : a <= 2.58 ? 'Pleistocene' : a <= 66 ? 'Cenozoic before the Quaternary' : 'Mesozoic and older');
    const BANDS = ['present', 'Holocene and historical', 'Pleistocene', 'Cenozoic before the Quaternary', 'Mesozoic and older', 'unknown'];
    function drawPartners() {
      const all = partnerRows.slice(0, 5000);
      const capped = partnerRows.length > 5000;
      if (!all.length) {
        partnersEl.replaceChildren(h('h3', null, 'Partners across datasets'), h('p', null, 'No link is recorded for this taxon.'));
        return;
      }
      const opt = (v, w) => h('option', { value: v }, w);
      const typesHere = [...new Set(all.map((r) => r.interaction))].sort((x, y) => TYPES.indexOf(x) - TYPES.indexOf(y));
      const stagesHere = [...new Set(all.map((r) => r.stage_id))].sort();
      const bandsHere = BANDS.filter((b) => all.some((r) => bandOf(r.age_ma) === b));
      const sel = (label, key, opts) => {
        const s = h('select', { 'aria-label': label }, opt('', label), opts.map(([v, w]) => opt(v, w)));
        s.value = flt[key];
        s.addEventListener('change', () => {
          flt[key] = s.value;
          drawPartners();
        });
        return s;
      };
      const rowsF = all.filter((r) => (!flt.interaction || r.interaction === flt.interaction) && (!flt.stage || r.stage_id === flt.stage) && (!flt.band || bandOf(r.age_ma) === flt.band));
      const sorters = {
        age: (a, b) => (b.age_ma ?? -1) - (a.age_ma ?? -1) || String(a.partner).localeCompare(String(b.partner)),
        partner: (a, b) => String(a.partner).localeCompare(String(b.partner)) || (b.age_ma ?? -1) - (a.age_ma ?? -1),
        stage: (a, b) => String(a.stage_id).localeCompare(String(b.stage_id)) || String(a.partner).localeCompare(String(b.partner)),
      };
      rowsF.sort(sorters[flt.sort]);
      const counts = new Map();
      for (const r of rowsF) counts.set(r.interaction, (counts.get(r.interaction) || 0) + 1);
      const viewBtn = (k, w) => {
        const b = h('button', { type: 'button', class: 'tbtn wide', 'aria-pressed': String(flt.view === k) }, w);
        b.addEventListener('click', () => {
          flt.view = k;
          drawPartners();
        });
        return b;
      };
      const sortSel = h('select', { 'aria-label': 'Sort' }, opt('age', 'Oldest first'), opt('partner', 'By partner'), opt('stage', 'By dataset'));
      sortSel.value = flt.sort;
      sortSel.addEventListener('change', () => {
        flt.sort = sortSel.value;
        drawPartners();
      });
      const filters = h('div', { class: 'filters mw-filters' }, h('div', { class: 'seg', role: 'group', 'aria-label': 'View' }, viewBtn('links', 'Links'), viewBtn('partners', 'By partner')), sel('Any interaction', 'interaction', typesHere.map((t) => [t, typeWord(t)])), sel('Any dataset', 'stage', stagesHere.map((s) => [s, s])), sel('Any age', 'band', bandsHere.map((b) => [b, b])), flt.view === 'links' ? sortSel : null, h('p', { class: 'count' }, `${fmtInt(rowsF.length)} of ${fmtInt(all.length)} links${capped ? ' (first 5,000 of more)' : ''}`));
      const chips = h('p', { class: 'mw-chips' }, [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([t, n]) => h('span', { class: 'lay-chip' }, h('span', { class: 'ln' }, typeWord(t)), h('span', { class: 'lc' }, fmtInt(n)))));
      let table;
      if (flt.view === 'links') {
        const cols = ['partner', 'interaction', 'type_basis', 'evidence', 'age', 'stage_id', 'n_records', 'n_refs', 'licence_basis'];
        const head = ['Partner', 'Type', 'Type basis', 'Evidence', 'Age', 'Dataset', 'Records', 'Refs', 'Licence'];
        table = h(
          'div',
          { class: 'tbl-scroll' },
          h(
            'table',
            { class: 'plain compact mw-table' },
            h('thead', null, h('tr', null, head.map((c, i) => h('th', { scope: 'col', class: i === 6 || i === 7 ? 'n' : '' }, c)))),
            h(
              'tbody',
              null,
              rowsF.slice(0, 500).map((r) => {
                const pl = taxonLink(r.other, r.partner || r.other);
                return h(
                  'tr',
                  null,
                  h('td', null, pl, h('span', { class: 'sub-inline' }, r.partner_rank ? ` ${r.partner_rank}` : ''), h('span', { class: 'sub-inline', title: 'the focal taxon is the first (a) or second (b) taxon of the link' }, ` · focal is ${r.focal_is_a ? 'a' : 'b'}`)),
                  h('td', null, typeWord(r.interaction)),
                  h('td', null, TB_WORD[r.type_basis] || r.type_basis || '–'),
                  h('td', null, (r.evidence || '–').replace(/_/g, ' ')),
                  h('td', { title: r.age_ma == null ? '' : fmtAge(r.age_ma) }, r.age_ma == null ? '–' : `${fmtAge(r.age_ma)} · ${ageWords(r.age_ma)}`, r.layer ? h('span', { class: 'sub-inline' }, ' ' + r.layer) : null),
                  h('td', null, setLink(app, r.stage_id)),
                  h('td', { class: 'n' }, r.n_records == null ? '–' : fmtInt(r.n_records)),
                  refsCell(r),
                  h('td', null, badge(r.licence_basis)),
                );
              }),
            ),
          ),
          rowsF.length > 500 ? h('p', { class: 'sub' }, 'The first 500 rows are shown; narrow the filters to see the rest.') : null,
        );
      } else {
        const g = new Map();
        for (const r of rowsF) {
          if (!g.has(r.other)) g.set(r.other, { other: r.other, partner: r.partner, rank: r.partner_rank, n: 0, types: new Set(), stages: new Set(), old: null, young: null });
          const x = g.get(r.other);
          x.n++;
          x.types.add(r.interaction);
          x.stages.add(r.stage_id);
          if (r.age_ma != null) {
            x.old = x.old == null ? r.age_ma : Math.max(x.old, r.age_ma);
            x.young = x.young == null ? r.age_ma : Math.min(x.young, r.age_ma);
          }
        }
        const list = [...g.values()].sort((a, b) => b.n - a.n || String(a.partner).localeCompare(String(b.partner)));
        table = h(
          'div',
          { class: 'tbl-scroll' },
          h(
            'table',
            { class: 'plain compact mw-table' },
            h('thead', null, h('tr', null, ['Partner', 'Links', 'Types', 'Datasets', 'Ages'].map((c, i) => h('th', { scope: 'col', class: i === 1 ? 'n' : '' }, c)))),
            h(
              'tbody',
              null,
              list.slice(0, 500).map((x) =>
                h(
                  'tr',
                  null,
                  h('td', null, taxonLink(x.other, x.partner || x.other), x.rank ? h('span', { class: 'sub-inline' }, ' ' + x.rank) : null),
                  h('td', { class: 'n' }, fmtInt(x.n)),
                  h('td', null, [...x.types].map(typeWord).join(', ')),
                  h('td', null, [...x.stages].slice(0, 6).map((s, i) => [i ? ', ' : null, setLink(app, s)]), x.stages.size > 6 ? ` and ${x.stages.size - 6} more` : null),
                  h('td', null, x.old == null ? '–' : x.old === x.young ? fmtAge(x.old) : `${fmtAge(x.old)} to ${fmtAge(x.young)}`),
                ),
              ),
            ),
          ),
          list.length > 500 ? h('p', { class: 'sub' }, `The first 500 of ${fmtInt(list.length)} partners are shown.`) : null,
        );
      }
      partnersEl.replaceChildren(h('h3', null, 'Partners across datasets'), filters, chips, table, h('p', { class: 'sub' }, 'Presence-only records: absence here does not imply no interaction. Predation includes generic trophic links.'));
    }

    // ---- canned and free queries ----
    const sqlBox = h('textarea', { class: 'mw-sql', rows: 8, spellcheck: 'false', 'aria-label': 'SQL query' });
    const sqlOut = h('div', { class: 'mw-out', 'aria-live': 'polite' });
    const sqlNote = h('p', { class: 'sub mw-qnote' });
    const runBtn = h('button', { type: 'button', class: 'btn primary' }, 'Run');
    async function runSql() {
      const text = sqlBox.value.trim().replace(/;+\s*$/, '');
      if (!text) return;
      sqlOut.replaceChildren(h('p', { class: 'sub' }, 'Running…'));
      const t0 = performance.now();
      try {
        const wrap = /^(select|with)\b/i.test(text);
        const { cols, rows } = await run(wrap ? `SELECT * FROM (${text}) LIMIT 501` : text);
        const shown = rows.slice(0, 500);
        sqlOut.replaceChildren(
          h('p', { class: 'sub' }, `${rows.length > 500 ? 'First 500 rows (add LIMIT or aggregate for fewer)' : fmtInt(rows.length) + (rows.length === 1 ? ' row' : ' rows')} in ${Math.round(performance.now() - t0)} ms.`),
          resultTable(cols, shown, (c, v) => (c === 'licence_basis' && v ? h('td', null, badge(v)) : c === 'stage_id' && v ? h('td', null, setLink(app, v)) : (c === 'datasets' || c === 'sets') && typeof v === 'string' && v ? setsCell(app, v) : null)),
        );
      } catch (e) {
        sqlOut.replaceChildren(h('p', { class: 'err' }, String(e.message || e)));
      }
    }
    runBtn.addEventListener('click', runSql);
    sqlBox.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') runSql();
    });
    const queries = hasIx ? [...CANNED, INTERACTIONS_QUERY] : CANNED;
    const cannedBtns = queries.map((c) => {
      const b = h('button', { type: 'button', class: 'tbtn wide', 'aria-pressed': 'false' }, c.title);
      b.addEventListener('click', () => {
        cannedBtns.forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        sqlBox.value = c.sql;
        sqlNote.textContent = c.note;
        runSql();
      });
      return b;
    });

    // ---- sources and downloads ----
    const srcWrap = h('div');
    const srcBtn = h('button', { type: 'button', class: 'linkbtn' }, `Show all ${fmtInt(sc.n)} datasets and licence terms`);
    srcBtn.addEventListener('click', async () => {
      srcBtn.remove();
      const { cols, rows } = await run('SELECT stage_id, title, citation, interaction_label, region, time_frame, basis, licence, n_taxa, n_links, source_url FROM sources ORDER BY stage_id');
      srcWrap.replaceChildren(resultTable(cols.filter((c) => c !== 'source_url'), rows, (c, v, r) => (c === 'citation' && v ? h('td', { class: 'mw-src' }, citation(v, r.source_url)) : c === 'basis' && v ? h('td', null, badge(v)) : c === 'stage_id' && v ? h('td', null, setLink(app, v)) : null)));
    });

    body.replaceChildren(
      licBar,
      h('section', { class: 'block', 'aria-labelledby': 'mw-s' }, h('h2', { id: 'mw-s' }, 'Search a taxon or group'), h('div', { class: 'mw-search' }, input, hits), card, partnersEl),
      h('section', { class: 'block', 'aria-labelledby': 'mw-q' }, h('h2', { id: 'mw-q' }, 'Queries'), h('p', { class: 'prose' }, `Tables: taxa, links, sources, stage_taxa${hasIx ? ', interactions' : ''}. Queries run locally in your browser (Ctrl+Enter to run).`), h('div', { class: 'seg mw-canned', role: 'group', 'aria-label': 'Canned queries' }, cannedBtns), sqlNote, sqlBox, h('p', null, runBtn), sqlOut),
      h(
        'section',
        { class: 'block', 'aria-labelledby': 'mw-r' },
        h('h2', { id: 'mw-r' }, 'How to read it'),
        h(
          'ul',
          { class: 'mw-how' },
          h('li', null, h('b', null, 'Identifiers. '), 'gbif:<key> for exact or synonym GBIF matches; <dataset>:<taxon> for unmatched names.'),
          h('li', null, h('b', null, 'Interaction types. '), 'Mapped to nine categories; type_basis marks direct links, generic trophic records under predation, or dataset-level context.'),
          h('li', null, h('b', null, 'Time. '), 'age_ma is the time-layer age; modern and fossil links share one table.'),
          h('li', null, h('b', null, 'Licence. '), 'licence_basis gives the source dataset\u2019s terms; CC BY-NC links are non-commercial.'),
          hasIx ? h('li', null, h('b', null, 'Unique interactions. '), 'One row per taxon pair, type and time layer across datasets; n_sources counts distinct citations (upstream reuse is not tracked).') : null,
          h('li', null, h('b', null, 'Names. '), 'Fuzzy, ambiguous and above-species names stay local and appear in review.csv.'),
        ),
      ),
      h('section', { class: 'block', 'aria-labelledby': 'mw-d' }, h('h2', { id: 'mw-d' }, 'Downloads and sources'), h('p', { class: 'prose' }, 'Cite the original sources (in sources.csv) alongside HYRAX.'), downloadList(), srcBtn, srcWrap),
    );
    sqlBox.value = CANNED[0].sql;
    sqlNote.textContent = 'Select a preset query above, or enter SQL below.';
    // `?clade=<Name>` (the figure, here and on the home page) names a group without its rank; `?group=` is the group itself.
    showClade = async (name) => {
      const g = await groups.byName(name);
      if (g) return groups.open(g);
      input.value = name;
      await search();
      input.scrollIntoView({ block: 'center' });
    };
    const mg = /(?:^|&)group=([^&]+)/.exec(query || '');
    const g = mg && parseGroup(decodeURIComponent(mg[1])); // the router has decoded the address once
    if (g) await groups.open(g);
    const mc = /(?:^|&)clade=([^&]+)/.exec(query || '');
    if (wanted || mc) await showClade(wanted || mc[1]);
    const m = /(?:^|&)taxon=([^&]+)/.exec(query || '');
    if (m) {
      await pick(decodeURIComponent(m[1]));
      card.scrollIntoView({ block: 'start' });
    }
    const qs = /(?:^|&)q=([^&]+)/.exec(query || '');
    if (qs && !m) {
      input.value = decodeURIComponent(qs[1]);
      await search();
      input.scrollIntoView({ block: 'center' });
    }
  }

  start().catch((e) => {
    if (cancelled) return;
    console.error(e);
    status.replaceChildren(h('p', { class: 'err' }, `Could not start the query engine: ${e.message || e}.`), h('p', null, h('button', { type: 'button', class: 'btn', onclick: () => renderMetaweb(root, app, query) }, 'Try again')), h('p', { class: 'prose' }, 'You can still download the tables directly:'), downloadList());
  });

  return () => {
    cancelled = true;
    stopNear();
    if (hero) hero.destroy();
    try {
      if (conn) conn.close();
      if (db) db.terminate();
    } catch {
      /* the worker is already gone */
    }
  };
}

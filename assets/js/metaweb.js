// The Metaweb page: a union index of every link in HYRAX, queried in the browser with a self-hosted DuckDB-WASM.
// The engine and its 35 MB of WebAssembly are fetched only when this page is opened, from assets/duckdb/ (no CDN).
// Everything that comes out of the tables is set as text (h() uses text nodes), and user SQL runs in the page's own sandbox.

import * as duckdb from '../duckdb/duckdb-browser.mjs?v=fce204f3d3';
import { h, fmtInt, fetchJSON, whenNear } from './util.js?v=fce204f3d3';
import { buildHero } from './hero.js?v=fce204f3d3';
import { fmtAge, ageWords } from './ics.js?v=fce204f3d3';
import { assetFor, hostedNote } from './assets.js?v=fce204f3d3';

const DATA = 'data/metaweb/';
const ENGINE = (f) => new URL('../duckdb/' + f, import.meta.url).href;

const TYPES = ['pollination', 'frugivory_seed_dispersal', 'herbivory', 'predation', 'parasitism', 'mutualism_other', 'commensalism', 'mycorrhiza', 'other'];
const TYPE_WORD = { frugivory_seed_dispersal: 'frugivory and seed dispersal', mutualism_other: 'other mutualism' };
const typeWord = (t) => TYPE_WORD[t] || (t || '–').replace(/_/g, ' ');
const BASIS_WORD = { licence: 'open licence', facts_no_licence: 'factual data, no licence', licence_nc: 'non-commercial (CC BY-NC)' };
const TB_WORD = { direct: 'direct', generic_trophic: 'generic trophic', stage_context: 'from the set\u2019s context' };

const DOWNLOADS = [
  ['taxa.csv', 'every taxon, merged or stage-local'],
  ['links.csv.gz', 'every link, compressed'],
  ['stage_taxa.csv.gz', 'each set\u2019s taxon rows with their metaweb id, compressed'],
  ['sources.csv', 'the sets: title, citation, licence and basis (cite these)'],
  ['review.csv', 'names that were not merged, listed for review'],
  ['interaction_vocabulary.csv', 'the nine types, the role of each partner (a, b) and the usual effect on it'],
  ['LICENCE.txt', 'licence of the tables'],
  ['taxa.parquet', 'taxa.csv in Parquet, as read by this page'],
  ['links.parquet', 'links.csv.gz in Parquet, as read by this page'],
  ['sources.parquet', 'sources.csv in Parquet, as read by this page'],
  ['stage_taxa.parquet', 'stage_taxa.csv.gz in Parquet, as read by this page'],
  ['interactions.parquet', 'the de-duplicated interactions (one row per pair of taxa, type and time layer, with the sources behind it)'],
];

const CANNED = [
  {
    key: 'shared',
    title: 'Species in the most sets',
    note: 'Merged species ordered by the number of sets in which they have a link.',
    sql: `SELECT accepted_name, n_link_stages AS sets_with_links, n_stages AS sets, n_links
FROM taxa
WHERE rank = 'species' AND merged
ORDER BY n_link_stages DESC, n_links DESC
LIMIT 50`,
  },
  {
    key: 'fossil',
    title: 'Fossil taxa with links',
    note: 'Taxa recorded as fossil in at least one set, oldest first.',
    sql: `SELECT accepted_name, rank, max_age_ma, n_links, stages
FROM taxa
WHERE has_fossil AND n_links > 0
ORDER BY max_age_ma DESC NULLS LAST, n_links DESC
LIMIT 100`,
  },
  {
    key: 'types',
    title: 'Links by interaction type',
    note: 'Predation includes the generic trophic links that the sources do not split (type_basis = generic_trophic).',
    sql: `SELECT interaction, type_basis, count(*) AS n_links, count(DISTINCT stage_id) AS sets
FROM links
GROUP BY ALL
ORDER BY n_links DESC`,
  },
  {
    key: 'bands',
    title: 'Interaction type by age band',
    note: 'Ages are those of the time layer of each link; a link without an age is counted as unknown.',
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
  title: 'Unique interactions (de-duplicated across sets)',
  note: 'Links are the rows of each set; records merge the rows that come from one source; unique interactions merge records of the same pair of taxa, type and time layer across sources. In 2+ sources counts the interactions with records from at least two distinct, non-predicted sources (distinct citations; shared upstream data are not detected). n_sources and the source list are in the interactions table.',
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
  return h('td', null, links(ids.slice(0, 3)), h('details', { class: 'mw-more' }, h('summary', null, `${ids.length - 3} more sets`), links(ids.slice(3))));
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
  // The interactive figure of all links, under the search and the tables; built when the reader gets near it.
  const figSlot = h('div', { class: 'mw-fig' });
  let hero = null;
  let showClade = null; // lists the links of a clade in the query box, once the engine runs
  const page = h(
    'article',
    { class: 'page metaweb' },
    h('header', { class: 'page-head' }, h('h1', null, 'Metaweb'), h('p', null, 'All recorded links across HYRAX in a single table, linking taxa across datasets on exact or synonym GBIF matches. Search for a taxon to inspect its recorded partners, query the tables with SQL, or ', h('button', { type: 'button', class: 'linkbtn', onclick: () => figSlot.scrollIntoView({ block: 'start' }) }, 'explore the figure of all links'), '.')),
    app?.index?.frozen_products?.metaweb ? h('div', { class: 'banner', role: 'note' }, h('p', null, h('strong', null, `Frozen as of ${app.index.frozen_products.metaweb.as_of}. `), app.index.frozen_products.metaweb.note)) : null,
    h(
      'div',
      { class: 'banner mw-banner' },
      h('div', null, h('p', null, h('b', null, 'Combined index of all recorded links across HYRAX. '), 'Treat this as a searchable compilation rather than an ecological network: sampling effort varies widely across studies, interaction types and time periods are pooled, and an absent pair simply means no record is included. Some pollination networks are counted twice in the totals: the mut_poll_wol_m_pl sets are also pooled by family in mut_poll_global_compilations_wol_families. Leave one of the two out before you count evidence.')),
    ),
    h('div', { class: 'mw-facts' }, 'Loading counts…'),
    status,
    body,
    figSlot,
  );
  root.replaceChildren(page);
  const stopNear = whenNear(figSlot, 300, () => {
    hero = buildHero(app, {
      controls: true,
      title: 'All links on one tree',
      framing: 'Links between families, drawn along the metatree. Filter by interaction, or bring out the few links from deep time.',
      onClade: (name) => showClade && showClade(name),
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
    status.replaceChildren(h('p', { class: 'err' }, message), h('p', { class: 'prose' }, 'The tables can still be downloaded and read with any tool that reads CSV or parquet.'), downloadList());
    factsEl.textContent = '';
  }

  const downloadList = () =>
    h(
      'ul',
      { class: 'mw-dl' },
      DOWNLOADS.filter(([f]) => hasIx || f !== 'interactions.parquet').map(([f, d]) => {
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
      unsupported('This browser cannot run the query engine of this page: it needs WebAssembly exception handling, which current Chrome, Firefox, Safari and Edge have.');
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
    const names = ['taxa', 'links', 'sources', 'stage_taxa', ...(hasIx ? ['interactions'] : [])];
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
        `${fmtInt(tc.n)} taxa and ${fmtInt(lc.n)} links from ${fmtInt(sc.n)} sets`,
        lc.inf > 0 ? `, plus ${fmtInt(lc.inf)} model-predicted GloBI links (evidence inferred_model, flagged inferred; part of no set)` : null,
        ixc ? `. Merged across sets, ${fmtInt(ixc.n)} unique interactions` : null,
        '.',
      ),
      h(
        'details',
        { class: 'summary' },
        h('summary', null, 'How taxa and links are counted'),
        h('p', null, `${fmtInt(tc.merged)} taxa are merged across sets via exact or synonym matches to accepted GBIF IDs, while ${fmtInt(tc.local)} remain local to their original set. Fuzzy and higher-rank names are never merged and are listed in `, h('a', { href: DATA + 'review.csv' }, 'review.csv'), '.', bb.length ? ` GBIF Backbone ${counts.backbone_version || ''}${counts.backbone_dataset_key ? ` (dataset key ${counts.backbone_dataset_key})` : ''}.` : null),
        ixc ? h('p', null, `Unique interactions are links of the same pair of taxa, type and time layer merged across sets. ${fmtInt(ixc.multi)} of them are supported by records from 2+ distinct sources (distinct citations, model predictions left out; shared upstream data are not detected).`) : null,
        h('p', null, 'Predation includes generic trophic links that the sources do not split (type_basis = generic_trophic).'),
      ),
    );

    // ---- licence note: every link is included (HYRAX is non-commercial research); non-commercial source terms pass through to reusers ----
    const licBar = lc.nc > 0
      ? h('div', { class: 'mw-lic' }, h('span', { class: 'sub' }, `${fmtInt(lc.nc)} links from ${fmtInt(lc.nc_sets)} ${lc.nc_sets === 1 ? 'set come' : 'sets come'} under non-commercial terms (CC BY-NC, licence_basis = licence_nc); those terms pass through to any reuse. Filter licence_basis <> 'licence_nc' to leave them out.`))
      : null;

    // ---- taxon search ----
    const input = h('input', { type: 'search', class: 'find', placeholder: 'Search a taxon by accepted or original name', 'aria-label': 'Search a taxon', autocomplete: 'off', spellcheck: 'false', role: 'combobox', 'aria-expanded': 'false', 'aria-controls': 'mw-hits' });
    const hits = h('ul', { class: 'mw-hits', id: 'mw-hits', role: 'listbox', hidden: true });
    const card = h('div', { class: 'mw-card', 'aria-live': 'polite' });
    const partnersEl = h('div', { class: 'mw-partners' });
    let token = 0;
    let timer = 0;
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
      const { rows } = await run(
        `SELECT mid, accepted_name, rank, n_links, merged, kind FROM taxa WHERE accepted_name ILIKE ? ESCAPE '\\' OR names ILIKE ? ESCAPE '\\' ORDER BY (accepted_name ILIKE ? ESCAPE '\\') DESC, n_links DESC NULLS LAST, accepted_name LIMIT 12`,
        pat,
        pat,
        pre,
      );
      if (mine !== token) return;
      hits.replaceChildren(
        ...(rows.length
          ? rows.map((r) => {
              const b = h('button', { type: 'button', role: 'option' }, h('b', null, r.accepted_name), h('span', { class: 'sub-inline' }, ` ${r.rank || ''} · ${fmtInt(r.n_links)} links${r.merged ? '' : ' · one set only'}`));
              b.addEventListener('click', () => pick(r.mid));
              return h('li', null, b);
            })
          : [h('li', { class: 'none' }, 'No taxon matches.')]),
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

    let focal = null;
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
    async function pick(mid) {
      hits.hidden = true;
      input.setAttribute('aria-expanded', 'false');
      const { rows } = await run('SELECT * FROM taxa WHERE mid = ?', mid);
      if (!rows.length) {
        card.replaceChildren(h('p', null, 'No such taxon.'));
        return;
      }
      focal = rows[0];
      input.value = focal.accepted_name;
      history.replaceState(null, '', taxonHref(mid));
      const t = focal;
      const stages = String(t.stages || '').split(';').filter(Boolean);
      const names = String(t.names || '').split('|').filter(Boolean);
      const cls = ['kingdom', 'phylum', 'class', 'order', 'family', 'genus'].map((k) => t[k]).filter(Boolean).join(' › ');
      card.replaceChildren(
        h('h2', null, t.accepted_name),
        h(
          'dl',
          { class: 'facts' },
          h('dt', null, 'Rank'),
          h('dd', null, [t.rank || '–', t.rank_source ? ` (${t.rank_source})` : null]),
          h('dt', null, 'Classification'),
          h('dd', null, cls || '–'),
          h('dt', null, 'Identity'),
          h('dd', null, t.kind === 'gbif' ? ['GBIF ', t.gbif_key ? h('a', { href: 'https://www.gbif.org/species/' + encodeURIComponent(t.gbif_key), target: '_blank', rel: 'noopener' }, String(t.gbif_key)) : null, t.merged ? ', merged across sets' : ''] : 'Local to one set (unmatched in the GBIF Backbone, so not merged across datasets)'),
          t.flag || t.review ? [h('dt', null, 'Flag'), h('dd', null, [t.flag, t.review ? ' (listed in review.csv)' : null])] : null,
          h('dt', null, 'In sets'),
          h('dd', null, stages.length ? stages.map((s, i) => [i ? ', ' : null, setLink(app, s)]) : '–', ` (${fmtInt(t.n_stages)} sets, ${fmtInt(t.n_link_stages)} with links)`),
          h('dt', null, 'Links'),
          h('dd', null, fmtInt(t.n_links)),
          t.has_fossil ? [h('dt', null, 'Fossil'), h('dd', null, `recorded as fossil${t.max_age_ma != null ? `, oldest ${fmtAge(t.max_age_ma)}` : ''}`)] : null,
          h('dt', null, 'Names in the sets'),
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
        `SELECT CASE WHEN l.a = ? THEN l.b ELSE l.a END AS other, (l.a = ?) AS focal_is_a, t.accepted_name AS partner, t.rank AS partner_rank, l.interaction, l.type_basis, l.evidence, l.layer, l.age_ma, l.stage_id, l.n_records, l.n_refs, l.licence_basis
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
        partnersEl.replaceChildren(h('h3', null, 'Partners across sets'), h('p', null, 'No link is recorded for this taxon.'));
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
      const sortSel = h('select', { 'aria-label': 'Sort' }, opt('age', 'Oldest first'), opt('partner', 'By partner'), opt('stage', 'By set'));
      sortSel.value = flt.sort;
      sortSel.addEventListener('change', () => {
        flt.sort = sortSel.value;
        drawPartners();
      });
      const filters = h('div', { class: 'filters mw-filters' }, h('div', { class: 'seg', role: 'group', 'aria-label': 'View' }, viewBtn('links', 'Links'), viewBtn('partners', 'By partner')), sel('Any interaction type', 'interaction', typesHere.map((t) => [t, typeWord(t)])), sel('Any set', 'stage', stagesHere.map((s) => [s, s])), sel('Any age', 'band', bandsHere.map((b) => [b, b])), flt.view === 'links' ? sortSel : null, h('p', { class: 'count' }, `${fmtInt(rowsF.length)} of ${fmtInt(all.length)} links${capped ? ' (first 5,000 of more)' : ''}`));
      const chips = h('p', { class: 'mw-chips' }, [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([t, n]) => h('span', { class: 'lay-chip' }, h('span', { class: 'ln' }, typeWord(t)), h('span', { class: 'lc' }, fmtInt(n)))));
      let table;
      if (flt.view === 'links') {
        const cols = ['partner', 'interaction', 'type_basis', 'evidence', 'age', 'stage_id', 'n_records', 'n_refs', 'licence_basis'];
        const head = ['Partner', 'Type', 'Type basis', 'Evidence', 'Age', 'Set', 'Records', 'Refs', 'Licence'];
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
                  h('td', { class: 'n' }, r.n_refs == null ? '–' : fmtInt(r.n_refs)),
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
            h('thead', null, h('tr', null, ['Partner', 'Links', 'Types', 'Sets', 'Ages'].map((c, i) => h('th', { scope: 'col', class: i === 1 ? 'n' : '' }, c)))),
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
      partnersEl.replaceChildren(h('h3', null, 'Partners across sets'), filters, chips, table, h('p', { class: 'sub' }, 'Presence-only records: an omitted taxon has no recorded link here, which does not imply absence of interaction. Predation includes generic trophic links.'));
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
          resultTable(cols, shown, (c, v) => (c === 'licence_basis' && v ? h('td', null, badge(v)) : c === 'stage_id' && v ? h('td', null, setLink(app, v)) : c === 'sets' && typeof v === 'string' && v ? setsCell(app, v) : null)),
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
    const srcBtn = h('button', { type: 'button', class: 'linkbtn' }, `Show the ${fmtInt(sc.n)} sets and their licence basis`);
    srcBtn.addEventListener('click', async () => {
      srcBtn.remove();
      const { cols, rows } = await run('SELECT stage_id, title, interaction_label, region, time_frame, basis, licence, n_taxa, n_links FROM sources ORDER BY stage_id');
      srcWrap.replaceChildren(resultTable(cols, rows, (c, v) => (c === 'basis' && v ? h('td', null, badge(v)) : c === 'stage_id' && v ? h('td', null, setLink(app, v)) : null)));
    });

    body.replaceChildren(
      licBar,
      h('section', { class: 'block', 'aria-labelledby': 'mw-s' }, h('h2', { id: 'mw-s' }, 'Find a taxon'), h('div', { class: 'mw-search' }, input, hits), card, partnersEl),
      h('section', { class: 'block', 'aria-labelledby': 'mw-q' }, h('h2', { id: 'mw-q' }, 'Queries'), h('p', { class: 'prose' }, `The tables are taxa, links, sources, stage_taxa${hasIx ? ' and interactions' : ''}. Pick a query, edit the SQL and run it again (Ctrl+Enter). Queries run in your browser on a downloaded copy of the tables, so nothing you run can change the published data.`), h('div', { class: 'seg mw-canned', role: 'group', 'aria-label': 'Canned queries' }, cannedBtns), sqlNote, sqlBox, h('p', null, runBtn), sqlOut),
      h(
        'section',
        { class: 'block', 'aria-labelledby': 'mw-r' },
        h('h2', { id: 'mw-r' }, 'How to read it'),
        h(
          'ul',
          { class: 'mw-how' },
          h('li', null, h('b', null, 'Identifiers. '), 'GBIF-matched taxa carry an ID of the form gbif:<key> (exact or synonym match to an accepted GBIF ID); unmatched names stay local as <set>:<taxon>.'),
          h('li', null, h('b', null, 'Interaction types. '), 'Source labels are mapped to nine standard categories. The type_basis column records whether a category comes directly from the link (direct), from a generic trophic record filed under predation, or from the dataset\u2019s overall context.'),
          h('li', null, h('b', null, 'Time. '), 'age_ma gives the age of the link\u2019s time layer rather than a dated specimen observation; present-day and fossil records share one table.'),
          h('li', null, h('b', null, 'Licence. '), 'licence_basis records the redistribution basis of the source dataset. Links under CC BY-NC may only be reused for non-commercial work with attribution.'),
          hasIx ? h('li', null, h('b', null, 'Unique interactions. '), 'The interactions table has one row per pair of taxa (concepts), interaction type and time layer, merging the records of several sets and sources: n_sources counts distinct sources (citations), n_sources_not_inferred leaves out model predictions, and sources and sets list where it comes from. Two sources are not checked for independence: one may reuse the other\u2019s data.') : null,
          h('li', null, h('b', null, 'Names. '), 'Fuzzy, ambiguous, or above-species names remain local to their dataset and are listed in review.csv.'),
        ),
      ),
      h('section', { class: 'block', 'aria-labelledby': 'mw-d' }, h('h2', { id: 'mw-d' }, 'Downloads and sources'), h('p', { class: 'prose' }, 'Please cite the original sources for any links you use (listed with URLs and licences in sources.csv), along with HYRAX itself (see About).'), downloadList(), srcBtn, srcWrap),
    );
    sqlBox.value = CANNED[0].sql;
    sqlNote.textContent = 'Pick a query above, or write your own.';
    // `?clade=<Name>`: the links of a family, order, class or phylum, grouped by the partner's family.
    showClade = async (name) => {
      const lit = name.replace(/'/g, "''");
      sqlBox.value = `WITH ends AS (
  SELECT l.b AS partner, true AS is_a, l.interaction, l.age_ma, l.stage_id FROM links l JOIN taxa t ON t.mid = l.a
  WHERE '${lit}' IN (t.family, t."order", t.class, t.phylum)
  UNION ALL
  SELECT l.a, false, l.interaction, l.age_ma, l.stage_id FROM links l JOIN taxa t ON t.mid = l.b
  WHERE '${lit}' IN (t.family, t."order", t.class, t.phylum)
)
SELECT coalesce(p.family, '(no family)') AS partner_family, count(*) AS n_links,
  count(*) FILTER (is_a) AS as_a, count(*) FILTER (NOT is_a) AS as_b,
  string_agg(DISTINCT e.interaction, ', ' ORDER BY e.interaction) AS types, max(e.age_ma) AS oldest_age_ma,
  string_agg(DISTINCT e.stage_id, ';' ORDER BY e.stage_id) AS sets
FROM ends e LEFT JOIN taxa p ON p.mid = e.partner
GROUP BY ALL
ORDER BY n_links DESC
LIMIT 200`;
      sqlNote.textContent = `Links of ${name} in the metaweb, grouped by partner family. In as_a links ${name} is the consumer, visitor, parasite or symbiont; in as_b links it is the one eaten, visited or lived on. The last column opens the sets the links come from.`;
      cannedBtns.forEach((x) => x.setAttribute('aria-pressed', 'false'));
      history.replaceState(null, '', '#/metaweb?clade=' + encodeURIComponent(name));
      await runSql();
      sqlBox.scrollIntoView({ block: 'start' });
    };
    const mc = /(?:^|&)clade=([^&]+)/.exec(query || '');
    if (mc) await showClade(mc[1]); // the router has decoded the address
    const m = /(?:^|&)taxon=([^&]+)/.exec(query || '');
    if (m) await pick(decodeURIComponent(m[1]));
    const qs = /(?:^|&)q=([^&]+)/.exec(query || '');
    if (qs && !m) {
      input.value = decodeURIComponent(qs[1]);
      await search();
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

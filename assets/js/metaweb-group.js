// Groups of the metaweb: every link of an order, a family or any other rank of the GBIF classification, folded by dataset.
// Used by metaweb.js, which owns the query engine. Taxa without a GBIF match have no classification and are in no group.

import { h, fmtInt, citation } from './util.js?v=78190663ec';
import { fmtAge } from './ics.js?v=78190663ec';

export const RANKS = ['kingdom', 'phylum', 'class', 'order', 'family', 'genus'];
const PLURAL = { phylum: 'phyla', class: 'classes', order: 'orders', family: 'families', genus: 'genera' };
const col = (rank) => `"${rank}"`; // `order` is a keyword
const lit = (v) => `'${String(v).replace(/'/g, "''")}'`;
const age = (a) => (a === 0 ? 'present' : fmtAge(a));
const ROWS = 200; // links shown per dataset
const CSV_MAX = 250000; // links; beyond it the whole table is the better download

/** The id is encoded twice because the router decodes the whole hash once before the page reads it. */
export const groupHref = (g) => '#/metaweb?group=' + encodeURIComponent(encodeURIComponent([g.kingdom, g.rank, g.name].join(':')));

export function parseGroup(text) {
  const [kingdom, rank, ...name] = text.split(':');
  return RANKS.includes(rank) && name.length ? { kingdom, rank, name: name.join(':') } : null;
}

/**
 * o.run(sql, ...params), o.db(): the engine; o.card, o.out: where a group is written; o.taxonLink, o.refsCell, o.typeWord: from the page;
 * o.onOpen(group): called before a group is drawn.
 */
export function buildGroups(o) {
  const { run, card, out } = o;
  let token = 0;

  const find = async (test, value, limit) => {
    const parts = RANKS.map((r) => `SELECT ${lit(r)} AS rank, ${col(r)} AS name, kingdom, count(*) AS n_taxa, sum(n_links) AS weight FROM taxa WHERE ${col(r)} ${test} GROUP BY ALL`);
    return (await run(`SELECT * FROM (${parts.join(' UNION ALL ')}) ORDER BY weight DESC NULLS LAST, name LIMIT ${limit}`, ...RANKS.map(() => value))).rows;
  };
  /** Groups whose name starts with `pattern` (LIKE, escaped with a backslash). */
  const search = (pattern) => find("ILIKE ? ESCAPE '\\'", pattern, 5);
  /** The group of that name with the most links, or null. */
  const byName = async (name) => (await find('= ?', name, 1))[0] || null;

  function link(g, text) {
    const a = h('a', { href: groupHref(g) }, text || g.name);
    a.addEventListener('click', (e) => {
      e.preventDefault();
      open(g);
    });
    return a;
  }

  /** `t` has the classification columns of `taxa`; ranks from `below` down are left out. */
  function lineage(t, below) {
    const ranks = RANKS.slice(0, below ? RANKS.indexOf(below) : RANKS.length).filter((r) => t[r]);
    return ranks.map((r, i) => [i ? ' \u203A ' : null, link({ rank: r, name: t[r], kingdom: t.kingdom })]);
  }

  async function open(g) {
    const mine = ++token;
    o.onOpen(g);
    history.replaceState(null, '', groupHref(g));
    card.replaceChildren(h('h2', null, g.name), h('p', { class: 'sub' }, 'Loading\u2026'));
    out.replaceChildren();
    card.scrollIntoView({ block: 'start' });

    const lower = RANKS.slice(RANKS.indexOf(g.rank) + 1);
    await run(`CREATE OR REPLACE TEMP TABLE grp AS SELECT * FROM taxa WHERE ${col(g.rank)} = ${lit(g.name)} AND kingdom = ${lit(g.kingdom)}`);
    const inGroup = 'FROM links l WHERE l.a IN (SELECT mid FROM grp) OR l.b IN (SELECT mid FROM grp)';
    const { rows } = await run(`SELECT l.stage_id, l.interaction, coalesce(l.inferred, false) AS inferred, count(*) AS n, max(l.age_ma) AS old, min(l.age_ma) AS young ${inGroup} GROUP BY ALL`);
    const [info] = (await run(`SELECT count(*) AS n, ${RANKS.map((r) => `mode(${col(r)}) AS ${col(r)}, count(${col(r)}) AS n_${r}`).join(', ')} FROM grp`)).rows;
    const [none] = (await run('SELECT count(*) AS n, count(*) FILTER (WHERE kingdom IS NULL) AS bare FROM taxa')).rows;
    // the next rank down, unless GBIF leaves it empty for most of the group (Squamata has no orders)
    const step = lower.find((r) => info['n_' + r] * 2 >= info.n) || lower[0];
    const parts = step ? (await run(`SELECT ${col(step)} AS name, count(*) AS n FROM grp WHERE ${col(step)} IS NOT NULL GROUP BY 1 ORDER BY sum(n_links) DESC NULLS LAST, 1`)).rows : [];
    if (mine !== token) return;
    if (!info.n) {
      card.replaceChildren(h('p', null, 'No such group.'));
      return;
    }

    const sets = new Map();
    for (const r of rows) {
      if (!sets.has(r.stage_id)) sets.set(r.stage_id, { id: r.stage_id, inferred: r.inferred, rows: [] });
      sets.get(r.stage_id).rows.push(r);
    }
    const total = rows.reduce((a, r) => a + r.n, 0);
    const nSets = [...sets.values()].filter((s) => !s.inferred).length;
    const some = (list) => list.map((p, i) => [i ? ', ' : null, link({ rank: step, name: p.name, kingdom: g.kingdom }), h('span', { class: 'sub-inline' }, ` ${fmtInt(p.n)}`)]);
    const above = lineage(info, g.rank);
    card.replaceChildren(
      h('h2', null, g.name),
      h(
        'dl',
        { class: 'facts' },
        h('dt', null, 'Rank'),
        h('dd', null, `${g.rank} (${fmtInt(info.n)} ${info.n === 1 ? 'taxon' : 'taxa'})`),
        above.length ? [h('dt', null, 'Classification'), h('dd', null, above)] : null,
        parts.length
          ? [h('dt', null, PLURAL[step][0].toUpperCase() + PLURAL[step].slice(1)), h('dd', null, some(parts.slice(0, 12)), parts.length > 12 ? h('details', { class: 'mw-more' }, h('summary', null, `${fmtInt(parts.length - 12)} more`), some(parts.slice(12, 400)), parts.length > 400 ? ', \u2026' : null) : null)]
          : null,
        h('dt', null, 'Links'),
        h('dd', null, total ? `${fmtInt(total)} in ${fmtInt(nSets)} ${nSets === 1 ? 'dataset' : 'datasets'}` : 'none'),
      ),
      h('p', { class: 'sub' }, `Groups follow the GBIF classification; ${fmtInt(none.bare)} of ${fmtInt(none.n)} taxa lack a GBIF match (mostly microbial sequence types) and are excluded from group queries.`),
    );
    if (total) draw(g, sets, total, inGroup);
  }

  function draw(g, sets, total, inGroup) {
    const byType = new Map();
    for (const s of sets.values()) for (const r of s.rows) byType.set(r.interaction, (byType.get(r.interaction) || 0) + r.n);
    const list = h('div', { class: 'mw-sets' });
    let type = null;
    const chips = [[null, total], ...[...byType].sort((a, b) => b[1] - a[1])].map(([t, n]) => {
      const b = h('button', { type: 'button', class: 'tbtn wide', 'aria-pressed': String(t === type) }, `${t ? o.typeWord(t) : 'All types'} ${fmtInt(n)}`);
      b.addEventListener('click', () => {
        type = t;
        chips.forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        fill();
      });
      return b;
    });
    const where = () => `(${inGroup.slice(inGroup.indexOf('WHERE') + 6)})${type ? ` AND l.interaction = ${lit(type)}` : ''}`;

    function fill() {
      const shown = [...sets.values()]
        .map((s) => ({ ...s, rows: s.rows.filter((r) => !type || r.interaction === type) }))
        .filter((s) => s.rows.length)
        .map((s) => ({ ...s, n: s.rows.reduce((a, r) => a + r.n, 0) }))
        .sort((a, b) => b.n - a.n || (a.id < b.id ? -1 : 1));
      list.replaceChildren(...shown.map(setBlock));
    }

    /** One dataset, folded; its links are read when it is opened. */
    function setBlock(s) {
      const ages = s.rows.filter((r) => r.old != null);
      const old = Math.max(...ages.map((r) => r.old));
      const young = Math.min(...ages.map((r) => r.young));
      const types = s.rows.sort((a, b) => b.n - a.n).map((r) => o.typeWord(r.interaction)).join(', ');
      const title = o.app.byId?.get(s.id)?.title;
      const body = h('div', { class: 'mw-set-body' });
      const el = h(
        'details',
        { class: 'mw-set' },
        h('summary', null, h('b', null, s.inferred ? 'Model-predicted (GloBI)' : title || s.id), h('span', { class: 'n' }, `${fmtInt(s.n)} ${s.n === 1 ? 'link' : 'links'}`), h('span', { class: 'sub-inline' }, [types, ages.length ? (old === young ? age(old) : `${age(old)} to ${age(young)}`) : null].filter(Boolean).join(' \u00B7 '))),
        body,
      );
      const cond = `${where()} AND l.stage_id = ${lit(s.id)}`;
      el.addEventListener('toggle', async () => {
        if (!el.open || body.firstChild) return;
        body.append(h('p', { class: 'sub' }, 'Loading links\u2026'));
        try {
          const { rows } = await run(
            `SELECT l.stage_id, l.refs, l.n_refs, l.a, l.b, coalesce(ta.accepted_name, ta.names) AS a_name, coalesce(tb.accepted_name, tb.names) AS b_name, l.interaction, l.evidence, l.age_ma, l.layer, l.n_records
             FROM links l LEFT JOIN taxa ta ON ta.mid = l.a LEFT JOIN taxa tb ON tb.mid = l.b WHERE ${cond} ORDER BY a_name, b_name, l.link_id LIMIT ${ROWS}`,
          );
          const [src] = (await run(`SELECT citation, source_url FROM sources WHERE stage_id = ${lit(s.id)}`)).rows;
          body.replaceChildren(linkTable(s, rows, src));
        } catch (e) {
          body.replaceChildren(h('p', { class: 'err' }, String(e.message || e)));
        }
      });
      return el;
    }

    function linkTable(s, rows, src) {
      return h(
        'div',
        null,
        s.inferred ? null : h('p', { class: 'sub' }, h('a', { href: '#/set/' + s.id }, 'Open dataset'), ` (${s.id})`),
        src && src.citation ? h('p', { class: 'sub mw-src' }, 'Source: ', citation(src.citation, src.source_url)) : null,
        h(
          'div',
          { class: 'tbl-scroll' },
          h(
            'table',
            { class: 'plain compact mw-table' },
            h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Taxon a'), h('th', { scope: 'col' }, 'Taxon b'), h('th', { scope: 'col' }, 'Type'), h('th', { scope: 'col' }, 'Evidence'), h('th', { scope: 'col' }, 'Age'), h('th', { scope: 'col', class: 'n' }, 'Records'), h('th', { scope: 'col', class: 'n' }, 'Refs'))),
            h(
              'tbody',
              null,
              rows.map((r) =>
                h(
                  'tr',
                  null,
                  h('td', null, o.taxonLink(r.a, r.a_name || r.a)),
                  h('td', null, o.taxonLink(r.b, r.b_name || r.b)),
                  h('td', null, o.typeWord(r.interaction)),
                  h('td', null, (r.evidence || '\u2013').replace(/_/g, ' ')),
                  h('td', null, r.age_ma == null ? '\u2013' : age(r.age_ma)),
                  h('td', { class: 'n' }, r.n_records == null ? '\u2013' : fmtInt(r.n_records)),
                  o.refsCell(r),
                ),
              ),
            ),
          ),
        ),
        s.n > rows.length ? h('p', { class: 'sub' }, `Showing ${fmtInt(rows.length)} of ${fmtInt(s.n)} links${total <= CSV_MAX ? ' (full set in CSV download)' : ''}.`) : null,
      );
    }

    async function download(btn) {
      const word = btn.textContent;
      btn.disabled = true;
      btn.textContent = 'Preparing\u2026';
      try {
        const db = o.db();
        await run(
          `COPY (SELECT l.link_id, l.stage_id AS dataset, l.interaction, l.interaction_raw, l.type_basis, l.a, coalesce(ta.accepted_name, ta.names) AS a_name, l.b, coalesce(tb.accepted_name, tb.names) AS b_name,
             l.a IN (SELECT mid FROM grp) AS a_in_group, l.b IN (SELECT mid FROM grp) AS b_in_group,
             l.evidence, l.certainty, l.layer, l.age_ma, l.site, l.n_records, l.n_refs, l.a_scope, l.b_scope, l.inferred, l.licence_basis
           FROM links l LEFT JOIN taxa ta ON ta.mid = l.a LEFT JOIN taxa tb ON tb.mid = l.b WHERE ${where()} ORDER BY l.link_id) TO 'group.csv' (FORMAT csv, HEADER)`,
        );
        const buf = await db.copyFileToBuffer('group.csv');
        await db.dropFile('group.csv');
        const url = URL.createObjectURL(new Blob([buf], { type: 'text/csv' }));
        h('a', { href: url, download: `hyrax-${g.name}${type ? '-' + type : ''}.csv` }).click();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
      } catch (e) {
        console.error(e);
        btn.after(h('span', { class: 'err' }, ` ${e.message || e}`));
      }
      btn.disabled = false;
      btn.textContent = word;
    }
    const save = total <= CSV_MAX ? h('button', { type: 'button', class: 'btn', onclick: () => download(save) }, 'Download CSV') : null;

    fill();
    out.replaceChildren(
      h('h3', null, 'Links by dataset'),
      ...(byType.size > 1 ? [h('div', { class: 'seg mw-canned', role: 'group', 'aria-label': 'Interaction type' }, chips)] : []),
      list,
      h('p', null, save, save ? h('span', { class: 'sub-inline' }, ' Cite the original source of each dataset used.') : 'Too large for browser export; download links.csv.gz below.'),
      h('p', { class: 'sub' }, 'Direction: a eats, visits, infects or lives on b. Links within the group are counted once; presence-only records.'),
    );
  }

  return { search, byName, open, link, lineage };
}

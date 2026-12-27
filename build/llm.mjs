#!/usr/bin/env node
// Writes the files for language models from what the site already publishes, so a caveat or a citation has one source:
//   llm/datasets.json          the general caveats, and every dataset with its own caveats and what to cite
//   llms.txt, CITATION.cff
//   skill/hyrax/references/    the code of assets/js/snippets.js, one file per language
//   llm/hyrax-skill.zip        the folder skill/hyrax/ as one download
//   node build/llm.mjs           write them
//   node build/llm.mjs --check   fail if any of them is out of date (nothing is written)
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const site = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const check = process.argv.includes('--check');
const read = (f) => fs.readFileSync(path.join(site, f));
const json = (f) => JSON.parse(read(f));

// the site's own modules decide interaction types and tree cover; loadTypes fetches, so give it the file
globalThis.fetch = async (u) => new Response(read(String(u).split('?')[0]));
const { SITE, LANGS, NEEDS, ALIGN, PAST, loaderCode, hyraxCitation } = await import('../assets/js/snippets.js');
const { loadTypes, deriveFacets, isNetwork } = await import('../assets/js/facets.js');
const { fewRefs } = await import('../assets/js/util.js');

const index = json('data/index.json');
const assets = json('data/assets.json');
const release = assets.version;
const types = await loadTypes();
const n = (x) => x.toLocaleString('en-US');
const pct = (a, b) => `${a > 0 && a / b < 0.01 ? '<1' : Math.floor((a / b) * 100)}%`;
const assetUrl = new Map(assets.assets.map((a) => [a.file, a.url]));
const cite = hyraxCitation(release);

const POOLED = 'mut_poll_global_compilations_wol_families';
const isWol = (id) => /^mut_poll_wol_m_pl_/.test(id);
const nWol = index.sets.filter((s) => isWol(s.id)).length;
// reviews filed from the curator's own account (his own, and the AI-assisted audit he ran) are not independent
const reviewedBy = (test) => index.sets.filter((s) => (s.review?.reviews || []).some((r) => r.confirmed && test(r))).length;
const nInternal = reviewedBy((r) => r.github === 'gvdr');
const nExternal = reviewedBy((r) => r.github !== 'gvdr');

const GENERAL = {
  no_record_is_not_absence: 'A pair that is not listed means "no record in HYRAX". It never means the two taxa do not interact.',
  nothing_validated: 'The data are inputs for inference. Nothing in HYRAX validates a particular ancient interaction, and a reconstruction made from it is a hypothesis.',
  uneven_sampling: 'Sampling effort differs widely between datasets, clades and time layers. Raw link counts reflect effort: do not rank taxa or regions by them without saying so.',
  not_one_network: 'The metaweb is an index of links from many studies, not an ecological network. Do not compute network metrics on it as if it were one community.',
  evidence_differs: 'Links differ in evidence. `inferred_model` links are model predictions and `expert_metaweb` links are expert judgement: neither is an observation. Say which evidence you used.',
  group_records: 'With a_scope or b_scope = "some_member" the record names a group and means at least one member of it. Never read it as a link of every species in the group.',
  generic_feeding: 'In the metaweb, links with type_basis = "generic_trophic" are feeding records that the source did not split; they are filed under predation.',
  names: 'An exact name match to a tree tip or to GBIF is not a verified identification.',
  counted_twice: `The ${nWol} mut_poll_wol_m_pl_* datasets are also pooled by family in ${POOLED}. Leave one of the two out before counting anything.`,
  overlaps: 'Datasets can share sources, so several datasets with the same link are not always independent evidence.',
  review: `${nExternal || 'No'} dataset${nExternal === 1 ? ' has' : 's have'} been reviewed by someone outside the project; ${nInternal} of ${n(index.n_sets)} were checked by the curator or by an AI-assisted audit.`,
  cite_both: 'Cite the original sources of the data you used, and HYRAX with its release. Citing only HYRAX is not enough.',
  licences: 'Terms differ by dataset: basis "licence_nc" allows non-commercial use only, and "facts_no_licence" means the source states no licence.',
};

function caveatsOf(s) {
  const out = [];
  const add = (id, text) => out.push({ id, text });
  const links = s.counts.links;
  for (const t of s.stand_in || []) add('stand_in_tree', `Tree "${t.tree_id}"${t.clade ? ` (${t.clade})` : ''} is a stand-in or derived tree${t.reason ? `: ${t.reason}` : ''}.`);
  const both = s.links_on_trees?.both;
  if (links && both != null && both / links < 0.75) add('few_taxa_on_trees', `Only ${n(both)} of ${n(links)} links (${pct(both, links)}) join two taxa that are both tree tips; the rest drop out of a tree analysis.${s.views?.family ? ' A version pooled by family is available.' : ''}`);
  if (links && s.cover !== 'both') add('tree_missing', s.cover === 'none' ? 'Neither side has a usable dated tree.' : `Only side ${s.cover === 'rows' ? 'a' : 'b'} has a usable dated tree.`);
  const inferred = s.evidence?.inferred_model;
  if (inferred) add('model_predicted', `${n(inferred)} of ${n(links)} links are model predictions, not records (evidence = "inferred_model").`);
  const expert = s.evidence?.expert_metaweb;
  if (expert) add('expert_judgement', `${n(expert)} of ${n(links)} links are expert judgement of who can interact, not observations (evidence = "expert_metaweb").`);
  if (s.linkAges.some((a) => a > 0)) add('past_layers', 'Past layers are sparse and shaped by preservation: a pair missing from the past is not evidence that it was absent.');
  if (isWol(s.id)) {
    add('counted_twice', `Also pooled by family in ${POOLED}: do not count both.`);
    add('names_not_verified', 'Some taxa written as species are recorded by Web of Life at genus or family resolution: see wol_resolution in taxa.csv and the README.');
  }
  if (s.id === POOLED) add('counted_twice', `Includes the ${nWol} networks published here as mut_poll_wol_m_pl_*: do not count both.`);
  const top = (s.overlaps?.top || []).filter((o) => o.shared_interactions > 0);
  if (top.length) add('overlaps', `Shares interactions with ${top.map((o) => `${o.id} (${n(o.shared_interactions)})`).join(', ')}${s.overlaps.n_sets > top.length ? ' and others' : ''}: not independent evidence without checking the sources.`);
  if (s.has_grafted) add('grafted_trees', 'Grafted trees are for sensitivity checks only; use the published tree for the main analysis.');
  if (fewRefs(s.quality)) add('few_references', 'Few references are listed, so the sampling score is inflated.');
  if (s.basis === 'licence_nc') add('non_commercial', 'Non-commercial use only, with attribution.');
  return out;
}

const datasets = index.sets.map((s) => {
  const title = s.title; // the source's own form; deriveFacets rewrites it for display
  deriveFacets(s, types);
  const asset = assetUrl.get(s.download?.split('/').pop());
  return {
    id: s.id,
    title,
    kind: s.kind,
    interactions: s.types,
    sides: s.sides,
    region: s.region,
    taxa: s.counts.taxa,
    links: s.counts.links,
    layers: s.layers.map((l) => ({ layer: l.layer, age_ma: l.age_ma, links: l.n_links })),
    evidence: s.evidence,
    trees: isNetwork(s) ? s.cover : 'reference tree',
    links_with_both_tips: s.links_on_trees?.both ?? null,
    scores: { phylogeny: s.quality?.phylo_score ?? null, sampling: s.quality?.sampling_score ?? null },
    page: `${SITE}#/set/${s.id}`,
    download: asset || SITE + s.download,
    licence: s.licence,
    basis: s.basis,
    cite: { original: s.citation, source_url: s.source_url, hyrax: cite },
    caveats: caveatsOf(s),
  };
});

// one dataset per line: readable in a diff, small on the wire
const datasetsJson = `{\n"release": ${JSON.stringify(release)},\n"site": ${JSON.stringify(SITE)},\n"cite_hyrax": ${JSON.stringify(cite)},\n"caveats": ${JSON.stringify(GENERAL, null, 1)},\n"datasets": [\n${datasets.map((d) => JSON.stringify(d)).join(',\n')}\n]\n}\n`;

const nets = datasets.filter((d) => d.trees !== 'reference tree');
const totalLinks = nets.reduce((a, d) => a + d.links, 0);
const llms = `# HYRAX

> A curated collection of species-interaction datasets with dated phylogenies: ${nets.length} networks and ${datasets.length - nets.length} reference trees, ${n(totalLinks)} links, some with historical, Pleistocene or fossil layers. Release ${release}.

Static files, no server and no key. Every address below can be fetched directly, and DuckDB can query the Parquet files remotely.

## Rules for answers

${Object.values(GENERAL).map((t) => `- ${t}`).join('\n')}

End every answer that uses the data with both citations: the original source of each dataset used (\`cite.original\`), and HYRAX:

    ${cite}

## Data

- [All datasets, with caveats and citations](${SITE}llm/datasets.json): start here. One entry per dataset, with counts, layers, evidence, download address, \`caveats\` and \`cite\`.
- One dataset: \`${SITE}data/download/<id>.zip\` holds links.csv, taxa.csv, trees.csv, trees/, README.md, CITATION.txt and LICENCE.txt.
- [All links, one row per link](${SITE}data/metaweb/links.parquet), [taxa](${SITE}data/metaweb/taxa.parquet), [sources, one row per dataset with its citation](${SITE}data/metaweb/sources.parquet), [unique interactions across datasets](${SITE}data/metaweb/interactions.parquet)
- [Interaction types and the role of each side](${SITE}data/metaweb/interaction_vocabulary.csv): links always read a to b, so a eats, visits, infects or lives on b.

## Code

- [R](${SITE}skill/hyrax/references/r.md), [Python](${SITE}skill/hyrax/references/python.md), [Julia](${SITE}skill/hyrax/references/julia.md): download, read, align with the trees, cite
- [SQL](${SITE}skill/hyrax/references/sql.md): query the metaweb with DuckDB

## Skill

- [Instructions for coding assistants](${SITE}skill/hyrax/SKILL.md), or [the whole skill as a zip](${SITE}llm/hyrax-skill.zip)

## Optional

- [Guide for people](${SITE}#/guide)
- [Report an error](https://github.com/gvdr/hyrax-data/issues/new?template=data-error.yml)
`;

const day = /^data-(\d{4})(\d\d)(\d\d)/.exec(release);
const cff = `cff-version: 1.2.0
message: Cite HYRAX with the release you used, and always cite the original sources of the datasets as well (CITATION.txt in every download).
type: dataset
title: "HYRAX: species-interaction datasets with dated phylogenies"
authors:
  - family-names: Dalla Riva
    given-names: Giulio Valentino
    website: https://gvdallariva.net
version: ${release}
${day ? `date-released: "${day[1]}-${day[2]}-${day[3]}"\n` : ''}url: ${SITE}
repository-code: https://github.com/gvdr/hyrax-data
`;

const EXAMPLE = datasets.find((d) => d.id === 'birds_plants');
const FILE = { r: 'r', py: 'python', jl: 'julia' };
const FENCE = { r: 'r', py: 'python', jl: 'julia' };
const block = (l, code) => `\`\`\`${FENCE[l]}\n${code}\n\`\`\``;
const langDoc = ([l, name]) => `# HYRAX in ${name}

Written by build/llm.mjs from the code on the site. Run on the published \`birds_plants\` download of ${release}.

Install once: ${'`'}${NEEDS[l]}${'`'}

## Download, read and cite one dataset

For another dataset, replace the id and the address (\`download\` in datasets.json). Keep the last lines: they print what to cite.

${block(l, loaderCode(l, EXAMPLE.id, EXAMPLE.download, release))}

## One time layer as a matrix, in the order of the two trees

Tree ids differ between datasets: read them in trees.csv. In a food web every taxon has side "web": use one lookup and one tree for both axes. Report how many taxa drop out for want of a tip.

${block(l, ALIGN[l])}

## Links of a past layer

Layer names are in layers.csv, where present, and in the \`layer\` column. A pair missing from a past layer is not evidence of absence.

${block(l, PAST[l])}
`;

const files = new Map([
  ['llm/datasets.json', datasetsJson],
  ['llms.txt', llms],
  ['CITATION.cff', cff],
  ...LANGS.map((l) => [`skill/hyrax/references/${FILE[l[0]]}.md`, langDoc(l)]),
]);

/** A zip with fixed dates, so the same files always give the same bytes. */
function zip(entries) {
  const parts = [];
  const central = [];
  let at = 0;
  for (const [name, data] of entries) {
    const nm = Buffer.from(name);
    const body = zlib.deflateRawSync(data, { level: 9 });
    const head = Buffer.alloc(26);
    head.writeUInt16LE(20, 0); // version needed
    head.writeUInt16LE(0x0800, 2); // names are UTF-8
    head.writeUInt16LE(8, 4); // deflate
    head.writeUInt16LE(0, 6);
    head.writeUInt16LE(0x21, 8); // 1980-01-01
    head.writeUInt32LE(zlib.crc32(data), 10);
    head.writeUInt32LE(body.length, 14);
    head.writeUInt32LE(data.length, 18);
    head.writeUInt16LE(nm.length, 22);
    parts.push(Buffer.from('PK\x03\x04', 'latin1'), head, nm, body);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE((0o100644 << 16) >>> 0, 6);
    tail.writeUInt32LE(at, 10);
    central.push(Buffer.from('PK\x01\x02\x14\x03', 'latin1'), head, tail, nm);
    at += 4 + 26 + nm.length + body.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(18);
  end.writeUInt16LE(entries.length, 4);
  end.writeUInt16LE(entries.length, 6);
  end.writeUInt32LE(dir.length, 8);
  end.writeUInt32LE(at, 12);
  return Buffer.concat([...parts, dir, Buffer.from('PK\x05\x06', 'latin1'), end]);
}
const walk = (d) => fs.readdirSync(path.join(site, d), { withFileTypes: true }).flatMap((e) => (e.name === '__pycache__' ? [] : e.isDirectory() ? walk(`${d}/${e.name}`) : [`${d}/${e.name}`]));
const members = [...new Set([...walk('skill/hyrax'), ...[...files.keys()].filter((f) => f.startsWith('skill/'))])].sort();
files.set('llm/hyrax-skill.zip', zip(members.map((f) => [f.replace(/^skill\//, ''), files.has(f) ? Buffer.from(files.get(f)) : read(f)])));

const stale = [...files].filter(([f, body]) => !fs.existsSync(path.join(site, f)) || !read(f).equals(Buffer.from(body)));
if (check) {
  if (stale.length) {
    console.error(`out of date, run node build/llm.mjs: ${stale.map(([f]) => f).join(', ')}`);
    process.exit(1);
  }
  console.log(`llm ok: ${files.size} files, ${release}`);
} else {
  for (const [f, body] of stale) {
    fs.mkdirSync(path.dirname(path.join(site, f)), { recursive: true });
    fs.writeFileSync(path.join(site, f), body);
  }
  console.log(`llm: ${stale.length} of ${files.size} files changed, ${release}`);
}

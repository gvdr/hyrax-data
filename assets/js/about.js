import { h, hyraxFigure, fmtInt } from './util.js?v=d740d053a4';
import { renderProse, DOI } from './prose.js?v=d740d053a4';
import { setsHref, isNetwork, timeOk } from './facets.js?v=d740d053a4';

const ELEFANT_URL = 'https://www.nature.com/articles/s41559-026-03235-7';
const ext = (href, text) => h('a', { href, rel: 'noopener', target: '_blank' }, text);
const REPO_URL = 'https://github.com/gvdr/hyrax-data';

export function renderAbout(root, app, query) {
  const idx = app.index;
  const sets = app.sets;
  const nets = sets.filter(isNetwork);
  const multi = nets.filter((s) => timeOk('multi', s));
  const deep = sets.filter((s) => s.oldest != null && s.oldest > 2.58);
  const scored = sets.filter((s) => s.scored);

  const sections = new Map();
  const section = (id, title, ...body) => sections.set(id, [id, title, ...body]);

  section(
    'question',
    'About HYRAX',
    h('p', null, 'DAT HYRAX (DATed pHYlogenies and Records of Ancient and eXtant interactions) is a curated collection of species-interaction datasets paired with dated phylogenies, including historical, Holocene, Pleistocene and older fossil layers.'),
    h('p', { class: 'frame' }, h('b', null, 'These datasets are inputs for inference; '), 'nothing here validates a particular ancient interaction. Quality scores summarise support and sampling of the inputs.'),
    h('p', null, 'See ', h('a', { href: '#/guide' }, 'Use the data'), ' to get started.'),
  );

  section(
    'time',
    'Why past layers matter',
    h('p', null, `Multi-time datasets place modern and historical or fossil links side by side on phylogenies with dated tips. ${fmtInt(multi.length)} of ${fmtInt(nets.length)} networks span multiple time layers, and ${fmtInt(deep.length)} contain links older than the Quaternary.`),
    h('p', null, 'Evidence labels (direct observation, gut contents, coprolites, aDNA, pollen loads, trace fossils, literature compilations, expert metawebs, model predictions) stay on every link so analyses can filter by strength. The ', h('a', { href: setsHref({ view: 'timeline' }) }, 'timeline'), ' orders datasets by oldest link layer on a log scale with ICS period colours.'),
  );

  section(
    'elefant',
    'Two hyraxes and an ELEFANT',
    hyraxFigure([
      'The orange rings mark the two hyrax species and the dark dot marks the African elephant in the dated ',
      h('a', { href: '#/set/serengeti' }, 'Serengeti phylogeny and food web'),
      ' (161 species, 592 links). Branch colours show geological periods. ',
      h('a', { href: 'https://commons.wikimedia.org/wiki/File:Rock_hyrax_Serengeti_National_Park.jpg', rel: 'noopener', target: '_blank' }, 'Naturedata photographed this rock hyrax'),
      ' (', h('i', null, 'Procavia capensis'), ') in Serengeti National Park in 2008 (CC0).',
    ]),
    h('p', null, 'The question behind HYRAX goes back to 2012, to the curator\u2019s PhD project: can present-day food webs, read together with the phylogenies of their species, tell us who ate whom in the past? The hyraxes come from there. On a map of feeding roles in the Serengeti, its two hyrax species sit next to the African elephant, their closest relative in that food web (', ext('https://stoufferlab.org/pdfs/Dalla-Riva-2016-Oikos-125-446.pdf', 'Dalla Riva and Stouffer 2016'), ').'),
    h('p', null, 'The same idea, placing the latent traits of a network on a phylogeny, was later used to predict the food web of Canadian mammals from the European one (', ext('https://besjournals.onlinelibrary.wiley.com/doi/10.1111/2041-210X.13835', 'Strydom et al. 2022'), '). In 2026, Perez-Lamarque and colleagues published ', ext(ELEFANT_URL, 'ELEFANT'), ', a method that reconstructs ancestral networks from a present-day network and two dated trees. Its four networks are in the collection under their own name (', h('code', null, 'elefant_*'), ').'),
    h('p', null, 'The longer story: ', ext('https://www.gvdallariva.net/blog/from-two-hyraxes-to-an-elefant', 'from two hyraxes to an ELEFANT'), '.'),
    h('p', null, 'The collection addresses a bottleneck noted by Benoit Perez-Lamarque: finding \u201Crobust, well-sampled phylogenies of 2 interacting clades\u201D, gathering open datasets and scoring both halves.'),
  );

  section(
    'built',
    'How the datasets are built',
    h('p', null, 'Each dataset follows a common schema of CSV tables (taxa, links, references, trees, layers) and Newick trees, exported directly to this site.'),
    h('ul', null,
      h('li', null, h('b', null, 'Trees. '), 'Rooted with branch lengths in Myr; trees with fossil tips are non-ultrametric. Source posteriors are kept alongside the reference tree (MCC or published summary).'),
      h('li', null, h('b', null, 'Unplaced taxa. '), 'Taxa without a matching tip stay in the tables and appear below the tree in figures.'),
      h('li', null, h('b', null, 'Stand-in trees. '), 'Constructed or adapted trees (local UPGMA clock, rescaled tree, re-dated topology) are flagged on the dataset page with the reason.'),
    ),
    h('p', null, h('b', null, 'Pending datasets. '), 'The ', h('a', { href: '#/catalogue?waiting=any' }, 'candidate list'), ' tracks studies waiting for source files (Dryad login, paywall, author request or undeposited tables).'),
  );

  const nBasis = (b) => sets.filter((s) => s.basis === b).length;
  const hasBasis = sets.some((s) => s.basis);
  section(
    'licences',
    'Data and licences',
    h('p', null, `Full data are published for ${fmtInt(idx.n_open)} of ${fmtInt(idx.n_sets)} datasets, with redistribution basis listed on each dataset page:`),
    h('ul', null,
      h('li', null, h('b', null, 'Open licence. '), `Permitted by the source licence${hasBasis ? ` (${fmtInt(nBasis('licence'))} datasets)` : ''}, carried over unchanged.`),
      h('li', null, h('b', null, 'Non-commercial. '), `CC BY-NC${hasBasis ? ` (${fmtInt(nBasis('licence_nc'))} datasets)` : ''}: non-commercial reuse with attribution.`),
      h('li', null, h('b', null, 'Factual data (no licence stated). '), `Shared as factual records with source attribution${hasBasis ? ` (${fmtInt(nBasis('facts_no_licence'))} datasets)` : ''}.`),
      !hasBasis || nBasis('restricted') ? h('li', null, h('b', null, 'Restricted. '), `Redistribution restricted by source${hasBasis ? ` (${fmtInt(nBasis('restricted'))} datasets)` : ''}; only metadata, counts, scores and source links appear.`) : null,
    ),
    h('p', { class: 'rule' }, h('b', null, 'Takedown. '), 'Rights-holders can request removal via ', h('a', { href: REPO_URL + '/issues', rel: 'noopener', target: '_blank' }, 'a repository issue'), '; requests are handled promptly. Automated export checks prevent restricted records from leaking into public files.'),
  );

  section(
    'trees',
    'How trees are assembled',
    h('p', null, 'Datasets with a genus-collapsed view open on it by default; all others open on the published tree. Grafted and taxon trees are opt-in. Full rules are in the ', h('a', { href: 'methods/grafting-review.md' }, 'grafting review'), '.'),
    h('ul', null,
      h('li', null, h('b', null, 'Published trees. '), 'Authors\u2019 phylogeny and posterior kept intact.'),
      h('li', null, h('b', null, 'Node placement. '), 'Coarse taxa (genus, family, stem or MRCA) hang as dashed, hollow-ended fans at their node with no imputed tip position.'),
      h('li', null, h('b', null, 'Genus collapse. '), 'Published tree pruned to one tip per monophyletic genus (no imputation), shared by member taxa.'),
      h('li', null, h('b', null, 'Taxonomic addition. '), 'Published pre-imputed posteriors where available (BirdTree, Upham et al. 2019, Fish Tree of Life), or TACT (', DOI('10.1093/sysbio/syz081', 'Chang, Rabosky & Alfaro 2020'), ') across ≥100 seeded draws (crown-capture probability 0.8, pinned backbone). Stored separately as ', h('code', null, '*_grafted'), ' with dashed branches; missing genera are not grafted.'),
      h('li', null, h('b', null, 'Taxon trees. '), 'PBDB classification trees built with paleotree (', DOI('10.1111/j.2041-210X.2012.00223.x', 'Bapst 2012'), ') for Cambrian assemblages. Node ages are first-appearance bounds and ranks are not comparable across phyla.'),
      h('li', null, h('b', null, 'Clade grafts. '), 'Dated clade phylogenies (e.g. Paterson et al. 2019 for trilobites) replace their scaffold inside a taxon tree and draw solid.'),
    ),
    h('p', null, h('b', null, 'Validation. '), 'Known tips are held out and re-grafted to measure age and topological error by rank (graft_validation.csv); non-exact matches go to graft_review.csv; grafted tips count as stand-ins in the phylogeny score.'),
    h('p', { class: 'frame' }, h('b', null, 'Grafted trees are for sensitivity checks only. '), DOI('10.1111/evo.12817', 'Rabosky 2015'), ' showed taxonomic imputation biases evolutionary rates. Run main analyses on published or genus-collapsed trees. See ', h('a', { href: '#/guide?tree-choice' }, 'Which tree to use'), ' and the ', h('a', { href: 'methods/samemask-README.md' }, 'same-mask simulation'), '.'),
    h('p', { class: 'sub' }, 'Sources: ', DOI('10.1093/sysbio/syz081', 'Chang et al. 2020 (TACT)'), ' · ', DOI('10.1111/evo.12817', 'Rabosky 2015'), ' · ', DOI('10.1371/journal.pbio.3000494', 'Upham et al. 2019'), ' · ', DOI('10.1038/nature11631', 'Jetz et al. 2012'), ' · ', DOI('10.1038/s41586-018-0273-1', 'Rabosky et al. 2018'), ' · ', DOI('10.1111/j.2041-210X.2012.00223.x', 'Bapst 2012'), ' · ', DOI('10.1666/13033', 'Bapst 2014'), ' · ', DOI('10.1126/science.1206375', 'Erwin et al. 2011'), ' · ', DOI('10.1093/sysbio/syv015', 'Soul & Friedman 2015'), ' · ', DOI('10.1111/j.2041-210X.2011.00103.x', 'Kuhn et al. 2011'), ' · ', DOI('10.1890/11-1360.1', 'Davies et al. 2012'), ' · ', DOI('10.1101/2025.10.08.681159', 'ELEFANT preprint'), '.'),
  );

  section(
    'quality',
    'How quality is scored',
    h('p', null, 'The ', h('a', { href: setsHref({ view: 'quality' }) }, 'quality plot'), ' scores datasets on two 0\u20131 axes:'),
    h('ul', null,
      h('li', null, h('b', null, 'Phylogeny robustness. '), 'Mean posterior clade support combined with share of non-stand-in tips.'),
      h('li', null, h('b', null, 'Sampling completeness. '), 'Estimated link completeness, singleton share and effort\u2013degree correlation.'),
    ),
    h('p', null, `A score is withheld when its primary component (posterior support or completeness estimate) is missing. These are screening summaries only; ${fmtInt(scored.length)} of ${fmtInt(idx.n_sets)} datasets currently have both scores.`),
  );

  section(
    'metaweb',
    'The metaweb',
    h('p', null, 'The ', h('a', { href: '#/metaweb' }, 'Metaweb'), ' indexes all HYRAX links in one searchable table, merging taxa across datasets on exact or synonym GBIF matches (fuzzy and above-species names stay local). Because effort, interaction types and ages are pooled, treat it as a combined index—missing pairs only mean no record is included. Queries run locally via DuckDB-WASM.'),
  );

  section(
    'metatree',
    'The metatree',
    h('p', null, 'The ', h('a', { href: '#/metatree' }, 'Metatree'), ' joins HYRAX\u2019s published clade chronograms on one time axis, keeping each clade intact and dating deeper joins by secondary calibration. Built for cross-clade comparisons, with full validation tables and downloads on its page.'),
  );

  section(
    'review',
    'How datasets are reviewed',
    h('p', null, 'Anyone can check a dataset against its original source using ', h('a', { href: REPO_URL + '/blob/main/REVIEWING.md', rel: 'noopener', target: '_blank' }, 'REVIEWING.md'), ' and submit a review from the dataset page (under Review). Once confirmed by the maintainer, the reviewer is credited by name and ORCID. Use Report an error for individual issues; review status can be filtered under More options on the ', h('a', { href: setsHref({ cols: 'all' }) }, 'Datasets page'), '.'),
    h('p', null, 'Methodological documents live on the ', h('a', { href: 'methods/' }, 'methods page'), '.'),
  );

  section(
    'who',
    'Who',
    h('p', null, 'HYRAX is curated by ', h('a', { href: 'https://gvdallariva.net', rel: 'noopener', target: '_blank' }, 'Giulio Valentino Dalla Riva'), '. Site code is MIT-licensed; each dataset keeps its own licence.'),
    h('p', null, h('b', null, 'Collection citation: '), 'Dalla Riva GV (2026) HYRAX: species-interaction datasets with dated phylogenies. ', h('a', { href: 'https://gvdr.github.io/hyrax-data/', rel: 'noopener', target: '_blank' }, 'https://gvdr.github.io/hyrax-data/'), '.'),
  );

  section(
    'cite',
    'How to cite and report errors',
    h('p', null, 'Cite the original sources for every dataset you use (full citations, links and a Copy citation button appear on each dataset page), along with ', h('a', { href: REPO_URL, rel: 'noopener', target: '_blank' }, 'gvdr/hyrax-data'), '.'),
    h('p', null, 'To report an error in a link, taxon, licence or tree, ', h('a', { href: REPO_URL + '/issues', rel: 'noopener', target: '_blank' }, 'open an issue'), ' with the dataset ID.'),
  );

  const pick = (...ids) => ids.map((id) => sections.get(id));
  return renderProse(
    root,
    [
      ['The collection', pick('question', 'time', 'elefant', 'who')],
      ['Terms and credit', pick('licences', 'cite')],
      ['Methods', pick('built', 'trees', 'quality', 'metaweb', 'metatree', 'review')],
    ],
    query,
  );
}

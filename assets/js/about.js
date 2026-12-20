import { h, fmtInt } from './util.js?v=73a193c781';

const ELEFANT_URL = 'https://www.nature.com/articles/s41559-026-03235-7';
const REPO_URL = 'https://github.com/gvdr/hyrax-data';

const DOI = (doi, text) => h('a', { href: 'https://doi.org/' + doi, rel: 'noopener', target: '_blank' }, text);

export function renderAbout(root, app, query) {
  const idx = app.index;
  const sets = app.sets;
  const multi = sets.filter((s) => s.layers.length > 1);
  const deep = sets.filter((s) => s.oldest != null && s.oldest > 2.58);
  const scored = sets.filter((s) => s.scored);

  const sections = [];
  const section = (id, title, ...body) => {
    const sec = h('section', { class: 'prose-sec', id: 'about-' + id, 'aria-labelledby': 'h-' + id }, h('h2', { id: 'h-' + id }, title), ...body);
    sections.push([id, title, sec]);
    return sec;
  };

  const qSec = h(
    'section',
    { class: 'prose-sec', id: 'about-question', 'aria-labelledby': 'h-question' },
    h('h1', { id: 'h-question', class: 'lead' }, 'How much can present-day interaction networks plus dated phylogenies say about past interactions?'),
    h('p', null, 'HYRAX (Harmonised phYlogenies and Records of Ancient and eXtant interactions) is a curated collection of species interaction sets. Each set pairs links with dated trees for the interacting clades. Some sets carry several time layers: fossil, Pleistocene, Holocene, historical and present.'),
    h('p', { class: 'frame' }, h('b', null, 'These are inputs, not validated ancient interactions. '), 'Nothing on this site shows that a past interaction is established. The sets are material for inference, and the quality view shows how far each one can serve as input.'),
  );
  sections.push(['question', 'The question', qSec]);

  section(
    'time',
    'Why sets with several time layers matter',
    h('p', null, 'A present-day network says nothing by itself about what happened before. A method that reconstructs past interactions from present ones can only be judged when something is known about the past. Multi-time sets put the two side by side: links tagged by the layer of their evidence, and trees whose tips can sit at different ages.'),
    h('p', null, `${fmtInt(multi.length)} of the ${fmtInt(idx.n_sets)} sets here have more than one layer, and ${fmtInt(deep.length)} reach back beyond the Quaternary. Evidence ranges from direct observation and gut contents to coprolites, ancient DNA, pollen loads, traces, literature compilations, expert metawebs and model inference. Each link keeps its evidence type, so a set can be read at its strongest evidence only.`),
    h('p', null, 'This is why the site starts from time. The ruler at the top of the overview places every set at the age of its oldest layer, on a log scale from the Cambrian to the present, in the colours of the ICS chronostratigraphic chart. A set that only reaches the present sits at the right edge; a fossil assemblage sits far to the left.'),
  );

  section(
    'elefant',
    'ELEFANT, the method behind it',
    h('p', null, 'HYRAX is inspired by ', h('a', { href: ELEFANT_URL, rel: 'noopener', target: '_blank' }, 'ELEFANT'), ', a published method that reconstructs ancestral interactions from one contemporary bipartite interaction matrix plus two dated phylogenies. The name ELEFANT, its input layout (a network table with one tree per interacting clade) and its four input sets belong to its authors, and are kept as they are.'),
    h('p', null, 'HYRAX runs exploratory tests in that spirit. They simplify the observation and reconstruction models and omit parts of the published pipeline, including augmentation. They cannot validate particular ancient interactions.'),
    h('p', null, 'The reason for building a collection is a limitation the ELEFANT authors named themselves. Benoit Perez-Lamarque\u2019s remark is that the bottleneck is finding \u201Crobust, well-sampled phylogenies of 2 interacting clades\u201D. HYRAX gathers more such inputs from open sources and puts numbers on both halves of that phrase. The four ELEFANT input sets appear in the collection under their own names (',
      h('code', null, 'elefant_*'), '); each set page says on what basis its data are shared.'),
  );

  section(
    'built',
    'How the sets are built',
    h('p', null, 'Every set is built into a folder of plain tables and Newick trees under one store contract. The tables list the taxa (with the tree tip each one sits on, or none), the links (each with its time layer, evidence type and, where the source allows, the number of records and independent references), the references, the trees and the layers. The site reads an export of that store.'),
    h('ul', null,
      h('li', null, h('b', null, 'Trees. '), 'Rooted, with branch lengths in Myr. A tree need not be ultrametric: fossil tips are not. Phylogenetic uncertainty is kept. Each tree has a reference tree and, whenever the source has one, a posterior sample in the download. A set page says how the reference tree was chosen (for example the MCC tree of a posterior, or the published tree).'),
      h('li', null, h('b', null, 'Unplaced taxa. '), 'Taxa that cannot be given a tip are kept and drawn after the tree, because the store records what exists, not only what an export can use.'),
      h('li', null, h('b', null, 'Stand-in trees. '), 'Some trees are stand-ins: a clock tree built here, a rescaled tree, a topology re-dated on chosen calibrations. The store names them, and the set page flags each one with its reason. Trees whose tips are families, or that hold only extant tips, get a plain note beside the tree.'),
    ),
    h('p', null, h('b', null, 'Sets waiting for data. '), 'The catalogue marks candidates whose data must still be recovered: a download from Dryad that needs a login, a paper behind a publisher wall, data that only the authors can send, or a table that was never deposited. These sets will be added when their data are recovered.'),
  );

  const nBasis = (b) => sets.filter((s) => s.basis === b).length;
  const hasBasis = sets.some((s) => s.basis);
  section(
    'licences',
    'Data and licences',
    h('p', null, `Full data (taxa, links, trees and the download) are published for ${fmtInt(idx.n_open)} of the ${fmtInt(idx.n_sets)} sets. Each set page says on what basis. ${hasBasis && !nBasis('restricted') ? 'There are three:' : 'They are:'}`),
    h('ul', null,
      h('li', null, h('b', null, 'An open licence. '), `The source licence allows redistribution${hasBasis ? ` (${fmtInt(nBasis('licence'))} sets)` : ''}. The set keeps that licence.`),
      h('li', null, h('b', null, 'A non-commercial licence. '), `The source licence is CC BY-NC${hasBasis ? ` (${fmtInt(nBasis('licence_nc'))} sets)` : ''}. The data are free to reuse for non-commercial work, with attribution, and the set keeps that licence.`),
      h('li', null, h('b', null, 'Factual data, no licence stated. '), `The source states no licence. The set is redistributed as factual data (who interacts with whom, and where taxa sit in a tree), and the set page and the download carry its citation${hasBasis ? ` (${fmtInt(nBasis('facts_no_licence'))} sets)` : ''}. Cite the source.`),
      !hasBasis || nBasis('restricted') ? h('li', null, h('b', null, 'Restricted. '), `The source restricts redistribution${hasBasis ? ` (${fmtInt(nBasis('restricted'))} sets)` : ''}. These sets appear with metadata, counts, quality scores, layer names and ages, and a link to the source, and the page says why nothing more is shown.`) : null,
    ),
    h('p', { class: 'rule' }, h('b', null, 'Takedown. '), 'Rights-holders who want a set removed can ask through ', h('a', { href: REPO_URL + '/issues', rel: 'noopener', target: '_blank' }, 'an issue in the repository'), '. Requests are honoured. The export script checks the rule with assertions every time it runs, including that no taxon name of a restricted set turns up in a published one.'),
  );

  section(
    'trees',
    'How trees are assembled',
    h('p', null, 'A tree on this site is one of five things. The set page says which. A set opens on its genus-collapsed view where it has one, and on the published tree otherwise; grafted and taxon trees are always opt-in. This section follows the HYRAX grafting review (', h('code', null, 'datasets/methods/grafting-review.md'), '), which collects the evidence behind each choice.'),
    h('ul', null,
      h('li', null, h('b', null, 'Published trees. '), 'The tree and its posterior sample as the authors released them, never replaced or edited. A taxon\u2019s tip in the data table is always a tip of a published tree.'),
      h('li', null, h('b', null, 'Node placement. '), 'A taxon that the source resolved only to a clade (a genus, a family, or a stem or ancestor position) has no tip. It is not given one. The figure draws it as a short fan of dashed, hollow-ended branches hanging from the node where it was placed, so that no position inside the clade is implied. Its row or column in the matrix sits beside that node. Nothing is imputed.'),
      h('li', null, h('b', null, 'Genus collapse. '), 'Where species are missing from genera that the tree samples, the published tree can be cut at genus: one tip per genus, and the taxa of that genus share it. This is the genus-level convention of rtrees and V.PhyloMaker. Nothing is imputed: every genus tip is the published tree\u2019s own lineage, and each genus is checked for monophyly in the published tree before it is cut. A set that has a genus-collapsed view opens on it, and the species tree is the other choice. Genus tips are drawn as ordinary solid tips, and their tooltips say they are the published tree cut at its stem.'),
      h('li', null, h('b', null, 'Taxonomic addition. '), 'For modern species missing from genera that the tree samples, the site uses a published pre-imputed set where one exists (BirdTree, Upham et al. 2019 for mammals, the Fish Tree of Life), always beside its sequenced-only version. Otherwise it runs TACT (', DOI('10.1093/sysbio/syz081', 'Chang, Rabosky & Alfaro 2020'), ') with 100 or more seeded samples paired to the posterior samples of the backbone, a crown-capture probability of 0.8 and one taxonomy from a pinned backbone. The result is a separate tree, named like the published one with \u201C_grafted\u201D, and its grafted tips are drawn dashed and lighter. Whole missing genera are not grafted: the set gets a collapsed view instead, and those taxa are drawn at their family.'),
      h('li', null, h('b', null, 'Taxon trees. '), 'Cambrian multi-phylum sets have no phylogeny for most of their taxa. They get a taxon tree built from the Paleobiology Database classification with the paleotree package (', DOI('10.1111/j.2041-210X.2012.00223.x', 'Bapst 2012'), '). It is a classification drawn as a tree, not a phylogeny: node ages are first-appearance bounds, not divergence times, and ranks are not comparable between phyla.'),
      h('li', null, h('b', null, 'Clade grafts. '), 'Where a real tree exists for one clade (the tip-dated trilobite tree of Paterson et al. 2019), it is grafted into the taxon tree in place of that clade\u2019s classification, and the figure keeps its branches solid.'),
    ),
    h('p', null, h('b', null, 'Validation ships with every grafted or taxon tree. '), 'Known tips are held out and re-grafted, and the error in attachment age and in topology is reported by the rank of the anchor (graft_validation.csv). Each anchor is checked for monophyly in the backbone, and names matched fuzzily or above species level go to a review list (graft_review.csv). The set page puts the result in plain words. Grafted tips count as stand-ins in the quality score.'),
    h('p', { class: 'frame' }, h('b', null, 'Grafted trees are for sensitivity analyses. '), 'Imputed tips change what a tree says: ', DOI('10.1111/evo.12817', 'Rabosky 2015'), ' showed that adding taxa by taxonomy biases rate estimates, and the review found no study of the effect on interaction data. Analyses of trait type should use the published tree or a collapsed one, and the grafted tree should be run beside it, not instead.'),
    h('p', null, h('b', null, 'Which tree for which analysis. '), 'This table rests on a same-mask simulation run for HYRAX: 400 simulated worlds per model (Brownian motion and Ornstein-Uhlenbeck), tips masked on one side and re-grafted by taxonomic addition, then compared with the unmasked world. With 30% of tips regrafted, the Mantel correlation of interaction profiles against tree distance moved by at most 0.015 and the F1 of reconstructed ancestral networks by at most 0.011, close to what dropping those tips costs. The same grafts made the trait rate (\u03C3\u00B2) 2 to 3.3 times too high and Blomberg\u2019s K 0.3 to 0.6 too low. The code and results sit in the HYRAX project repository (folder reconstruction/graft-analysis), which is not part of this site\u2019s repository. They are simulations under simplified models and say nothing about any one dataset.'),
    h('div', { class: 'tbl-scroll' },
      h('table', { class: 'plain compact suit' },
        h('caption', { class: 'sr' }, 'Which tree variant suits which analysis'),
        h('thead', null, h('tr', null, ['Analysis', 'Species tree (published)', 'Genus-collapsed', 'Grafted', 'Taxon tree'].map((t, i) => h('th', { scope: 'col' }, t)))),
        h('tbody', null,
          [
            ['Interaction signal (Mantel-type) and ancestral-network reconstruction', 'Headline', 'Unit-level means', 'Sensitivity, up to about 30% grafted tips', 'No'],
            ['Trait rates (\u03C3\u00B2), Blomberg\u2019s K and other branch-length statistics', 'Headline, where dated', 'No: collapsing biases the rate', 'No: grafting inflates \u03C3\u00B2 and lowers K', 'No: ages are bounds'],
            ['Comparing groups (phylum, class)', 'Where sampled', 'Yes', 'No', 'Group level only'],
          ].map((r) => h('tr', null, h('th', { scope: 'row' }, r[0]), r.slice(1).map((c) => h('td', null, c)))),
        ),
      ),
    ),
    h('p', { class: 'sub' }, 'Sources: ', DOI('10.1093/sysbio/syz081', 'Chang et al. 2020 (TACT)'), ' · ', DOI('10.1111/evo.12817', 'Rabosky 2015'), ' · ', DOI('10.1371/journal.pbio.3000494', 'Upham et al. 2019'), ' · ', DOI('10.1038/nature11631', 'Jetz et al. 2012'), ' · ', DOI('10.1038/s41586-018-0273-1', 'Rabosky et al. 2018'), ' · ', DOI('10.1111/j.2041-210X.2012.00223.x', 'Bapst 2012'), ' · ', DOI('10.1666/13033', 'Bapst 2014'), ' · ', DOI('10.1126/science.1206375', 'Erwin et al. 2011'), ' · ', DOI('10.1093/sysbio/syv015', 'Soul & Friedman 2015'), ' · ', DOI('10.1111/j.2041-210X.2011.00103.x', 'Kuhn et al. 2011'), ' · ', DOI('10.1890/11-1360.1', 'Davies et al. 2012'), ' · ', DOI('10.1101/2025.10.08.681159', 'ELEFANT preprint'), '.'),
  );

  section(
    'quality',
    'How quality is scored',
    h('p', null, 'The quality plot asks two questions of each set, one for each half of \u201Crobust, well-sampled phylogenies\u201D.'),
    h('ul', null,
      h('li', null, h('b', null, 'Phylogeny robustness. '), 'How well the tree actually used is supported (the mean share of posterior trees that contain each of its clades) and how few of its tips are stand-ins for the taxon itself.'),
      h('li', null, h('b', null, 'Sampling completeness. '), 'How complete the link set looks (observed links over an estimate of the true number, from how often each link was reported), how few taxa have only one link, and how little a taxon\u2019s number of links follows the effort spent on it.'),
    ),
    h('p', null, 'A score is withheld unless its key ingredient exists: robustness needs a posterior support value and sampling needs a completeness estimate. Without them the remaining terms are the easy ones, and a single published tree or a single compilation would outscore sets that can really be checked.'),
    h('p', null, h('b', null, 'These are screening scores, not validated quality measures. '), `They mix different evidence across sets and say nothing about whether any ancient interaction is right. Use them to rank and to spot gaps. ${fmtInt(scored.length)} of ${fmtInt(idx.n_sets)} sets have both scores now; the rest are counted on the overview and will be scored as the work extends.`),
  );

  section(
    'metaweb',
    'The metaweb',
    h('p', null, 'The ', h('a', { href: '#/metaweb' }, 'Metaweb page'), ' puts every link of every set into one table and matches taxa across sets where the name is an exact or synonym match to an accepted GBIF id. It is a union index, not an ecological network and not a set of validated interactions: sampling is uneven, types and times are mixed, and a missing link only means it was not recorded. Names that were fuzzy or above species level are never merged. The page runs its queries in your browser with DuckDB-WASM, which is served from this site and loaded only on that page.'),
  );

  section(
    'metatree',
    'The metatree',
    h('p', null, 'The ', h('a', { href: '#/metatree' }, 'Metatree page'), ' puts the clade chronograms of the store on one time axis: each clade is a published tree kept as its authors made it, and the joins between clades are dated from other dated trees (a secondary calibration). It is for cross-clade questions, not for divergence-time claims, and nothing in it validates an ancient interaction. The page lists its clades, joins, validation and downloads.'),
  );

  section(
    'review',
    'How sets are reviewed',
    h('p', null, 'Anyone can review a set. A reviewer checks the set against its source and a checklist, and opens one issue per set from the Review this set button on its page. The maintainer reads the review, confirms it with a verdict label (accept, accept with minor issues, or needs changes) and credits the reviewer by name, with an ORCID where given. Until then a review counts only as pending. Errors in the data can be reported from the Report an error button, and the open ones are counted on the set\u2019s page.'),
    h('p', null, 'The process is written down in ', h('a', { href: REPO_URL + '/blob/main/REVIEWING.md', rel: 'noopener', target: '_blank' }, 'REVIEWING.md'), ', and the methods are on the ', h('a', { href: 'methods/' }, 'methods page'), '. The overview lists unreviewed sets to start with, and the ', h('a', { href: '#/sets?review=unreviewed' }, 'Sets table'), ' can be filtered by review status.'),
  );

  section(
    'who',
    'Who',
    h('p', null, 'HYRAX is curated by ', h('a', { href: 'https://gvdallariva.net', rel: 'noopener', target: '_blank' }, 'Giulio Valentino Dalla Riva'), '. The site code is under the MIT licence; each set keeps its own licence, given on its page.'),
    h('p', null, h('b', null, 'To cite the collection: '), 'Dalla Riva GV (2026) HYRAX: species-interaction datasets with dated phylogenies. ', h('a', { href: 'https://gvdr.github.io/hyrax-data/', rel: 'noopener', target: '_blank' }, 'https://gvdr.github.io/hyrax-data/'), '. For the data you use, cite the original sources as well (see the next section).'),
  );

  section(
    'cite',
    'How to cite, and how to report a problem',
    h('p', null, 'Cite the sources, not the site. Every set page gives its licence, its citation and its source link where there is one, and names mirrors (for example a Zenodo copy of a Dryad deposit) where the data come from one. Use that citation for the data you use; the Copy citation button on a set page copies it. When you point to the collection, link to the repository ', h('a', { href: REPO_URL, rel: 'noopener', target: '_blank' }, 'gvdr/hyrax-data'), '.'),
    h('p', null, 'To report a wrong link, a mis-placed taxon, a licence that has changed or a stand-in tree that is not flagged, ', h('a', { href: REPO_URL + '/issues', rel: 'noopener', target: '_blank' }, 'open an issue in the repository'), ' and name the set id.'),
  );

  const toc = h('nav', { class: 'toc', 'aria-label': 'On this page' }, h('p', { class: 'toc-h' }, 'On this page'), h('ul', null, sections.map(([id, title]) => h('li', null, h('button', { type: 'button', class: 'linkbtn', onclick: () => document.getElementById('about-' + id).scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }) }, title)))));

  root.replaceChildren(h('div', { class: 'page about' }, toc, h('div', { class: 'prose-col' }, sections.map(([, , sec]) => sec))));
  const target = query && document.getElementById('about-' + query);
  if (target) requestAnimationFrame(() => target.scrollIntoView({ block: 'start' }));
  return null;
}

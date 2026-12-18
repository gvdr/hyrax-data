import { h, fmtInt } from './util.js';

const ELEFANT_URL = 'https://www.nature.com/articles/s41559-026-03235-7';
const REPO_URL = 'https://github.com/gvdr/hyrax-data';

export function renderAbout(root, app) {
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
      h('code', null, 'elefant_*'), '), as metadata only, because the working copy has no stated licence.'),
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
    h('p', { class: 'rule' }, h('b', null, 'The licence rule. '), `Full data (taxa, links, trees and the download) are published only for sets whose licence allows redistribution: ${fmtInt(idx.n_open)} of ${fmtInt(idx.n_sets)} now. The other ${fmtInt(idx.n_metadata_only)} appear with metadata, counts, quality scores, layer names and ages, and a link to their source where it is a web page, and the page says why nothing more is shown. The export script checks this rule with assertions every time it runs, including that no taxon name of a withheld set turns up in a published one.`),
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
    'cite',
    'How to cite, and how to report a problem',
    h('p', null, 'Cite the sources, not the site. Every set page gives its licence, its citation and its source link where there is one, and names mirrors (for example a Zenodo copy of a Dryad deposit) where the data come from one. Use that citation for the data you use; the Copy citation button on a set page copies it. When you point to the collection, link to the repository ', h('a', { href: REPO_URL, rel: 'noopener', target: '_blank' }, 'gvdr/hyrax-data'), '.'),
    h('p', null, 'To report a wrong link, a mis-placed taxon, a licence that has changed or a stand-in tree that is not flagged, ', h('a', { href: REPO_URL + '/issues', rel: 'noopener', target: '_blank' }, 'open an issue in the repository'), ' and name the set id.'),
  );

  const toc = h('nav', { class: 'toc', 'aria-label': 'On this page' }, h('p', { class: 'toc-h' }, 'On this page'), h('ul', null, sections.map(([id, title]) => h('li', null, h('button', { type: 'button', class: 'linkbtn', onclick: () => document.getElementById('about-' + id).scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }) }, title)))));

  root.replaceChildren(h('div', { class: 'page about' }, toc, h('div', { class: 'prose-col' }, sections.map(([, , sec]) => sec))));
  return null;
}

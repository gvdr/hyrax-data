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
    h('h1', { id: 'h-question', class: 'lead' }, 'How much can present-day interaction networks and dated phylogenies tell us about past interactions?'),
    h('p', null, 'HYRAX (Harmonised phYlogenies and Records of Ancient and eXtant interactions) is a curated collection of species-interaction datasets. Each set pairs recorded links with dated trees for the interacting clades, and many include historical, Holocene, Pleistocene, or deeper fossil layers.'),
    h('p', { class: 'frame' }, h('b', null, 'These datasets are inputs for inference, not established ancient interactions. '), 'Nothing on this site proves that a past interaction took place; the quality plot summarises how well supported and sampled each dataset is as input.'),
  );
  sections.push(['question', 'The question', qSec]);

  section(
    'time',
    'Why multi-time sets matter',
    h('p', null, 'A contemporary network on its own provides no direct test of reconstructed past interactions. Multi-time datasets put modern and historical or fossil records side by side, tagging each link with its time layer and pairing them with phylogenies whose tips can span different ages.'),
    h('p', null, `${fmtInt(multi.length)} of the ${fmtInt(idx.n_sets)} sets span more than one time layer, and ${fmtInt(deep.length)} extend earlier than the Quaternary. Evidence ranges from direct observation and gut contents to coprolites, ancient DNA, pollen loads, trace fossils, literature compilations, expert metawebs, and model predictions. Every link retains its evidence label so analyses can be restricted to stronger evidence.`),
    h('p', null, 'On the overview page, the deep-time ruler orders every set by its oldest link layer on a log scale from the Cambrian to the present, using the colours of the ICS chronostratigraphic chart. Present-day sets cluster at the right edge, while fossil assemblages stretch towards the left.'),
  );

  section(
    'elefant',
    'ELEFANT and the origins of HYRAX',
    h('p', null, 'HYRAX grew out of exploratory work inspired by ', h('a', { href: ELEFANT_URL, rel: 'noopener', target: '_blank' }, 'ELEFANT'), ', a published method for reconstructing ancestral interactions from a contemporary bipartite network and two dated phylogenies. The name ELEFANT, its input layout (a network table paired with one tree per clade), and its four benchmark sets belong to its authors and are kept unchanged.'),
    h('p', null, 'Our exploratory tests use simplified observation and reconstruction models and omit parts of the published pipeline, including augmentation. They are meant to probe what such data can support rather than validate particular ancient interactions.'),
    h('p', null, 'The collection itself addresses a bottleneck noted by Benoit Perez-Lamarque: finding \u201Crobust, well-sampled phylogenies of 2 interacting clades\u201D. HYRAX gathers additional open datasets and quantifies both halves of that requirement. The four ELEFANT sets appear under ',
      h('code', null, 'elefant_*'), ', with the redistribution terms stated on each set page.'),
  );

  section(
    'built',
    'How the sets are built',
    h('p', null, 'Every dataset is staged under a common schema of CSV tables and Newick trees covering taxa (mapped to tree tips where possible), links (with time layer, evidence type, and record or reference counts where available), references, trees, and layers. This site is exported directly from those staged datasets.'),
    h('ul', null,
      h('li', null, h('b', null, 'Trees. '), 'All phylogenies are rooted with branch lengths in Myr; trees containing fossil tips are non-ultrametric. Where a source provides a posterior sample, it is kept alongside the reference tree (such as an MCC or published summary tree), and the set page notes how the reference was chosen.'),
      h('li', null, h('b', null, 'Unplaced taxa. '), 'Taxa without a matching tip remain in the tables and appear below the tree in figures, preserving the full interaction record rather than only the subset that maps onto a phylogeny.'),
      h('li', null, h('b', null, 'Stand-in trees. '), 'Some datasets rely on constructed or adapted trees, such as a local UPGMA clock, a rescaled tree, or a topology re-dated with chosen calibrations. These are flagged on the set page with the reason, and family-level or extant-only trees are labelled beside the figure.'),
    ),
    h('p', null, h('b', null, 'Datasets awaiting recovery. '), 'The catalogue also tracks candidate studies whose files still need to be recovered (behind a Dryad login or publisher paywall, available only from the authors, or absent from supplementary deposits). They will be built once the source files are obtained.'),
  );

  const nBasis = (b) => sets.filter((s) => s.basis === b).length;
  const hasBasis = sets.some((s) => s.basis);
  section(
    'licences',
    'Data and licences',
    h('p', null, `Full datasets (taxa, links, trees, and downloads) are published for ${fmtInt(idx.n_open)} of the ${fmtInt(idx.n_sets)} sets, with the redistribution basis listed on each set page:`),
    h('ul', null,
      h('li', null, h('b', null, 'Open licence. '), `Redistribution is explicitly permitted by the source licence${hasBasis ? ` (${fmtInt(nBasis('licence'))} sets)` : ''}, which is carried over unchanged.`),
      h('li', null, h('b', null, 'Non-commercial licence. '), `Published under CC BY-NC${hasBasis ? ` (${fmtInt(nBasis('licence_nc'))} sets)` : ''}; reusable for non-commercial work with attribution under the original licence.`),
      h('li', null, h('b', null, 'Factual data without a stated licence. '), `Where a source specifies no licence, the dataset is shared as factual data (interaction records and phylogenetic placements) with full source attribution${hasBasis ? ` (${fmtInt(nBasis('facts_no_licence'))} sets)` : ''}.`),
      !hasBasis || nBasis('restricted') ? h('li', null, h('b', null, 'Restricted. '), `Redistribution is restricted by the source${hasBasis ? ` (${fmtInt(nBasis('restricted'))} sets)` : ''}. These entries show only metadata, summary counts, quality scores, layer ages, and a link to the original publication.`) : null,
    ),
    h('p', { class: 'rule' }, h('b', null, 'Takedown. '), 'Rights-holders who wish to have a dataset removed can request it through ', h('a', { href: REPO_URL + '/issues', rel: 'noopener', target: '_blank' }, 'a repository issue'), '; all removal requests are respected promptly. Automated checks during export verify that restricted datasets never leak taxon or link records into public files.'),
  );

  section(
    'trees',
    'How trees are assembled',
    h('p', null, 'Each tree in HYRAX falls into one of the categories below, indicated on its set page. Sets with a genus-collapsed view open on it by default, while all others open on the published tree; grafted and taxon trees are always opt-in. The evidence and rules behind these choices are documented in the ', h('a', { href: 'methods/grafting-review.md' }, 'HYRAX grafting review'), '.'),
    h('ul', null,
      h('li', null, h('b', null, 'Published trees. '), 'The original phylogeny and its posterior sample as released by the authors, kept intact. Every tip listed in a set\u2019s main taxon table belongs to a published tree.'),
      h('li', null, h('b', null, 'Node placement. '), 'Taxa resolved in the source only to a higher clade (a genus, family, stem, or ancestral node) are left without a tip rather than given an imputed position. In figures they appear as a short fan of dashed, hollow-ended branches attached to that node, with their matrix rows or columns aligned beside it.'),
      h('li', null, h('b', null, 'Genus collapse. '), 'When species are missing from sampled genera, the published tree can be pruned to one tip per genus shared by all taxa in that genus (following the genus-level convention of rtrees and V.PhyloMaker). Each genus is checked for monophyly in the published tree before collapsing, so every genus tip represents an observed lineage without imputation. Tooltips mark these tips as collapsed stems of the published tree.'),
      h('li', null, h('b', null, 'Taxonomic addition. '), 'For extant species missing from sampled genera, HYRAX uses published pre-imputed posteriors where available (BirdTree, Upham et al. 2019 for mammals, and the Fish Tree of Life) alongside their sequenced-only versions. Elsewhere it runs TACT (', DOI('10.1093/sysbio/syz081', 'Chang, Rabosky & Alfaro 2020'), ') across at least 100 seeded draws paired to the backbone posterior, using a crown-capture probability of 0.8 and a pinned taxonomic backbone. The output is stored separately with a \u201C_grafted\u201D suffix and drawn with dashed, lighter branches. Entirely missing genera are not grafted; they remain at family rank or in a collapsed view.'),
      h('li', null, h('b', null, 'Taxon trees. '), 'Cambrian multi-phylum assemblages lack phylogenies for most of their taxa. These sets include a taxonomy-based tree built from the Paleobiology Database classification with paleotree (', DOI('10.1111/j.2041-210X.2012.00223.x', 'Bapst 2012'), '). Because it represents a classification rather than a phylogeny, its node ages are first-appearance bounds instead of divergence times, and taxonomic ranks are not comparable across phyla.'),
      h('li', null, h('b', null, 'Clade grafts. '), 'Where a dated phylogeny exists for a constituent clade (such as the tip-dated trilobite tree of Paterson et al. 2019), it replaces that clade\u2019s taxonomic scaffold inside the taxon tree and is drawn with solid branches.'),
    ),
    h('p', null, h('b', null, 'Validation for grafted and taxon trees. '), 'Known tips are held out and re-grafted to measure attachment-age and topological error by anchor rank (graft_validation.csv). Anchors are checked for monophyly in the backbone, and fuzzy or above-species matches are routed to a manual review list (graft_review.csv). Set pages summarise these checks in plain text, and grafted tips are penalised as stand-ins by the phylogeny quality score.'),
    h('p', { class: 'frame' }, h('b', null, 'Use grafted trees for sensitivity analyses only. '), 'Taxonomically imputed tips alter branch-length distributions: ', DOI('10.1111/evo.12817', 'Rabosky 2015'), ' showed that adding taxa by taxonomy biases evolutionary rate estimates, and our literature review found no dedicated evaluation for interaction data. Run headline analyses on the published or genus-collapsed tree, using grafted trees only as a companion check.'),
    h('p', null, h('b', null, 'Choosing a tree for your analysis. '), 'The table below summarises a ', h('a', { href: 'methods/samemask-README.md' }, 'same-mask simulation'), ' of 800 worlds (400 Brownian motion and 400 Ornstein-Uhlenbeck), in which tips on one side were masked, re-grafted by taxonomic addition, and compared with the unmasked truth. With 30% of tips regrafted, Mantel correlations between interaction profiles and phylogenetic distance shifted by at most 0.015 and ancestral-network reconstruction F1 by at most 0.011, comparable to dropping those tips. By contrast, Brownian trait rates (\u03C3\u00B2) were inflated 2 to 3.3-fold and Blomberg\u2019s K fell by 0.3 to 0.6. Because these results come from simplified models, treat them as general guidance rather than a guarantee for any individual dataset.'),
    h('div', { class: 'tbl-scroll' },
      h('table', { class: 'plain compact suit' },
        h('caption', { class: 'sr' }, 'Which tree variant suits which analysis'),
        h('thead', null, h('tr', null, ['Analysis', 'Species tree (published)', 'Genus-collapsed', 'Grafted', 'Taxon tree'].map((t, i) => h('th', { scope: 'col' }, t)))),
        h('tbody', null,
          [
            ['Interaction signal (Mantel-type) and ancestral-network reconstruction', 'Headline', 'Unit-level means', 'Sensitivity, up to ~30% grafted tips', 'No'],
            ['Trait rates (\u03C3\u00B2), Blomberg\u2019s K and other branch-length statistics', 'Headline, where dated', 'No (collapsing biases rates)', 'No (inflates \u03C3\u00B2, lowers K)', 'No (ages are bounds)'],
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
    h('p', null, 'The quality plot evaluates each dataset along two axes corresponding to \u201Crobust, well-sampled phylogenies\u201D:'),
    h('ul', null,
      h('li', null, h('b', null, 'Phylogeny robustness. '), 'Combines mean posterior clade support for the tree used with the share of tips representing actual taxa rather than stand-ins.'),
      h('li', null, h('b', null, 'Sampling completeness. '), 'Combines estimated link completeness (observed links divided by a richness estimate from reporting frequencies), the proportion of single-link taxa, and how strongly taxon degree correlates with sampling effort.'),
    ),
    h('p', null, 'A score is withheld whenever its primary component is unavailable (posterior support for phylogeny robustness, or a completeness estimate for sampling). Scoring on the remaining minor terms alone would let single-tree or single-compilation datasets outrank ones that can actually be audited.'),
    h('p', null, `Treat these values as screening summaries rather than validated quality benchmarks: they combine heterogeneous evidence across studies and say nothing about the accuracy of any individual ancient link. Currently ${fmtInt(scored.length)} of ${fmtInt(idx.n_sets)} sets have both scores; the rest are broken down by missing component below the plot.`),
  );

  section(
    'metaweb',
    'The metaweb',
    h('p', null, 'The ', h('a', { href: '#/metaweb' }, 'Metaweb'), ' gathers all links across HYRAX into one searchable table, merging taxa across sets only on exact or synonym matches to an accepted GBIF identifier. Because sampling effort varies widely and interaction types and time periods are pooled, treat it as a combined index rather than an ecological network: an absent pair simply means no record is included. Fuzzy and above-species matches stay local to their original set. Queries run in your browser using a self-hosted copy of DuckDB-WASM loaded only on that page.'),
  );

  section(
    'metatree',
    'The metatree',
    h('p', null, 'The ', h('a', { href: '#/metatree' }, 'Metatree'), ' places the collection\u2019s published clade chronograms on a single time axis. Each clade retains its authors\u2019 topology and branch lengths, while deeper joins between clades are dated by secondary calibration against broader reference chronograms. It is intended for cross-clade comparisons rather than primary divergence-time claims, and its page lists every clade, join, validation check, and download.'),
  );

  section(
    'review',
    'How sets are reviewed',
    h('p', null, 'Anyone can review a dataset by checking it against its original source and the ', h('a', { href: REPO_URL + '/blob/main/REVIEWING.md', rel: 'noopener', target: '_blank' }, 'review checklist'), ', then opening an issue from the Review this set button on its page. Once the maintainer verifies the review and applies a verdict label (accept, accept with minor issues, or needs changes), the reviewer is credited by name and ORCID (if supplied); until then the review shows as pending. Individual errors can be flagged with Report an error, and open error counts appear on each set page.'),
    h('p', null, 'Methodological documentation is gathered on the ', h('a', { href: 'methods/' }, 'methods page'), '. Unreviewed sets are highlighted on the overview and can be filtered in the ', h('a', { href: '#/sets?review=unreviewed' }, 'Sets table'), '.'),
  );

  section(
    'who',
    'Who',
    h('p', null, 'HYRAX is curated by ', h('a', { href: 'https://gvdallariva.net', rel: 'noopener', target: '_blank' }, 'Giulio Valentino Dalla Riva'), '. The website code is released under the MIT licence, while each dataset keeps its own licence as listed on its page.'),
    h('p', null, h('b', null, 'To cite the collection: '), 'Dalla Riva GV (2026) HYRAX: species-interaction datasets with dated phylogenies. ', h('a', { href: 'https://gvdr.github.io/hyrax-data/', rel: 'noopener', target: '_blank' }, 'https://gvdr.github.io/hyrax-data/'), '. Whenever you use data from HYRAX, please cite the original sources as well (see below).'),
  );

  section(
    'cite',
    'How to cite and report errors',
    h('p', null, 'Always cite the original sources for any dataset you use. Each set page lists its licence, full citation, source link, and any mirror (such as a Zenodo copy of a Dryad deposit), along with a Copy citation button. When referencing HYRAX itself, link to ', h('a', { href: REPO_URL, rel: 'noopener', target: '_blank' }, 'gvdr/hyrax-data'), '.'),
    h('p', null, 'To report an incorrect link, a misplaced taxon, an outdated licence, or an unflagged stand-in tree, please ', h('a', { href: REPO_URL + '/issues', rel: 'noopener', target: '_blank' }, 'open an issue'), ' and include the set ID.'),
  );

  const toc = h('nav', { class: 'toc', 'aria-label': 'On this page' }, h('p', { class: 'toc-h' }, 'On this page'), h('ul', null, sections.map(([id, title]) => h('li', null, h('button', { type: 'button', class: 'linkbtn', onclick: () => document.getElementById('about-' + id).scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }) }, title)))));

  root.replaceChildren(h('div', { class: 'page about' }, toc, h('div', { class: 'prose-col' }, sections.map(([, , sec]) => sec))));
  const target = query && document.getElementById('about-' + query);
  if (target) requestAnimationFrame(() => target.scrollIntoView({ block: 'start' }));
  return null;
}

// Use the data: from choosing a dataset to a network and two trees in the same order, ready for an analysis.
// The code is R and was run on the published zip of birds_plants; the numbers quoted beside it are what it prints.

import { h, fmtInt } from './util.js?v=fce204f3d3';
import { setsHref } from './facets.js?v=fce204f3d3';
import { loaderCode, codeBlock } from './code.js?v=fce204f3d3';
import { downloadOf } from './assets.js?v=fce204f3d3';
import { renderProse, DOI } from './prose.js?v=fce204f3d3';

const EXAMPLE = 'birds_plants';

const ALIGN = `now <- links[links$layer == "present", ]

# the tip that stands for each taxon, one lookup per side
side_a <- taxa[taxa$side == "a", ]
side_b <- taxa[taxa$side == "b", ]
now$tip_a <- side_a$tip[match(now$a, side_a$taxon)]
now$tip_b <- side_b$tip[match(now$b, side_b$taxon)]

# presence or absence of a link; taxa without a tip drop out here
net <- unclass(table(now$tip_a, now$tip_b) > 0) * 1

tree_a <- keep.tip(phy$birds_mt, rownames(net))
tree_b <- keep.tip(phy$plants_birds_mt, colnames(net))
net <- net[tree_a$tip.label, tree_b$tip.label]
dim(net) # 2161 birds, 296 plant families`;

const PAST = `past <- links[links$layer == "eocene_messel", c("a", "b", "evidence", "certainty")]
nrow(past) # 41 links from Messel, 47.5 Ma`;

export function renderGuide(root, app, query) {
  const ex = app.byId.get(EXAMPLE);
  const li = (lead, ...rest) => h('li', null, h('b', null, lead + ' '), ...rest);
  return renderProse(
    root,
    [
      [
        'Step by step',
        [
          [
            'start',
            'Use the data',
            h('p', null, 'Every dataset on this site is a network of recorded interactions between taxa, with a table that says which tip of which dated tree each taxon corresponds to. The layout is the same in all of them, so code written for one dataset reads the others.'),
            h('p', null, 'This page goes from choosing a dataset to a network and two trees in matching order. The code is in R; the files are plain CSV and Newick, so any other language works too.'),
          ],
          [
            'choose',
            '1. Choose a dataset',
            h('p', null, 'The ', h('a', { href: setsHref() }, 'Datasets'), ' page filters on the three things that usually decide whether a dataset fits:'),
            h(
              'ul',
              null,
              li('Trees.', 'A dated tree on both sides, one side, or none. A side counts as having a tree when at least a quarter of its taxa are on it; the dataset page gives the exact share.'),
              li('Time.', 'Most datasets hold present-day links only. To compare a reconstruction with recorded past links, pick one with ', h('a', { href: setsHref({ age: 'past' }) }, 'present and past links'), '.'),
              li('Interaction.', 'Predation, herbivory, parasitism, frugivory and seed dispersal, pollination, or symbiosis.'),
            ),
            h('p', null, 'Then read two parts of the dataset page before downloading: the notice at the top, if there is one, which says when a tree is a stand-in; and the evidence types, which range from direct observation to model prediction.'),
          ],
          [
            'load',
            '2. Download and load',
            h('p', null, 'Each zip unpacks to one folder. Three tables carry the data:'),
            h(
              'ul',
              null,
              li('links.csv', 'has one row per recorded link: the two taxa (a and b), the interaction, the time layer, the evidence type, and the references.'),
              li('taxa.csv', 'has one row per taxon: its side, name, age, and the tree and tip it corresponds to.'),
              li('trees.csv', 'lists the tree files under trees/, with their source and root age. Branch lengths are in millions of years.'),
            ),
            h('p', null, 'layers.csv, where present, gives the age range of each time layer. README.md records how the dataset was built and its known problems. This example uses ', h('a', { href: '#/set/' + EXAMPLE }, 'birds and plant families'), '; the page of every dataset has the same code with its own address.'),
            codeBlock(loaderCode(EXAMPLE, downloadOf(app, ex).href), 'R: download and read one dataset'),
          ],
          [
            'align',
            '3. Line up the network with its trees',
            h('p', null, 'Keep one time layer, replace each taxon by its tip, and order the rows and columns as the tips of the two trees.'),
            codeBlock(ALIGN, 'R: a network and two trees in the same order'),
            h('p', null, 'net, tree_a and tree_b are now ready for your method: phylogenetic signal, cophylogeny, ancestral reconstruction, link prediction.'),
            h('p', null, 'In a food web both ends of a link are on one side, called web, with one tree. Use the same lookup for a and b, and the same tree for rows and columns.'),
          ],
          [
            'past',
            '4. Compare with the recorded past',
            h('p', null, 'In a dataset with past layers, fit on the present-day links only, then see how your method ranks the pairs that were recorded in the past.'),
            codeBlock(PAST, 'R: the past links held back from the fit'),
            h('p', null, 'The fossil taxa are tips of the same tree, so the past links sit on the same phylogeny as the present ones. Past layers are small and shaped by what is preserved: a pair with no past record is not evidence that the two did not interact, and a recorded pair is only as good as its evidence.'),
          ],
        ],
      ],
      [
        'Before you rely on it',
        [
          [
            'tree-choice',
            'Which tree to use',
            h('p', null, 'Some datasets offer more than one version of their trees. Run the main analysis on the published tree, or on the genus-collapsed one where species are missing. Use a tree with grafted tips only to check that a result holds.'),
            h(
              'div',
              { class: 'tbl-scroll' },
              h(
                'table',
                { class: 'plain compact suit' },
                h('caption', { class: 'sr' }, 'Which tree variant suits which analysis'),
                h('thead', null, h('tr', null, ['Analysis', 'Published', 'Genus-collapsed', 'Grafted', 'Taxon tree'].map((t) => h('th', { scope: 'col' }, t)))),
                h(
                  'tbody',
                  null,
                  [
                    ['Interaction signal (Mantel-type) and ancestral-network reconstruction', 'Main analysis', 'Genus-level means', 'Sensitivity check, within the limits below', 'No'],
                    ['Trait rates (\u03C3\u00B2), Blomberg\u2019s K and other branch-length statistics', 'Main analysis, where dated', 'No (collapsing biases rates)', 'No (inflates \u03C3\u00B2, lowers K)', 'No (ages are bounds)'],
                    ['Comparing groups (phylum, class)', 'Where sampled', 'Yes', 'No', 'Group level only'],
                  ].map((r) => h('tr', null, h('th', { scope: 'row' }, r[0]), r.slice(1).map((c) => h('td', null, c)))),
                ),
              ),
            ),
            h('p', null, 'The limits come from a ', h('a', { href: 'methods/samemask-README.md' }, 'simulation of 800 worlds'), ' in which tips were removed, grafted back, and compared with the full tree. Signal and reconstruction stayed within tolerance up to 60% grafted tips when species were added inside a sampled genus (the most that was tested), but only up to 10% when whole genera were added inside a family. Trait rates and K were biased at every fraction. The models are simplified, so take the limits as guidance; WHICH_TREE.md in each download gives the shares for that dataset. ', DOI('10.1111/evo.12817', 'Rabosky 2015'), ' explains why rates suffer most.'),
            h('p', null, h('a', { href: '#/about?trees' }, 'How each kind of tree is assembled'), '.'),
          ],
          [
            'families',
            'When few species are on a tree',
            h('p', null, 'For many groups, most of all moths and parasitic worms, no published dated tree holds most of the species. The Datasets page shows the share of links whose taxa are tips of a tree. Where families do clearly better, the dataset page offers a second version, Families, with its own download.'),
            h('p', null, 'There the links are pooled by family and each tip is a family. A link says that at least one member of one family interacts with at least one member of the other; n_species_links says how many links of the dataset it stands for, and members.csv gives the family of every taxon. Use it for questions about deep history, such as whether old lineages keep their partners. It cannot answer questions about species within a family, and large, well-studied families have more links for that reason alone.'),
            h('p', null, 'The family tree is that of ', DOI('10.1111/jse.13053', 'Del Risco et al. 2024'), '. Its ages agree well with a dated tree of insect families built from sequences (rank correlation 0.98 over 784 families), but about two thirds of the splits differ, so check any result that rests on which families are sisters. Nematode families use the tree of ', DOI('10.1038/s41559-026-03128-9', 'Lu et al. 2026'), '. We found no dated tree files for tapeworms, flukes and monogeneans, so links with them stay off the tree.'),
          ],
          [
            'evidence',
            'Evidence and quality',
            h('p', null, 'Filter links.csv on evidence and certainty when your question needs stronger records. In a compiled dataset a missing link usually means that nobody recorded it, not that it was looked for and absent.'),
            h('p', null, 'Some records name a genus or a family and not a species. The columns a_scope and b_scope of links.csv say how to read each side: taxon is this one species or unit, some_member is at least one member of the group, without saying which. The columns a_scope_basis and b_scope_basis say whether that comes from the source or is our default reading of the name. For questions at species level, links[links$a_scope == "taxon" & links$b_scope == "taxon", ] leaves the group records out.'),
            h('p', null, 'The four GloBI food webs also have a support_rank for each link, strongest first: 1 two independent sources, 2 one study or database, 3 an expert list only, 4 repeated iNaturalist observations, 5 a single one. It is an order we chose, not a probability, so filter or sort by it rather than averaging it. For example, links[links$support_rank <= 2, ] keeps the links with a published study or two independent sources.'),
            h('p', null, 'Two scores from 0 to 1 help with screening: how robust the trees are, and how completely the links were sampled. A score is withheld when a main ingredient is missing, so a dash is not a zero. ', h('a', { href: '#/about?quality' }, 'How quality is scored'), '.'),
            h('p', { class: 'frame' }, h('b', null, 'These datasets are inputs for inference. '), 'Nothing here establishes that a particular ancient interaction took place.'),
          ],
          [
            'credit',
            'Cite and report',
            h('p', null, 'Cite the original sources of each dataset you use, then HYRAX. CITATION.txt and LICENCE.txt in the download have the wording, and the dataset page has a Copy citation button. The terms differ between datasets: some have an open licence, some are non-commercial, and some come from sources that state none. ', h('a', { href: '#/about?licences' }, 'Data and licences'), ' explains each case.'),
            h('p', null, 'If you find a wrong link, name or date, use Report an error on the dataset page.'),
          ],
        ],
      ],
    ],
    query,
  );
  return null;
}

// Use the data: from choosing a dataset to a network and two trees in the same order, ready for an analysis.
// The code (snippets.js) was run in all three languages on the published zip of birds_plants; the numbers quoted beside it are what it prints.

import { h, fmtInt } from './util.js?v=abfe67b548';
import { setsHref } from './facets.js?v=abfe67b548';
import { codeTabs } from './code.js?v=abfe67b548';
import { loaderCode, ALIGN, PAST, hyraxCitation } from './snippets.js?v=abfe67b548';
import { downloadOf } from './assets.js?v=abfe67b548';
import { renderProse, DOI } from './prose.js?v=abfe67b548';

const EXAMPLE = 'birds_plants';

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
            h('p', null, 'Every dataset pairs recorded interactions with a taxon-to-tip table in one shared layout, so the same code works across the collection. Examples are in R, Python and Julia; the CSV and Newick files work in any language.'),
          ],
          [
            'choose',
            '1. Choose a dataset',
            h('p', null, 'Filter on the ', h('a', { href: setsHref() }, 'Datasets'), ' page by:'),
            h(
              'ul',
              null,
              li('Trees.', 'Dated tree on both sides, one side, or none (a side counts at ≥25% coverage; exact shares appear on each dataset page).'),
              li('Time.', 'Present-only or ', h('a', { href: setsHref({ age: 'past' }) }, 'present and past links'), '.'),
              li('Interaction.', 'Predation, herbivory, parasitism, frugivory and seed dispersal, pollination, or symbiosis.'),
            ),
            h('p', null, 'Before downloading, check any stand-in tree banner at the top of the dataset page and the evidence breakdown.'),
          ],
          [
            'load',
            '2. Download and load',
            h('p', null, 'Each zip unpacks to one folder with three core tables:'),
            h(
              'ul',
              null,
              li('links.csv', 'One row per link: taxa (a, b), interaction, time layer, evidence type and references.'),
              li('taxa.csv', 'One row per taxon: side, name, age, tree and tip.'),
              li('trees.csv', 'Tree files under trees/, with source and root age (branch lengths in Myr).'),
            ),
            h('p', null, 'layers.csv (when present) gives layer age ranges; README.md documents build notes and caveats. Example: ', h('a', { href: '#/set/' + EXAMPLE }, 'birds and plant families'), ' (every dataset page provides its own snippet).'),
            codeTabs((l) => loaderCode(l, EXAMPLE, downloadOf(app, ex).href, app.assets?.release), 'download, read and cite one dataset', true),
          ],
          [
            'align',
            '3. Line up the network with its trees',
            h('p', null, 'Filter to one time layer, map taxa to tips, and align the matrix to tree tip order:'),
            codeTabs((l) => ALIGN[l], 'a network and two trees in the same order'),
            h('p', null, 'net, tree_a and tree_b are ready for phylogenetic signal, cophylogeny, ancestral reconstruction or link prediction. For food webs (side = "web"), use the same lookup and tree for both axes.'),
          ],
          [
            'past',
            '4. Compare with the recorded past',
            h('p', null, 'In multi-time datasets, fit on present links and evaluate against held-out past layers:'),
            codeTabs((l) => PAST[l], 'the past links held back from the fit'),
            h('p', null, 'Fossil taxa sit on the same tree. Past layers are sparse and biased by preservation: missing past records do not imply absence, and recorded pairs remain bounded by their evidence.'),
          ],
        ],
      ],
      [
        'Before you rely on it',
        [
          [
            'tree-choice',
            'Which tree to use',
            h('p', null, 'Some datasets include multiple tree variants. Use the published tree (or genus-collapsed view) for main analyses; keep grafted trees for sensitivity checks.'),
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
                    ['Interaction signal (Mantel-type) and ancestral-network reconstruction', 'Main analysis', 'Genus-level means', 'Sensitivity check, within limits below', 'No'],
                    ['Trait rates (\u03C3\u00B2), Blomberg\u2019s K and other branch-length statistics', 'Main analysis, where dated', 'No (biases rates)', 'No (inflates \u03C3\u00B2, lowers K)', 'No (ages are bounds)'],
                    ['Comparing groups (phylum, class)', 'Where sampled', 'Yes', 'No', 'Group level only'],
                  ].map((r) => h('tr', null, h('th', { scope: 'row' }, r[0]), r.slice(1).map((c) => h('td', null, c)))),
                ),
              ),
            ),
            h('p', null, 'Limits come from an ', h('a', { href: 'methods/samemask-README.md' }, '800-world simulation'), ' masking and re-grafting tips: interaction signal and reconstruction stayed within tolerance up to 60% genus-anchored grafts (highest tested) and 10% family-anchored grafts, while trait rates and Blomberg\u2019s K were biased at every share (', DOI('10.1111/evo.12817', 'Rabosky 2015'), '). WHICH_TREE.md reports the shares per dataset. ', h('a', { href: '#/about?trees' }, 'How trees are assembled'), '.'),
            h('p', null, h('b', null, 'Trees with both plants and animals. '), 'The age of that split differs between datasets, because published dates do. The metatree and the family trees have 2,101 Ma (', DOI('10.1111/jse.13053', 'Del Risco et al. 2024'), '); the two Serengeti trees have 1,772.5 Ma (', DOI('10.1073/pnas.1110633108', 'Parfrey et al. 2011'), '). Ages within plants or within animals do not depend on it, but distances between the two do: do not compare them across datasets, and check your result with another root age.'),
          ],
          [
            'families',
            'When few species are on a tree',
            h('p', null, 'When species-level tree coverage is low (such as moths or parasitic worms), datasets with better family coverage offer a Families version with its own download.'),
            h('p', null, 'Links are pooled by family: each link means at least one member of each family interacts (n_species_links gives the underlying count; members.csv lists member taxa). Useful for deep-time comparisons; larger, better-studied families naturally accumulate more links.'),
            h('p', null, 'Family trees come from ', DOI('10.1111/jse.13053', 'Del Risco et al. 2024'), ' (ages correlate strongly with an insect sequence tree, r = 0.98 over 784 families, though ~2/3 of splits differ\u2014check results sensitive to sister relationships) and ', DOI('10.1038/s41559-026-03128-9', 'Lu et al. 2026'), ' for nematodes. Tapeworms, flukes and monogeneans lack dated trees and remain unplaced.'),
          ],
          [
            'evidence',
            'Evidence and quality',
            h('p', null, 'Filter links.csv by evidence and certainty when stronger records are needed. Missing links in compiled networks usually reflect unsampled pairs.'),
            h('p', null, 'For genus- or family-level records, a_scope and b_scope distinguish a single taxon (taxon) from a group record (some_member, meaning at least one member), with a_scope_basis and b_scope_basis noting provenance. Filter to a_scope == "taxon" & b_scope == "taxon" for species-level analyses.'),
            h('p', null, 'GloBI food webs add support_rank (1 = two independent sources, 2 = one study/database, 3 = expert list, 4 = repeated iNaturalist, 5 = single iNaturalist). Use it as an ordinal filter (e.g. support_rank <= 2), not a numeric score.'),
            h('p', null, 'Quality scores (0\u20131) summarise tree robustness and sampling completeness; a dash means a required component is missing, not zero. ', h('a', { href: '#/about?quality' }, 'How quality is scored'), '.'),
            h('p', { class: 'frame' }, h('b', null, 'These datasets are inputs for inference; '), 'nothing here validates a particular ancient interaction.'),
          ],
          [
            'credit',
            'Cite and report',
            h('p', null, 'Cite both the original sources and HYRAX. The code above prints both, and Copy citation on a dataset page copies both. The sources are in CITATION.txt in every zip. For HYRAX: ', hyraxCitation(app.assets?.release)),
            h('p', null, 'Terms vary across datasets; see ', h('a', { href: '#/about?licences' }, 'Data and licences'), '. Report errors via Report an error on any dataset page.'),
          ],
          [
            'llm',
            'Use it with an AI assistant',
            h('p', null, 'The ', h('a', { href: 'llm/hyrax-skill.zip', download: '' }, 'HYRAX skill'), ' teaches a coding assistant to find, load and cite these datasets, and to state their caveats. Unzip it into the skills folder of your assistant (for Claude Code, ', h('code', null, '~/.claude/skills/'), ').'),
            h('p', null, 'Other assistants can start from ', h('a', { href: 'llms.txt' }, 'llms.txt'), '. ', h('a', { href: 'llm/datasets.json' }, 'datasets.json'), ' lists every dataset with its caveats and citation. Check what an assistant tells you against the dataset page and the original source.'),
          ],
        ],
      ],
    ],
    query,
  );
}

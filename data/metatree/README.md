# HYRAX metatree

**Assembled from published trees; the joins above the clades are secondary-dated; for cross-clade questions, not for divergence-time claims.**
Nothing here validates any ancient interaction. The metatree is an input and an index: one dated tree that puts the clade chronograms of the store on a common time axis.

The reference tree has **128,883 tips** from **18 clade chronograms** (13 top-level clades hung from an Open Tree of Life backbone, 5 nested clades cut into their hosts) and **100 posterior draws**.

## How it is built

1. **Backbone.** The Open Tree of Life synthetic tree (synthesis `opentree16.1`, OTT 3.7draft3, cached in `cache/opentree/`), induced on 13 leaf taxa. Each leaf stands for a whole clade chronogram. Two taxa are not nodes of the synthesis (Dinosauria and Crocodylia are 'broken'): Aves stands for the dinosaur leaf, and three crocodylian families for Crocodylia. Trilobita is not in the synthesis (extinct, incertae sedis) and is placed by hand as the sister of Araneae (the only manual placement).
2. **Clade chronograms are grafted whole at their crown and never re-resolved inside**: BirdTree, PHYLACINE (mammals, used as published: its extinct Late Quaternary species end at the present like every other tip, because the source gives no last-appearance dates), VertLife amphibians and squamates, the VertLife turtle and crocodilian set (cut at its root into its two crowns), the Fish Tree (sequenced species only), GBOTB.extended plants, Rainford insect families, BeeTree, Kawahara butterflies, de Moya lice, Fernandez spiders, GTDB bacteria (the 129 species representatives the store uses; dates are themselves secondary; 73 of its 100 chronos samples are kept, the others put the crown beyond 4.25 Ga), and the fossil trees (trilobites, dinosaurs, cetaceans, planktonic foraminifera). Source, version and licence of each: `clades.csv`. All clade trees are read from the model's phylogenies (`provenance.json`, `model_collections`).
3. **Nested clades.** A clade whose taxa are tips of a host tree replaces them: cetaceans in PHYLACINE, Aves in the dinosaur tree (replacing Vegavis, its only crown bird), butterflies, bees and lice in the Rainford family tree (replacing their family tips; Hedylidae goes with the six other butterfly families). The replaced host tips must form a monophyletic group of the host tree (asserted for every host tree and draw, so the child never hangs from an arbitrary first tip). The child hangs from the host's own node above the removed tips, so that join is dated by the host chronogram. If the child's crown is older than that node (reported in `conflicts.csv`) it climbs to the lowest host ancestor edge that can take it, at a uniform age within that edge.
4. **Joins.** The backbone nodes above the clade crowns are dated by **congruification** (Eastman et al. 2013; geiger is not installed, so it is implemented here on leaf sets, as `builders/lib_gtdb.R` does on family sets): each node's leaf set is matched to the youngest node of a dated reference tree that holds at least 95% of every leaf's tips, and takes its age. References: Del Risco et al. 2024 (family tips, Open Tree study ot_3043 tree2; primary) and, as the independent estimate and the fallback where Del Risco cannot date a node, Hedges et al. 2015 TTOL (study ot_409 tree2; species tips assigned to leaves by genus). Nodes neither can date are spaced evenly between their dated neighbours (BLADJ-like). **All join ages are labelled secondary calibration** (Schenk 2016: secondary calibrations are too young and too narrow). A node must be older than every child crown by 0.5 Myr (raised otherwise, counted).
5. **Posterior.** 100 draws. Draw k takes one sample of every clade posterior (`draws.csv` lists which tree of the source that is, per clade and draw; clades with one published tree repeat it), re-draws the position of nested clades that climbed, and draws a join age as centre x exp(-r), where r is a random log ratio of Del Risco age to clade-chronogram age observed at 1056 congruent family nodes inside the clade chronograms with a similar node age (the 40 nearest; `validation.csv` section `error_model_delrisco_vs_clade`). The error model is only applied where it has support: joins whose centre is no older than the oldest clade node with a residual (478 Ma; `age_model = residual_quantile` in `join_nodes.csv`) take the u-quantile of the residuals, one u per draw shared by all of them (their errors are perfectly rank-correlated, which keeps the nested amniote nodes in order; independent quantiles would invert parents and children in most draws). Older joins (4 of the 10 dated nodes: `age_model = fixed_reference`) keep their reference age in every draw, because neither Del Risco nor TTOL gives an uncertainty interval for its nodes: **their uncertainty is not represented**, so the posterior understates it. Undated nodes are interpolated. No age is truncated; an age above 4,540 Ma (the Earth) would stop the build. Seed 20261219 (clade sample draws: the R draws of 20261219 + clade offset, read from `model/metatree/clade_inputs.csv`; draw k: `set.seed(20261219 + 1000 + k)`).
6. **Fossil tips keep their ages.** Fossil trees are stored relative to their youngest tip; the youngest tip's age is added back, so every fossil tip ends at its published age. The reference tree adds back its own youngest tip (dinosaurs 67.95 Ma, trilobites 486 Ma). The trilobite samples are alternative analyses of the same dated tips, so they use the same offset. The dinosaur samples redraw their tip ages inside the stratigraphic ranges, so each sample has its own youngest tip (66.00-66.86 Ma over the 100 samples used): it is recovered exactly from the stage's seed and checked on every sample (all 624 tips must give the same root time), and it is the offset of that sample's crown age and of its nested clades.

## What is in it

| clade | id | tips | share | crown, Ma (median [95%]) | samples | licence |
|---|---|---|---|---|---|---|
| Spermatophyta | spermatophyta | 74,529 | 57.8% | 400.8 [400.8-400.8] | 1 of 1 (1 distinct drawn) | no licence stated (GBOTB.extended, github.com/megatrees/plant_20221214) |
| Actinopterygii | actinopterygii | 11,638 | 9.0% | 368.0 [368.0-368.0] | 1 of 1 (1 distinct drawn) | no licence stated in the files used (Fish Tree of Life, fishtreeoflife.org) |
| Aves | aves | 9,993 | 7.8% | 110.0 [97.1-135.8] | 100 of 100 (100 distinct drawn) | CC-BY-4.0 (TetrapodTraits PhylogenySets; BirdTree itself asks for citation, research use) |
| Squamata | squamata | 9,754 | 7.6% | 186.5 [177.4-204.6] | 100 of 100 (100 distinct drawn) | CC-BY-4.0 (TetrapodTraits PhylogenySets) |
| Amphibia | amphibia | 7,238 | 5.6% | 310.4 [273.7-340.1] | 100 of 100 (100 distinct drawn) | CC-BY-4.0 (TetrapodTraits PhylogenySets) |
| Mammalia | mammals | 5,744 | 4.5% | 217.8 [217.8-217.8] | 100 of 1000 (100 distinct drawn) | CC0-1.0 (PHYLACINE 1.2.1) |
| Anthophila | anthophila | 4,586 | 3.6% | 117.3 [100.8-131.3] | 101 of 1001 (100 distinct drawn) | CC-BY-4.0 (as recorded for the BeeTree stage mut_poll_euppollnet_bees) |
| Papilionoidea | papilionoidea | 2,245 | 1.7% | 101.4 [101.4-101.4] | 1 of 1 (1 distinct drawn) | no licence stated in the files used (Kawahara et al. 2023 Data S24) |
| Hexapoda | hexapoda | 811 | 0.6% | 478.1 [478.1-478.1] | 1 of 1 (1 distinct drawn) | CC-BY-4.0 (PLoS ONE supplement) |
| Dinosauria + Dinosauromorpha | dinosauria | 623 | 0.5% | 254.9 [251.6-256.8] | 200 of 200 (100 distinct drawn) | CC0-1.0 (Dryad) |
| Cetacea (total group) | cetacea | 494 | 0.4% | 52.8 [49.4-55.3] | 100 of 1000 (100 distinct drawn) | CC0-1.0 (Zenodo 4456088) |
| Testudines | testudines | 357 | 0.3% | 178.6 [169.4-189.5] | 100 of 100 (100 distinct drawn) | CC-BY-4.0 (TetrapodTraits PhylogenySets) |
| Cenozoic planktonic Foraminifera (macroperforate morphospecies) | foraminifera | 339 | 0.3% | 69.2 [69.2-69.2] | 1 of 1 (1 distinct drawn) | CC0-1.0 (paleotree data package; Aze et al. 2011 supplement) |
| Araneae | araneae | 164 | 0.1% | 415.4 [415.4-415.4] | 1 of 1 (1 distinct drawn) | CC0 (Open Tree of Life archive, study ot_1255) |
| Bacteria | bacteria | 129 | 0.1% | 3091.2 [3091.2-3091.2] | 73 of 100 (73 distinct drawn) | CC-BY-SA-4.0 (GTDB R11-RS232 topology) |
| Trilobita (Cambrian) | trilobita | 107 | 0.1% | 535.2 [522.0-541.7] | 6 of 6 (6 distinct drawn) | CC0-1.0 (Dryad v7q827k) |
| Psocodea | psocodea | 105 | 0.1% | 191.2 [189.9-192.4] | 2 of 2 (2 distinct drawn) | CC0-1.0 (Zenodo 4072202) |
| Crocodylia | crocodylia | 27 | 0.0% | 93.5 [84.1-97.6] | 100 of 100 (100 distinct drawn) | CC-BY-4.0 (TetrapodTraits PhylogenySets) |

Tips in the metatree: 128,883. Of these 127,852 are species, 139 genera and 817 families (family tips are the Rainford insect families and a few spider families; genus tips are most spiders and dinosaur genera). `tips.csv.gz` has one row per tip with its clade, rank, status, age, family and the accepted GBIF id from the metaweb name pass (`accepted_id` = `gbif:<accepted key>`, only for exact or synonym matches; 124,693 tips have one).
**The share by source is the share by clade tree, not the share of tips that were sequenced.** The clade trees contain tips placed by their authors from taxonomy (BirdTree about a third of its species; GBOTB.extended includes V.PhyloMaker additions), and those cannot be separated here. The Fish Tree is the sequenced-only set.

## Backbone joins

| node | taxon | leaves | age, Ma (ref; draws 95%) | Del Risco | TTOL | source |
|---|---|---|---|---|---|---|
| 14 | cellular_organisms | actinopterygii, amphibia, araneae, bacteria, crocodylia, dinosauria, foraminifera, hexapoda, mammals, spermatophyta, squamata, testudines, trilobita | 4290 (4290-4290) | 4290 | 4247 | delrisco |
| 15 | Eukaryota | actinopterygii, amphibia, araneae, crocodylia, dinosauria, foraminifera, hexapoda, mammals, spermatophyta, squamata, testudines, trilobita | 2101 (2101-2101) | 2101 | 1725 | delrisco |
| 16 | (unnamed in OTL) | foraminifera, spermatophyta | 1251 (1251-1251) | 440* | 1725* | interpolated |
| 17 | (unnamed in OTL) | actinopterygii, amphibia, araneae, crocodylia, dinosauria, hexapoda, mammals, squamata, testudines, trilobita | 797 (797-797) | 797 | 847 | delrisco |
| 18 | Euteleostomi | actinopterygii, amphibia, crocodylia, dinosauria, mammals, squamata, testudines | 435 (369-635) | 435 | 430 | delrisco |
| 19 | Tetrapoda | amphibia, crocodylia, dinosauria, mammals, squamata, testudines | 361 (298-562) | 361 | 356 | delrisco |
| 20 | Amniota | crocodylia, dinosauria, mammals, squamata, testudines | 325 (254-562) | 325 | 321 | delrisco |
| 21 | Sauria | crocodylia, dinosauria, squamata, testudines | 275 (253-453) | 275 | 278 | delrisco |
| 22 | (unnamed in OTL) | crocodylia, dinosauria, testudines | 269 (253-453) | 269 | 253 | delrisco |
| 23 | (unnamed in OTL) | crocodylia, dinosauria | 254 (252-452) | 254 | 238 | delrisco |
| 24 | Arthropoda | araneae, hexapoda, trilobita | 670 (670-670) | 797* | 670 | ttol |
| 25 | (unnamed in OTL) | araneae, trilobita | 596 (596-606) | - | 358* | interpolated |

Ages in Ma. `*` = the reference tree was not usable for that node (a leaf had too few reference tips, or the matched reference clade was polluted by outside tips). `join_nodes.csv` has the full table.

## Validation (`validation.csv`)

- **Clade crowns against their sources.** Every clade crown in the reference tree equals the source tree's crown age (max |ratio - 1| = 0 over 18 clades); the same crowns are read back from the written reference tree and draws 1, 50 and 100 (max |parsed - built| = 2.9e-05 Ma). Crown medians of the posterior lie within the source sample range by construction (`validation.csv`, sections `crown_vs_source`, `integrity`).
- **Clade crowns against Del Risco / TTOL** (10 / 10 clades with a reliable reference clade): median ratio metatree / Del Risco 0.96 (range 0.90-1.34); metatree / TTOL 1.03 (range 0.85-1.59). Clades that are not like for like with the reference clade (planktonic foraminifera, total-group whales, 129 bacteria, Cambrian trilobites, dinosaurs) or whose reference clade is polluted are left out of these ranges and marked in `note`.
- **Join ages against Del Risco**: 9 usable nodes, median ratio 1.00 (range 1.00-1.00; equal by construction in the reference tree, the spread of the draws is the error model). **Against TTOL**: 10 nodes, median ratio 1.01 (range 0.94-1.22). Del Risco and TTOL agree within 25% at 9 of 9 nodes dated by both.
- **Join ages against independent estimates from the VertLife sets themselves** (outgroup splits; median and range over 100 trees) and one literature value: Tetrapoda: metatree 361 Ma vs 343 Ma (range 330.8-350.0 Ma); Amniota: metatree 325 Ma vs 318 Ma (literature value, not rechecked here); Sauria: metatree 275 Ma vs 281 Ma (range 273.2-285.9 Ma); Archelosauria: metatree 269 Ma vs 259 Ma (range 242.8-267.8 Ma); Archosauria: metatree 254 Ma vs 237 Ma (range 229.0-243.9 Ma).
- **Error model of the secondary dates** (Del Risco vs the primary clade chronograms at the same family nodes, 1056 congruent nodes in 9 clades): median log ratio 0.039, sd 0.29; by node age: 10-50 Ma: n=217 ratio 1.09; 50-150 Ma: n=641 ratio 1.04; 150-700 Ma: n=198 ratio 0.99.
- **Conflicts with the backbone age ordering** (`conflicts.csv`; the rest of the join nodes keep their order in every draw): In the reference tree no join node is younger than a child crown. In the draws 6 join nodes were raised by the ordering rule after their error draw: Euteleostomi 10%, Tetrapoda 17%, Amniota 10%, Sauria 39%, node 22 26%, node 23 37%. The recurring cause is the Amniota-Archosauria chain: the Benson dinosaur tree (Dinosauromorpha + Dinosauria) has a crown of about 250-259 Ma, as old as the Del Risco / TTOL / VertLife dates of the Archosauria split (254 / 238 / 237 Ma), so the nodes above it (Archosauria, Archelosauria, Sauria) are lifted just above the dinosaur crown in those draws; resolution = raise the node to the child crown + 0.5 Myr. Nested clades whose crown is older than the host node where they join: cetacea (28% of draws; the child then hangs from the lowest host ancestor edge older than its crown, at a uniform age within that edge); aves (21% of draws; the child then hangs from the lowest host ancestor edge older than its crown, at a uniform age within that edge). No join age is truncated at the Earth's age (4,540 Ma); that bound is asserted.

## Variants (`variants/`)

- **Default (`metatree_reference.tre`, `metatree_posterior_part*`): published clades only.**
- **TACT grafts (opt-in):** see `variants/README.md`.
- **Taxon-tree fallback:** see `variants/README.md` and `variants/fallback_groups.csv` (store taxa with no clade chronogram).

## Caveats

- **Deep joins carry no uncertainty.** The residuals (Del Risco vs clade chronogram) are observed at family nodes of 12-478 Ma only, so the error model is applied only to joins with a centre up to 478 Ma. The 4 older joins (nodes 14, 15, 17, 24; 4290, 2101, 797, 670 Ma) keep their reference age in every draw (`age_model = fixed_reference`), because neither dating source gives an interval: the posterior of these ages is a point, their real uncertainty is large and not represented. All joins that use the residual model share one quantile per draw (perfect rank correlation: a draw is old everywhere or young everywhere).
- The deep joins are the weakest part. Any distance across major clades (for example plants to animals, or bacteria to eukaryotes) inherits the secondary-dating error. The bacterial crown (about 3 Ga) comes from the stage's own secondary-calibrated GTDB tree, whose leave-one-out error is about 650 Myr: use the topology, not the ages.
- Clade trees keep their own polytomies (GBOTB.extended, Rainford, Kawahara collapsed nodes); no resolution is added. Edge lengths are rounded to 1e-5 Myr (decimals; the extant tips of the written trees sit at the present to about 1e-4 Myr).
- Several clades have a single published tree (Fish Tree, GBOTB, Rainford, Kawahara, Fernandez, forams): their draws vary only through the joins. Lice have two MCMCtree runs, trilobites six consensus analyses (not a posterior), dinosaurs two composite topologies with random time-scalings (not a Bayesian posterior). The cetacean draws are 100 of the 1,000 evenly thinned trees of the model collection (the full posterior has 1,500 trees: Zenodo 4456088).
- Where a tip of a nested clade also exists in the host (cetaceans, bees, butterflies, lice, Vegavis), the host version is dropped (`superseded_tips.csv`); the host's family-level tips of those groups are replaced by species.
- Del Risco's tree is itself secondary-dated (OTL synthesis with DateLife-style congruified ages). Treat 'Del Risco agrees' as consistency, not as truth.
- Licences differ by clade (column `licence` of `clades.csv`); GTDB tips are CC BY-SA 4.0, the TetrapodTraits sets CC BY 4.0, the fossil trees and PHYLACINE CC0. Cite every source in `clades.csv` when using the tree.

## Tree indices

All indices of `draws.csv` count from 1.

- `source_index`: position of the tree in the source's own file, as published (column `version` of `clades.csv`). **Use this one** to find a tree again or to pair it with another product that uses the same source. Mammals: the tree number in PHYLACINE's `Complete_phylogeny.nex`. Bees: the line of the BeeTree file, whose line 1 is the maximum-likelihood tree. Cetaceans: position among the 1,500 post-burn-in trees. Bacteria and dinosaurs have no published posterior: it is the sample of the HYRAX stage that dated them. Clades with one published tree: 1. Dinosaurs, lice and trilobites come from several files or analyses, each counted from 1: read `source_index` together with `collection`, which names the analysis.
- `collection`, `collection_index`: the model collection and the position in it. It differs from `source_index` where the collection keeps an evenly thinned part of the source (cetaceans: 1,000 of 1,500).
- `sample`: position in the list this build loaded. It is local to the build and says nothing about the source.

Within one draw the clades are sampled separately: draw k of two clades with different sources is not a joint sample. Testudines and Crocodylia are cut from the same tree, so there it is.

## Files

| file | content |
|---|---|
| `metatree_reference.tre`, `.tre.gz` | reference tree (median join ages, each clade's reference tree), Newick, Myr before present |
| `metatree_posterior_part1of4.tre.gz` ... `part4of4` | 100 draws, one Newick per line (25 per file; draw k = line k of its part, parts in order) |
| `tips.csv.gz` | per-tip provenance |
| `clades.csv` | per-clade source, version, licence, tip counts, crown ages |
| `join_nodes.csv` | backbone nodes: ages, Del Risco and TTOL estimates, status |
| `draws.csv`, `draw_join_ages.csv` | per draw: the source tree and crown age per clade (see "Tree indices"); join ages and their source |
| `validation.csv`, `conflicts.csv`, `integrity_check.csv` | validation |
| `superseded_tips.csv` | host tips replaced by nested clades |
| `provenance.json` | versions, seeds, pins, software |


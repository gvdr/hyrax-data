# Which tree to use: {{id}}

{{title}}

This archive carries every tree variant that exists for this dataset. Each variant has its own folder under `trees/`: the reference tree (`<tree_id>.tre`) and the per-tip provenance (`<tree_id>.tips.csv`: tip, tip_source, taxon, and the anchor, rank, source, sample count and seed of a grafted tip). Posterior samples are too large for the site and are never in this archive: where a tree has one, it is a release asset listed with its URL, size and sha256 in `POSTERIORS.md`. `trees.csv` names the paths, the variant of each tree and the posterior URL. {{extranote}}

## Variants in this download

@published - **Published** (`trees/published/`, tree ids {{ids:published}}): {{pubwhat}}. Graft fraction: {{frac:published}}.{{bgnote}}{{notipnote}}
@collapsed - **Collapsed** (`trees/collapsed/`, tree ids {{ids:collapsed}}): the published tree cut at genus where the data are genus-level; no imputation. A genus whose tips are all its congeners in the published tree, carry no taxon of their own and form a monophyletic group is one tip named for the genus, on the clade's stem (the genus-collapse convention of rtrees and V.PhyloMaker); every other genus stays a fan at its node. In this set: {{collapse}}. The audit of every genus, with the reason for each fan, is `collapse.csv`; the site shows this variant by default. Graft fraction: {{frac:collapsed}}.{{bgnote}}
@grafted - **Grafted** (`trees/grafted/`, tree ids {{ids:grafted}}): the published tree with missing taxa added by taxonomic addition (TACT, Chang, Rabosky and Alfaro 2020, Syst Biol 69:602) inside their genus or family, {{graftsamples}}. Grafted tips represent model-based placements rather than empirical phylogenetic inference. Graft fraction (grafted taxa among the taxa with a tip): {{frac:grafted}}.
@scaffold - **Taxon tree** (`trees/scaffold/`, tree ids {{ids:scaffold}}): a classification tree (Paleobiology Database taxonomy under an Open Tree of Life topology). This is a classification-based taxon tree whose node ages represent first-appearance bounds rather than divergence times. Graft fraction (scaffold or grafted taxa among the taxa with a tip): {{frac:scaffold}}.
@cladegraft   Real clade trees (published dated trees) are grafted into this taxon tree where they exist; their tips are marked `clade_tree_graft` in `grafted.csv`.

## Which variant for which analysis

Measured by the same-mask simulation (`reconstruction/graft-analysis/README.md`, `samemask-summary.csv`: 800 simulated worlds, Brownian and OU latent traits, 10 to 60% of the tips on one side masked and regrafted TACT-style, compared with the unmasked truth) and ranked as in `datasets/methods/grafting-review.md` section 8.7. The simulation uses the repo's simplified models; it does not validate any real interaction data. Rerun 2026-12-21 with F1 scored on identical rows (changelog in `reconstruction/graft-analysis/README.md`).

| Variant | Use it for | Do not use it for |
|---|---|---|
@published | {{publabel}} | {{pubcaveat}} | {{pubnot}} |
@collapsed | Collapsed (genus-level view of the published tree) | Group-level analyses where the data are genus-level (ELEFANT, signal at genus rank): it describes unit means, not species. Tips and branch lengths are those of the published tree, without imputation | Species-level statements and species-level reconstruction (simulated F1 loss 0.01 to 0.03 at genus anchors, 0.06 to 0.13 at family anchors); sigma^2 is biased low (ratio 0.39 to 0.99) |
@grafted | Grafted, genus anchors | Sensitivity runs of Mantel-type interaction signal (bias 0.006 or less in the correlation, even at 60% grafted) and of ancestral-network reconstruction F1 (cost 0.003 or less, on the common lineages and on all lineages), no loss detected up to 60% of the tips grafted, the largest fraction tested (the limit, if any, is above the simulated range) | Headline results |
@grafted | Grafted, family anchors | The same sensitivity runs, up to 10% of the tips grafted (mean cost within 0.015 in Mantel r and 0.011 in F1 on all lineages); above that the bias grows (Mantel r -0.02 to -0.03 and F1 on all lineages -0.015 to -0.033 at 60% grafted) | Headline results |
@grafted | Grafted, any anchor | Nothing beyond the rows above: other analyses were not tested | Brownian rate sigma^2 (inflated 1.2 to 1.8 times at 10% grafted, up to 7.9 times at 60%), Blomberg's K (lower by 0.11 to 0.80) and any other branch-length-dependent statistic |
@scaffold | Taxon tree | Group-level analyses only | Tip-level statistics, node ages or divergence times |

@nonultra **Non-ultrametric trees:** a tree with `ultrametric` FALSE in `trees.csv` (a fossil-only tree whose tips are not coeval, or a taxon tree) has tips of different calendar ages; `root_age_ma` is its calendar root age in Ma (the oldest dated tip's age plus its depth, never younger than that tip), and branch lengths are not divergence times from one common present.
@nonultra 
@standin **Stand-in trees in this set:** {{standin}}. A stand-in tree is not a published phylogeny: do not read its topology or its branch lengths as the source's result.
@standin 
@grafted **Graft fraction of this set against the limits** (grafted tips among the taxa with a tip, by anchor rank): {{fracflag:grafted}}. For genus anchors no loss was detected up to 60%, the largest fraction tested (a bound of the simulation, not a measured limit); for family anchors the limit is about 10%. Above 60% (genus) or 10% (family), treat the grafted results as exploratory.
@grafted 
@scaffold **Taxon tree graft fraction:** {{frac:scaffold}}; the limits of the grafted-tree results do not apply to a taxon tree, which is group-level only.

@derivedpub Always run a grafted analysis next to the published-tree analysis and report both.
@nograft This set has no grafted or taxon-tree variant: analyses use the published tree(s){{orcollapsed}} only{{nograftend}}

@derived ## Validation of the grafted and scaffold trees
@derived 
@derived Prune-and-regraft error per anchor rank (age error in Myr, normalised Robinson-Foulds distance; median, interquartile range, number of replicates), from `graft_validation.csv`. Rows without a rank are tests of the scaffold method on the real tree. Held-out placements validate the method, not any single grafted tip.
@derived 
@derived {{validation}}
@derived Also in this archive: `grafted.csv` (one row per grafted or scaffold tip), `graft_review.csv` (names that were not matched exactly and were not grafted automatically).
@monophyly The monophyly audit of the grafted genera is in the stage README.
@derived 
@derivedpub Report grafted or taxon-tree results alongside the published-tree analysis; treat any pattern appearing only on the grafted tree as an imputation artefact unless verified independently.
@derivednopub This set has no published tree: report which taxon or grafted tree the analysis used, and treat any pattern that may come from the classification rather than from the data as an artefact of the tree unless verified independently.

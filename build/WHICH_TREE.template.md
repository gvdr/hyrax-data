# Which tree to use: {{id}}

{{title}}

This archive carries every tree variant that exists for this dataset. Each variant has its own folder under `trees/`: the reference tree (`<tree_id>.tre`) and the per-tip provenance (`<tree_id>.tips.csv`: tip, tip_source, taxon, and the anchor, rank, source, sample count and seed of a grafted tip). Posterior samples are too large for the site and are never in this archive: where a tree has one, it is a release asset listed with its URL, size and sha256 in `POSTERIORS.md`. `trees.csv` names the paths, the variant of each tree and the posterior URL. {{extranote}}

## Variants in this download

@published - **Published** (`trees/published/`, tree ids {{ids:published}}): {{pubwhat}}. Graft fraction: {{frac:published}}.{{bgnote}} A taxon without a tip on them is not placed by this archive; where it has a node placement (genus, family, stem, mrca) it is drawn at that node, position within the node unknown.
@collapsed - **Collapsed** (`trees/collapsed/`, tree ids {{ids:collapsed}}): the published tree cut at genus where the data are genus-level; no imputation. A genus whose tips are all its congeners in the published tree, carry no taxon of their own and form a monophyletic group is one tip named for the genus, on the clade's stem (the genus-collapse convention of rtrees and V.PhyloMaker); every other genus stays a fan at its node. In this set: {{collapse}}. The audit of every genus, with the reason for each fan, is `collapse.csv`; the site shows this variant by default. Graft fraction: {{frac:collapsed}}.{{bgnote}}
@grafted - **Grafted** (`trees/grafted/`, tree ids {{ids:grafted}}): the published tree with missing taxa added by taxonomic addition (TACT, Chang, Rabosky and Alfaro 2020, Syst Biol 69:602) inside their genus or family, once per posterior sample, with at least 100 samples paired to the published posterior. A grafted tip is a model-based placement, not an inference from data. Graft fraction (grafted taxa among the taxa with a tip): {{frac:grafted}}.
@scaffold - **Taxon tree** (`trees/scaffold/`, tree ids {{ids:scaffold}}): a classification tree (Paleobiology Database taxonomy under an Open Tree of Life topology). It is a taxon tree, not a phylogeny, and its node ages are first-appearance bounds, not divergence times. Graft fraction (scaffold or grafted taxa among the taxa with a tip): {{frac:scaffold}}.
@cladegraft   Real clade trees (published dated trees) are grafted into this taxon tree where they exist; their tips are marked `clade_tree_graft` in `grafted.csv`.

## Which variant for which analysis

Measured by the same-mask simulation (`reconstruction/graft-analysis/README.md`, `samemask-summary.csv`: 800 simulated worlds, Brownian and OU latent traits, 10 to 60% of the tips on one side masked and regrafted TACT-style, compared with the unmasked truth) and ranked as in `datasets/methods/grafting-review.md` section 8.7. The simulation uses the repo's simplified models; it does not validate any real interaction data.

| Variant | Use it for | Do not use it for |
|---|---|---|
@published | Published (backbone only) | The headline for every analysis. Caveat: Brownian rate sigma^2 is biased low when close relatives are dropped (ratio 0.48 to 0.67 at 60% of the tips missing, genus anchors) | Statements about taxa without a tip |
@collapsed | Collapsed (genus-level view of the published tree) | Analyses where the data are genus-level (ELEFANT, signal at genus rank): it describes unit means, not species. Nothing is imputed: tips and branch lengths are those of the published tree | Species-level statements; sigma^2 is biased low (ratio 0.2 to 0.8) |
@grafted | Grafted, genus anchors | Sensitivity runs of Mantel-type interaction signal (bias 0.005 or less in the correlation, even at 60% grafted) and of ancestral-network reconstruction F1 (cost 0.003 or less), up to about 30% grafted tips | Headline results |
@grafted | Grafted, family anchors | The same sensitivity runs, with a small negative bias at high fractions (Mantel r and F1 about -0.02 to -0.03 at 60% grafted) | Headline results |
@grafted | Grafted, any anchor | Nothing beyond the rows above: other analyses were not tested | Brownian rate sigma^2 (inflated 1.2 to 1.8 times at 10% grafted, up to 7.9 times at 60%), Blomberg's K (lower by 0.11 to 0.80) and any other branch-length-dependent statistic |
@scaffold | Taxon tree | Group-level analyses only | Tip-level statistics, node ages or divergence times |

@nonultra **Non-ultrametric trees:** a tree with `ultrametric` FALSE in `trees.csv` (a fossil-only tree, or a taxon tree) has tips of different calendar ages; `root_age_ma` is its calendar root age (the oldest tip age plus its depth), and branch lengths are not divergence times from one common present.
@nonultra 
@standin **Stand-in trees in this set:** {{standin}}. A stand-in tree is not a published phylogeny: do not read its topology or its branch lengths as the source's result.
@standin 
@grafted **Graft fraction of this set against the 30% limit** (grafted tips among the taxa with a tip): {{fracflag:grafted}}. Above about 30% grafted tips, treat the grafted results as exploratory.
@grafted 
@scaffold **Taxon tree graft fraction:** {{frac:scaffold}}; the 30% limit of the grafted-tree results does not apply to a taxon tree, which is group-level only.

@derived Always run a grafted analysis next to the published-tree analysis and report both.
@nograft This set has no grafted or taxon-tree variant: analyses use the published tree(s) or their collapsed view only, and a taxon without a tip is not placed by this archive.

@derived ## Validation of the grafted and scaffold trees
@derived 
@derived Prune-and-regraft error per anchor rank (age error in Myr, normalised Robinson-Foulds distance; median, interquartile range, number of replicates), from `graft_validation.csv`. Rows without a rank are tests of the scaffold method on the real tree. Held-out placements validate the method, not any single grafted tip.
@derived 
@derived {{validation}}
@derived Also in this archive: `grafted.csv` (one row per grafted or scaffold tip), `graft_review.csv` (names that were not matched exactly and were not grafted automatically).
@monophyly The monophyly audit of the grafted genera is in the stage README.
@derived 
@derived Run grafted and scaffold analyses next to the published-tree analysis and report both; a result that only holds on the grafted tree is an imputation artefact until shown otherwise.

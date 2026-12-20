# Quality score definitions

Verbatim header from `build/quality.R` (with comment prefixes removed). These scores are intended as screening summaries rather than validated quality benchmarks; reviewers auditing `phylo_score` or `sampling_score` can verify each component listed below directly against a dataset's exported files.

```text
Quality scores for every HYRAX stage: phylo_score (robustness of the phylogenies) and sampling_score (completeness
of interaction sampling), with the component columns. Port of viz/quality.R (definitions in viz/QUALITY.md) from the
old per-folder inputs to the store format (store/staged/<id>/, schema in store/SCHEMA.md).
  Rscript site/build/quality.R        # run from datasets/; writes site/build/quality.csv, reads the store only
The scores are screening summaries of the inputs, not validated quality measures; they say nothing about any ancient
interaction.

Determinism: no timestamps. The only random numbers are the per-tip hash values that identify clades when counting
posterior clade frequencies (see node_sums); set.seed(20261218) is called per tree, so results do not depend on the
order of stages. Collisions are guarded by two independent hashes.

---- definitions (unchanged from viz/QUALITY.md) ----------------------------------------------------------------------
row_/col_tree_support   mean over the internal nodes of the reference tree (root excluded) of the fraction of posterior
                        samples that contain the same rooted clade (= ape::prop.clades(rooted = TRUE) / n). Row = side
                        a (consumers), col = side b; food webs ('web' side) have one pooled value for both. A side with
                        several trees pools the nodes of its scored trees.
row_/col_surrogate_share share of the side's linked taxa that are stand-ins rather than the taxon itself: placed on a
                        node instead of a tip (placement stem:/crown:/mrca:), unplaced (no tip), a stand-in or non-exact
                        name match (`match`, `stand_in` columns), an AVOTREX-grafted tip, a grafted or scaffold tip (a taxon
                        of grafted.csv / with graft_tree_id and no tip on a published tree: taxonomic addition, PBDB scaffold
                        or clade-tree graft), plus the counts the README
                        states (tree ids merging several source species, non-monophyletic families or genera
                        represented by their largest pure subclade). Unplaced taxa therefore lower the phylo score.
link_completeness       Chao1 completeness L_obs / (L_obs + f1^2 / (2 f2)) (f1 (f1 - 1) / 2 when f2 = 0) of the link
                        incidences. Incidence of a link (a, b, layer, site), in order of authority: the number of networks
                        (`n_networks`); the recorded independent-reference count `n_refs` (database labels such as Globi /
                        FishBase listed in `refs` taken off, at least 1); else the number of distinct listed `refs`, but only
                        when the ref lists differ between links (an identical list on every link is dataset provenance,
                        not per-link evidence). NA when fewer than MIN_COVERAGE (20%) of the links carry an incidence: the
                        ELEFANT bird stages carry one on the links matched to Fricke & Svenning only (the old script also
                        left unmatched links out); every other stage has all or none.
row_/col_singleton_share share of linked row (col) taxa with exactly one link.
effort_degree_rho       Spearman correlation between a row taxon's degree and its number of distinct references (all
                        refs, as in the old script); NA without `refs`.
phylo_score             RULE min_of_sides (changed after review #6 of gvdr/hyrax-data; the old rule averaged the sides, so a
                        well-supported side hid a side made of stand-ins). Per side: side = mean(support, 1 - surrogate),
                        surrogate = min(1, share + penalty); a food web has one side (support pooled, surrogate = mean of row
                        and col). Headline phylo_score = min(side_a, side_b) for two-sided sets. NA, with a withheld_reason,
                        when a side has no tree or a surrogate share >= .999; a side whose support is missing is a RANGE
                        (support 0..1), and then phylo_score is NA and the headline is the range
                        phylo_lo = min(lo of sides) .. phylo_hi = min(hi of sides). Scaffold trees (listed in grafted.csv, or
                        matching the stand-in regex: scaffold, taxon tree, taxonomy scaffold, not a phylogeny) are never
                        scored as support.
phylo_side_a, phylo_side_b, phylo_rule   the point value of each side (NA for a range or withheld side; food webs and tree
                        resources fill side a only) and the rule name, "min_of_sides".
sampling_score          mean of the available terms {link completeness, 1 - mean singleton share, 1 - max(0, rho)};
                        NA unless link completeness exists. tree_resource stages (no links) get phylo_score only.

---- partial scores as ranges, and the two weak ingredients (columns added at the end of quality.csv) -------------------
phylo_score / sampling_score keep the definitions above: NA when the key ingredient is missing, and they are NEVER filled by
anything below, so the headline numbers stay comparable with the original definition.
phylo_lo, phylo_hi, sampling_lo, sampling_hi   bounds of each score when its ingredient is missing: the missing term (the
    support term of a side, the link-completeness term of the sampling score) is set to 0 and to 1 in the same mean
    formula as the score itself; the phylo bounds are then combined by min over the sides. NA when the phylo score is
    withheld (no tree / all-surrogate side). When the score exists, lo = hi = score. tree_resource stages: sampling bounds are NA.
phylo_support_kind  posterior (support from a posterior / bootstrap, the phylo_score is defined) | alternative_trees (no
    posterior, but the weak support below exists, phylo_score_weak is defined) | none.
completeness_kind   incidence (link completeness from counts, sampling_score is defined) | refs_proxy (no counts, but the
    weak completeness below exists) | none.
withheld_reason     one plain-English phrase per missing ingredient, separated by " | " (NA when nothing is withheld).
phylo_score_weak, sampling_score_weak   the same formulas with the weak ingredient added. Equal to the score when the score
    exists; NA when neither the ingredient nor its weak substitute exists. Plot these as WEAK, never as the headline score.
row_alt_support, col_alt_support, weak_basis   the weak support per side and how the weak ingredients were computed.
* WEAK SUPPORT from alternative trees (label alternative_trees): a handful of published trees of the SAME tips (e.g. six
  trilobite trees, three BEAST analyses of the weevil tree), not a posterior. For a reference tree without posterior support
  the support of each of its clades is the fraction of the OTHER alternatives that contain the clade (rooted, root
  excluded; the reference itself is never counted, and a sample of a "three published analyses" posterior that is the
  reference itself is dropped). Alternatives are the other published trees of the stage with an identical tip set
  (stand-in and grafted/scaffold trees are never alternatives) and, for a posterior of three published analyses, its samples.
  With 2-6 trees the frequency takes few values and says little about the evidence: it is only ever used for the *_weak scores.
* WEAK COMPLETENESS from references (label refs_proxy): where no link carries n_networks or n_refs, the distinct references
  listed on a link (generic database labels dropped) are taken as the link's incidence samples and fed to the same Chao
  estimator. Required: >= 20% of the links list a reference, at least two distinct references in the stage, and an incidence
  that is not the same on every link; otherwise the estimator is undefined or saturated by construction (one reference
  on every link gives f1 = number of links, completeness ~ 0; the same several on every link gives completeness 1), which
  is dataset provenance, not per-link evidence. Only used for sampling_score_weak.

---- grafted and scaffold trees ----------------------------------------------------------------------------------------
The phylo score is computed on the PUBLISHED trees only. A tree listed in grafted.csv (`<tree>_grafted`, `*_scaffold`) is never
scored: its posterior holds random additions, so its clade frequencies would measure the randomisation, not the evidence. Taxa
that stand on such a tree, and taxa placed at a node (stem:/crown:/mrca:, drawn as a fan at that node) or without a tip, are
surrogates: they lower the phylo score exactly like unplaced taxa, so grafting a tree never raises its score. The basis text
states how many surrogates are grafted tips. The genus-collapsed trees made by export.R (`<tree>_collapsed`, genus taxa placed by
mrca: turned into one tip each) are a display transformation of the published tree: this script does not see them, the genus taxa
stay node-placed surrogates here, and the score does not improve through them.

---- what is new: derived trees and unscored posteriors ----------------------------------------------------------------
QUALITY.md has no robustness component for a tree that is a stand-in or derived, so this script adds one:
* `posterior` / `bootstrap` samples (genuine topology samples: BirdTree, PHYLACINE, VertLife, BEAST, BeeTree ML
  bootstraps, ...) are scored as before. At most MAX_SAMPLES evenly spaced samples are read per posterior (the posterior
  column says how many were used; every set that has up to 1000 samples uses all of them).
* posteriors that are only resolutions or re-scalings of ONE published tree (random polytomy resolutions, chronos
  calibration draws, fossil re-attachment on one tree, the three BEAST analyses of the weevil tree) are NOT scored: their
  clade frequencies would measure the randomisation, not the evidence. Such a side has no support value, exactly like a
  single published tree.
* a tree that is itself a stand-in or derived (UPGMA on distances, a mega-phylogeny rescaled to Myr with one factor, a
  tree "STAND-IN built here", an extant-only or MCC-only tree, a secondary-calibrated / secondary-dated tree (dates
  transferred from another study, e.g. congruification; GTDB-based bacterial trees); regex STANDIN_RE on trees.csv source + choice) gets
  `row_tree_penalty` / `col_tree_penalty`: the share of the side's taxa that sit on such a tree and are not already
  counted as surrogates. The penalty is added to the surrogate share in phylo_score (capped at 1) and its support, if
  any, is not scored. Family-level synthesis trees (Rainford / Open Tree of Life family trees carrying species, genera
  or higher taxa on family stems) are charged through the placement rule: those taxa are stem:/crown:/mrca: placed, hence
  surrogates, and unplaced taxa are surrogates too. Single published trees at the taxon's own rank carry no penalty (as
  in viz/quality.R: the old score was never computed for them).
* the elefant_* stages carry trees of undocumented construction without a posterior, so their phylo_score is NA here
  (viz/quality.R scored them "approximately" against BirdTree/PHYLACINE, which is outside the store).
```

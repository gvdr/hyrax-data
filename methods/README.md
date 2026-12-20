# HYRAX methods and documentation

Public methodological documents behind HYRAX: tree grafting, taxon trees, quality scores, and automated checks. Independent reviews of these methods are just as welcome as dataset reviews; see [REVIEWING.md](../REVIEWING.md) and submit feedback via the [methods review form](https://github.com/gvdr/hyrax-data/issues/new?template=methods-review.yml).

## Files

| File | What it is |
|---|---|
| [`grafting-review.md`](grafting-review.md) | The literature review behind the grafting rules: taxonomic addition (TACT), polytomy resolution, megatrees and synthesis trees, taxonomy-based (scaffold) trees, validation practice, name resolution. Section 8 turns it into rules for HYRAX (allowed anchor ranks, sample counts, validation, what to publish, a "do not do" list, which downstream analyses are most and least robust); section 9 is the checklist a grafted tree must pass before it ships; section 10 lists the references with the depth to which each was read; section 11 is the verification log. |
| [`graft-rollout.csv`](graft-rollout.csv), [`graft-rollout-notes.csv`](graft-rollout-notes.csv) | The rollout table: one row per set and side (58 rows, 34 sets) giving the taxa that were published tips, node-placed, grafted and unplaced before and after the grafting rollout, the validation median per anchor rank, the number and classes of names sent to review, and the build status; the notes file holds the per-set remarks (data limits, rules that changed a count). |
| [`samemask-README.md`](samemask-README.md), [`samemask-summary.csv`](samemask-summary.csv), [`samemask-dose.csv`](samemask-dose.csv), [`samemask-truth.csv`](samemask-truth.csv) | The same-mask experiment: 800 simulated worlds (Brownian and Ornstein-Uhlenbeck latent traits), 10 to 60% of the tips on one side masked and regrafted, compared with the unmasked truth. It measures how far a grafted tree moves interaction signal, the Brownian rate and ancestral-network reconstruction. It says which analyses may use a grafted tree. |
| [`quality-definitions.md`](quality-definitions.md) | The definitions of `phylo_score`, `sampling_score` and their components, including the partial-score ranges and the weak ingredients (from the header of `build/quality.R`). |
| [`checks.md`](checks.md) | The rules of the automated checks (`build/check.R`): what is asserted for every set, and what is not. |
| [`../build/README.md`](../build/README.md) | The export contract: licence rule, the fields of `index.json`, the layout of a set file and of a zip, the tree variants and the grafting contract. |

## Summary of methodological rules

- **Published trees remain intact.** A grafted tree (`<tree_id>_grafted`) adds missing species inside their genus via taxonomic addition (TACT; Chang, Rabosky & Alfaro 2020) across at least 100 posterior draws. A taxon tree (`scaffold`) combines a Paleobiology Database classification under an Open Tree of Life topology with dated clade trees grafted in where available, so its node ages are first-appearance bounds rather than divergence times. Grafted tips represent model-based placements rather than empirical phylogenetic inference.
- **Genus-collapsed trees avoid imputation.** A genus clade is collapsed to a single stem tip only when it is monophyletic in the published tree and its tips hold no interaction taxa of their own.
- **Derived trees include diagnostic files:** prune-and-regraft validation (`graft_validation.csv`), a manual review table for non-exact name matches (`graft_review.csv`), and per-tip provenance (`trees/<variant>/<tree_id>.tips.csv`).
- **Simulation guidance on grafted trees.** In the same-mask simulation with genus anchors, Mantel correlations between interaction profiles and phylogenetic distance shifted by at most 0.005 and reconstruction F1 by at most 0.003 even at 60% regrafted tips (reaching 0.02–0.03 at family anchors). By contrast, Brownian trait rates were inflated 1.2–1.8× at 10% grafted and up to 7.9× at 60%, while Blomberg's K dropped. Accordingly, headline analyses should use the published (or genus-collapsed) tree, limiting grafted trees to sensitivity runs for interaction signal and reconstruction up to ~30% grafted tips and excluding them from rate or branch-length analyses. Because these simulations rely on simplified models, they do not validate empirical interaction datasets.
- **Quality scores are screening summaries** rather than validated benchmarks. Grafted, node-placed, and unplaced taxa all count as stand-ins, so adding a grafted tree never increases a dataset's phylogeny score.

## Limits you should know before reviewing

- The grafting review is a literature review with an explicit evidence tag per claim (`[full]`, `[abs]`, `[doc]`, `[snip]`, `[UNVERIFIED]`) and marks its own reasoning as `[INFERENCE]`. Challenge any tagged claim.
- Paths in the copied documents (`datasets/builders/lib_graft.R`, `sim.R`, ...) name code of the HYRAX working tree that is not in this repository. The export and check code is in [`../build/`](../build/).
- The same-mask code stands in for TACT (TACT itself was not installed in the simulation); the grafted trees of the sets use TACT itself.

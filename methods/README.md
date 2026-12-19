# HYRAX methods, for reviewers

These are the public methods documents behind the sets, the grafted trees, the taxon trees, the quality scores and the automated checks. Reviewing them is as welcome as reviewing a set: use the [methods review form](https://github.com/gvdr/hyrax-data/issues/new?template=methods-review.yml). The reviewer's guide is [REVIEWING.md](../REVIEWING.md).

## Files

| File | What it is |
|---|---|
| [`grafting-review.md`](grafting-review.md) | The literature review behind the grafting rules: taxonomic addition (TACT), polytomy resolution, megatrees and synthesis trees, taxonomy-based (scaffold) trees, validation practice, name resolution. Section 8 turns it into rules for HYRAX (allowed anchor ranks, sample counts, validation, what to publish, a "do not do" list, which downstream analyses are most and least robust); section 9 is the checklist a grafted tree must pass before it ships; section 10 lists the references with the depth to which each was read; section 11 is the verification log. |
| [`graft-rollout.csv`](graft-rollout.csv), [`graft-rollout-notes.csv`](graft-rollout-notes.csv) | The rollout table: one row per set and side (58 rows, 34 sets) giving the taxa that were published tips, node-placed, grafted and unplaced before and after the grafting rollout, the validation median per anchor rank, the number and classes of names sent to review, and the build status; the notes file holds the per-set remarks (data limits, rules that changed a count). |
| [`samemask-README.md`](samemask-README.md), [`samemask-summary.csv`](samemask-summary.csv), [`samemask-dose.csv`](samemask-dose.csv), [`samemask-truth.csv`](samemask-truth.csv) | The same-mask experiment: 800 simulated worlds (Brownian and Ornstein-Uhlenbeck latent traits), 10 to 60% of the tips on one side masked and regrafted, compared with the unmasked truth. It measures how far a grafted tree moves interaction signal, the Brownian rate and ancestral-network reconstruction. It says which analyses may use a grafted tree. |
| [`quality-definitions.md`](quality-definitions.md) | The definitions of `phylo_score`, `sampling_score` and their components, including the partial-score ranges and the weak ingredients (from the header of `build/quality.R`). |
| [`checks.md`](checks.md) | The rules of the automated checks (`build/check.R`): what is asserted for every set, and what is not. |
| [`../build/README.md`](../build/README.md) | The export contract: licence rule, the fields of `index.json`, the layout of a set file and of a zip, the tree variants and the grafting contract. |

## What the methods claim, in short

- **Published trees are never replaced.** A grafted tree (`<tree_id>_grafted`) is the published tree plus taxa added by taxonomic addition (TACT, Chang, Rabosky and Alfaro 2020) inside their genus, once per posterior sample, at least 100 samples. A taxon tree (`scaffold`) is a classification tree (Paleobiology Database taxonomy under an Open Tree of Life topology) with real clade trees grafted in: it is not a phylogeny and its node ages are first-appearance bounds. A grafted tip is a model-based placement, not an inference from data.
- **Collapsed trees are not imputation.** A genus-collapsed tree replaces a genus clade by one tip only where the genus is monophyletic in the published tree and its tips carry no taxon of their own.
- **Every grafted or scaffold tree ships its own checks:** prune-and-regraft validation (`graft_validation.csv`), a list of names that were not matched exactly and were not grafted automatically (`graft_review.csv`) and per-tip provenance (`trees/<variant>/<tree_id>.tips.csv`).
- **The same-mask simulation says which analyses tolerate grafts.** At genus anchors the Mantel correlation of interaction profiles against tree distance moves by at most 0.005 and the reconstruction F1 by at most 0.003, even with 60% of the tips regrafted; at family anchors the bias reaches 0.02 to 0.03. The Brownian rate is inflated 1.2 to 1.8 times at 10% grafted and up to 7.9 times at 60%, and Blomberg's K falls. Hence: published tree for headline results; grafted trees only as sensitivity runs of the interaction-signal and reconstruction analyses, up to about 30% grafted tips; never for rates or branch-length statistics. These are simulations under simplified models; they do not validate any real interaction data.
- **The quality scores are screening summaries**, not validated measures. A grafted tree never raises a set's phylo score: grafted, node-placed and unplaced taxa count as stand-ins.

## Limits you should know before reviewing

- The grafting review is a literature review with an explicit evidence tag per claim (`[full]`, `[abs]`, `[doc]`, `[snip]`, `[UNVERIFIED]`) and marks its own reasoning as `[INFERENCE]`. Challenge any tagged claim.
- Paths in the copied documents (`datasets/builders/lib_graft.R`, `sim.R`, ...) name code of the HYRAX working tree that is not in this repository. The export and check code is in [`../build/`](../build/).
- The same-mask code stands in for TACT (TACT itself was not installed in the simulation); the grafted trees of the sets use TACT itself.
